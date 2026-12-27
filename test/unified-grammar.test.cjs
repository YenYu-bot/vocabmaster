// 三站整合：文法題組（班級隔離、批改、重送）和成績匯出。
const test = require('node:test'), assert = require('node:assert');
const load = () => import('../platform/unified/data-entry.mjs');
const ACC = [{ id: 's1', name: 'A', role: 'student', classes: ['ca'] }, { id: 's3', name: 'C', role: 'student', classes: ['cb'] }, { id: 't1', name: 'T1', role: 'teacher', assignedClasses: ['ca'] }, { id: 't2', name: 'T2', role: 'teacher', assignedClasses: ['cb'] }, { id: 'a1', name: 'AD', role: 'admin', isSuper: true }];
async function make() { const m = new Map(), storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; const D = (await load()).createUnifiedData({ storage, accounts: ACC, classes: { ca: { open: [] }, cb: { open: [] } }, pool: () => [], limits: () => 0, now: () => Date.parse('2026-12-28T02:00:00Z') }); return { D, G: D.grammar }; }
const q = (t, ans = 1) => ({ q: t, opts: ['am', 'is', 'are'], ans, analysis: '' }), no = (p, r) => assert.rejects(p, e => { assert.equal(e.reason, r); return true; });

test('考卷的常見寫法都讀得懂；缺答案整批擋下', async () => {
  const { parseGrammar: p } = await load(), std = [{ q: 'She ___ a nurse.', opts: ['am', 'is', 'are'], ans: 1 }];
  for (const t of ['1. She ___ a nurse.\n(A) am (B) is (C) are\n答案：B', '(B) 1. She ___ a nurse.\n(A) am (B) is (C) are', '（ B ）1. She ___ a nurse. (A) am (B) is (C) are', '1. She ___ a nurse.\nA. am\nB. is\nC. are\n答案：(B)', '（　）She ___ a nurse.\n（A）am（B）is（C）are\n答案：（Ｂ）', '1. She ___ a nurse.\nA. am  B. is  C. are\nAns: b'])
    assert.deepEqual(p(t).map(({ q, opts, ans }) => ({ q, opts, ans })), std, t);
  const two = p('(A) 1. I ___ Tom.\n(A) am (B) is\n解析：I 配 am。\n(B) 2. Mr. A. Lin ___ tall.\n(A) am (B) is'); assert.equal(two.length, 2); assert.equal(two[0].analysis, 'I 配 am。'); assert.equal(two[1].q, 'Mr. A. Lin ___ tall.'); assert.equal(two[1].ans, 1);
  assert.throws(() => p('1. I ___ Tom.\n(A) am (B) is\n2. He ___ Tom.\n(A) am (B) is\n答案：B')); assert.throws(() => p('hello'));
});
test('題組只有自己班看得到、改得到；學生不能改，也看不到沒題目的', async () => {
  const { D, G } = await make(); D.signIn('t1'); await no(G.create({ name: 'x', classId: 'cb' }), 'other-class'); let s = await G.create({ name: 'be', note: 'n', classId: 'ca' });
  D.signIn('s1'); assert.equal((await G.list('ca')).length, 0); await no(G.list('cb'), 'other-class'); await no(G.addQuestions(s.id, [q('x')]), 'not-staff'); await no(G.mine(), 'not-staff'); await no(G.classRuns('ca'), 'not-staff');
  D.signIn('t1'); s = (await G.addQuestions(s.id, [q('a'), q('b')], s.rev)).set; await no(G.addQuestions(s.id, [q('c')], 1), 'stale-grammar'); await no(G.addQuestions(s.id, [q('a', 0)]), 'answer-conflict'); assert.equal((await G.addQuestions(s.id, [q('a')])).added, 0); await no(G.setClasses(s.id, ['ca', 'cb']), 'other-class'); await no(G.setClasses(s.id, []), 'no-class');
  D.signIn('t2'); assert.equal((await G.mine()).length, 0); await no(G.list('ca'), 'other-class'); await no(G.removeQuestion(s.id, s.questions[0].id), 'other-class'); await no(G.remove(s.id), 'other-class'); await no(G.classRuns('ca'), 'other-class');
  D.signIn('a1'); await G.setClasses(s.id, ['ca', 'cb']); D.signIn('t1'); await no(G.remove(s.id), 'other-class'); assert.deepEqual((await G.setClasses(s.id, [])).classIds, ['cb']); D.signIn('s1'); assert.equal((await G.list('ca')).length, 0); D.signIn('s3'); assert.equal((await G.list('cb')).length, 1); D.signIn('t2'); await G.remove(s.id); assert.equal((await G.mine()).length, 0);
});
test('批改在資料層：重送只算一次、不能亂報、錯的題目下次先出', async () => {
  const { D, G } = await make(), { pickGrammar } = await load(); D.signIn('t1'); let s = await G.create({ name: 'be', classId: 'ca' }); s = (await G.addQuestions(s.id, Array.from({ length: 12 }, (_, i) => q('q' + i)))).set; const [a, b] = s.questions, op = (opId, answers, rev = s.rev) => G.commit('ca', { opId, setId: s.id, rev, answers });
  await no(op('op-1', [[a.id, 1]]), 'not-self'); D.signIn('s3'); await no(op('op-1', [[a.id, 1]]), 'other-class'); D.signIn('s1'); await no(op('op-1', [[a.id, 9]]), 'bad-answers'); await no(op('op-1', [[a.id, 1], [a.id, 1]]), 'bad-answers'); await no(op('op-1', [['zz', 1]]), 'bad-answers'); await no(op('op-1', [[a.id, 1]], 1), 'stale-grammar');
  const r = await op('op-1', [[a.id, 1], [b.id, 0]]); assert.equal(r.first.ok, 1); assert.deepEqual(r.wrong, [b.id]); assert.equal((await op('op-1', [[a.id, 1], [b.id, 0]])).tries, 1); assert.equal(pickGrammar(s, r)[0], b.id); assert.equal(pickGrammar(s, r).length, 10); assert(!pickGrammar(s, r).includes(a.id), '會的最後才出');
  const r2 = await op('op-2', [[b.id, 1]]); assert.deepEqual(r2.wrong, []); assert.equal(r2.first.n, 2); assert.equal(r2.last.n, 1); D.signIn('t1'); assert.equal((await G.classRuns('ca')).length, 1);
});
test('匯出：公式字元擋掉、引號換行照規則、沒有答對率不寫成 0', async () => {
  const { toCsv, detailRows, summaryRows } = await load(); assert.equal(toCsv([['=1+1', 'a"b', null, 0]]), '\uFEFF"\'=1+1","a""b","","0"');
  const base = { className: '甲', students: [{ id: 's1', name: 'A' }], word: i => i.toUpperCase(), from: 'x', to: 'y', runs: [{ id: 'r2', date: '2026-12-02', extra: false, name: 'N' }, { id: 'r1', date: '2026-12-01', extra: true, name: 'N' }], rows: { r1: [{ studentId: 's1', status: 'done', firstTryRate: 80, wrongIds: ['u', 'v'], corrected: ['u'] }, { studentId: 'gone', status: 'done' }], r2: [{ studentId: 's1', status: 'notStarted', wrongIds: [], corrected: [] }] } };
  const d = detailRows(base); assert.equal(d.length, 3); assert.deepEqual(d[1].slice(1), ['2026-12-01', 'A', 's1', '額外練習', 'N', '完成', '80%', '', 'U、V', 'V']); assert.equal(d[2][7], '未記錄');
  const s = summaryRows({ ...base, review: {}, points: {}, grammar: [] }); assert.deepEqual(s[1].slice(4, 8), [2, 1, 1, '80%']); assert.equal(s[0].length, s[1].length);
});
