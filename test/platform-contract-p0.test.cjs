// platform-14：YenYu 12/24 18:16 審查的四個 P0（docs/platform-data-contract.md §10）。純邏輯＋合成資料層；
//   真的規則在 bhcs-system test/vocab-p0-contract-rules.cjs、Emulator 上的正式資料層在 test/platform-firestore.emu.cjs。
//   P0-1 任務實例凍結當時的任務內容（spec：版本、範圍、這一天的字、活動、門檻、訂正、獎勵），改任務只改明天以後的實例（修訂紀錄），取消要明寫
//   P0-2 訂正只能是原錯題、只增不減；「測驗完成」≠「任務全部完成」
//   P0-3 自主練習要有作答證據；駁回、重送（新證據、留歷史）；確認要開關；200 → 申請 30 仍 200 → 確認一次 230，之後怎麼送都不再給
//   P0-4 已確認累計分班（老師只讀自己班）、總覽只有本人和主管；借字投影 r_ 過期就不用
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const TASKS = import('../platform/features/contract/tasks.mjs');
const REW = import('../platform/features/contract/rewards.mjs');
const BUN = import('../platform/features/bundles.mjs');
const RANK = import('../platform/features/rank.mjs');
const SEL = import('../platform/features/course-select.mjs');
const STORE = import('../platform/data/store.mjs');
const COL = import('../platform/data/synthetic-collections.mjs');

