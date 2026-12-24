// 資料契約（platform-12）：老師自訂任務。純函式（YenYu 12/24 規格 7＋修正：每天一個任務實例 ID、逾期補做歸原日期、台灣時間）。
//   vm_tasks/{taskId}                    任務設定：老師（該班）、主管建、改；學生只讀派給自己的
//   vm_task_runs/{taskId}_{YYYY-MM-DD}   任務實例（台灣日期）：每日重複＝每天一個；單次＝一個（日期＝開始日）。由任務設定推得，老師端建，學生不能建
//   vm_task_progress/{runId}_{studentId} 一位學生一個實例一份：status（not-started／in-progress／done；逾期是算出來的，不存）、startedAt、completedAt、
//                                        firstTryRate（第一次完成時寫，之後不能改）、wrongIds、late（截止後才完成＝true，仍記在原日期的實例）
// 「今天」一律是台灣日期（UTC+8，沒有日光節約）：UTC 16:00 換日。

const DAY = 86400000, TW = 8 * 3600000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TASK_ID_RE = /^t[a-z0-9]{16}$/;
export const twDate = ms => new Date(ms + TW).toISOString().slice(0, 10);
const dayMs = d => Date.parse(d + 'T00:00:00Z');
export const validDate = d => typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(dayMs(d)) && new Date(dayMs(d)).toISOString().slice(0, 10) === d;
export const addDays = (d, n) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);
// 這一個台灣日期結束的那一刻（下一天台灣 00:00）；now ≥ 這個值＝過了截止
export const twDayEndMs = d => dayMs(d) + DAY - TW;
export const newTaskId = (rand = Math.random) => 't' + Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(rand() * 36)]).join('');

export const REPEATS = Object.freeze(['daily', 'once']);
export const SCOPES = Object.freeze(['course', 'unit', 'words']);
const ids = (v, max) => Array.isArray(v) && v.length > 0 && v.length <= max && v.every(x => typeof x === 'string' && x) && new Set(v).size === v.length;

// 任務設定有哪裡不對（空陣列＝沒問題）
export function taskProblems(t) {
  const out = [];
  if (!t || typeof t !== 'object') return ['任務要是物件'];
  if (!TASK_ID_RE.test(t.id || '')) out.push('任務 ID 要是 t＋16 個小寫英數（不能有底線：實例 ID 用底線接日期）');
  if (typeof t.classId !== 'string' || !t.classId || t.classId.includes('_') || t.classId.includes('/')) out.push('要指定班級（班級 ID 不能有 _ 或 /）');
  if (t.studentIds !== undefined && !ids(t.studentIds, 200)) out.push('指定學生要是 1～200 個不重複的學號（不指定就是全班）');
  const s = t.scope;
  if (!s || !SCOPES.includes(s.kind) || typeof s.courseId !== 'string' || !s.courseId) out.push('範圍要是 {kind: course／unit／words, courseId}');
  else if (s.kind === 'unit' && !ids(s.unitIds, 50)) out.push('範圍是單元：要給 1～50 個單元');
  else if (s.kind === 'words' && !ids(s.wordIds, 500)) out.push('範圍是部分單字：要給 1～500 個字');
  if (!Number.isInteger(t.dailyCount) || t.dailyCount < 1 || t.dailyCount > 30) out.push('每日單字量要是 1～30 的整數');
  if (!Array.isArray(t.activities) || !t.activities.length || t.activities.length > 10 || !t.activities.every(a => a && typeof a.id === 'string' && a.id && Number.isInteger(a.count) && a.count >= 1 && a.count <= 50)
    || new Set(t.activities.map(a => a.id)).size !== t.activities.length) out.push('活動要是 1～10 個 {id, count：1～50 題}，不重複');
  const p = t.pass;
  if (!p || typeof p.minFirstTryRate !== 'number' || p.minFirstTryRate < 0 || p.minFirstTryRate > 1) out.push('完成標準要有 minFirstTryRate（0～1）');
  if (!validDate(t.startDate) || !validDate(t.dueDate)) out.push('開始日、截止日要是 YYYY-MM-DD（台灣日期）');
  else if (t.dueDate < t.startDate) out.push('截止日不能早於開始日');
  else if ((dayMs(t.dueDate) - dayMs(t.startDate)) / DAY > 366) out.push('任務最長一年');
  if (typeof t.requireCorrection !== 'boolean') out.push('requireCorrection（是否要訂正）要是 true／false');
  if (typeof t.reward !== 'boolean') out.push('reward（是否計獎勵）要是 true／false');
  if (!REPEATS.includes(t.repeat)) out.push('repeat 只能是 daily（每日重複）或 once（單次）');
  return out;
}

