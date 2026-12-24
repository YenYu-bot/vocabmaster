// platform-12 資料契約的資料層方法（data/contract-methods.mjs）：合成資料層、正式資料層（Firestore 的 store，用假的 SDK 測，沒有規則）。
//   老師任務：該班老師派、建實例；學生只做派給自己的、只寫自己的進度；逾期補做記在原日期；別班老師、未分班老師、別班學生、移班後都被拒。
//   每課獎勵：學生建待確認一次、老師確認一次；學生的 reward_total 只加已確認的；不寫 point_ops、不動 score。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const CM = import('../platform/data/contract-methods.mjs');
const FSC = import('../platform/data/firestore/contract.mjs');
const BASE = import('../platform/data/firestore/base.mjs');
const FAKE = import('./platform-fake-firestore-sdk.mjs');

const TW24 = Date.UTC(2026, 11, 23, 16, 0, 0);   // 台灣 12/24 00:00
function memStorage() { const m = new Map(); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
const task = (o = {}) => ({ id: 'tabcdefgh12345678', classId: 'demo-A', scope: { kind: 'unit', courseId: 'ph2', unitIds: ['L9'] }, dailyCount: 5,
  activities: [{ id: 'p:mc', count: 10 }], pass: { minFirstTryRate: 0.8 }, startDate: '2026-12-22', dueDate: '2026-12-26', requireCorrection: true, reward: true, repeat: 'daily', ...o });
const setting = { enabled: true, cap: 30, conditions: [{ id: 'first80', label: '第一次答對 8 成', amount: 20, minFirstTryRate: 0.8 }, { id: 'perfect', label: '全對', amount: 20, minFirstTryRate: 1 }] };
const claim = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'first80', firstTryRate: 0.9, source: { kind: 'self' }, resultId: 'r1', ...o });
const refused = reason => e => e && (e.reason === reason || e.code === reason);

async function synthetic() {
  const { createAdapter } = await A; let t = TW24 + 3600000;
  const ad = createAdapter('synthetic', { storage: memStorage(), today: () => '2026-12-24', now: () => t, strict: true });
  return { ad, setNow: v => { t = v; }, as: id => { assert.ok(ad.signIn(id), 'signIn ' + id); return ad; } };
}

test('合成資料層：老師派任務、學生做、逾期補做歸原日期、老師看全班進度', async () => {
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
  assert.deepEqual(mine.runs.map(x => [x.run.date, x.status]), [['2026-12-24', 'not-started']]);
  assert.deepEqual(mine.overdue.map(x => x.run.date), ['2026-12-22', '2026-12-23']);
  // 補做 12/23：記在 12/23 的實例，late＝true
  const late = await ad.commitTaskProgress('tabcdefgh12345678_2026-12-23', 'demo-s1', { type: 'complete', firstTryRate: 0.6, wrongIds: ['w-ph-cat'] });
  assert.ok(late.applied && late.progress.late === true && late.progress.date === '2026-12-23' && late.progress.completedAt === TW24 + 3600000);
  assert.equal((await ad.commitTaskProgress('tabcdefgh12345678_2026-12-23', 'demo-s1', { type: 'complete', firstTryRate: 1, wrongIds: [] })).reason, 'done', '完成以後首次答對率不能改');
  await assert.rejects(ad.commitTaskProgress('tabcdefgh12345678_2026-12-24', 'demo-s4', { type: 'start' }), refused('not-self'));
  await assert.rejects(ad.commitTaskProgress('tabcdefgh12345678_2026-12-24', 'demo-s1', { type: 'complete', firstTryRate: 3, wrongIds: [] }), refused('bad-event'));
  await assert.rejects(ad.commitTaskProgress('tabcdefgh12345678_2027-01-30', 'demo-s1', { type: 'start' }), refused('no-run'), '沒建的實例學生不能自己建');
  await assert.rejects(as('demo-s2').commitTaskProgress('tabcdefgh12345678_2026-12-24', 'demo-s2', { type: 'start' }), refused('other-class'));
  await as('demo-s1').commitTaskProgress('tabcdefgh12345678_2026-12-24', 'demo-s1', { type: 'start' });
  // 跨台灣午夜：12/24 的實例到 12/25 00:00 就逾期
  setNow(TW24 + 86400000);
  assert.deepEqual((await ad.myTaskRuns('demo-s1', 'demo-A')).overdue.map(x => [x.run.date, x.status]), [['2026-12-22', 'overdue'], ['2026-12-24', 'overdue']]);
  // 老師：12/23 的全班（A 班：甲、丙、丁）
  const rows = await as('demo-t1').listRunProgress('tabcdefgh12345678_2026-12-23');
  assert.deepEqual(rows.map(x => [x.studentId, x.status, x.late]), [['demo-s1', 'done', true], ['demo-s3', 'overdue', false], ['demo-s4', 'overdue', false]]);
  await assert.rejects(as('demo-t2').listRunProgress('tabcdefgh12345678_2026-12-23'), refused('other-class'));
  // 只派給丁的任務：甲看不到、不能做
  await as('demo-t1').saveTask(task({ id: 'tonly000000000001', studentIds: ['demo-s4'] }));
  assert.ok(!(await as('demo-s1').listTasks('demo-A')).some(t => t.id === 'tonly000000000001'));
  await assert.rejects(ad.commitTaskProgress('tonly000000000001_2026-12-25', 'demo-s1', { type: 'start' }), refused('not-assigned'));
});

