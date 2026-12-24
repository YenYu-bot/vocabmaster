// 課程練習一場的規則（純函式）：出題、作答、結果、接續檢查。畫面在 views/course-run.mjs。
// 練習、遊戲、單元闖關、考試都不加正式積分，也不改 sr、daily_progress、quiz_stats、複習本。

// [id, 名稱, 說明, 圖示]（照第 5 版原型）。看圖選字、聽音選圖、圖卡在沒有圖的字改名（看中文選字、聽音選意思、中文卡），見 ui/prompt.mjs
export const PRACTICE = Object.freeze([
  ['card', '圖卡', '看中文想單字，下一步才出現答案', '🃏'], ['blocks', '拼字積木', '聽整個單字，把積木排成完整單字', '🧱'], ['type', '打字拼字', '看中文聽音，把字打出來', '⌨️'],
  ['scramble', '字母重組', '把打散的字母排回去', '🔤'], ['pic', '看圖選字', '四選一', '🖼️'], ['listen', '聽音選圖', '聽單字，選出意思', '🎧'], ['mc', '看英文選中文', '看單字，選出意思', '🈶'],
]);
export const CONTEXT = Object.freeze(['context', '語境填詞', '閱讀挖空例句，填入本課單字', '🧩']);
export const GAMES = Object.freeze([['match', '翻牌配對', '中文和英文配成一對', '🎴'], ['rain', '單字雨', '落地前把字打出來', '🌧️'], ['hang', '猜字母', '氣球飛走前猜出單字', '🎈']]);
export const QUEST = Object.freeze(['quest', '單元闖關', '分關卡作答，答錯的字變成魔王', '🗺️']);

export function gameName(key) {
  const [k, id] = String(key || '').split(':');
  if (k === 'exam') return '考試';
  if (k === 'q') return QUEST[1];
  return ((k === 'g' ? GAMES : [...PRACTICE, CONTEXT]).find(g => g[0] === id) || [0, '練習'])[1];
}

// 一題一個 [單字ID, 題型]。考試：選意思和打字拼字輪流（照原型）。
export function buildQuestions(kind, id, ids) {
  if (kind === 'exam') return ids.map((w, i) => [w, i % 2 ? 'type' : 'mc']);
  return ids.map(w => [w, id]);
}

// 作答當下就記，重新整理後答過的題不能重答
export function answer(st, ok, given) {
  if (st.ans.length >= st.qs.length) return st;
  return { ...st, ans: [...st.ans, { ok: !!ok, given: String(given ?? '').slice(0, 40) }] };
}

export const firstTry = st => st.ans.filter(a => a.ok).length;
export function wrongIds(st) {
  const out = [];
  st.qs.forEach((q, i) => { if (st.ans[i] && !st.ans[i].ok && !out.includes(q[0])) out.push(q[0]); });
  return out;
}
export const finished = st => st.ans.length >= st.qs.length;

// 提前交卷：沒作答的題算錯（考試紀錄的 total 不變）
export function submitEarly(st) {
  const ans = st.ans.slice();
  while (ans.length < st.qs.length) ans.push({ ok: false, given: '（沒作答）' });
  return { ...st, ans };
}

// 接續：題目要都是這本課本現在還有的字，答題數不能超過題數；對不上就丟掉。
export function validRun(st, wordIds) {
  if (!st || typeof st !== 'object' || !Array.isArray(st.qs) || !st.qs.length || !Array.isArray(st.ans)) return null;
  const ids = new Set(wordIds);
  if (!st.qs.every(q => Array.isArray(q) && ids.has(q[0]))) return null;
  if (st.ans.length > st.qs.length) return null;
  if (st.kind === 'exam' && !/_[A-Za-z0-9]{16}$/.test(st.examId || '')) return null;
  if (st.fixQ && !st.fixQ.every(q => ids.has(q[0]))) return null;
  return st;
}

// 「上次做到…」
export function runWhere(st) {
  if (!st) return '';
  if (st.phase === 'saving') return '考完了，成績還沒存好';
  if (st.phase === 'result') return '已經做完，可以看結果';
  if (st.phase === 'fix') return '錯題訂正中';
  if (st.phase === 'boss') return `魔王關還剩 ${new Set((st.fixQ || []).map(q => q[0])).size} 個字`;
  return `第 ${Math.min(st.ans.length + 1, st.qs.length)} / ${st.qs.length} 題`;
}
