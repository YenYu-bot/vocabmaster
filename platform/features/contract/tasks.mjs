// 資料契約：老師自訂任務。純函式（YenYu 12/24 規格 7＋修正：每天一個任務實例 ID、逾期補做歸原日期、台灣時間）。
// platform-13：欄位照 bhcs-system 的 Firestore 規則（vm_tasks、vm_task_runs、vm_task_progress），規則擋得住的形狀兩邊一樣。
//   vm_tasks/{taskId}                    任務設定：老師（該班）、主管建、改；學生只讀派給自己的（audience）
//   vm_task_runs/{taskId}_{YYYY-MM-DD}   任務實例（台灣日期）：每日重複＝每天一個；單次＝一個（日期＝開始日）。老師端和任務同一批建，學生不能建
//                                        platform-14（P0-1）：spec＝建立那一刻抄任務的那一版（版本、範圍、這一天的字、活動、門檻、訂正、獎勵），
//                                        作答、批改、領獎勵都照實例的 spec；改任務只修訂明天以後的實例（revisions），取消要明寫（cancelled）
//   vm_task_progress/{runId}_{studentId} 一位學生一個實例一份：status（notStarted／inProgress／done；逾期是算出來的，不存）、
//                                        startedAt、completedAt（伺服器時間）、firstTryRate（0～100，第一次完成時寫，之後不能改）、
//                                        wrongIds、late（截止後才完成＝true，仍記在原日期的實例）、corrected（完成後訂正過的字）
// 「今天」一律是台灣日期（UTC+8，沒有日光節約）：UTC 16:00 換日。
import { SERVER_TIME, DELETE_FIELD } from './server-time.mjs';

const DAY = 86400000, TW = 8 * 3600000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// 規則：8～64 個英數或 -（不能有 _：實例 ID 用 _ 接日期）。新任務的 ID 是 t＋16 個小寫英數。
export const TASK_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const SHORT = max => new RegExp(`^[A-Za-z0-9-]{1,${max}}$`);
export const LESSON_ID_RE = SHORT(64);
const ACTIVITY_ID_RE = SHORT(32);
export const twDate = ms => new Date(ms + TW).toISOString().slice(0, 10);
const dayMs = d => Date.parse(d + 'T00:00:00Z');
export const validDate = d => typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(dayMs(d)) && new Date(dayMs(d)).toISOString().slice(0, 10) === d;
export const addDays = (d, n) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);
// 這一個台灣日期結束的那一刻（下一天台灣 00:00）；now ≥ 這個值＝過了截止（規則：台灣今天 > dueDate）
export const twDayEndMs = d => dayMs(d) + DAY - TW;
export const newTaskId = (rand = Math.random) => 't' + Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(rand() * 36)]).join('');

export const REPEATS = Object.freeze(['daily', 'once']);
export const SCOPES = Object.freeze(['course', 'unit', 'words']);
export const STATUSES = Object.freeze(['notStarted', 'inProgress', 'done']);   // 存的；畫面另外有算出來的 overdue
export const MAX_AUDIENCE = 60, MAX_UNITS = 50, MAX_WORDS = 300, MAX_WRONG = 50;
const ids = (v, max) => Array.isArray(v) && v.length > 0 && v.length <= max && v.every(x => typeof x === 'string' && x && x.length <= 128) && new Set(v).size === v.length;
export const isAll = audience => Array.isArray(audience) && audience.length === 1 && audience[0] === '*';

