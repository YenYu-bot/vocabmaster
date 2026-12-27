// 每課獎勵點數的防刷分：照學生真的會試的作弊方法一個一個測。用記憶體儲存，不連網路。
const test = require('node:test'), assert = require('node:assert');
const load = () => import('../platform/unified/data-entry.mjs'), quiz = () => import('../platform/features/contract/lesson-quiz.mjs');
const DAY = 86400000, NOW = Date.parse('2026-12-28T02:00:00Z'), LEX = 'cat hat pig sun bed cup dog fan jet lip'.split(' ').map((t, i) => ({ id: 'w-' + t, t, zh: '意思' + 'ABCDEFGHIJ'[i] })), W = LEX.map(w => w.id), L = 'P-1-0';
const ACC = [{ id: 's1', name: 'A', role: 'student', classes: ['ca'] }, { id: 's2', name: 'B', role: 'student', classes: ['ca'] }, { id: 's3', name: 'C', role: 'student', classes: ['cb'] },
  { id: 't1', name: 'T1', role: 'teacher', assignedClasses: ['ca'] }, { id: 't2', name: 'T2', role: 'teacher', assignedClasses: ['cb'] }, { id: 'a1', name: 'AD', role: 'admin', isSuper: true }];
const acts = [{ id: 'check', count: 6 }, { id: 'write', count: 3 }], PTS = { points: { main: 10, extra: 5, quiz: 10 }, minAccuracy: 80 };
const task = x => ({ id: 'task-0001', classId: 'ca', audience: ['*'], scope: { type: 'words', courseId: 'P', unitIds: [L + '_A'], wordIds: W.slice(0, 6) }, lessonId: L, dailyCount: 3, activities: acts, pass: { minAccuracy: 80, needAllRequired: true }, startDate: '2026-12-28', dueDate: '2026-12-29', requireCorrection: true, reward: true, repeat: 'daily', ...x });
async function make({ confirm = true, set = PTS } = {}) {
  const m = new Map(), storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }, clock = { t: NOW };
  const D = (await load()).createUnifiedData({ storage, accounts: ACC, classes: { ca: { open: [L, 'P-2-0'] }, cb: { open: [L] } }, now: () => clock.t, lexicon: l => l === L ? LEX : LEX.slice(0, 4), lessonMeta: l => ({ courseId: 'P', unitIds: [l + '_A'] }),
    pool: s => (s.type === 'words' ? (s.wordIds.every(i => W.includes(i)) ? s.wordIds : []) : W), limits: (k, n) => (k === 'check' ? 2 * n : k === 'write' ? n : 0) });
  const as = (id, fn) => { D.signIn(id); return fn(D.rewards, D.contract); };
  if (confirm) await D.demoRewardConfirm(); if (set) await as('t1', r => r.saveLesson('ca', L, set));
  // 做一次測驗：right＝答對幾題（其餘亂答），sec＝花幾秒
  const take = (id, { right = 99, sec = 60, lesson = L } = {}) => as(id, async r => { const q = await r.startQuiz('ca', lesson), by = Object.fromEntries(LEX.map(w => [w.id, w])); clock.t += sec * 1000; return r.finishQuiz('ca', q.ticket.id, q.plan.map((p, i) => i < right ? (p.kind === 'spell' ? by[p.id].t : p.id) : p.kind === 'spell' ? 'zzz' : p.options.find(o => o !== p.id))); });
  const day = (id, date, x = {}) => as(id, async (r, c) => { const rid = `${x.task || 'task-0001'}_${date}`; await c.commitTaskProgress(rid, id, { type: 'start' }); clock.t += (x.sec ?? 120) * 1000; await c.commitTaskProgress(rid, id, { type: 'complete', firstTryRate: x.rate ?? 90, wrongIds: x.wrong || [], completedActivities: acts }); return r.claimTask('ca', rid); });
  return { D, as, clock, take, day, raw: m };
}
const denied = (p, reason) => assert.rejects(p, e => { if (reason) assert.equal(e.reason, reason); return true; });
const ledger = async x => (await x.as('t1', r => r.review('ca')));

