// 排名（純函式）。照 VocabMaster app.js 的排名摘要 vm_rank/{學號}：{ name, score, classes, learned, done, updatedAt, week, weekBase }。
//   name 只放遮過的名字（rankName：王小明 → 王○明），自己那一列才顯示自己的全名；
//   本週＝score − weekBase（同一週才算），週一（台灣時間）換週（rankWeek）；全校只列前 30（SCHOOL_RANK_LIMIT）。
// 學生讀不到別人的學習紀錄，只讀這份摘要。正式版由 Firestore 規則 vmRankName()、vmRankWeekOk() 檢查。
// platform-14（docs/platform-data-contract.md §10.3.5）：總點數＝舊積分 score＋已確認獎勵 rewardTotal（規則：永遠等於總覽 vm_reward_totals/{學號}.total）；
//   班級、全校排名用總點數；本週照舊只算舊積分本週多的（weekBase 只跟 score）。全校前 30 的查詢照舊用 score 排序取 30 筆（已知限制）。
export const rankPoints = r => (Number(r.score) || 0) + (Number(r.rewardTotal) || 0);
export const SCHOOL_RANK_LIMIT = 30;
export const RANK_MODES = Object.freeze([['class', '班級排名'], ['week', '本週原有練習積分'], ['school', '全校前 30']]);

export function rankName(n) { const c = [...String(n || '')]; return c.length <= 1 ? c.join('') : c.length === 2 ? c[0] + '○' : c[0] + '○' + c.at(-1); }
export function rankWeek(t = Date.now()) { return Math.floor((t - 316800000) / 604800000); }
export function weekGain(r, w) { return r.week === w && typeof r.weekBase === 'number' ? Math.max(0, (Number(r.score) || 0) - r.weekBase) : 0; }
const byScore = (a, b) => rankPoints(b) - rankPoints(a) || a.id.localeCompare(b.id);

// 摘要的形狀（給合成資料層和測試）：名字一律遮過
export function rankSummary({ id, name, score, classes, known, completed, week, weekBase, updatedAt, rewardTotal = 0 }) {
  return { id, name: name ? rankName(name) : id, score: Number(score) || 0, classes: [...(classes || [])], learned: Object.keys(known || {}).length,
    done: (completed || []).length, updatedAt, week, weekBase, ...(rewardTotal ? { rewardTotal } : {}) };
}

// 畫面上的排行：mode＝class（這一班）、week（這一班本週多拿的分數）、school（全校前 30）
export function rankRows(docs, mode, { classId, week, me }) {
  let rows = docs.filter(r => mode === 'school' || (r.classes || []).includes(classId));
  if (mode === 'week') rows = rows.slice().sort((a, b) => weekGain(b, week) - weekGain(a, week) || byScore(a, b));
  else rows = rows.slice().sort(mode === 'school' ? (a, b) => rankPoints(b) - rankPoints(a) || b.id.localeCompare(a.id) : byScore);
  if (mode === 'school') rows = rows.slice(0, SCHOOL_RANK_LIMIT);
  return rows.map((r, i) => ({ id: r.id, pos: i + 1, isMe: r.id === me?.id, name: r.id === me?.id ? me.name || r.name : r.name || r.id,
    pts: mode === 'week' ? weekGain(r, week) : rankPoints(r), learned: Number(r.learned) || 0, done: Number(r.done) || 0 }));
}

// 全校榜只發布最少的遮罩摘要；不包含班級、單項積分、其他個資。
export function schoolRankSnapshot(docs) {
  return docs.slice().sort((a,b) => rankPoints(b)-rankPoints(a) || b.id.localeCompare(a.id)).slice(0,SCHOOL_RANK_LIMIT).map(r => ({
    id: r.id, name: rankName(r.name || r.id), score: rankPoints(r), learned: Number(r.learned)||0, done: Number(r.done)||0
  }));
}