test('合成資料層：未分班的老師、學生移班以後都被拒', async () => {
  const { ad, as } = await synthetic();
  await as('demo-t1').saveTask(task());
  const t = await as('demo-admin').createStaff({ name: '合成未分班老師', assignedClasses: [] });
  await assert.rejects(as(t.id).listTasks('demo-A'), refused('other-class'));
  await assert.rejects(ad.saveRewardSetting('demo-A', 'L9', setting), refused('other-class'));
  // 丙（A、B 兩班）移出 A 班：重新登入後 A 班的任務、獎勵都不能做
  await as('demo-admin').updateStudent('demo-s3', { classes: ['demo-B'] });
  await assert.rejects(as('demo-s3').commitTaskProgress('tabcdefgh12345678_2026-12-24', 'demo-s3', { type: 'start' }), refused('other-class'));
  await assert.rejects(ad.listTasks('demo-A'), refused('other-class'));
  await assert.rejects(ad.claimReward(claim({ studentId: 'demo-s3' })), refused('other-class'));
  // 老師換班：T1 改成只負責 B 班以後不能再看 A 班
  await as('demo-admin').updateStaff('demo-t1', { assignedClasses: ['demo-B'] });
  await assert.rejects(as('demo-t1').listTasks('demo-A'), refused('other-class'));
});

test('合成資料層：每課獎勵——待確認一次、確認一次、reward_total 只加已確認的、不碰 point_ops 和 score', async () => {
  const { ad, as } = await synthetic();
  await assert.rejects(as('demo-s1').saveRewardSetting('demo-A', 'L9', setting), refused('not-staff'));
  assert.equal((await as('demo-t1').saveRewardSetting('demo-A', 'L9', setting)).doc.version, 1);
  const before = await as('demo-s1').getUser('demo-s1');
  const a = await ad.claimReward(claim());
  assert.ok(a.ok && a.entry.status === 'pending' && a.entry.amount === 20 && a.entry.settingVersion === 1);
  assert.equal((await ad.claimReward(claim({ resultId: 'r2' }))).reason, 'duplicate', '重送、再練一次都只有一筆');
  await assert.rejects(ad.claimReward(claim({ studentId: 'demo-s4' })), refused('not-self'));
  assert.deepEqual(await ad.lessonRewards('demo-s1', 'demo-A', 'L9'), { enabled: true, cap: 30, earned: 0, pending: 20, remaining: 10 });
  await assert.rejects(ad.confirmReward(a.entry.id), refused('not-staff'));
  await assert.rejects(as('demo-t2').confirmReward(a.entry.id), refused('other-class'));
  // 老師改設定（新版本）：已經領的那一筆金額不變
  assert.equal((await as('demo-t1').saveRewardSetting('demo-A', 'L9', { ...setting, cap: 5, conditions: [{ ...setting.conditions[0], amount: 5 }] })).doc.version, 2);
  const c = await ad.confirmReward(a.entry.id);
  assert.ok(c.ok && c.entry.amount === 20 && c.entry.confirmedBy === 'demo-t1');
  assert.equal((await ad.confirmReward(a.entry.id)).reason, 'already-confirmed');
  const after = await as('demo-s1').getUser('demo-s1');
  assert.equal(after.reward_total, 20);
  assert.equal(after.score, before.score, '不動正式積分 score');
  assert.deepEqual(after.point_ops || null, before.point_ops || null, '不寫 point_ops');
  assert.deepEqual(await ad.lessonRewards('demo-s1', 'demo-A', 'L9'), { enabled: true, cap: 5, earned: 20, pending: 0, remaining: 0 }, '上限改小也不回扣');
  assert.equal((await ad.listRewardLedger('demo-A', { studentId: 'demo-s1' })).length, 1);
  await assert.rejects(ad.listRewardLedger('demo-A'), refused('not-self'), '學生只看自己的');
  // 任務的成果不能領自主練習的獎勵
  assert.equal((await ad.claimReward(claim({ conditionId: 'perfect', firstTryRate: 1, source: { kind: 'self', runId: 'tabcdefgh12345678_2026-12-24' } }))).reason, 'task-result');
  assert.equal((await as('demo-t1').listRewardLedger('demo-A', { lessonId: 'L9' })).length, 1);
});

