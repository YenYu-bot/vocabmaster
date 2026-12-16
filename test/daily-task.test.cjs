const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stamp, stampApp } = require('../tools/stamp.cjs');
const task = import('../modules/daily-task.js');

test('Taiwan midnight, year boundary, and leap day', async () => {
  const { todayStr, dayShift, progressKey } = await task;
  assert.equal(todayStr(Date.parse('2026-12-31T15:59:59.999Z')), '2026-12-31');
  assert.equal(todayStr(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
  assert.equal(dayShift('2027-01-01', -1), '2026-12-31');
  assert.equal(dayShift('2028-03-01', -1), '2028-02-29');
  assert.equal(progressKey('國中-國一', '2027-01-01'), '國中-國一_2027-01-01');
  assert.equal(progressKey('', '2027-01-01'), '2027-01-01');
});

test('completed beats missing words, partial study resumes quiz only when words are present', async () => {
  const { dailyTaskState } = await task;
  assert.equal(dailyTaskState({ quizDone:true, finalPct:0 }, 0), 'done');
  assert.equal(dailyTaskState({ studyDone:true }, 0), 'none');
  assert.equal(dailyTaskState({ studyDone:true }, 5), 'quiz');
  assert.equal(dailyTaskState(null, 5), 'todo');
});

test('consecutive and weekly counts include legacy dates but never count two classes twice', async () => {
  const { streakDays, weekDoneDays } = await task;
  const student = { daily_progress: {
    '2026-12-27':{quizDone:true}, // Sunday
    '甲_2026-12-28':{quizDone:true},
    '乙_2026-12-28':{quizDone:true},
    '乙_2026-12-29':{quizDone:true},
    '乙_2026-12-30':{studyDone:true},
  } };
  assert.equal(streakDays(student, '2026-12-30'), 3);
  assert.equal(weekDoneDays(student, '2026-12-30'), 2);
  assert.equal(weekDoneDays(student, '2026-12-28'), 1);
  assert.equal(streakDays(student, '2026-12-31'), 0);
});

test('total and perfect task days count each date once, legacy keys included', async () => {
  const { doneDayCount } = await task;
  const student = { daily_progress: {
    '2026-12-01':{quizDone:true,finalPct:100},
    '甲_2026-12-02':{quizDone:true,finalPct:80},
    '乙_2026-12-02':{quizDone:true,finalPct:100},
    '甲_2026-12-03':{quizDone:true,finalPct:100},
    '乙_2026-12-03':{quizDone:true,finalPct:100},
    '甲_2026-12-04':{studyDone:true},
  } };
  assert.equal(doneDayCount(student), 3);
  assert.equal(doneDayCount(student, true), 3);
  assert.equal(doneDayCount({ daily_progress: { '甲_2026-12-02':{quizDone:true,finalPct:90} } }, true), 0);
  assert.equal(doneDayCount({}), 0);
});

const courses = [{id:'b'}, {id:'a'}];
const words = [
  {id:'a1',cid:'a',en:'same'},
  {id:'a2',cid:'a',en:'blue'},
  {id:'b1',cid:'b',en:'same'},
  {id:'b2',cid:'b',en:'pink'},
];

test('calendar scheduling keeps course order, de-duplication and date offset', async () => {
  const { calendarNewWordIds } = await task;
  const settings = {newWordsPerDay:1, startDate:'2026-12-31'};
  assert.deepEqual(calendarNewWordIds('2026-12-30', settings, courses, words), ['b1']);
  assert.deepEqual(calendarNewWordIds('2027-01-01', settings, courses, words), ['b2']);
  assert.deepEqual(calendarNewWordIds('2027-01-02', settings, courses, words), ['a2']);
  assert.deepEqual(calendarNewWordIds('2027-01-03', settings, courses, words), []);
});

test('progress-based assignment honors manual plan, never backfills gaps, and signals true exhaustion only', async () => {
  const { progressNewWords } = await task;
  const settings = {newWordsPerDay:1};
  assert.deepEqual(progressNewWords(settings, courses, words, {}), {ids:['b1'],exhausted:false});
  assert.deepEqual(progressNewWords(settings, courses, words, {b2:true}), {ids:['a2'],exhausted:false});
  assert.deepEqual(progressNewWords(settings, courses, words, {a2:true}), {ids:[],exhausted:false});
  assert.deepEqual(progressNewWords(settings, courses, words, {b1:true,b2:true,a2:true}), {ids:[],exhausted:true});
  assert.deepEqual(progressNewWords(settings, [], words, {}), {ids:[],exhausted:false});
  const plan = Array.from({length:100}, (_, i) => 'plan'+i);
  assert.deepEqual(progressNewWords({...settings,todayPlan:{wordIds:plan}}, courses, words, {}),
    {ids:plan.slice(0,60),exhausted:false});
  assert.deepEqual(progressNewWords({newWordsPerDay:25,todayPlan:{wordIds:plan}}, courses, words, {}),
    {ids:plan.slice(0,75),exhausted:false});
});

test('automatic daily quantities 1, 17 and 30 do not override a manual selection', async () => {
  const { progressNewWords } = await task;
  const bank = Array.from({length:40}, (_,i)=>({id:'w'+i,cid:'a',en:'word'+i}));
  for (const n of [1,17,30]) {
    assert.equal(progressNewWords({newWordsPerDay:n},courses,bank,{}).ids.length,n);
  }
  assert.deepEqual(progressNewWords({newWordsPerDay:1,todayPlan:{wordIds:['w1','w2','w3']}},courses,bank,{}).ids,
    ['w1','w2','w3']);
});

test('the app imports the current stamped module and index.html pins the current app', () => {
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(app, /from "\.\/modules\/daily-task\.js\?v=[0-9a-f]{10}"/);
  const staleApp = app.replace(/daily-task\.js\?v=[0-9a-f]+/, 'daily-task.js?v=0');
  assert.notEqual(app, staleApp);
  assert.equal(stampApp(staleApp), app);
  assert.equal(stamp(html), html);
});

test('reviews: overdue words come back oldest first, so words over the cap are not dropped', async () => {
  const { pickReviewWords } = await task;
  const today = '2027-01-10';
  const e = (id, nextDate, level) => ({ id, nextDate, level });
  const entries = [
    e('today-high', today, 4), e('today-low', today, 0),
    e('late-3', '2027-01-07', 4), e('late-1', '2027-01-09', 2),
    e('future', '2027-01-11', 1), e('no-date', '', 0), null,
  ];
  assert.deepEqual(pickReviewWords(entries, today, 3).map(x => x.id), ['late-3', 'late-1', 'today-low']);
  assert.deepEqual(pickReviewWords(entries, today, 20).map(x => x.id), ['late-3', 'late-1', 'today-low', 'today-high']);
  // 不限（0）：今天到期全收，逾期最多再加 overdueCap 個
  assert.deepEqual(pickReviewWords(entries, today, 0, 1).map(x => x.id), ['late-3', 'today-low', 'today-high']);
  assert.deepEqual(pickReviewWords([], today, 20), []);
});

test('reviews: a word squeezed out today is first in line tomorrow', async () => {
  const { pickReviewWords, dayShift } = await task;
  const day1 = '2027-01-10', day2 = dayShift(day1, 1);
  // 25 words due on day 1 with a cap of 20: the five highest levels miss day 1
  const entries = Array.from({ length: 25 }, (_, i) => ({ id: 'w' + i, nextDate: day1, level: i < 20 ? 0 : 4 }));
  const first = pickReviewWords(entries, day1, 20).map(x => x.id);
  assert.equal(first.length, 20);
  assert.ok(!first.includes('w24'));
  // Day 2: the 20 reviewed words moved forward; 10 new reviews are due on day 2
  const left = entries.filter(x => !first.includes(x.id));
  const fresh = Array.from({ length: 10 }, (_, i) => ({ id: 'n' + i, nextDate: day2, level: 0 }));
  const second = pickReviewWords([...left, ...fresh], day2, 20).map(x => x.id);
  assert.deepEqual(second.slice(0, 5), ['w20', 'w21', 'w22', 'w23', 'w24']);
  assert.equal(second.length, 15);
});

test('study plan: defaults by school level, class overrides, legacy new-word cap', async () => {
  const { studyPlan } = await task;
  const p = (s, l) => { const { total, newMax, newMin, spots, graduation } = studyPlan(s, l); return { total, newMax, newMin, spots, graduation }; };
  assert.deepEqual(p({}, '國小'), { total:20, newMax:8, newMin:2, spots:2, graduation:'standard' });
  assert.deepEqual(p({}, '國中'), { total:30, newMax:12, newMin:3, spots:3, graduation:'standard' });
  assert.deepEqual(p({}, '高中'), { total:40, newMax:20, newMin:5, spots:3, graduation:'standard' });
  assert.deepEqual(p({}, '未知'), p({}, '國中'));
  // 舊的每日新單字數量比學部預設少，以少的為準；比較多就照學部預設
  assert.equal(studyPlan({ newWordsPerDay:5 }, '國中').newMax, 5);
  assert.equal(studyPlan({ newWordsPerDay:20 }, '國小').newMax, 8);
  assert.equal(studyPlan({ newWordsPerDay:2 }, '高中').newMin, 2);
  // 老師在班級設定填的蓋過預設；不合理的值忽略
  assert.deepEqual(p({ planTotal:25, planNewMax:10, planSpots:0, planGrad:'strict', newWordsPerDay:5 }, '國小'),
    { total:25, newMax:10, newMin:2, spots:0, graduation:'strict' });
  assert.deepEqual(p({ planTotal:500, planNewMax:-1, planSpots:9, planGrad:'x' }, '國小'), p({}, '國小'));
  assert.equal(studyPlan({ planTotal:10, planNewMax:30 }, '高中').newMax, 10);
  assert.deepEqual(studyPlan({ planGrad:'strict' }, '國中').intervals, [1,2,4,7,15,30,60]);
  assert.deepEqual(studyPlan({}, '國中').intervals, [1,2,4,7,15,30]);
});

test('daily plan: spot checks and reviews first, new words fill the rest, floor pauses on a big backlog', async () => {
  const { studyPlan, planDailyWords } = await task;
  const today = '2027-03-10', plan = studyPlan({}, '國小'); // 20 total, new 2-8, 2 spots
  const rev = (n, date = today, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: 'r' + i, nextDate: date, level: 1, ...extra }));
  // 沒有複習：新字排滿上限
  assert.equal(planDailyWords([], today, plan).newCount, 8);
  // 少量複習：複習全排，新字補到上限
  let r = planDailyWords(rev(5), today, plan);
  assert.equal(r.reviews.length, 5); assert.equal(r.newCount, 8);
  // 複習多：複習先排，新字保底 2 個
  r = planDailyWords(rev(25), today, plan);
  assert.equal(r.reviews.length, 18); assert.equal(r.newCount, 2); assert.equal(r.backlog, 7);
  // 複習欠超過一天的量：先暫停新字
  r = planDailyWords(rev(45), today, plan);
  assert.equal(r.reviews.length, 20); assert.equal(r.newCount, 0); assert.equal(r.backlog, 25);
  // 畢業的字不當複習；到抽查日的最多抽 2 個，最早的先
  const grads = [
    { id:'g1', grad:true, level:5, nextDate:'2027-03-01' },
    { id:'g2', grad:true, level:5, nextDate:'2027-02-01' },
    { id:'g3', grad:true, level:5, nextDate:'2027-03-05' },
    { id:'g4', grad:true, level:5, nextDate:'2027-04-01' },
  ];
  r = planDailyWords([...grads, ...rev(3)], today, plan);
  assert.deepEqual(r.spots.map(e => e.id), ['g2', 'g1']);
  assert.equal(r.reviews.length, 3); assert.equal(r.newCount, 8);
  assert.ok(r.reviews.every(e => !e.grad));
  // 逾期最久的先排，同一天先排等級低的；還沒到期的不排
  r = planDailyWords([{ id:'a', nextDate:today, level:3 }, { id:'b', nextDate:'2027-03-01', level:2 }, { id:'c', nextDate:today, level:0 }, { id:'d', nextDate:'2027-03-11', level:0 }], today, plan);
  assert.deepEqual(r.reviews.map(e => e.id), ['b', 'c', 'a']);
  // 抽查數 0：不抽
  assert.equal(planDailyWords(grads, today, studyPlan({ planSpots:0 }, '國小')).spots.length, 0);
});