export const runId = (taskId, date) => `${taskId}_${date}`;
export function parseRunId(id) {
  const m = /^(t[a-z0-9]{16})_(\d{4}-\d{2}-\d{2})$/.exec(String(id || ''));
  return m && validDate(m[2]) ? { taskId: m[1], date: m[2] } : null;
}
export const progressId = (rid, studentId) => `${rid}_${studentId}`;
const runOf = (t, date, dueDate) => ({ id: runId(t.id, date), taskId: t.id, classId: t.classId, date, dueDate });

// 這段日期（台灣日期，含頭尾）裡有的實例
export function runsInRange(t, from, to) {
  if (t.repeat === 'once') return t.startDate <= to && t.dueDate >= from ? [runOf(t, t.startDate, t.dueDate)] : [];
  const out = [], a = from > t.startDate ? from : t.startDate, b = to < t.dueDate ? to : t.dueDate;
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(runOf(t, d, d));
  return out;
}

export const taskApplies = (t, studentId, classId) => t.classId === classId && (!Array.isArray(t.studentIds) || t.studentIds.includes(studentId));

// 學生今天（台灣日期）的任務實例：每日任務是今天那一個；單次任務在開始日到截止日之間都算今天的
export function todayRuns(tasks, { studentId, classId, now }) {
  const today = twDate(now);
  return tasks.filter(t => taskApplies(t, studentId, classId)).flatMap(t => runsInRange(t, today, today));
}

// 畫面、老師端看的狀態：done 永遠是 done（逾期補完另外看 late）；沒完成而且過了截止＝overdue
export function runStatus(run, progress, now) {
  if (progress?.status === 'done') return 'done';
  if (now >= twDayEndMs(run.dueDate)) return 'overdue';
  return progress?.status === 'in-progress' ? 'in-progress' : 'not-started';
}

// 逾期沒完成的實例（開始日到昨天；progress＝{progressId: 進度}）
export function overdueRuns(tasks, progress, { studentId, classId, now }) {
  const yesterday = addDays(twDate(now), -1);
  return tasks.filter(t => taskApplies(t, studentId, classId)).flatMap(t => runsInRange(t, t.startDate, yesterday))
    .filter(r => now >= twDayEndMs(r.dueDate) && runStatus(r, progress[progressId(r.id, studentId)], now) === 'overdue');
}

const WID = /^[A-Za-z0-9_-]{1,128}$/;
export function taskEventProblems(e) {
  if (!e || !['start', 'complete'].includes(e.type)) return 'type 只能是 start 或 complete';
  if (e.type === 'complete') {
    if (typeof e.firstTryRate !== 'number' || !(e.firstTryRate >= 0 && e.firstTryRate <= 1)) return 'firstTryRate 要是 0～1';
    if (!Array.isArray(e.wrongIds) || e.wrongIds.length > 100 || !e.wrongIds.every(x => typeof x === 'string' && WID.test(x)) || new Set(e.wrongIds).size !== e.wrongIds.length) return 'wrongIds 要是 0～100 個不重複的單字 ID';
  }
  return '';
}

// 學生進度的合併（資料層在 transaction 裡讀最新的一份再算）：at＝這一次的時間（正式版是伺服器時間）
//   start：第一次開始記 startedAt；complete：第一次完成記 completedAt、firstTryRate、wrongIds、late；已完成就不動（不能改 firstTryRate）
export function mergeTaskProgress(prev, event, { run, studentId, at }) {
  const problem = taskEventProblems(event);
  if (problem) return { applied: false, reason: 'bad-event', problem, progress: prev };
  if (twDate(at) < run.date) return { applied: false, reason: 'not-open', progress: prev };
  if (prev?.status === 'done') return { applied: false, reason: 'done', progress: prev };
  const base = prev || { runId: run.id, taskId: run.taskId, classId: run.classId, studentId, date: run.date, status: 'not-started' };
  if (event.type === 'start') {
    if (base.status === 'in-progress') return { applied: false, reason: 'started', progress: prev };
    return { applied: true, progress: { ...base, status: 'in-progress', startedAt: at } };
  }
  return { applied: true, progress: { ...base, status: 'done', startedAt: base.startedAt ?? at, completedAt: at, late: at >= twDayEndMs(run.dueDate), firstTryRate: event.firstTryRate, wrongIds: event.wrongIds.slice() } };
}