// 任務設定有哪裡不對（空陣列＝沒問題）。欄位：
//   id、classId、audience（['*']＝全班，或 1～60 個學號）、scope{type, courseId, unitIds?, wordIds?}、lessonId（計獎勵時必填）、
//   dailyCount 1～30、activities[{id, count 1～50}] 1～10 個、pass{minAccuracy 0～100, needAllRequired?}、
//   startDate ≤ dueDate（台灣日期，最長一年）、requireCorrection、reward、repeat daily｜once
// platform-14：改任務時另外的限制（old＝原本的任務，today＝台灣今天）：重複方式不能改；開始日只有原本、新的都還沒到才能改
export function taskEditProblems(old, t, today) {
  if (!old) return [];
  const out = [];
  if (t.repeat !== old.repeat) out.push('任務的重複方式不能改（另外建一個新任務）');
  if (t.startDate !== old.startDate && !(old.startDate > today && t.startDate > today)) out.push('已經開始的任務不能改開始日（另外建一個新任務）');
  return out;
}
export function taskProblems(t) {
  const out = [];
  if (!t || typeof t !== 'object') return ['任務要是物件'];
  if (!TASK_ID_RE.test(t.id || '')) out.push('任務 ID 要是 8～64 個英數或 -（不能有底線：實例 ID 用底線接日期）');
  if (typeof t.classId !== 'string' || !t.classId || t.classId.includes('_') || t.classId.includes('/')) out.push('要指定班級（班級 ID 不能有 _ 或 /）');
  const a = t.audience;
  if (!(isAll(a) || (ids(a, MAX_AUDIENCE) && !a.includes('*') && a.every(x => !x.includes('_'))))) out.push(`audience 要是 ['*']（全班）或 1～${MAX_AUDIENCE} 個不重複的學號`);
  const s = t.scope;
  if (!s || typeof s !== 'object' || !SCOPES.includes(s.type) || typeof s.courseId !== 'string' || !s.courseId) out.push('範圍要是 {type: course／unit／words, courseId}');
  else {
    if (Object.keys(s).some(k => !['type', 'courseId', 'unitIds', 'wordIds'].includes(k))) out.push('範圍只能有 type、courseId、unitIds、wordIds');
    if (s.type === 'course' && (s.unitIds !== undefined || s.wordIds !== undefined)) out.push('整門課程的範圍不帶單元、單字');
    if (s.type === 'unit' && !ids(s.unitIds, MAX_UNITS)) out.push(`範圍是單元：要給 1～${MAX_UNITS} 個不重複的單元`);
    if (s.type === 'unit' && s.wordIds !== undefined) out.push('範圍是單元：不帶 wordIds（要指定字就用 words）');
    if (s.type === 'words' && !ids(s.wordIds, MAX_WORDS)) out.push(`範圍是部分單字：要給 1～${MAX_WORDS} 個不重複的字`);
    if (s.type === 'words' && s.unitIds !== undefined && !ids(s.unitIds, MAX_UNITS)) out.push(`unitIds 要是 1～${MAX_UNITS} 個不重複的單元`);
  }
  if (t.lessonId !== undefined && !LESSON_ID_RE.test(t.lessonId || '')) out.push('lessonId（獎勵算在哪一課）要是 1～64 個英數或 -');
  if (t.reward === true && t.lessonId === undefined) out.push('計獎勵的任務要指定 lessonId（獎勵算在哪一課）');
  if (!Number.isInteger(t.dailyCount) || t.dailyCount < 1 || t.dailyCount > 30) out.push('每日單字量要是 1～30 的整數');
  if (!Array.isArray(t.activities) || !t.activities.length || t.activities.length > 10
    || !t.activities.every(x => x && Object.keys(x).length === 2 && ACTIVITY_ID_RE.test(x.id || '') && Number.isInteger(x.count) && x.count >= 1 && x.count <= 50)
    || new Set(t.activities.map(x => x.id)).size !== t.activities.length) out.push('活動要是 1～10 個 {id（1～32 個英數或 -）, count：1～50 題}，不重複');
  const p = t.pass;
  if (!p || typeof p !== 'object' || !Number.isInteger(p.minAccuracy) || p.minAccuracy < 0 || p.minAccuracy > 100
    || Object.keys(p).some(k => !['minAccuracy', 'needAllRequired'].includes(k)) || (p.needAllRequired !== undefined && typeof p.needAllRequired !== 'boolean')) out.push('完成標準要是 {minAccuracy：0～100 的整數（首次答對率 %）, needAllRequired?}');
  if (!validDate(t.startDate) || !validDate(t.dueDate)) out.push('開始日、截止日要是 YYYY-MM-DD（台灣日期）');
  else if (t.dueDate < t.startDate) out.push('截止日不能早於開始日');
  else if ((dayMs(t.dueDate) - dayMs(t.startDate)) / DAY > 366) out.push('任務最長一年');
  if (typeof t.requireCorrection !== 'boolean') out.push('requireCorrection（是否要訂正）要是 true／false');
  if (typeof t.reward !== 'boolean') out.push('reward（是否計獎勵）要是 true／false');
  if (!REPEATS.includes(t.repeat)) out.push('repeat 只能是 daily（每日重複）或 once（單次）');
  return out;
}
export const TASK_FIELDS = Object.freeze(['classId', 'audience', 'scope', 'lessonId', 'dailyCount', 'activities', 'pass', 'startDate', 'dueDate', 'requireCorrection', 'reward', 'repeat']);
const pickTask = t => Object.fromEntries(TASK_FIELDS.filter(k => t[k] !== undefined).map(k => [k, t[k]]));
// 要寫的任務文件（不含 id）：新任務 → 整份（version 1、createdBy、createdAt、updatedAt）；改任務 → 只寫會改的欄位、version＋1
//   （建立者、建立時間、班級不動），拿掉的 lessonId 用 DELETE_FIELD
export function taskWrite(task, { old, by, rewardVersion = null }) {
  const body = { ...pickTask(task), rewardVersion: task.reward ? rewardVersion : null };
  if (!old) return { op: 'set', version: 1, data: { ...body, version: 1, createdBy: by, createdAt: SERVER_TIME, updatedAt: SERVER_TIME } };
  const { classId, ...rest } = body, version = (old.version || 0) + 1;
  return { op: 'update', version, data: { ...rest, ...(task.lessonId === undefined && old.lessonId !== undefined ? { lessonId: DELETE_FIELD } : {}), version, updatedAt: SERVER_TIME } };
}

