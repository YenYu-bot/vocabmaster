// 每課獎勵點數（三站整合）：設定、過關測驗、領取、老師確認。帳本、版本、上限都用既有契約（features/contract/rewards.mjs），這裡加上防刷分的檢查。
// 三種條件，每課每人各只能領一次：main＝主教材任務整個做完；extra＝額外練習整個做完；quiz＝過關測驗。
import { QUIZ, planQuiz, gradeQuiz, ticketId, ticketExpired, tooFast, quizActivityId, parseQuizActivity } from '../features/contract/lesson-quiz.mjs';
import { rewardSettingId, ledgerId } from '../features/contract/rewards.mjs';
import { isStaff, isAdmin, requireClass, AccessError } from '../features/access.mjs';
import { rankName, rankWeek } from '../features/rank.mjs';
import { SERVER_TIME } from '../features/contract/server-time.mjs';
import { twDate, addDays, progressId } from '../features/contract/tasks.mjs';
import { weakSkills } from '../features/contract/word-skills.mjs';

export const CONDS = Object.freeze({ main: '主教材任務每天都做完、訂正完', extra: '額外練習每天都做完、訂正完', quiz: '通過過關測驗' });
export const MAX_POINTS = 100;
const no = (m, reason) => new AccessError(m, { code: 'failed-precondition', reason });
const avg = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const taskCond = id => (String(id)[0] === 'x' ? 'extra' : 'main');

// contractMethods 的 practiceValidator：自主練習的證據只認「有測驗單、內容和測驗單一模一樣」的
export const quizValidator = async (attempt, t) => {
  const q = parseQuizActivity(attempt.activityId); if (!q) return false;
  const k = await t.get('vm_quiz_tickets', ticketId(attempt.studentId, attempt.classId, attempt.lessonId, q.date, q.n));
  return !!k && k.status === 'done' && k.counted === true && k.rate === attempt.firstTryRate && k.count === attempt.questionCount && k.durationSec === attempt.durationSec && JSON.stringify(k.wrongIds) === JSON.stringify(attempt.wrongIds);
};

