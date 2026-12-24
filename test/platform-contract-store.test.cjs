// 資料契約的資料層方法（data/contract-methods.mjs）：合成資料層、正式資料層（Firestore 的 store，用假的 SDK 測，沒有規則；
//   真的規則在 test/platform-firestore.emu.cjs 用 Emulator 測）。platform-13：欄位照 bhcs-system 規則。
//   老師任務：該班老師派、建實例；學生只做派給自己的、只寫自己的進度；逾期補做記在原日期；別班老師、未分班老師、別班學生、移班後都被拒。
//   每課獎勵：學生建待確認一次、老師確認一次；已確認的累計在 vm_reward_totals；學習紀錄（score、point_ops）完全不動。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const CM = import('../platform/data/contract-methods.mjs');
const FSC = import('../platform/data/firestore/contract.mjs');
const BASE = import('../platform/data/firestore/base.mjs');
const FAKE = import('./platform-fake-firestore-sdk.mjs');

const TW24 = Date.UTC(2026, 11, 23, 16, 0, 0);   // 台灣 12/24 00:00
function memStorage() { const m = new Map(); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
const task = (o = {}) => ({ id: 'tabcdefgh12345678', classId: 'demo-A', audience: ['*'], scope: { type: 'unit', courseId: 'ph2', unitIds: ['L9'] }, lessonId: 'L9', dailyCount: 5,
  activities: [{ id: 'p-mc', count: 10 }], pass: { minAccuracy: 80 }, startDate: '2026-12-22', dueDate: '2026-12-26', requireCorrection: true, reward: true, repeat: 'daily', ...o });
const setting = { enabled: true, cap: 30, conditions: { first80: { points: 20, rule: '第一次答對 8 成', minAccuracy: 80 }, perfect: { points: 10, rule: '全對', minAccuracy: 100 } } };
// platform-14：自主練習要先存作答證據（recordPracticeAttempt），領的時候帶 attemptId
const claim = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'first80', source: 'practice', ...o });
const evidence = async (ad, rate = 90, sid = 'demo-s1') => (await ad.recordPracticeAttempt({ studentId: sid, classId: 'demo-A', courseId: 'ph2', unitIds: ['L9'], lessonId: 'L9', activityId: 'p-mc', questionCount: 10, firstTryRate: rate, wrongIds: [] })).id;
const refused = reason => e => e && (e.reason === reason || e.code === reason);
const RID = d => 'tabcdefgh12345678_2026-12-' + d;

async function synthetic() {
  const { createAdapter } = await A; let t = TW24 + 3600000;
  const storage = memStorage(), { collectionKey } = await import('../platform/data/synthetic-collections.mjs');
  const ad = createAdapter('synthetic', { storage, today: () => '2026-12-24', now: () => t, strict: true });
  const rollout = flags => storage.setItem(collectionKey('vm_settings'), JSON.stringify({ class_progress_rollout: flags }));
  return { ad, rollout, setNow: v => { t = v; }, as: id => { assert.ok(ad.signIn(id), 'signIn ' + id); return ad; } };
}

