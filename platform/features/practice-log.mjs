// 錯題分三件事記，互不影響（照第 5 版原型）：
//   錯題紀錄 mistakes：答錯就記一筆，訂正後也保留（老師看易錯字用），最多 50 筆。
//   待訂正 pending：還沒訂正對的字；訂正答對就移出。
//   複習排程 sr：只有今日任務會改，課程練習、遊戲、單元闖關、考試、訂正都不動。
// 每個帳號、每個班各一份，透過資料層存（合成資料存在本機，key 帶帳號和班級）。

// 寫入一律走資料層的原子提交 commitPracticeLog（platform-7-tab）：提交那一刻讀最新的一份，只併進這一次的變更，
//   每一次變更帶自己的 ID（opId），記在 ops 裡；同一個 ID 重送（存進去了但回應掉了、重新整理後補存）不會再記一次。
//   以前畫面是「讀整份 → 改 → 整份寫回」，兩個分頁同時做完，後寫的就把先寫的錯字蓋掉。
export const emptyLog = () => ({ mistakes: [], pending: {} });
export const MAX_MISTAKES = 50;
export const MAX_OPS = 200;   // 記得最近幾次變更的 ID（重送通常是幾秒、幾分鐘內，夠用）

export function normalizeLog(log) {
  const l = log && typeof log === 'object' ? log : {};
  const out = { mistakes: Array.isArray(l.mistakes) ? l.mistakes.slice(0, MAX_MISTAKES) : [], pending: l.pending && typeof l.pending === 'object' ? { ...l.pending } : {} };
  const ops = Array.isArray(l.ops) ? l.ops.filter(x => typeof x === 'string').slice(-MAX_OPS) : [];
  if (ops.length) out.ops = ops;
  return out;
}

// 一次記好幾個答錯的字。from：哪裡答錯（課程練習、課程考試、單元闖關…）。pend＝false：已經在當場訂正完（例如闖關的魔王關）。
// units：每個字的來源單元（學生實際從哪一課選的，features/course-select.mjs sourceUnits；platform-11），和 ids 一樣長；沒有就記 ''。
export function addMistakes(log, ids, { from, at, courseId = '', courseIds = null, units = [], pend = true }) {
  const l = normalizeLog(log);
  const unitOf = i => String(units[i] || '');
  const courseOf = i => courseIds ? courseIds[i] : courseId;
  const add = ids.map((id, i) => ({ id, from, at, courseId: courseOf(i), unitId: unitOf(i) }));
  l.mistakes = [...add.reverse(), ...l.mistakes].slice(0, MAX_MISTAKES);
  if (pend) ids.forEach((id, i) => { l.pending[id] = { n: (l.pending[id]?.n || 0) + 1, from, courseId: courseOf(i), unitId: unitOf(i) }; });
  return l;
}

export function markFixed(log, id) {
  const l = normalizeLog(log);
  delete l.pending[id];
  return l;
}

export const pendingIds = log => Object.keys(normalizeLog(log).pending);

// 一次變更的 ID（存在作答狀態裡，重送用同一個）
export function newOpId(prefix = 'op') {
  const C = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const cr = globalThis.crypto && globalThis.crypto.getRandomValues ? globalThis.crypto.getRandomValues(new Uint32Array(12)) : null;
  let s = '';
  for (let i = 0; i < 12; i++) s += C[(cr ? cr[i] : Math.floor(Math.random() * 2 ** 32)) % C.length];
  return `${prefix}-${s}`;
}

// 一次變更：{ opId, add?:{ids,from,at,courseId,units?,pend}, fixed?:[單字ID] }。資料層收到前先檢查
export function practiceOpProblem(op) {
  if (!op || typeof op !== 'object') return 'no op';
  if (typeof op.opId !== 'string' || !/^[\w-]{1,64}$/.test(op.opId)) return 'no op id';
  if (op.add && (!Array.isArray(op.add.ids) || !op.add.ids.every(id => typeof id === 'string'))) return 'bad ids';
  if (op.add && op.add.units != null && (!Array.isArray(op.add.units) || op.add.units.length !== op.add.ids.length || !op.add.units.every(u => typeof u === 'string' && u.length <= 64))) return 'bad units';
  if (op.add && op.add.courseIds != null && (!Array.isArray(op.add.courseIds) || op.add.courseIds.length !== op.add.ids.length || !op.add.courseIds.every(c => typeof c === 'string' && c.length > 0 && c.length <= 128) || !Array.isArray(op.add.units) || op.add.units.some(u => !u))) return 'bad course sources';
  if (op.fixed && (!Array.isArray(op.fixed) || !op.fixed.every(id => typeof id === 'string'))) return 'bad fixed';
  if (!op.add && !op.fixed) return 'empty op';
  return '';
}

// 在最新的那一份上併進這一次的變更；這個 ID 已經記過就不動
export function mergePracticeLog(latest, op) {
  const l = normalizeLog(latest), ops = l.ops || [];
  if (ops.includes(op.opId)) return { applied: false, log: l };
  let next = l;
  if (op.add && op.add.ids.length) next = addMistakes(next, op.add.ids, { from: String(op.add.from || ''), at: String(op.add.at || ''), courseId: String(op.add.courseId || ''), courseIds: Array.isArray(op.add.courseIds) ? op.add.courseIds : null, units: Array.isArray(op.add.units) ? op.add.units : [], pend: op.add.pend !== false });
  for (const id of op.fixed || []) next = markFixed(next, id);
  next.ops = [...ops, op.opId].slice(-MAX_OPS);
  return { applied: true, log: next };
}