test('過關測驗：通過只領一次；確認後才入帳；再測、別的條件都領不到第二次', async () => {
  const x = await make(), a = await x.take('s1'); assert.equal(a.rate, 100); assert.equal(a.reward.ok, true); assert.equal((await x.as('s1', r => r.mine('ca'))).confirmed, 0);
  await denied(x.as('s1', r => r.startQuiz('ca', L)), 'duplicate'); const [e] = await ledger(x); assert.equal(e.amount, 10); assert.equal(e.status, 'pending');
  assert.equal((await x.as('t1', (r, c) => c.confirmReward(e.id))).ok, true); assert.equal((await x.as('t1', (r, c) => c.confirmReward(e.id))).reason, 'already-confirmed');
  const m = await x.as('s1', r => r.mine('ca')); assert.equal(m.confirmed, 10); x.clock.t += 3 * DAY; await denied(x.as('s1', r => r.startQuiz('ca', L)), 'duplicate'); assert.equal((await ledger(x)).length, 1);
});
test('改點數、關掉再打開，都不能重領', async () => {
  const x = await make(); await x.take('s1'); await x.as('t1', r => r.saveLesson('ca', L, { points: { main: 0, extra: 0, quiz: 0 }, minAccuracy: 80 })); await denied(x.as('s2', r => r.startQuiz('ca', L)), 'no-setting');
  await x.as('t1', r => r.saveLesson('ca', L, { points: { main: 0, extra: 0, quiz: 50 }, minAccuracy: 80 })); await denied(x.as('s1', r => r.startQuiz('ca', L)), 'duplicate'); assert.deepEqual((await ledger(x)).map(e => e.amount), [10]);
});
test('一天最多兩次；開了就離開也算；隔天才能再測', async () => {
  const x = await make(); assert.equal((await x.take('s1', { right: 3 })).reward.reason, 'not-met'); await x.as('s1', r => r.startQuiz('ca', L)); x.clock.t += 16 * 60000;
  await denied(x.as('s1', r => r.startQuiz('ca', L)), 'daily-limit'); x.clock.t += DAY; assert.equal((await x.take('s1')).reward.ok, true);
});
test('重新開始拿到的是同一份題目，不能一直重開挑題', async () => {
  const x = await make(), a = await x.as('s1', r => r.startQuiz('ca', L)), b = await x.as('s1', r => r.startQuiz('ca', L)); assert.equal(b.resumed, true); assert.equal(b.ticket.id, a.ticket.id); assert.deepEqual(b.plan, a.plan);
});
test('答太快不算；超過時間不算；同一張不能交兩次；不能交別人的', async () => {
  const x = await make(), f = await x.take('s1', { sec: 5 }); assert.equal(f.rate, 100); assert.equal(f.reward.reason, 'too-fast'); assert.equal((await ledger(x)).length, 0);
  await denied(x.as('s1', r => r.finishQuiz('ca', f.id || 'x', [])), 'no-ticket'); const q = await x.as('s1', r => r.startQuiz('ca', L)); await denied(x.as('s2', r => r.finishQuiz('ca', q.ticket.id, q.plan.map(p => p.id))), 'no-ticket');
  x.clock.t += 16 * 60000; await denied(x.as('s1', r => r.finishQuiz('ca', q.ticket.id, q.plan.map(p => p.id))), 'expired');
  const y = await make(), k = await y.as('s1', r => r.startQuiz('ca', L)); y.clock.t += 60000; await y.as('s1', r => r.finishQuiz('ca', k.ticket.id, k.plan.map(() => 'zzz'))); await denied(y.as('s1', r => r.finishQuiz('ca', k.ticket.id, k.plan.map(p => p.id))), 'done');
});
test('不能自己寫一份假成績來領：沒有測驗單、竄改分數、拿別課的成績都不行', async () => {
  const x = await make(), fake = { studentId: 's1', classId: 'ca', courseId: 'P', unitIds: [L + '_A'], lessonId: L, questionCount: 10, firstTryRate: 100, wrongIds: [], durationSec: 60 };
  for (const activityId of ['check', 'quiz-20261228-1', 'quiz-x']) await denied(x.as('s1', (r, c) => c.recordPracticeAttempt({ ...fake, activityId })), 'bad-evidence');
  const low = await x.take('s1', { right: 3 }); assert.equal(low.rate, 30); await denied(x.as('s1', (r, c) => c.recordPracticeAttempt({ ...fake, activityId: 'quiz-20261228-1' })), 'bad-evidence');
  const at = (await x.as('s1', (r, c) => c.listPracticeAttempts('ca'))).at(-1); for (const lessonId of [L, 'P-2-0']) assert.equal((await x.as('s1', (r, c) => c.claimReward({ studentId: 's1', classId: 'ca', lessonId, conditionId: 'quiz', source: 'practice', attemptId: at.id }))).ok, false);
  assert.equal((await x.as('s1', (r, c) => c.claimReward({ studentId: 's1', classId: 'ca', lessonId: L, conditionId: 'main', source: 'practice', attemptId: at.id }))).reason, 'bad-claim'); await denied(x.as('s2', (r, c) => c.claimReward({ studentId: 's1', classId: 'ca', lessonId: L, conditionId: 'quiz', source: 'practice', attemptId: at.id })), 'not-self'); assert.equal((await ledger(x)).length, 0);
});
test('任務點數要每一天都做完；只做一天、錯字沒訂正、平均不夠都不給；做完只給一次', async () => {
  const x = await make(); await x.as('t1', (r, c) => c.saveTask(task())); const d1 = await x.day('s1', '2026-12-28'); assert.equal(d1.reason, 'task-not-done'); assert.equal(d1.done, 1); assert.equal(d1.days, 2);
  assert.equal((await x.as('s1', (r, c) => c.claimReward({ studentId: 's1', classId: 'ca', lessonId: L, conditionId: 'main', source: 'task', runId: 'task-0001_2026-12-28' }))).reason, 'task-not-done');
  await x.day('s2', '2026-12-28', { rate: 60 }); x.clock.t += DAY; assert.equal((await x.day('s1', '2026-12-29', { wrong: [W[3]] })).reason, 'task-not-done'); assert.equal((await x.day('s2', '2026-12-29')).reason, 'not-met');
  await x.as('s1', (r, c) => c.commitTaskProgress('task-0001_2026-12-29', 's1', { type: 'correct', ids: [W[3]] })); assert.equal((await x.as('s1', r => r.claimTask('ca', 'task-0001_2026-12-29'))).ok, true); assert.equal((await x.as('s1', r => r.claimTask('ca', 'task-0001_2026-12-28'))).reason, 'duplicate');
  // 老師同一課再派一次，也不會再給
  await x.as('t1', (r, c) => c.saveTask(task({ id: 'task-0002', startDate: '2026-12-29' }))); assert.equal((await x.day('s1', '2026-12-29', { task: 'task-0002' })).reason, 'duplicate'); assert.equal((await ledger(x)).length, 1);
});
test('額外練習不能拿來領主教材的點數', async () => {
  const x = await make(); await x.as('t1', (r, c) => c.saveTask(task({ id: 'xask-0001', dueDate: '2026-12-28' }))); const r = await x.day('s1', '2026-12-28', { task: 'xask-0001' }); assert.equal(r.ok, true); assert.equal(r.points, 5);
  assert.equal((await x.as('s1', (q, c) => c.claimReward({ studentId: 's1', classId: 'ca', lessonId: L, conditionId: 'main', source: 'task', runId: 'xask-0001_2026-12-28' }))).reason, 'bad-claim');
});
test('可疑的會標給老師看：答得很快、和平常練習差很多、任務做太快', async () => {
  const x = await make(); x.D.signIn('s1'); await x.D.saveSkills('ca', { opId: 'z', marks: W.slice(0, 6).map(w => [w, 'p', false]) }); await x.take('s1', { sec: 20 }); await x.as('t1', (r, c) => c.saveTask(task({ dueDate: '2026-12-28' }))); await x.day('s2', '2026-12-28', { sec: 4 }); await x.take('s2', { sec: 90 });
  const by = Object.fromEntries((await ledger(x)).map(e => [e.studentId + e.conditionId, e.flags.join()])); assert.match(by.s1quiz, /作答很快/); assert.match(by.s1quiz, /平常練習/); assert.match(by.s2main, /太快/); assert.equal(by.s2quiz, '');
});
test('退回要寫原因，學生看得到，再通過一次可以重新申請；同一份成績不能再用', async () => {
  const x = await make(); await x.take('s1'); const [e] = await ledger(x); await denied(x.as('t1', (r, c) => c.rejectReward(e.id, ' ')), 'bad-reason'); await x.as('t1', (r, c) => c.rejectReward(e.id, '太快了')); const c0 = (await x.as('s1', r => r.mine('ca'))).lessons[L].conds.find(c => c.id === 'quiz'); assert.equal(c0.status, 'rejected'); assert.equal(c0.reason, '太快了');
  assert.equal((await x.as('s1', (r, c) => c.claimReward({ studentId: 's1', classId: 'ca', lessonId: L, conditionId: 'quiz', source: 'practice', attemptId: e.sourceRef }))).reason, 'evidence-used'); const st = await x.as('s1', r => r.quizState('ca', L)); assert.equal(st.status, 'rejected'); assert.equal((await x.take('s1')).reward.ok, true);
});
test('權限：別班老師和學生不能設點數、看待確認、確認；別班學生不能測驗；總開關沒開不能確認', async () => {
  const x = await make({ confirm: false }); await x.take('s1'); const [e] = await ledger(x); assert.equal((await x.as('t1', (r, c) => c.confirmReward(e.id))).reason, 'confirm-off');
  for (const id of ['t2', 's1']) { await denied(x.as(id, r => r.saveLesson('ca', L, PTS))); await denied(x.as(id, r => r.review('ca'))); await denied(x.as(id, (r, c) => c.confirmReward(e.id))); } await denied(x.as('s3', r => r.startQuiz('ca', L)), 'other-class'); await denied(x.as('s3', r => r.settings('ca')), 'other-class');
  for (const p of [{ points: { main: -1, extra: 0, quiz: 0 }, minAccuracy: 80 }, { points: { main: 101, extra: 0, quiz: 0 }, minAccuracy: 80 }, { points: { main: 1.5, extra: 0, quiz: 0 }, minAccuracy: 80 }, { points: { main: 5, extra: 0, quiz: 0 }, minAccuracy: 10 }]) await denied(x.as('t1', r => r.saveLesson('ca', L, p)), 'bad-setting'); await denied(x.as('t1', r => r.saveLesson('ca', 'P-9-0', PTS)), 'lesson-closed');
});
test('交卷後斷線沒領到，下次打開會補領，而且只補一次', async () => {
  const x = await make(); await x.take('s1'); const k = [...x.raw.keys()].filter(k => /vm_reward_ledger|vm_practice_attempts/.test(k)); assert.equal(k.length, 2); k.forEach(i => x.raw.delete(i)); assert.equal((await x.as('s1', r => r.quizState('ca', L))).status, 'pending'); await x.as('s1', r => r.quizState('ca', L)); assert.equal((await ledger(x)).length, 1);
});
test('設定點數後，進行中的任務從明天起計點，今天的不變', async () => {
  const x = await make({ set: null }); await x.as('t1', (r, c) => c.saveTask(task({ reward: false }))); assert.equal((await x.as('t1', r => r.saveLesson('ca', L, PTS))).tasks, 1); const runs = Object.fromEntries((await x.as('t1', (r, c) => c.listClassTaskRuns('ca'))).map(r => [r.date, r.spec.reward])); assert.deepEqual(runs, { '2026-12-28': false, '2026-12-29': true });
});
test('出題：每題都有唯一正確答案；選項沒有同音字、意思相近的字；國小片語不考拼長字', async () => {
  const { planQuiz, gradeQuiz } = await quiz(), { sameSound } = await load(), words = [['deer', '鹿'], ['dear', '親愛的'], ['peer', '同儕'], ['pier', '碼頭'], ['go rock climbing', '去攀岩'], ['beer', '啤酒'], ['steer', '駕駛'], ['a day', '一天']].map(([t, zh]) => ({ id: 'w-' + t, t, zh })), T = Object.fromEntries(words.map(w => [w.id, w.t]));
  for (let s = 0; s < 400; s++) { const p = planQuiz(words, s); assert.equal(p.length, 8); for (const q of p) { if (q.kind === 'spell') { assert.notEqual(T[q.id], 'go rock climbing'); continue; } assert(q.options.includes(q.id)); assert.equal(new Set(q.options).size, q.options.length); if (q.kind === 'hear') for (const a of q.options) for (const b of q.options) assert(!sameSound(T[a], T[b]), a + b); } assert.equal(gradeQuiz(p, words, p.map(q => q.kind === 'spell' ? T[q.id].toUpperCase() : q.id)).rate, 100); }
  assert.equal(gradeQuiz(planQuiz(words, 1), words, []), null);
});
test('國高中課程照班級的學年分本，不靠課名；跨學年的交給主管指定', async () => {
  const { gradeBooks } = await load(), r = gradeBooks([{ id: 'a', name: '高一加強', classIds: ['國中-國一'], sortOrder: 2 }, { id: 'b', name: 'X', classId: '國中-國一', sortOrder: 1 }, { id: 'c', name: 'Y', classIds: ['高中-高三'] }, { id: 'd', name: 'Z', classIds: ['國中-國一', '國中-國二'] }, { id: 'e', name: 'E', classIds: ['c9'] }, { id: 'f', name: 'F', classIds: ['國小-小三'] }], { c9: { level: '國中', grade: '國二' } });
  assert.deepEqual(r.books['國一'].map(c => c.id), ['b', 'a']); assert.deepEqual(r.books['高三'].map(c => c.id), ['c']); assert.deepEqual(r.books['國二'].map(c => c.id), ['e']); assert.deepEqual(r.unsorted.map(c => c.id), ['d']);
});
test('同音字表：新教材的同音字兩個方向都認得', async () => {
  const { sameSound, hasHomophone } = await load(); for (const [a, b] of [['deer', 'dear'], ['peer', 'pier'], ['brake', 'break'], ['hair', 'hare'], ['wrap', 'rap'], ['ate', 'eight']]) { assert(sameSound(a, b) && sameSound(b, a), a + b); assert(hasHomophone(a) && hasHomophone(b)); } assert(!hasHomophone('cat'));
});

