// 資料契約：每課自主練習獎勵（YenYu 12/24 規格 6＋修正：先待確認、老師確認才算正式英文積分、獨立帳本、存設定版本和實發金額）。純函式。
// platform-13：欄位照 bhcs-system 的 Firestore 規則（vm_reward_settings、vm_reward_ledger、vm_reward_totals）。
//   vm_reward_settings/{classId}_{lessonId}       一班一課的現行設定：version、enabled、cap（每課最多幾點）、
//                                                 conditions{條件ID: {points, rule（說明）, minAccuracy（首次答對率 %）}}（1～5 個）、updatedBy、updatedAt
//   vm_reward_settings/{classId}_{lessonId}_v{n}  第 n 版的凍結副本：和現行版本同一批寫、內容一模一樣，之後誰都不能改、不能刪（帳本照版本號查上限）
//   vm_reward_ledger/{studentId}_{classId}_{lessonId}_{conditionId}  只能新增的帳本：一個學生一班一課一個條件最多一筆（鍵本身擋重複領）
//                                                 pending（學生建，一次）→ confirmed（該班老師或主管確認，一次）；amount＝那一版這個條件的 points、settingsVersion，之後不改
//                                                 source＝practice（自主練習，sourceRef＝'practice'）或 task（sourceRef＝自己完成的任務進度 ID）
//   vm_reward_totals/{studentId}                  已確認的累計（total、byLesson{班_課}）：只跟著確認一起寫，只增不減。學生的學習紀錄 vm_users 完全不動（不寫 point_ops、score）
//   沒有扣點、刪帳本的動作（不回扣）。自主練習和任務共用同一個帳本鍵：同一個條件任務領過，自主練習就不能再領，反過來也一樣。
// platform-14（P0-3、P0-4；docs/platform-data-contract.md §10.3、§10.4）：
//   vm_practice_attempts/{studentId}_{attemptId}  作答證據（學生建一次、不能改）：自主練習領獎勵的 sourceRef＝這一份
//   帳本多 usedRefs（用過的證據）、rejected（駁回：理由、操作者、時間）、駁回後用新證據重送（history 留被駁回的那一次）；確認過的永遠不能再領
//   確認同一個 transaction 寫：帳本、這一班的明細 vm_reward_totals/{studentId}_{classId}、總覽 vm_reward_totals/{studentId}、排名摘要的 rewardTotal
//   總點數＝舊積分 score（不重算）＋總覽的 total
import { SERVER_TIME, DELETE_FIELD, INCREMENT } from './server-time.mjs';
import { LESSON_ID_RE, parseRunId, progressId, taskApplies } from './tasks.mjs';

const COND = /^[a-z0-9-]{1,32}$/;
const CLASS = /^[^_/]{1,64}$/;
export const MAX_CONDITIONS = 5;
export const rewardSettingId = (classId, lessonId) => `${classId}_${lessonId}`;
export const rewardVersionId = (classId, lessonId, version) => `${classId}_${lessonId}_v${version}`;
export const ledgerId = (studentId, classId, lessonId, conditionId) => `${studentId}_${classId}_${lessonId}_${conditionId}`;
export const lessonKey = (classId, lessonId) => `${classId}_${lessonId}`;
export const classTotalsId = (studentId, classId) => `${studentId}_${classId}`;
export const attemptDocId = (studentId, attemptId) => `${studentId}_${attemptId}`;
export const newAttemptId = (rand = Math.random) => 'a' + Array.from({ length: 23 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(rand() * 36)]).join('');
const ATTEMPT_DOC = /^[^_/]+_a[a-z0-9]{15,31}$/;
const SHORTID = max => new RegExp(`^[A-Za-z0-9-]{1,${max}}$`);
const WORD = /^[A-Za-z0-9_-]{1,128}$/;
// 作答證據的檢查（形狀和規則一樣）
export function attemptProblems(a) {
  if (!a || typeof a !== 'object') return '證據要是物件';
  if (typeof a.studentId !== 'string' || !CLASS.test(a.studentId) || typeof a.classId !== 'string' || !CLASS.test(a.classId)) return '學號、班級不對';
  if (typeof a.courseId !== 'string' || !a.courseId) return '要有課程';
  if (!Array.isArray(a.unitIds) || a.unitIds.length > 20 || !a.unitIds.every(u => typeof u === 'string')) return 'unitIds 要是 0～20 個單元';
  if (!lessonIdOk(a.lessonId)) return '課 ID 不對';
  if (!SHORTID(32).test(a.activityId || '')) return '活動 ID 要是 1～32 個英數或 -';
  if (!Number.isInteger(a.questionCount) || a.questionCount < 1 || a.questionCount > 200) return '題數要是 1～200';
  if (!Number.isInteger(a.firstTryRate) || a.firstTryRate < 0 || a.firstTryRate > 100) return '首次答對率要是 0～100 的整數';
  if (!Array.isArray(a.wrongIds) || a.wrongIds.length > 50 || a.wrongIds.length > a.questionCount || !a.wrongIds.every(x => typeof x === 'string' && WORD.test(x)) || new Set(a.wrongIds).size !== a.wrongIds.length) return '錯題要是 0～50 個不重複的單字 ID，不超過題數';
  if (a.durationSec !== undefined && (!Number.isInteger(a.durationSec) || a.durationSec < 0 || a.durationSec > 86400)) return '作答秒數要是 0～86400';
  return '';
}
export const attemptDoc = a => ({ studentId: a.studentId, classId: a.classId, courseId: a.courseId, unitIds: a.unitIds.slice(), lessonId: a.lessonId, activityId: a.activityId,
  questionCount: a.questionCount, firstTryRate: a.firstTryRate, wrongIds: a.wrongIds.slice(), ...(a.durationSec !== undefined ? { durationSec: a.durationSec } : {}), submittedAt: SERVER_TIME });
