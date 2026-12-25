// 合成資料層的「集合」（資料契約：vm_tasks、vm_task_runs、vm_task_progress、vm_reward_settings、vm_reward_ledger、vm_reward_totals）。
// 每個集合一格 localStorage（{ID: 資料}）。學生的學習紀錄（vm_users）不在這裡：獎勵不碰學習紀錄。
// query：[[欄位, '==' | 'array-contains' | 'array-contains-any', 值], …] 全部符合才回傳（和 Firestore 查詢一樣）。
// tx：照 Firestore transaction——先讀（記下讀到的內容）、算、最後一起寫；寫之前再讀一次，讀過的文件被別的分頁改了就整個重跑（最多 5 次）。
// 寫入時 SERVER_TIME 換成那一刻的 now()、DELETE_FIELD 拿掉那個鍵（features/contract/server-time.mjs），和正式資料層一樣。
// 寫不進去（儲存空間滿了）丟錯，不假裝存好。
import { readJSON, writeJSON, PREFIX } from './store.mjs';
import { resolveSentinels } from '../features/contract/server-time.mjs';

const clone = v => (v == null ? v ?? null : JSON.parse(JSON.stringify(v)));
export const collectionKey = col => `${PREFIX}.synthetic.col.${col}`;
const match = (d, [f, op, v]) => (op === '==' ? d[f] === v : op === 'array-contains' ? Array.isArray(d[f]) && d[f].includes(v)
  : op === 'array-contains-any' ? Array.isArray(d[f]) && Array.isArray(v) && v.some(x => d[f].includes(x)) : false);

export function syntheticStore({ storage, now = () => Date.now() }) {
  const read = col => readJSON(storage, collectionKey(col), {}) || {};
  const one = (col, id) => read(col)[id] ?? null;
  const put = (col, v) => { if (!writeJSON(storage, collectionKey(col), v)) throw Object.assign(new Error('synthetic storage write failed'), { code: 'unavailable' }); };
  return {
    async get(col, id) { return clone(one(col, id)); },
    async query(col, filters) { return Object.entries(read(col)).filter(([, d]) => d && filters.every(w => match(d, w))).map(([id, d]) => ({ id, ...clone(d) })); },
    async tx(fn) {
      for (let attempt = 0; ; attempt++) {
        const seen = new Map(), writes = [], watched=[];
        const t = {
          // 和 Firestore 一樣：transaction 要先讀完才能寫（寫了以後再讀就丟錯，合成資料層才抓得到正式版會壞的順序）
          watch(read){if(writes.length)throw Error('transaction already writing');const value=read();watched.push([read,JSON.stringify(value)]);return clone(value);},
          async get(col, id) { if (writes.length) throw Object.assign(new Error('transactions require all reads to be executed before all writes'), { code: 'invalid-argument' }); const v = one(col, id); seen.set(col + '/' + id, JSON.stringify(v ?? null)); return clone(v); },
          set(col, id, data) { writes.push(['set', col, id, data]); },
          update(col, id, data) { writes.push(['update', col, id, data]); },
          // platform-14：set＋merge（沒有就建；有就只改給的欄位，INCREMENT 照原本的值加）
          merge(col, id, data) { writes.push(['merge', col, id, data]); },
        };
        const r = await fn(t);
        const stale = watched.some(([read,was])=>JSON.stringify(read())!==was)||[...seen].some(([k, v]) => { const i = k.indexOf('/'); return JSON.stringify(one(k.slice(0, i), k.slice(i + 1)) ?? null) !== v; });
        if (stale) { if (attempt >= 4) throw Object.assign(new Error('synthetic transaction: too much contention'), { code: 'aborted' }); continue; }
        const cols = {}, at = now();
        for (const [op, col, id, data] of writes) {
          const c = (cols[col] ||= read(col));
          if (op === 'update' && !c[id]) throw Object.assign(new Error(`no document ${col}/${id}`), { code: 'not-found' });
          const d = resolveSentinels(clone(data), { time: () => at, del: undefined, prev: c[id] || null });
          if (op === 'set') { c[id] = d; continue; }
          // update／merge：「a.b」這種欄位路徑改 map 裡的一個鍵（和 Firestore updateDoc 一樣）；DELETE_FIELD 拿掉
          const next = { ...(c[id] || {}) };
          for (const [k, v] of Object.entries(d)) {
            if (k.includes('.')) { const [a, b] = k.split('.'); next[a] = { ...(next[a] || {}), [b]: v }; } else next[k] = v;
          }
          Object.keys(data).filter(k => data[k] && data[k].__vm === 'deleteField').forEach(k => delete next[k]);
          c[id] = next;
        }
        Object.entries(cols).forEach(([col, v]) => put(col, v));
        return r;
      }
    },
  };
}
