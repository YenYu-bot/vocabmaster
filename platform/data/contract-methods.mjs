// 資料契約（platform-12）的資料層方法：老師任務（vm_tasks、vm_task_runs、vm_task_progress）、每課獎勵（vm_reward_settings、vm_reward_ledger）。
// 合成資料層（data/synthetic.mjs）和正式資料層（data/firestore/contract.mjs，只在 Emulator、預設不開）都用這一份，只換 store：
//   store.get(集合, ID) → 資料或 null
//   store.list(集合, 欄位, 值) → [資料]（欄位＝值的那幾份）
//   store.tx(async t => …)：t.get(集合, ID)、t.set(集合, ID, 資料)、t.update(集合, ID, 部分欄位)；先讀完再寫，衝突時整個重跑（正式版是 runTransaction）
// 每一次讀寫先檢查現在登入的人（features/access.mjs）。這只是資料層自己的檢查；正式版要由 Firestore 規則擋（bhcs-system 另開 PR），
//   規則擋不住的（偽造的答對率、時間）要等伺服器批改（docs/platform-data-contract.md）。
import { AccessError, requireClass, isStaff } from '../features/access.mjs';
import { taskProblems, runsInRange, todayRuns, overdueRuns, runStatus, mergeTaskProgress, progressId, parseRunId, taskApplies, twDate, addDays, newTaskId } from '../features/contract/tasks.mjs';
import { nextRewardSetting, rewardSettingId, decideClaim, decideConfirm, confirmedTotalPatch, lessonRewardSummary, allConditionIds, ledgerId, idPartsOk } from '../features/contract/rewards.mjs';

const bad = (msg, reason) => Object.assign(new AccessError(msg, { code: 'invalid-argument', reason }));
const notFound = (msg, reason) => new AccessError(msg, { code: 'not-found', reason });
const MAX_RUN_DAYS = 62;

