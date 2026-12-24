// 今天的任務排哪些字：照 VocabMaster 的 getDailyWords（app.js），計算都交給 modules/daily-task.js。
// 抽查和到期複習先排，剩下的位置給新字；新字從學到的最後一個字往後接，不回頭補。
import { planDailyWords, progressNewWords, studyPlan, progressKey } from '../../modules/daily-task.js';
import { getSR } from '../data/adapter.mjs';
import { overdueWords } from './points.mjs';

export function planToday({ user, classInfo, settings, courses, words, today }) {
  const plan = studyPlan(settings || {}, classInfo?.level || '');
  const cid = classInfo?.id || '';
  const entries = [];
  courses.forEach(c => words.filter(w => w.cid === c.id).forEach(w => {
    const e = getSR(user, cid, w.id);
    if (e && e.nextDate) entries.push({ w, nextDate: e.nextDate, level: e.level || 0, grad: !!e.grad });
  }));
  const pick = planDailyWords(entries, today, plan);
  const { ids: newIds } = progressNewWords(settings || {}, courses, words, user.known || {}, pick.newCount);
  const byId = new Map(words.map(w => [w.id, w]));
  const newWords = newIds.map(id => byId.get(id)).filter(Boolean);
  const seen = new Set(newIds);
  const rest = [...pick.reviews, ...pick.spots].map(r => r.w).filter(w => !seen.has(w.id) && seen.add(w.id));
  const key = progressKey(cid, today);
  const dp = (user.daily_progress || {})[key] || null;
  // 背完還沒測驗：用當時存下來的那批字（照 VocabMaster startDaily）
  let list = [...newWords, ...rest];
  if (dp?.studyDone && dp.doneIds?.length) {
    const saved = dp.doneIds.map(id => byId.get(id)).filter(Boolean);
    if (saved.length) list = saved;
  }
  // 逾期但今天排不下的複習（照 VocabMaster getOverdueReviewWords）：今天的新字、今天任務裡的字不算；今天任務完成了，那批字已重新排好，
  //   剩下的逾期字全部可以補（照 todayTaskWordIds）。最早逾期的先。P2：在 #today-overdue 補複習（views/overdue.mjs）。
  const exclude = new Set([...newIds, ...(dp?.quizDone ? [] : list.map(w => w.id))]);
  const overdue = overdueWords({ user, classId: cid, courses, words, today, exclude });
  return { plan, key, dp, words: list, newIds: new Set(newWords.map(w => w.id)), overdue };
}
