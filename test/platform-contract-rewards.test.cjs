// platform-12 資料契約：每課自主練習獎勵。設定 vm_reward_settings（一班一課，改設定就是新版本、舊版保留），
//   獨立、只能新增的帳本 vm_reward_ledger（{學號}_{班}_{課}_{條件}）：學生建「待確認」一次 → 老師確認一次；存設定版本和實發金額。
//   學生文件只留已確認的累計值（reward_total），不寫進 vm_users.point_ops；不回扣；任務的成果不能再領自主練習的獎勵。
const test = require('node:test');
const assert = require('node:assert/strict');
const R = import('../platform/features/contract/rewards.mjs');

const setting = (o = {}) => ({ enabled: true, cap: 30, conditions: [{ id: 'first80', label: '第一次答對 8 成', amount: 20, minFirstTryRate: 0.8 }, { id: 'perfect', label: '全對', amount: 20, minFirstTryRate: 1 }], ...o });
const claim = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'first80', firstTryRate: 0.9, source: { kind: 'self' }, resultId: 'r1', ...o });

test('設定：檢查、改設定就是新版本（舊版保留），一樣的設定不算新版本', async () => {
  const { rewardSettingProblems, nextRewardSetting, settingAt } = await R;
  assert.deepEqual(rewardSettingProblems(setting()), []);
  assert.ok(rewardSettingProblems(setting({ cap: -1 })).length && rewardSettingProblems(setting({ conditions: [] })).length);
  assert.ok(rewardSettingProblems(setting({ conditions: [{ id: 'a', label: 'x', amount: 5, minFirstTryRate: 0.5 }, { id: 'a', label: 'y', amount: 5, minFirstTryRate: 0.5 }] })).length, '條件 ID 不能重複');
  const v1 = nextRewardSetting(null, setting(), { classId: 'demo-A', lessonId: 'L9', by: 'demo-t1', at: 1 });
  assert.equal(v1.changed, true); assert.equal(v1.doc.version, 1); assert.deepEqual(v1.doc.versions, {});
  const same = nextRewardSetting(v1.doc, setting(), { classId: 'demo-A', lessonId: 'L9', by: 'demo-t1', at: 2 });
  assert.equal(same.changed, false); assert.equal(same.doc.version, 1);
  const v2 = nextRewardSetting(v1.doc, setting({ cap: 50 }), { classId: 'demo-A', lessonId: 'L9', by: 'demo-t1', at: 3 });
  assert.equal(v2.doc.version, 2); assert.equal(v2.doc.cap, 50); assert.equal(v2.doc.versions['1'].cap, 30, '舊版保留');
  assert.equal(settingAt(v2.doc, 1).cap, 30); assert.equal(settingAt(v2.doc, 2).cap, 50);
});

test('領獎勵：第一次達成建待確認；同一個條件不能領兩次；上限；沒達成、沒開、沒有這個條件都拒絕', async () => {
  const { nextRewardSetting, decideClaim, ledgerId } = await R;
  const doc = nextRewardSetting(null, setting(), { classId: 'demo-A', lessonId: 'L9', by: 'demo-t1', at: 1 }).doc;
  const a = decideClaim({ setting: doc, entries: [], claim: claim(), at: 10 });
  assert.ok(a.ok);
  assert.deepEqual(a.entry, { id: 'demo-s1_demo-A_L9_first80', studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'first80', status: 'pending', amount: 20, settingVersion: 1, source: { kind: 'self' }, resultId: 'r1', createdAt: 10 });
  assert.equal(ledgerId('demo-s1', 'demo-A', 'L9', 'first80'), a.entry.id);
  assert.equal(decideClaim({ setting: doc, entries: [a.entry], claim: claim({ resultId: 'r2' }), at: 11 }).reason, 'duplicate', '同一個條件只能一次（重送、別的分頁、再練一次都一樣）');
  const b = decideClaim({ setting: doc, entries: [a.entry], claim: claim({ conditionId: 'perfect', firstTryRate: 1, resultId: 'r3' }), at: 12 });
  assert.ok(b.ok); assert.equal(b.entry.amount, 10, '上限 30：已經 20，第二個條件只給剩下的 10');
  assert.equal(decideClaim({ setting: doc, entries: [a.entry, { ...b.entry, amount: 10 }], claim: claim({ conditionId: 'perfect', firstTryRate: 1 }), at: 13 }).reason, 'duplicate');
  const capped = nextRewardSetting(null, setting({ cap: 20 }), { classId: 'demo-A', lessonId: 'L9', by: 'demo-t1', at: 1 }).doc;
  assert.equal(decideClaim({ setting: capped, entries: [a.entry], claim: claim({ conditionId: 'perfect', firstTryRate: 1 }), at: 14 }).reason, 'cap');
  assert.equal(decideClaim({ setting: doc, entries: [], claim: claim({ firstTryRate: 0.7 }), at: 15 }).reason, 'not-met');
  assert.equal(decideClaim({ setting: nextRewardSetting(null, setting({ enabled: false }), { classId: 'demo-A', lessonId: 'L9', by: 't', at: 1 }).doc, entries: [], claim: claim(), at: 16 }).reason, 'disabled');
  assert.equal(decideClaim({ setting: null, entries: [], claim: claim(), at: 17 }).reason, 'no-setting', '沒設定的課不給獎勵');
  assert.equal(decideClaim({ setting: doc, entries: [], claim: claim({ conditionId: 'nope' }), at: 18 }).reason, 'no-condition');
  assert.equal(decideClaim({ setting: doc, entries: [], claim: claim({ classId: 'demo-B' }), at: 19 }).reason, 'bad-claim', '設定是別班的');
});

