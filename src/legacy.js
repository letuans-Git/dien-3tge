// Đọc thư viện bản cũ (lưu riêng trên máy) để chuyển lên kho chung
export async function readLocal() {
  try {
    if (indexedDB.databases && !(await indexedDB.databases()).some(d => d.name === 'tkddd')) return [];
    const db = await new Promise((ok, no) => { const r = indexedDB.open('tkddd'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      r.onupgradeneeded = () => r.result.createObjectStore('devices', {keyPath:'id'}); });
    return await new Promise((ok, no) => { const q = db.transaction('devices').objectStore('devices').getAll(); q.onsuccess = () => { ok(q.result); db.close(); }; q.onerror = () => no(q.error); });
  } catch { return []; }
}