export function contractMethods({ store, getActor, now, classStudents }) {
  const actor = () => { const a = getActor(); if (!a) throw new AccessError('還沒登入', { code: 'unauthenticated', reason: 'signed-out' }); return a; };
  // 學生本人、而且在這一班
  const studentIn = (a, studentId, classId) => {
    if (a.role !== 'student' || a.id !== studentId) throw new AccessError('只能讀寫自己的任務和獎勵', { reason: 'not-self' });
    if (!(a.classes || []).includes(classId)) throw new AccessError('不在這一班', { reason: 'other-class' });
  };
  // 這一班的老師、主管，或這一班的學生（學生只看得到派給自己的）
  const memberOf = (a, classId) => { if (isStaff(a)) { requireClass(a, classId); return 'staff'; } if (!(a.classes || []).includes(classId)) throw new AccessError('不在這一班', { reason: 'other-class' }); return 'student'; };

  async function writeRuns(t, task, from, to) {
    const runs = runsInRange(task, from, to), made = [];
    const have = await Promise.all(runs.map(r => t.get('vm_task_runs', r.id)));
    runs.forEach((r, i) => { if (!have[i]) { t.set('vm_task_runs', r.id, { ...r, createdAt: now() }); made.push(r.id); } });
    return made;
  }

  return {
    // ── 老師任務 ──
    // 新增或修改任務設定（該班老師、主管）。新增時先建開始日起 31 天內的實例；之後用 ensureTaskRuns 補。
    async saveTask(input) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能派任務', { reason: 'not-staff' });
      const task = { ...input, id: input.id || newTaskId() };
      const p = taskProblems(task);
      if (p.length) throw bad(p[0], 'bad-task');
      requireClass(a, task.classId);
      return store.tx(async t => {
        const old = await t.get('vm_tasks', task.id);
        if (old && old.classId !== task.classId) throw new AccessError('任務不能換班', { reason: 'other-class' });
        if (old) requireClass(a, old.classId);
        const doc = { ...task, createdBy: old ? old.createdBy : a.id, createdAt: old ? old.createdAt : now(), updatedBy: a.id, updatedAt: now() };
        const end = addDays(task.startDate, 30) < task.dueDate ? addDays(task.startDate, 30) : task.dueDate;
        const runs = await writeRuns(t, task, task.startDate, end);
        t.set('vm_tasks', task.id, doc);
        return { task: doc, runs };
      });
    },
    // 補建實例（該班老師、主管；一次最多 62 天；已經有的不動）
    async ensureTaskRuns(taskId, from, to) {
      const a = actor();
      if (!(from <= to) || (Date.parse(to) - Date.parse(from)) / 86400000 >= MAX_RUN_DAYS) throw bad(`一次最多補 ${MAX_RUN_DAYS} 天`, 'bad-range');
      return store.tx(async t => {
        const task = await t.get('vm_tasks', taskId);
        if (!task) throw notFound('沒有這個任務', 'no-task');
        requireClass(a, task.classId);
        return writeRuns(t, task, from, to);
      });
    },
    // 這一班的任務：老師、主管看全部；學生只看派給自己的
    async listTasks(classId) {
      const a = actor(), who = memberOf(a, classId);
      const ts = await store.list('vm_tasks', 'classId', classId);
      return who === 'staff' ? ts : ts.filter(t => taskApplies(t, a.id, classId));
    },
    // 學生自己：今天的任務實例（台灣日期）和逾期沒完成的，帶狀態
    async myTaskRuns(studentId, classId) {
      const a = actor(); studentIn(a, studentId, classId);
      const at = now(), ts = (await store.list('vm_tasks', 'classId', classId)).filter(t => taskApplies(t, studentId, classId));
      const mine = await store.list('vm_task_progress', 'studentId', studentId), prog = Object.fromEntries(mine.map(p => [progressId(p.runId, studentId), p]));
      const row = r => ({ run: r, progress: prog[progressId(r.id, studentId)] || null, status: runStatus(r, prog[progressId(r.id, studentId)], at) });
      return { today: twDate(at), runs: todayRuns(ts, { studentId, classId, now: at }).map(row), overdue: overdueRuns(ts, prog, { studentId, classId, now: at }).map(row) };
    },
    // 學生提交進度：{type:'start'} 或 {type:'complete', firstTryRate, wrongIds}；逾期補做記在原日期的實例（late＝true）。已完成就不動。
    async commitTaskProgress(rid, studentId, event) {
      const a = actor(), parsed = parseRunId(rid);
      if (!parsed) throw bad('任務實例 ID 不對', 'bad-run');
      return store.tx(async t => {
        const run = await t.get('vm_task_runs', rid), task = await t.get('vm_tasks', parsed.taskId);
        if (!run || !task) throw notFound('這個任務實例還沒建立（老師端建）', 'no-run');
        studentIn(a, studentId, task.classId);
        if (!taskApplies(task, studentId, task.classId)) throw new AccessError('這個任務沒有派給你', { reason: 'not-assigned' });
        const pid = progressId(rid, studentId), prev = await t.get('vm_task_progress', pid);
        const r = mergeTaskProgress(prev, event, { run, studentId, at: now() });
        if (r.reason === 'bad-event') throw bad(r.problem, 'bad-event');
        if (r.applied) t.set('vm_task_progress', pid, r.progress);
        return r;
      });
    },
    // 老師端：一個實例全班（或指定學生）的進度——未開始、進行中、已完成、逾期，完成時間、首次答對率、錯題
    async listRunProgress(rid) {
      const a = actor(), parsed = parseRunId(rid);
      if (!parsed) throw bad('任務實例 ID 不對', 'bad-run');
      const task = await store.get('vm_tasks', parsed.taskId), run = await store.get('vm_task_runs', rid);
      if (!task || !run) throw notFound('沒有這個任務實例', 'no-run');
      requireClass(a, task.classId);
      const ps = await store.list('vm_task_progress', 'runId', rid), by = Object.fromEntries(ps.map(p => [p.studentId, p])), at = now();
      const ids = Array.isArray(task.studentIds) ? task.studentIds : (await classStudents(task.classId)).map(s => s.id);
      return ids.map(id => ({ studentId: id, status: runStatus(run, by[id], at), late: !!by[id]?.late, completedAt: by[id]?.completedAt ?? null, firstTryRate: by[id]?.firstTryRate ?? null, wrongIds: by[id]?.wrongIds || [] }));
    },

    // ── 每課獎勵 ──
    // 老師設定（該班老師、主管）：改設定＝新版本，舊版保留；已經領的金額不改、不回扣
    async saveRewardSetting(classId, lessonId, setting) {
      const a = actor(); requireClass(a, classId);
      if (!idPartsOk(classId, lessonId)) throw bad('班級、課的 ID 不能有 _ 或 /', 'bad-id');
      return store.tx(async t => {
        const prev = await t.get('vm_reward_settings', rewardSettingId(classId, lessonId));
        let r;
        try { r = nextRewardSetting(prev, setting, { classId, lessonId, by: a.id, at: now() }); } catch (e) { throw bad(e.message, 'bad-setting'); }
        if (r.changed) t.set('vm_reward_settings', rewardSettingId(classId, lessonId), r.doc);
        return r;
      });
    },
    async getRewardSetting(classId, lessonId) {
      memberOf(actor(), classId);
      return store.get('vm_reward_settings', rewardSettingId(classId, lessonId));
    },
    // 學生領：第一次達成建一筆待確認（同一個條件只能一次、不超過上限）；任務的成果不能領自主練習的獎勵
    async claimReward(claim) {
      const a = actor(); studentIn(a, claim?.studentId, claim?.classId);
      return store.tx(async t => {
        const setting = await t.get('vm_reward_settings', rewardSettingId(claim.classId, claim.lessonId));
        const conds = allConditionIds(setting);
        if (!conds.includes(claim.conditionId)) conds.push(claim.conditionId);
        const got = await Promise.all(conds.map(c => t.get('vm_reward_ledger', ledgerId(claim.studentId, claim.classId, claim.lessonId, c))));
        const run = claim.source?.runId ? parseRunId(claim.source.runId) : null;
        const task = run ? await t.get('vm_tasks', run.taskId) : null;
        const d = decideClaim({ setting, entries: got.filter(Boolean), claim, task: task && task.classId === claim.classId && taskApplies(task, claim.studentId, claim.classId) ? task : null, at: now() });
        if (d.ok) t.set('vm_reward_ledger', d.entry.id, d.entry);
        return d;
      });
    },
    // 老師確認（該班老師、主管）：一筆只能一次；同一個 transaction 把金額加到學生的 reward_total（不動 score、point_ops）
    async confirmReward(id) {
      const a = actor();
      return store.tx(async t => {
        const e = await t.get('vm_reward_ledger', id);
        if (!e) throw notFound('沒有這一筆', 'no-entry');
        requireClass(a, e.classId);
        const d = decideConfirm(e, { by: a.id, at: now() });
        if (!d.ok) return d;
        const user = await t.get('vm_users', e.studentId);
        t.set('vm_reward_ledger', id, d.entry);
        t.update('vm_users', e.studentId, confirmedTotalPatch(user, d.entry));
        return d;
      });
    },
    // 帳本：老師、主管看這一班（可以只看一課）；學生只看自己的
    async listRewardLedger(classId, { lessonId = null, studentId = null } = {}) {
      const a = actor(), who = memberOf(a, classId);
      if (who === 'student' && studentId !== a.id) throw new AccessError('只能看自己的獎勵', { reason: 'not-self' });
      const es = (await store.list('vm_reward_ledger', 'classId', classId)).filter(e => (!lessonId || e.lessonId === lessonId) && (!studentId || e.studentId === studentId));
      return es.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
    },
    // 學生畫面：本課可得、已得、待確認、剩餘
    async lessonRewards(studentId, classId, lessonId) {
      const a = actor(); studentIn(a, studentId, classId);
      const setting = await store.get('vm_reward_settings', rewardSettingId(classId, lessonId));
      const es = (await store.list('vm_reward_ledger', 'studentId', studentId)).filter(e => e.classId === classId && e.lessonId === lessonId);
      return lessonRewardSummary(setting, es);
    },
  };
}
export const CONTRACT_METHODS = Object.freeze(['saveTask', 'ensureTaskRuns', 'listTasks', 'myTaskRuns', 'commitTaskProgress', 'listRunProgress',
  'saveRewardSetting', 'getRewardSetting', 'claimReward', 'confirmReward', 'listRewardLedger', 'lessonRewards']);
