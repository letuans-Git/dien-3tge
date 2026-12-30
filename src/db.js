// Thư viện lưu ngay trên máy (IndexedDB)
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('tkddd', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('devices', {keyPath:'id'}).createIndex('key','key',{unique:true});
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run(mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction('devices', mode), req = fn(t.objectStore('devices'));
    t.oncomplete = () => ok(req.result); t.onerror = t.onabort = () => no(t.error);
  });
}
export const all = () => run('readonly', s => s.getAll());
export const get = id => run('readonly', s => s.get(id));
export const byKey = key => run('readonly', s => s.index('key').get(key));
export const put = d => run('readwrite', s => s.put(d));
export const del = id => run('readwrite', s => s.delete(id));
