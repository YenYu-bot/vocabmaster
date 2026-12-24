// 合成資料層的老師端和排名（第 4 批）：老師、主管看班級資料，課程指派，排名摘要。
// 每個方法先用 features/access.mjs 檢查「現在登入的人」（actor）能不能讀寫，不行就丟 AccessError（code＝permission-denied 等）。
// 這只是資料層自己的檢查；正式版真正的班級隔離要由 Firestore 規則保證（bhcs-system 另開 PR），不是這裡，也不是畫面。
import { ACCOUNTS, CLASSES, RANK_WEEK_BASE, seedUser } from './synthetic-seed.mjs';
import { readJSON, writeJSON, courseClassesKey, examsKey, skillKey, practiceLogKey } from './store.mjs';
import { normalizeLog } from '../features/practice-log.mjs';
import { pointsHistory } from '../features/points.mjs';
import { courseProgress } from '../features/report.mjs';
import { courseWordIds } from '../features/course-words.mjs';
import { AccessError, isStaff, isAdmin, requireClass, requireAdmin, staffClassIds, canReadExam, courseClassChange } from '../features/access.mjs';
import { normalizeProgress } from '../features/phonics-skills.mjs';
import { rankSummary, rankWeek } from '../features/rank.mjs';

const clone = v => JSON.parse(JSON.stringify(v));
// 老師看每日任務只拿得到這些欄位（照 VocabMaster 的班級每日摘要，不給整份學習紀錄）
const DP_FIELDS = ['studyDone', 'quizStarted', 'quizDone', 'finalPct', 'quizTotal', 'quizCorrect', 'wrongWords'];
const dpSummary = dp => (dp ? { ...Object.fromEntries(DP_FIELDS.filter(k => k in dp).map(k => [k, clone(dp[k])])), started: !!(dp.doneIds?.length || dp.quizStarted) } : null);

