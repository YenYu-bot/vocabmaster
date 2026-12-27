// 三站整合：官網學習資源的文法主題 → 互動練習。題目、重點、批改都用官網的程式（grammar-lib），這裡只加四種玩法：
// pick 選一選、judge 判斷對錯再改、build 排句子、type 打字。同一個種子一定出同一題，資料層可以重出一次自己批改。
import { TOPICS } from './grammar-lib/topics.js';
import { buildSheet, makeRng } from './grammar-lib/core.js';
import { gradeItem } from './grammar-lib/grading.js';
import { VERBS } from './grammar-lib/verbs.js';
import { grammarItems } from './grammar-lib/cap-bank.mjs';

export const ROUND = 10, PASS = 0.8, LEVEL_NAMES = { 1: '初級', 2: '中級', 3: '進階' };
const capName = t => (/延伸|被動/.test(t) ? '被動、過去完成與其他' : t);
const CAPS = [...new Set(grammarItems.map(q => capName(q.topic)))].map((name, i) => ({ id: 'cap' + (i + 1), title: name, grade: 'cap', levels: [1], items: grammarItems.filter(q => capName(q.topic) === name) }));
const ALL = new Map([...TOPICS, ...CAPS].map(t => [t.id, t]));
export const GTOPICS = [...ALL.values()].map(t => ({ id: t.id, title: t.title, grade: t.grade, levels: t.levels || [1, 2, 3], size: t.items ? Math.min(ROUND, t.items.length) : ROUND }));
export const gtopic = id => GTOPICS.find(t => t.id === id);

const optsOf = (t, level, mode, count, seed) => ({ level, tense: t.past && level === 3 ? 'M' : 'P', modes: [mode], abbr: 'F', zh: true, count, seed, tr: 0, auditFix: true, auditR2: true });
const cache = new Map(), memo = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const sheet = (t, level, mode, count, seed) => { try { return buildSheet(t, optsOf(t, level, mode, count, seed)).sections[0]; } catch { return null; } };
const closed = (t, mode, it) => gradeItem(it, [], { topicId: t.id, modeId: mode }).status !== 'review';
const pool = (t, level, mode) => memo(`p.${t.id}.${level}.${mode}`, () => { for (const n of [30, 12, 5]) { const s = sheet(t, level, mode, n, 4242); if (s) return s; } return { items: [], title: '' }; });
// 這個等級要練的句型：官網預設的，而且電腦批得準的
const modesOf = (t, level) => memo(`m.${t.id}.${level}`, () => { const ok = m => pool(t, level, m).items.some(it => closed(t, m, it)), d = t.defaultModes[level].filter(ok); return d.length ? d : t.modes.map(m => m.id).filter(ok); });

/** 重點框（官網同一份） */
export function grammarBox(id, level) {
  const t = ALL.get(id); if (!t || t.items || !t.grammarBox) return null;
  const g = t.grammarBox(optsOf(t, level, modesOf(t, level)[0], 1, 1)); return { head: g.head.slice(0, Math.max(...g.rows.map(r => r.length))), rows: g.rows, note: g.note || '' };
}

/* ---- 句子：連在一起的空格當成一格（is＋playing） ---- */
const ans = p => p.a.split('／')[0];
function parse(it) {
  const spans = []; let n = 0;
  const lines = it.lines.map(l => { const out = []; for (let i = 0; i < l.length; i++) { const p = l[i]; if (typeof p === 'string') { out.push(p); continue; } const s = { at: n++, a: ans(p).split(' ') }; if (s.a.length > 1) s.one = true; while (!s.one && l[i + 1] === ' ' && l[i + 2] && typeof l[i + 2] !== 'string') { s.a.push(ans(l[i + 2])); n++; i += 2; } s.id = spans.length; spans.push(s); out.push(s); } return out; });
  return { lines, spans, blanks: n };
}
const canon = P => P.spans.flatMap(s => (s.one ? [s.a.join(' ')] : s.a));
// 換掉其中一格，原本的批改程式也說錯，才能當錯的選項
function isWrong(t, mode, it, P, span, text) {
  const w = text.split(' '), right = span.a.join(' '); if (text.toLowerCase() === right.toLowerCase()) return false;
  if (!span.one && w.length !== span.a.length) return true;
  const full = canon(P); if (span.one) full[span.at] = text; else full.splice(span.at, w.length, ...w); return gradeItem(it, full, { topicId: t.id, modeId: mode }).status === 'incorrect';
}

