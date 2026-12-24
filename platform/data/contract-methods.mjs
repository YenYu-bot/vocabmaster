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
// platform-14（docs/platform-data-contract.md §10）：
//   P0-1 實例建立時凍結 spec（wordPool(scope) 算這一天的字）；改任務只修訂明天以後的實例；cancelRuns 明寫取消；myTaskRuns 讀實例本身
//   P0-2 進度照實例的 spec 批改、訂正只增不減、fullyDone
//   P0-3 recordPracticeAttempt（作答證據）、claimReward 要證據、rejectReward、駁回後重送、確認要開關、pointsOverview（總點數＝舊積分＋已確認獎勵）
//   P0-4 getRewardTotals(學號, 班級)＝這一班的明細；總覽只有本人、主管
import {isMaterialStamp} from '../features/contract/task-material.mjs';
import { matchesTaskLesson } from '../features/contract/lesson-identity.mjs';
import { AccessError, requireClass, isStaff, isAdmin } from '../features/access.mjs';
import { taskProblems, taskEditProblems, taskWrite, runsInRange, runDoc, runStatus, mergeTaskProgress, progressId, progressView, parseRunId, taskApplies, twDate, addDays, newTaskId,
  specForDay, revisionPatch, cancelPatch, runEditable, twDayEndMs } from '../features/contract/tasks.mjs';
import { nextRewardSetting, rewardSettingId, rewardVersionId, decideClaim, decideConfirm, decideReject, lessonRewardSummary, ledgerId, idPartsOk, lessonIdOk,
  attemptProblems, attemptDoc, attemptDocId, newAttemptId, classTotalsId } from '../features/contract/rewards.mjs';

const bad = (msg, reason) => new AccessError(msg, { code: 'invalid-argument', reason });
const notFound = (msg, reason) => new AccessError(msg, { code: 'not-found', reason });
export const INITIAL_RUN_DAYS = 31, MAX_RUN_DAYS = 62;
const withId = (id, d) => (d ? { id, ...d } : null);

