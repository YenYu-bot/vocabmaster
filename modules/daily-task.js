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

// 累積幾天完成每日任務（同一天做完多班只算一天）；perfect 只算第一次作答就全對的日子。
export function doneDayCount(u, perfect = false) {
  const dp = u.daily_progress || {}, days = new Set();
  Object.keys(dp).forEach(k => {
    const d = dp[k];
    if (d?.quizDone && (!perfect || d.finalPct === 100)) days.add(k.slice(-10));
  });
  return days.size;
}

function orderedWordIds(courses, words, canonicalIds = false) {
  const ordered = [];
  const seen = new Set();
  courses.forEach(c => words.filter(w => w.cid === c.id).forEach(w => {
    const key = canonicalIds ? w.id : w.en;
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(w.id);
    }
  }));
  return ordered;
}

const byDateThenLevel = (a, b) => a.nextDate !== b.nextDate ? (a.nextDate < b.nextDate ? -1 : 1) : (a.level || 0) - (b.level || 0);
// 到期（含逾期）還沒畢業的複習字，最早到期的先，同一天先排等級低的。
function dueReviews(entries, today) {
  return entries
    .filter(e => e && !e.grad && typeof e.nextDate === 'string' && e.nextDate && e.nextDate <= today)
    .sort(byDateThenLevel);
}

