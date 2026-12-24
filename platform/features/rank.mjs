// 排名（純函式）。照 VocabMaster app.js 的排名摘要 vm_rank/{學號}：{ name, score, classes, learned, done, updatedAt, week, weekBase }。
//   name 只放遮過的名字（rankName：王小明 → 王○明），自己那一列才顯示自己的全名；
//   本週＝score − weekBase（同一週才算），週一（台灣時間）換週（rankWeek）；全校只列前 30（SCHOOL_RANK_LIMIT）。
// 學生讀不到別人的學習紀錄，只讀這份摘要。正式版由 Firestore 規則 vmRankName()、vmRankWeekOk() 檢查。
export const SCHOOL_RANK_LIMIT = 30;
export const RANK_MODES = Object.freeze([['class', '班級排名'], ['week', '本週'], ['school', '全校前 30']]);

export function rankName(n) { const c = [...String(n || '')]; return c.length <= 1 ? c.join('') : c.length === 2 ? c[0] + '○' : c[0] + '○' + c.at(-1); }
export function rankWeek(t = Date.now()) { return Math.floor((t - 316800000) / 604800000); }
export function weekGain(r, w) { return r.week === w && typeof r.weekBase === 'number' ? Math.max(0, (Number(r.score) || 0) - r.weekBase) : 0; }
const byScore = (a, b) => (b.score || 0) - (a.score || 0) || a.id.localeCompare(b.id);

// 摘要的形狀（給合成資料層和測試）：名字一律遮過
export function rankSummary({ id, name, score, classes, known, completed, week, weekBase, updatedAt }) {
  return { id, name: name ? rankName(name) : id, score: Number(score) || 0, classes: [...(classes || [])], learned: Object.keys(known || {}).length,
    done: (completed || []).length, updatedAt, week, weekBase };
}

// 畫面上的排行：mode＝class（這一班）、week（這一班本週多拿的分數）、school（全校前 30）
export function rankRows(docs, mode, { classId, week, me }) {
  let rows = docs.filter(r => mode === 'school' || (r.classes || []).includes(classId));
  if (mode === 'week') rows = rows.slice().sort((a, b) => weekGain(b, week) - weekGain(a, week) || byScore(a, b));
  else rows = rows.slice().sort(byScore);
  if (mode === 'school') rows = rows.slice(0, SCHOOL_RANK_LIMIT);
  return rows.map((r, i) => ({ id: r.id, pos: i + 1, isMe: r.id === me?.id, name: r.id === me?.id ? me.name || r.name : r.name || r.id,
    pts: mode === 'week' ? weekGain(r, week) : Number(r.score) || 0, learned: Number(r.learned) || 0, done: Number(r.done) || 0 }));
}