// lexicon(課)＝這一課的 [{id,t,zh}]；lessonOpen(班,課)；lessonMeta(課)＝{courseId, unitIds}
export function rewardMethods({ store, contract, getActor, now, lexicon, lessonOpen, lessonMeta, students = () => [], rankBoard = false, rand = Math.random }) {
  const student = classId => { const a = getActor(); if (!a || a.role !== 'student') throw new AccessError('只有學生能做', { reason: 'not-self' }); if (!a.classes.includes(classId)) throw new AccessError('不在這一班', { reason: 'other-class' }); return a; };
  const staff = classId => { const a = getActor(); if (!isStaff(a)) throw new AccessError('只有老師和主管能做', { reason: 'not-staff' }); requireClass(a, classId); return a; };
  const open = (classId, l) => { if (!lessonOpen(classId, l)) throw no('這一課還沒開放', 'lesson-closed'); };
  const myLedger = async (id, classId) => (await store.query('vm_reward_ledger', [['studentId', '==', id]])).filter(e => e.classId === classId);
  const tickets = (id, classId, l) => store.query('vm_quiz_tickets', [['studentId', '==', id], ['classId', '==', classId], ['lessonId', '==', l]]);
  const runsOf = async (taskId, classId, studentId) => (await store.query('vm_task_runs', [['classId', '==', classId], ['audience', 'array-contains-any', ['*', studentId]]])).filter(r => r.taskId === taskId && !r.cancelled).sort((a, b) => a.date.localeCompare(b.date));

  // 任務獎勵：每一天都做完、訂正完，而且平均達到標準，才能用其中合格的一天去領
  async function taskState(classId, studentId, taskId, minAccuracy) {
    const task = await store.get('vm_tasks', taskId), runs = await runsOf(taskId, classId, studentId); if (!task || !runs.length) return { ok: false, reason: 'task-not-done' };
    const ps = await Promise.all(runs.map(r => store.get('vm_task_progress', progressId(r.id, studentId)))), done = ps.filter(p => p && p.status === 'done' && p.fullyDone === true).length;
    // 實例一次只建 31 天，任務更長時，後面的還沒建出來也算還沒做完
    if (done < runs.length || (task.repeat === 'daily' && runs.at(-1).date < task.dueDate)) return { ok: false, reason: 'task-not-done', done, days: runs.length };
    const rate = Math.round(avg(ps.map(p => p.firstTryRate))); if (rate < minAccuracy) return { ok: false, reason: 'not-met', rate };
    let j = -1; runs.forEach((r, i) => { if (r.spec.reward === true && ps[i].passed === true && ps[i].firstTryRate >= minAccuracy) j = i; });
    return j < 0 ? { ok: false, reason: 'task-no-reward' } : { ok: true, runId: runs[j].id, rate, days: runs.length };
  }
  const guarded = {
    ...contract,
    // 畫面拿到的 claimReward 一定先過這裡
    async claimReward(c) {
      const a = student(c?.classId);
      if (c.conditionId === 'quiz') { if (c.source !== 'practice') return { ok: false, reason: 'bad-claim' }; }
      else if (c.conditionId === 'main' || c.conditionId === 'extra') {
        if (c.source !== 'task') return { ok: false, reason: 'bad-claim' };
        const taskId = String(c.runId || '').split('_')[0]; if (taskCond(taskId) !== c.conditionId) return { ok: false, reason: 'bad-claim' };
        const s = await store.get('vm_reward_settings', rewardSettingId(c.classId, c.lessonId)), k = s?.enabled && s.conditions[c.conditionId]; if (!k) return { ok: false, reason: 'no-setting' }; const t = await taskState(c.classId, a.id, taskId, k.minAccuracy); if (!t.ok) return t;
      } else return { ok: false, reason: 'no-condition' };
      return contract.claimReward(c);
    },
  };

  // 交卷後存證據、領點數。編號由測驗單決定，斷線重送不會多出一份
  async function settle(a, classId, k) {
    const attemptId = `a${k.seed.toString(36).padStart(7, '0')}${k.date.replace(/-/g, '')}${k.n}`;
    const ev = await contract.recordPracticeAttempt({ studentId: a.id, classId, ...lessonMeta(k.lessonId), lessonId: k.lessonId, activityId: quizActivityId(k.date, k.n), questionCount: k.count, firstTryRate: k.rate, wrongIds: k.wrongIds, durationSec: k.durationSec }, { attemptId });
    return guarded.claimReward({ studentId: a.id, classId, lessonId: k.lessonId, conditionId: 'quiz', source: 'practice', attemptId: ev.id });
  }

  // 老師打開「獎勵點數」、確認完點數時更新摘要；內容一樣就不寫
  async function publishBoard(classId, a, week, sums) {
    const part = m => { const p = sums(m), L = students(classId).filter(s => p[s.id]).sort((x, y) => p[y.id] - p[x.id] || x.id.localeCompare(y.id)); return { names: L.slice(0, 10).map(s => rankName(s.name)), pts: L.slice(0, 200).map(s => p[s.id]) }; };
    const next = { week, weekly: part('week'), all: part('all') }, old = await store.get('vm_class_rank', classId), same = x => JSON.stringify([x.week, x.weekly?.names, x.weekly?.pts, x.all?.names, x.all?.pts]);
    if (!old || same(old) !== same(next)) await store.tx(async t => { t.set('vm_class_rank', classId, { ...next, updatedBy: isAdmin(a) ? 'admin' : a.id, updatedAt: SERVER_TIME }); });
  }

  return {
    contract: guarded,
    // ── 老師 ──
    // points＝{main,extra,quiz}（0＝不給）；全部 0＝這一課不給點數
    async saveLesson(classId, lessonId, { points, minAccuracy }) {
      staff(classId); open(classId, lessonId);
      const on = Object.keys(CONDS).filter(k => points[k]); if (Object.values(points).some(v => !Number.isInteger(v) || v < 0 || v > MAX_POINTS)) throw no(`點數要是 0～${MAX_POINTS} 的整數`, 'bad-setting');
      if (!Number.isInteger(minAccuracy) || minAccuracy < 60 || minAccuracy > 100) throw no('答對率標準要是 60～100', 'bad-setting');
      if (!on.length) { const old = await store.get('vm_reward_settings', rewardSettingId(classId, lessonId)); return old ? contract.saveRewardSetting(classId, lessonId, { enabled: false, cap: old.cap, conditions: old.conditions }) : { changed: false }; }
      const r = await contract.saveRewardSetting(classId, lessonId, { enabled: true, cap: on.reduce((n, k) => n + points[k], 0), conditions: Object.fromEntries(on.map(k => [k, { points: points[k], rule: CONDS[k], minAccuracy }])) });
      // 進行中的任務從明天起用新的點數；今天和以前的不變
      const today = twDate(now()); let tasks = 0;
      // 還沒開始就停掉的任務（每一天都取消了）不能因為改點數又活過來
      const mine = r.changed ? (await contract.listTasks(classId)).filter(t => t.lessonId === lessonId && t.dueDate > today) : [], runs = mine.some(t => t.startDate > today) ? await contract.listClassTaskRuns(classId) : [];
      const stopped = t => { const L = runs.filter(x => x.taskId === t.id); return t.startDate > today && L.length > 0 && L.every(x => x.cancelled); };
      for (const t of mine) if (!stopped(t)) { const { createdAt, createdBy, updatedAt, version, rewardVersion, ...x } = t; await contract.saveTask({ ...x, reward: on.includes(taskCond(t.id)) }); tasks++; }
      return { ...r, tasks };
    },
    // 這一班每一課的現行設定（老師、學生都看得到）
    async settings(classId) {
      const a = getActor(); if (isStaff(a)) requireClass(a, classId); else student(classId);
      return Object.fromEntries((await store.query('vm_reward_settings', [['classId', '==', classId]])).filter(d => d.id === rewardSettingId(classId, d.lessonId)).map(d => [d.lessonId, d]));
    },
    // 待確認的點數＋證據＋要留意的地方
    async review(classId) {
      staff(classId); const skills = Object.fromEntries((await store.query('vm_word_skills', [['classId', '==', classId]])).map(d => [d.studentId, d.words]));
      return Promise.all((await contract.listRewardLedger(classId)).map(async e => {
        const flags = []; let info = {};
        if (e.source === 'practice') {
          const at = await store.get('vm_practice_attempts', e.sourceRef); if (at) {
            const per = at.durationSec / at.questionCount; info = { rate: at.firstTryRate, count: at.questionCount, sec: at.durationSec };
            if (per < QUIZ.fastSecPerQ) flags.push(`作答很快，平均每題 ${per.toFixed(1)} 秒`);
            const seen = lexicon(e.lessonId).filter(w => skills[e.studentId]?.[w.id]), weak = seen.filter(w => weakSkills(skills[e.studentId], w.id).length);
            if (seen.length >= 4 && weak.length * 2 > seen.length) flags.push(`平常練習有 ${weak.length} / ${seen.length} 個字還會錯`);
            const q = parseQuizActivity(at.activityId), used = q && (await tickets(e.studentId, classId, e.lessonId)).filter(t => t.date <= q.date).length; if (used > 1) info.tries = used;
          } else flags.push('找不到作答紀錄');
        } else {
          const rid = String(e.sourceRef).slice(0, -(e.studentId.length + 1)), runs = await runsOf(rid.split('_')[0], classId, e.studentId), ps = (await Promise.all(runs.map(r => store.get('vm_task_progress', progressId(r.id, e.studentId))))).filter(Boolean);
          const per = ps.map((p, i) => (p.completedAt - p.startedAt) / 1000 / Math.max(1, runs[i].spec.activities.reduce((n, x) => n + x.count, 0)));
          info = { rate: Math.round(avg(ps.map(p => p.firstTryRate))), days: ps.length }; if (per.some(x => x < QUIZ.minSecPerQ)) flags.push(`有 ${per.filter(x => x < QUIZ.minSecPerQ).length} 天做得太快`);
          if (ps.some(p => p.late)) info.late = ps.filter(p => p.late).length;
        }
        return { ...e, info, flags };
      }));
    },
    // ── 學生 ──
    // 這一班我每一課的點數狀態
    // 班級排名：只算老師確認過的點數；week＝這個星期入帳的（週一換週，算法和 VocabMaster 一樣）。同分同名次。
    // 學生拿到的是前 10 名加自己：別人的名字遮住、沒有學號；還沒有點數的人不列出來。老師看得到全班全名。
    async rank(classId, mode = 'week') {
      const a = getActor(), T = isStaff(a); if (T) requireClass(a, classId); else student(classId); if (!['week', 'all'].includes(mode)) throw no('沒有這種排名', 'bad-mode');
      const week = rankWeek(now());
      // 正式資料庫：學生讀不到同學的帳本，只讀老師端整理好的摘要（沒有學號）；自己的點數從自己的帳本算
      if (rankBoard && !T) {
        const own = (await myLedger(a.id, classId)).filter(e => e.status === 'confirmed' && (mode === 'all' || rankWeek(e.confirmedAt) === week)).reduce((n, e) => n + e.amount, 0), d = await store.get('vm_class_rank', classId);
        const b = (mode === 'all' ? d?.all : d?.week === week ? d.weekly : null) || { names: [], pts: [] }, others = b.pts.slice(), names = b.names.slice(), masked = rankName(a.name), i = others.findIndex((p, j) => p === own && names[j] === masked), k = i >= 0 ? i : others.indexOf(own);
        if (own && k >= 0) { others.splice(k, 1); if (k < names.length) names.splice(k, 1); }
        const place = p => 1 + others.filter(x => x > p).length + (own > p ? 1 : 0), rows = names.map((name, j) => ({ name, pts: others[j], pos: place(others[j]), isMe: false })), me = { name: a.name, pts: own, pos: own ? 1 + others.filter(x => x > own).length : null, isMe: true };
        const at = own ? rows.findIndex(r => r.pts <= own) : -1; rows.splice(at < 0 ? rows.length : at, 0, me); return rows;
      }
      const led = await store.query('vm_reward_ledger', [['classId', '==', classId], ['status', '==', 'confirmed']]), sums = m => { const out = {}; for (const e of led) if (m === 'all' || rankWeek(e.confirmedAt) === week) out[e.studentId] = (out[e.studentId] || 0) + e.amount; return out; }, pts = sums(mode);
      if (rankBoard && mode === 'all') await publishBoard(classId, a, week, sums);
      const L = students(classId).map(s => ({ s, pts: pts[s.id] || 0 })).sort((x, y) => y.pts - x.pts || x.s.id.localeCompare(y.s.id)), pos = x => (x.pts ? 1 + L.filter(y => y.pts > x.pts).length : null);
      if (T) return L.map(x => ({ id: x.s.id, name: x.s.name, pts: x.pts, pos: pos(x) }));
      return L.filter((x, i) => x.s.id === a.id || (x.pts && i < 10)).map(x => ({ name: x.s.id === a.id ? x.s.name : rankName(x.s.name), pts: x.pts, pos: pos(x), isMe: x.s.id === a.id }));
    },
    async mine(classId) {
      const a = student(classId), [sets, led] = [await this.settings(classId), await myLedger(a.id, classId)], out = {};
      for (const [l, s] of Object.entries(sets)) out[l] = { enabled: s.enabled, cap: s.cap, conds: Object.keys(CONDS).filter(id => s.conditions[id]).map(id => [id, s.conditions[id]]).map(([id, c]) => { const e = led.find(x => x.id === ledgerId(a.id, classId, l, id)); return { id, points: e && e.status !== 'rejected' ? e.amount : c.points, minAccuracy: c.minAccuracy, status: e ? e.status : 'open', reason: e?.rejectReason }; }) };
      return { lessons: out, confirmed: led.filter(e => e.status === 'confirmed').reduce((n, e) => n + e.amount, 0), pending: led.filter(e => e.status === 'pending').reduce((n, e) => n + e.amount, 0) };
    },
    // 能不能做過關測驗：today＝今天用了幾次、openTicket＝還沒交卷的那一張
    async quizState(classId, lessonId) {
      const a = student(classId); open(classId, lessonId); const at = now(), day = twDate(at), s = await store.get('vm_reward_settings', rewardSettingId(classId, lessonId)), c = s?.enabled && s.conditions.quiz;
      const mine = await tickets(a.id, classId, lessonId), led = () => store.get('vm_reward_ledger', ledgerId(a.id, classId, lessonId, 'quiz')); let e = await led();
      // 上次交卷後斷線、點數沒領到：補領
      const owed = !e && c && mine.find(t => t.status === 'done' && t.counted && t.rate >= c.minAccuracy); if (owed) { await settle(a, classId, owed); e = await led(); }
      const live = mine.find(t => t.status === 'open' && !ticketExpired(t, at)), used = mine.filter(t => t.date === day).length;
      return { points: c ? c.points : 0, minAccuracy: c ? c.minAccuracy : 0, status: e ? e.status : 'open', used, left: Math.max(0, QUIZ.perDay - used), live: live || null, count: planQuiz(lexicon(lessonId), 1).length };
    },
    async startQuiz(classId, lessonId) {
      const a = student(classId); open(classId, lessonId); const words = lexicon(lessonId);
      return store.tx(async t => {
        const at = now(), day = twDate(at), y = addDays(day, -1), get = async (d, n) => { const id = ticketId(a.id, classId, lessonId, d, n), k = await t.get('vm_quiz_tickets', id); return k && { id, ...k }; };
        const set = await t.get('vm_reward_settings', rewardSettingId(classId, lessonId)), led = await t.get('vm_reward_ledger', ledgerId(a.id, classId, lessonId, 'quiz'));
        const all = []; for (const d of [y, day]) for (let n = 1; n <= QUIZ.perDay; n++) { const k = await get(d, n); if (k) all.push(k); }
        if (!set?.enabled || !set.conditions.quiz) throw no('這一課沒有過關測驗', 'no-setting');
        if (led && led.status !== 'rejected') throw no('這一課的測驗點數已經領過了', 'duplicate');
        const live = all.find(k => k.status === 'open' && !ticketExpired(k, at)); if (live) return { ticket: live, plan: planQuiz(words, live.seed), resumed: true };
        const used = all.filter(k => k.date === day).length; if (used >= QUIZ.perDay) throw no(`今天已經測驗 ${QUIZ.perDay} 次，明天再來`, 'daily-limit');
        const k = { studentId: a.id, classId, lessonId, date: day, n: used + 1, seed: Math.floor(rand() * 4294967296), startedAt: at, status: 'open' }, id = ticketId(a.id, classId, lessonId, day, k.n);
        t.set('vm_quiz_tickets', id, { ...k, startedAt: SERVER_TIME }); return { ticket: { id, ...k }, plan: planQuiz(words, k.seed), resumed: false };
      });
    },
    // 交卷：收作答內容，在這裡批改；一張只能交一次
    async finishQuiz(classId, id, answers) {
      const a = student(classId), at = now();
      const r = await store.tx(async t => {
        const k = await t.get('vm_quiz_tickets', id); if (!k || k.studentId !== a.id || k.classId !== classId) throw no('沒有這一張測驗', 'no-ticket');
        if (k.status !== 'open') throw no('這一張已經交卷了', 'done'); if (ticketExpired(k, at)) throw no(`超過 ${QUIZ.maxMinutes} 分鐘，這一次不算`, 'expired');
        const words = lexicon(k.lessonId), plan = planQuiz(words, k.seed), g = gradeQuiz(plan, words, answers); if (!g) throw no('作答內容不完整', 'bad-answers');
        const durationSec = Math.max(0, Math.round((at - k.startedAt) / 1000)), counted = !tooFast(plan.length, durationSec), x = { status: 'done', rate: g.rate, wrongIds: g.wrongIds, count: plan.length, durationSec, counted };
        t.update('vm_quiz_tickets', id, { ...x, finishedAt: SERVER_TIME }); return { ...k, ...x, finishedAt: at, ok: g.ok, plan };
      });
      if (!r.counted) return { ...r, reward: { ok: false, reason: 'too-fast' } };
      return { ...r, reward: await settle(a, classId, r) };
    },
    // 任務做完、訂正完就試著領；還沒全部做完回傳還差幾天
    async claimTask(classId, runId) {
      const a = student(classId), run = await store.get('vm_task_runs', runId), l = run?.spec?.lessonId; if (!l) return { ok: false, reason: 'task-no-reward' };
      const taskId = runId.split('_')[0], id = taskCond(taskId), s = await store.get('vm_reward_settings', rewardSettingId(classId, l)), c = s?.enabled && s.conditions[id]; if (!c) return { ok: false, reason: 'no-setting' };
      const st = await taskState(classId, a.id, taskId, c.minAccuracy); if (!st.ok) return { ...st, points: c.points };
      return { points: c.points, ...(await guarded.claimReward({ studentId: a.id, classId, lessonId: l, conditionId: id, source: 'task', runId: st.runId })) };
    },
  };
}
