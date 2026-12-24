// 資料契約（platform-12）：每課自主練習獎勵（YenYu 12/24 規格 6＋修正：先待確認、老師確認才算正式英文積分、獨立帳本、存設定版本和實發金額）。純函式。
//   vm_reward_settings/{classId}_{lessonId}   一班一課一份：enabled、cap（每課最多幾點）、conditions[{id,label,amount,minFirstTryRate}]、version；
//                                             改設定＝version＋1，舊版放在 versions[舊版本]（保留，不刪）
//   vm_reward_ledger/{studentId}_{classId}_{lessonId}_{conditionId}  只能新增的帳本：一個學生一班一課一個條件最多一筆（鍵本身擋重複領）
//                                             pending（學生建，一次）→ confirmed（該班老師或主管確認，一次）；amount、settingVersion 領的時候就定了，之後不改
//   vm_users/{studentId}.reward_total         學生文件只留已確認的累計值（確認那一次同一個 transaction 加上去）；不寫 point_ops、不動 score
//   沒有扣點、刪帳本的動作（不回扣）。任務的成果（source.runId 有值）不能領自主練習（kind＝self）的獎勵；kind＝task 要那個任務有計獎勵。

const PART = /^[^_/]{1,64}$/;
const COND = /^[a-z0-9-]{1,32}$/;
export const rewardSettingId = (classId, lessonId) => `${classId}_${lessonId}`;
export const ledgerId = (studentId, classId, lessonId, conditionId) => `${studentId}_${classId}_${lessonId}_${conditionId}`;
export const idPartsOk = (...parts) => parts.every(p => typeof p === 'string' && PART.test(p));

export function rewardSettingProblems(s) {
  const out = [];
  if (!s || typeof s !== 'object') return ['設定要是物件'];
  if (typeof s.enabled !== 'boolean') out.push('enabled（是否啟用）要是 true／false');
  if (!Number.isInteger(s.cap) || s.cap < 0 || s.cap > 1000) out.push('cap（每課上限）要是 0～1000 的整數');
  if (!Array.isArray(s.conditions) || !s.conditions.length || s.conditions.length > 10) out.push('conditions（達成條件）要有 1～10 個');
  else {
    if (new Set(s.conditions.map(c => c?.id)).size !== s.conditions.length) out.push('條件 ID 不能重複');
    for (const c of s.conditions) {
      if (!c || !COND.test(c.id || '')) out.push('條件 ID 要是 1～32 個小寫英數或 -');
      else {
        if (typeof c.label !== 'string' || !c.label.trim() || c.label.length > 40) out.push(`條件 ${c.id}：label 要是 40 字以內`);
        if (!Number.isInteger(c.amount) || c.amount < 1 || c.amount > 1000) out.push(`條件 ${c.id}：amount 要是 1～1000 的整數`);
        if (typeof c.minFirstTryRate !== 'number' || c.minFirstTryRate < 0 || c.minFirstTryRate > 1) out.push(`條件 ${c.id}：minFirstTryRate 要是 0～1`);
      }
    }
  }
  return out;
}

const pick = s => ({ enabled: s.enabled, cap: s.cap, conditions: s.conditions.map(c => ({ id: c.id, label: c.label, amount: c.amount, minFirstTryRate: c.minFirstTryRate })) });
const same = (a, b) => JSON.stringify(pick(a)) === JSON.stringify(pick(b));
// 存設定：第一次＝版本 1；和現在的一樣就不算新版本；不一樣＝版本＋1，舊版放進 versions
export function nextRewardSetting(prev, s, { classId, lessonId, by, at }) {
  const p = rewardSettingProblems(s);
  if (p.length) throw Object.assign(new Error(p[0]), { code: 'invalid-argument', reason: 'bad-setting' });
  if (prev && same(prev, s)) return { changed: false, doc: prev };
  const versions = prev ? { ...(prev.versions || {}), [String(prev.version)]: { ...pick(prev), updatedBy: prev.updatedBy, updatedAt: prev.updatedAt } } : {};
  return { changed: true, doc: { classId, lessonId, version: prev ? prev.version + 1 : 1, ...pick(s), updatedBy: by, updatedAt: at, versions } };
}
export const settingAt = (doc, version) => (!doc ? null : version === doc.version ? pick(doc) : doc.versions?.[String(version)] ? pick(doc.versions[String(version)]) : null);
// 所有版本出現過的條件 ID（資料層要讀哪幾筆帳本，用這個）
export const allConditionIds = doc => (!doc ? [] : [...new Set([doc, ...Object.values(doc.versions || {})].flatMap(v => (v.conditions || []).map(c => c.id)))]);

