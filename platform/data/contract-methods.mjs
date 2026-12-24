// 資料契約的資料層方法：老師任務（vm_tasks、vm_task_runs、vm_task_progress）、每課獎勵（vm_reward_settings、vm_reward_ledger、vm_reward_totals）。
// 合成資料層（data/synthetic.mjs）和正式資料層（data/firestore/contract.mjs，只在 Emulator、預設不開）都用這一份，只換 store：
//   store.get(集合, ID) → 資料或 null（時間是毫秒）
//   store.query(集合, [[欄位, '==' | 'array-contains-any', 值], …]) → [{id, ...資料}]
//   store.tx(async t => …)：t.get(集合, ID)、t.set(集合, ID, 資料)、t.update(集合, ID, 部分欄位)；先讀完再寫，衝突時整個重跑（正式版是 runTransaction）
//   資料裡的 SERVER_TIME、DELETE_FIELD（features/contract/server-time.mjs）由 store 在寫入那一刻換掉。
// platform-13：查詢、寫入的形狀照 bhcs-system 的 Firestore 規則（vm_ 契約段落）——
//   學生查任務一定帶 classId == 班、audience array-contains-any ['*', 學號]；老師查一定帶 classId；學生查進度、帳本一定帶 studentId == 自己。
//   transaction 會先讀「可能還不存在」的文件（實例、進度、設定、帳本），規則對不存在的文件只回答「沒有」（vmNoDoc）。
// 每一次讀寫先檢查現在登入的人（features/access.mjs），畫面才有清楚的原因；真正擋住的是規則。規則擋不住的（偽造的答對率）要等伺服器批改。
import { AccessError, requireClass, isStaff } from '../features/access.mjs';
import { taskProblems, taskWrite, runsInRange, runDoc, todayRuns, overdueRuns, runStatus, mergeTaskProgress, progressId, progressView, parseRunId, taskApplies, twDate, addDays, newTaskId } from '../features/contract/tasks.mjs';
import { nextRewardSetting, rewardSettingId, rewardVersionId, decideClaim, decideConfirm, lessonRewardSummary, ledgerId, idPartsOk, lessonIdOk } from '../features/contract/rewards.mjs';

const bad = (msg, reason) => new AccessError(msg, { code: 'invalid-argument', reason });
const notFound = (msg, reason) => new AccessError(msg, { code: 'not-found', reason });
export const INITIAL_RUN_DAYS = 31, MAX_RUN_DAYS = 62;
const withId = (id, d) => (d ? { id, ...d } : null);

