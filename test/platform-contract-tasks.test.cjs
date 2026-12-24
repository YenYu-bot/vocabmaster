// platform-12 資料契約：老師自訂任務（vm_tasks）、每天一個任務實例（vm_task_runs）、學生進度（vm_task_progress）。純函式。
//   YenYu 12/24：重複任務每天一個獨立的實例 ID（任務 ID＋台灣日期），一位學生不能只用一份紀錄蓋掉所有日期；逾期補做歸原日期；日期一律台灣時間。
const test = require('node:test');
const assert = require('node:assert/strict');
const T = import('../platform/features/contract/tasks.mjs');

const TW_MIDNIGHT_24 = Date.UTC(2026, 11, 23, 16, 0, 0);   // 台灣 12/24 00:00＝UTC 12/23 16:00
const task = (o = {}) => ({ id: 'tabcdefgh12345678', classId: 'demo-A', scope: { kind: 'unit', courseId: 'ph2', unitIds: ['L9'] }, dailyCount: 5,
  activities: [{ id: 'p:mc', count: 10 }], pass: { minFirstTryRate: 0.8 }, startDate: '2026-12-22', dueDate: '2026-12-26', requireCorrection: true, reward: false, repeat: 'daily', ...o });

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
  assert.ok(taskProblems(task({ scope: { kind: 'words', courseId: 'ph2', wordIds: [] } })).length);
  assert.ok(taskProblems(task({ id: 'bad_id' })).length, '任務 ID 不能有底線（實例 ID 用底線接日期）');
  assert.deepEqual(taskProblems(task({ studentIds: ['demo-s1'] })), []);
  assert.ok(taskProblems(task({ studentIds: [] })).length, '指定學生就不能是空的');
});

test('每日重複任務：每天一個實例，ID＝任務 ID_台灣日期；單次任務只有一個', async () => {
  const { runsInRange, runId, parseRunId } = await T;
  const rs = runsInRange(task(), '2026-12-20', '2026-12-30');
  assert.deepEqual(rs.map(r => r.id), ['22', '23', '24', '25', '26'].map(d => `tabcdefgh12345678_2026-12-${d}`));
  assert.ok(rs.every(r => r.dueDate === r.date && r.taskId === 'tabcdefgh12345678' && r.classId === 'demo-A'));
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
  const ts = [task(), task({ id: 'tonce000000000001', repeat: 'once', dueDate: '2026-12-24' }), task({ id: 'tother00000000001', studentIds: ['demo-s4'] }), task({ id: 'tclassb0000000001', classId: 'demo-B' })];
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s1', classId: 'demo-A', now: TW_MIDNIGHT_24 - 1 }).map(r => r.id), ['tabcdefgh12345678_2026-12-23', 'tonce000000000001_2026-12-22']);
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s1', classId: 'demo-A', now: TW_MIDNIGHT_24 }).map(r => r.id), ['tabcdefgh12345678_2026-12-24', 'tonce000000000001_2026-12-22']);
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s4', classId: 'demo-A', now: TW_MIDNIGHT_24 }).map(r => r.taskId), ['tabcdefgh12345678', 'tonce000000000001', 'tother00000000001']);
  assert.deepEqual(todayRuns(ts, { studentId: 'demo-s1', classId: 'demo-A', now: Date.UTC(2026, 11, 26, 16, 0, 0) }), [], '12/27 台灣：任務都過了');
});

test('狀態：未開始、進行中、完成、逾期（過了台灣午夜就逾期）', async () => {
  const { runStatus, runsInRange } = await T;
  const r23 = runsInRange(task(), '2026-12-23', '2026-12-23')[0];
  assert.equal(runStatus(r23, null, TW_MIDNIGHT_24 - 1), 'not-started');
  assert.equal(runStatus(r23, null, TW_MIDNIGHT_24), 'overdue');
  assert.equal(runStatus(r23, { status: 'in-progress' }, TW_MIDNIGHT_24 - 1), 'in-progress');
  assert.equal(runStatus(r23, { status: 'in-progress' }, TW_MIDNIGHT_24), 'overdue');
  assert.equal(runStatus(r23, { status: 'done', late: true }, TW_MIDNIGHT_24 + 5), 'done');
});

test('逾期補做歸原日期的實例：late＝true、記實際完成時間；當天的實例不受影響；完成兩次不重算', async () => {
  const { mergeTaskProgress, runsInRange, progressId, overdueRuns } = await T;
  const [r23, r24] = runsInRange(task(), '2026-12-23', '2026-12-24');
  const late = TW_MIDNIGHT_24 + 3600000;   // 台灣 12/24 01:00 才做 12/23 的
  let a = mergeTaskProgress(null, { type: 'start' }, { run: r23, studentId: 'demo-s1', at: late });
  assert.ok(a.applied && a.progress.status === 'in-progress' && a.progress.startedAt === late);
  const b = mergeTaskProgress(a.progress, { type: 'complete', firstTryRate: 0.75, wrongIds: ['w-ph-cat'] }, { run: r23, studentId: 'demo-s1', at: late + 60000 });
  assert.ok(b.applied);
  assert.deepEqual({ ...b.progress }, { runId: r23.id, taskId: r23.taskId, classId: 'demo-A', studentId: 'demo-s1', date: '2026-12-23', status: 'done', startedAt: late, completedAt: late + 60000, late: true, firstTryRate: 0.75, wrongIds: ['w-ph-cat'] });
  assert.equal(progressId(r23.id, 'demo-s1'), 'tabcdefgh12345678_2026-12-23_demo-s1');
  const again = mergeTaskProgress(b.progress, { type: 'complete', firstTryRate: 1, wrongIds: [] }, { run: r23, studentId: 'demo-s1', at: late + 120000 });
  assert.equal(again.applied, false); assert.equal(again.reason, 'done');
  // 當天（12/24）的實例：一樣從頭開始，準時完成 late＝false
  const c = mergeTaskProgress(null, { type: 'complete', firstTryRate: 1, wrongIds: [] }, { run: r24, studentId: 'demo-s1', at: late + 1000 });
  assert.equal(c.progress.late, false); assert.equal(c.progress.runId, r24.id);
  // 第一次完成在截止前最後 1 毫秒：不算逾期
  assert.equal(mergeTaskProgress(null, { type: 'complete', firstTryRate: 1, wrongIds: [] }, { run: r23, studentId: 'demo-s2', at: TW_MIDNIGHT_24 - 1 }).progress.late, false);
  // 還沒開始的日期不能先做
  assert.equal(mergeTaskProgress(null, { type: 'start' }, { run: runsInRange(task(), '2026-12-25', '2026-12-25')[0], studentId: 'demo-s1', at: late }).reason, 'not-open');
  // 逾期清單：12/22、12/23 沒做完的（12/23 已補完就不列）
  const prog = { [progressId(r23.id, 'demo-s1')]: b.progress };
  assert.deepEqual(overdueRuns([task()], prog, { studentId: 'demo-s1', classId: 'demo-A', now: late }).map(r => r.date), ['2026-12-22']);
  // 事件檢查
  assert.equal(mergeTaskProgress(null, { type: 'complete', firstTryRate: 2, wrongIds: [] }, { run: r24, studentId: 'demo-s1', at: late }).reason, 'bad-event');
});
