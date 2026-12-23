// 今日任務的規則（純函式，不碰畫面和存檔）。照 VocabMaster app.js 的 taskBuildQuiz、taskStudyMark、taskWrongList、taskFinish。
//   背誦：「還不熟」排到最後再出現一次，並算沒記住（miss）。
//   測驗：每題只算第一次作答；新字考選意思，複習過（level ≥ 1）的字輪流考拼字。
//   訂正：只考答錯的字，答錯排到最後，全對才完成；不加分、不改排程。
//   完成：積分＝第一次答對題數 × 10；不另加完成課程獎勵（2026-12-24 拿掉 +50）。
import { nextSR } from '../../modules/daily-task.js';
import { teachingSpellingBlocks } from '../../modules/syllables.js';
import { shuffle } from '../core/dom.mjs';
import { getSR, srKey } from '../data/adapter.mjs';

export const POINTS_PER_FIRST_TRY = 10;

export function startStudy(words) {
  return { stage: 'study', queue: words.map(w => w.id), si: 0, again: [], forgot: [] };
}

// ok＝記住了；false＝還不熟。回傳新狀態（不改原本的）。
export function studyMark(st, ok) {
  const s = { ...st, queue: st.queue.slice(), again: st.again.slice(), forgot: st.forgot.slice() };
  const id = s.queue[s.si];
  if (!ok) {
    if (!s.forgot.includes(id)) s.forgot.push(id);
    if (!s.again.includes(id)) { s.again.push(id); s.queue.push(id); }
  }
  s.si++;
  return s;
}
export const studyFinished = st => st.si >= st.queue.length;

// 拼字題怎麼出：兩拍以上、切法核對過的字用拼字積木，其他（一拍）打字。
export const fillRenderer = en => (teachingSpellingBlocks(en) ? 'blocks' : 'spell');

export function buildQuiz(words, user, classId, { quizCount = 0, rand = Math.random } = {}) {
  const n = quizCount || 0;
  let list;
  if (n > 0 && n > words.length) list = [...shuffle(words, rand), ...shuffle(words, rand)].slice(0, n);
  else list = shuffle(words, rand).slice(0, n > 0 ? n : words.length);
  let k = 0;
  return list.map(w => [w.id, (getSR(user, classId, w.id)?.level ?? -1) >= 1 && k++ % 2 === 1 ? 'fill' : 'mc']);
}

export function startQuiz(words, user, classId, forgot, opts) {
  return { stage: 'quiz', quiz: buildQuiz(words, user, classId, opts), ans: [], forgot: forgot.slice() };
}

// 作答當下就記（重新整理後答過的題不能重答）
export function quizAnswer(st, ok, given) {
  if (st.ans.length >= st.quiz.length) return st;
  return { ...st, ans: [...st.ans, { ok: !!ok, given: String(given ?? '') }] };
}

export function wrongList(st) {
  const seen = new Set(), out = [];
  st.ans.forEach((a, i) => { const q = st.quiz[i]; if (!a.ok && q && !seen.has(q[0])) { seen.add(q[0]); out.push({ id: q[0], type: q[1], given: a.given }); } });
  return out;
}

export function startFix(st, rand = Math.random) {
  const wrong = wrongList(st);
  return { ...st, stage: 'fix', started: false, fixQ: shuffle(wrong.map(x => [x.id, x.type]), rand), fixed: [], fixMiss: 0 };
}

// 訂正答對就移出，答錯排到最後；已經訂正好的字不會再出現。
export function fixAnswer(st, ok) {
  const fixQ = st.fixQ.slice(), q = fixQ.shift();
  if (!q) return st;
  const fixed = st.fixed.slice();
  if (ok) { if (!fixed.includes(q[0])) fixed.push(q[0]); } else fixQ.push(q);
  return { ...st, fixQ, fixed, fixMiss: st.fixMiss + (ok ? 0 : 1) };
}

export const firstTryCorrect = st => st.ans.filter(a => a.ok).length;