// h：{ storage, now, getActor, loadUser, courses, saveCourses, allExams }
export function staffMethods(h) {
  const roster = classId => h.accounts().filter(a => a.classes.includes(classId));
  const staffActor = () => { const a = h.getActor(); if (!isStaff(a)) throw new AccessError('只有老師和主管能用老師端', { reason: 'not-staff' }); return a; };
  const classes = h.classes || CLASSES, allClassIds = Object.keys(classes);
  return {
    async listStaff() { return clone(h.staffList()); },
    async getStaff(id) { const s = h.staffList().find(x => x.id === id); return s ? clone(s) : null; },
    // 老師負責的班；主管是全部的班
    async staffClasses() { return staffClassIds(staffActor(), allClassIds).map(id => clone(classes[id])); },
    async listClassStudents(classId) {
      requireClass(staffActor(), classId);
      return roster(classId).map(a => ({ id: a.id, name: a.name, classes: a.classes.slice() }));
    },
    // 每個學生這幾天在這個班的每日任務（只有摘要欄位）、積分
    async listClassProgress(classId, dates) {
      requireClass(staffActor(), classId);
      return roster(classId).map(a => {
        const u = h.loadUser(a.id), dp = u.daily_progress || {};
        return { id: a.id, name: a.name, score: u.score || 0, days: Object.fromEntries(dates.map(d => [d, dpSummary(dp[classId + '_' + d])])) };
      });
    },
    // 考試紀錄：老師只能查自己負責的班；主管可以不帶班（看全部）
    async listClassExamRecords(classId) {
      const a = staffActor();
      if (classId || !isAdmin(a)) requireClass(a, classId);
      return h.allExams().filter(r => (!classId || r.classId === classId) && canReadExam(a, r)).sort((x, y) => y.completedAt - x.completedAt);
    },
    async listClassSkills(classId) {
      requireClass(staffActor(), classId);
      return roster(classId).map(a => ({ id: a.id, name: a.name, progress: normalizeProgress(readJSON(h.storage, skillKey(a.id, classId))) }));
    },
    // 改一門課程分派到哪些班（一次存一門）；不行就丟 AccessError
    async setCourseClasses(courseId, classIds) {
      const a = staffActor(), all = h.courses(), c = all.find(x => x.id === courseId);
      const next = courseClassChange(a, c, classIds, allClassIds);
      const over = readJSON(h.storage, courseClassesKey(), {});
      over[courseId] = next;
      if (!writeJSON(h.storage, courseClassesKey(), over)) throw Object.assign(new Error('synthetic storage write failed'), { code: 'unavailable' });
      return next.slice();
    },
    // ── P2 報表 ──
    // 一個學生在這一班的報表（老師只看自己負責的班、學生要在這班；主管都可以）：每日任務摘要、這一班的積分紀錄、錯題紀錄、考試、拼讀技能。
    //   老師看不到整份學習紀錄（排程、別班的紀錄、複習本）；積分是整個帳號一起算的，照 listClassProgress 原本就給老師看。
    async studentReport(uid, classId, dates) {
      requireClass(staffActor(), classId);
      const a = roster(classId).find(x => x.id === uid);
      if (!a) throw new AccessError('這個學生不在這班', { reason: 'other-class' });
      const u = h.loadUser(uid), dp = u.daily_progress || {};
      const log = normalizeLog(readJSON(h.storage, practiceLogKey(uid, classId)));
      return { id: a.id, name: a.name, score: u.score || 0,
        days: Object.fromEntries(dates.map(d => [d, dpSummary(dp[classId + '_' + d])])),
        points: pointsHistory(u, { classId, limit: 60 }),
        mistakes: clone(log.mistakes), pending: clone(log.pending),
        exams: h.allExams().filter(r => r.studentId === uid && r.classId === classId).sort((x, y) => y.completedAt - x.completedAt),
        skills: normalizeProgress(readJSON(h.storage, skillKey(uid, classId))) };
    },
    // 主管的成績匯出（照 buildAdminGradeExport）：帳號積分、已學單字、每天的每日任務（整筆）、每門課程進度%。只有主管。
    async listClassReport(classId, dates) {
      requireAdmin(staffActor(), '完整成績匯出');
      if (!classes[classId]) throw new AccessError('沒有這個班', { code: 'not-found', reason: 'no-class' });
      const courses = h.courses().filter(c => (c.classIds || []).includes(classId)), words = await h.wordsOf(courses.map(c => c.id));
      return roster(classId).map(a => {
        const u = h.loadUser(a.id), dp = u.daily_progress || {}, known = u.known || {};
        return { id: a.id, name: a.name, score: u.score || 0, learned: Object.keys(known).length,
          courses: Object.fromEntries(courses.map(c => [c.id, courseProgress(known, courseWordIds(c, words))])),
          days: Object.fromEntries(dates.map(d => [d, clone(dp[classId + '_' + d] || null)])), legacy: Object.fromEntries(dates.map(d => [d, clone(dp[d] || null)])) };
      });
    },
    // 排名摘要（形狀照 vm_rank）：學生只能看自己班的班級排名、本週排名，或全校前 30；名字都遮過
    async listRank(mode, classId) {
      const a = h.getActor();
      if (!a || a.role !== 'student') throw new AccessError('排名只給學生看', { reason: 'not-student' });
      if (mode !== 'school' && !a.classes.includes(classId)) throw new AccessError('只能看自己班的排名', { reason: 'other-class' });
      const week = rankWeek(h.now());
      return h.accounts().map(s => {
        const u = h.loadUser(s.id), base = RANK_WEEK_BASE[s.id] ?? seedUser(s.id, '2000-01-01').score;
        return rankSummary({ id: s.id, name: s.name, score: u.score, classes: s.classes, known: u.known, completed: u.completed_courses, week, weekBase: base, updatedAt: h.now(),
          rewardTotal: h.rewardTotalOf ? h.rewardTotalOf(s.id) : 0 });
      }).filter(r => mode === 'school' || r.classes.includes(classId));
    },
  };
}

// 全部考試紀錄（合成資料：每個學生一格；丁、戊第一次讀時放進種子紀錄）
export function allExamRecords(storage, seedExams, nowMs, accounts = ACCOUNTS) {
  return accounts.flatMap(s => {
    let all = readJSON(storage, examsKey(s.id));
    if (!all) { all = seedExams(s.id, nowMs); writeJSON(storage, examsKey(s.id), all); }
    return Object.entries(all).map(([id, r]) => ({ id, ...clone(r) }));
  });
}