const TW24 = Date.UTC(2026, 11, 23, 16, 0, 0);   // 台灣 12/24 00:00
const DAY = 86400000;
function memStorage() { const m = new Map(); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
const refused = reason => e => e && (e.reason === reason || e.code === reason);
const TID = 'tabcdefgh12345678', RID = d => TID + '_2026-12-' + d;
const taskA = (o = {}) => ({ id: TID, classId: 'demo-A', audience: ['*'], scope: { type: 'unit', courseId: 'ph2', unitIds: ['L9'] }, lessonId: 'L9', dailyCount: 3,
  activities: [{ id: 'p-mc', count: 6 }], pass: { minAccuracy: 80 }, startDate: '2026-12-22', dueDate: '2026-12-26', requireCorrection: true, reward: true, repeat: 'daily', ...o });
const toB = o => taskA({ scope: { type: 'unit', courseId: 'ph2', unitIds: ['L10'] }, dailyCount: 2, pass: { minAccuracy: 50 }, ...o });

async function synthetic() {
  const { createAdapter } = await A; let t = TW24 + 3600000;
  const storage = memStorage();
  const ad = createAdapter('synthetic', { storage, today: () => new Date(t + 8 * 3600000).toISOString().slice(0, 10), now: () => t, strict: true });
  const { collectionKey } = await COL;
  const rollout = flags => storage.setItem(collectionKey('vm_settings'), JSON.stringify({ class_progress_rollout: flags }));
  return { ad, storage, rollout, setNow: v => { t = v; }, as: id => { assert.ok(ad.signIn(id), 'signIn ' + id); return ad; } };
}
async function poolOf(ad, scope) {
  const { courseUnits } = await SEL;
  const course = (await ad.getCourses()).find(c => c.id === scope.courseId), words = await ad.getWords([scope.courseId]);
  const { scopePool } = await TASKS;
  return scopePool(scope, course, words, courseUnits);
}

// ── P0-1 ──
test('P0-1 純邏輯：每日的字照範圍、照順序取，跨尾端接回開頭；實例的 spec 抄那一版的任務', async () => {
  const { dailyWords, dayIndex, runSpec } = await TASKS;
  const pool = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual([0, 1, 2].map(n => dailyWords(pool, 2, n)), [['a', 'b'], ['c', 'd'], ['e', 'a']]);
  assert.deepEqual(dailyWords(['a', 'b'], 5, 3), ['a', 'b'], '題庫比每日字數少就是全部');
  assert.deepEqual(dailyWords(pool, 2, 1), dailyWords(pool.slice(), 2, 1), '同樣的題庫、同一天，一定一樣');
  assert.equal(dayIndex('2026-12-22', '2026-12-24'), 2);
  const s = runSpec({ ...taskA(), version: 3 }, ['a', 'b', 'c']);
  assert.deepEqual(s, { taskVersion: 3, scope: taskA().scope, lessonId: 'L9', dailyCount: 3, wordIds: ['a', 'b', 'c'], activities: taskA().activities, pass: { minAccuracy: 80 }, requireCorrection: true, reward: true, rewardVersion: null });
  const { lessonId, ...noLesson } = taskA({ reward: false });
  assert.ok(!('lessonId' in runSpec({ ...noLesson, version: 1 }, ['a'])), '沒有 lessonId 就不寫');
});

test('P0-1 合成資料層（審查的驗收案例）：A 單元做到一半 → 老師改成 B 單元、新題數、新門檻 → 今天續做、隔天補做照 A；明天的實例、新任務才是 B', async () => {
  const { ad, as, setNow } = await synthetic();
  const poolA = await poolOf(as('demo-t1'), taskA().scope), poolB = await poolOf(ad, toB().scope);
  assert.ok(poolA.length >= 3 && poolB.length >= 2 && poolB.some(w => !poolA.includes(w)), 'L10 有 L9 沒有的字');
  const r1 = await ad.saveTask(taskA());
  assert.equal(r1.version, 1); assert.equal(r1.runs.length, 5);
  // 學生今天（12/24）開始、做到一半
  const mine = await as('demo-s1').myTaskRuns('demo-s1', 'demo-A');
  const today = mine.runs[0].run;
  assert.equal(today.id, RID(24));
  assert.deepEqual([today.spec.taskVersion, today.spec.scope.unitIds, today.spec.dailyCount, today.spec.pass.minAccuracy], [1, ['L9'], 3, 80]);
  const { dailyWords } = await TASKS;
  assert.deepEqual(today.spec.wordIds, dailyWords(poolA, 3, 2), '12/24＝第 2 天的字');
  assert.ok((await ad.commitTaskProgress(RID(24), 'demo-s1', { type: 'start' })).applied);
  // 老師改任務：今天以前的不動，明天以後的修訂成 v2
  const r2 = await as('demo-t1').saveTask(toB());
  assert.equal(r2.version, 2);
  assert.deepEqual(r2.revised.sort(), [RID(25), RID(26)]);
  const again = (await as('demo-s1').myTaskRuns('demo-s1', 'demo-A')).runs[0].run;
  assert.deepEqual([again.spec.taskVersion, again.spec.scope.unitIds, again.spec.wordIds], [1, ['L9'], today.spec.wordIds], '今天的實例照 A');
  // 續做完成：錯題要在今天實例（A）的字裡，門檻照 A 的 80
  assert.equal((await ad.commitTaskProgress(RID(24), 'demo-s1', { type: 'complete', firstTryRate: 60, wrongIds: [poolB.find(w => !today.spec.wordIds.includes(w))] })).reason, 'not-in-run', 'B 的字不是今天的題目');
  const done = await ad.commitTaskProgress(RID(24), 'demo-s1', { type: 'complete', firstTryRate: 60, wrongIds: [today.spec.wordIds[0]] });
  assert.ok(done.applied);
  assert.deepEqual([done.progress.taskVersion, done.progress.passed, done.progress.fullyDone], [1, false, false], '60 < 80 → 沒達標（B 的門檻 50 不算）');
  // 隔天（12/25）補做 12/23 的：照 A、late
  setNow(TW24 + DAY + 3600000);
  const m2 = await ad.myTaskRuns('demo-s1', 'demo-A');
  const r23 = m2.overdue.find(x => x.run.date === '2026-12-23').run;
  assert.deepEqual([r23.spec.taskVersion, r23.spec.scope.unitIds], [1, ['L9']]);
  const late = await ad.commitTaskProgress(RID(23), 'demo-s1', { type: 'complete', firstTryRate: 85, wrongIds: [] });
  assert.deepEqual([late.progress.late, late.progress.passed, late.progress.taskVersion, late.progress.fullyDone], [true, true, 1, true]);
  // 今天（12/25）的實例是 B，留著 v1 的修訂紀錄
  const r25 = m2.runs.find(x => x.run.taskId === TID).run;
  assert.deepEqual([r25.spec.taskVersion, r25.spec.scope.unitIds, r25.spec.dailyCount, r25.spec.pass.minAccuracy, r25.spec.wordIds], [2, ['L10'], 2, 50, dailyWords(poolB, 2, 3)]);
  assert.deepEqual(Object.keys(r25.revisions), ['v1']);
  // 12/24 的實例（昨天）沒被改
  assert.equal(m2.overdue.length + m2.runs.length >= 2, true);
  // 取消：只有明天以後；取消的不列
  await assert.rejects(as('demo-t1').cancelRuns(TID, ['2026-12-25']), refused('frozen'), '今天的不能取消');
  assert.deepEqual(await ad.cancelRuns(TID, ['2026-12-26']), [RID(26)]);
  setNow(TW24 + 2 * DAY + 3600000);
  assert.ok(!(await as('demo-s1').myTaskRuns('demo-s1', 'demo-A')).runs.some(x => x.run.taskId === TID), '取消的實例不列');
  await assert.rejects(ad.commitTaskProgress(RID(26), 'demo-s1', { type: 'start' }), refused('cancelled'));
  // 新的任務用 B
  const r3 = await as('demo-t1').saveTask(toB({ id: 'tnewb000000000001', startDate: '2026-12-26', dueDate: '2026-12-27' }));
  const n = (await as('demo-s1').myTaskRuns('demo-s1', 'demo-A')).runs.find(x => x.run.taskId === 'tnewb000000000001').run;
  assert.deepEqual([r3.version, n.spec.scope.unitIds, n.spec.pass.minAccuracy], [1, ['L10'], 50]);
  // 老師端看到的是實例當時的版本
  const rows = await as('demo-t1').listRunProgress(RID(24));
  assert.deepEqual(rows.find(x => x.studentId === 'demo-s1').taskVersion, 1);
  // 改任務不能改重複方式；已經開始的不能改開始日
  await assert.rejects(ad.saveTask(toB({ repeat: 'once' })), refused('bad-task'));
  await assert.rejects(ad.saveTask(toB({ startDate: '2026-12-21' })), refused('bad-task'));
});

// ── P0-2 ──
test('P0-2 純邏輯：訂正只能是原錯題、只增不減；要求訂正時「測驗完成」≠「任務全部完成」', async () => {
  const { mergeTaskProgress, runStatus } = await TASKS;
  const run = { id: RID(24), taskId: TID, classId: 'demo-A', date: '2026-12-24', dueDate: '2026-12-24', audience: ['*'],
    spec: { taskVersion: 1, wordIds: ['cat', 'bat', 'hat'], pass: { minAccuracy: 80 }, requireCorrection: true, reward: false } };
  const at = TW24 + 3600000, ctx = { run, studentId: 's1', at };
  const p1 = mergeTaskProgress(null, { type: 'complete', firstTryRate: 33, wrongIds: ['cat', 'bat'] }, ctx);
  assert.deepEqual([p1.progress.status, p1.progress.passed, p1.progress.fullyDone, p1.progress.taskVersion], ['done', false, false, 1]);
  assert.ok(!('corrected' in p1.write.data) && p1.write.data.fullyDone === false);
  assert.equal(runStatus(run, p1.progress, at), 'needsCorrection', '測驗完成但還沒訂正：不算完成老師的要求');
  const prev = { ...p1.progress };
  assert.equal(mergeTaskProgress(prev, { type: 'correct', ids: ['hat'] }, ctx).reason, 'not-wrong', '不是錯題');
  assert.equal(mergeTaskProgress(prev, { type: 'correct', ids: ['zzz'] }, ctx).reason, 'not-wrong');
  const c1 = mergeTaskProgress(prev, { type: 'correct', ids: ['cat'] }, ctx);
  assert.deepEqual(c1.write.data.corrected, ['cat']); assert.equal(c1.progress.fullyDone, false);
  assert.equal(mergeTaskProgress(c1.progress, { type: 'correct', ids: ['cat'] }, ctx).reason, 'nothing');
  const c2 = mergeTaskProgress(c1.progress, { type: 'correct', ids: ['bat'] }, ctx);
  assert.deepEqual(c2.write.data.corrected, ['cat', 'bat'], '只在後面加');
  assert.deepEqual([c2.progress.fullyDone, c2.write.data.fullyDone, typeof c2.write.data.fullyDoneAt], [true, true, 'object'], '全部訂正 → 任務全部完成（伺服器時間）');
  assert.equal(runStatus(run, c2.progress, at), 'done');
  assert.equal(mergeTaskProgress(c2.progress, { type: 'complete', firstTryRate: 100, wrongIds: [] }, ctx).reason, 'done', '完成後不能重來');
  // 不要求訂正：完成就是全部完成
  const free = mergeTaskProgress(null, { type: 'complete', firstTryRate: 90, wrongIds: ['cat'] }, { ...ctx, run: { ...run, spec: { ...run.spec, requireCorrection: false } } });
  assert.deepEqual([free.progress.fullyDone, free.progress.passed], [true, true]);
  // 過了截止：還沒訂正完仍是 needsCorrection（逾期訂正照樣記在原實例）
  assert.equal(runStatus(run, c1.progress, TW24 + 3 * DAY), 'needsCorrection');
});

// ── P0-3 ──
test('P0-3 合成資料層（固定回歸案例）：200 → 申請 30 仍 200 → 確認一次 230；重送、兩個分頁、任務成果、改版本、301 筆其他活動都不再給', async () => {
  const { ad, storage, rollout, as } = await synthetic();
  const { userDocKey, readJSON, writeJSON } = await STORE;
  await as('demo-s1').getUser('demo-s1');
  writeJSON(storage, userDocKey('demo-s1'), { ...readJSON(storage, userDocKey('demo-s1')), score: 200 });
  await as('demo-t1').saveRewardSetting('demo-A', 'L9', { enabled: true, cap: 30, conditions: { c30: { points: 30, rule: '首次答對 8 成', minAccuracy: 80 } } });
  const attempt = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', courseId: 'ph2', unitIds: ['L9'], lessonId: 'L9', activityId: 'p-mc', questionCount: 10, firstTryRate: 90, wrongIds: ['w-ph-cat'], ...o });
  as('demo-s1');
  await assert.rejects(ad.recordPracticeAttempt(attempt({ studentId: 'demo-s4' })), refused('not-self'));
  const a1 = await ad.recordPracticeAttempt(attempt());
  assert.match(a1.id, /^demo-s1_a[a-z0-9]{15,31}$/);
  assert.deepEqual([a1.attempt.questionCount, a1.attempt.firstTryRate, a1.attempt.wrongIds, typeof a1.attempt.submittedAt], [10, 90, ['w-ph-cat'], 'number']);
  const claim = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'c30', source: 'practice', attemptId: a1.id, ...o });
  assert.equal((await ad.claimReward({ ...claim(), attemptId: undefined, accuracy: 100 })).reason, 'bad-claim', '沒有作答證據不能領');
  const c = await ad.claimReward(claim());
  assert.ok(c.ok && c.entry.status === 'pending' && c.entry.sourceRef === a1.id && c.entry.amount === 30);
  assert.deepEqual(await ad.pointsOverview('demo-s1'), { legacy: 200, rewards: 0, total: 200 }, '申請 30（待確認）仍是 200');
  // 確認開關關著：不寫正式新積分
  assert.equal((await as('demo-t1').confirmReward(c.id)).reason, 'confirm-off');
  rollout({ rewardConfirm: true });
  await assert.rejects(as('demo-t2').confirmReward(c.id), refused('other-class'), '別班老師確認');
  const ok = await as('demo-t1').confirmReward(c.id);
  assert.ok(ok.ok);
  assert.deepEqual(await as('demo-s1').pointsOverview('demo-s1'), { legacy: 200, rewards: 30, total: 230 }, '確認一次 → 230');
  const row = (await ad.listRank('class', 'demo-A')).find(r => r.id === 'demo-s1');
  const { rankRows } = await RANK;
  assert.equal(rankRows([row], 'class', { classId: 'demo-A', week: 0, me: { id: 'demo-s1' } })[0].pts, 230, '排名用同一個總點數');
  // 重送、新證據、兩個分頁、任務成果、改設定版本
  assert.equal((await ad.claimReward(claim())).reason, 'duplicate');
  const a2 = await ad.recordPracticeAttempt(attempt({ firstTryRate: 100 }));
  assert.equal((await ad.claimReward(claim({ attemptId: a2.id }))).reason, 'duplicate');
  const two = await Promise.all([ad.claimReward(claim({ attemptId: a2.id })), ad.claimReward(claim({ attemptId: a2.id }))]);
  assert.deepEqual(two.map(x => x.reason), ['duplicate', 'duplicate']);
  await as('demo-t1').saveTask(taskA({ dailyCount: 3 }));
  await as('demo-s1').commitTaskProgress(RID(24), 'demo-s1', { type: 'complete', firstTryRate: 100, wrongIds: [] });
  assert.equal((await ad.claimReward({ ...claim(), attemptId: undefined, source: 'task', runId: RID(24) })).reason, 'duplicate', '由指派任務重複申領');
  await as('demo-t1').saveRewardSetting('demo-A', 'L9', { enabled: true, cap: 30, conditions: { c30: { points: 30, rule: '改了說明（第 2 版）', minAccuracy: 80 } } });
  assert.equal((await as('demo-s1').claimReward(claim({ attemptId: a2.id }))).reason, 'duplicate', '改設定版本');
  // 301 筆其他活動（舊的 point_ops 只留 300 筆）之後
  for (let i = 0; i < 301; i++) await ad.commitQuizAnswer('demo-s1', { opId: 'p0-' + i, wid: 'w-ph-cat', ok: i % 2 === 0, today: '2026-12-24', classId: 'demo-A', courseId: 'ph2' });
  assert.ok((await ad.getUser('demo-s1')).point_ops.length <= 300);
  assert.equal((await ad.claimReward(claim({ attemptId: a2.id }))).reason, 'duplicate', '301 筆其他活動以後');
  assert.equal((await ad.pointsOverview('demo-s1')).rewards, 30, '同一筆 30 只發一次');
  assert.equal((await ad.listRewardLedger('demo-A', { studentId: 'demo-s1', lessonId: 'L9' })).length, 1);
  assert.equal((await as('demo-t1').confirmReward(c.id)).reason, 'already-confirmed');
});

