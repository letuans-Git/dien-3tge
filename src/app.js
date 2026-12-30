import {TYPES, FIELDS, clean, specKey, headline, summary} from './core.js';
import * as db from './db.js';
import * as ai from './ai.js';
import {readLocal} from './legacy.js';
import {viewer, dims} from './models3d.js';

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
const fetchBlob = async u => { const r = await fetch(u); if (!r.ok) throw new Error('Không tải được file từ kho.'); return r.blob(); };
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
  const d = clean(info);
  if (db.byKey(specKey(d))) return null;
  const {image, glb, ...rest} = extra;
  const item = await db.add({...d, ...rest, image: await db.upload(image), glb: await db.upload(glb)});
  render(); return item;
}
let quotaStop = false;
async function auto3D(item) {
  if (!item.image || item.glb || quotaStop || !db.settings().auto3d) return;
  log('Đang dựng 3D từ ảnh, khoảng 1–3 phút: ' + item.name);
  try { await db.model3d(item.id); log('Đã dựng 3D từ ảnh: ' + item.name); }
  catch (e) { quotaStop = true; log(e.message + ' Thiết bị vẫn có mô hình 3D theo quy cách.'); }
}

// ---------- Chức năng 1: sưu tầm ----------
async function collect() {
  const cmd = $('#cmd').value.trim();
  if (!cmd) return alert('Nhập lệnh, ví dụ: Sưu tầm MCB 1P và 2P thông dụng');
  quotaStop = false;
  await job(async () => {
    log('Đang lập danh sách thiết bị…');
    await db.refresh();
    const have = db.all().map(d => d.name).join('; ').slice(0,4000);
    const res = await ai.gemini([{text: ai.planPrompt(cmd, have)}], log);
    const list = (res.devices || []).slice(0,12); let added = 0, skipped = 0;
    for (const raw of list) {
      const d = clean(raw);
      if (db.byKey(specKey(d))) { skipped++; log('Bỏ qua (đã có cùng quy cách): ' + d.name); continue; }
      log('Đang tìm ảnh miễn phí: ' + d.name);
      let pic = null;
      try { pic = await ai.pickImage(d, await ai.findImages(String(raw.query || TYPES[d.type].ten)), log); }
      catch (e) { log('Không kiểm được ảnh: ' + e.message); }
      const item = await save(d, pic ? {image: pic.blob, credit: {source:pic.source, license:pic.license, author:pic.author, page:pic.page}} : {});
      if (!item) { skipped++; continue; }
      added++; log('Đã lưu: ' + item.name + (pic ? '' : ' (chưa có ảnh)'));
      await auto3D(item); render();
    }
    log(`Xong. Thêm ${added} thiết bị, bỏ qua ${skipped} thiết bị trùng.`);
  });
}

// ---------- Chức năng 2: nhận diện từ ảnh / sơ đồ ----------
async function detect(files) {
  if (!files.length) return;
  quotaStop = false;
  await job(async () => {
    await db.refresh();
    let added = 0, skipped = 0, n = 0;
    for (const file of files) {
      log(`Đang nhận diện ảnh ${++n}/${files.length}…`);
      let img;
      try { img = await ai.shrink(file, 1600); } catch { log('Không đọc được ảnh: ' + file.name); continue; }
      const res = await ai.gemini([{text: ai.detectPrompt()}, {inline_data:{mime_type:'image/jpeg', data: await ai.toBase64(img)}}], log);
      if (!res.devices?.length) log('Không thấy thiết bị điện nào trong ảnh này.');
      for (const raw of res.devices || []) {
        const d = clean(raw);
        if (db.byKey(specKey(d))) { skipped++; log('Đã có trong thư viện: ' + d.name); continue; }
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
        await auto3D(item); render();
      }
    }
    log(`Xong. Thêm ${added} thiết bị, ${skipped} thiết bị đã có.`);
  });
}

// ---------- Thư viện ----------
function render() {
  const q = $('#search').value.trim().toLowerCase(), type = $('#filter').value, list = db.all();
  const shown = list.filter(d => (!type || d.type === type) && (!q || (d.name + ' ' + d.brand + ' ' + summary(d)).toLowerCase().includes(q))).sort((a,b) => b.created - a.created);
  $('#count').textContent = `${shown.length}/${list.length} thiết bị` + (db.offline ? ' · đang xem bản lưu, chưa nối được kho' : '');
  $('#grid').replaceChildren(...shown.map(d => el('button', {className:'card', onclick: () => detail(d.id)},
    d.image ? el('img', {src: d.image, alt: d.name, loading:'lazy'}) : el('div', {className:'noimg', textContent:'3D'}),
    el('b', {textContent: d.name}), el('span', {textContent: headline(d)}),
    el('small', {className: d.checked ? 'ok' : 'warn', textContent: (d.glb ? '3D từ ảnh · ' : '3D theo quy cách · ') + (d.checked ? 'Đã kiểm tra' : 'Chưa kiểm tra')}))));
  if (!shown.length) $('#grid').append(el('p', {textContent: list.length ? 'Không có thiết bị phù hợp.' : 'Thư viện đang trống. Nhập lệnh sưu tầm, đưa ảnh vào, hoặc bấm "Thêm tay".'}));
  $('#trash').replaceChildren(...db.trash().map(d => el('div', {className:'row'}, el('span', {textContent:d.name}),
    el('button', {textContent:'Khôi phục', onclick: () => job(async () => { await db.restore(d.id); render(); })}))));
}

