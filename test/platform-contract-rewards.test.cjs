// 資料契約：每課自主練習獎勵（platform-13：欄位照 bhcs-system 規則）。設定 vm_reward_settings（一班一課，改設定就是新版本＋同一批寫凍結副本 _v{n}），
//   獨立、只能新增的帳本 vm_reward_ledger（{學號}_{班}_{課}_{條件}）：學生建「待確認」一次 → 老師確認一次；存設定版本（settingsVersion）和實發金額（＝那一版的 points）。
//   已確認的累計在 vm_reward_totals/{學號}（total、byLesson），學習紀錄 vm_users 完全不動；不回扣；任務的成果不能再領自主練習的獎勵。
const test = require('node:test');
const assert = require('node:assert/strict');
const R = import('../platform/features/contract/rewards.mjs');
const ST = import('../platform/features/contract/server-time.mjs');

const setting = (o = {}) => ({ enabled: true, cap: 40, conditions: { first80: { points: 20, rule: '第一次答對 8 成', minAccuracy: 80 }, perfect: { points: 20, rule: '全對', minAccuracy: 100 } }, ...o });
const claim = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'first80', source: 'practice', accuracy: 90, ...o });
const at = { classId: 'demo-A', lessonId: 'L9', by: 'demo-t1' };
const doc = s => ({ ...s, updatedAt: 1 });

test('設定：檢查、改設定就是新版本（現行＋凍結副本一模一樣），一樣的設定不算新版本', async () => {
  const { rewardSettingProblems, nextRewardSetting } = await R, { SERVER_TIME } = await ST;
  assert.deepEqual(rewardSettingProblems(setting()), []);
  assert.ok(rewardSettingProblems(setting({ cap: -1 })).length && rewardSettingProblems(setting({ conditions: {} })).length);
  assert.ok(rewardSettingProblems(setting({ conditions: [{ id: 'a', label: 'x', amount: 5, minFirstTryRate: 0.5 }] })).length, '舊的陣列形狀不再用（規則是 map）');
  assert.ok(rewardSettingProblems(setting({ cap: 10 })).length, '每個條件的點數不能超過上限（規則）');
  assert.ok(rewardSettingProblems(setting({ conditions: { a: { points: 5, rule: 'x', minAccuracy: 0.8 } } })).length, 'minAccuracy 是 0～100 的整數');
  assert.ok(rewardSettingProblems(setting({ conditions: Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => ['c' + i, { points: 1, rule: 'x', minAccuracy: 0 }])) })).length, '最多 5 個條件（規則）');
  const v1 = nextRewardSetting(null, setting(), at);
  assert.equal(v1.changed, true); assert.equal(v1.doc.version, 1); assert.equal(v1.id, 'demo-A_L9'); assert.equal(v1.versionId, 'demo-A_L9_v1');
  assert.equal(v1.doc.updatedAt, SERVER_TIME); assert.equal(v1.doc.updatedBy, 'demo-t1'); assert.equal(v1.doc.versions, undefined, '舊版本不放在文件裡（另存 _v{n}）');
  const same = nextRewardSetting(doc(v1.doc), setting(), at);
  assert.equal(same.changed, false);
  const v2 = nextRewardSetting(doc(v1.doc), setting({ cap: 50 }), at);
  assert.equal(v2.doc.version, 2); assert.equal(v2.doc.cap, 50); assert.equal(v2.versionId, 'demo-A_L9_v2');
});

test('領獎勵：第一次達成建待確認（金額＝這個條件的點數）；同一個條件不能領兩次；超過上限不給；沒達成、沒開、沒有這個條件都拒絕', async () => {
  const { nextRewardSetting, decideClaim, ledgerId } = await R, { SERVER_TIME } = await ST;
  const s = doc(nextRewardSetting(null, setting(), at).doc);
  const a = decideClaim({ setting: s, entries: [], claim: claim() });
  assert.ok(a.ok);
  assert.equal(a.id, 'demo-s1_demo-A_L9_first80'); assert.equal(ledgerId('demo-s1', 'demo-A', 'L9', 'first80'), a.id);
  assert.deepEqual(a.entry, { studentId: 'demo-s1', classId: 'demo-A', lessonId: 'L9', conditionId: 'first80', source: 'practice', sourceRef: 'practice', settingsVersion: 1, amount: 20, status: 'pending', createdAt: SERVER_TIME });
  const e1 = { id: a.id, ...a.entry };
  assert.equal(decideClaim({ setting: s, entries: [e1], claim: claim() }).reason, 'duplicate', '同一個條件只能一次（重送、別的分頁、再練一次都一樣）');
  const b = decideClaim({ setting: s, entries: [e1], claim: claim({ conditionId: 'perfect', accuracy: 100 }) });
  assert.ok(b.ok); assert.equal(b.entry.amount, 20);
  const capped = doc(nextRewardSetting(null, setting({ cap: 30 }), at).doc);
  assert.equal(decideClaim({ setting: capped, entries: [e1], claim: claim({ conditionId: 'perfect', accuracy: 100 }) }).reason, 'cap', '已經 20、再 20 會超過 30：不給（規則要求金額＝點數，不能只給剩下的）');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ accuracy: 70 }) }).reason, 'not-met');
  assert.equal(decideClaim({ setting: doc(nextRewardSetting(null, setting({ enabled: false }), at).doc), entries: [], claim: claim() }).reason, 'disabled');
  assert.equal(decideClaim({ setting: null, entries: [], claim: claim() }).reason, 'no-setting', '沒設定的課不給獎勵');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ conditionId: 'nope' }) }).reason, 'no-condition');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ classId: 'demo-B' }) }).reason, 'bad-claim', '設定是別班的');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ lessonId: 'v2' }) }).reason, 'bad-claim', '課 ID 不能像版本號（規則）');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ accuracy: 0.9 }) }).reason, 'bad-claim', '答對率是 0～100 的整數');
});

