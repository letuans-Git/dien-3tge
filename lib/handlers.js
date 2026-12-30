// Toàn bộ xử lý phía máy chủ. Khóa API chỉ nằm ở đây (biến môi trường), không gửi xuống trình duyệt.
import {clean, specKey} from '../src/core.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
export class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const MEDIA = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/media\/[\w-]+\.(jpg|png|webp|glb)$/i;
const LIB = 'library.json', MAX_UPLOAD = 4_000_000, MAX_ITEMS = 3000;

function guard(req) {
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host;
  if (origin && new URL(origin).host !== host) throw new Fail('Không cho phép gọi từ trang khác.', 403);
  const code = process.env.APP_CODE;   // tùy chọn: đặt biến này nếu muốn bắt nhập mã
  if (code && req.headers.get('x-app-code') !== code) throw new Fail('Cần mã truy cập.', 401);
}
const wrap = fn => async req => {
  try { guard(req); return await fn(req); }
  catch (e) { if (!e.status) console.error(e); return json({error: e.status ? e.message : 'Lỗi máy chủ: ' + String(e.message).slice(0,200)}, e.status || 500); }
};

export function make({blob, gradio}) {
  async function read() {
    const r = await blob.get(LIB, {access:'public', useCache:false});
    if (!r) return {etag:null, lib:{items:[], settings:{auto3d:true}}};
    return {etag: r.blob.etag, lib: await new Response(r.stream).json()};
  }
  // Ghi có điều kiện: hai máy cùng lưu thì máy sau đọc lại rồi ghi, không đè mất dữ liệu
  async function mutate(fn) {
    for (let i = 0; i < 8; i++) {
      const {etag, lib} = await read(), result = fn(lib);
      if (result === undefined) return null;
      try {
        await blob.put(LIB, JSON.stringify(lib), {access:'public', contentType:'application/json', cacheControlMaxAge:60,
          ...(etag ? {allowOverwrite:true, ifMatch:etag} : {allowOverwrite:false})});
        return result;
      } catch (e) {
        if (!/precondition|already exists/i.test(e.name + ' ' + e.message)) throw e;
        await new Promise(r => setTimeout(r, 100 + Math.random()*300*(i+1)));
      }
    }
    throw new Fail('Kho đang bận, hãy thử lại.', 409);
  }
  const url = u => typeof u === 'string' && MEDIA.test(u) ? u : null;
  const credit = c => c ? {source:String(c.source||'').slice(0,100), license:String(c.license||'').slice(0,60), author:String(c.author||'').slice(0,100), page:String(c.page||'').slice(0,500)} : null;
  const dup = (lib, key, id) => lib.items.find(x => !x.deleted && x.key === key && x.id !== id);
  const find = (lib, id) => { const i = lib.items.find(x => x.id === id); if (!i) throw new Fail('Thiết bị không còn trong kho.', 404); return i; };

  const getLibrary = wrap(async () => json((await read()).lib));
  const postLibrary = wrap(async req => {
    const b = await req.json();
    if (b.action === 'add') {
      const d = clean(b.item), key = specKey(d);
      const item = await mutate(lib => {
        if (dup(lib, key)) return;
        if (lib.items.length >= MAX_ITEMS) throw new Fail('Kho đã đầy.');
        const it = {id: crypto.randomUUID(), key, ...d, image: url(b.item.image), glb: url(b.item.glb), credit: credit(b.item.credit), checked: !!b.item.checked, created: Date.now()};
        lib.items.push(it); return it;
      });
      return json({item});
    }
    if (b.action === 'settings') return json({settings: await mutate(lib => lib.settings = {auto3d: !!b.auto3d})});
    const item = await mutate(lib => {
      const it = find(lib, b.id);
      if (b.action === 'update') {
        const d = clean(b.item), key = specKey(d), other = dup(lib, key, it.id);
        if (other) throw new Fail('Đã có thiết bị cùng quy cách: ' + other.name, 409);
        Object.assign(it, d, {key, image: url(b.item.image), glb: url(b.item.glb), credit: credit(b.item.credit), checked: !!b.item.checked});
      } else if (b.action === 'delete') it.deleted = Date.now();    // vào thùng rác, khôi phục được
      else if (b.action === 'restore') {
        if (dup(lib, it.key, it.id)) throw new Fail('Đã có thiết bị khác cùng quy cách.', 409);
        delete it.deleted;
      } else throw new Fail('Lệnh không hợp lệ.');
      return it;
    });
    return json({item});
  });

  const sniff = b => b[0]===0xff && b[1]===0xd8 ? ['jpg','image/jpeg'] : b[0]===0x89 && b[1]===0x50 ? ['png','image/png'] :
    b.subarray(8,12).toString() === 'WEBP' ? ['webp','image/webp'] : b.subarray(0,4).toString() === 'glTF' ? ['glb','model/gltf-binary'] : null;
  async function store(buf) {
    const t = sniff(buf); if (!t) throw new Fail('Chỉ nhận ảnh JPG, PNG, WEBP hoặc file 3D .glb.');
    return (await blob.put(`media/${crypto.randomUUID()}.${t[0]}`, buf, {access:'public', contentType:t[1]})).url;
  }
  const postMedia = wrap(async req => {
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length > MAX_UPLOAD) throw new Fail('File lớn hơn 4 MB.', 413);
    return json({url: await store(buf)});
  });

  let model;
  async function pickModel(key) {
    if (process.env.GEMINI_MODEL) return process.env.GEMINI_MODEL;
    if (model) return model;
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {headers:{'x-goog-api-key':key}});
    if (!r.ok) throw new Fail('Khóa Gemini không đúng hoặc chưa được cấp quyền (' + r.status + ').', 502);
    const names = (await r.json()).models.filter(m => m.supportedGenerationMethods?.includes('generateContent'))
      .map(m => m.name.replace('models/','')).filter(n => /flash/.test(n) && !/image|tts|audio|live|transcribe/.test(n));
    model = ['gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite'].find(n => names.includes(n)) || names[0];
    if (!model) throw new Fail('Không có model Gemini Flash nào.', 502);
    return model;
  }
  const postGemini = wrap(async req => {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Fail('Máy chủ chưa có GEMINI_API_KEY. Xem HUONG_DAN.md.', 503);
    const {parts} = await req.json();
    if (!Array.isArray(parts) || parts.length > 8) throw new Fail('Yêu cầu không hợp lệ.');
    const safe = parts.map(p => p.inline_data ? {inline_data:{mime_type:'image/jpeg', data:String(p.inline_data.data)}} : {text:String(p.text||'').slice(0,20000)});
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${await pickModel(key)}:generateContent`, {method:'POST',
      headers:{'content-type':'application/json','x-goog-api-key':key},
      body: JSON.stringify({contents:[{parts:safe}], generationConfig:{responseMimeType:'application/json'}})});
    if (r.status === 404) { model = null; throw new Fail('Model Gemini không còn dùng được, hãy thử lại.', 502); }
    if (!r.ok) throw new Fail('Gemini báo lỗi ' + r.status, r.status === 429 || r.status >= 500 ? 429 : 502);
    const j = await r.json();
    const text = j.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') || '';
    try { return json({data: JSON.parse(text.replace(/^```json|```$/g,'').trim())}); }
    catch { throw new Fail('Gemini trả về dữ liệu không đọc được. Hãy thử lại.', 502); }
  });

  const postModel3d = wrap(async req => {
    const token = process.env.HF_TOKEN;
    if (!token) throw new Fail('Máy chủ chưa có HF_TOKEN. Xem HUONG_DAN.md.', 503);
    const {id} = await req.json();
    const it = find((await read()).lib, id);
    if (!url(it.image)) throw new Fail('Thiết bị chưa có ảnh.');
    let file;
    try {
      const {Client, handle_file} = await gradio();
      const image = await (await fetch(it.image)).blob();
      const app = await Client.connect('trellis-community/TRELLIS', {token});
      try { await app.predict('/start_session', []); } catch {}
      const pre = (await app.predict('/preprocess_image', [handle_file(image)])).data[0];
      const res = (await app.predict('/generate_and_extract_glb', {image: handle_file(pre.url), multiimages: [], seed: 0,
        ss_guidance_strength: 7.5, ss_sampling_steps: 12, slat_guidance_strength: 3, slat_sampling_steps: 12,
        multiimage_algo: 'stochastic', mesh_simplify: 0.95, texture_size: 1024})).data;
      file = res[2] || res[1];
    } catch (e) { throw new Fail('Không dựng được 3D (hết lượt miễn phí hoặc máy dựng bận): ' + String(e.message || e.title || '').slice(0,150), 429); }
    const r = await fetch(file.url, {headers:{Authorization:'Bearer ' + token}});
    if (!r.ok) throw new Fail('Không tải được mô hình 3D (' + r.status + ').', 502);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 40_000_000) throw new Fail('Mô hình 3D quá lớn.', 502);
    const glb = await store(buf);
    return json({item: await mutate(lib => Object.assign(find(lib, id), {glb}))});
  });

  const getStatus = wrap(async () => json({storage: !!process.env.BLOB_READ_WRITE_TOKEN || !!process.env.BLOB_STORE_ID, gemini: !!process.env.GEMINI_API_KEY, hf: !!process.env.HF_TOKEN}));
  return {getLibrary, postLibrary, postMedia, postGemini, postModel3d, getStatus};
}
