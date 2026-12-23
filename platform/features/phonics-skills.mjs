// 四個拼讀技能的出題、作答、接續和「拼讀技能」進度（純函式，不碰畫面和存檔）。畫面在 views/phonics-run.mjs、ui/phonics-skills.mjs。
// 每站最多 4 題（照原型）。每題可以一直試到對；只有第一次作答算「第一次就答對」，之後的再試另外記（retries）。
// 計分：一題用到還沒確認的字母音就不計成績（features/phonics-sounds.mjs scorable）；不計成績的題目不寫進拼讀技能進度。
// 拼讀技能不加正式積分，也不改 score、sr、daily_progress、quiz_stats、notebook。
import { shuffle } from '../core/dom.mjs';
import { segments, firstSound, graphemeSound } from './phonics-sounds.mjs';

export const PER_STATION = 4;
const FILL = 'bdfghjklmnprstvwz';

// lesson：{ n, words:[課程單元的單字], extra:{ swap:[{en,zh}], rescue:[{en,zh}] } }
const extra = lesson => lesson.extra || {};
const oneLetterApart = (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;

// 拼字用的字母盤：整堂共用一盤（照字母排），所以看字母盤猜不出是哪個字
export function letterBank(lesson) {
  const all = [...lesson.words.map(w => w.en), ...(extra(lesson).swap || []).map(x => x.en), ...(extra(lesson).rescue || []).map(x => x.en)].join('').toLowerCase();
  const set = new Set(all.replace(/[^a-z]/g, ''));
  for (const c of FILL) { if (set.size >= 14) break; set.add(c); }
  return [...set].sort();
}

// 陌生字救援的答案只放在這裡（不放進題目物件、畫面或接續狀態），答完才拿出來顯示
export function rescueSecret(lesson, key) {
  const m = /^r(\d+)$/.exec(String(key || ''));
  const x = m && (extra(lesson).rescue || [])[+m[1]];
  const seg = x && segments(x.en);
  return seg ? { en: x.en, zh: x.zh || '', sounds: seg.map(s => s.id) } : null;
}

// 出題。題目物件只有作答需要的東西；陌生字救援只有 key 和字母數（len）。
export function buildItems(skill, lesson, rand = Math.random) {
  if (skill === 'listen') {
    const pool = new Set();
    [...lesson.words.map(w => w.en), ...(extra(lesson).swap || []).map(x => x.en)].forEach(en => { const f = firstSound(en); if (f && f.g.length === 1 && !'aeiou'.includes(f.g)) pool.add(f.g); });
    for (const c of FILL) pool.add(c);
    return lesson.words.filter(w => firstSound(w.en)).slice(0, PER_STATION).map(w => {
      const f = firstSound(w.en), others = shuffle([...pool].filter(c => c !== f.g), rand).slice(0, 2);
      const options = shuffle([f.g, ...others], rand);
      return { key: w.id, wid: w.id, answer: f.g, options, sounds: options.map(graphemeSound) };
    });
  }
  if (skill === 'blend') {
    return lesson.words.filter(w => segments(w.en) && w.en.length <= 5).slice(0, PER_STATION)
      .map(w => ({ key: w.id, wid: w.id, len: w.en.length, sounds: segments(w.en).map(s => s.id) }));
  }
  if (skill === 'swap') {
    const chain = (extra(lesson).swap || []).map(x => x.en.toLowerCase()), out = [];
    for (let i = 1; i < chain.length && out.length < PER_STATION; i++) {
      if (oneLetterApart(chain[i - 1], chain[i])) out.push({ key: 's' + i, from: chain[i - 1], to: chain[i], sounds: [] });
      else break;
    }
    return out;
  }
  if (skill === 'check') {
    return (extra(lesson).rescue || []).map((x, i) => ({ i, seg: segments(x.en), len: x.en.length }))
      .filter(x => x.seg).slice(0, PER_STATION).map(x => ({ key: 'r' + x.i, len: x.len }));
  }
  return [];
}

// 題目用到的字母音（計分要看這些音有沒有確認）
export const itemSounds = (skill, lesson, item) => (skill === 'check' ? (rescueSecret(lesson, item.key)?.sounds || []) : item.sounds || []);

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
      if (!['listen', 'blend', 'swap', 'check'].includes(k) || !s || typeof s !== 'object') continue;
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
