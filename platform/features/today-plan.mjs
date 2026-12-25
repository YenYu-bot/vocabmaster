// 今天的任務排哪些字：照 VocabMaster 的 getDailyWords（app.js），計算都交給 modules/daily-task.js。
// 抽查和到期複習先排，剩下的位置給新字；新平台按單字 ID 排入尚未學過的字（避免同拼字不同義的教材被漏掉）。
import { planDailyWords, progressNewWords, studyPlan, progressKey } from '../../modules/daily-task.js';
import { getSR } from '../data/adapter.mjs';
import { overdueWords } from './points.mjs';
import { placeWords } from './course-words.mjs';

// 一個字可以在好幾門課程、好幾個單元（單元引用單字 ID）：先 placeWords 讓每個字只出現一次（放在這班看得到的第一門有它的課程），
//   排程、新字順序、逾期複習都用這一份，不會因為一個字在兩個單元就排兩次；畫面拿到的還是原本那一筆字。
export function planToday({ user, classInfo, settings, courses, words: allWords, today }) {
  const words = placeWords(courses, allWords), orig = new Map(allWords.map(w => [w.id, w]));
  const plan = studyPlan(settings || {}, classInfo?.level || '');
  const cid = classInfo?.id || '';
  const entries = [];
  courses.forEach(c => words.filter(w => w.cid === c.id).forEach(w => {
    const e = getSR(user, cid, w.id);
    if (e && e.nextDate) entries.push({ w, nextDate: e.nextDate, level: e.level || 0, grad: !!e.grad });
  }));
  const pick = planDailyWords(entries, today, plan);
  const byId = orig;
  const allowed = new Set(words.map(w => w.id));
  let problem = settings?.todayPlanProblem || '';
  if (settings?.todayPlan && (!Array.isArray(settings.todayPlan.wordIds) || !settings.todayPlan.wordIds.length || settings.todayPlan.wordIds.some(id => !allowed.has(id)))) problem = '老師指定的單字資料不完整，請老師重新核對今日任務。';
  if (Array.isArray(settings?.todayPlan?.wordIds) && new Set(settings.todayPlan.wordIds).size > 60) problem = '老師指定超過每日 60 字上限，請老師調整。';
  const { ids: newIds } = problem ? {ids:[]} : settings?.todayPlan ? {ids:[...new Set(settings.todayPlan.wordIds)]} : progressNewWords(settings || {}, courses, words, user.known || {}, pick.newCount,true);
  const newWords = [...new Set(newIds)].filter(id => allowed.has(id)).map(id => byId.get(id));
  const seen = new Set(newIds);
  const rest = [...pick.reviews, ...pick.spots].map(r => orig.get(r.w.id)).filter(w => w && !seen.has(w.id) && seen.add(w.id));
  const key = progressKey(cid, today);
  const dp = (user.daily_progress || {})[key] || null;
  // 背完還沒測驗：用當時存下來的那批字（照 VocabMaster startDaily）
  let list = [...newWords, ...rest].slice(0,60);
  if (dp?.studyDone && !dp.quizDone) {
    const saved = Array.isArray(dp.doneIds) ? dp.doneIds : [];
    if (!saved.length || saved.some(id => !allowed.has(id))) problem = '先前學習的單字已不完整，請老師確認教材；原進度保留。';
    else { list = saved.map(id => byId.get(id)); problem = ''; }
  }
  // 逾期但今天排不下的複習（照 VocabMaster getOverdueReviewWords）：今天的新字、今天任務裡的字不算；今天任務完成了，那批字已重新排好，
  //   剩下的逾期字全部可以補（照 todayTaskWordIds）。最早逾期的先。P2：在 #today-overdue 補複習（views/overdue.mjs）。
  const exclude = new Set([...newIds, ...(dp?.quizDone ? [] : list.map(w => w.id))]);
  const overdue = overdueWords({ user, classId: cid, courses, words, today, exclude }).map(w => orig.get(w.id) || w);
  return { plan, key, dp, problem, words: problem && !dp?.quizDone ? [] : list, newIds: new Set(newWords.map(w => w.id)), overdue };
}