test('任務的成果不能再領自主練習的獎勵；任務要有計獎勵才能用任務的成果領', async () => {
  const { nextRewardSetting, decideClaim } = await R;
  const doc = nextRewardSetting(null, setting(), { classId: 'demo-A', lessonId: 'L9', by: 't', at: 1 }).doc;
  assert.equal(decideClaim({ setting: doc, entries: [], claim: claim({ source: { kind: 'self', runId: 'tabcdefgh12345678_2026-12-24' } }), at: 2 }).reason, 'task-result');
  assert.equal(decideClaim({ setting: doc, entries: [], claim: claim({ source: { kind: 'task', runId: 'tabcdefgh12345678_2026-12-24' } }), task: { id: 'tabcdefgh12345678', reward: false }, at: 2 }).reason, 'task-no-reward');
  const t = decideClaim({ setting: doc, entries: [], claim: claim({ source: { kind: 'task', runId: 'tabcdefgh12345678_2026-12-24' } }), task: { id: 'tabcdefgh12345678', reward: true }, at: 2 });
  assert.ok(t.ok); assert.equal(t.entry.source.kind, 'task');
  // 同一課同一個條件：任務領過，自主練習就不能再領（同一個帳本鍵）
  assert.equal(decideClaim({ setting: doc, entries: [t.entry], claim: claim({ resultId: 'r9' }), at: 3 }).reason, 'duplicate');
  assert.equal(decideClaim({ setting: doc, entries: [], claim: claim({ source: { kind: 'task', runId: 'tother00000000001_2026-12-24' } }), task: { id: 'tabcdefgh12345678', reward: true }, at: 2 }).reason, 'task-no-reward', '實例不是這個任務的');
});

test('老師確認：只能一次；確認用領的時候存的金額（之後改設定不會改）；不回扣', async () => {
  const { nextRewardSetting, decideClaim, decideConfirm, lessonRewardSummary, confirmedTotalPatch } = await R;
  const v1 = nextRewardSetting(null, setting(), { classId: 'demo-A', lessonId: 'L9', by: 't', at: 1 }).doc;
  const e = decideClaim({ setting: v1, entries: [], claim: claim(), at: 10 }).entry;
  // 老師把這一課改成每個條件 5 點、上限 5（新版本）
  const v2 = nextRewardSetting(v1, setting({ cap: 5, conditions: [{ id: 'first80', label: 'x', amount: 5, minFirstTryRate: 0.8 }] }), { classId: 'demo-A', lessonId: 'L9', by: 't', at: 20 }).doc;
  const c = decideConfirm(e, { by: 'demo-t1', at: 30 });
  assert.ok(c.ok); assert.equal(c.entry.status, 'confirmed'); assert.equal(c.entry.amount, 20, '照領的時候的設定版本 1 算'); assert.equal(c.entry.settingVersion, 1);
  assert.equal(c.entry.confirmedBy, 'demo-t1'); assert.equal(c.entry.confirmedAt, 30);
  assert.equal(decideConfirm(c.entry, { by: 'demo-t1', at: 31 }).reason, 'already-confirmed');
  assert.deepEqual(confirmedTotalPatch({ reward_total: 7, score: 100 }, c.entry), { reward_total: 27 }, '學生文件只加已確認的累計值，不動 score、point_ops');
  const s = lessonRewardSummary(v2, [c.entry]);
  assert.deepEqual(s, { enabled: true, cap: 5, earned: 20, pending: 0, remaining: 0 }, '上限改小：已得的不扣，剩下的是 0（不是負的）');
  assert.deepEqual(lessonRewardSummary(v1, [e]), { enabled: true, cap: 30, earned: 0, pending: 20, remaining: 10 });
  assert.deepEqual(lessonRewardSummary(null, []), { enabled: false, cap: 0, earned: 0, pending: 0, remaining: 0 });
});
