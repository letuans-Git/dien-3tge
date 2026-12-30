import {TYPES, FIELDS, clean, specKey, headline, summary} from './core.js';
import * as db from './db.js';
import * as ai from './ai.js';
import {viewer, dims} from './models3d.js';

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
const urls = new Set(); const blobURL = b => { const u = URL.createObjectURL(b); urls.add(u); return u; };
function log(msg) { const p = $('#log'); p.hidden = false; p.prepend(el('div', {textContent: new Date().toLocaleTimeString('vi') + '  ' + msg})); }
let busy = false;
async function job(fn) {
  if (busy) return alert('Đang chạy một việc khác, vui lòng chờ xong.');
  busy = true; document.body.classList.add('busy');
  try { await fn(); } catch (e) { console.error(e); log('Lỗi: ' + e.message); alert(e.message); }
  finally { busy = false; document.body.classList.remove('busy'); }
}

// ---------- Lưu thư viện, không trùng quy cách ----------
export async function save(info, extra = {}) {
  const d = clean(info), key = specKey(d);
  if (await db.byKey(key)) return null;
  const item = {id: crypto.randomUUID(), key, ...d, image: null, credit: null, glb: null, checked: false, created: Date.now(), ...extra};
  try { await db.put(item); } catch (e) { if (e?.name === 'ConstraintError') return null; throw e; }
  navigator.storage?.persist?.();
  await render(); return item;
}
let quotaStop = false;
async function auto3D(item) {
  if (!item.image || item.glb || quotaStop || ai.cfg.get('auto3d','1') !== '1' || !ai.cfg.get('hf')) return;
  try { item.glb = await ai.photoTo3D(item.image, log); await db.put(item); log('Đã dựng 3D từ ảnh: ' + item.name); }
  catch (e) {
    const m = String(e.message || e.title || JSON.stringify(e));
    if (/quota|exceeded|GPU|429|metadata/i.test(m)) { quotaStop = true; log('Tạm dừng dựng 3D từ ảnh (hết lượt miễn phí hoặc máy dựng không phản hồi). Thiết bị vẫn có mô hình 3D theo quy cách.'); }
    else log('Không dựng được 3D từ ảnh (' + m.slice(0,120) + '). Dùng mô hình theo quy cách.');
  }
}

// ---------- Chức năng 1: sưu tầm ----------
async function collect() {
  const cmd = $('#cmd').value.trim();
  if (!cmd) return alert('Nhập lệnh, ví dụ: Sưu tầm MCB 1P và 2P thông dụng');
  quotaStop = false;
  await job(async () => {
    log('Đang lập danh sách thiết bị…');
    const have = (await db.all()).map(d => d.name).join('; ').slice(0,4000);
    const res = await ai.gemini([{text: ai.planPrompt(cmd, have)}], log);
    const list = (res.devices || []).slice(0,12); let added = 0, skipped = 0;
    for (const raw of list) {
      const d = clean(raw);
      if (await db.byKey(specKey(d))) { skipped++; log('Bỏ qua (đã có cùng quy cách): ' + d.name); continue; }
      log('Đang tìm ảnh miễn phí: ' + d.name);
      let pic = null;
      try { pic = await ai.pickImage(d, await ai.findImages(String(raw.query || TYPES[d.type].ten)), log); }
      catch (e) { log('Không kiểm được ảnh: ' + e.message); }
      const item = await save(d, pic ? {image: pic.blob, credit: {source:pic.source, license:pic.license, author:pic.author, page:pic.page}} : {});
      if (!item) { skipped++; continue; }
      added++; log('Đã lưu: ' + item.name + (pic ? '' : ' (chưa có ảnh)'));
      await auto3D(item); await render();
    }
    log(`Xong. Thêm ${added} thiết bị, bỏ qua ${skipped} thiết bị trùng.`);
  });
}

