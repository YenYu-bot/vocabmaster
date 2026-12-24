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
import { SERVER_TIME } from './server-time.mjs';
import { LESSON_ID_RE, parseRunId, progressId, taskApplies } from './tasks.mjs';

const COND = /^[a-z0-9-]{1,32}$/;
const CLASS = /^[^_/]{1,64}$/;
export const MAX_CONDITIONS = 5;
export const rewardSettingId = (classId, lessonId) => `${classId}_${lessonId}`;
export const rewardVersionId = (classId, lessonId, version) => `${classId}_${lessonId}_v${version}`;
export const ledgerId = (studentId, classId, lessonId, conditionId) => `${studentId}_${classId}_${lessonId}_${conditionId}`;
export const lessonKey = (classId, lessonId) => `${classId}_${lessonId}`;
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
  if (c.source === 'practice' && (!Number.isInteger(c.accuracy) || c.accuracy < 0 || c.accuracy > 100)) return 'accuracy（這一次的首次答對率 %）要是 0～100 的整數';
  return '';
}

const sum = es => es.reduce((a, e) => a + (Number(e.amount) || 0), 0);
// 學生領獎勵：setting＝這一班這一課的現行設定；entries＝這個學生這一班這一課已經有的帳本（待確認、已確認都算）；
//   source＝task 時：task＝那個任務、progress＝那一個實例自己的進度（答對率用進度裡存的 firstTryRate，不用畫面傳的）
// 金額＝這個條件的 points（規則要求一樣）；加上已有的會超過上限就不給（reason＝cap）。
export function decideClaim({ setting, entries = [], claim, task = null, progress = null }) {
  const problem = rewardClaimProblems(claim);
  if (problem) return { ok: false, reason: 'bad-claim', problem };
  if (claim.source === 'practice' && claim.runId !== undefined) return { ok: false, reason: 'task-result' };
  if (!setting) return { ok: false, reason: 'no-setting' };
  if (setting.classId !== claim.classId || setting.lessonId !== claim.lessonId) return { ok: false, reason: 'bad-claim', problem: '設定不是這一班這一課的' };
  if (!setting.enabled) return { ok: false, reason: 'disabled' };
  const cond = setting.conditions[claim.conditionId];
  if (!cond) return { ok: false, reason: 'no-condition' };
  let accuracy = claim.accuracy, sourceRef = 'practice';
  if (claim.source === 'task') {
    const run = parseRunId(claim.runId);
    if (!task || task.id !== run.taskId || task.reward !== true || task.lessonId !== claim.lessonId || !taskApplies(task, claim.studentId, claim.classId)) return { ok: false, reason: 'task-no-reward' };
    sourceRef = progressId(claim.runId, claim.studentId);
    if (!progress || progress.status !== 'done' || progress.studentId !== claim.studentId || progress.classId !== claim.classId || progress.runId !== claim.runId) return { ok: false, reason: 'task-not-done' };
    accuracy = progress.firstTryRate;
  }
  const id = ledgerId(claim.studentId, claim.classId, claim.lessonId, claim.conditionId);
  if (entries.some(e => e.id === id)) return { ok: false, reason: 'duplicate' };
  if (!(accuracy >= cond.minAccuracy)) return { ok: false, reason: 'not-met' };
  if (sum(entries) + cond.points > setting.cap) return { ok: false, reason: 'cap' };
  return { ok: true, id, entry: { studentId: claim.studentId, classId: claim.classId, lessonId: claim.lessonId, conditionId: claim.conditionId,
    source: claim.source, sourceRef, settingsVersion: setting.version, amount: cond.points, status: 'pending', createdAt: SERVER_TIME } };
}

// 老師確認：只能一次，金額照帳本（領的時候定的），不重算。versionCap＝那一筆的設定版本的上限；totals＝學生現在的已確認累計
//   回傳帳本要改的欄位、累計的新文件（同一個 transaction 寫）
export function decideConfirm(entry, { id, by, versionCap, totals }) {
  if (!entry) return { ok: false, reason: 'not-found' };
  if (entry.status === 'confirmed') return { ok: false, reason: 'already-confirmed' };
  if (entry.status !== 'pending') return { ok: false, reason: 'bad-status' };
  const key = lessonKey(entry.classId, entry.lessonId), byLesson = { ...(totals?.byLesson || {}) };
  const next = (byLesson[key] || 0) + entry.amount;
  if (!Number.isInteger(versionCap) || next > versionCap) return { ok: false, reason: 'cap' };
  byLesson[key] = next;
  return { ok: true, patch: { status: 'confirmed', confirmedBy: by, confirmedAt: SERVER_TIME },
    totals: { studentId: entry.studentId, total: (Number(totals?.total) || 0) + entry.amount, byLesson, lastLedgerId: id, updatedAt: SERVER_TIME } };
}

// 畫面用：本課可得（上限）、已得（已確認）、待確認、剩餘
export function lessonRewardSummary(setting, entries = []) {
  if (!setting) return { enabled: false, cap: 0, earned: 0, pending: 0, remaining: 0 };
  const earned = sum(entries.filter(e => e.status === 'confirmed')), pending = sum(entries.filter(e => e.status === 'pending'));
  return { enabled: !!setting.enabled, cap: setting.cap, earned, pending, remaining: Math.max(0, setting.cap - earned - pending) };
}
