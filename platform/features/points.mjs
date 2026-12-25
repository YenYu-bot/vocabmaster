// 正式積分（純函式）：照 VocabMaster app.js 原本的加分規則，不改、不重算已經拿到的分數。
//   今日任務：測驗第一次答對每題 10 分（features/today-task.mjs finishPatch；完成課程 +50 已於 2026-12-24 決定取消，見 docs/platform-feature-inventory.md）。
//   逾期複習（補複習）：照 taskFinish 的 kind==='overdue'——第一次答對每題 10 分；改這批字的複習排程（nextSR）、quiz_stats 累加、答錯的字加入複習本；
//     不寫 daily_progress、known、completed_courses，不算成就（app.js 1478 startOverdueReview、2578 taskFinish）。
//   自由測驗：照 prepareQuizScore——每答一題就存：quiz_stats 那個字 attempts+1（答對 correct+1）；答對加 10 分，同一天（台灣日期）
//     自由測驗最多拿 100 分（practice.pts，FREE_QUIZ_DAILY_CAP）；答錯而且不在複習本就加進複習本。不改複習排程、不改已學會。
//   文法：照 finishGrammarQuiz——一組做完才存；答對每題 5 分；同一組文法題一天只算第一次拿到分數的那一次（practice.g），
//     拿到 0 分（全錯）不算「已拿過」；只寫 score、practice。
//   practice＝{d:台灣日期, pts:自由測驗今天拿的分數, g:[今天已拿分的文法題組]}，自由測驗和文法共用，換一天就從頭算（照舊）。
//
// 新平台多的一層（不改規則，只防重複）：每一次提交帶自己的 opId，記在學習紀錄的 point_ops（最近 POINT_OPS_MAX 筆），
//   同一個 opId 第二次就不動——重送、存進去了但回應掉了、重新整理後補存、兩個分頁拿到同一份作答，都只加一次。
//   point_ops 也是積分紀錄（我的學習、老師端的報表用）：{id, src, pts, day, classId, at}。舊的分數沒有這種紀錄，不補、不重算。
//   逾期複習另外檢查：這批字現在還是逾期的才算（另一個分頁先補過了，排程已經往後排，這一次就不加分、不改排程）。
// 正式資料層要在 Firestore runTransaction 裡用同一套函式（data/vocabmaster.mjs），規則要允許 point_ops、practice 欄位（bhcs-system 另開 PR）。
import { nextSR } from '../../modules/daily-task.js';
import { srKey } from '../data/adapter.mjs';
import { memberIds } from './course-words.mjs';

export const POINTS = Object.freeze({ daily: 10, overdue: 10, quiz: 10, grammar: 5 });
export const FREE_QUIZ_DAILY_CAP = 100;
export const POINT_OPS_MAX = 300;
export const SRC_NAME = Object.freeze({ overdue: '逾期複習', quiz: '自由測驗', grammar: '文法練習' });

