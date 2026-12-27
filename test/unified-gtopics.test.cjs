// 三站整合：官網文法主題。每個主題、每一級都出得了題；正解會過、錯的選項真的是錯的；成績由資料層重出題目批改。
const test = require('node:test'), assert = require('node:assert');
const T = () => import('../platform/unified/gtopics.mjs');
const right = q => (q.act === 'judge' ? { ok: q.good, fix: q.answer } : q.answer);

test('官網 44 個主題加會考題，每一級都出得了 10 題，正解都會過', async () => {
  const { GTOPICS, makeRound, gradeQuestion, grammarBox, focusRow } = await T(); assert.equal(GTOPICS.filter(t => t.grade !== 'cap').length, 44); const acts = {};
  for (const t of GTOPICS) for (const lv of t.levels) for (const seed of [3, 5000, 777777]) {
    const R = makeRound(t.id, lv, seed); assert.equal(R.length, t.size); const b = grammarBox(t.id, lv); if (t.grade !== 'cap') assert(b.rows.length && b.rows.every(r => r.length === b.head.length), t.id + ' 重點框');
    for (const q of R) { const at = `${t.id} ${lv} ${seed} ${JSON.stringify(q.answer)}`; assert(q, at); acts[q.act] = (acts[q.act] || 0) + 1; assert(gradeQuestion(q, right(q)), at); focusRow(b, q);
      if (q.options) { assert(q.options.includes(q.answer) && new Set(q.options.map(x => x.toLowerCase())).size === q.options.length && q.options.length >= 2, at + q.options); for (const o of q.options) { assert(!/undefined|NaN|'s'|ts'es|n'ts/.test(o), at + o); if (q.act === 'pick' && o !== q.answer) assert(!gradeQuestion(q, o)); } }
      if (q.act === 'judge') { assert.equal(q.good, q.shown === q.answer, at); assert(!gradeQuestion(q, { ok: !q.good, fix: q.answer }), at); }
      if (q.act === 'build') { const left = [...q.tiles]; let s = q.answer; assert(q.tiles.length >= 4, at); for (const x of q.tiles) if (!s.includes(x)) left.splice(left.indexOf(x), 1); assert(left.length >= q.tiles.length - q.extra, at + q.tiles); assert(!/[（）→]/.test(q.answer), at); } } }
  for (const a of ['pick', 'judge', 'build', 'type']) assert(acts[a] > 150, a + acts[a]);
});
test('同一個種子一定出同一份；其他也說得通的寫法不當錯的選項', async () => {
  const { makeRound, GTOPICS } = await T(); assert.deepEqual(JSON.stringify(makeRound('be', 2, 99)), JSON.stringify(makeRound('be', 2, 99))); assert.equal(makeRound('be', 9, 1), null); assert.equal(makeRound('be', 1, -1), null); assert.equal(makeRound('x', 1, 1), null);
  for (const id of ['simple', 'freq', 'article', 'progressive', 'past', 'passive']) for (const lv of [1, 2, 3]) for (let s = 1; s < 25; s++) for (const q of makeRound(id, lv, s)) { const line = q.lines.flat().map(p => (typeof p === 'string' ? p : p.a)).join(''), bad = (q.options || []).filter(o => o !== q.answer).join('|');
    if (/\bevery\b/.test(line) && !/\b(was|were|did|\w+ed)\b/.test(q.answer)) assert(!/\b(was|were|did|went|ate|drank|took)\b/.test(bad), line + bad); if (id === 'article' && q.answer.toLowerCase?.() === 'a') assert(!/\bthe\b/i.test(bad), line + bad); }
});
test('資料層自己批改、重送只算一次；老師只能指定自己班', async () => {
  const { makeRound } = await T(), { createUnifiedData } = await import('../platform/unified/data-entry.mjs'), m = new Map(), storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }, no = (p, r) => assert.rejects(p, e => { assert.equal(e.reason, r); return true; });
  const D = createUnifiedData({ storage, accounts: [{ id: 's1', name: 'A', role: 'student', classes: ['ca'] }, { id: 't1', name: 'T', role: 'teacher', assignedClasses: ['ca'] }], classes: { ca: { open: [] }, cb: { open: [] } }, pool: () => [], limits: () => 0, now: () => Date.parse('2026-12-28T02:00:00Z') }), G = D.grammar, Q = makeRound('past', 2, 42), A = Q.map(right);
  D.signIn('t1'); await no(G.setPlan('cb', ['be'], 0), 'other-class'); await no(G.setPlan('ca', ['zz'], 0), 'bad-topics'); assert.equal((await G.setPlan('ca', ['past', 'past'], 0)).topics.length, 1); await no(G.setPlan('ca', ['be'], 0), 'stale-grammar'); await no(G.commitTopic('ca', { opId: 'op-1', topic: 'past', level: 2, seed: 42, answers: A }), 'not-self');
  D.signIn('s1'); await no(G.setPlan('ca', [], 1), 'not-staff'); assert.deepEqual((await G.plan('ca')).topics, ['past']); await no(G.commitTopic('cb', { opId: 'op-1', topic: 'past', level: 2, seed: 42, answers: A }), 'other-class'); await no(G.commitTopic('ca', { opId: 'op-1', topic: 'past', level: 2, seed: 42, answers: A.slice(1) }), 'bad-answers');
  const w = [...A]; for (const i of [0, 1, 2]) w[i] = null; const r = await G.commitTopic('ca', { opId: 'op-1', topic: 'past', level: 2, seed: 42, answers: w }); assert.equal(r.last.ok, 7); assert.equal(r.passed, false); assert(r.weak.length); assert.equal((await G.commitTopic('ca', { opId: 'op-1', topic: 'past', level: 2, seed: 42, answers: A })).last.ok, 7);
  const r2 = await G.commitTopic('ca', { opId: 'op-2', topic: 'past', level: 2, seed: 42, answers: A }); assert.equal(r2.passed, true); assert.equal(r2.first.ok, 7); assert.equal(Object.keys(await G.myRuns('ca'))[0], 'topic-past-2');
});
