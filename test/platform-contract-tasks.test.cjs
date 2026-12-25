// platform-12 資料契約：老師自訂任務（vm_tasks）、每天一個任務實例（vm_task_runs）、學生進度（vm_task_progress）。純函式。
//   YenYu 12/24：重複任務每天一個獨立的實例 ID（任務 ID＋台灣日期），一位學生不能只用一份紀錄蓋掉所有日期；逾期補做歸原日期；日期一律台灣時間。
const test = require('node:test');
const assert = require('node:assert/strict');
const T = import('../platform/features/contract/tasks.mjs');

const TW_MIDNIGHT_24 = Date.UTC(2026, 11, 23, 16, 0, 0);   // 台灣 12/24 00:00＝UTC 12/23 16:00
const task = (o = {}) => ({ id: 'tabcdefgh12345678', classId: 'demo-A', audience: ['*'], scope: { type: 'unit', courseId: 'ph2', unitIds: ['L9'] }, dailyCount: 5,
  activities: [{ id: 'p-mc', count: 10 }], pass: { minAccuracy: 80 }, startDate: '2026-12-22', dueDate: '2026-12-26', requireCorrection: true, reward: false, repeat: 'daily', ...o });

test('台灣日期：UTC 16:00 換日', async () => {
  const { twDate, twDayEndMs, addDays } = await T;
  assert.equal(twDate(TW_MIDNIGHT_24 - 1), '2026-12-23');
  assert.equal(twDate(TW_MIDNIGHT_24), '2026-12-24');
  assert.equal(twDayEndMs('2026-12-23'), TW_MIDNIGHT_24);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('任務設定檢查：每日 1～30 字、日期、活動、範圍、重複方式', async () => {
  const { taskProblems } = await T;
  assert.deepEqual(taskProblems(task()), []);
  assert.ok(taskProblems(task({ dailyCount: 0 })).length && taskProblems(task({ dailyCount: 31 })).length && taskProblems(task({ dailyCount: 2.5 })).length);
  assert.ok(taskProblems(task({ dueDate: '2026-12-21' })).length, '截止日不能早於開始日');
  assert.ok(taskProblems(task({ startDate: '2026-13-01' })).length);
  assert.ok(taskProblems(task({ repeat: 'weekly' })).length);
  assert.ok(taskProblems(task({ activities: [] })).length);
  assert.ok(taskProblems(task({ scope: { type: 'words', courseId: 'ph2', wordIds: [] } })).length);
  assert.ok(taskProblems(task({ id: 'bad_id12' })).length, '任務 ID 不能有底線（實例 ID 用底線接日期）');
  assert.ok(taskProblems(task({ id: 'short' })).length, '任務 ID 至少 8 碼（規則）');
  assert.deepEqual(taskProblems(task({ audience: ['demo-s1'] })), []);
  assert.ok(taskProblems(task({ audience: [] })).length, '指定學生就不能是空的');
  assert.ok(taskProblems(task({ audience: ['*', 'demo-s1'] })).length, '整班和指定學生不能混在一起（規則）');
  assert.ok(taskProblems(task({ audience: Array.from({ length: 61 }, (_, i) => 's' + i) })).length, '指定學生最多 60 個（規則）');
  assert.ok(taskProblems(task({ studentIds: ['demo-s1'], audience: undefined })).length, '舊的 studentIds 不再用');
  assert.ok(taskProblems(task({ scope: { kind: 'unit', courseId: 'ph2', unitIds: ['L9'] } })).length, '舊的 scope.kind 不再用（規則是 type）');
  assert.deepEqual(taskProblems(task({ scope: { type: 'unit', courseId: 'ph5', unitIds: ['L38', 'L40'] } })), [], '一個任務可以指定好幾個單元');
  assert.ok(taskProblems(task({ scope: { type: 'course', courseId: 'ph2', unitIds: ['L9'] } })).length);
  assert.ok(taskProblems(task({ scope: { type: 'words', courseId: 'ph2', wordIds: Array.from({ length: 301 }, (_, i) => 'w' + i) } })).length, '指定字最多 300 個（規則）');
  assert.ok(taskProblems(task({ pass: { minFirstTryRate: 0.8 } })).length && taskProblems(task({ pass: { minAccuracy: 0.8 } })).length, '完成標準是 0～100 的整數');
  assert.ok(taskProblems(task({ reward: true })).length, '計獎勵要有 lessonId');
  assert.deepEqual(taskProblems(task({ reward: true, lessonId: 'L9' })), []);
  assert.ok(taskProblems(task({ activities: [{ id: 'p:mc', count: 1 }] })).length, '活動 ID 只能英數和 -（規則）');
});

test('每日重複任務：每天一個實例，ID＝任務 ID_台灣日期；單次任務只有一個', async () => {
  const { runsInRange, runId, parseRunId } = await T;
  const rs = runsInRange(task(), '2026-12-20', '2026-12-30');
  assert.deepEqual(rs.map(r => r.id), ['22', '23', '24', '25', '26'].map(d => `tabcdefgh12345678_2026-12-${d}`));
  assert.ok(rs.every(r => r.dueDate === r.date && r.taskId === 'tabcdefgh12345678' && r.classId === 'demo-A' && r.audience[0] === '*'));
  assert.deepEqual(runsInRange(task(), '2026-12-24', '2026-12-24').map(r => r.date), ['2026-12-24']);
  const once = runsInRange(task({ repeat: 'once' }), '2026-12-20', '2026-12-30');
  assert.deepEqual(once.map(r => [r.id, r.dueDate]), [['tabcdefgh12345678_2026-12-22', '2026-12-26']]);
  assert.deepEqual(runsInRange(task({ repeat: 'once' }), '2026-12-27', '2026-12-30'), []);
  assert.equal(runId('tabcdefgh12345678', '2026-12-24'), 'tabcdefgh12345678_2026-12-24');
  assert.deepEqual(parseRunId('tabcdefgh12345678_2026-12-24'), { taskId: 'tabcdefgh12345678', date: '2026-12-24' });
  assert.equal(parseRunId('nope'), null);
});

test('學生今天的任務（台灣時間）：跨午夜換成下一天的實例；只派給指定學生的別人看不到', async () => {
  const { todayRuns } = await T;
  const ts = [task(), task({ id: 'tonce000000000001', repeat: 'once', dueDate: '2026-12-24' }), task({ id: 'tother00000000001', audience: ['demo-s4'] }), task({ id: 'tclassb0000000001', classId: 'demo-B' })];
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s1', classId: 'demo-A', now: TW_MIDNIGHT_24 - 1 }).map(r => r.id), ['tabcdefgh12345678_2026-12-23', 'tonce000000000001_2026-12-22']);
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s1', classId: 'demo-A', now: TW_MIDNIGHT_24 }).map(r => r.id), ['tabcdefgh12345678_2026-12-24', 'tonce000000000001_2026-12-22']);
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s4', classId: 'demo-A', now: TW_MIDNIGHT_24 }).map(r => r.taskId), ['tabcdefgh12345678', 'tonce000000000001', 'tother00000000001']);
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s1', classId: 'demo-A', now: Date.UTC(2026, 11, 26, 16, 0, 0) }), [], '12/27 台灣：任務都過了');
});

test('狀態：未開始、進行中、完成、逾期（過了台灣午夜就逾期）', async () => {
  const { runStatus, runsInRange } = await T;
  const r23 = runsInRange(task(), '2026-12-23', '2026-12-23')[0];
  assert.equal(runStatus(r23, null, TW_MIDNIGHT_24 - 1), 'notStarted');
  assert.equal(runStatus(r23, null, TW_MIDNIGHT_24), 'overdue');
  assert.equal(runStatus(r23, { status: 'inProgress' }, TW_MIDNIGHT_24 - 1), 'inProgress');
  assert.equal(runStatus(r23, { status: 'inProgress' }, TW_MIDNIGHT_24), 'overdue');
  assert.equal(runStatus(r23, { status: 'done', late: true }, TW_MIDNIGHT_24 + 5), 'done');
});

test('逾期補做歸原日期的實例：late＝true；當天的實例不受影響；完成兩次不重算；寫入的形狀照規則（伺服器時間、只 update 變的欄位）', async () => {
  const { mergeTaskProgress, runsInRange, progressId, progressView, overdueRuns } = await T;
  const { SERVER_TIME } = await import('../platform/features/contract/server-time.mjs');
  // platform-14：實例帶著建立那一版的 spec（這一天的字、門檻 80、要訂正）
  const SPEC = { taskVersion: 1, scope: task().scope, dailyCount: 5, wordIds: ['w-ph-cat', 'w-ph-hat', 'w-ph-bat'], activities: task().activities, pass: { minAccuracy: 80 }, requireCorrection: true, reward: false };
  const [r23, r24] = runsInRange(task(), '2026-12-23', '2026-12-24').map(r => ({ ...r, spec: SPEC }));
  const late = TW_MIDNIGHT_24 + 3600000;   // 台灣 12/24 01:00 才做 12/23 的
  const a = mergeTaskProgress(null, { type: 'start' }, { run: r23, studentId: 'demo-s1', at: late });
  assert.ok(a.applied && a.progress.status === 'inProgress' && a.progress.startedAt === late);
  assert.deepEqual(a.write, { op: 'set', data: { runId: r23.id, taskId: r23.taskId, classId: 'demo-A', studentId: 'demo-s1', taskVersion: 1, status: 'inProgress', startedAt: SERVER_TIME, updatedAt: SERVER_TIME } });
  const b = mergeTaskProgress(a.progress, { type: 'complete', firstTryRate: 75, wrongIds: ['w-ph-cat'] }, { run: r23, studentId: 'demo-s1', at: late + 60000 });
  assert.ok(b.applied);
  assert.deepEqual(b.write, { op: 'update', data: { status: 'done', completedAt: SERVER_TIME, firstTryRate: 75, wrongIds: ['w-ph-cat'], late: true, passed: false, fullyDone: false, updatedAt: SERVER_TIME } }, '開始時間不重寫（規則要和原本的一樣）；75 < 80 沒達標、要訂正');
  assert.deepEqual(progressView(b.progress), { runId: r23.id, taskId: r23.taskId, classId: 'demo-A', studentId: 'demo-s1', taskVersion: 1, status: 'done', startedAt: late, completedAt: late + 60000, late: true, firstTryRate: 75, wrongIds: ['w-ph-cat'], passed: false, fullyDone: false, updatedAt: late + 60000, date: '2026-12-23' });
  assert.equal(progressId(r23.id, 'demo-s1'), 'tabcdefgh12345678_2026-12-23_demo-s1');
  const again = mergeTaskProgress(b.progress, { type: 'complete', firstTryRate: 100, wrongIds: [] }, { run: r23, studentId: 'demo-s1', at: late + 120000 });
  assert.equal(again.applied, false); assert.equal(again.reason, 'done');
  // 訂正：只能是錯題裡的字，只增不減
  assert.equal(mergeTaskProgress(b.progress, { type: 'correct', ids: ['w-ph-hat'] }, { run: r23, studentId: 'demo-s1', at: late }).reason, 'not-wrong');
  const fix = mergeTaskProgress(b.progress, { type: 'correct', ids: ['w-ph-cat'] }, { run: r23, studentId: 'demo-s1', at: late });
  assert.deepEqual(fix.write, { op: 'update', data: { corrected: ['w-ph-cat'], fullyDone: true, fullyDoneAt: SERVER_TIME, updatedAt: SERVER_TIME } }, '錯題都訂正了 → 任務全部完成');
  assert.equal(mergeTaskProgress(fix.progress, { type: 'correct', ids: ['w-ph-cat'] }, { run: r23, studentId: 'demo-s1', at: late }).reason, 'nothing');
  assert.equal(mergeTaskProgress(a.progress, { type: 'correct', ids: ['w-ph-cat'] }, { run: r23, studentId: 'demo-s1', at: late }).reason, 'not-done');
  // 當天（12/24）的實例：一樣從頭開始，準時完成 late＝false；沒有開始就直接完成＝整份 set（開始、完成時間都是伺服器時間）
  const c = mergeTaskProgress(null, { type: 'complete', firstTryRate: 100, wrongIds: [] }, { run: r24, studentId: 'demo-s1', at: late + 1000 });
  assert.equal(c.progress.late, false); assert.equal(c.progress.runId, r24.id);
  assert.equal(c.write.op, 'set'); assert.equal(c.write.data.startedAt, SERVER_TIME); assert.equal(c.write.data.completedAt, SERVER_TIME);
  // 第一次完成在截止前最後 1 毫秒：不算逾期
  assert.equal(mergeTaskProgress(null, { type: 'complete', firstTryRate: 100, wrongIds: [] }, { run: r23, studentId: 'demo-s2', at: TW_MIDNIGHT_24 - 1 }).progress.late, false);
  // 還沒開始的日期不能先做
  assert.equal(mergeTaskProgress(null, { type: 'start' }, { run: { ...runsInRange(task(), '2026-12-25', '2026-12-25')[0], spec: SPEC }, studentId: 'demo-s1', at: late }).reason, 'not-open');
  assert.equal(mergeTaskProgress(null, { type: 'start' }, { run: { ...r24, cancelled: { reason: 'teacher' } }, studentId: 'demo-s1', at: late }).reason, 'cancelled');
  // 逾期清單：12/22、12/23 沒做完的（12/23 已補完就不列）
  const prog = { [progressId(r23.id, 'demo-s1')]: b.progress };
  assert.deepEqual(overdueRuns([task()], prog, { studentId: 'demo-s1', classId: 'demo-A', now: late }).map(r => r.date), ['2026-12-22']);
  // 事件檢查：答對率是 0～100 的整數；錯題最多 50 個（規則）
  assert.equal(mergeTaskProgress(null, { type: 'complete', firstTryRate: 0.9, wrongIds: [] }, { run: r24, studentId: 'demo-s1', at: late }).reason, 'bad-event');
  assert.equal(mergeTaskProgress(null, { type: 'complete', firstTryRate: 90, wrongIds: Array.from({ length: 51 }, (_, i) => 'w' + i) }, { run: r24, studentId: 'demo-s1', at: late }).reason, 'bad-event');
});

test('任務文件：新任務整份（建立者、伺服器時間，不存 id）；改任務只寫會改的欄位、拿掉的 lessonId 用 deleteField', async () => {
  const { taskWrite, runDoc, runsInRange } = await T;
  const { SERVER_TIME, DELETE_FIELD } = await import('../platform/features/contract/server-time.mjs');
  const w = taskWrite(task({ reward: true, lessonId: 'L9' }), { old: null, by: 'demo-t1' });
  assert.equal(w.op, 'set'); assert.equal(w.data.id, undefined); assert.equal(w.data.createdBy, 'demo-t1'); assert.equal(w.data.createdAt, SERVER_TIME); assert.equal(w.data.updatedAt, SERVER_TIME);
  const u = taskWrite(task({ dueDate: '2026-12-30' }), { old: { ...w.data, createdAt: 5 }, by: 'demo-t1' });
  assert.equal(u.op, 'update'); assert.equal(u.data.classId, undefined); assert.equal(u.data.createdAt, undefined); assert.equal(u.data.createdBy, undefined);
  assert.equal(u.data.lessonId, DELETE_FIELD); assert.equal(u.data.dueDate, '2026-12-30');
  assert.deepEqual([w.data.version, u.data.version], [1, 2], 'platform-14：版本 1、每改一次＋1');
  assert.deepEqual(runDoc(runsInRange(task(), '2026-12-24', '2026-12-24')[0], 'demo-t1', { taskVersion: 1 }), { taskId: 'tabcdefgh12345678', classId: 'demo-A', date: '2026-12-24', dueDate: '2026-12-24', audience: ['*'], createdBy: 'demo-t1', createdAt: SERVER_TIME, spec: { taskVersion: 1 } });
});
