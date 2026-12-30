// Loại thiết bị và các thông số quyết định "cùng quy cách"
export const TYPES = {
  mcb:         {ten:'MCB (aptomat tép)',       key:['poles','current','curve','breakingKA']},
  mccb:        {ten:'MCCB (aptomat khối)',     key:['poles','current','breakingKA']},
  rcbo:        {ten:'RCBO / RCCB (chống giật)',key:['poles','current','residualMA','variant']},
  socket:      {ten:'Ổ cắm',                   key:['gangs','current','voltage','variant']},
  switch:      {ten:'Công tắc',                key:['gangs','current','ways','variant']},
  cable:       {ten:'Dây / cáp điện',          key:['cores','section','variant']},
  lamp:        {ten:'Đèn',                     key:['power','variant']},
  fan:         {ten:'Quạt',                    key:['power','variant']},
  tv:          {ten:'Tivi',                    key:['inches','power']},
  fridge:      {ten:'Tủ lạnh',                 key:['liters','power']},
  washer:      {ten:'Máy giặt',                key:['kg','power']},
  ac:          {ten:'Điều hòa',                key:['btu','power','variant']},
  waterheater: {ten:'Bình nóng lạnh',          key:['liters','power']},
  pump:        {ten:'Máy bơm',                 key:['power','variant']},
  meter:       {ten:'Công tơ điện',            key:['poles','current']},
  contactor:   {ten:'Khởi động từ / rơ le',    key:['poles','current','variant']},
  other:       {ten:'Thiết bị khác',           key:['power','current','variant']},
};
export const FIELDS = {
  poles:['Số cực','P'], current:['Dòng định mức','A'], curve:['Đặc tính cắt',''], breakingKA:['Dòng cắt','kA'],
  residualMA:['Dòng rò','mA'], gangs:['Số ổ / số phím',''], ways:['Số chiều',''], cores:['Số lõi',''],
  section:['Tiết diện','mm²'], voltage:['Điện áp','V'], power:['Công suất','W'], inches:['Cỡ màn hình','inch'],
  liters:['Dung tích','L'], kg:['Khối lượng giặt','kg'], btu:['Công suất lạnh','BTU/h'], variant:['Kiểu / biến thể',''],
};
export const NUMERIC = ['poles','current','breakingKA','residualMA','gangs','ways','cores','section','voltage','power','inches','liters','kg','btu'];

const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9.]+/g,' ').trim();

// Làm sạch dữ liệu lấy từ AI hoặc file nhập: chỉ giữ trường đã biết, đúng kiểu
export function clean(raw = {}) {
  const d = { type: Object.hasOwn(TYPES, raw.type) ? raw.type : 'other',
    name: String(raw.name || '').slice(0,120), brand: String(raw.brand || '').slice(0,60),
    note: String(raw.note || '').slice(0,500), specs: {}, size: {} };
  const s = raw.specs || {};
  for (const k of Object.keys(FIELDS)) {
    let v = s[k];
    if (v === undefined || v === null || v === '') continue;
    if (NUMERIC.includes(k)) { v = Number(String(v).replace(',','.').replace(/[^0-9.]/g,'')); if (!(v > 0)) continue; }
    else v = String(v).slice(0,60);
    d.specs[k] = v;
  }
  for (const k of ['w','h','d']) { const v = Number(raw.size?.[k]); if (v > 0 && v < 5000) d.size[k] = v; }
  if (!d.name) d.name = TYPES[d.type].ten;
  return d;
}

// Hai thiết bị trùng khi cùng loại và cùng quy cách (không xét hãng)
export function specKey(d) {
  const parts = TYPES[d.type].key.map(k => d.specs[k] === undefined ? '' : norm(d.specs[k]));
  return parts.some(Boolean) ? d.type + '|' + parts.join('|') : d.type + '|name|' + norm(d.name);
}

export function summary(d) {
  return Object.entries(d.specs).map(([k,v]) => `${FIELDS[k][0]}: ${v}${FIELDS[k][1] ? ' ' + FIELDS[k][1] : ''}`).join(' · ');
}
// Dòng ngắn hiển thị trên thẻ: công suất hoặc dòng định mức
export function headline(d) {
  const s = d.specs, a = [];
  if (s.power) a.push(s.power + ' W');
  if (s.poles) a.push(s.poles + 'P');
  if (s.current) a.push((s.curve || '') + s.current + 'A');
  if (s.cores && s.section) a.push(`${s.cores}×${s.section} mm²`);
  else if (s.section) a.push(s.section + ' mm²');
  if (s.residualMA) a.push(s.residualMA + ' mA');
  if (s.inches) a.push(s.inches + '"');
  if (s.liters) a.push(s.liters + ' L');
  if (s.kg) a.push(s.kg + ' kg');
  if (s.btu) a.push(s.btu + ' BTU');
  if (s.voltage) a.push(s.voltage + ' V');
  return a.join(' · ') || 'Chưa rõ công suất / quy cách';
}