// 班級 ID 不能有 _ 和 /；課 ID 照規則是 1～64 個英數或 -，而且不能長得像版本號（v1、v2…）
export const lessonIdOk = id => typeof id === 'string' && LESSON_ID_RE.test(id) && !/^v[0-9]+$/.test(id);
export const idPartsOk = (studentId, classId, lessonId) => [studentId, classId].every(p => typeof p === 'string' && CLASS.test(p)) && lessonIdOk(lessonId);

export function rewardSettingProblems(s) {
  const out = [];
  if (!s || typeof s !== 'object') return ['設定要是物件'];
  if (typeof s.enabled !== 'boolean') out.push('enabled（是否啟用）要是 true／false');
  if (!Number.isInteger(s.cap) || s.cap < 0 || s.cap > 1000) out.push('cap（每課上限）要是 0～1000 的整數');
  const cs = s.conditions;
  if (!cs || typeof cs !== 'object' || Array.isArray(cs) || !Object.keys(cs).length || Object.keys(cs).length > MAX_CONDITIONS) out.push(`conditions（達成條件）要是 {條件ID: {...}}，1～${MAX_CONDITIONS} 個`);
  else for (const [id, c] of Object.entries(cs)) {
    if (!COND.test(id)) { out.push('條件 ID 要是 1～32 個小寫英數或 -'); continue; }
    if (!c || typeof c !== 'object' || Object.keys(c).some(k => !['points', 'rule', 'minAccuracy'].includes(k))) { out.push(`條件 ${id}：只能有 points、rule、minAccuracy`); continue; }
    if (typeof c.rule !== 'string' || !c.rule.trim() || c.rule.length > 60) out.push(`條件 ${id}：rule（說明）要是 60 字以內`);
    if (!Number.isInteger(c.points) || c.points < 1 || c.points > 1000 || (Number.isInteger(s.cap) && c.points > s.cap)) out.push(`條件 ${id}：points 要是 1～上限的整數`);
    if (!Number.isInteger(c.minAccuracy) || c.minAccuracy < 0 || c.minAccuracy > 100) out.push(`條件 ${id}：minAccuracy（首次答對率 %）要是 0～100 的整數`);
  }
  return out;
}

const canon = s => ({ enabled: s.enabled, cap: s.cap, conditions: Object.fromEntries(Object.keys(s.conditions).sort().map(k => [k, { points: s.conditions[k].points, rule: s.conditions[k].rule, minAccuracy: s.conditions[k].minAccuracy }])) });
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
// 存設定：第一次＝版本 1；和現在的一樣就不算新版本；不一樣＝版本＋1。回傳要寫的現行版本和凍結副本（兩份一模一樣，同一批寫）。
export function nextRewardSetting(prev, s, { classId, lessonId, by }) {
  const p = rewardSettingProblems(s);
  if (p.length) throw Object.assign(new Error(p[0]), { code: 'invalid-argument', reason: 'bad-setting' });
  if (prev && same(prev, s)) return { changed: false, doc: prev };
  const version = prev ? prev.version + 1 : 1;
  const doc = { classId, lessonId, version, ...canon(s), updatedBy: by, updatedAt: SERVER_TIME };
  return { changed: true, doc, id: rewardSettingId(classId, lessonId), versionId: rewardVersionId(classId, lessonId, version) };
}

