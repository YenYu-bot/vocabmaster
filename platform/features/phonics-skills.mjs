// 拼讀技能的作答、接續和「拼讀技能」進度（純函式，不碰畫面和存檔）。出題在 features/phonics-items.mjs；畫面在 views/phonics-run.mjs、ui/phonics-skills*.mjs。
// 每站最多 4 題（照原型）。每題可以一直試到對；只有第一次作答算「第一次就答對」，之後的再試另外記（retries）。
// 計分：一題用到還沒確認的字母音就不計成績（features/phonics-sounds.mjs scorable）；不計成績的題目不寫進拼讀技能進度。
// 拼讀技能不加正式積分，也不改 score、sr、daily_progress、quiz_stats、notebook。
import { SKILL_IDS } from './phonics-route.mjs';
export { PER_STATION, letterBank, rescueSecret, buildItems, itemSounds, syllableAnswers } from './phonics-items.mjs';

// ── 一站的作答狀態（存本機接續）──
export function newRun(n, skill, items) {
  return { v: 1, n, skill, keys: items.map(x => x.key), opts: Object.fromEntries(items.filter(x => x.options).map(x => [x.key, x.options])),
    att: items.map(() => ({ tries: 0, first: null, scored: null, done: false, given: [] })), phase: 'q' };
}
export const current = run => run.att.findIndex(a => !a.done);
export const finished = run => run.att.every(a => a.done);

// 作答一次。第一次作答決定 first 和這題算不算分（scored）；答對才完成這題。
export function attempt(run, i, ok, scored, given = '') {
  const a = run.att[i];
  if (!a || a.done) return run;
  const b = { ...a, tries: a.tries + 1, given: [...a.given, String(given).slice(0, 12)].slice(-5), done: !!ok };
  if (a.first === null) { b.first = !!ok; b.scored = !!scored; }
  const att = run.att.slice(); att[i] = b;
  return { ...run, att };
}
// 試了兩次還不會：看答案，這題算沒過（第一次就答錯）
export function reveal(run, i) {
  const a = run.att[i];
  if (!a || a.done || a.tries < 2) return run;
  const att = run.att.slice(); att[i] = { ...a, done: true, revealed: true };
  return { ...run, att };
}

// 接續：題目要和這一堂現在的題目對得上，否則丟掉
export function validRun(raw, n, skill, items) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1 || raw.n !== n || raw.skill !== skill) return null;
  if (!Array.isArray(raw.keys) || !Array.isArray(raw.att) || raw.keys.length !== raw.att.length || !raw.keys.length) return null;
  const have = new Set(items.map(x => x.key));
  if (!raw.keys.every(k => have.has(k))) return null;
  return raw;
}

export function runSummary(run) {
  const scored = run.att.filter(a => a.scored), unscored = run.att.filter(a => a.scored === false).length;
  return { n: run.att.length, scoredN: scored.length, firstOk: scored.filter(a => a.first).length, unscored, retries: scored.reduce((k, a) => k + Math.max(0, a.tries - 1), 0) };
}

// ── 拼讀技能進度（每個帳號、每個班一份，透過資料層存）──
// { v:1, lessons: { '9': { swap: { first:{題目key: true|false}, retries:{題目key: 次數}, runs, done, at } } } }
// first 只記第一次（之後再做這一站也不改）；retries 是第一次以後又試了幾次。只記計分的題目。
export const emptyProgress = () => ({ v: 1, lessons: {} });
export function normalizeProgress(p) {
  const out = emptyProgress();
  const ls = p && typeof p === 'object' && p.lessons && typeof p.lessons === 'object' ? p.lessons : {};
  for (const [n, skills] of Object.entries(ls)) {
    if (!/^\d{1,2}$/.test(n) || !skills || typeof skills !== 'object') continue;
    for (const [k, s] of Object.entries(skills)) {
      if (!SKILL_IDS.includes(k) || !s || typeof s !== 'object') continue;
      (out.lessons[n] ||= {})[k] = { first: { ...(s.first || {}) }, retries: { ...(s.retries || {}) }, runs: s.runs | 0, done: !!s.done, at: String(s.at || '') };
    }
  }
  return out;
}

// 一站做完（或中途放棄）把計分的題目併進進度；沒有計分的題目就什麼都不改（回傳 null＝不用寫）
export function applyRun(progress, run, today) {
  const scored = run.keys.map((k, i) => [k, run.att[i]]).filter(([, a]) => a.scored && a.first !== null);
  if (!scored.length) return null;
  const p = normalizeProgress(progress), L = (p.lessons[String(run.n)] ||= {});
  const S = (L[run.skill] ||= { first: {}, retries: {}, runs: 0, done: false, at: '' });
  for (const [k, a] of scored) {
    if (!(k in S.first)) S.first[k] = !!a.first;
    S.retries[k] = (S.retries[k] || 0) + Math.max(0, a.tries - 1) + (a.revealed ? 1 : 0);
  }
  S.runs += 1; S.at = today; S.done = S.done || finished(run);
  return p;
}

export function skillSummary(progress, n, skill) {
  const s = normalizeProgress(progress).lessons[String(n)]?.[skill];
  if (!s) return null;
  const v = Object.values(s.first);
  return { done: s.done, firstOk: v.filter(Boolean).length, firstN: v.length, retries: Object.values(s.retries).reduce((a, b) => a + b, 0), at: s.at };
}