// 今天任務要複習的字：今天到期和之前漏掉的一起排，最早到期的先上，同一天先排等級低的。
// cap > 0：總數不超過 cap，排不下的明天繼續排在最前面，不會因為等級高就一直被擠掉。
// cap 為 0（不限）：今天到期的全收，逾期的最多再加 overdueCap 個，避免長假回來一次湧入幾百個字。
export function pickReviewWords(entries, today, cap = 0, overdueCap = 20) {
  const due = dueReviews(entries, today);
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

// count：今天要排幾個新字（學習計畫算出來的）；沒給就照舊用 newWordsPerDay。老師手動指定的當日單字不受影響。
export function progressNewWords(settings, courses, words, known, count, managedOrder=false) {
  const plan = settings.todayPlan;
  const perDay = Number.isInteger(count) && count >= 0 ? count : settings.newWordsPerDay || 20;
  if (plan?.wordIds?.length) {
    return { ids: plan.wordIds.slice(0, Math.max((settings.newWordsPerDay || 20) * 3, 60)), exhausted: false };
  }
  const ordered = orderedWordIds(courses, words, managedOrder);
  if(managedOrder){const missing=ordered.filter(id=>!known[id]);return {ids:missing.slice(0,perDay),exhausted:ordered.length>0&&missing.length===0};}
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

// ── 學習計畫與畢業 ─────────────────────────────────────────────
// 依學部的每日學習量：total 是每天任務的總字數（複習＋抽查＋新字），新字最多 newMax、最少 newMin。
export const LEVEL_PLANS = Object.freeze({
  '國小': Object.freeze({ total: 20, newMax: 8, newMin: 2, spots: 2 }),
  '國中': Object.freeze({ total: 30, newMax: 12, newMin: 3, spots: 3 }),
  '高中': Object.freeze({ total: 40, newMax: 20, newMin: 5, spots: 3 }),
});
// 複習間隔（天）。最後一格那次答對就畢業；嚴格多一次 60 天。
export const GRAD_INTERVALS = Object.freeze({
  standard: Object.freeze([1, 2, 4, 7, 15, 30]),
  strict: Object.freeze([1, 2, 4, 7, 15, 30, 60]),
});
export const SPOT_GAP_DAYS = 60;     // 畢業的字至少隔這麼多天才會被抽查
export const SPOT_MISS_LEVEL = 2;    // 抽查答錯回到 4 天那一格
export const PLAN_LIMITS = Object.freeze({ total: [10, 60], newMax: [0, 30], spots: [0, 5] });

const intIn = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;

// 班級的學習計畫：學部預設，班級設定有填的（planTotal、planNewMax、planGrad、planSpots）蓋過預設。
// 舊的「每日新單字數量」（newWordsPerDay）仍是新字上限，比學部預設少時以少的為準。
export function studyPlan(settings = {}, level = '') {
  const base = LEVEL_PLANS[level] || LEVEL_PLANS['國中'];
  const total = intIn(settings.planTotal, PLAN_LIMITS.total) ? settings.planTotal : base.total;
  const legacyCap = intIn(settings.newWordsPerDay, [1, 30]) ? settings.newWordsPerDay : Infinity;
  const newMax = Math.min(total, intIn(settings.planNewMax, PLAN_LIMITS.newMax) ? settings.planNewMax : Math.min(base.newMax, legacyCap));
  const spots = Math.min(total, intIn(settings.planSpots, PLAN_LIMITS.spots) ? settings.planSpots : base.spots);
  const graduation = settings.planGrad === 'strict' ? 'strict' : 'standard';
  return { total, newMax, newMin: Math.min(base.newMin, newMax), spots, graduation, intervals: GRAD_INTERVALS[graduation] };
}

// 今天的任務怎麼排：先排抽查（畢業滿 SPOT_GAP_DAYS 的字），再排到期的複習，剩下的位置給新字。
// 新字至少 newMin 個，但複習積太多（排完今天還欠超過一天的量）時暫停保底，先把複習清掉。
// entries：{nextDate, level, grad}，可以帶其他欄位（例如 w）。
export function planDailyWords(entries, today, plan) {
  const spots = entries
    .filter(e => e && e.grad && typeof e.nextDate === 'string' && e.nextDate <= today)
    .sort(byDateThenLevel)
    .slice(0, plan.spots);
  const due = dueReviews(entries, today);
  const room = Math.max(0, plan.total - spots.length);
  const floor = due.length - (room - plan.newMin) > plan.total ? 0 : plan.newMin;
  const reviews = due.slice(0, Math.max(0, room - floor));
  const newCount = Math.max(0, Math.min(plan.newMax, room - reviews.length));
  return { spots, reviews, newCount, backlog: due.length - reviews.length };
}

// 做完任務後一個字的下一次複習。outcome：'ok' 答對、'miss' 答錯或按了還不熟、'skip' 在任務裡但沒考到。
// 沒考到的字不升級；新字答錯明天再來；複習答錯回到 2 天；最後一格答對就畢業，之後只會被抽查。
export function nextSR(cur, outcome, today, intervals = GRAD_INTERVALS.standard) {
  const top = intervals.length - 1;
  const at = lv => ({ level: lv, nextDate: dayShift(today, intervals[lv]) });
  const graduate = since => ({ level: top, grad: true, gradDate: since, nextDate: dayShift(today, SPOT_GAP_DAYS) });
  if (cur?.grad) {
    if (outcome === 'ok') return graduate(cur.gradDate || today);
    if (outcome === 'miss') return at(Math.min(SPOT_MISS_LEVEL, top));
    return { ...cur };
  }
  if (!cur || !(cur.level >= 0)) return outcome === 'ok' ? at(Math.min(1, top)) : at(0);
  const lv = Math.min(cur.level, top);
  if (outcome === 'ok') return lv >= top ? graduate(today) : at(lv + 1);
  if (outcome === 'miss') return at(Math.min(lv, 1));
  return { level: lv, nextDate: dayShift(today, intervals[0]) };
}

// 打怪：最後一關（魔王）優先用這個學生在本課程的複習本和常錯的字，其他關從課程隨機抽。
// 只看已經載入的 notebook、quiz_stats，不多讀資料。回傳出題順序和魔王關裡有幾個是學生自己的弱字。
export function battleWordOrder(courseWords, notebook, stats, { max = 15, perStage = 5, rand = Math.random } = {}) {
  const mix = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const nb = new Set(notebook || []);
  const n = Math.min(max, courseWords.length);
  if (!n) return { words: [], weak: 0 };
  const bossSize = n - perStage * (Math.ceil(n / perStage) - 1);
  const weak = mix(courseWords).map(w => {
    const s = stats?.[w.id], tries = s?.attempts || 0, wrong = tries - (s?.correct || 0);
    const often = tries > 0 && wrong > 0 && wrong / tries > 0.3;
    return { w, rank: (nb.has(w.id) ? 2 : 0) + (often ? 1 : 0), wrong };
  }).filter(x => x.rank > 0).sort((a, b) => b.rank - a.rank || b.wrong - a.wrong);
  const boss = weak.slice(0, bossSize).map(x => x.w), ids = new Set(boss.map(w => w.id));
  const rest = mix(courseWords.filter(w => !ids.has(w.id)));
  const front = rest.slice(0, n - bossSize), fill = rest.slice(n - bossSize, n - boss.length);
  return { words: [...front, ...mix([...boss, ...fill])], weak: boss.length };
}
