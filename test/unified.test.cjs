// 三站整合資料層入口：班級隔離、關卡題數上限、學生改不了成績。用記憶體儲存，不連網路。
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const load = () => import('../platform/unified/data-entry.mjs');
const DAY = 86400000, NOW = Date.parse('2026-12-28T02:00:00Z'), W = ['u-1', 'u-2', 'u-3', 'u-4', 'u-5'];
const ACC = [{ id: 's1', name: 'A', role: 'student', classes: ['ca'] }, { id: 's2', name: 'B', role: 'student', classes: ['ca'] }, { id: 's3', name: 'C', role: 'student', classes: ['cb'] },
  { id: 't1', name: 'T1', role: 'teacher', assignedClasses: ['ca'] }, { id: 't2', name: 'T2', role: 'teacher', assignedClasses: ['cb'] }, { id: 't0', name: 'T0', role: 'teacher', assignedClasses: [] }, { id: 'a1', name: 'AD', role: 'admin', isSuper: true }];
const acts = [{ id: 'check', count: 6 }, { id: 'write', count: 3 }];
const task = x => ({ id: 'task-0001', classId: 'ca', audience: ['*'], scope: { type: 'unit', courseId: 'P', unitIds: ['P1_A'] }, dailyCount: 3, activities: acts, pass: { minAccuracy: 80, needAllRequired: true }, startDate: '2026-12-28', dueDate: '2026-12-30', requireCorrection: true, reward: false, repeat: 'daily', ...x });
async function make() {
  const m = new Map(), storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }, clock = { t: NOW };
  const D = (await load()).createUnifiedData({ storage, accounts: ACC, classes: { ca: { open: ['P1'] }, cb: { open: [] } }, now: () => clock.t,
    pool: s => (s.type === 'words' ? (s.wordIds.every(i => W.includes(i)) ? s.wordIds : []) : W), limits: (k, n) => (k === 'new' ? 3 : k === 'check' ? 2 * n : k === 'write' ? n : 0) });
  const as = async (id, fn) => { D.signIn(id); return fn(D.contract); };
  return { D, as, clock };
}
const denied = (p, reason) => assert.rejects(p, e => { if (reason) assert.equal(e.reason, reason); return true; });
const RID = 'task-0001_2026-12-28', done = { type: 'complete', firstTryRate: 67, wrongIds: ['u-2'], completedActivities: acts };