test('next review: only checked words move up, a correct 30-day review graduates, spot checks keep it honest', async () => {
  const { nextSR, GRAD_INTERVALS } = await task;
  const t = '2027-03-10', S = GRAD_INTERVALS.standard, X = GRAD_INTERVALS.strict;
  // 新字：答對 2 天後、答錯或沒考到明天
  assert.deepEqual(nextSR(null, 'ok', t, S), { level:1, nextDate:'2027-03-12' });
  assert.deepEqual(nextSR(null, 'miss', t, S), { level:0, nextDate:'2027-03-11' });
  assert.deepEqual(nextSR({ level:-1 }, 'skip', t, S), { level:0, nextDate:'2027-03-11' });
  // 複習答對升一格；答錯回 2 天；沒考到不升級、明天再排
  assert.deepEqual(nextSR({ level:2, nextDate:t }, 'ok', t, S), { level:3, nextDate:'2027-03-17' });
  assert.deepEqual(nextSR({ level:4, nextDate:t }, 'ok', t, S), { level:5, nextDate:'2027-04-09' });
  assert.deepEqual(nextSR({ level:4, nextDate:t }, 'miss', t, S), { level:1, nextDate:'2027-03-12' });
  assert.deepEqual(nextSR({ level:0, nextDate:t }, 'miss', t, S), { level:0, nextDate:'2027-03-11' });
  assert.deepEqual(nextSR({ level:3, nextDate:t }, 'skip', t, S), { level:3, nextDate:'2027-03-11' });
  // 30 天那格答對就畢業，60 天後才可能被抽查
  assert.deepEqual(nextSR({ level:5, nextDate:t }, 'ok', t, S), { level:5, grad:true, gradDate:t, nextDate:'2027-05-09' });
  // 嚴格：30 天答對還要再過 60 天那一關
  assert.deepEqual(nextSR({ level:5, nextDate:t }, 'ok', t, X), { level:6, nextDate:'2027-05-09' });
  assert.equal(nextSR({ level:6, nextDate:t }, 'ok', t, X).grad, true);
  // 嚴格改回標準：已在 60 天那格的字答對就畢業
  assert.equal(nextSR({ level:6, nextDate:t }, 'ok', t, S).grad, true);
  // 抽查：答對保持畢業、畢業日不變；答錯回 4 天那格；沒抽到原樣留著
  const g = { level:5, grad:true, gradDate:'2026-12-01', nextDate:t };
  assert.deepEqual(nextSR(g, 'ok', t, S), { level:5, grad:true, gradDate:'2026-12-01', nextDate:'2027-05-09' });
  assert.deepEqual(nextSR(g, 'miss', t, S), { level:2, nextDate:'2027-03-14' });
  assert.deepEqual(nextSR(g, 'skip', t, S), g);
});