// ── platform-14（P0-1）：每日的字、實例的 spec ──
// 範圍的題庫（照課程順序）：整門課＝每個單元的字表接起來；單元＝unitIds 的順序；部分單字＝scope.wordIds。不含未見挑戰字（courseUnits 已經拿掉）。
//   courseUnits＝features/course-select.mjs 的 courseUnits（傳進來，這個檔案不 import 畫面用的模組）
export function scopePool(scope, course, words, courseUnits) {
  if (!scope || !course || scope.courseId !== course.id || (scope.type==='unit'&&!Array.isArray(scope.unitIds))) return [];
  const units = courseUnits(course, words || []);
  if (new Set(units.map(u => u.id)).size !== units.length) return [];
  // 指定了單元就必須全部存在，不可悄悄略過錯誤的單元。
  const pick = scope.unitIds === undefined ? units :
    Array.isArray(scope.unitIds) && scope.unitIds.length && new Set(scope.unitIds).size === scope.unitIds.length
      ? scope.unitIds.map(id => units.find(u => u.id === id)) : [];
  if (!pick.length || pick.some(u => !u)) return [];
  const out = [...new Set(pick.flatMap(u => u.groups.flatMap(g => g.ids)))];
  // 指定字必須全部屬於指定課程／單元，不能只驗老師是否負責某個有權限的班。
  if (scope.type === 'words') {
    const wanted = scope.wordIds;
    return Array.isArray(wanted) && wanted.length && new Set(wanted).size === wanted.length &&
      wanted.every(id => out.includes(id)) ? wanted.slice() : [];
  }
  return ['unit','course'].includes(scope.type) ? out : [];
}
// 開始日＝第 0 天
export const dayIndex = (startDate, date) => Math.round((dayMs(date) - dayMs(startDate)) / DAY);
// 第 n 天的字：從第 n × dailyCount 個字開始取 dailyCount 個，取到尾端接回開頭；題庫比每日字數少就是全部
export function dailyWords(pool, dailyCount, n) {
  if (!pool.length) return [];
  if (pool.length <= dailyCount) return pool.slice();
  const start = (n * dailyCount) % pool.length;
  return Array.from({ length: dailyCount }, (_, i) => pool[(start + i) % pool.length]);
}
// 實例的 spec（規則逐欄比對同一批的任務）：task 要有 version
export function runSpec(task, wordIds, stamp=null) {
  return { taskVersion: task.version, scope: JSON.parse(JSON.stringify(task.scope)), ...(task.lessonId !== undefined ? { lessonId: task.lessonId } : {}),
    dailyCount: task.dailyCount, wordIds: wordIds.slice(), ...(stamp?{materialStamp:stamp}:{}), activities: task.activities.map(a => ({ id: a.id, count: a.count })), pass: { ...task.pass },
    requireCorrection: task.requireCorrection, reward: task.reward, rewardVersion: task.reward ? (task.rewardVersion ?? null) : null };
}
export const specForDay = (task, pool, date, stamp=null) => runSpec(task, dailyWords(pool, task.dailyCount, task.repeat === 'once' ? 0 : dayIndex(task.startDate, date)),stamp);
// 修訂明天以後的實例：spec 換成新的一版、revisions['v'+舊版本]＝{by, at, wasCancelled}，取消過的恢復
export function revisionPatch(run, spec, by) {
  return { spec, [`revisions.v${run.spec.taskVersion}`]: { by, at: SERVER_TIME, wasCancelled: !!run.cancelled }, ...(run.cancelled ? { cancelled: DELETE_FIELD } : {}) };
}
export const cancelPatch = (by, reason) => ({ cancelled: { by, at: SERVER_TIME, reason } });
// 實例還能不能改（台灣日期 > 今天）
export const runEditable = (run, now) => run.date > twDate(now);