export function rewardClaimProblems(c) {
  if (!c || !idPartsOk(c.studentId, c.classId, c.lessonId) || !COND.test(c.conditionId || '')) return '學號、班級、課要是不含 _ 和 / 的文字，條件 ID 要是小寫英數';
  if (typeof c.firstTryRate !== 'number' || !(c.firstTryRate >= 0 && c.firstTryRate <= 1)) return 'firstTryRate 要是 0～1';
  if (!c.source || !['self', 'task'].includes(c.source.kind)) return 'source.kind 只能是 self（自主練習）或 task（任務）';
  if (c.source.runId !== undefined && typeof c.source.runId !== 'string') return 'source.runId 要是任務實例 ID';
  if (typeof c.resultId !== 'string' || !c.resultId || c.resultId.length > 64) return 'resultId（這一次的成果 ID）要有';
  return '';
}

const sum = es => es.reduce((a, e) => a + (Number(e.amount) || 0), 0);
// 學生領獎勵：setting＝這一班這一課的設定文件；entries＝這個學生這一班這一課已經有的帳本；task＝source 是任務時那個任務的設定
export function decideClaim({ setting, entries = [], claim, task = null, at }) {
  const problem = rewardClaimProblems(claim);
  if (problem) return { ok: false, reason: 'bad-claim', problem };
  if (!setting) return { ok: false, reason: 'no-setting' };
  if (setting.classId !== claim.classId || setting.lessonId !== claim.lessonId) return { ok: false, reason: 'bad-claim', problem: '設定不是這一班這一課的' };
  if (!setting.enabled) return { ok: false, reason: 'disabled' };
  if (claim.source.kind === 'self' && claim.source.runId) return { ok: false, reason: 'task-result' };
  const cond = setting.conditions.find(c => c.id === claim.conditionId);
  if (!cond) return { ok: false, reason: 'no-condition' };
  if (claim.source.kind === 'task' && (!task || task.reward !== true || !String(claim.source.runId || '').startsWith(task.id + '_'))) return { ok: false, reason: 'task-no-reward' };
  const id = ledgerId(claim.studentId, claim.classId, claim.lessonId, claim.conditionId);
  if (entries.some(e => e.id === id)) return { ok: false, reason: 'duplicate' };
  if (claim.firstTryRate < cond.minFirstTryRate) return { ok: false, reason: 'not-met' };
  const left = setting.cap - sum(entries);
  if (left <= 0) return { ok: false, reason: 'cap' };
  return { ok: true, entry: { id, studentId: claim.studentId, classId: claim.classId, lessonId: claim.lessonId, conditionId: claim.conditionId, status: 'pending',
    amount: Math.min(cond.amount, left), settingVersion: setting.version, source: { kind: claim.source.kind, ...(claim.source.runId ? { runId: claim.source.runId } : {}) }, resultId: claim.resultId, createdAt: at } };
}

// 老師確認：只能一次，金額照帳本（領的時候定的），不重算
export function decideConfirm(entry, { by, at }) {
  if (!entry) return { ok: false, reason: 'not-found' };
  if (entry.status === 'confirmed') return { ok: false, reason: 'already-confirmed' };
  if (entry.status !== 'pending') return { ok: false, reason: 'bad-status' };
  return { ok: true, entry: { ...entry, status: 'confirmed', confirmedBy: by, confirmedAt: at } };
}
// 確認那一次學生文件要改的欄位（同一個 transaction）：只加 reward_total
export const confirmedTotalPatch = (user, entry) => ({ reward_total: (Number(user?.reward_total) || 0) + entry.amount });

// 畫面用：本課可得（上限）、已得（已確認）、待確認、剩餘
export function lessonRewardSummary(setting, entries = []) {
  if (!setting) return { enabled: false, cap: 0, earned: 0, pending: 0, remaining: 0 };
  const earned = sum(entries.filter(e => e.status === 'confirmed')), pending = sum(entries.filter(e => e.status === 'pending'));
  return { enabled: !!setting.enabled, cap: setting.cap, earned, pending, remaining: Math.max(0, setting.cap - earned - pending) };
}
