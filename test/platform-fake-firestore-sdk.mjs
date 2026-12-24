// 測試用：Firebase JS SDK（firebase/firestore 模組式介面）最小的記憶體版，只有資料契約方法用到的那幾個函式。沒有規則、沒有網路。
// runTransaction：先讀後寫；讀過的文件在提交前被改了就整個重跑（和 Firestore 一樣），測「同時領兩次只成功一次」。
const clone = v => JSON.parse(JSON.stringify(v));
const DEL = '__fake_delete__', TS = '__fake_server_time__';
// serverTimestamp()：同一次寫入（一個 transaction、一個 setDoc）裡全部一樣，和 Firestore 的 request.time 一樣
const stamp = (d, t) => JSON.parse(JSON.stringify(d), (k, v) => (v === TS ? t : v));
// update：頂層欄位整個換掉；deleteField() 拿掉那個欄位；「a.b」改 map 裡的一個鍵；increment(n) 照原本的值加（platform-14）
const isInc = v => v && typeof v === 'object' && typeof v.__fakeInc === 'number';
const merged = (old, d, t = Date.now()) => {
  const out = { ...(old || {}) };
  for (const [k, v0] of Object.entries(d)) {
    const v = isInc(v0) ? v0 : stamp({ v: v0 }, t).v;
    if (k.includes('.')) { const [a, b] = k.split('.'); out[a] = { ...(out[a] || {}), [b]: isInc(v) ? ((out[a] || {})[b] || 0) + v.__fakeInc : v }; }
    else out[k] = isInc(v) ? (Number(out[k]) || 0) + v.__fakeInc : v;
  }
  Object.keys(out).forEach(k => { if (out[k] === DEL) delete out[k]; }); return out;
};
const ok = (v, w) => (w.op === '==' ? v[w.field] === w.value : w.op === 'array-contains' ? (v[w.field] || []).includes(w.value)
  : w.op === 'array-contains-any' ? (v[w.field] || []).some(x => w.value.includes(x)) : false);
export function createFakeFirestore() {
  const docs = new Map(), db = { docs };
  const snap = (path, v) => ({ id: path.split('/').pop(), ref: { path }, exists: () => v !== undefined, data: () => (v === undefined ? undefined : clone(v)) });
  const api = {
    doc: (_db, ...parts) => ({ path: parts.join('/'), id: parts[parts.length - 1] }),
    collection: (_db, ...parts) => ({ path: parts.join('/') }),
    where: (field, op, value) => ({ field, op, value }),
    query: (col, ...ws) => ({ col, ws }),
    async getDoc(ref) { return snap(ref.path, docs.get(ref.path)); },
    async getDocs(q) {
      const pre = q.col.path + '/', out = [];
      for (const [p, v] of docs) if (p.startsWith(pre) && !p.slice(pre.length).includes('/') && q.ws.every(w => ok(v, w))) out.push(snap(p, v));
      return { size: out.length, docs: out };
    },
    async setDoc(ref, data) { docs.set(ref.path, stamp(data, Date.now())); },
    async updateDoc(ref, data) { if (!docs.has(ref.path)) throw Object.assign(new Error('no doc'), { code: 'not-found' }); docs.set(ref.path, merged(docs.get(ref.path), data)); },
    serverTimestamp: () => TS,
    deleteField: () => DEL,
    increment: n => ({ __fakeInc: n }),
    async runTransaction(_db, fn) {
      for (let i = 0; i < 5; i++) {
        const seen = new Map(), writes = [];
        const t = {
          async get(ref) { if (writes.length) throw Object.assign(new Error('Firestore transactions require all reads to be executed before all writes.'), { code: 'invalid-argument' }); const v = docs.get(ref.path); seen.set(ref.path, JSON.stringify(v ?? null)); return snap(ref.path, v); },
          set(ref, data, opt) { writes.push([ref.path, clone(data), opt && opt.merge ? 'merge' : false]); },
          update(ref, data) { writes.push([ref.path, clone(data), true]); },
        };
        const r = await fn(t);
        await new Promise(res => setTimeout(res, 0));   // 讓另一個 transaction 有機會插進來
        if ([...seen].some(([p, v]) => JSON.stringify(docs.get(p) ?? null) !== v)) continue;
        const t0 = Date.now();
        for (const [p, d, up] of writes) { if (up === true && !docs.has(p)) throw Object.assign(new Error('no doc ' + p), { code: 'not-found' }); docs.set(p, up ? merged(docs.get(p), d, t0) : stamp(d, t0)); }
        return r;
      }
      throw Object.assign(new Error('too much contention'), { code: 'aborted' });
    },
  };
  return { db, fs: api };
}