/* ---- 錯的選項：拿容易混淆的同一組字 ---- */
const SETS = ['am is are', "isn't aren't", "wasn't weren't", 'was were', 'do does', "don't doesn't", 'has have', "hasn't haven't", 'many much', 'some any', 'few little', 'a an', 'this that these those', 'in on at', 'to for', 'so because', 'and but or', "must mustn't", 'one ones',
  'who which', 'too so enough', 'what how', 'of for', 'neither so', 'he she it they we you I', 'him her it them us you me', 'his her its their our your my', 'his hers its theirs ours yours mine', 'himself herself itself themselves ourselves yourself myself', "can't won't"].map(s => s.split(' '));
const like = (w, x) => (/^[A-Z]/.test(w) && w !== 'I' && x !== 'I' ? x[0].toUpperCase() + x.slice(1) : x);
const NO_PAST = new Set(['simple', 'indirect', 'relative', 'whenif', 'freq']); // 這些題目換成過去式也可能說得通，不拿來當錯的選項
const HABIT = /\b(every|usually|always|often|sometimes|on weekends)\b/i, PASTW = /^(was|were|wasn't|weren't|did|didn't|had)$/i;
const text = it => it.lines.flat().map(p => (typeof p === 'string' ? p : ans(p))).join(' ');
const cueOf = it => { const m = it.lines.flat().filter(p => typeof p === 'string').join(' ').match(/\(([A-Za-z ]+)\)/); return m && m[1]; };
const plain = b => ({ base: b, s: /(s|x|ch|sh|o)$/.test(b) ? b + 'es' : /[^aeiou]y$/.test(b) ? b.slice(0, -1) + 'ies' : b + 's', ing: /[^e]e$/.test(b) ? b.slice(0, -1) + 'ing' : b + 'ing' });
const forms = v => [v.base, v.s, v.ing, v.past, v.pp].filter(Boolean);
const BE = /^(be|do|does|did|have|has|had|is|are|am|was|were|not|will|can|could|to|the|ever|never|for)$/;
function verbOf(it, l, id) {
  const cues = [it.meta?.base, it.meta?.alt, ...(it.lines.flat().filter(p => typeof p === 'string').join(' ').match(/[（(／][a-z]+[)）]/g) || []).map(x => x.slice(1, -1))].filter(x => typeof x === 'string'), hit = cues.map(b => VERBS[b]).find(v => v && forms(v).includes(l));
  if (hit) return hit; if (BE.test(l)) return null;
  const any = Object.values(VERBS).find(v => forms(v).includes(l)); if (any) return any;
  if (id === 'imperative') return /^[a-z]+$/.test(l) ? plain(l) : null; const c = cues.find(b => /^[a-z]+$/.test(b) && !BE.test(b)); return c && ['passive', 'whenif', 'sense', 'usedto', 'gerund', 'partnoun', 'indirect', 'relative'].includes(id) ? plain(c) : null;
}
// 整格一起換的
function spanVariants(t, mode, it, span) {
  const R = span.a.join(' '), l = R.toLowerCase(), cue = cueOf(it), id = t.id, pair = (it.lines.flat().filter(p => typeof p === 'string').join(' ').match(/\(([a-z]+)／([a-z]+)\)/i) || []).slice(1);
  if (pair.includes(R) && ['sense', 'partadj'].includes(id)) return pair;
  if (id === 'article') return mode === 'the' ? ['the', '×'] : (mode === 'aan' ? ['a', 'an', '×'] : l === 'the' ? ['a', 'an', 'the', '×'] : ['a', 'an', '×']).map(x => like(R, x));
  if (id === 'partadj' && mode === 'both') return [cue, ...parse(it).spans.map(x => x.a.join(' ')), ...(cue ? [plain(cue).ing] : []), /ing$/.test(R) ? R.replace(/ing$/, 'ed') : R.replace(/ed$/, 'ing')];
  if (id === 'compare' && cue) { const the = /^the /.test(l) ? 'the ' : '', x = l.replace(/^the /, ''), long = /^(more|most) /.test(x), er = long ? 'more ' + cue : x.replace(/est$/, 'er').replace(/^worst$/, 'worse').replace(/^best$/, 'better').replace(/^most$/, 'more'), est = long ? 'most ' + cue : x.replace(/er$/, 'est').replace(/^worse$/, 'worst').replace(/^better$/, 'best').replace(/^more$/, 'most'); return [cue, er, est, long ? plain(cue).base.replace(/e$/, '') + 'er' : 'more ' + (er.endsWith('er') ? er : cue)].map(y => the + y); }
  if (id === 'adverb' && cue) { const y = /[^aeiou]y$/.test(cue) ? cue.slice(0, -1) + 'ily' : /le$/.test(cue) ? cue.slice(0, -1) + 'y' : cue + 'ly'; return mode === 'compare' ? [cue, 'more ' + cue, l.startsWith('more ') ? l.slice(5) : y, l.startsWith('more ') ? 'most ' + l.slice(5) : 'most ' + cue] : [cue, y, 'more ' + cue]; }
  if (id === 'possess' && mode === 's' && cue) return [cue, cue + "'s", cue + "'", cue.replace(/s?$/, "'s"), cue.replace(/s?$/, "s'")];
  if (id === 'exclaim' && cue) return mode === 'how' ? ['What ' + cue, 'What a ' + cue, 'How a ' + cue] : ['How ' + cue, 'How a ' + cue, 'What ' + cue, 'What a ' + cue, 'What an ' + cue];
  return null;
}
function wordVariants(t, it, w, multi) {
  const l = w.toLowerCase(), out = [], id = t.id, cue = cueOf(it), habit = HABIT.test(text(it));
  if (id === 'plural' && !/^(is|are|am)$/.test(l)) { const b = [it.meta?.base, it.meta?.noun, cue].find(x => typeof x === 'string') || l.replace(/s$/, ''); return [b, b + 's', b + 'es', /y$/.test(b) ? b.slice(0, -1) + 'ies' : b + "'s"]; }
  for (const s of SETS) if (s.includes(l) || (l === 'i' && s.includes('I'))) { for (const x of s) if (x.toLowerCase() !== l && !(id === 'there' && x === 'am')) out.push(like(w, x)); break; }
  const v = verbOf(it, l, id);
  if (v) { const past = l === v.past || l === v.pp, f = [v.base, v.s, v.ing, ...(NO_PAST.has(id) || (habit && !past && id !== 'gerund') ? [] : [v.past, v.pp])]; if (!multi && ['gerund', 'sense', 'usedto', 'partnoun', 'imperative'].includes(id)) f.push('to ' + v.base); out.push(...f.filter(x => x && x !== l).map(x => like(w, x))); }
  return out;
}
function wrongs(t, level, mode, it, P, span, rng) {
  const right = span.a.join(' '), multi = span.a.length > 1, whole = spanVariants(t, mode, it, span), first = whole ? whole.filter(Boolean) : [], later = [], habit = HABIT.test(text(it));
  if (!whole) span.a.forEach((w, i) => wordVariants(t, it, w, multi).forEach(x => first.push([...span.a.slice(0, i), x, ...span.a.slice(i + 1)].join(' '))));
  if (multi && span.a.length === 2 && ['freq', 'tooenough'].includes(t.id)) first.push(like(span.a[0], span.a[1]) + ' ' + span.a[0].toLowerCase());
  if (!whole && multi && (t.id === 'gerund' || (t.id === 'sense' && span.a[0] === 'to') || (t.id === 'whenif' && span.a[0] === 'will'))) { const v = verbOf(it, span.a.at(-1), t.id); if (v) first.push(v.base, t.id === 'whenif' ? v.s : v.ing); }
  // 同一種句型其他題的答案（時間問句的 when 和 what time 可能都對，不混在一起；有動詞的格子不借別題的動詞）
  const lex = whole || span.a.some(w => !/^(what|which|who|whose|where|when|why|how)$/i.test(w) && verbOf(it, w.toLowerCase(), t.id) && !SETS.some(s => s.includes(w.toLowerCase())));
  if (!lex || ['spend', 'that'].includes(t.id) || (t.id === 'sense' && mode === 'linkverb')) for (const q of pool(t, level, mode).items) { const Q = parse(q), s = Q.spans[span.id]; if (s && s.a.length === span.a.length) later.push(s.a.join(' ')); }
  const timeQ = x => /^(when|what time)$/i.test(x), seen = new Set([right.toLowerCase()]);
  const ok = a => rng.shuffle([...new Set(a)]).filter(x => { const k = x.toLowerCase(); if (seen.has(k) || (habit && x.split(' ').some(y => PASTW.test(y)) && !span.a.some(y => PASTW.test(y))) || (timeQ(x) && timeQ(right)) || !isWrong(t, mode, it, P, span, x)) return false; seen.add(k); return true; });
  const A = ok(first); return A.length >= 2 ? A : [...A, ...ok(later.map(x => (/^[A-Z]/.test(right) ? x[0].toUpperCase() + x.slice(1) : FUNC.test(x) ? x.toLowerCase() : x)))];
}

const FUNC = /^(What|Which|Who|Whose|Where|When|Why|How|It|He|She|They|We|You|This|That|These|Those|The|An?|Is|Are|Am|Was|Were|Do|Does|Did|Have|Has|Can|Could|Will|Don't|Let's|Neither|So)\b/;

/* ---- 出一題 ---- */
const show = (P, fill) => P.lines.map(l => l.map(p => (typeof p === 'string' ? p : fill(p))));
export function makeQuestion(id, level, act, mode, seed) {
  const t = ALL.get(id); if (!t) return null;
  if (t.items) { const q = t.items[seed % t.items.length], r = makeRng(seed), o = r.shuffle(q.options.map((_, i) => i)); return { act: 'pick', key: q.id, title: '選出最適合的答案。', lines: q.prompt.split('\n').map(l => { const [a, b] = l.split('___'); return b === undefined ? [l] : [a, { span: 0, target: true, a: q.options[q.answer] }, b]; }), zh: '', options: o.map(i => q.options[i]), answer: q.options[q.answer], why: q.explanation }; }
  let it, s; for (let k = 0; k < 30; k++) { s = sheet(t, level, mode, 1, seed + k * 100003); if (s?.items[0] && closed(t, mode, s.items[0])) { it = s.items[0]; break; } } if (!it) return null;
  const rng = makeRng(seed ^ 0x5bd1e995), P = parse(it), W = P.spans.map(sp => wrongs(t, level, mode, it, P, sp, rng)), can = P.spans.filter((_, i) => W[i].length), base = { mode, title: s.title.replace(/（一個空格填一個字）|（空格可填一個或兩個字）/g, ''), zh: it.zh };
  const lines = target => show(P, sp => ({ span: sp.id, target: sp === target, a: sp.a.join(' ') }));
  if (act === 'type') return { ...base, act, lines: show(P, sp => ({ span: sp.id, target: true, a: sp.a.join(' '), words: sp.a.length, at: sp.at, one: sp.one })), blanks: P.blanks, answer: canon(P), item: it, topic: id };
  if (!can.length) return makeQuestion(id, level, 'type', mode, seed);
  const sp = rng.pick(can), w = W[sp.id], right = sp.a.join(' ');
  if (act === 'build') {
    const li = P.lines.findLastIndex(l => l.some(p => p.id !== undefined)), L = P.lines[li], dialog = P.lines.flat().some(p => typeof p === 'string' && /—/.test(p));
    const tiles = [], strip = x => x.replace(/^→\s*/, '').replace(/\s*[（(][^)）]*[)）]/g, '').trim();
    if (!dialog) for (const p of L) { if (typeof p !== 'string') { p.a.forEach(x => tiles.push(x)); continue; } const [, pun, x] = /^([.,?!]*)\s*(.*)$/.exec(strip(p)); if (pun && tiles.length) tiles[tiles.length - 1] += pun; if (x) tiles.push(x); }
    // 只有一個空格的句子太短，多放一塊用不到的
    const own = new Set(tiles.map(x => x.toLowerCase().replace(/[.,?!]/g, ''))), decoy = sp.a.length === 1 || P.spans.length > 1 ? w.filter(x => !x.includes(' ') && !own.has(x.toLowerCase())).slice(0, tiles.length < 4 ? 2 : 1) : w.flatMap(x => x.split(' ')).filter(x => !own.has(x.toLowerCase())).slice(0, 1);
    if (!dialog && !tiles.some(x => /×/.test(x)) && tiles.length >= 3 && tiles.length + decoy.length >= 4 && tiles.length <= 8) return { ...base, act, given: li > 0 ? show(P, x => x.a.join(' ')).slice(0, li).map(l => l.join('')) : [], tiles: rng.shuffle([...tiles, ...decoy]), extra: decoy.length, answer: tiles.join(' '), lines: lines(sp) };
    act = 'pick';
  }
  if (act === 'judge') { const good = rng.chance(0.4), shown = good ? right : w[0]; return { ...base, act, lines: lines(sp), shown, good, options: rng.shuffle([right, ...w.filter(x => x !== shown).slice(0, 2), ...(good ? [] : [shown])]), answer: right }; }
  return { ...base, act: 'pick', lines: lines(sp), options: rng.shuffle([right, ...w.slice(0, 3)]), answer: right };
}

