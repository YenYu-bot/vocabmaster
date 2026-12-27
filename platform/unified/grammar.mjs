// 三站整合：文法題組。題目檢查、重複題檢查沿用平台的 features/grammar-authoring.mjs。
// 題組指定班級才看得到；先看重點再練；批改在資料層做，學生只能送選了哪個選項，不能自己報分數。沒有點數。
import { isStaff, isAdmin, canEditCourse, requireClass, requireStaff, AccessError } from '../features/access.mjs';
import { cleanGrammarQuestion, grammarImportPlan, grammarSetFields, grammarError, newGrammarId, reviewGrammarText, GRAMMAR_MAX } from '../features/grammar-authoring.mjs';
import { gtopic, makeRound, gradeQuestion, LEVEL_NAMES, PASS } from './gtopics.mjs';
import { twDate } from '../features/contract/tasks.mjs';

export const GRAMMAR = { perRound: 10, noteMax: 2000, max: GRAMMAR_MAX };
const SETS = 'vm_grammar_sets', RUNS = 'vm_grammar_runs', PLANS = 'vm_grammar_plans', stale = () => new AccessError('題組剛剛被改過，請重新打開', { code: 'aborted', reason: 'stale-grammar' });
export const topicSetId = (id, level) => `topic-${id}-${level}`;
export const grammarRunId = (uid, classId, setId) => [uid, classId, setId].join('__');

// 常見的考卷寫法先換成同一種格式：「1. 題目」「(B) 1. 題目」「A. 選項」「答案：B」
export function loosenGrammar(text) {
  const out = [], N = s => s.normalize('NFKC').toUpperCase(); let ans = '', has = false, on = false;
  const end = () => { if (on && ans && !has) out.push(`答案：（${ans}）`); ans = ''; has = false; };
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const l = raw.trim(); if (!l) continue; let m;
    if ((m = /^[（(]\s*([A-DＡ-Ｄa-d]?)\s*[）)]\s*\d+\s*[.、．)）]\s*(.+)$/.exec(l)) || (m = /^[（(](\s*)[）)]\s*(?:\d+\s*[.、．]\s*)?(.+)$/.exec(l)) || (m = /^()\d+\s*[.、．)）]\s*(.+)$/.exec(l))) { end(); on = true; ans = N(m[1].trim()); out.push('（　）' + opts(m[2])); continue; }
    if ((m = /^(?:答案|正解|解答|答|ans(?:wer)?)\s*[:：]?\s*[（(]?\s*([A-DＡ-Ｄa-d])\s*[）)]?\s*[.。]?$/i.exec(l))) { out.push(`答案：（${N(m[1])}）`); has = true; continue; }
    if (/^(解析|說明|詳解|難易度)\s*[:：]/.test(l)) { if (ans && !has) { out.push(`答案：（${ans}）`); has = true; } out.push(l.replace(/^(說明|詳解)/, '解析').replace(/^(解析|難易度)\s*[:：]/, '$1：')); continue; }
    out.push(has ? l : opts(l));
  }
  end(); return out.join('\n');
}
// 「A. is  B. are」→「（A）is（B）are」。一行要從 A 到 B 都有，或整行就是一個選項，才算；題目裡的 Mr. A. Lin 不動
const DOT = /(^|\s)([A-D])[.．、)]\s*(?=\S)/g;
const opts = s => /[（(][A-DＡ-Ｄ][）)]/.test(s) ? s : /^[A-D][.．、)]/.test(s) || /(^|\s)A[.．、)]\s*\S.*\sB[.．、)]\s*\S/.test(s) ? s.replace(DOT, '$1（$2）') : s;
export const parseGrammar = text => reviewGrammarText(loosenGrammar(text));

// 這一輪出哪些題：上次還錯的先出，再來沒做過的，最後才是會的
export function pickGrammar(set, run, n = GRAMMAR.perRound, rnd = Math.random, only) {
  const w = new Set(run?.wrong || []), seen = run?.qs || {}, rank = q => (w.has(q.id) ? 0 : seen[q.id] ? 2 : 1);
  return set.questions.filter(q => !only || only.includes(q.id)).map(q => [rank(q), rnd(), q.id]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n).map(x => x[2]);
}