test('別班老師、沒分班的老師、學生都不能派任務，也讀不到成績和名單', async () => {
  const { D, as } = await make(); await as('t1', c => c.saveTask(task()));
  for (const id of ['t2', 't0']) { await denied(as(id, c => c.saveTask(task({ id: 'task-0002' }))), 'other-class'); await denied(as(id, c => c.listRunProgress(RID)), 'other-class'); await denied(as(id, c => c.listClassTaskRuns('ca')), 'other-class'); D.signIn(id); assert.throws(() => D.classStudents('ca')); assert(!D.myClasses().includes('ca')); }
  await denied(as('s1', c => c.saveTask(task({ id: 'task-0003' }))), 'not-staff'); await denied(as('s1', c => c.listRunProgress(RID)), 'not-staff'); D.signIn('s1'); assert.deepEqual(D.myClasses(), []); assert.throws(() => D.classStudents('ca'));
  assert.equal((await as('a1', c => c.listRunProgress(RID))).length, 2);
});
test('學生只能寫自己的進度，別班學生看不到也不能做', async () => {
  const { as } = await make(); await as('t1', c => c.saveTask(task()));
  await denied(as('s1', c => c.commitTaskProgress(RID, 's2', done)), 'not-self'); await denied(as('s3', c => c.commitTaskProgress(RID, 's3', done)), 'other-class'); await denied(as('s3', c => c.myTaskRuns('s3', 'ca')), 'other-class');
  await denied(as(null, c => c.commitTaskProgress(RID, 's1', done)));
});
test('指定學生的任務，同班其他人看不到；不能派給別班學生', async () => {
  const { as } = await make(); await as('t1', c => c.saveTask(task({ audience: ['s1'] })));
  assert.equal((await as('s1', c => c.myTaskRuns('s1', 'ca'))).runs.length, 1); assert.equal((await as('s2', c => c.myTaskRuns('s2', 'ca'))).runs.length, 0);
  await denied(as('s2', c => c.commitTaskProgress(RID, 's2', done)), 'not-assigned'); await denied(as('t1', c => c.saveTask(task({ id: 'task-0004', audience: ['s3'] }))));
});
test('關卡、題數、單字範圍不對就派不出去', async () => {
  const { as } = await make();
  for (const x of [{ activities: [{ id: 'check', count: 7 }] }, { activities: [{ id: 'nope', count: 1 }] }, { activities: [{ id: 'new', count: 4 }] }, { scope: { type: 'words', courseId: 'P', unitIds: ['P1_A'], wordIds: ['zz'] } }, { scope: { type: 'unit', courseId: 'P', unitIds: ['P9_A'] } }]) await denied(as('t1', c => c.saveTask(task(x))));
  await denied(as('t2', c => c.saveTask(task({ classId: 'cb' }))));
});
test('成績送出後改不了；少做一關不收；訂正只收原本的錯字，訂正完才算完成', async () => {
  const { as } = await make(); await as('t1', c => c.saveTask(task())); const put = e => as('s1', c => c.commitTaskProgress(RID, 's1', e)), row = async () => (await as('t1', c => c.listRunProgress(RID)))[0];
  assert.equal((await put({ ...done, completedActivities: acts.slice(0, 1) })).applied, false); assert.equal((await put({ ...done, wrongIds: ['u-5'] })).applied, false);
  assert.equal((await put(done)).applied, true); assert.equal((await put({ ...done, firstTryRate: 100, wrongIds: [] })).applied, false); assert.equal((await row()).firstTryRate, 67); assert.equal((await row()).status, 'needsCorrection');
  assert.equal((await put({ type: 'correct', ids: ['u-1'] })).applied, false); await put({ type: 'correct', ids: ['u-2'] }); assert.equal((await row()).status, 'done');
});
test('老師改任務不影響今天；逾期補做算在原來那一天', async () => {
  const { as, clock } = await make(); await as('t1', c => c.saveTask(task())); await as('t1', c => c.saveTask(task({ dailyCount: 2, activities: [{ id: 'write', count: 2 }] })));
  const runs = Object.fromEntries((await as('t1', c => c.listClassTaskRuns('ca'))).map(r => [r.date, r.spec.wordIds.length])); assert.deepEqual(runs, { '2026-12-28': 3, '2026-12-29': 2, '2026-12-30': 2 });
  clock.t = NOW + DAY; assert.deepEqual((await as('s1', c => c.myTaskRuns('s1', 'ca'))).overdue.map(x => x.run.date), ['2026-12-28']); const r = await as('s1', c => c.commitTaskProgress(RID, 's1', { ...done, wrongIds: [] })); assert.equal(r.progress.late, true); assert.equal(r.progress.date, '2026-12-28');
});
test('主教材和額外練習是兩項任務，編號成對，成績分開', async () => {
  const { taskRole, pairId } = await load(), { as } = await make(), x = pairId('task-0001', 'extra'); assert.equal(x, 'xask-0001'); assert.equal(pairId(x, 'main'), 'task-0001'); assert.equal(taskRole(x), 'extra'); assert.equal(taskRole('task-0001'), 'main');
  await as('t1', c => c.saveTask(task())); await as('t1', c => c.saveTask(task({ id: x }))); await as('s1', c => c.commitTaskProgress(RID, 's1', { ...done, wrongIds: [] }));
  assert.equal((await as('t1', c => c.listRunProgress(RID)))[0].status, 'done'); assert.equal((await as('t1', c => c.listRunProgress(x + '_2026-12-28')))[0].status, 'notStarted');
});
test('單字學習狀況：一個字一份，重送不重複；只能寫自己的，老師只看得到自己班', async () => {
  const { D } = await make(), { level, weakSkills } = await load(); D.signIn('s1');
  await D.saveSkills('ca', { opId: 'a', marks: [['u-1', 'h', false], ['u-1', 'p', true]] }); const w = await D.saveSkills('ca', { opId: 'a', marks: [['u-1', 'h', false]] });
  assert.deepEqual(w, { 'u-1': { h: [1, 0, 0], p: [1, 1, 1] } }); assert.equal(level(w, 'u-1', 'p'), 2); assert.deepEqual(weakSkills(w, 'u-1'), ['h']);
  await denied(D.saveSkills('cb', { opId: 'b', marks: [['u-1', 'h', true]] }), 'other-class'); await denied(D.saveSkills('ca', { opId: 'b', marks: [['u-1', 'z', true]] }), 'bad-skill'); await denied(D.classSkills('ca'));
  D.signIn('s2'); assert.deepEqual(await D.mySkills('ca'), {}); D.signIn('t2'); await denied(D.classSkills('ca'), 'other-class'); await denied(D.saveSkills('ca', { opId: 'c', marks: [['u-1', 'h', true]] }), 'not-self');
  D.signIn('t1'); assert.deepEqual(Object.keys(await D.classSkills('ca')), ['s1']); D.signIn(null); await denied(D.classSkills('ca'));
});
test('複習：答對往後排、答錯隔天、同一天不多跳；複習本和轉班', async () => {
  const { D, as, clock } = await make(), save = (w, ok, n) => D.saveSkills('ca', { opId: 'r-' + n, marks: [[w, 'h', ok]] }), due = async () => (await D.myReview('ca')).due;
  D.signIn('s1'); await save('u-1', true, 1); await save('u-2', false, 2); await save('u-1', true, 3); assert.deepEqual(await due(), []);
  clock.t = NOW + DAY; assert.deepEqual(await due(), ['u-2']); await save('u-1', true, 4); clock.t = NOW + 2 * DAY; assert.deepEqual(await due(), ['u-2', 'u-1']);
  await save('u-1', true, 5); clock.t = NOW + 5 * DAY; assert.deepEqual(await due(), ['u-2']); clock.t = NOW + 6 * DAY; assert.deepEqual(await due(), ['u-2', 'u-1']);
  await D.setBook('ca', 'u-3', true); await D.setBook('ca', 'u-3', true); assert.deepEqual((await D.myReview('ca')).book, ['u-3']); await assert.rejects(D.setBook('cb', 'u-3', true)); await assert.rejects(D.myReview('cb')); await assert.rejects(D.carrySkills('s1', 'ca', 'cb'));
  D.signIn('t1'); await assert.rejects(D.carrySkills('s1', 'ca', 'cb')); await assert.rejects(D.setBook('ca', 'u-3', true)); D.signIn('a1'); assert.equal(await D.carrySkills('s1', 'ca', 'cb'), true); assert.equal(await D.carrySkills('s1', 'ca', 'cb'), false); assert.equal(Object.keys((await D.classSkills('cb')).s1).length, 2);
});
test('複習一定會結束：答對 6 次畢業；一直錯就先停；時對時錯也不會沒完沒了', async () => {
  const { mergeReview, dueWords, toGrad } = await import('../platform/features/contract/word-skills.mjs'), day = i => new Date(NOW + i * DAY).toISOString().slice(0, 10);
  const run = f => { let sr = {}, n = 0, last = -1; for (let i = 0; i < 1500; i++) if (!i || dueWords({}, sr, day(i)).length) { sr = mergeReview(sr, [['u-1', 'h', f(n)]], day(i)); n++; last = i; } return { r: sr['u-1'], n, last }; };
  const a = run(() => true); assert.equal(a.n, 6); assert(a.r.grad); assert.equal(a.last, 58); assert.equal(toGrad(a.r), 0);
  const b = run(() => false); assert.equal(b.n, 5); assert(b.r.stuck);
  for (let seed = 1; seed <= 200; seed++) { let x = seed; const c = run(() => (x = x * 16807 % 2147483647) % 10 < 6); assert(c.r.grad || c.r.stuck, '沒有結束'); assert(c.n <= 35, '次數太多 ' + c.n); }
  const g = { 'u-1': a.r }; assert.deepEqual(mergeReview(g, [['u-1', 'h', true]], day(900)), g); const back = mergeReview(g, [['u-1', 'h', false]], day(900)); assert(!back['u-1'].grad); assert.deepEqual(dueWords({}, back, day(904)), ['u-1']);
});
test('每天複習有上限；停下來的字學生可以重新開始；老師只看得到自己班的畢業數', async () => {
  const { D, clock } = await make(); D.signIn('s1'); const many = Array.from({ length: 60 }, (_, i) => 'w-' + i);
  await D.saveSkills('ca', { opId: 'm1', marks: many.map(w => [w, 'h', true]) }); clock.t = NOW + 2 * DAY; const r = await D.myReview('ca'); assert(r.due.length > 0 && r.due.length < 60); assert.equal(r.due.length + r.later, 60);
  await D.saveSkills('ca', { opId: 'm2', marks: r.due.map(w => [w, 'h', true]) }); const r2 = await D.myReview('ca'); assert.equal(r2.due.length, 0); assert.equal(r2.later, 60 - r.due.length);
  for (let i = 0; i < 5; i++) { clock.t = NOW + (3 + i) * DAY; await D.saveSkills('ca', { opId: 'x' + i, marks: [['u-1', 'h', false]] }); } assert.deepEqual((await D.myReview('ca')).stuck, ['u-1']); assert(!(await D.myReview('ca')).due.includes('u-1'));
  D.signIn('t1'); assert.deepEqual((await D.classReview('ca')).s1.stuck, ['u-1']); await assert.rejects(D.restartWord('ca', 'u-1')); D.signIn('t2'); await assert.rejects(D.classReview('ca')); D.signIn('s2'); await assert.rejects(D.classReview('ca')); assert.equal(await D.restartWord('ca', 'u-1'), false);
  D.signIn('s1'); assert.equal(await D.restartWord('ca', 'u-1'), true); assert.deepEqual((await D.myReview('ca')).stuck, []);
});
test('字尾的聲音要整段唸：-an 不可以只播 a；每個按鈕都要有音檔和文字', () => {
  const dir = path.join(__dirname, '..', 'platform', 'unified', 'demo'), src = fs.readFileSync(path.join(dir, 'material.js'), 'utf8'), DATA = new Function(src + ';return DATA')();
  let f; new Function('BHA', fs.readFileSync(path.join(dir, 'a', 'snd.js'), 'utf8'))(x => { f = x.f; }); let n = 0;
  for (const u of DATA.units) for (const t of u.texts) for (const [l, , s] of t.groups) { if (/^-[aeiou]/.test(l)) { n++; assert(s && s.length, l + ' 沒有聲音'); }
    for (const [k, label] of s || []) { assert(f['#' + k], k); assert(label); if (/^-[aeiou][a-z]+$/.test(l)) assert(k.length > 2, `${l} 只播 ${k}`); } }
  assert(n >= 4);
});
test('老師看自己練習：照課整理字數、答對率、要加強的字；一位學生只讀一份，別班老師看不到', async () => {
  const { D } = await make(), M = await load(); D.signIn('s1');
  await D.saveSkills('ca', { opId: 'p1', marks: [['u-1', 'h', true], ['u-1', 'p', false], ['u-2', 'h', true]], src: { 'u-1': 'J2-17-0', 'u-2': 'J2-9-0' } });
  D.signIn('t1'); const P = await D.classPractice('ca'); assert.deepEqual(Object.keys(P.skills), ['s1']); assert.match(P.last.s1, /^\d{4}-\d\d-\d\d$/); assert.deepEqual(P.review, await D.classReview('ca')); assert.deepEqual(P.skills, await D.classSkills('ca'));
  const L = M.practiceByLesson(P.skills.s1, P.src.s1, () => null); assert.deepEqual(L.map(x => [x.lesson, x.ids, x.tries, x.right, x.weak]), [['J2-17-0', ['u-1'], 2, 1, ['u-1']], ['J2-9-0', ['u-2'], 1, 1, []]]);
  assert.deepEqual([M.rateOf(L[0]), M.rateOf({ tries: 0, right: 0 })], [50, null]);
  // 以前沒記課的字用 home 找；找不到的不列
  assert.deepEqual(M.practiceByLesson({ a: { h: [1, 1, 1] }, b: { h: [1, 0, 0] } }, {}, i => (i === 'a' ? 'PL-1-0' : null)).map(x => x.lesson), ['PL-1-0']);
  const C = M.classByLesson([{ id: 's1', lessons: L }, { id: 's2', lessons: [{ lesson: 'J2-17-0', ids: ['u-1'], tries: 2, right: 2, weak: ['u-1'] }] }]); assert.deepEqual(C[0], { lesson: 'J2-17-0', who: ['s1', 's2'], tries: 4, right: 3, weak: [{ w: 'u-1', n: 2 }] });
  D.signIn('t2'); await denied(D.classPractice('ca'), 'other-class'); D.signIn('s1'); await denied(D.classPractice('ca')); D.signIn(null); await denied(D.classPractice('ca'));
});
test('每一次練習存一筆：老師一週一週看；重送不會變兩筆；別班看不到；不能拿來領點數', async () => {
  const { D, clock } = await make(), M = await load(), rec = x => M.logRecord({ studentId: 's1', classId: 'ca', courseId: 'x', kind: 'free', lessons: ['J2-17-0', 'J2-17-0'], total: 12, rate: 75, wrongIds: ['u-1', 'u-1', 'u-2'], sec: 190.4, day: D.logDay(), ...x });
  D.signIn('s1'); const id = D.newLogId(), r = rec(); assert.deepEqual([r.unitIds, r.wrongIds, r.durationSec, r.activityId], [['J2-17-0'], ['u-1', 'u-2'], 190, 'free']); assert.match(r.lessonId, /^self-\d{8}$/);
  assert.equal(await D.saveLog(id, r), true); assert.equal(await D.saveLog(id, r), false); clock.t += 60000; await D.saveLog(D.newLogId(), rec({ kind: 'rev', rate: 100, wrongIds: [] }));
  for (const bad of [rec({ kind: 'quiz-x' }), rec({ total: 0 }), rec({ rate: 101 }), { ...r, lessonId: 'J2-17-0' }]) await denied(D.saveLog(D.newLogId(), bad), 'bad-log');
  await denied(D.saveLog('x', r), 'bad-log'); await denied(D.saveLog(D.newLogId(), rec({ studentId: 's2' })), 'not-self'); await denied(D.saveLog(D.newLogId(), rec({ classId: 'cb' })), 'other-class'); await denied(D.classLogs('ca'));
  D.signIn('t1'); const L = await D.classLogs('ca'); assert.deepEqual(L.map(x => [x.studentId, x.activityId, x.firstTryRate]), [['s1', 'rev', 100], ['s1', 'free', 75]]); assert(L[0].submittedAt > L[1].submittedAt); assert.deepEqual(await D.classLogs('ca', 1), []);
  clock.t += 7 * DAY; assert.deepEqual(await D.classLogs('ca'), []); assert.equal((await D.classLogs('ca', 1)).length, 2); D.signIn('t2'); await denied(D.classLogs('ca'), 'other-class');
  const { weekOf } = await import('../platform/unified/practice-log.mjs'); assert.deepEqual(['2026-12-28', '2026-12-30', '2027-01-03', '2027-01-04'].map(weekOf), ['2026-12-28', '2026-12-28', '2026-12-28', '2027-01-04']);
});
test('通過一課：整課都考、95% 照題數算；短的考試不算；以前通過的照舊標準', async () => {
  const { examPass, examFull, examNeed, wrongMax } = await load(), r = (total, correct, mark) => ({ range: `PL-1-0|PL 第1課${mark ? '|' + mark : ''}`, total, correct });
  assert.deepEqual([50, 40, 39, 20, 19, 14, 1].map(wrongMax), [2, 2, 1, 1, 0, 0, 0]); assert.deepEqual([12, 50, 63].map(examNeed), [12, 50, 50]);
  for (let n = 1; n <= 50; n++) for (let c = 0; c <= n; c++) assert.equal(examPass(r(n, c, '整課'), n), n - c <= wrongMax(n), `${c}/${n}`);
  assert(examPass(r(50, 48, '整課'), 63)); assert(!examPass(r(19, 18, '整課'), 19)); // 18/19 四捨五入是 95 分，但沒有到 95%
  assert(!examPass(r(10, 10, '部分'), 40)); assert(!examFull(r(10, 10, '部分'), 40));
  assert(examPass(r(10, 8), 40)); assert(!examPass(r(10, 7), 40)); assert(!examPass(r(9, 9), 40)); assert(examPass(r(6, 5), 6)); // 沒有記號＝以前的考試
  assert(examPass(r(38, 37, '整課'), 41)); // 之後多了幾個能出題的字，通過了還是通過
});
test('要重考的那幾場：成績留著，不算通過；別人的、重考的不受影響', async () => {
  const { VOID, voided, examPass } = await load(), r = id => ({ id, range: 'J2-1-0|國二', total: 20, correct: 17 }); assert.equal(VOID.size, 2);
  for (const v of VOID) { assert.match(v, /^[A-Za-z0-9-]{16}$/); assert(voided(r('bhcs99999_' + v))); assert(!examPass(r('bhcs99999_' + v), 30)); assert(!voided(r('bhcs99999_' + v + 'x'))); }
  assert(examPass(r('bhcs99999_AAAAAAAAAAAAAAAA'), 30)); assert(!voided({}));
});