test('任務的成果：不能再領自主練習的獎勵；任務要計獎勵、同一課、派給自己，進度要完成；答對率用進度裡存的', async () => {
  const { nextRewardSetting, decideClaim } = await R;
  const s = doc(nextRewardSetting(null, setting(), at).doc), rid = 'tabcdefgh12345678_2026-12-24';
  const task = { id: 'tabcdefgh12345678', classId: 'demo-A', audience: ['*'], reward: true, lessonId: 'L9' };
  const progress = { runId: rid, studentId: 'demo-s1', classId: 'demo-A', status: 'done', firstTryRate: 85 };
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ runId: rid }) }).reason, 'task-result', '自主練習帶任務實例＝任務的成果');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: rid }), task: { ...task, reward: false }, progress }).reason, 'task-no-reward');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: rid }), task: { ...task, lessonId: 'L10' }, progress }).reason, 'task-no-reward', '任務的獎勵算在別課');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: rid }), task: { ...task, audience: ['demo-s4'] }, progress }).reason, 'task-no-reward', '沒派給自己');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: rid }), task, progress: { ...progress, status: 'inProgress' } }).reason, 'task-not-done');
  const t = decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: rid, accuracy: 0 }), task, progress });
  assert.ok(t.ok, '畫面傳的 accuracy 不算，用進度裡的 85'); assert.equal(t.entry.source, 'task'); assert.equal(t.entry.sourceRef, rid + '_demo-s1');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: rid, conditionId: 'perfect' }), task, progress }).reason, 'not-met', '進度 85 不到全對');
  // 同一課同一個條件：任務領過，自主練習就不能再領（同一個帳本鍵）
  assert.equal(decideClaim({ setting: s, entries: [{ id: t.id, ...t.entry }], claim: claim() }).reason, 'duplicate');
  assert.equal(decideClaim({ setting: s, entries: [], claim: claim({ source: 'task', runId: 'tother00000000001_2026-12-24' }), task, progress }).reason, 'task-no-reward', '實例不是這個任務的');
});

test('老師確認：只能一次；確認用領的時候存的金額（之後改設定不會改）；上限照那一版；累計另存 vm_reward_totals、不回扣', async () => {
  const { nextRewardSetting, decideClaim, decideConfirm, lessonRewardSummary } = await R, { SERVER_TIME } = await ST;
  const v1 = doc(nextRewardSetting(null, setting(), at).doc);
  const a = decideClaim({ setting: v1, entries: [], claim: claim() }), e = { id: a.id, ...a.entry, createdAt: 10 };
  const c = decideConfirm(e, { id: e.id, by: 'demo-t1', versionCap: 40, totals: { total: 7, byLesson: { 'demo-A_L8': 7 } } });
  assert.ok(c.ok);
  assert.deepEqual(c.patch, { status: 'confirmed', confirmedBy: 'demo-t1', confirmedAt: SERVER_TIME }, '帳本只改狀態、確認者、確認時間');
  assert.deepEqual(c.totals, { studentId: 'demo-s1', total: 27, byLesson: { 'demo-A_L8': 7, 'demo-A_L9': 20 }, lastLedgerId: e.id, updatedAt: SERVER_TIME });
  assert.equal(decideConfirm({ ...e, status: 'confirmed' }, { id: e.id, by: 'demo-t1', versionCap: 40 }).reason, 'already-confirmed');
  assert.equal(decideConfirm(e, { id: e.id, by: 'demo-t1', versionCap: 30, totals: { total: 20, byLesson: { 'demo-A_L9': 20 } } }).reason, 'cap', '確認以後會超過那一版的上限');
  // 老師把這一課改成上限 5（新版本）：已確認的不扣，剩下的是 0（不是負的）
  const v2 = doc(nextRewardSetting(v1, setting({ cap: 5, conditions: { first80: { points: 5, rule: 'x', minAccuracy: 80 } } }), at).doc);
  assert.deepEqual(lessonRewardSummary(v2, [{ ...e, status: 'confirmed' }]), { enabled: true, cap: 5, earned: 20, pending: 0, remaining: 0 });
  assert.deepEqual(lessonRewardSummary(v1, [e]), { enabled: true, cap: 40, earned: 0, pending: 20, remaining: 20 });
  assert.deepEqual(lessonRewardSummary(null, []), { enabled: false, cap: 0, earned: 0, pending: 0, remaining: 0 });
});
