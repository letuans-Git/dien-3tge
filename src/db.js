// Kho dùng chung trên máy chủ; giữ một bản danh sách trên máy để xem khi mất mạng
import {api} from './ai.js';
let lib = {items:[], settings:{auto3d:true}};
try { lib = JSON.parse(localStorage.getItem('tk_cache')) || lib; } catch {}
export let offline = false;
const keep = () => { try { localStorage.setItem('tk_cache', JSON.stringify(lib)); } catch {} };
export async function refresh() {
  try { lib = await api('library'); offline = false; keep(); } catch (e) { offline = true; throw e; }
}
export const all = () => lib.items.filter(d => !d.deleted);
export const trash = () => lib.items.filter(d => d.deleted);
export const get = id => lib.items.find(d => d.id === id);
export const byKey = key => all().find(d => d.key === key);
export const settings = () => lib.settings;
function merge(item) {
  if (!item) return item;
  const i = lib.items.findIndex(x => x.id === item.id);
  if (i < 0) lib.items.push(item); else lib.items[i] = item;
  keep(); return item;
}
export const add = async item => merge((await api('library', {action:'add', item})).item);
export const update = async d => merge((await api('library', {action:'update', id:d.id, item:d})).item);
export const remove = async id => merge((await api('library', {action:'delete', id})).item);
export const restore = async id => merge((await api('library', {action:'restore', id})).item);
export const setAuto3d = async v => { lib.settings = (await api('library', {action:'settings', auto3d:v})).settings; keep(); };
export const upload = async blob => blob ? (await api('media', blob, true)).url : null;
export const model3d = async id => merge((await api('model3d', {id})).item);