test('合成資料層：老師派任務、學生做、逾期補做歸原日期、訂正、老師看全班進度', async () => {
  const { ad, as, setNow } = await synthetic();
  await assert.rejects(as('demo-s1').saveTask(task()), refused('not-staff'));
  await assert.rejects(as('demo-t2').saveTask(task()), refused('other-class'));
  await assert.rejects(as('demo-t1').saveTask(task({ dailyCount: 31 })), refused('bad-task'));
  const r = await as('demo-t1').saveTask(task());
  assert.equal(r.runs.length, 5, '開始日起的實例（12/22～12/26）都建了');
  assert.deepEqual(await ad.ensureTaskRuns('tabcdefgh12345678', '2026-12-20', '2026-12-30'), [], '已經有的不再建');
  await assert.rejects(as('demo-t2').ensureTaskRuns('tabcdefgh12345678', '2026-12-22', '2026-12-23'), refused('other-class'));
  await assert.rejects(as('demo-t2').listTasks('demo-A'), refused('other-class'));
  assert.equal((await as('demo-s4').listTasks('demo-A')).length, 1);
  // 學生：今天（台灣 12/24 01:00）是 12/24 的實例；12/22、12/23 逾期
  const mine = await as('demo-s1').myTaskRuns('demo-s1', 'demo-A');
  assert.equal(mine.today, '2026-12-24');
  assert.deepEqual(mine.runs.map(x => [x.run.date, x.status]), [['2026-12-24', 'notStarted']]);
  assert.deepEqual(mine.overdue.map(x => x.run.date), ['2026-12-22', '2026-12-23']);
  // 補做 12/23：記在 12/23 的實例，late＝true，完成時間＝寫入那一刻
  const w23 = mine.overdue.find(x => x.run.date === '2026-12-23').run.spec.wordIds[0];   // platform-14：錯題要是那個實例的字
  const late = await ad.commitTaskProgress(RID(23), 'demo-s1', { type: 'complete', firstTryRate: 60, wrongIds: [w23] });
  assert.ok(late.applied && late.progress.late === true && late.progress.date === '2026-12-23' && late.progress.completedAt === TW24 + 3600000);
  assert.equal((await ad.commitTaskProgress(RID(23), 'demo-s1', { type: 'complete', firstTryRate: 100, wrongIds: [] })).reason, 'done', '完成以後首次答對率不能改');
  assert.ok((await ad.commitTaskProgress(RID(23), 'demo-s1', { type: 'correct', ids: [w23] })).applied, '完成後訂正');
  await assert.rejects(ad.commitTaskProgress(RID(24), 'demo-s4', { type: 'start' }), refused('not-self'));
  await assert.rejects(ad.commitTaskProgress(RID(24), 'demo-s1', { type: 'complete', firstTryRate: 300, wrongIds: [] }), refused('bad-event'));
  await assert.rejects(ad.commitTaskProgress('tabcdefgh12345678_2027-01-30', 'demo-s1', { type: 'start' }), refused('no-run'), '沒建的實例學生不能自己建');
  await assert.rejects(as('demo-s2').commitTaskProgress(RID(24), 'demo-s2', { type: 'start' }), refused('other-class'));
  await as('demo-s1').commitTaskProgress(RID(24), 'demo-s1', { type: 'start' });
  // 跨台灣午夜：12/24 的實例到 12/25 00:00 就逾期
  setNow(TW24 + 86400000);
  assert.deepEqual((await ad.myTaskRuns('demo-s1', 'demo-A')).overdue.map(x => [x.run.date, x.status]), [['2026-12-22', 'overdue'], ['2026-12-24', 'overdue']]);
  // 老師：12/23 的全班（A 班：甲、丙、丁）
  const rows = await as('demo-t1').listRunProgress(RID(23));
  assert.deepEqual(rows.map(x => [x.studentId, x.status, x.late, x.corrected]), [['demo-s1', 'done', true, [w23]], ['demo-s3', 'overdue', false, []], ['demo-s4', 'overdue', false, []]]);
  await assert.rejects(as('demo-t2').listRunProgress(RID(23)), refused('other-class'));
  // 只派給丁的任務：甲看不到、不能做
  await as('demo-t1').saveTask(task({ id: 'tonly000000000001', audience: ['demo-s4'] }));
  assert.ok(!(await as('demo-s1').listTasks('demo-A')).some(t => t.id === 'tonly000000000001'));
  await assert.rejects(ad.commitTaskProgress('tonly000000000001_2026-12-25', 'demo-s1', { type: 'start' }), refused('not-assigned'));
  // 改任務：建立者、建立時間、班級不變；不能換班
  await as('demo-t1').saveTask(task({ dueDate: '2026-12-28' }));
  await assert.rejects(ad.saveTask(task({ classId: 'demo-B' })), refused('other-class'));
});

test('合成資料層：未分班的老師、學生移班以後都被拒', async () => {
  const { ad, as } = await synthetic();
  await as('demo-t1').saveTask(task());
  const t = await as('demo-admin').createStaff({ name: '合成未分班老師', assignedClasses: [] });
  await assert.rejects(as(t.id).listTasks('demo-A'), refused('other-class'));
  await assert.rejects(ad.saveRewardSetting('demo-A', 'L9', setting), refused('other-class'));
  // 丙（A、B 兩班）移出 A 班：重新登入後 A 班的任務、獎勵都不能做
  await as('demo-admin').updateStudent('demo-s3', { classes: ['demo-B'] });
  await assert.rejects(as('demo-s3').commitTaskProgress(RID(24), 'demo-s3', { type: 'start' }), refused('other-class'));
  await assert.rejects(ad.listTasks('demo-A'), refused('other-class'));
  await assert.rejects(ad.claimReward(claim({ studentId: 'demo-s3' })), refused('other-class'));
  // 老師換班：T1 改成只負責 B 班以後不能再看 A 班
  await as('demo-admin').updateStaff('demo-t1', { assignedClasses: ['demo-B'] });
  await assert.rejects(as('demo-t1').listTasks('demo-A'), refused('other-class'));
});