export function contractMethods({ store, getActor, now, classStudents }) {
  const actor = () => { const a = getActor(); if (!a) throw new AccessError('還沒登入', { code: 'unauthenticated', reason: 'signed-out' }); return a; };
  // 學生本人、而且在這一班
  const studentIn = (a, studentId, classId) => {
    if (a.role !== 'student' || a.id !== studentId) throw new AccessError('只能讀寫自己的任務和獎勵', { reason: 'not-self' });
    if (!(a.classes || []).includes(classId)) throw new AccessError('不在這一班', { reason: 'other-class' });
  };
  // 這一班的老師、主管，或這一班的學生（學生只看得到派給自己的）
  const memberOf = (a, classId) => { if (isStaff(a)) { requireClass(a, classId); return 'staff'; } if (!(a.classes || []).includes(classId)) throw new AccessError('不在這一班', { reason: 'other-class' }); return 'student'; };
  // 學生查自己班的任務：規則要求 classId、audience 兩個條件都帶
  const tasksFor = (classId, studentId) => store.query('vm_tasks', [['classId', '==', classId], ['audience', 'array-contains-any', ['*', studentId]]]);

  // 還沒有的實例（transaction 裡先讀，有的不動；規則：實例建了不能改）。Firestore 的 transaction 要先讀完才能寫，所以讀、寫分開。
  async function missingRuns(t, task, from, to, { fresh = false } = {}) {
    const runs = runsInRange(task, from, to);
    const have = fresh ? runs.map(() => null) : await Promise.all(runs.map(r => t.get('vm_task_runs', r.id)));
    return runs.filter((_, i) => !have[i]);
  }
  const writeRuns = (t, runs, by) => runs.map(r => { t.set('vm_task_runs', r.id, runDoc(r, by)); return r.id; });

  return {
    // ── 老師任務 ──
    // 新增或修改任務設定（該班老師、主管）。新增時同一個 transaction 建開始日起 31 天內的實例；之後用 ensureTaskRuns 補。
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
        const end = addDays(task.startDate, INITIAL_RUN_DAYS - 1) < task.dueDate ? addDays(task.startDate, INITIAL_RUN_DAYS - 1) : task.dueDate;
        const todo = await missingRuns(t, task, task.startDate, end, { fresh: !old });
        const w = taskWrite(task, { old, by: a.id });
        t[w.op]('vm_tasks', task.id, w.data);
        return { task: { ...(old || {}), ...task }, runs: writeRuns(t, todo, a.id) };
      });
    },
    // 補建實例（該班老師、主管；一次最多 62 天；已經有的不動）
    async ensureTaskRuns(taskId, from, to) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能建任務實例', { reason: 'not-staff' });
      if (!(from <= to) || (Date.parse(to) - Date.parse(from)) / 86400000 >= MAX_RUN_DAYS) throw bad(`一次最多補 ${MAX_RUN_DAYS} 天`, 'bad-range');
      return store.tx(async t => {
        const task = withId(taskId, await t.get('vm_tasks', taskId));
        if (!task) throw notFound('沒有這個任務', 'no-task');
        requireClass(a, task.classId);
        return writeRuns(t, await missingRuns(t, task, from, to), a.id);
      });
    },
    // 這一班的任務：老師、主管看全部；學生只看派給自己的（查詢本身就只拿得到派給自己的）
    async listTasks(classId) {
      const a = actor(), who = memberOf(a, classId);
      const ts = who === 'staff' ? await store.query('vm_tasks', [['classId', '==', classId]]) : await tasksFor(classId, a.id);
      return who === 'staff' ? ts : ts.filter(t => taskApplies(t, a.id, classId));
    },
    // 學生自己：今天的任務實例（台灣日期）和逾期沒完成的，帶狀態
    async myTaskRuns(studentId, classId) {
      const a = actor(); studentIn(a, studentId, classId);
      const at = now(), ts = (await tasksFor(classId, studentId)).filter(t => taskApplies(t, studentId, classId));
      const mine = await store.query('vm_task_progress', [['studentId', '==', studentId]]), prog = Object.fromEntries(mine.map(p => [p.id, progressView(p)]));
      const row = r => ({ run: r, progress: prog[progressId(r.id, studentId)] || null, status: runStatus(r, prog[progressId(r.id, studentId)], at) });
      return { today: twDate(at), runs: todayRuns(ts, { studentId, classId, now: at }).map(row), overdue: overdueRuns(ts, prog, { studentId, classId, now: at }).map(row) };
    },
    // 學生提交進度：{type:'start'}、{type:'complete', firstTryRate 0～100, wrongIds}、{type:'correct', ids}；逾期補做記在原日期的實例（late＝true）。已完成就不動。
    async commitTaskProgress(rid, studentId, event) {
      const a = actor(), parsed = parseRunId(rid);
      if (!parsed) throw bad('任務實例 ID 不對', 'bad-run');
      if (a.role !== 'student' || a.id !== studentId) throw new AccessError('只能寫自己的任務進度', { reason: 'not-self' });
      return store.tx(async t => {
        const run = withId(rid, await t.get('vm_task_runs', rid));
        if (!run) throw notFound('這個任務實例還沒建立（老師端建）', 'no-run');
        studentIn(a, studentId, run.classId);
        if (!taskApplies(run, studentId, run.classId)) throw new AccessError('這個任務沒有派給你', { reason: 'not-assigned' });
        const pid = progressId(rid, studentId), prev = await t.get('vm_task_progress', pid);
        const r = mergeTaskProgress(prev, event, { run, studentId, at: now() });
        if (r.reason === 'bad-event') throw bad(r.problem, 'bad-event');
        if (r.applied) t[r.write.op]('vm_task_progress', pid, r.write.data);
        return { applied: r.applied, reason: r.reason, progress: progressView(r.progress) };
      });
    },
    // 老師端：一個實例全班（或指定學生）的進度——未開始、進行中、已完成、逾期，完成時間、首次答對率、錯題、訂正
    async listRunProgress(rid) {
      const a = actor(), parsed = parseRunId(rid);
      if (!parsed) throw bad('任務實例 ID 不對', 'bad-run');
      if (!isStaff(a)) throw new AccessError('只有老師和主管能看全班進度', { reason: 'not-staff' });
      const run = withId(rid, await store.get('vm_task_runs', rid));
      if (!run) throw notFound('沒有這個任務實例', 'no-run');
      requireClass(a, run.classId);
      const ps = await store.query('vm_task_progress', [['classId', '==', run.classId], ['runId', '==', rid]]), by = Object.fromEntries(ps.map(p => [p.studentId, p])), at = now();
      const ids = run.audience.includes('*') ? (await classStudents(run.classId)).map(s => s.id) : run.audience;
      return ids.map(id => ({ studentId: id, status: runStatus(run, by[id], at), late: !!by[id]?.late, startedAt: by[id]?.startedAt ?? null, completedAt: by[id]?.completedAt ?? null,
        firstTryRate: by[id]?.firstTryRate ?? null, wrongIds: by[id]?.wrongIds || [], corrected: by[id]?.corrected || [] }));
    },

    // ── 每課獎勵 ──
    // 老師設定（該班老師、主管）：改設定＝新版本＋同一批寫凍結副本 _v{n}；已經領的金額不改、不回扣
    async saveRewardSetting(classId, lessonId, setting) {
      const a = actor(); requireClass(a, classId);
      if (!idPartsOk('x', classId, lessonId)) throw bad('班級 ID 不能有 _ 或 /，課 ID 要是 1～64 個英數或 -（不能是 v＋數字）', 'bad-id');
      return store.tx(async t => {
        const prev = await t.get('vm_reward_settings', rewardSettingId(classId, lessonId));
        let r;
        try { r = nextRewardSetting(prev, setting, { classId, lessonId, by: a.id }); } catch (e) { throw bad(e.message, 'bad-setting'); }
        if (r.changed) { t.set('vm_reward_settings', r.id, r.doc); t.set('vm_reward_settings', r.versionId, r.doc); }
        return { changed: r.changed, version: r.doc.version, doc: r.doc };
      });
    },
    async getRewardSetting(classId, lessonId, version = null) {
      memberOf(actor(), classId);
      if (!lessonIdOk(lessonId)) throw bad('課 ID 不對', 'bad-id');
      return store.get('vm_reward_settings', version ? rewardVersionId(classId, lessonId, version) : rewardSettingId(classId, lessonId));
    },
    // 學生領：第一次達成建一筆待確認（同一個條件只能一次、加起來不超過上限）。
    //   claim＝{studentId, classId, lessonId, conditionId, source:'practice', accuracy} 或 {…, source:'task', runId}（答對率用任務進度裡存的）
    async claimReward(claim) {
      const a = actor(); studentIn(a, claim?.studentId, claim?.classId);
      // 這一課自己已經有哪些條件的帳本（含舊版本才有的條件）：先查，transaction 裡再逐筆讀最新的
      const known = (await store.query('vm_reward_ledger', [['studentId', '==', claim.studentId]])).filter(e => e.classId === claim.classId && e.lessonId === claim.lessonId).map(e => e.conditionId);
      return store.tx(async t => {
        const setting = await t.get('vm_reward_settings', rewardSettingId(claim.classId, claim.lessonId));
        const conds = [...new Set([...known, ...Object.keys(setting?.conditions || {}), claim.conditionId])].filter(c => /^[a-z0-9-]{1,32}$/.test(c));
        const got = await Promise.all(conds.map(async c => withId(ledgerId(claim.studentId, claim.classId, claim.lessonId, c), await t.get('vm_reward_ledger', ledgerId(claim.studentId, claim.classId, claim.lessonId, c)))));
        let task = null, progress = null;
        const run = claim.source === 'task' ? parseRunId(claim.runId) : null;
        if (run) {
          progress = await t.get('vm_task_progress', progressId(claim.runId, claim.studentId));
          task = progress ? withId(run.taskId, await t.get('vm_tasks', run.taskId)) : null;
        }
        const d = decideClaim({ setting, entries: got.filter(Boolean), claim, task, progress });
        if (d.ok) t.set('vm_reward_ledger', d.id, d.entry);
        return d.ok ? { ok: true, id: d.id, entry: { id: d.id, ...d.entry, createdAt: now() } } : d;
      });
    },
    // 老師確認（該班老師、主管）：一筆只能一次；同一個 transaction 加到 vm_reward_totals（不動學習紀錄的 score、point_ops）
    async confirmReward(id) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能確認獎勵', { reason: 'not-staff' });
      return store.tx(async t => {
        const e = await t.get('vm_reward_ledger', id);
        if (!e) throw notFound('沒有這一筆', 'no-entry');
        requireClass(a, e.classId);
        if (e.status !== 'pending') return decideConfirm(e, {});
        const ver = await t.get('vm_reward_settings', rewardVersionId(e.classId, e.lessonId, e.settingsVersion));
        const totals = await t.get('vm_reward_totals', e.studentId);
        const d = decideConfirm(e, { id, by: a.id, versionCap: ver?.cap, totals });
        if (!d.ok) return d;
        t.update('vm_reward_ledger', id, d.patch);
        t.set('vm_reward_totals', e.studentId, d.totals);
        return { ok: true, entry: { id, ...e, status: 'confirmed', confirmedBy: a.id, confirmedAt: now() }, total: d.totals.total };
      });
    },
    // 帳本：老師、主管看這一班（可以只看一課；查詢帶 classId）；學生只看自己的（查詢帶 studentId）
    async listRewardLedger(classId, { lessonId = null, studentId = null } = {}) {
      const a = actor(), who = memberOf(a, classId);
      if (who === 'student' && studentId !== a.id) throw new AccessError('只能看自己的獎勵', { reason: 'not-self' });
      const es = who === 'staff'
        ? await store.query('vm_reward_ledger', [['classId', '==', classId], ...(lessonId ? [['lessonId', '==', lessonId]] : [])])
        : await store.query('vm_reward_ledger', [['studentId', '==', a.id]]);
      return es.filter(e => e.classId === classId && (!lessonId || e.lessonId === lessonId) && (!studentId || e.studentId === studentId)).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
    },
    // 學生畫面：本課可得、已得、待確認、剩餘
    async lessonRewards(studentId, classId, lessonId) {
      const a = actor(); studentIn(a, studentId, classId);
      const setting = await store.get('vm_reward_settings', rewardSettingId(classId, lessonId));
      const es = (await store.query('vm_reward_ledger', [['studentId', '==', studentId]])).filter(e => e.classId === classId && e.lessonId === lessonId);
      return lessonRewardSummary(setting, es);
    },
    // 已確認的累計（學生本人；老師、主管讀自己班的學生，規則另外擋）
    async getRewardTotals(studentId) {
      const a = actor();
      if (!isStaff(a) && a.id !== studentId) throw new AccessError('只能看自己的獎勵', { reason: 'not-self' });
      const d = await store.get('vm_reward_totals', studentId);
      return d ? { total: d.total || 0, byLesson: { ...(d.byLesson || {}) } } : { total: 0, byLesson: {} };
    },
  };
}
export const CONTRACT_METHODS = Object.freeze(['saveTask', 'ensureTaskRuns', 'listTasks', 'myTaskRuns', 'commitTaskProgress', 'listRunProgress',
  'saveRewardSetting', 'getRewardSetting', 'claimReward', 'confirmReward', 'listRewardLedger', 'lessonRewards', 'getRewardTotals']);