// ---------- Chức năng 2: nhận diện từ ảnh / sơ đồ ----------
async function detect(files) {
  if (!files.length) return;
  quotaStop = false;
  await job(async () => {
    let added = 0, skipped = 0, n = 0;
    for (const file of files) {
      log(`Đang nhận diện ảnh ${++n}/${files.length}…`);
      let img;
      try { img = await ai.shrink(file, 1600); } catch { log('Không đọc được ảnh: ' + file.name); continue; }
      const res = await ai.gemini([{text: ai.detectPrompt()}, {inline_data:{mime_type:'image/jpeg', data: await ai.toBase64(img)}}], log);
      if (!res.devices?.length) log('Không thấy thiết bị điện nào trong ảnh này.');
      for (const raw of res.devices || []) {
        const d = clean(raw);
        if (await db.byKey(specKey(d))) { skipped++; log('Đã có trong thư viện: ' + d.name); continue; }
        let pic = null, credit = null;
        if (!res.is_diagram && Array.isArray(raw.box) && raw.box.length === 4) {
          pic = await ai.shrink(img, 800, raw.box.map(Number)); credit = {source:'Ảnh do thợ điện đưa vào'};
        } else {
          try {
            const c = await ai.pickImage(d, await ai.findImages(String(raw.query || TYPES[d.type].ten)), log);
            if (c) { pic = c.blob; credit = {source:c.source, license:c.license, author:c.author, page:c.page}; }
          } catch (e) { log('Không tìm được ảnh: ' + e.message); }
        }
        const item = await save(d, {image: pic, credit});
        if (!item) { skipped++; continue; }
        added++; log('Đã nhận diện và lưu: ' + item.name);
        await auto3D(item); await render();
      }
    }
    log(`Xong. Thêm ${added} thiết bị, ${skipped} thiết bị đã có.`);
  });
}

// ---------- Thư viện ----------
async function render() {
  const q = $('#search').value.trim().toLowerCase(), type = $('#filter').value, list = await db.all();
  const shown = list.filter(d => (!type || d.type === type) && (!q || (d.name + ' ' + d.brand + ' ' + summary(d)).toLowerCase().includes(q))).sort((a,b) => b.created - a.created);
  urls.forEach(u => URL.revokeObjectURL(u)); urls.clear();
  $('#count').textContent = `${shown.length}/${list.length} thiết bị`;
  $('#grid').replaceChildren(...shown.map(d => el('button', {className:'card', onclick: () => detail(d.id)},
    d.image ? el('img', {src: blobURL(d.image), alt: d.name}) : el('div', {className:'noimg', textContent:'3D'}),
    el('b', {textContent: d.name}), el('span', {textContent: headline(d)}),
    el('small', {className: d.checked ? 'ok' : 'warn', textContent: (d.glb ? '3D từ ảnh · ' : '3D theo quy cách · ') + (d.checked ? 'Đã kiểm tra' : 'Chưa kiểm tra')}))));
  if (!shown.length) $('#grid').append(el('p', {textContent: list.length ? 'Không có thiết bị phù hợp.' : 'Thư viện đang trống. Nhập lệnh sưu tầm, đưa ảnh vào, hoặc bấm "Thêm tay".'}));
}