test('合成資料層：每課獎勵——待確認一次、確認一次、累計在 vm_reward_totals、不碰學習紀錄', async () => {
  const { ad, as, rollout } = await synthetic();
  await assert.rejects(as('demo-s1').saveRewardSetting('demo-A', 'L9', setting), refused('not-staff'));
  assert.equal((await as('demo-t1').saveRewardSetting('demo-A', 'L9', setting)).version, 1);
  assert.equal((await ad.getRewardSetting('demo-A', 'L9', 1)).cap, 30, '凍結副本 _v1');
  const before = await as('demo-s1').getUser('demo-s1');
  const ev = await evidence(ad);
  const a = await ad.claimReward(claim({ attemptId: ev }));
  assert.ok(a.ok && a.entry.status === 'pending' && a.entry.amount === 20 && a.entry.settingsVersion === 1 && a.entry.sourceRef === ev);
  assert.equal((await ad.claimReward(claim({ attemptId: await evidence(ad) }))).reason, 'duplicate', '重送、再練一次都只有一筆');
  await assert.rejects(ad.claimReward(claim({ studentId: 'demo-s4', attemptId: ev })), refused('not-self'));
  assert.deepEqual(await ad.lessonRewards('demo-s1', 'demo-A', 'L9'), { enabled: true, cap: 30, earned: 0, pending: 20, remaining: 10 });
  await assert.rejects(ad.confirmReward(a.id), refused('not-staff'));
  await assert.rejects(as('demo-t2').confirmReward(a.id), refused('other-class'));
  // 老師改設定（新版本）：已經領的那一筆金額不變
  assert.equal((await as('demo-t1').saveRewardSetting('demo-A', 'L9', { ...setting, cap: 5, conditions: { first80: { points: 5, rule: 'x', minAccuracy: 80 } } })).version, 2);
  assert.equal((await ad.confirmReward(a.id)).reason, 'confirm-off', 'platform-14：確認開關預設關（試跑不寫正式新積分）');
  rollout({ rewardConfirm: true });
  const c = await ad.confirmReward(a.id);
  assert.ok(c.ok && c.entry.amount === 20 && c.entry.confirmedBy === 'demo-t1' && c.classTotal === 20, '照那一筆的版本 1（上限 30）確認');
  assert.equal((await ad.confirmReward(a.id)).reason, 'already-confirmed');
  const after = await as('demo-s1').getUser('demo-s1');
  assert.deepEqual(after, before, '學習紀錄（score、point_ops…）完全不動');
  assert.deepEqual(await ad.getRewardTotals('demo-s1', 'demo-A'), { classId: 'demo-A', total: 20, byLesson: { L9: 20 } }, 'platform-14：這一班的明細');
  assert.deepEqual(await ad.lessonRewards('demo-s1', 'demo-A', 'L9'), { enabled: true, cap: 5, earned: 20, pending: 0, remaining: 0 }, '上限改小也不回扣');
  assert.equal((await ad.listRewardLedger('demo-A', { studentId: 'demo-s1' })).length, 1);
  await assert.rejects(ad.listRewardLedger('demo-A'), refused('not-self'), '學生只看自己的');
  // 任務的成果不能領自主練習的獎勵；用任務成果領：答對率照進度
  assert.equal((await ad.claimReward(claim({ conditionId: 'perfect', runId: RID(24), attemptId: ev }))).reason, 'task-result');
  await as('demo-t1').saveRewardSetting('demo-A', 'L9', setting);
  await ad.saveTask(task());
  await as('demo-s1').commitTaskProgress(RID(24), 'demo-s1', { type: 'complete', firstTryRate: 100, wrongIds: [] });
  const viaTask = await ad.claimReward(claim({ conditionId: 'perfect', source: 'task', runId: RID(24) }));
  assert.ok(viaTask.ok && viaTask.entry.sourceRef === RID(24) + '_demo-s1' && viaTask.entry.amount === 10);
  assert.equal((await as('demo-t1').listRewardLedger('demo-A', { lessonId: 'L9' })).length, 2);
});