test('排名：只算確認過的、週一換週、同分同名次，學生看不到別人的全名、學號和零分', async () => {
  const x = await make(), acc = ACC; for (const a of acc) a.name = { s1: '王小明', s2: '林小華', s3: '陳小美' }[a.id] || a.name; const rank = (id, m, c = 'ca') => x.as(id, r => r.rank(c, m));
  await x.take('s1'); assert.deepEqual((await rank('s2', 'all')).map(r => r.name), ['林小華'], '還沒確認不算');
  const e = (await ledger(x))[0]; await x.as('t1', (r, c) => c.confirmReward(e.id)); const L = await rank('s2', 'week'); assert.deepEqual(L.map(r => [r.name, r.pts, r.pos, r.isMe]), [['王○明', 10, 1, false], ['林小華', 0, null, true]]); assert(!JSON.stringify(L).includes('s1')); assert.equal((await rank('s1', 'week')).length, 1, '不公布零分的同學');
  await x.take('s2'); const e2 = (await ledger(x)).find(k => k.studentId === 's2'); await x.as('t1', (r, c) => c.confirmReward(e2.id)); assert.deepEqual((await rank('t1', 'all')).map(r => [r.name, r.pos]), [['王小明', 1], ['林小華', 1]]);
  x.clock.t = Date.parse('2027-01-03T15:59:00Z'); assert.equal((await rank('s1', 'week'))[0].pts, 10); x.clock.t = Date.parse('2027-01-03T16:01:00Z'); assert.equal((await rank('s1', 'week'))[0].pts, 0); assert.equal((await rank('s1', 'all'))[0].pts, 10);
  await denied(rank('s3', 'week'), 'other-class'); await denied(rank('t2', 'all'), 'other-class'); await denied(rank('s1', 'school'), 'bad-mode');
});