export function rewardClaimProblems(c) {
  if (!c || !idPartsOk(c.studentId, c.classId, c.lessonId) || !COND.test(c.conditionId || '')) return '學號、班級要是不含 _ 和 / 的文字，課 ID 是 1～64 個英數或 -，條件 ID 要是小寫英數';
  if (!['practice', 'task'].includes(c.source)) return 'source 只能是 practice（自主練習）或 task（任務）';
  if (c.source === 'task' && !parseRunId(c.runId)) return '任務的成果要帶 runId（任務實例 ID）';
  if (c.source === 'practice' && c.runId !== undefined) return '';   // decideClaim 回 task-result
  // platform-14：自主練習一定要有作答證據（不再收畫面傳的答對率）
  if (c.source === 'practice' && !(typeof c.attemptId === 'string' && ATTEMPT_DOC.test(c.attemptId))) return '自主練習要帶作答證據（attemptId：先 recordPracticeAttempt）';
  return '';
}

const sum = es => es.reduce((a, e) => a + (Number(e.amount) || 0), 0);
// 學生領獎勵：setting＝這一班這一課的現行設定；entries＝這個學生這一班這一課已經有的帳本（待確認、已確認、駁回都算）；
//   source＝practice 時：attempt＝作答證據（答對率用證據裡存的）；source＝task 時：run＝那個實例、progress＝自己那一份進度
//   （答對率用進度裡存的；獎勵資格看實例的 spec，不看現在的任務）。
// 金額＝這個條件的 points；加上已有的（待確認＋已確認，駁回的不算）會超過上限就不給（reason＝cap）。
// 同一個鍵已經有：pending、confirmed → duplicate；rejected → 用新的證據重送（evidence-used＝這份證據用過了），回傳整份新的帳本（op＝resubmit）。
export function decideClaim({ setting, entries = [], claim, attempt = null, run = null, progress = null }) {
  const problem = rewardClaimProblems(claim);
  if (problem) return { ok: false, reason: 'bad-claim', problem };
  if (claim.source === 'practice' && claim.runId !== undefined) return { ok: false, reason: 'task-result' };
  const id = ledgerId(claim.studentId, claim.classId, claim.lessonId, claim.conditionId);
  const prev = entries.find(e => e.id === id) || null;
  if (prev && prev.status !== 'rejected') return { ok: false, reason: 'duplicate' };
  if (!setting) return { ok: false, reason: 'no-setting' };
  if (setting.classId !== claim.classId || setting.lessonId !== claim.lessonId) return { ok: false, reason: 'bad-claim', problem: '設定不是這一班這一課的' };
  if (!setting.enabled) return { ok: false, reason: 'disabled' };
  const cond = setting.conditions[claim.conditionId];
  if (!cond) return { ok: false, reason: 'no-condition' };
  let accuracy, sourceRef;
  if (claim.source === 'task') {
    sourceRef = progressId(claim.runId, claim.studentId);
    if (!run || !run.spec || run.cancelled || run.spec.reward !== true || run.spec.lessonId !== claim.lessonId || run.spec.rewardVersion !== setting.version || !taskApplies(run, claim.studentId, claim.classId)) return { ok: false, reason: 'task-no-reward' };
    if (!progress || progress.status !== 'done' || progress.studentId !== claim.studentId || progress.classId !== claim.classId || progress.runId !== claim.runId) return { ok: false, reason: 'task-not-done' };
    if (progress.passed !== true || progress.fullyDone !== true) return { ok: false, reason: 'task-not-qualified' };
    accuracy = progress.firstTryRate;
  } else {
    sourceRef = claim.attemptId;
    if (!attempt) return { ok: false, reason: 'no-evidence' };
    if (attempt.studentId !== claim.studentId || attempt.classId !== claim.classId || attempt.lessonId !== claim.lessonId) return { ok: false, reason: 'bad-evidence' };
    accuracy = attempt.firstTryRate;
  }
  if (prev && (prev.usedRefs || [prev.sourceRef]).includes(sourceRef)) return { ok: false, reason: 'evidence-used' };
  if (!(accuracy >= cond.minAccuracy)) return { ok: false, reason: 'not-met' };
  if (sum(entries.filter(e => e.status !== 'rejected' && e.id !== id)) + cond.points > setting.cap) return { ok: false, reason: 'cap' };
  const body = { studentId: claim.studentId, classId: claim.classId, lessonId: claim.lessonId, conditionId: claim.conditionId,
    source: claim.source, sourceRef, settingsVersion: setting.version, amount: cond.points, status: 'pending' };
  if (!prev) return { ok: true, id, op: 'create', entry: { ...body, createdAt: SERVER_TIME, usedRefs: [sourceRef] } };
  // 重送：update（建立時間不動），被駁回的那一次搬進 history（rejectedAt 存毫秒：陣列裡不能放伺服器時間；讀回來的時間本來就是毫秒），駁回欄位拿掉
  const history = [...(prev.history || []), { source: prev.source, sourceRef: prev.sourceRef, settingsVersion: prev.settingsVersion, amount: prev.amount,
    rejectedBy: prev.rejectedBy, rejectedAt: prev.rejectedAt, rejectReason: prev.rejectReason }];
  if (history.length > 20) return { ok: false, reason: 'too-many-resubmits' };
  const usedRefs = [...(prev.usedRefs || [prev.sourceRef]), sourceRef];
  return { ok: true, id, op: 'resubmit', entry: { ...body, createdAt: prev.createdAt, usedRefs, history, resubmittedAt: SERVER_TIME },
    patch: { source: body.source, sourceRef, settingsVersion: body.settingsVersion, amount: body.amount, status: 'pending', usedRefs, history, resubmittedAt: SERVER_TIME,
      rejectedBy: DELETE_FIELD, rejectedAt: DELETE_FIELD, rejectReason: DELETE_FIELD } };
}

