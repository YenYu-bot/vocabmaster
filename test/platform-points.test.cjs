// P2：逾期複習、自由測驗、文法的正式積分（features/points.mjs、data/synthetic.mjs commitOverdueReview／commitQuizAnswer／commitGrammarSet）。
// 規則照 VocabMaster app.js（taskFinish kind='overdue'、prepareQuizScore、finishGrammarQuiz）；新平台只多一層 opId，重送、兩個分頁都只加一次。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const P = import('../platform/features/points.mjs');
const DT = import('../modules/daily-task.js');
const SEED = import('../platform/data/synthetic-seed.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const TODAY = '2026-12-23';
const today = () => TODAY;
async function tabs(uid, n = 2) {
  const { createAdapter } = await A;
  const s = memStorage();
  const list = Array.from({ length: n }, () => createAdapter('synthetic', { storage: s, today, strict: true }));
  list.forEach(a => a.signIn(uid));
  return { s, list };
}
// 丁（A 班）逾期的字：前 6 個做一批
async function overdueDelta(ad, { wrong = [], opId = 'od-test1' } = {}) {
  const { GRAD_INTERVALS } = await DT, { OVERDUE_S4 } = await SEED;
  const batch = OVERDUE_S4.slice(0, 6).map(e => 'w-ph-' + e);
  const quiz = batch.map(id => [id, 'mc']);
  return { opId, classId: 'demo-A', today: TODAY, intervals: GRAD_INTERVALS.standard, wordIds: batch,
    st: { quiz, ans: quiz.map((q, i) => ({ ok: !wrong.includes(i), given: '' })), forgot: [] } };
}

test('逾期複習：第一次答對每題 10 分；只改這批字的排程、quiz_stats、複習本；不寫 daily_progress、known', async () => {
  const { list: [a] } = await tabs('demo-s4');
  const before = await a.getUser('demo-s4');
  const d = await overdueDelta(a, { wrong: [1] });
  const r = await a.commitOverdueReview('demo-s4', d);
  assert.equal(r.applied, true); assert.equal(r.gain, 50);
  assert.equal(r.user.score, before.score + 50);
  assert.deepEqual(r.user.daily_progress, before.daily_progress, '不算每日進度');
  assert.deepEqual(r.user.known, before.known);
  assert.ok(r.user.notebook.includes(d.wordIds[1]), '答錯的字加入複習本');
  d.wordIds.forEach(id => assert.ok(r.user.sr['demo-A_' + id].nextDate > TODAY, '這批字排到之後'));
  assert.equal(r.user.sr['demo-A_' + d.wordIds[1]].level, 1, '答錯回到 1 格');
  assert.equal(r.user.quiz_stats[d.wordIds[0]].attempts, 1);
  const other = Object.keys(before.sr).filter(k => !d.wordIds.some(id => k.endsWith(id)));
  other.forEach(k => assert.deepEqual(r.user.sr[k], before.sr[k], '別的字排程不動'));
  assert.equal(r.user.point_ops.at(-1).src, 'overdue'); assert.equal(r.user.point_ops.at(-1).pts, 50);
});

test('逾期複習：同一個 opId 重送、兩個分頁同一份作答只加一次；另一份作答補同一批字也不再加', async () => {
  const { list: [a, b] } = await tabs('demo-s4');
  const start = (await a.getUser('demo-s4')).score;
  const d = await overdueDelta(a);
  const r1 = await a.commitOverdueReview('demo-s4', d);
  const r2 = await b.commitOverdueReview('demo-s4', d);
  assert.equal(r1.applied, true); assert.equal(r2.applied, false); assert.equal(r2.reason, 'done'); assert.equal(r2.gain, 60, '重送拿回那一次的分數');
  const r3 = await b.commitOverdueReview('demo-s4', await overdueDelta(b, { opId: 'od-other' }));
  assert.equal(r3.applied, false); assert.equal(r3.reason, 'stale', '這批字已經不是逾期');
  assert.equal((await a.getUser('demo-s4')).score, start + 60);
});

test('逾期複習：別班、別人、壞掉的 delta 都拒絕', async () => {
  const { list: [a] } = await tabs('demo-s4');
  const d = await overdueDelta(a);
  await assert.rejects(a.commitOverdueReview('demo-s4', { ...d, classId: 'demo-B' }), e => e.reason === 'other-class');
  await assert.rejects(a.commitOverdueReview('demo-s1', d), e => e.reason === 'not-self');
  await assert.rejects(a.commitOverdueReview('demo-s4', { ...d, opId: '' }), /no op id/);
  await assert.rejects(a.commitOverdueReview('demo-s4', { ...d, st: { ...d.st, ans: [] } }), /bad answers/);
});

test('自由測驗：答對 +10，一天最多 100（照 FREE_QUIZ_DAILY_CAP），隔天重新算；答錯加入複習本；quiz_stats 每題 +1', async () => {
  const { mergeQuizAnswer, FREE_QUIZ_DAILY_CAP } = await P;
  assert.equal(FREE_QUIZ_DAILY_CAP, 100);
  let u = { score: 7, quiz_stats: {}, notebook: [] };
  for (let i = 0; i < 12; i++) { const r = mergeQuizAnswer(u, { opId: 'q' + i, wid: 'w1', ok: true, today: TODAY }); u = { ...u, ...r.patch }; }
  assert.equal(u.score, 107); assert.equal(u.practice.pts, 100); assert.equal(u.quiz_stats.w1.attempts, 12); assert.equal(u.quiz_stats.w1.correct, 12);
  const capped = mergeQuizAnswer(u, { opId: 'q99', wid: 'w1', ok: true, today: TODAY });
  assert.equal(capped.gain, 0); assert.equal(capped.capped, true);
  const tomorrow = mergeQuizAnswer(u, { opId: 'q100', wid: 'w1', ok: true, today: '2026-12-24' });
  assert.equal(tomorrow.gain, 10); assert.equal(tomorrow.patch.practice.pts, 10);
  const wrong = mergeQuizAnswer(u, { opId: 'q101', wid: 'w2', ok: false, today: TODAY });
  assert.deepEqual(wrong.patch.notebook, ['w2']); assert.equal(wrong.gain, 0);
  const wrongAgain = mergeQuizAnswer({ ...u, notebook: ['w2'] }, { opId: 'q102', wid: 'w2', ok: false, today: TODAY });
  assert.equal(wrongAgain.patch.notebook, undefined, '已經在複習本就不再寫');
  assert.equal(mergeQuizAnswer(u, { opId: 'q3', wid: 'w1', ok: true, today: TODAY }).applied, false, '同一個 opId 不再記');
});

test('文法：答對每題 5 分；同一組一天只算第一次拿到分數的那一次；全錯不算拿過；和自由測驗共用 practice 不互相蓋掉', async () => {
  const { mergeGrammarSet, mergeQuizAnswer } = await P;
  let u = { score: 0, practice: { d: TODAY, pts: 30 } };
  const zero = mergeGrammarSet(u, { opId: 'g0', setId: 'gs1', correct: 0, total: 4, today: TODAY });
  assert.equal(zero.gain, 0); assert.equal(zero.patch.practice, undefined, '0 分不記成已拿過（照舊）');
  const r1 = mergeGrammarSet(u, { opId: 'g1', setId: 'gs1', correct: 3, total: 4, today: TODAY });
  assert.equal(r1.gain, 15); u = { ...u, ...r1.patch };
  assert.deepEqual(u.practice, { d: TODAY, pts: 30, g: ['gs1'] }, '自由測驗今天的 30 分還在');
  const r2 = mergeGrammarSet(u, { opId: 'g2', setId: 'gs1', correct: 4, total: 4, today: TODAY });
  assert.equal(r2.gain, 0); assert.equal(r2.already, true);
  const q = mergeQuizAnswer(u, { opId: 'q1', wid: 'w', ok: true, today: TODAY });
  assert.deepEqual(q.patch.practice.g, ['gs1'], '自由測驗加分時文法的紀錄還在');
  const next = mergeGrammarSet(u, { opId: 'g3', setId: 'gs1', correct: 2, total: 4, today: '2026-12-24' });
  assert.equal(next.gain, 10, '隔天又可以拿');
  assert.equal(mergeGrammarSet(u, { opId: 'g1', setId: 'gs1', correct: 4, total: 4, today: TODAY }).applied, false);
});

test('資料層：自由測驗、文法兩個分頁同一個 opId 只加一次；不在這班拒絕', async () => {
  const { list: [a, b] } = await tabs('demo-s3');
  const start = (await a.getUser('demo-s3')).score;
  const op = { opId: 'q-tab', wid: 'w-cA1-cat', ok: true, today: TODAY, classId: 'demo-A', courseId: 'cA1' };
  const [x, y] = await Promise.all([a.commitQuizAnswer('demo-s3', op), b.commitQuizAnswer('demo-s3', op)]);
  assert.equal([x, y].filter(r => r.applied).length, 1);
  const g = { opId: 'g-tab', setId: 'gs-demo1', correct: 2, total: 3, today: TODAY, classId: 'demo-B' };
  await a.commitGrammarSet('demo-s3', g); await b.commitGrammarSet('demo-s3', g);
  const u = await a.getUser('demo-s3');
  assert.equal(u.score, start + 10 + 10);
  assert.equal(u.quiz_stats['w-cA1-cat'].attempts, 1);
  await assert.rejects(a.commitQuizAnswer('demo-s3', { ...op, opId: 'q-c', classId: 'demo-C' }), e => e.reason === 'other-class');
  await assert.rejects(a.commitGrammarSet('demo-s1', { ...g, opId: 'g-x' }), e => e.reason === 'not-self');
});

test('積分紀錄：今日任務從 daily_progress 算，練習從 point_ops；可以只看一個班', async () => {
  const { pointsHistory } = await P;
  const u = { daily_progress: { 'demo-A_2026-12-22': { quizDone: true, quizCorrect: 7, quizTotal: 8 }, 'demo-B_2026-12-22': { quizDone: true, quizCorrect: 2, quizTotal: 2 }, 'demo-A_2026-12-23': { studyDone: true } },
    point_ops: [{ id: 'a', src: 'quiz', pts: 10, day: TODAY, classId: 'demo-A', at: 2 }, { id: 'b', src: 'grammar', pts: 5, day: TODAY, classId: 'demo-B', at: 3 }] };
  const all = pointsHistory(u);
  assert.deepEqual(all.map(r => [r.src, r.pts]), [['grammar', 5], ['quiz', 10], ['daily', 70], ['daily', 20]]);
  assert.deepEqual(pointsHistory(u, { classId: 'demo-A' }).map(r => r.src), ['quiz', 'daily']);
});