test('P0-3 合成資料層：駁回（理由、操作者、時間）→ 新證據重送（留歷史）→ 確認；舊證據、已確認的不能重送；上限、未達門檻、別班老師', async () => {
  const { ad, rollout, as, setNow } = await synthetic();
  rollout({ rewardConfirm: true });
  await as('demo-t1').saveRewardSetting('demo-A', 'L10', { enabled: true, cap: 30, conditions: { c30: { points: 30, rule: '8 成', minAccuracy: 80 } } });
  await ad.saveRewardSetting('demo-A', 'L11', { enabled: true, cap: 30, conditions: { a: { points: 20, rule: 'a', minAccuracy: 0 }, b: { points: 20, rule: 'b', minAccuracy: 0 } } });
  const att = o => ({ studentId: 'demo-s1', classId: 'demo-A', courseId: 'ph2', unitIds: ['L10'], lessonId: 'L10', activityId: 'p-mc', questionCount: 8, firstTryRate: 90, wrongIds: [], ...o });
  const x1 = await as('demo-s1').recordPracticeAttempt(att());
  const cl = o => ({ studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L10', conditionId: 'c30', source: 'practice', attemptId: x1.id, ...o });
  const low = await ad.recordPracticeAttempt(att({ firstTryRate: 70 }));
  assert.equal((await ad.claimReward(cl({ attemptId: low.id }))).reason, 'not-met', '未達門檻');
  const other = await ad.recordPracticeAttempt(att({ lessonId: 'L11' }));
  assert.equal((await ad.claimReward(cl({ attemptId: other.id }))).reason, 'bad-evidence', '證據是別一課的');
  const e = await ad.claimReward(cl());
  await assert.rejects(ad.rejectReward(e.id, '理由'), refused('not-staff'));
  await assert.rejects(as('demo-t2').rejectReward(e.id, '理由'), refused('other-class'));
  await assert.rejects(as('demo-t1').rejectReward(e.id, ''), refused('bad-reason'));
  setNow(TW24 + 5 * 3600000);
  const rj = await ad.rejectReward(e.id, '錯題太多，請重新練習');
  assert.deepEqual([rj.entry.status, rj.entry.rejectedBy, rj.entry.rejectReason, rj.entry.rejectedAt], ['rejected', 'demo-t1', '錯題太多，請重新練習', TW24 + 5 * 3600000]);
  assert.equal((await ad.confirmReward(e.id)).reason, 'bad-status', '駁回的不能確認');
  assert.equal((await as('demo-s1').claimReward(cl())).reason, 'evidence-used', '同一份證據重送');
  const x2 = await ad.recordPracticeAttempt(att({ firstTryRate: 95 }));
  const re = await ad.claimReward(cl({ attemptId: x2.id }));
  assert.ok(re.ok && re.resubmitted && re.entry.status === 'pending' && re.entry.sourceRef === x2.id);
  assert.deepEqual(re.entry.usedRefs, [x1.id, x2.id]);
  assert.deepEqual(re.entry.history.map(h => [h.sourceRef, h.rejectedBy, h.rejectReason]), [[x1.id, 'demo-t1', '錯題太多，請重新練習']]);
  const ok = await as('demo-t1').confirmReward(e.id);
  assert.ok(ok.ok && ok.entry.history.length === 1);
  const x3 = await as('demo-s1').recordPracticeAttempt(att());
  assert.equal((await ad.claimReward(cl({ attemptId: x3.id }))).reason, 'duplicate', '已確認的不能藉重送重領');
  // 上限
  const y = await ad.recordPracticeAttempt(att({ lessonId: 'L11' }));
  assert.ok((await ad.claimReward({ ...cl({ attemptId: y.id }), lessonId: 'L11', conditionId: 'a' })).ok);
  assert.equal((await ad.claimReward({ ...cl({ attemptId: y.id }), lessonId: 'L11', conditionId: 'b' })).reason, 'cap', '超過每課上限');
  // 老師看證據
  const ev = await as('demo-t1').listPracticeAttempts('demo-A', { studentId: 'demo-s1' });
  assert.ok(ev.some(a => a.id === x2.id && a.firstTryRate === 95 && a.questionCount === 8));
  await assert.rejects(as('demo-t2').listPracticeAttempts('demo-A'), refused('other-class'));
});

// ── P0-4 ──
test('P0-4 合成資料層：已確認累計分班——跨班學生的別班老師讀不到這一班的明細，總覽只有本人和主管', async () => {
  const { ad, rollout, as } = await synthetic();
  rollout({ rewardConfirm: true });
  const S = { enabled: true, cap: 30, conditions: { c30: { points: 30, rule: '8 成', minAccuracy: 80 } } };
  await as('demo-t1').saveRewardSetting('demo-A', 'L9', S);
  await as('demo-t2').saveRewardSetting('demo-B', 'L9', S);
  const att = cls => ({ studentId: 'demo-s3', classId: cls, courseId: 'ph2', unitIds: ['L9'], lessonId: 'L9', activityId: 'p-mc', questionCount: 10, firstTryRate: 90, wrongIds: [] });
  const ea = await as('demo-s3').claimReward({ studentId: 'demo-s3', classId: 'demo-A', lessonId: 'L9', conditionId: 'c30', source: 'practice', attemptId: (await ad.recordPracticeAttempt(att('demo-A'))).id });
  const eb = await ad.claimReward({ studentId: 'demo-s3', classId: 'demo-B', lessonId: 'L9', conditionId: 'c30', source: 'practice', attemptId: (await ad.recordPracticeAttempt(att('demo-B'))).id });
  assert.ok((await as('demo-t1').confirmReward(ea.id)).ok);
  await assert.rejects(ad.confirmReward(eb.id), refused('other-class'));
  assert.ok((await as('demo-t2').confirmReward(eb.id)).ok);
  assert.deepEqual(await ad.getRewardTotals('demo-s3', 'demo-B'), { classId: 'demo-B', total: 30, byLesson: { L9: 30 } });
  await assert.rejects(ad.getRewardTotals('demo-s3', 'demo-A'), refused('other-class'), '乙班老師讀甲班明細');
  await assert.rejects(ad.pointsOverview('demo-s3'), refused('not-self'), '老師讀總覽');
  const me = await as('demo-s3').pointsOverview('demo-s3');
  assert.equal(me.rewards, 60);
  assert.deepEqual(await ad.getRewardTotals('demo-s3', 'demo-A'), { classId: 'demo-A', total: 30, byLesson: { L9: 30 } });
  await assert.rejects(as('demo-s1').pointsOverview('demo-s3'), refused('not-self'));
  assert.equal((await as('demo-admin').pointsOverview('demo-s3')).rewards, 60, '主管看總覽');
});

test('P0-4 借字投影：r_ 記建的時候每個家的版本（src）；家的版本比較新＝過期，不用', async () => {
  const { buildBundles, borrowedFresh } = await BUN;
  const words = [{ id: 'w1', en: 'cat', zh: '貓', cid: 'cA' }, { id: 'w2', en: 'pen', zh: '筆', cid: 'cB' }];
  const courses = [{ id: 'cA', classIds: ['A'] }, { id: 'cB', classIds: ['B'], units: [{ id: 'u1', groups: [{ rule: 'x', wordIds: ['w1', 'w2'] }] }] }];
  const b = buildBundles({ courses, words, ver: 5 });
  assert.deepEqual(b.r_cB.src, { cA: 5 });
  assert.deepEqual(Object.keys(b.r_cB.words), ['w1'], '只有借來的字');
  assert.equal(borrowedFresh(b.r_cB, b._index.w), true);
  assert.equal(borrowedFresh(b.r_cB, { ...b._index.w, cA: 6 }), false, '家改過（版本 6）：過期');
  assert.equal(borrowedFresh({ ...b.r_cB, src: undefined }, b._index.w), false, '沒有 src 的舊投影：當成過期');
  assert.equal(borrowedFresh({ ...b.r_cB, words: { ...b.r_cB.words, w9: { cid: 'cZ' } } }, b._index.w), false, '有字的家不在 src 裡：過期');
});

test('P0-3 排名：分數＝舊積分＋已確認獎勵（rewardTotal）；本週照舊只算舊積分', async () => {
  const { rankRows } = await RANK;
  const docs = [{ id: 'x', score: 200, rewardTotal: 30, classes: ['A'], week: 1, weekBase: 190 }, { id: 'y', score: 220, classes: ['A'], week: 1, weekBase: 200 }];
  assert.deepEqual(rankRows(docs, 'class', { classId: 'A', week: 1, me: null }).map(r => [r.id, r.pts]), [['x', 230], ['y', 220]]);
  assert.deepEqual(rankRows(docs, 'week', { classId: 'A', week: 1, me: null }).map(r => [r.id, r.pts]), [['y', 20], ['x', 10]]);
});

test('任務獎勵凍結設定，未達標或未做指定活動、未訂正均不得申領', async () => {
  const { ad, as } = await synthetic();
  const v1 = { enabled: true, cap: 30, conditions: { c30: { points: 30, rule: '任務達標', minAccuracy: 80 } } };
  await as('demo-t1').saveRewardSetting('demo-A', 'L9', v1);
  await ad.saveTask(taskA({ pass: { minAccuracy: 90, needAllRequired: true } }));
  await ad.saveRewardSetting('demo-A', 'L9', { enabled: false, cap: 5, conditions: { c30: { points: 5, rule: '已停用', minAccuracy: 100 } } });
  const claim = { studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'c30', source: 'task', runId: RID(24) };
  const row = (await as('demo-s1').myTaskRuns('demo-s1', 'demo-A')).runs[0];
  assert.equal(row.run.spec.rewardVersion, 1);
  const wrong = row.run.spec.wordIds[0];
  const complete = { type: 'complete', firstTryRate: 95, wrongIds: [wrong] };
  assert.equal((await ad.commitTaskProgress(RID(24), 'demo-s1', complete)).reason, 'activities-incomplete');
  assert.equal((await ad.commitTaskProgress(RID(24), 'demo-s1', { ...complete, completedActivities: [{id:'p-mc', count:5}] })).reason, 'activities-incomplete');
  assert.ok((await ad.commitTaskProgress(RID(24), 'demo-s1', { ...complete, completedActivities: row.run.spec.activities })).applied);
  assert.equal((await ad.claimReward(claim)).reason, 'task-not-qualified');
  assert.ok((await ad.commitTaskProgress(RID(24), 'demo-s1', { type:'correct', ids:[wrong] })).applied);
  const pending = await ad.claimReward(claim);
  assert.deepEqual([pending.ok,pending.entry.settingsVersion,pending.entry.amount],[true,1,30]);
  await as('demo-s4').commitTaskProgress(RID(24),'demo-s4',{type:'complete',firstTryRate:80,wrongIds:[],completedActivities:row.run.spec.activities});
  assert.equal((await ad.claimReward({...claim,studentId:'demo-s4'})).reason,'task-not-qualified');
});
