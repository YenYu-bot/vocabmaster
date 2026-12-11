// Taiwan calendar and daily-task decisions. No DOM, storage, Firebase, or mutable class state.
export function todayStr(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}

export function dayShift(ds, n) {
  const d = new Date(ds + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function yesterdayStr() {
  return dayShift(todayStr(), -1);
}

export function progressKey(cid, date) {
  return cid ? cid + '_' + date : date;
}

export function dailyTaskState(dp, dailyCount) {
  return dp?.quizDone ? 'done' : !dailyCount ? 'none' : dp?.studyDone ? 'quiz' : 'todo';
}

function dayDone(u, ds) {
  const dp = u.daily_progress || {};
  return Object.keys(dp).some(k => (k === ds || k.endsWith('_' + ds)) && dp[k]?.quizDone);
}

// 今天還沒做完，就從昨天往回算；同一天做完多班也只算一天。
export function streakDays(u, today = todayStr()) {
  let ds = today, n = 0;
  if (!dayDone(u, ds)) ds = dayShift(ds, -1);
  while (n < 400 && dayDone(u, ds)) {
    n++;
    ds = dayShift(ds, -1);
  }
  return n;
}

export function weekDoneDays(u, today = todayStr()) {
  const wd = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
  let n = 0;
  for (let i = 0; i <= wd; i++) {
    if (dayDone(u, dayShift(today, -i))) n++;
  }
  return n;
}

function orderedWordIds(courses, words) {
  const ordered = [];
  const seenEn = new Set();
  courses.forEach(c => words.filter(w => w.cid === c.id).forEach(w => {
    if (!seenEn.has(w.en)) {
      seenEn.add(w.en);
      ordered.push(w.id);
    }
  }));
  return ordered;
}

// 今天任務要複習的字：今天到期和之前漏掉的一起排，最早到期的先上，同一天先排等級低的。
// cap > 0：總數不超過 cap，排不下的明天繼續排在最前面，不會因為等級高就一直被擠掉。
// cap 為 0（不限）：今天到期的全收，逾期的最多再加 overdueCap 個，避免長假回來一次湧入幾百個字。
export function pickReviewWords(entries, today, cap = 0, overdueCap = 20) {
  const due = entries
    .filter(e => e && typeof e.nextDate === 'string' && e.nextDate && e.nextDate <= today)
    .sort((a, b) => a.nextDate !== b.nextDate ? (a.nextDate < b.nextDate ? -1 : 1) : (a.level || 0) - (b.level || 0));
  if (cap > 0) return due.slice(0, cap);
  return [...due.filter(e => e.nextDate < today).slice(0, overdueCap), ...due.filter(e => e.nextDate === today)];
}

// Existing date-based schedule used by historical/admin views, not a student's new-word queue.
export function calendarNewWordIds(date, settings, courses, words) {
  const startDate = settings.startDate || date;
  const perDay = settings.newWordsPerDay || 20;
  const dayIdx = Math.max(0, Math.floor((new Date(date) - new Date(startDate)) / 86400000));
  return orderedWordIds(courses, words).slice(dayIdx * perDay, (dayIdx + 1) * perDay);
}

export function progressNewWords(settings, courses, words, known) {
  const plan = settings.todayPlan;
  const perDay = settings.newWordsPerDay || 20;
  if (plan?.wordIds?.length) {
    return { ids: plan.wordIds.slice(0, Math.max(perDay * 3, 60)), exhausted: false };
  }
  const ordered = orderedWordIds(courses, words);
  let tail = -1;
  for (let i = 0; i < ordered.length; i++) {
    if (known[ordered[i]]) tail = i;
  }
  // Do not backfill earlier gaps. Tell the caller the pool is exhausted only when every assigned word is learned.
  const afterTail = ordered.slice(tail + 1).filter(id => !known[id]);
  return {
    ids: afterTail.slice(0, perDay),
    exhausted: afterTail.length === 0 && ordered.length > 0 && !ordered.some(id => !known[id])
  };
}