test('正式資料層的 store（假的 Firestore SDK）：同一套方法；查詢帶規則要的條件；兩個分頁同時領只成功一次；確認同時寫累計', async () => {
  const { contractMethods } = await CM, { firestoreStore } = await FSC, { createIo } = await BASE, { createFakeFirestore } = await FAKE;
  const { db, fs } = createFakeFirestore();
  const c = { io: createIo(fs, db), fs, now: () => TW24 + 3600000, actor: null };
  const POOL = ['w-ph-cat', 'w-ph-hat', 'w-ph-bat', 'w-ph-mat', 'w-ph-rat', 'w-ph-sat', 'w-ph-pat'];
  const m = contractMethods({ store: firestoreStore(c), getActor: () => c.actor, now: c.now, classStudents: async () => [{ id: 'demo-s1' }, { id: 'demo-s4' }], wordPool: async () => POOL });
  c.actor = { id: 'demo-t1', role: 'teacher', assignedClasses: ['demo-A'] };
  const r = await m.saveTask(task());
  assert.equal(r.runs.length, 5);
  const saved = db.docs.get('vm_tasks/tabcdefgh12345678');
  assert.ok(saved && !('id' in saved) && saved.createdBy === 'demo-t1' && typeof saved.createdAt === 'number', '不存 id；建立時間是 serverTimestamp');
  assert.deepEqual(db.docs.get('vm_task_runs/tabcdefgh12345678_2026-12-22').audience, ['*']);
  await m.saveTask(task({ reward: false, lessonId: undefined }));
  assert.ok(!('lessonId' in db.docs.get('vm_tasks/tabcdefgh12345678')), '拿掉 lessonId＝deleteField');
  await m.saveTask(task());
  await m.saveRewardSetting('demo-A', 'L9', setting);
  assert.ok(db.docs.has('vm_reward_settings/demo-A_L9') && db.docs.has('vm_reward_settings/demo-A_L9_v1'));
  assert.deepEqual(db.docs.get('vm_reward_settings/demo-A_L9'), db.docs.get('vm_reward_settings/demo-A_L9_v1'), '現行和副本一模一樣');
  db.docs.set('vm_users/demo-s1', { score: 120, point_ops: [{ id: 'x' }] });
  c.actor = { id: 'demo-s1', role: 'student', classes: ['demo-A'] };
  const p = await m.commitTaskProgress(RID(23), 'demo-s1', { type: 'complete', firstTryRate: 90, wrongIds: [] });
  assert.equal(db.docs.get('vm_task_progress/' + RID(23) + '_demo-s1').late, true);
  assert.ok(!('date' in db.docs.get('vm_task_progress/' + RID(23) + '_demo-s1')), '進度不存 date（規則沒有這個欄位）');
  assert.equal(p.progress.date, '2026-12-23');
  assert.deepEqual((await m.myTaskRuns('demo-s1', 'demo-A')).overdue.map(x => x.run.date), ['2026-12-22']);
  const ev = await m.recordPracticeAttempt({ studentId: 'demo-s1', classId: 'demo-A', courseId: 'ph2', unitIds: ['L9'], lessonId: 'L9', activityId: 'p-mc', questionCount: 10, firstTryRate: 90, wrongIds: [] });
  const [x, y] = await Promise.all([m.claimReward(claim({ attemptId: ev.id })), m.claimReward(claim({ attemptId: ev.id }))]);
  assert.deepEqual([x.ok, y.ok].sort(), [false, true], '同時領兩次：只有一筆');
  assert.equal([x, y].find(v => !v.ok).reason, 'duplicate');
  c.actor = { id: 'demo-t1', role: 'teacher', assignedClasses: ['demo-A'] };
  db.docs.set('vm_settings/class_progress_rollout', { rewardConfirm: true });
  const done = await m.confirmReward('demo-s1_demo-A_L9_first80');
  assert.ok(done.ok);
  assert.deepEqual(db.docs.get('vm_users/demo-s1'), { score: 120, point_ops: [{ id: 'x' }] }, '學習紀錄不動');
  const tot = db.docs.get('vm_reward_totals/demo-s1_demo-A'), ov = db.docs.get('vm_reward_totals/demo-s1');
  assert.equal(tot.total, 20); assert.deepEqual(tot.byLesson, { L9: 20 }); assert.equal(tot.lastLedgerId, 'demo-s1_demo-A_L9_first80');
  assert.deepEqual([ov.total, ov.lastLedgerId, 'byLesson' in ov], [20, 'demo-s1_demo-A_L9_first80', false], '總覽用 increment 加、沒有分班明細');
  assert.equal(db.docs.get('vm_reward_ledger/demo-s1_demo-A_L9_first80').status, 'confirmed');
  assert.equal((await m.confirmReward('demo-s1_demo-A_L9_first80')).reason, 'already-confirmed');
  const rows = await m.listRunProgress(RID(23));
  assert.deepEqual(rows.map(x => [x.studentId, x.status]), [['demo-s1', 'done'], ['demo-s4', 'overdue']]);
  assert.ok(c.io.stats.log.some(l => l === 'read vm_task_progress?classId&runId'), '老師查進度帶 classId（規則要）');
});

test('兩種資料層都有資料契約的方法（正式資料層少一個就不能建）', async () => {
  const { CONTRACT_METHODS } = await CM, { VOCABMASTER_METHODS } = await import('../platform/data/vocabmaster.mjs'), { createAdapter } = await A;
  assert.ok(CONTRACT_METHODS.every(k => VOCABMASTER_METHODS.includes(k)));
  assert.ok(VOCABMASTER_METHODS.includes('publishBorrowedWords'));
  const ad = createAdapter('synthetic', { storage: memStorage(), today: () => '2026-12-24', strict: true });
  assert.ok([...CONTRACT_METHODS, 'publishBorrowedWords'].every(k => typeof ad[k] === 'function'));
});