export const runId = (taskId, date) => `${taskId}_${date}`;
export function parseRunId(id) {
  const m = /^([A-Za-z0-9-]{8,64})_(\d{4}-\d{2}-\d{2})$/.exec(String(id || ''));
  return m && validDate(m[2]) ? { taskId: m[1], date: m[2] } : null;
}
export const progressId = (rid, studentId) => `${rid}_${studentId}`;
const runOf = (t, date, dueDate) => ({ id: runId(t.id, date), taskId: t.id, classId: t.classId, date, dueDate, audience: t.audience.slice() });
// 實例文件（不含 id）：audience 照任務（規則比對），建立者、伺服器時間
export const runDoc = (run, by, spec) => ({ taskId: run.taskId, classId: run.classId, date: run.date, dueDate: run.dueDate, audience: run.audience.slice(), createdBy: by, createdAt: SERVER_TIME, spec });

// 這段日期（台灣日期，含頭尾）裡有的實例
export function runsInRange(t, from, to) {
  if (t.repeat === 'once') return t.startDate <= to && t.dueDate >= from ? [runOf(t, t.startDate, t.dueDate)] : [];
  const out = [], a = from > t.startDate ? from : t.startDate, b = to < t.dueDate ? to : t.dueDate;
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(runOf(t, d, d));
  return out;
}

export const forStudent = (audience, studentId) => Array.isArray(audience) && (audience.includes('*') || audience.includes(studentId));
export const taskApplies = (t, studentId, classId) => t.classId === classId && forStudent(t.audience, studentId);

// 學生今天（台灣日期）的任務實例：每日任務是今天那一個；單次任務在開始日到截止日之間都算今天的
export function todayRuns(tasks, { studentId, classId, now }) {
  const today = twDate(now);
  return tasks.filter(t => taskApplies(t, studentId, classId)).flatMap(t => runsInRange(t, today, today));
}

