// 正式資料層（Firestore，只在 Emulator、預設不開）的資料契約方法：老師任務、每課獎勵。
// 邏輯和合成資料層同一份（data/contract-methods.mjs），這裡只把 store 接到 Firestore：
//   get＝getDoc；query＝where(…)（== 和 array-contains-any）；tx＝runTransaction（先讀後寫）。
//   寫入時 SERVER_TIME → serverTimestamp()（規則用 == request.time 比對）、DELETE_FIELD → deleteField()；讀回來的 Timestamp 一律轉成毫秒。
// 規則在 bhcs-system（firestore.rules 的「新平台資料契約」段落），測試用的複本是 test/fixtures/bhcs-firestore.rules；
//   test/platform-firestore.emu.cjs 在 Emulator 上用真的規則跑這些方法。
import { clone, toMillis, rethrow } from './base.mjs';
import { contractMethods } from '../contract-methods.mjs';
import { resolveSentinels } from '../../features/contract/server-time.mjs';

const isTime = v => v && typeof v === 'object' && (typeof v.toMillis === 'function' || (typeof v.seconds === 'number' && typeof v.nanoseconds === 'number' && Object.keys(v).length === 2));
// Timestamp → 毫秒（頂層欄位；契約的時間欄位都在頂層）
function plain(d) {
  if (!d) return null;
  const out = {};
  for (const [k, v] of Object.entries(d)) out[k] = isTime(v) ? toMillis(v) : clone(v);
  return out;
}

export function firestoreStore(c) {
  const { io, fs } = c;
  const data = s => (s && s.exists() ? plain(s.data()) : null);
  const write = d => resolveSentinels(d, { time: () => fs.serverTimestamp(), del: fs.deleteField ? fs.deleteField() : undefined, inc: n => fs.increment(n) });
  const what = (col, id) => `${col}/${id}`;
  return {
    async get(col, id) { return data(await io.get(io.ref(col, id)).catch(e => rethrow(e, what(col, id)))); },
    async query(col, filters) {
      const q = fs.query(io.col(col), ...filters.map(([f, op, v]) => fs.where(f, op, v)));
      const s = await io.list(q, `${col}?${filters.map(x => x[0]).join('&')}`).catch(e => rethrow(e, col + ' query'));
      return s.docs.map(d => ({ id: d.id, ...plain(d.data()) }));
    },
    tx: fn => io.tx(async w => fn({
      get: async (col, id) => data(await w.get(io.ref(col, id))),
      // null＝刪掉這份文件（和合成資料層一樣）
      set: (col, id, d) => (d === null ? w.delete(io.ref(col, id)) : w.set(io.ref(col, id), write(d))),
      update: (col, id, d) => w.update(io.ref(col, id), write(d)),
      merge: (col, id, d) => w.set(io.ref(col, id), write(d), { merge: true }),
    })).catch(e => rethrow(e, 'contract write')),
  };
}
// platform-14：wordPool(scope)＝範圍的題庫（實例凍結這一天的字）；legacyScore(學號)＝舊積分（學生本人、主管讀得到 vm_users）
export const firestoreContractMethods = (c, classStudents, { wordPool, legacyScore, materialReader, practiceValidator } = {}) => contractMethods({ store: firestoreStore(c), getActor: () => c.actor, now: c.now, classStudents, wordPool, legacyScore,materialReader,practiceValidator });
