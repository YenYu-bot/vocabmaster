// 錯題分三件事記，互不影響（照第 5 版原型）：
//   錯題紀錄 mistakes：答錯就記一筆，訂正後也保留（老師看易錯字用），最多 50 筆。
//   待訂正 pending：還沒訂正對的字；訂正答對就移出。
//   複習排程 sr：只有今日任務會改，課程練習、遊戲、單元闖關、考試、訂正都不動。
// 每個帳號、每個班各一份，透過資料層存（合成資料存在本機，key 帶帳號和班級）。

export const emptyLog = () => ({ mistakes: [], pending: {} });
export const MAX_MISTAKES = 50;

export function normalizeLog(log) {
  const l = log && typeof log === 'object' ? log : {};
  return { mistakes: Array.isArray(l.mistakes) ? l.mistakes.slice(0, MAX_MISTAKES) : [], pending: l.pending && typeof l.pending === 'object' ? { ...l.pending } : {} };
}

// 一次記好幾個答錯的字。from：哪裡答錯（課程練習、課程考試、單元闖關…）。pend＝false：已經在當場訂正完（例如闖關的魔王關）。
export function addMistakes(log, ids, { from, at, courseId = '', pend = true }) {
  const l = normalizeLog(log);
  const add = ids.map(id => ({ id, from, at, courseId }));
  l.mistakes = [...add.reverse(), ...l.mistakes].slice(0, MAX_MISTAKES);
  if (pend) ids.forEach(id => { l.pending[id] = { n: (l.pending[id]?.n || 0) + 1, from, courseId }; });
  return l;
}

export function markFixed(log, id) {
  const l = normalizeLog(log);
  delete l.pending[id];
  return l;
}

export const pendingIds = log => Object.keys(normalizeLog(log).pending);