const clone = v => JSON.parse(JSON.stringify(v ?? null));
const OP_RE = /^[\w-]{1,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const opsOf = u => (Array.isArray(u?.point_ops) ? u.point_ops : []);
export const hasOp = (u, id) => opsOf(u).some(o => o && o.id === id);
const pushOp = (u, entry) => [...opsOf(u), entry].slice(-POINT_OPS_MAX);
// 同一個 opId 已經記過：回傳那一次拿到的分數（重送、回應掉了再存一次時，畫面照那一次顯示）
const seen = (u, id) => { const o = opsOf(u).find(x => x && x.id === id); return o ? { applied: false, reason: 'done', gain: o.pts || 0 } : null; };
const todayPractice = (u, today) => (u?.practice?.d === today ? u.practice : { d: today, pts: 0 });

// 逾期複習：今天排不下、nextDate 已經過了的字（照 getOverdueReviewWords：最早逾期的先，同一天的照 level 小的先；畢業的不算；今天任務裡的字不算）
export function overdueWords({ user, classId, courses, words, today, exclude = new Set() }) {
  const list = [];
  // 這些課程（含單元引用）有的字，一個字只算一次
  const inCourse = memberIds(courses, words), seen = new Set();
  words.forEach(w => {
    if (!inCourse.has(w.id) || exclude.has(w.id) || seen.has(w.id)) return;
    seen.add(w.id);
    const e = user?.sr?.[srKey(classId, w.id)] || user?.sr?.[w.id];
    if (e && e.nextDate && !e.grad && e.nextDate < today) list.push({ w, nextDate: e.nextDate, level: e.level || 0 });
  });
  list.sort((a, b) => (a.nextDate !== b.nextDate ? (a.nextDate < b.nextDate ? -1 : 1) : a.level - b.level));
  return list.map(x => x.w);
}

export function overdueDeltaProblem(d) {
  if (!d || typeof d !== 'object') return 'no delta';
  if (typeof d.opId !== 'string' || !OP_RE.test(d.opId)) return 'no op id';
  if (typeof d.classId !== 'string' || !d.classId) return 'no class';
  if (!DAY_RE.test(d.today || '')) return 'bad day';
  if (!Array.isArray(d.wordIds) || !d.wordIds.length || !d.st || !Array.isArray(d.st.quiz) || !Array.isArray(d.st.ans) || d.st.ans.length !== d.st.quiz.length) return 'bad answers';
  const ids = new Set(d.wordIds);
  if (!d.st.quiz.every(q => Array.isArray(q) && ids.has(q[0]))) return 'quiz word not in batch';
  return '';
}

// delta：{opId, classId, today, intervals, wordIds, st:{quiz:[[id,type]], ans:[{ok,given}], forgot:[id]}}
export function mergeOverdueReview(latest, delta, at = 0) {
  const u = latest || {};
  const dup = seen(u, delta.opId); if (dup) return dup;
  // 這批字有任何一個已經不是逾期了（另一個分頁、另一場補複習先排好了）：整批不算，避免同一批字加兩次分
  const stale = delta.wordIds.some(id => { const e = u.sr?.[srKey(delta.classId, id)] || u.sr?.[id]; return !e || e.grad || !(e.nextDate < delta.today); });
  if (stale) return { applied: false, reason: 'stale', gain: 0 };
  const { st } = delta, okN = st.ans.filter(a => a.ok).length;
  const wrong = []; st.ans.forEach((a, i) => { const id = st.quiz[i][0]; if (!a.ok && !wrong.includes(id)) wrong.push(id); });
  const forgot = new Set([...(st.forgot || []), ...wrong]), quizzed = new Set(st.quiz.map(q => q[0]));
  const sr = { ...(u.sr || {}) }, graduated = [];
  delta.wordIds.forEach(id => {
    const k = srKey(delta.classId, id), cur = sr[k] || sr[id] || null;
    const next = nextSR(cur, forgot.has(id) ? 'miss' : quizzed.has(id) ? 'ok' : 'skip', delta.today, delta.intervals);
    if (next.grad && !cur?.grad) graduated.push(id);
    sr[k] = next;
  });
  const qs = { ...(u.quiz_stats || {}) };
  st.quiz.forEach((q, i) => { const e = { attempts: 0, correct: 0, ...(qs[q[0]] || {}) }; e.attempts++; if (st.ans[i].ok) e.correct++; qs[q[0]] = e; });
  const nb = [...(u.notebook || [])]; wrong.forEach(id => { if (!nb.includes(id)) nb.push(id); });
  const gain = okN * POINTS.overdue;
  const patch = { sr, quiz_stats: qs, notebook: nb, score: (u.score || 0) + gain,
    point_ops: pushOp(u, { id: delta.opId, src: 'overdue', pts: gain, day: delta.today, classId: delta.classId, at, n: st.quiz.length, ok: okN }) };
  return { applied: true, patch, gain, okN, total: st.quiz.length, wrong, graduated, forgot: [...forgot] };
}

export function quizOpProblem(op) {
  if (!op || typeof op !== 'object') return 'no op';
  if (typeof op.opId !== 'string' || !OP_RE.test(op.opId)) return 'no op id';
  if (typeof op.wid !== 'string' || !op.wid) return 'no word';
  if (typeof op.ok !== 'boolean') return 'no answer';
  if (!DAY_RE.test(op.today || '')) return 'bad day';
  return '';
}

// 自由測驗一題：op＝{opId, wid, ok, today, classId, courseId}
export function mergeQuizAnswer(latest, op, at = 0) {
  const u = latest || {};
  const dup = seen(u, op.opId); if (dup) return dup;
  const stats = u.quiz_stats || {}, prev = stats[op.wid] || { attempts: 0, correct: 0 };
  const patch = { quiz_stats: { ...stats, [op.wid]: { attempts: prev.attempts + 1, correct: prev.correct + (op.ok ? 1 : 0) } } };
  let gain = 0, capped = false, toNotebook = false;
  if (op.ok) {
    const pr = todayPractice(u, op.today);
    gain = (pr.pts || 0) < FREE_QUIZ_DAILY_CAP ? POINTS.quiz : 0;
    capped = !gain;
    if (gain) { patch.score = (u.score || 0) + gain; patch.practice = { ...clone(pr), d: op.today, pts: (pr.pts || 0) + gain }; }
  } else if (!(u.notebook || []).includes(op.wid)) {
    patch.notebook = [...(u.notebook || []), op.wid]; toNotebook = true;
  }
  patch.point_ops = pushOp(u, { id: op.opId, src: 'quiz', pts: gain, day: op.today, classId: String(op.classId || ''), at });
  return { applied: true, patch, gain, capped, toNotebook };
}
export const quizPointsLeft = (u, today) => Math.max(0, FREE_QUIZ_DAILY_CAP - (todayPractice(u, today).pts || 0));

export function grammarOpProblem(op) {
  if (!op || typeof op !== 'object') return 'no op';
  if (typeof op.opId !== 'string' || !OP_RE.test(op.opId)) return 'no op id';
  if (typeof op.setId !== 'string' || !op.setId) return 'no set';
  if (!Number.isInteger(op.total) || op.total < 1 || !Number.isInteger(op.correct) || op.correct < 0 || op.correct > op.total) return 'bad count';
  if (!DAY_RE.test(op.today || '')) return 'bad day';
  return '';
}

// 文法一組做完：op＝{opId, setId, correct, total, today, classId}
export function mergeGrammarSet(latest, op, at = 0) {
  const u = latest || {};
  const dup = seen(u, op.opId); if (dup) return dup;
  const pr = todayPractice(u, op.today), scored = Array.isArray(pr.g) ? pr.g : [];
  const already = scored.includes(op.setId), gain = already ? 0 : op.correct * POINTS.grammar;
  const patch = {};
  if (gain > 0) { patch.score = (u.score || 0) + gain; patch.practice = { ...clone(pr), d: op.today, g: [...scored, op.setId] }; }
  patch.point_ops = pushOp(u, { id: op.opId, src: 'grammar', pts: gain, day: op.today, classId: String(op.classId || ''), at, set: op.setId });
  return { applied: true, patch, gain, already };
}
export const grammarScoredToday = (u, setId, today) => (todayPractice(u, today).g || []).includes(setId);

// 積分紀錄：今日任務（從 daily_progress 的 quizCorrect 算，舊資料也有）＋新平台記下來的 point_ops。照日期新到舊。
//   classId 給了就只列那一班的今日任務和在那一班做的練習（老師端用）；舊的、沒有紀錄的加分（例如以前的自由測驗）不在這裡，只在總分裡。
export function pointsHistory(u, { classId = '', limit = 60 } = {}) {
  const rows = [];
  Object.entries(u?.daily_progress || {}).forEach(([k, d]) => {
    const m = /^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (!m || !d?.quizDone || (classId && m[1] !== classId)) return;
    rows.push({ day: m[2], classId: m[1], src: 'daily', name: '今日任務', pts: (d.quizCorrect || 0) * POINTS.daily, note: `第一次答對 ${d.quizCorrect || 0} / ${d.quizTotal || 0}`, at: 0 });
  });
  opsOf(u).forEach(o => {
    if (!o || (classId && o.classId !== classId)) return;
    rows.push({ day: o.day, classId: o.classId, src: o.src, name: SRC_NAME[o.src] || o.src, pts: o.pts || 0, note: o.src === 'overdue' ? `第一次答對 ${o.ok ?? '?'} / ${o.n ?? '?'}` : '', at: o.at || 0, set: o.set });
  });
  rows.sort((a, b) => (a.day !== b.day ? (a.day < b.day ? 1 : -1) : (b.at || 0) - (a.at || 0)));
  return rows.slice(0, limit);
}
