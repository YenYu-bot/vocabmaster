// 合成資料層的「集合」（platform-12 資料契約：vm_tasks、vm_task_runs、vm_task_progress、vm_reward_settings、vm_reward_ledger）。
// 每個集合一格 localStorage（{ID: 資料}）；vm_users 走合成資料層原本的學習紀錄（loadUser／patchUser）。
// tx：照 Firestore transaction——先讀（記下讀到的內容）、算、最後一起寫；寫之前再讀一次，讀過的文件被別的分頁改了就整個重跑（最多 5 次）。
// 寫不進去（儲存空間滿了）丟錯，不假裝存好。
import { readJSON, writeJSON, PREFIX } from './store.mjs';

const clone = v => (v == null ? v ?? null : JSON.parse(JSON.stringify(v)));
export const collectionKey = col => `${PREFIX}.synthetic.col.${col}`;

export function syntheticStore({ storage, loadUser, patchUser }) {
  const read = col => readJSON(storage, collectionKey(col), {}) || {};
  const one = (col, id) => (col === 'vm_users' ? loadUser(id) : read(col)[id] ?? null);
  const put = (col, v) => { if (!writeJSON(storage, collectionKey(col), v)) throw Object.assign(new Error('synthetic storage write failed'), { code: 'unavailable' }); };
  return {
    async get(col, id) { return clone(one(col, id)); },
    async list(col, field, value) { return Object.values(read(col)).filter(d => d && d[field] === value).map(clone); },
    async tx(fn) {
      for (let attempt = 0; ; attempt++) {
        const seen = new Map(), writes = [];
        const t = {
          async get(col, id) { const v = one(col, id); seen.set(col + '/' + id, JSON.stringify(v ?? null)); return clone(v); },
          set(col, id, data) { writes.push(['set', col, id, clone(data)]); },
          update(col, id, data) { writes.push(['update', col, id, clone(data)]); },
        };
        const r = await fn(t);
        const stale = [...seen].some(([k, v]) => { const i = k.indexOf('/'); return JSON.stringify(one(k.slice(0, i), k.slice(i + 1)) ?? null) !== v; });
        if (stale) { if (attempt >= 4) throw Object.assign(new Error('synthetic transaction: too much contention'), { code: 'aborted' }); continue; }
        const cols = {};
        for (const [op, col, id, data] of writes) {
          if (col === 'vm_users') { patchUser(id, data); continue; }
          const c = (cols[col] ||= read(col));
          if (op === 'update' && !c[id]) throw Object.assign(new Error(`no document ${col}/${id}`), { code: 'not-found' });
          c[id] = op === 'set' ? data : { ...c[id], ...data };
        }
        Object.entries(cols).forEach(([col, v]) => put(col, v));
        return r;
      }
    },
  };
}