let view;
async function detail(id) {
  const d = await db.get(id), dlg = $('#detail'), stage = el('div', {className:'stage'});
  let showAI = !!d.glb, img = d.image ? URL.createObjectURL(d.image) : null;
  const note = el('p', {className:'hint'});
  const draw = async () => {
    try { await view.show(d, showAI ? d.glb : null); } catch { showAI = false; await view.show(d, null); }
    note.textContent = showAI ? 'Mô hình AI dựng từ ảnh: hình dáng và tỷ lệ có thể sai.' :
      (dims(d).real ? 'Mô hình vẽ theo kích thước ghi bên dưới (cần đối chiếu catalogue).' : 'Mô hình vẽ theo kích thước ước lệ.');
  };
  const pickFile = (accept, fn) => { const i = el('input', {type:'file', accept, onchange: () => i.files[0] && fn(i.files[0])}); i.click(); };
  const rows = [['Loại', TYPES[d.type].ten], d.brand && ['Hãng', d.brand], ...Object.entries(d.specs).map(([k,v]) => [FIELDS[k][0], v + ' ' + FIELDS[k][1]]),
    d.size.w && ['Kích thước R×C×S', `${d.size.w} × ${d.size.h || '?'} × ${d.size.d || '?'} mm`], !d.specs.power && ['Công suất', 'Không áp dụng hoặc chưa rõ'], d.note && ['Ghi chú', d.note]].filter(Boolean);
  const credit = d.credit && el('p', {className:'hint'}, 'Ảnh: ' + [d.credit.source, d.credit.author, d.credit.license].filter(Boolean).join(' · ') + ' ',
    /^https:\/\//.test(d.credit.page || '') ? el('a', {href:d.credit.page, target:'_blank', rel:'noopener noreferrer', textContent:'Xem nguồn'}) : null);
  const btn = (t, onclick, cls='') => el('button', {textContent:t, onclick, className:cls});
  dlg.replaceChildren(el('h2', {textContent: d.name}), stage, note,
    el('div', {className:'row'}, btn('Xoay / dừng', () => view.spin()),
      d.glb && btn('Đổi kiểu 3D', () => { showAI = !showAI; draw(); }),
      d.image && btn('Dựng 3D từ ảnh', () => job(async () => { d.glb = await ai.photoTo3D(d.image, m => { log(m); note.textContent = m; }); await db.put(d); showAI = true; await draw(); render(); })),
      btn('Nhập file .glb', () => pickFile('.glb', async f => { if (f.size > 40e6) return alert('File lớn hơn 40 MB.'); d.glb = f; await db.put(d); showAI = true; draw(); render(); })),
      btn('Đổi ảnh', () => pickFile('image/*', async f => { d.image = await ai.shrink(f, 800); d.credit = {source:'Ảnh do thợ điện đưa vào'}; await db.put(d); close(); render(); detail(id); }))),
    el('table', {}, ...rows.map(([k,v]) => el('tr', {}, el('th', {textContent:k}), el('td', {textContent:String(v)})))),
    img ? el('img', {src:img, className:'photo', alt:d.name}) : null, credit,
    el('div', {className:'row'},
      btn(d.checked ? 'Bỏ đánh dấu kiểm tra' : 'Đã đối chiếu nhãn', async () => { d.checked = !d.checked; await db.put(d); close(); render(); detail(id); }, 'primary'),
      btn('Sửa', () => { close(); edit(d); }),
      btn('Xóa', async () => { if (confirm('Xóa "' + d.name + '" khỏi thư viện?')) { await db.del(id); close(); render(); } }, 'danger'),
      btn('Đóng', () => close())));
  const cleanup = () => { view?.dispose(); view = null; if (img) URL.revokeObjectURL(img); img = null; };
  const close = () => { cleanup(); dlg.close(); };
  dlg.onclose = () => { if (!dlg.open) cleanup(); };
  dlg.showModal(); view = viewer(stage); await draw();
}

function edit(d) {
  const dlg = $('#editor'), form = el('form', {method:'dialog'});
  const field = (label, input) => el('label', {}, label, input);
  const type = el('select', {name:'type'}, ...Object.entries(TYPES).map(([k,v]) => el('option', {value:k, textContent:v.ten}))); type.value = d?.type || 'mcb';
  const inp = (name, value = '') => el('input', {name, value});
  const specs = el('div', {className:'grid2'});
  const drawSpecs = () => specs.replaceChildren(...[...new Set([...TYPES[type.value].key, 'power', 'voltage', 'current', ...(type.value === d?.type ? Object.keys(d.specs) : [])])].map(k =>
    field(FIELDS[k][0] + (FIELDS[k][1] ? ` (${FIELDS[k][1]})` : ''), inp('s_' + k, d?.specs[k] ?? ''))));
  type.onchange = drawSpecs; drawSpecs();
  form.append(el('h2', {textContent: d ? 'Sửa thiết bị' : 'Thêm thiết bị'}), field('Loại', type), field('Tên', inp('name', d?.name)), field('Hãng', inp('brand', d?.brand)), specs,
    el('div', {className:'grid2'}, field('Rộng (mm)', inp('w', d?.size.w ?? '')), field('Cao (mm)', inp('h', d?.size.h ?? '')), field('Sâu (mm)', inp('dd', d?.size.d ?? ''))),
    field('Ghi chú', inp('note', d?.note)),
    el('div', {className:'row'}, el('button', {className:'primary', value:'ok', textContent:'Lưu'}), el('button', {type:'button', textContent:'Hủy', onclick: () => dlg.close()})));
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const info = clean({type:f.type, name:f.name, brand:f.brand, note:f.note, size:{w:f.w, h:f.h, d:f.dd},
      specs: Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('s_')).map(([k,v]) => [k.slice(2), v]))});
    const key = specKey(info), other = await db.byKey(key);
    if (other && other.id !== d?.id) return alert('Đã có thiết bị cùng quy cách: ' + other.name);
    if (d) await db.put({...d, ...info, key}); else await save(info);
    dlg.close(); render();
  };
  dlg.replaceChildren(form); dlg.showModal();
}