// 畫面、老師端看的狀態：done＝任務全部完成（不要求訂正，或錯題都訂正了）；測驗完成但還沒訂正完＝needsCorrection（過了截止也是）；
//   沒完成而且過了截止＝overdue。逾期補完另外看 late。
export function runStatus(run, progress, now) {
  if (progress?.status === 'done') return progress.fullyDone === false ? 'needsCorrection' : 'done';
  if (now >= twDayEndMs(run.dueDate)) return 'overdue';
  return progress?.status === 'inProgress' ? 'inProgress' : 'notStarted';
}

// 逾期沒完成的實例（開始日到昨天；progress＝{progressId: 進度}）
export function overdueRuns(tasks, progress, { studentId, classId, now }) {
  const yesterday = addDays(twDate(now), -1);
  return tasks.filter(t => taskApplies(t, studentId, classId)).flatMap(t => runsInRange(t, t.startDate, yesterday))
    .filter(r => now >= twDayEndMs(r.dueDate) && runStatus(r, progress[progressId(r.id, studentId)], now) === 'overdue');
}

const WID = /^[A-Za-z0-9_-]{1,128}$/;
const wordIdList = (v, max) => Array.isArray(v) && v.length <= max && v.every(x => typeof x === 'string' && WID.test(x)) && new Set(v).size === v.length;
export function taskEventProblems(e) {
  if (!e || !['start', 'complete', 'correct'].includes(e.type)) return 'type 只能是 start、complete 或 correct';
  if (e.type === 'complete') {
    if (!Number.isInteger(e.firstTryRate) || e.firstTryRate < 0 || e.firstTryRate > 100) return 'firstTryRate 要是 0～100 的整數（首次答對率 %）';
    if (!wordIdList(e.wrongIds, MAX_WRONG)) return `wrongIds 要是 0～${MAX_WRONG} 個不重複的單字 ID`;
  }
  if (e.type === 'correct' && (!wordIdList(e.ids, MAX_WRONG) || !e.ids.length)) return `ids（訂正過的字）要是 1～${MAX_WRONG} 個不重複的單字 ID`;
  return '';
}