// 完成時一次寫入的內容（欄位照 VocabMaster taskFinish）。
export function finishPatch({ st, user, classId, key, words, courses, allWords, today, intervals }) {
  const total = st.quiz.length, okN = firstTryCorrect(st);
  const pct = total ? Math.round(okN / total * 100) : 100;
  const wrong = wrongList(st);
  const forgot = new Set([...st.forgot, ...wrong.map(x => x.id)]);
  const quizzed = new Set(st.quiz.map(q => q[0]));
  const sr = { ...(user.sr || {}) };
  const graduated = [], spotMissed = [];
  words.forEach(w => {
    const k = srKey(classId, w.id), cur = sr[k] || sr[w.id] || null;
    const outcome = forgot.has(w.id) ? 'miss' : quizzed.has(w.id) ? 'ok' : 'skip';
    const next = nextSR(cur, outcome, today, intervals);
    if (next.grad && !cur?.grad) graduated.push(w.id);
    if (cur?.grad && !next.grad) spotMissed.push(w.id);
    sr[k] = next;
  });
  const qs = { ...(user.quiz_stats || {}) };
  st.quiz.forEach((q, i) => { const e = { attempts: 0, correct: 0, ...(qs[q[0]] || {}) }; e.attempts++; if (st.ans[i]?.ok) e.correct++; qs[q[0]] = e; });
  const nb = new Set(user.notebook || []);
  wrong.forEach(x => nb.add(x.id));
  const dp = { ...(user.daily_progress || {}) };
  dp[key] = { ...(dp[key] || {}), total: words.length, done: words.length, doneIds: words.map(w => w.id), studyDone: true, quizStarted: true, quizDone: true,
    finalPct: pct, retries: wrong.length, totalWords: words.length, quizTotal: total, quizCorrect: okN, wrongWords: wrong.map(x => x.id), forgotIds: [...forgot], mode: 'normal' };
  const known = { ...(user.known || {}) }, comp = [...(user.completed_courses || [])], completedNow = [];
  words.forEach(w => { known[w.id] = true; });
  courses.forEach(c => { const ws = allWords.filter(x => x.cid === c.id); if (ws.length && ws.every(x => known[x.id]) && !comp.includes(c.id)) { comp.push(c.id); completedNow.push(c.id); } });
  const gain = okN * POINTS_PER_FIRST_TRY;
  const patch = { sr, quiz_stats: qs, notebook: [...nb], daily_progress: dp, known, completed_courses: comp, score: (user.score || 0) + gain };
  return { patch, gain, okN, total, graduated, spotMissed, completedNow, forgot: [...forgot] };
}

// 背完時寫一次（老師那邊看得到「背完、還沒測驗」）
export function studyDonePatch({ user, key, words, forgot }) {
  const dp = { ...(user.daily_progress || {}) };
  dp[key] = { ...(dp[key] || {}), total: words.length, done: words.length, doneIds: words.map(w => w.id), studyDone: true, quizDone: false, forgotIds: forgot.slice() };
  return { daily_progress: dp };
}

// 接續：存下來的狀態要和今天這批字對得上，對不上就丟掉重來（照 VocabMaster taskStart）。
export function validResume(st, words) {
  if (!st || typeof st !== 'object') return null;
  const ids = new Set(words.map(w => w.id));
  const all = list => Array.isArray(list) && list.every(x => ids.has(Array.isArray(x) ? x[0] : x));
  if (st.stage === 'study') return all(st.queue) && st.si >= 0 && st.si <= st.queue.length && Array.isArray(st.again) && Array.isArray(st.forgot) ? st : null;
  if (st.stage === 'quiz') return all(st.quiz) && st.quiz.length && Array.isArray(st.ans) && st.ans.length <= st.quiz.length ? st : null;
  if (st.stage === 'fix' || st.stage === 'saving') return all(st.quiz) && Array.isArray(st.ans) && st.ans.length === st.quiz.length && all(st.fixQ || []) ? st : null;
  if (st.stage === 'done') return st;
  return null;
}

// 進度說明（今日任務頁「上次做到…」）
export function whereText(st) {
  if (!st) return '';
  if (st.stage === 'study') return `背誦第 ${Math.min(st.si + 1, st.queue.length)} 張`;
  if (st.stage === 'quiz') return `測驗第 ${Math.min(st.ans.length + 1, st.quiz.length)} / ${st.quiz.length} 題`;
  if (st.stage === 'fix') return `訂正還有 ${new Set(st.fixQ.map(q => q[0])).size} 個字`;
  if (st.stage === 'saving') return '最後一步：成績還沒存好';
  return '';
}