test('new-word count from the plan, including zero, and manual plans unchanged', async () => {
  const { progressNewWords } = await task;
  const courses = [{ id:'c' }], words = Array.from({ length: 30 }, (_, i) => ({ id:'w' + i, cid:'c', en:'e' + i }));
  assert.equal(progressNewWords({ newWordsPerDay:20 }, courses, words, {}, 8).ids.length, 8);
  assert.equal(progressNewWords({ newWordsPerDay:20 }, courses, words, {}, 0).ids.length, 0);
  assert.equal(progressNewWords({ newWordsPerDay:20 }, courses, words, {}).ids.length, 20);
  assert.equal(progressNewWords({ newWordsPerDay:20, todayPlan:{ wordIds:['w1','w2','w3'] } }, courses, words, {}, 0).ids.length, 3);
});

test('old pickReviewWords never returns graduated words', async () => {
  const { pickReviewWords } = await task;
  const t = '2027-03-10';
  assert.deepEqual(pickReviewWords([{ id:'g', grad:true, nextDate:t }, { id:'r', nextDate:t }], t, 0).map(e => e.id), ['r']);
});

test('打怪：魔王關優先出學生本課程的複習本和常錯的字，其他關隨機', async () => {
  const { battleWordOrder } = await import('../modules/daily-task.js');
  const words = Array.from({ length: 20 }, (_, i) => ({ id: 'w' + i }));
  let x = 7; const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const stats = { w3: { attempts: 5, correct: 1 }, w4: { attempts: 4, correct: 3 }, w5: { attempts: 3, correct: 3 }, w9: { attempts: 2, correct: 0 } };
  const r = battleWordOrder(words, ['w1', 'w2', 'wOther'], stats, { rand });
  assert.equal(r.words.length, 15);
  assert.equal(new Set(r.words.map(w => w.id)).size, 15);
  const boss = r.words.slice(10).map(w => w.id).sort();
  // 複習本 2 個 + 答錯超過三成的 2 個（w4 只錯一成，w5 全對不算）
  assert.deepEqual(boss.filter(id => ['w1', 'w2', 'w3', 'w9'].includes(id)), ['w1', 'w2', 'w3', 'w9']);
  assert.equal(r.weak, 4);
  // 弱字不夠就用其他字補滿魔王關
  assert.equal(boss.length, 5);
  // 沒有弱字：照舊隨機 15 個
  const plain = battleWordOrder(words, [], {}, { rand });
  assert.equal(plain.weak, 0); assert.equal(plain.words.length, 15);
  // 字少於一關：整場都是魔王關，弱字一定在裡面
  const few = battleWordOrder(words.slice(0, 4), ['w2'], {}, { rand });
  assert.equal(few.words.length, 4); assert.ok(few.words.some(w => w.id === 'w2')); assert.equal(few.weak, 1);
  // 弱字比魔王關多：先放複習本，再放錯最多的
  const many = battleWordOrder(words, ['w10', 'w11', 'w12'], { w13: { attempts: 9, correct: 0 }, w14: { attempts: 2, correct: 1 }, w15: { attempts: 9, correct: 1 } }, { rand });
  assert.deepEqual(many.words.slice(10).map(w => w.id).sort(), ['w10', 'w11', 'w12', 'w13', 'w15']);
  // 7 個字：兩關，魔王關只有 2 個
  const seven = battleWordOrder(words.slice(0, 7), ['w6', 'w5', 'w4'], {}, { rand });
  assert.equal(seven.words.length, 7); assert.equal(seven.weak, 2);
  assert.ok(seven.words.slice(5).every(w => ['w4', 'w5', 'w6'].includes(w.id)));
});