// 學生進度的合併（資料層在 transaction 裡讀最新的一份再算）。at＝這一次的時間（只用來判斷能不能做、late；寫進去的時間是 SERVER_TIME）。
//   start：第一次開始記 startedAt；complete：第一次完成記 completedAt、firstTryRate、wrongIds、late；已完成就不動（不能改 firstTryRate）；
//   correct：完成以後記訂正過的字（只能是錯題裡的字，只增不減）。
// 回傳 {applied, reason?, progress（畫面用，時間是毫秒）, write?: {op:'set'|'update', data}}——write 的形狀照規則：
//   沒有紀錄時整份 set；之後只 update 變的欄位（startedAt、completedAt 規則要和原本的一樣，不能重寫）。
//   platform-14：批改照實例的 spec——taskVersion＝spec.taskVersion；錯題要在 spec.wordIds 裡（not-in-run）；passed＝首次答對率 ≥ spec 的門檻；
//   fullyDone＝不要求訂正，或錯題都訂正了（「測驗完成」≠「任務全部完成」）；fullyDoneAt 是變成 true 那一次的伺服器時間；
//   訂正只能是原錯題（not-wrong），只在後面加。取消的實例不能寫（cancelled）。
export function mergeTaskProgress(prev, event, { run, studentId, at }) {
  const problem = taskEventProblems(event);
  if (problem) return { applied: false, reason: 'bad-event', problem, progress: prev };
  if (run.cancelled) return { applied: false, reason: 'cancelled', progress: prev };
  if (!run.spec) return { applied: false, reason: 'no-spec', progress: prev };
  if (twDate(at) < run.date) return { applied: false, reason: 'not-open', progress: prev };
  const spec = run.spec;
  const base = { runId: run.id, taskId: run.taskId, classId: run.classId, studentId, taskVersion: spec.taskVersion };
  const fully = (wrongIds, corrected) => !spec.requireCorrection || wrongIds.every(id => corrected.includes(id));
  if (event.type === 'correct') {
    if (prev?.status !== 'done') return { applied: false, reason: 'not-done', progress: prev };
    const wrong = new Set(prev.wrongIds || []), had = prev.corrected || [];
    if (event.ids.some(id => !wrong.has(id))) return { applied: false, reason: 'not-wrong', progress: prev };
    const corrected = [...had, ...event.ids.filter(id => !had.includes(id))];
    if (corrected.length === had.length) return { applied: false, reason: 'nothing', progress: prev };
    const nowFully = fully(prev.wrongIds || [], corrected), becomes = nowFully && prev.fullyDone !== true;
    const data = { corrected, ...(becomes ? { fullyDone: true, fullyDoneAt: SERVER_TIME } : {}), updatedAt: SERVER_TIME };
    return { applied: true, progress: { ...prev, corrected, ...(becomes ? { fullyDone: true, fullyDoneAt: at } : {}), updatedAt: at }, write: { op: 'update', data } };
  }
  if (prev?.status === 'done') return { applied: false, reason: 'done', progress: prev };
  const started = prev?.status === 'inProgress';
  if (event.type === 'start') {
    if (started) return { applied: false, reason: 'started', progress: prev };
    return { applied: true, progress: { ...base, status: 'inProgress', startedAt: at, updatedAt: at },
      write: { op: prev ? 'update' : 'set', data: { ...(prev ? {} : base), status: 'inProgress', startedAt: SERVER_TIME, updatedAt: SERVER_TIME } } };
  }
  // needAllRequired：活動順序與數量照凍結的實例；不能以少做一站的結果提交。
  // 這仍然是客戶端成果，伺服器批改前只能驗證結構，不能證明真實作答。
  const activities = event.completedActivities;
  if ((spec.pass.needAllRequired === true || activities !== undefined) &&
      (!Array.isArray(activities) || activities.length !== spec.activities.length ||
       !activities.every((a, i) => a && Object.keys(a).length === 2 && a.id === spec.activities[i].id && a.count === spec.activities[i].count))) {
    return { applied: false, reason: 'activities-incomplete', progress: prev };
  }
  if (event.wrongIds.some(id => !spec.wordIds.includes(id))) return { applied: false, reason: 'not-in-run', progress: prev };
  const f = fully(event.wrongIds, []);
  const result = { ...(activities !== undefined ? { completedActivities: activities.map(a => ({ id: a.id, count: a.count })) } : {}), firstTryRate: event.firstTryRate, wrongIds: event.wrongIds.slice(), late: at >= twDayEndMs(run.dueDate), passed: event.firstTryRate >= spec.pass.minAccuracy, fullyDone: f };
  const progress = { ...base, status: 'done', startedAt: started ? prev.startedAt : at, completedAt: at, ...result, ...(f ? { fullyDoneAt: at } : {}), updatedAt: at };
  const doneAt = f ? { fullyDoneAt: SERVER_TIME } : {};
  if (started) return { applied: true, progress, write: { op: 'update', data: { status: 'done', completedAt: SERVER_TIME, ...result, ...doneAt, updatedAt: SERVER_TIME } } };
  return { applied: true, progress, write: { op: prev ? 'update' : 'set', data: { ...(prev ? {} : base), status: 'done', startedAt: SERVER_TIME, completedAt: SERVER_TIME, ...result, ...doneAt, updatedAt: SERVER_TIME } } };
}
// 讀回來的進度文件 → 畫面用（加上 date：從實例 ID 拆出來，不另外存）
export const progressView = p => (p ? { ...p, date: parseRunId(p.runId)?.date || null } : null);