// 老師駁回：只有待確認的能駁回；理由 1～200 字
export function decideReject(entry, { by, reason }) {
  if (!entry) return { ok: false, reason: 'not-found' };
  if (entry.status !== 'pending') return { ok: false, reason: 'bad-status' };
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 200) return { ok: false, reason: 'bad-reason' };
  return { ok: true, patch: { status: 'rejected', rejectedBy: by, rejectedAt: SERVER_TIME, rejectReason: reason } };
}

// 老師確認：只能一次，金額照帳本（領的時候定的），不重算。versionCap＝那一筆的設定版本的上限；classTotals＝這一班的明細（{studentId}_{classId}）
//   回傳帳本要改的欄位、這一班明細的新文件、總覽要合併的欄位（total 用 INCREMENT，老師讀不到總覽）、排名摘要要改的（有的話）
export function decideConfirm(entry, { id, by, versionCap, classTotals }) {
  if (!entry) return { ok: false, reason: 'not-found' };
  if (entry.status === 'confirmed') return { ok: false, reason: 'already-confirmed' };
  if (entry.status !== 'pending') return { ok: false, reason: 'bad-status' };
  const byLesson = { ...(classTotals?.byLesson || {}) };
  const next = (byLesson[entry.lessonId] || 0) + entry.amount;
  if (!Number.isInteger(versionCap) || next > versionCap) return { ok: false, reason: 'cap' };
  byLesson[entry.lessonId] = next;
  return { ok: true, patch: { status: 'confirmed', confirmedBy: by, confirmedAt: SERVER_TIME },
    classTotals: { studentId: entry.studentId, classId: entry.classId, total: (Number(classTotals?.total) || 0) + entry.amount, byLesson, lastLedgerId: id, updatedAt: SERVER_TIME },
    overview: { studentId: entry.studentId, total: INCREMENT(entry.amount), lastLedgerId: id, updatedAt: SERVER_TIME },
    rank: { rewardTotal: INCREMENT(entry.amount) } };
}

// 畫面用：本課可得（上限）、已得（已確認）、待確認、剩餘
export function lessonRewardSummary(setting, entries = []) {
  if (!setting) return { enabled: false, cap: 0, earned: 0, pending: 0, remaining: 0 };
  const earned = sum(entries.filter(e => e.status === 'confirmed')), pending = sum(entries.filter(e => e.status === 'pending'));   // 駁回的不算
  return { enabled: !!setting.enabled, cap: setting.cap, earned, pending, remaining: Math.max(0, setting.cap - earned - pending) };
}
