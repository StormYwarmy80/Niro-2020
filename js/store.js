// Everything stays in this browser. Demo records live in their own database so they can never mix with the car's.
const STORES = ['checks', 'drives', 'service', 'scans'];
export class Store {
  constructor(demo) { this.name = demo ? 'niro-demo' : 'niro'; }
  open() {
    return this.db ??= new Promise((ok, no) => {
      const q = indexedDB.open(this.name, 2);
      q.onupgradeneeded = () => STORES.forEach(s => { if (!q.result.objectStoreNames.contains(s)) q.result.createObjectStore(s, { keyPath: 'id' }); });
      q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
    });
  }
  async #run(store, mode, fn) {
    const db = await this.open();
    return new Promise((ok, no) => { const tx = db.transaction(store, mode), r = fn(tx.objectStore(store)); tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => no(tx.error); });
  }
  all(s) { return this.#run(s, 'readonly', o => o.getAll()).then(a => a.sort((x, y) => x.id - y.id)); }
  put(s, v) { return this.#run(s, 'readwrite', o => o.put(v)); }
  del(s, id) { return this.#run(s, 'readwrite', o => o.delete(id)); }
  async backup() { const o = { app: 'niro-health', version: 1 }; for (const s of STORES) o[s] = await this.all(s); return o; }
  async restore(o) {
    o = { scans: [], ...o }; // older backups have no scans
    if (o?.app !== 'niro-health' || !STORES.every(s => Array.isArray(o[s]) && o[s].every(r => Number.isFinite(r?.id)))) throw new Error('That is not a Niro Health backup.');
    for (const s of STORES) for (const r of o[s]) await this.put(s, r);
  }
}