let view;
async function detail(id) {
  const d = {...db.get(id)}, dlg = $('#detail'), stage = el('div', {className:'stage'});
  let showAI = !!d.glb, glbBlob = null; const img = d.image;
  const note = el('p', {className:'hint'});
  const draw = async () => {
    try { if (showAI && !glbBlob) glbBlob = await fetchBlob(d.glb); await view.show(d, showAI ? glbBlob : null); } catch { showAI = false; await view.show(d, null); }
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
      d.image && btn('Dựng 3D từ ảnh', () => job(async () => { note.textContent = 'Đang dựng 3D, khoảng 1–3 phút…'; try { Object.assign(d, await db.model3d(d.id)); } finally { glbBlob = null; showAI = !!d.glb; await draw(); render(); } })),
      btn('Nhập file .glb', () => pickFile('.glb', f => job(async () => { if (f.size > 4e6) return alert('File lớn hơn 4 MB.'); d.glb = await db.upload(f); Object.assign(d, await db.update(d)); glbBlob = f; showAI = true; await draw(); render(); }))),
      btn('Đổi ảnh', () => pickFile('image/*', f => job(async () => { d.image = await db.upload(await ai.shrink(f, 800)); d.credit = {source:'Ảnh do thợ điện đưa vào'}; await db.update(d); close(); render(); detail(id); })))),
    el('table', {}, ...rows.map(([k,v]) => el('tr', {}, el('th', {textContent:k}), el('td', {textContent:String(v)})))),
    ...[img && el('img', {src:img, className:'photo', alt:d.name}), credit].filter(Boolean),
    el('div', {className:'row'},
      btn(d.checked ? 'Bỏ đánh dấu kiểm tra' : 'Đã đối chiếu nhãn', () => job(async () => { d.checked = !d.checked; await db.update(d); close(); render(); detail(id); }), 'primary'),
      btn('Sửa', () => { close(); edit(d); }),
      btn('Xóa', () => { if (confirm('Chuyển "' + d.name + '" vào thùng rác? Mọi máy sẽ không còn thấy.')) job(async () => { await db.remove(id); close(); render(); }); }, 'danger'),
      btn('Đóng', () => close())));
  const cleanup = () => { view?.dispose(); view = null; };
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
    await job(async () => {
      if (d) await db.update({...d, ...info});
      else if (!(await save(info))) return alert('Đã có thiết bị cùng quy cách.');
      dlg.close(); render();
    });
  };
  dlg.replaceChildren(form); dlg.showModal();
}

// ---------- Sao lưu ----------
const dataURL = async u => u ? new Promise(async ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(await fetchBlob(u)); }) : null;
const fromDataURL = async s => typeof s === 'string' && s.startsWith('data:') ? (await fetch(s)).blob() : null;
async function exportLib() {
  await job(async () => {
    const out = [];
    for (const d of db.all()) out.push({...d, image: await dataURL(d.image), glb: await dataURL(d.glb)});
    const a = el('a', {href: URL.createObjectURL(new Blob([JSON.stringify({app:'tkddd', devices: out})], {type:'application/json'})), download:'thu-vien-thiet-bi.json'});
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  });
}
async function addAll(devices) {   // dùng cho khôi phục file và chuyển dữ liệu bản cũ
  let n = 0;
  for (const x of devices) {
    try {
      const image = x.image instanceof Blob ? x.image : await fromDataURL(x.image), glb = x.glb instanceof Blob ? x.glb : await fromDataURL(x.glb);
      if (await save(x, {image, glb: glb && glb.size <= 4e6 ? glb : null, checked: !!x.checked, credit: x.credit})) n++;
    } catch (e) { log('Không chuyển được "' + String(x.name) + '": ' + e.message); }
  }
  log(`Đã đưa ${n} thiết bị vào kho chung.`);
}
async function importLib(file) {
  await job(async () => {
    const j = JSON.parse(await file.text()); if (!Array.isArray(j.devices)) throw new Error('File sao lưu không đúng.');
    await db.refresh(); await addAll(j.devices);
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
$('#auto3d').onchange = e => job(() => db.setAuto3d(e.target.checked));
async function sync() {
  if (busy || $('#detail').open || $('#editor').open) return;
  try { await db.refresh(); } catch (e) { $('#status').textContent = e.message; }
  $('#auto3d').checked = db.settings().auto3d; render();
}
async function start() {
  render(); await sync();
  try {
    const s = await ai.api('status'), ok = v => v ? 'đã cấu hình' : 'CHƯA cấu hình';
    $('#status').textContent = `Kho chung: ${ok(s.storage)} · Gemini: ${ok(s.gemini)} · Hugging Face: ${ok(s.hf)}`;
  } catch (e) { $('#status').textContent = e.message; }
  const old = await readLocal();
  if (old.length) {
    const b = $('#migrate'); b.hidden = false; b.textContent = `Đưa ${old.length} thiết bị đang lưu trên máy này lên kho chung`;
    b.onclick = () => job(async () => { await db.refresh(); await addAll(old); b.hidden = true; });
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(() => { if (!document.hidden) sync(); }, 60000);
window.addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