/** 批改一題。pick：選的字；judge：{ok, fix}；build：排好的句子；type：每格打的字 */
export function gradeQuestion(q, r) {
  if (q.act === 'pick') return r === q.answer;
  if (q.act === 'judge') return !!r && r.ok === q.good && (q.good || r.fix === q.answer);
  if (q.act === 'build') return r === q.answer;
  return Array.isArray(r) && r.length === q.blanks && r.every(x => typeof x === 'string' && x.length <= 60) && gradeItem(q.item, r, { topicId: q.topic, modeId: q.mode }).status === 'correct';
}
export const typeMarks = (q, r) => gradeItem(q.item, r, { topicId: q.topic, modeId: q.mode }).blanks.map(b => b.status === 'correct');

const PLAN = { 1: ['pick', 'pick', 'judge', 'build', 'pick', 'judge', 'build', 'pick', 'judge', 'build'], 2: ['pick', 'judge', 'build', 'pick', 'type', 'judge', 'build', 'pick', 'type', 'build'], 3: ['pick', 'judge', 'build', 'type', 'judge', 'build', 'type', 'pick', 'build', 'type'] };
/** 一輪的題目：同一個種子一定一樣，不出一模一樣的兩題 */
export function makeRound(id, level, seed) {
  const t = ALL.get(id); if (!t || !(t.levels || [1, 2, 3]).includes(level) || !Number.isInteger(seed) || seed < 1 || seed > 1e9) return null;
  if (t.items) return makeRng(seed).shuffle(t.items.map((_, i) => i)).slice(0, ROUND).map(i => makeQuestion(id, 1, 'pick', '', i + t.items.length * (seed % 1000 + 1)));
  const M = makeRng(seed).shuffle(modesOf(t, level)), seen = new Set(), out = [];
  PLAN[level].forEach((act, i) => { let q; for (let k = 0; k < 40; k++) { q = makeQuestion(id, level, act, M[i % M.length], seed + i * 7919 + k * 104729); const key = q && JSON.stringify([q.lines, q.zh]); if (q && (!seen.has(key) || k === 39)) { seen.add(key); break; } } out.push(q); });
  return out;
}
/** 看例句、錯了換一題：同句型的新題目 */
export const anotherQuestion = (id, level, mode, seed, act = 'pick') => { const t = ALL.get(id); return t.items ? makeQuestion(id, 1, 'pick', '', seed) : makeQuestion(id, level, act, mode || modesOf(t, level)[seed % modesOf(t, level).length], seed); };
export const modeName = (id, mode) => ALL.get(id)?.modes?.find(m => m.id === mode)?.name || '';

/** 這一題該看重點框的哪一列：答案的字只出現在一列裡才標 */
export function focusRow(box, q) {
  if (!box) return -1; const w = new Set(String(Array.isArray(q.answer) ? q.answer.join(' ') : q.act === 'build' ? '' : q.answer).toLowerCase().match(/[a-z']+/g) || []); if (!w.size) return -1;
  const sc = box.rows.map(r => { const c = new Set(r.slice(1).join(' ').toLowerCase().replace(/’/g, "'").match(/[a-z']+/g) || []); return [...w].filter(x => c.has(x)).length; }), m = Math.max(...sc); return m && sc.filter(x => x === m).length === 1 ? sc.indexOf(m) : -1;
}