export function grammarMethods({ store, getActor, now, classes }) {
  const note = v => { const t = String(v ?? '').trim(); if (t.length > GRAMMAR.noteMax) throw grammarError('重點最多 2000 字'); return t; };
  const inClass = (a, c) => { if (!a) throw new AccessError('還沒登入', { code: 'unauthenticated' }); if (a.role === 'student') { if (!a.classes.includes(c)) throw new AccessError('不在這一班', { reason: 'other-class' }); } else requireClass(a, c); };
  // 改題組：在交易裡再查一次權限和版本，兩個人同時改時，後面的要重新打開
  const change = (id, rev, f) => { const a = getActor(); requireStaff(a); return store.tx(async t => { const s = await t.get(SETS, id); if (!s) throw grammarError('沒有這個題組', 'no-set'); if (!canEditCourse(a, s)) throw new AccessError('這不是你班上的題組', { reason: 'other-class' }); if (rev !== undefined && s.rev !== rev) throw stale(); const r = f(s, a), next = r === null ? null : { ...s, ...r, rev: s.rev + 1, updatedAt: now() }; t.set(SETS, id, next); return next && { id, ...next }; }); };
  return {
    // 這一班看得到的題組；學生看不到還沒有題目的
    async list(classId) { const a = getActor(); inClass(a, classId); return (await store.query(SETS, [['classIds', 'array-contains', classId]])).filter(s => isStaff(a) || s.questions.length).sort((x, y) => x.createdAt - y.createdAt); },
    async mine() { const a = getActor(); requireStaff(a); return (await store.query(SETS, isAdmin(a) ? [] : [['classIds', 'array-contains-any', a.assignedClasses || []]])).sort((x, y) => x.createdAt - y.createdAt); },
    async create({ name, note: n, classId }) { const a = getActor(); requireClass(a, classId); const f = grammarSetFields({ name }), id = newGrammarId('gs'), d = { name: f.name, note: note(n), classIds: [classId], questions: [], rev: 1, createdBy: a.id, createdAt: now(), updatedAt: now() }; await store.tx(async t => { t.set(SETS, id, d); }); return { id, ...d }; },
    update(id, { name, note: n }, rev) { const x = { name: grammarSetFields({ name }).name, note: note(n) }; return change(id, rev, () => x); },
    async addQuestions(id, qs, rev) { let r; const s = await change(id, rev, s => { r = grammarImportPlan(s.questions, qs); return { questions: [...s.questions, ...r.added.map(q => ({ ...q, id: newGrammarId('gq') }))] }; }); return { set: s, added: r.added.length, duplicates: r.duplicates }; },
    updateQuestion(id, qid, q, rev) { const c = cleanGrammarQuestion(q); return change(id, rev, s => { if (!s.questions.some(x => x.id === qid)) throw grammarError('這一題已經不在了', 'no-question'); return { questions: s.questions.map(x => (x.id === qid ? { ...c, id: qid } : x)) }; }); },
    removeQuestion(id, qid, rev) { return change(id, rev, s => ({ questions: s.questions.filter(q => q.id !== qid) })); },
    // 老師只能加、拿掉自己的班，別班照舊；至少留一班，不然老師自己也找不到
    setClasses(id, ids, rev) { return change(id, rev, (s, a) => { const mine = isAdmin(a) ? Object.keys(classes) : a.assignedClasses || []; if (ids.some(c => !classes[c] || !mine.includes(c))) throw new AccessError('有不是你負責的班', { reason: 'other-class' }); const next = [...new Set([...s.classIds.filter(c => !mine.includes(c)), ...ids])]; if (!next.length) throw grammarError('至少選一班。不要這個題組的話，請刪除。', 'no-class'); return { classIds: next }; }); },
    // 別班也在用的題組，老師不能整組刪掉，只能把自己的班拿掉
    remove(id, rev) { return change(id, rev, (s, a) => { if (!isAdmin(a) && s.classIds.some(c => !(a.assignedClasses || []).includes(c))) throw new AccessError('別班也在用，請把自己的班取消就好', { reason: 'other-class' }); return null; }); },
    // 送出一輪：answers＝[[題號, 選第幾個]]。同一輪重送只算一次
    async commit(classId, { opId, setId, rev, answers }) {
      const a = getActor(); if (!a || a.role !== 'student') throw new AccessError('只有學生能記自己的練習', { reason: 'not-self' }); inClass(a, classId);
      if (!/^[\w-]{4,64}$/.test(opId || '') || !Array.isArray(answers) || !answers.length || answers.length > GRAMMAR.perRound || new Set(answers.map(x => x[0])).size !== answers.length) throw grammarError('作答紀錄不對', 'bad-answers');
      const id = grammarRunId(a.id, classId, setId);
      return store.tx(async t => {
        const s = await t.get(SETS, setId), p = await t.get(RUNS, id); if (!s || !s.classIds.includes(classId)) throw grammarError('這個題組已經拿掉了', 'no-set');
        if (p?.ops.includes(opId)) return { ...p, again: true }; if (s.rev !== rev) throw stale();
        const qs = { ...p?.qs }, wrong = new Set(p?.wrong || []); let ok = 0;
        for (const [qid, k] of answers) { const q = s.questions.find(x => x.id === qid); if (!q || !Number.isInteger(k) || k < 0 || k >= q.opts.length) throw grammarError('作答紀錄不對', 'bad-answers'); const y = q.ans === k, [c, m] = qs[qid] || [0, 0]; qs[qid] = y ? [c + 1, m] : [c, m + 1]; if (y) { ok++; wrong.delete(qid); } else wrong.add(qid); }
        const r = { date: twDate(now()), ok, n: answers.length }, live = new Set(s.questions.map(q => q.id));
        const next = { studentId: a.id, classId, setId, name: s.name, tries: (p?.tries || 0) + 1, first: p?.first || r, last: r, qs, wrong: [...wrong].filter(q => live.has(q)), ops: [...(p?.ops || []), opId].slice(-20) }; t.set(RUNS, id, next); return next;
      });
    },
    // 官網文法主題：老師指定這一班先做哪些；沒指定的學生也能自己練
    async plan(classId) { inClass(getActor(), classId); return { topics: [], rev: 0, ...(await store.get(PLANS, classId)) }; },
    async setPlan(classId, topics, rev) { const a = getActor(); requireStaff(a); requireClass(a, classId); const ids = [...new Set(topics)]; if (!Array.isArray(topics) || ids.length > 20 || ids.some(x => !gtopic(x))) throw grammarError('一班最多指定 20 個主題', 'bad-topics'); return store.tx(async t => { const p = await t.get(PLANS, classId); if ((p?.rev || 0) !== rev) throw stale(); const d = { topics: ids, rev: rev + 1, updatedBy: a.id, updatedAt: now() }; t.set(PLANS, classId, d); return d; }); },
    // 主題練習：學生送「種子＋每題答了什麼」，這裡用同一個種子重出題目再批改，不信畫面算的分數
    async commitTopic(classId, { opId, topic, level, seed, answers }) {
      const a = getActor(); if (!a || a.role !== 'student') throw new AccessError('只有學生能記自己的練習', { reason: 'not-self' }); inClass(a, classId);
      const g = gtopic(topic), Q = g && makeRound(topic, level, seed); if (!Q || !/^[\w-]{4,64}$/.test(opId || '') || !Array.isArray(answers) || answers.length !== Q.length) throw grammarError('作答紀錄不對', 'bad-answers');
      const ok = Q.map((q, i) => gradeQuestion(q, answers[i])), r = { date: twDate(now()), ok: ok.filter(Boolean).length, n: Q.length }, setId = topicSetId(topic, level), id = grammarRunId(a.id, classId, setId);
      return store.tx(async t => { const p = await t.get(RUNS, id); if (p?.ops.includes(opId)) return { ...p, again: true }; const next = { studentId: a.id, classId, setId, topic, level, name: g.title + (g.levels.length > 1 ? `（${LEVEL_NAMES[level]}）` : ''), tries: (p?.tries || 0) + 1, first: p?.first || r, last: r, best: Math.max(p?.best || 0, r.ok / r.n), passed: !!p?.passed || r.ok / r.n >= PASS, weak: [...new Set(Q.filter((q, i) => !ok[i] && q.mode).map(q => q.mode))], qs: {}, wrong: [], ops: [...(p?.ops || []), opId].slice(-20) }; t.set(RUNS, id, next); return next; });
    },
    async myRuns(classId) { const a = getActor(); if (!a || a.role !== 'student') throw new AccessError('只能看自己的', { reason: 'not-self' }); inClass(a, classId); return Object.fromEntries((await store.query(RUNS, [['studentId', '==', a.id], ['classId', '==', classId]])).map(r => [r.setId, r])); },
    async classRuns(classId) { const a = getActor(); if (!isStaff(a)) throw new AccessError('只有老師和主管能看', { reason: 'not-staff' }); requireClass(a, classId); return store.query(RUNS, [['classId', '==', classId]]); },
  };
}