// ---------- Sao lưu ----------
const dataURL = b => b && new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); });
async function fromDataURL(s, mime) { if (typeof s !== 'string' || !s.startsWith('data:')) return null; const b = await (await fetch(s)).blob(); return mime ? new Blob([b], {type:mime}) : b; }
async function exportLib() {
  const out = [];
  for (const d of await db.all()) out.push({...d, image: await dataURL(d.image), glb: await dataURL(d.glb)});
  const a = el('a', {href: URL.createObjectURL(new Blob([JSON.stringify({app:'tkddd', devices: out})], {type:'application/json'})), download:'thu-vien-thiet-bi.json'});
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importLib(file) {
  await job(async () => {
    const j = JSON.parse(await file.text()); if (!Array.isArray(j.devices)) throw new Error('File sao lưu không đúng.');
    let n = 0;
    for (const x of j.devices) {
      if (await save(x, {image: await fromDataURL(x.image), glb: await fromDataURL(x.glb), checked: !!x.checked,
        credit: x.credit && {source:String(x.credit.source||''), license:String(x.credit.license||''), author:String(x.credit.author||''), page:String(x.credit.page||'')}})) n++;
    }
    log(`Đã khôi phục ${n} thiết bị.`);
  });
}

// ---------- Khởi động ----------
$('#filter').append(...Object.entries(TYPES).map(([k,v]) => el('option', {value:k, textContent:v.ten})));
$('#collect').onclick = collect;
for (const id of ['#photos','#camera']) $(id).onchange = e => { const f = [...e.target.files]; e.target.value = ''; detect(f); };
$('#add').onclick = () => edit();
$('#search').oninput = render; $('#filter').onchange = render;
$('#export').onclick = exportLib;
$('#import').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importLib(f); };
$('#gemini').value = ai.cfg.get('gemini'); $('#hf').value = ai.cfg.get('hf'); $('#auto3d').checked = ai.cfg.get('auto3d','1') === '1';
$('#saveKeys').onclick = () => job(async () => {
  ai.cfg.set('gemini', $('#gemini').value.trim()); ai.cfg.set('hf', $('#hf').value.trim()); ai.cfg.set('auto3d', $('#auto3d').checked ? '1' : '0'); ai.cfg.set('model','');
  if ($('#gemini').value.trim()) { const m = await ai.listModels($('#gemini').value.trim()); log('Khóa Gemini hợp lệ, tìm thấy ' + m.length + ' model Flash.'); }
  alert('Đã lưu cài đặt trên máy này.');
});
window.addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
