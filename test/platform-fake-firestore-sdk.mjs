// 測試用：Firebase JS SDK（firebase/firestore 模組式介面）最小的記憶體版，只有資料契約方法用到的那幾個函式。沒有規則、沒有網路。
// runTransaction：先讀後寫；讀過的文件在提交前被改了就整個重跑（和 Firestore 一樣），測「同時領兩次只成功一次」。
const clone = v => JSON.parse(JSON.stringify(v));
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
      for (const [p, v] of docs) if (p.startsWith(pre) && !p.slice(pre.length).includes('/') && q.ws.every(w => w.op === '==' && v[w.field] === w.value)) out.push(snap(p, v));
      return { size: out.length, docs: out };
    },
    async setDoc(ref, data) { docs.set(ref.path, clone(data)); },
    async updateDoc(ref, data) { if (!docs.has(ref.path)) throw Object.assign(new Error('no doc'), { code: 'not-found' }); docs.set(ref.path, { ...docs.get(ref.path), ...clone(data) }); },
    serverTimestamp: () => Date.now(),
    async runTransaction(_db, fn) {
      for (let i = 0; i < 5; i++) {
        const seen = new Map(), writes = [];
        const t = {
          async get(ref) { const v = docs.get(ref.path); seen.set(ref.path, JSON.stringify(v ?? null)); return snap(ref.path, v); },
          set(ref, data) { writes.push([ref.path, clone(data), false]); },
          update(ref, data) { writes.push([ref.path, clone(data), true]); },
        };
        const r = await fn(t);
        await new Promise(res => setTimeout(res, 0));   // 讓另一個 transaction 有機會插進來
        if ([...seen].some(([p, v]) => JSON.stringify(docs.get(p) ?? null) !== v)) continue;
        for (const [p, d, up] of writes) { if (up && !docs.has(p)) throw Object.assign(new Error('no doc ' + p), { code: 'not-found' }); docs.set(p, up ? { ...docs.get(p), ...d } : d); }
        return r;
      }
      throw Object.assign(new Error('too much contention'), { code: 'aborted' });
    },
  };
  return { db, fs: api };
}
