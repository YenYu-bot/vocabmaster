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