// wordPool(scope)＝這個範圍的題庫（照課程順序的單字 ID，features/contract/tasks.mjs scopePool）；legacyScore(學號)＝舊積分 vm_users.score
export function contractMethods({ store, getActor, now, classStudents, wordPool = async s => (s.type === 'words' ? s.wordIds.slice() : []), legacyScore = async () => 0, materialReader = null, practiceValidator = null, taskValidator = null }) {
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
  const writeRuns = (t, runs, by, task, pool,stamp) => runs.map(r => { t.set('vm_task_runs', r.id, runDoc(r, by, specForDay(task, pool, r.date,stamp))); return r.id; });
  const loadMaterial=async(t,scope,classId)=>materialReader?materialReader(t,scope,classId):{pool:await wordPool(scope,classId),stamp:null};
  async function assertMaterial(t,run){
    if(!materialReader)return;
    if(!isMaterialStamp(run.spec?.materialStamp))throw new AccessError('這項舊任務沒有可驗證的教材版本，請老師重新派發。',{code:'failed-precondition',reason:'material-unverified'});
    const next=await loadMaterial(t,run.spec.scope,run.classId);
    if(next.stamp!==run.spec.materialStamp||!run.spec.wordIds.every(id=>next.pool.includes(id)))throw new AccessError('指派後教材已變更，原作答不會被改寫，請老師重新派發或確認原教材。',{code:'failed-precondition',reason:'material-changed'});
  }
  const by = a => (isAdmin(a) ? 'admin' : a.id);
  // 學生查自己班派給自己的實例（規則：classId＋audience）
  const runsFor = (classId, studentId) => store.query('vm_task_runs', [['classId', '==', classId], ['audience', 'array-contains-any', ['*', studentId]]]);

  const attemptScope = a => ({type:'unit',courseId:a.courseId,unitIds:a.unitIds});
  const attemptIdentityMatches = a => matchesTaskLesson({lessonId:a.lessonId,scope:attemptScope(a)});
  const validateNewUnitAttempt = async a => {
    if(!a.lessonId.startsWith('unit-'))return true;
    if(!await attemptIdentityMatches(a))return false;
    const pool=await wordPool(attemptScope(a),a.classId);
    return pool.length>0 && a.wrongIds.every(id=>pool.includes(id));
  };

  return {
    // ── 老師任務 ──
    // 新增或修改任務設定（該班老師、主管）。新增時同一個 transaction 建開始日起 31 天內的實例（每個實例凍結 spec v1）。
    // platform-14 改任務：version＋1；今天以前的實例一律不動（frozen）；明天以後已經建好的修訂成新版本（revised，留修訂紀錄）、
    //   不在新日期範圍的取消（cancelled）；新範圍裡還沒有的補建（created，用新版本）。
    async saveTask(input) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能派任務', { reason: 'not-staff' });
      const task = { ...input, id: input.id || newTaskId() };
      const p = taskProblems(task);
      if (p.length) throw bad(p[0], 'bad-task');
      requireClass(a, task.classId);
      if(!await matchesTaskLesson(task))throw bad('獎勵課程與單元不符','bad-lesson');
      return store.tx(async t => {
        const {pool,stamp}=await loadMaterial(t,task.scope,task.classId);
        if (!pool.length) throw bad('這個範圍沒有字或教材已失效', 'bad-task');
        if(taskValidator){const errors=await taskValidator(task,pool);if(errors.length)throw bad(errors[0],'bad-task');}
        const old = await t.get('vm_tasks', task.id), at = now(), today = twDate(at);
        if (old && old.classId !== task.classId) throw new AccessError('任務不能換班', { reason: 'other-class' });
        const ep = taskEditProblems(old, task, today);
        if (ep.length) throw bad(ep[0], 'bad-task');
        const rewardSetting = task.reward ? await t.get('vm_reward_settings', rewardSettingId(task.classId, task.lessonId)) : null;
        const rewardVersion = rewardSetting?.enabled === true ? rewardSetting.version : null;
        const w = taskWrite(task, { old, by: by(a), rewardVersion }), next = { ...task, version: w.version, rewardVersion };
        const end = d => (addDays(d, INITIAL_RUN_DAYS - 1) < task.dueDate ? addDays(d, INITIAL_RUN_DAYS - 1) : task.dueDate);
        if (!old) {
          const todo = await missingRuns(t, task, task.startDate, end(task.startDate), { fresh: true });
          t.set('vm_tasks', task.id, w.data);
          return { task: next, version: 1, runs: writeRuns(t, todo, by(a), next, pool,stamp), created: todo.map(r => r.id), revised: [], cancelled: [], frozen: [] };
        }
        // 改任務：看明天以後（舊範圍、新範圍）的日期
        const tomorrow = addDays(today, 1), from = task.startDate > tomorrow ? task.startDate : tomorrow;
        const oldEnd = old.dueDate < addDays(tomorrow, MAX_RUN_DAYS - 1) ? old.dueDate : addDays(tomorrow, MAX_RUN_DAYS - 1);
        const oldFuture = old.repeat === 'once' ? (old.startDate > today ? [old.startDate] : []) : runsInRange({ ...old, id: task.id }, tomorrow, oldEnd).map(r => r.date);
        const newRuns = runsInRange(task, task.startDate, end(task.startDate));
        const dates = [...new Set([...oldFuture, ...newRuns.map(r => r.date)])].sort();
        const have = Object.fromEntries(await Promise.all(dates.map(async d => [d, withId(`${task.id}_${d}`, await t.get('vm_task_runs', `${task.id}_${d}`))])));
        t.update('vm_tasks', task.id, w.data);
        const out = { task: next, version: w.version, runs: [], created: [], revised: [], cancelled: [], frozen: [] };
        const wanted = new Set(newRuns.map(r => r.date));
        for (const d of dates) {
          const run = have[d], rid = `${task.id}_${d}`;
          if (d <= today) { if (run) out.frozen.push(rid); else if (wanted.has(d)) { writeRuns(t, newRuns.filter(r => r.date === d), by(a), next, pool,stamp); out.created.push(rid); } continue; }
          if (!wanted.has(d)) { if (run && !run.cancelled) { t.update('vm_task_runs', rid, cancelPatch(by(a), 'outOfRange')); out.cancelled.push(rid); } continue; }
          if (!run) { writeRuns(t, newRuns.filter(r => r.date === d), by(a), next, pool,stamp); out.created.push(rid); continue; }
          const nr = newRuns.find(r => r.date === d);
          t.update('vm_task_runs', rid, { ...revisionPatch(run, specForDay(next, pool, d,stamp), by(a)), audience: nr.audience, dueDate: nr.dueDate });
          out.revised.push(rid);
        }
        // 今天以前的（還在舊範圍裡的）實例：不動
        out.runs = [...out.created, ...out.revised];
        return out;
      });
    },
    // 明寫取消：只有明天以後（台灣日期）的實例能取消（今天以前的：frozen）
    async cancelRuns(taskId, dates) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能取消任務', { reason: 'not-staff' });
      return store.tx(async t => {
        const task = await t.get('vm_tasks', taskId);
        if (!task) throw notFound('沒有這個任務', 'no-task');
        requireClass(a, task.classId);
        const runs = await Promise.all(dates.map(async d => withId(`${taskId}_${d}`, await t.get('vm_task_runs', `${taskId}_${d}`))));
        const at = now();
        for (const r of runs) {
          if (!r) throw notFound('沒有這個實例', 'no-run');
          if (!runEditable(r, at)) throw new AccessError('今天以前的實例不能取消（已經可以作答）', { code: 'failed-precondition', reason: 'frozen' });
        }
        const out = [];
        for (const r of runs) if (!r.cancelled) { t.update('vm_task_runs', r.id, cancelPatch(by(a), 'teacher')); out.push(r.id); }
        return out;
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
        const missing = await missingRuns(t, task, from, to);
        if (!missing.length) return []; // 已凍結歷史不依賴現在教材是否仍分派。
        if(!await matchesTaskLesson(task))throw bad('獎勵課程與單元不符','bad-lesson');
        const {pool,stamp}=await loadMaterial(t,task.scope,task.classId);
        if (!pool.length) throw bad('這個範圍沒有字', 'bad-task');
        if(taskValidator){const errors=await taskValidator(task,pool);if(errors.length)throw bad(errors[0],'bad-task');}
        return writeRuns(t, missing, by(a), task, pool,stamp);
      });
    },
    // 這一班的任務：老師、主管看全部；學生只看派給自己的（查詢本身就只拿得到派給自己的）
    async listTasks(classId) {
      const a = actor(), who = memberOf(a, classId);
      const ts = who === 'staff' ? await store.query('vm_tasks', [['classId', '==', classId]]) : await tasksFor(classId, a.id);
      return who === 'staff' ? ts : ts.filter(t => taskApplies(t, a.id, classId));
    },
    // 老師看到實際已生成的實例（含撤銷、歷史），不能重新從可能已改的任務設定推算。
    async listClassTaskRuns(classId) {
      const a = actor(); requireClass(a, classId);
      return (await store.query('vm_task_runs', [['classId','==',classId]])).sort((x,y)=>y.date.localeCompare(x.date)||x.id.localeCompare(y.id));
    },
    // 學生自己：今天的任務實例（台灣日期）和逾期沒完成的，帶狀態
    // platform-14：讀實例本身（每個實例帶著建立那一版的 spec），不從任務設定推算；取消的不列
    async myTaskRuns(studentId, classId) {
      const a = actor(); studentIn(a, studentId, classId);
      const at = now(), today = twDate(at);
      const runs = (await runsFor(classId, studentId)).filter(r => taskApplies(r, studentId, classId) && !r.cancelled && r.spec);
      const mine = await store.query('vm_task_progress', [['studentId', '==', studentId]]), prog = Object.fromEntries(mine.map(p => [p.id, progressView(p)]));
      const row = r => ({ run: r, progress: prog[progressId(r.id, studentId)] || null, status: runStatus(r, prog[progressId(r.id, studentId)], at) });
      const byDate = (x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1);
      return { today, runs: runs.filter(r => r.date <= today && today <= r.dueDate).sort(byDate).map(row),
        overdue: runs.filter(r => at >= twDayEndMs(r.dueDate)).sort(byDate).map(row).filter(x => ['overdue','needsCorrection'].includes(x.status)),
        history: runs.filter(r => at >= twDayEndMs(r.dueDate)).sort(byDate).reverse().map(row).filter(x => x.status === 'done').slice(0,14) };
    },
    // 學生提交進度：{type:'start'}、{type:'complete', firstTryRate 0～100, wrongIds}、{type:'correct', ids}；逾期補做記在原日期的實例（late＝true）。已完成就不動。
    async checkTaskMaterial(rid,studentId){
      const a=actor();if(!parseRunId(rid))throw bad('任務實例 ID 不對','bad-run');if(a.role!=='student'||a.id!==studentId)throw new AccessError('只能核對自己的任務',{reason:'not-self'});
      return store.tx(async t=>{const run=withId(rid,await t.get('vm_task_runs',rid));if(!run)throw notFound('沒有任務實例','no-run');studentIn(a,studentId,run.classId);if(!taskApplies(run,studentId,run.classId)||run.cancelled)throw new AccessError('這個任務無法存取',{reason:'not-assigned'});await assertMaterial(t,run);return run.spec.materialStamp||null;});
    },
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
        if (r.reason === 'cancelled') throw new AccessError('這一天的任務已經取消', { code: 'failed-precondition', reason: 'cancelled' });
        if(r.applied||event.type==='start'&&r.reason==='started')await assertMaterial(t,run);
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
      // platform-14：測驗完成（quizDone）和任務全部完成（fullyDone）分開；taskVersion＝照哪一版批改
      return ids.map(id => ({ studentId: id, status: runStatus(run, by[id], at), late: !!by[id]?.late, startedAt: by[id]?.startedAt ?? null, completedAt: by[id]?.completedAt ?? null,
        firstTryRate: by[id]?.firstTryRate ?? null, wrongIds: by[id]?.wrongIds || [], corrected: by[id]?.corrected || [],
        quizDone: by[id]?.status === 'done', passed: by[id]?.passed ?? null, fullyDone: !!by[id]?.fullyDone, fullyDoneAt: by[id]?.fullyDoneAt ?? null, taskVersion: by[id]?.taskVersion ?? run.spec?.taskVersion ?? null }));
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
    // 作答證據（學生本人、在這一班）：一次符合條件的自主練習存一份（vm_practice_attempts，建一次、不能改）
    //   attempt＝{studentId, classId, courseId, unitIds, lessonId, activityId, questionCount, firstTryRate, wrongIds, durationSec?}
    async recordPracticeAttempt(attempt, {attemptId=null}={}) {
      const a = actor(); studentIn(a, attempt?.studentId, attempt?.classId);
      const p = attemptProblems(attempt);
      if (p) throw bad(p, 'bad-attempt');
      if(!await validateNewUnitAttempt(attempt))throw bad('自主練習範圍與課程不符','bad-evidence');
      if(attemptId!==null && (typeof attemptId!=='string'||!/^a[a-z0-9]{15,31}$/.test(attemptId)))throw bad('作答識別碼不正確','bad-attempt-id');
      const id=attemptDocId(attempt.studentId,attemptId||newAttemptId()),doc=attemptDoc(attempt);
      return store.tx(async t=>{
        if(practiceValidator&&!await practiceValidator(attempt,t))throw bad('自主練習範圍或成績與課程不符','bad-evidence');
        const prior=await t.get('vm_practice_attempts',id);
        if(prior){
          const fields=Object.keys(doc).filter(k=>k!=='submittedAt');
          if(attemptId===null||!fields.every(k=>JSON.stringify(doc[k])===JSON.stringify(prior[k]))||Object.keys(prior).length!==Object.keys(doc).length)
            throw new AccessError('同一輪已有不同作答證據，不能覆寫。請重開一輪。',{code:'already-exists',reason:'attempt-conflict'});
          return {id,attempt:prior,replayed:true};
        }
        t.set('vm_practice_attempts',id,doc);
        return {id,attempt:{...doc,submittedAt:now()},replayed:false};
      });
    },
    // 老師、主管核對證據（這一班；可以只看一個學生）；學生只看自己的
    async listPracticeAttempts(classId, { studentId = null, lessonId = null } = {}) {
      const a = actor(), who = memberOf(a, classId);
      if (who === 'student' && studentId && studentId !== a.id) throw new AccessError('只能看自己的作答', { reason: 'not-self' });
      const xs = who === 'staff' ? await store.query('vm_practice_attempts', [['classId', '==', classId], ...(lessonId ? [['lessonId', '==', lessonId]] : [])]) : await store.query('vm_practice_attempts', [['studentId', '==', a.id]]);
      return xs.filter(x => x.classId === classId && (!studentId || x.studentId === studentId) && (!lessonId || x.lessonId === lessonId)).sort((x, y) => (x.submittedAt || 0) - (y.submittedAt || 0));
    },
    // 學生領：第一次達成建一筆待確認（同一個鍵只能一筆、加起來不超過上限）；被駁回的用新證據重送。
    //   claim＝{studentId, classId, lessonId, conditionId, source:'practice', attemptId} 或 {…, source:'task', runId}
    //   答對率一律用存起來的（證據、任務進度），不用畫面傳的。
    async claimReward(claim) {
      const a = actor(); studentIn(a, claim?.studentId, claim?.classId);
      // 這一課自己已經有哪些條件的帳本（含舊版本才有的條件）：先查，transaction 裡再逐筆讀最新的
      const known = (await store.query('vm_reward_ledger', [['studentId', '==', claim.studentId]])).filter(e => e.classId === claim.classId && e.lessonId === claim.lessonId).map(e => e.conditionId);
      return store.tx(async t => {
        let run = null, progress = null, attempt = null;
        const parsed = claim.source === 'task' ? parseRunId(claim.runId) : null;
        if (parsed) {
          progress = await t.get('vm_task_progress', progressId(claim.runId, claim.studentId));
          run = withId(claim.runId, await t.get('vm_task_runs', claim.runId));
          if(materialReader&&run&&!isMaterialStamp(run.spec?.materialStamp))return {ok:false,reason:'task-not-qualified'};
        } else if (claim.source === 'practice' && typeof claim.attemptId === 'string' && claim.attemptId.startsWith(claim.studentId + '_') && claim.runId === undefined) {
          attempt = await t.get('vm_practice_attempts', claim.attemptId);
          if(attempt&&(!await attemptIdentityMatches(attempt)||(practiceValidator&&!await practiceValidator(attempt,t))))return {ok:false,reason:'bad-evidence'};
        }
        const version = run?.spec?.rewardVersion;
        const setting = claim.source === 'task'
          ? (Number.isInteger(version) && version > 0 ? await t.get('vm_reward_settings', rewardVersionId(claim.classId, claim.lessonId, version)) : null)
          : await t.get('vm_reward_settings', rewardSettingId(claim.classId, claim.lessonId));
        const conds = [...new Set([...known, ...Object.keys(setting?.conditions || {}), claim.conditionId])].filter(c => /^[a-z0-9-]{1,32}$/.test(c));
        const got = await Promise.all(conds.map(async c => withId(ledgerId(claim.studentId, claim.classId, claim.lessonId, c), await t.get('vm_reward_ledger', ledgerId(claim.studentId, claim.classId, claim.lessonId, c)))));
        const d = decideClaim({ setting, entries: got.filter(Boolean), claim, attempt, run, progress });
        if (d.ok && d.op === 'resubmit') t.update('vm_reward_ledger', d.id, d.patch);
        else if (d.ok) t.set('vm_reward_ledger', d.id, d.entry);
        return d.ok ? { ok: true, id: d.id, resubmitted: d.op === 'resubmit', entry: { id: d.id, ...d.entry, createdAt: d.op === 'create' ? now() : d.entry.createdAt, ...(d.op === 'resubmit' ? { resubmittedAt: now() } : {}) } } : d;
      });
    },
    // 老師畫面只能讀開關，設定獎勵不會順便啟用確認。
    async rewardConfirmationStatus() {
      const a=actor();
      if(!isStaff(a)) throw new AccessError('只有老師和主管能查詢獎勵確認狀態',{reason:'not-staff'});
      return {enabled:(await store.get('vm_settings','class_progress_rollout'))?.rewardConfirm===true};
    },
    // 老師確認（該班老師、主管；vm_settings/class_progress_rollout.rewardConfirm＝true 才行，預設關）：一筆只能一次；同一個 transaction 寫
    //   這一班的明細 vm_reward_totals/{學號}_{班級}、總覽 vm_reward_totals/{學號}（INCREMENT）、排名摘要的 rewardTotal（有的話）。不動 vm_users。
    async confirmReward(id) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能確認獎勵', { reason: 'not-staff' });
      return store.tx(async t => {
        const e = await t.get('vm_reward_ledger', id);
        if (!e) throw notFound('沒有這一筆', 'no-entry');
        requireClass(a, e.classId);
        if (e.status !== 'pending') return decideConfirm(e, {});
        if((practiceValidator||e.lessonId.startsWith('unit-'))&&e.source==='practice'){
          const attempt=await t.get('vm_practice_attempts',e.sourceRef);
          if(!attempt||attempt.studentId!==e.studentId||attempt.classId!==e.classId||attempt.lessonId!==e.lessonId||!await attemptIdentityMatches(attempt)||(practiceValidator&&!await practiceValidator(attempt,t)))return {ok:false,reason:'bad-evidence'};
        }
        const flag = await t.get('vm_settings', 'class_progress_rollout');
        if (flag?.rewardConfirm !== true) return { ok: false, reason: 'confirm-off' };
        const ver = await t.get('vm_reward_settings', rewardVersionId(e.classId, e.lessonId, e.settingsVersion));
        const ct = await t.get('vm_reward_totals', classTotalsId(e.studentId, e.classId));
        const rank = await t.get('vm_rank', e.studentId);
        const d = decideConfirm(e, { id, by: by(a), versionCap: ver?.cap, classTotals: ct });
        if (!d.ok) return d;
        t.update('vm_reward_ledger', id, d.patch);
        t.set('vm_reward_totals', classTotalsId(e.studentId, e.classId), d.classTotals);
        t.merge('vm_reward_totals', e.studentId, d.overview);
        if (rank) t.update('vm_rank', e.studentId, { ...d.rank, totalPoints: (Number(rank.score) || 0) + (Number(rank.rewardTotal) || 0) + e.amount });
        return { ok: true, entry: { id, ...e, status: 'confirmed', confirmedBy: by(a), confirmedAt: now() }, classTotal: d.classTotals.total };
      });
    },
    // 老師駁回（該班老師、主管）：理由 1～200 字；記操作者、伺服器時間。學生可以用新的證據重送（claimReward）
    async rejectReward(id, reason) {
      const a = actor();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能駁回獎勵', { reason: 'not-staff' });
      return store.tx(async t => {
        const e = await t.get('vm_reward_ledger', id);
        if (!e) throw notFound('沒有這一筆', 'no-entry');
        requireClass(a, e.classId);
        const d = decideReject(e, { by: by(a), reason });
        if (!d.ok && d.reason === 'bad-reason') throw bad('駁回要寫理由（1～200 字）', 'bad-reason');
        if (!d.ok) return d;
        t.update('vm_reward_ledger', id, d.patch);
        return { ok: true, entry: { id, ...e, status: 'rejected', rejectedBy: by(a), rejectedAt: now(), rejectReason: reason } };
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
    // platform-14（P0-4）：這一班的已確認明細（學生本人、這一班的老師、主管）
    async getRewardTotals(studentId, classId) {
      const a = actor();
      if (isStaff(a)) requireClass(a, classId);
      else if (a.id !== studentId) throw new AccessError('只能看自己的獎勵', { reason: 'not-self' });
      const d = await store.get('vm_reward_totals', classTotalsId(studentId, classId));
      return { classId, total: d?.total || 0, byLesson: { ...(d?.byLesson || {}) } };
    },
    // 總點數（只有學生本人、主管）：舊積分 vm_users.score（原樣，不重算）＋已確認獎勵的總覽 vm_reward_totals/{學號}.total
    async pointsOverview(studentId) {
      const a = actor();
      if (!(isAdmin(a) || (a.role === 'student' && a.id === studentId))) throw new AccessError('總點數只有本人和主管看得到', { reason: 'not-self' });
      const [legacy, ov] = await Promise.all([legacyScore(studentId), store.get('vm_reward_totals', studentId)]);
      const rewards = Number(ov?.total) || 0;
      return { legacy: Number(legacy) || 0, rewards, total: (Number(legacy) || 0) + rewards };
    },
  };
}
export const CONTRACT_METHODS = Object.freeze(['saveTask', 'cancelRuns', 'ensureTaskRuns', 'listTasks', 'listClassTaskRuns', 'myTaskRuns', 'checkTaskMaterial', 'commitTaskProgress', 'listRunProgress',
  'saveRewardSetting', 'getRewardSetting', 'recordPracticeAttempt', 'listPracticeAttempts', 'claimReward', 'rewardConfirmationStatus', 'confirmReward', 'rejectReward', 'listRewardLedger', 'lessonRewards',
  'getRewardTotals', 'pointsOverview']);