test('正式資料層的 store（假的 Firestore SDK）：同一套方法；兩個分頁同時領只成功一次；確認同時加 reward_total', async () => {
  const { contractMethods } = await CM, { firestoreStore } = await FSC, { createIo } = await BASE, { createFakeFirestore } = await FAKE;
  const { db, fs } = createFakeFirestore();
  const c = { io: createIo(fs, db), fs, now: () => TW24 + 3600000, actor: null };
  const m = contractMethods({ store: firestoreStore(c), getActor: () => c.actor, now: c.now, classStudents: async () => [{ id: 'demo-s1' }, { id: 'demo-s4' }] });
  c.actor = { id: 'demo-t1', role: 'teacher', assignedClasses: ['demo-A'] };
  const r = await m.saveTask(task());
  assert.equal(r.runs.length, 5);
  assert.ok(db.docs.has('vm_tasks/tabcdefgh12345678') && db.docs.has('vm_task_runs/tabcdefgh12345678_2026-12-22'));
  await m.saveRewardSetting('demo-A', 'L9', setting);
  assert.ok(db.docs.has('vm_reward_settings/demo-A_L9'));
  db.docs.set('vm_users/demo-s1', { score: 120, point_ops: [{ id: 'x' }] });
  c.actor = { id: 'demo-s1', role: 'student', classes: ['demo-A'] };
  const p = await m.commitTaskProgress('tabcdefgh12345678_2026-12-23', 'demo-s1', { type: 'complete', firstTryRate: 0.9, wrongIds: [] });
  assert.equal(db.docs.get('vm_task_progress/tabcdefgh12345678_2026-12-23_demo-s1').late, true);
  assert.equal(p.progress.date, '2026-12-23');
  assert.deepEqual((await m.myTaskRuns('demo-s1', 'demo-A')).overdue.map(x => x.run.date), ['2026-12-22']);
  const [x, y] = await Promise.all([m.claimReward(claim()), m.claimReward(claim({ resultId: 'r2' }))]);
  assert.deepEqual([x.ok, y.ok].sort(), [false, true], '同時領兩次：只有一筆');
  assert.equal([x, y].find(v => !v.ok).reason, 'duplicate');
  c.actor = { id: 'demo-t1', role: 'teacher', assignedClasses: ['demo-A'] };
  const done = await m.confirmReward('demo-s1_demo-A_L9_first80');
  assert.ok(done.ok);
  assert.deepEqual(db.docs.get('vm_users/demo-s1'), { score: 120, point_ops: [{ id: 'x' }], reward_total: 20 });
  assert.equal((await m.confirmReward('demo-s1_demo-A_L9_first80')).reason, 'already-confirmed');
  const rows = await m.listRunProgress('tabcdefgh12345678_2026-12-23');
  assert.deepEqual(rows.map(x => [x.studentId, x.status]), [['demo-s1', 'done'], ['demo-s4', 'overdue']]);
});

test('兩種資料層都有資料契約的方法（正式資料層少一個就不能建）', async () => {
  const { CONTRACT_METHODS } = await CM, { VOCABMASTER_METHODS } = await import('../platform/data/vocabmaster.mjs'), { createAdapter } = await A;
  assert.ok(CONTRACT_METHODS.every(k => VOCABMASTER_METHODS.includes(k)));
  const ad = createAdapter('synthetic', { storage: memStorage(), today: () => '2026-12-24', strict: true });
  assert.ok(CONTRACT_METHODS.every(k => typeof ad[k] === 'function'));
});
