// 新平台今日任務規則：積分只算第一次答對、訂正不加分、排程照 daily-task.js 的 nextSR、接續狀態檢查。
const test = require('node:test');
const assert = require('node:assert/strict');
const R = import('../platform/features/today-task.mjs');
const D = import('../modules/daily-task.js');
const P = import('../platform/features/today-plan.mjs');
const S = import('../platform/data/synthetic-seed.mjs');

const words = [
  { id: 'w1', cid: 'c', en: 'cat', zh: '貓', pos: 'n.' },
  { id: 'w2', cid: 'c', en: 'apple', zh: '蘋果', pos: 'n.' },
  { id: 'w3', cid: 'c', en: 'map', zh: '地圖', pos: 'n.' },
  { id: 'w4', cid: 'c', en: 'basket', zh: '籃子', pos: 'n.' },
];
const today = '2026-12-23';
const user = () => ({ score: 100, sr: { 'A_w2': { level: 1, nextDate: today }, 'A_w3': { level: 2, nextDate: today }, 'A_w4': { level: 5, grad: true, gradDate: '2026-10-01', nextDate: today } }, daily_progress: {}, quiz_stats: {}, notebook: [], known: {}, completed_courses: [] });

test('背誦：還不熟排到最後再一次，只多一次，算 forgot', async () => {
  const { startStudy, studyMark, studyFinished } = await R;
  let s = startStudy(words);
  s = studyMark(s, false);          // w1 還不熟
  s = studyMark(s, true); s = studyMark(s, true); s = studyMark(s, true);
  assert.equal(studyFinished(s), false);
  assert.equal(s.queue.at(-1), 'w1');
  s = studyMark(s, false);          // 第二次又不熟：不再排
  assert.equal(studyFinished(s), true);
  assert.deepEqual(s.forgot, ['w1']);
  assert.equal(s.queue.length, 5);
});

test('測驗題型照 VocabMaster taskBuildQuiz：新字選意思，複習字（level ≥ 1）每隔一個考拼字', async () => {
  const { buildQuiz, fillRenderer } = await R;
  let seq = 0; const rand = () => ((seq++ * 0.37) % 1);
  const q = buildQuiz(words, user(), 'A', { rand });
  assert.equal(q.length, 4);
  assert.equal(q.find(x => x[0] === 'w1')[1], 'mc', '新字只考選意思');
  const rev = q.filter(x => ['w2', 'w3', 'w4'].includes(x[0])).map(x => x[1]);
  assert.deepEqual(rev, ['mc', 'fill', 'mc'], '複習字輪流：第 2 個考拼字');
  assert.equal(fillRenderer('apple'), 'blocks', '兩拍、切法核對過的字用拼字積木');
  assert.equal(fillRenderer('cat'), 'spell', '一拍的字打字');
  assert.equal(buildQuiz(words, user(), 'A', { quizCount: 6 }).length, 6, 'quizCount 比字數多：洗兩輪補滿');
});

test('積分＝第一次答對 × 10；訂正不加分、不改排程；不另加完成課程獎勵', async () => {
  const { startQuiz, quizAnswer, startFix, fixAnswer, finishPatch, wrongList } = await R;
  const { nextSR, GRAD_INTERVALS } = await D;
  const u = user();
  let s = startQuiz(words, u, 'A', ['w1']);
  const order = s.quiz.map(q => q[0]);
  for (const id of order) s = quizAnswer(s, id !== 'w3', 'x');
  s = quizAnswer(s, true, 'extra');
  assert.equal(s.ans.length, 4, '答完就不能再記');
  assert.deepEqual(wrongList(s).map(x => x.id), ['w3']);
  s = startFix(s);
  s = fixAnswer(s, false); assert.deepEqual(s.fixQ.map(q => q[0]), ['w3'], '訂正答錯排到最後');
  s = fixAnswer(s, true); assert.equal(s.fixQ.length, 0); assert.deepEqual(s.fixed, ['w3']);
  const course = { id: 'c', name: 'U', classIds: ['A'] };
  const r = finishPatch({ st: s, user: u, classId: 'A', key: 'A_' + today, words, courses: [course], allWords: words, today, intervals: GRAD_INTERVALS.standard });
  assert.equal(r.gain, 30); assert.equal(r.patch.score, 130);
  assert.deepEqual(r.patch.completed_courses, ['c'], '完成課程照舊記錄');
  assert.deepEqual(r.completedNow, ['c']);
  const dp = r.patch.daily_progress['A_' + today];
  assert.equal(dp.quizDone, true); assert.equal(dp.quizCorrect, 3); assert.equal(dp.quizTotal, 4); assert.equal(dp.finalPct, 75);
  assert.deepEqual(dp.wrongWords, ['w3']); assert.deepEqual(dp.forgotIds.sort(), ['w1', 'w3']);
  assert.deepEqual(r.patch.notebook, ['w3'], '答錯的字進複習本');
  assert.equal(r.patch.quiz_stats.w3.attempts, 1); assert.equal(r.patch.quiz_stats.w3.correct, 0);
  // 排程：還不熟（w1 新字）→ 第 0 格；答錯的複習字 w3（lv2）→ min(lv,1)；答對 w2 → +1；畢業的 w4 答對仍畢業
  const S = r.patch.sr;
  assert.deepEqual(S.A_w1, nextSR(null, 'miss', today)); assert.equal(S.A_w1.level, 0);
  assert.deepEqual(S.A_w3, nextSR(u.sr.A_w3, 'miss', today)); assert.equal(S.A_w3.level, 1);
  assert.deepEqual(S.A_w2, nextSR(u.sr.A_w2, 'ok', today)); assert.equal(S.A_w2.level, 2);
  assert.equal(S.A_w4.grad, true);
});

test('最後一格答對就畢業；抽查答錯回到 4 天那格', async () => {
  const { startQuiz, quizAnswer, finishPatch } = await R;
  const { GRAD_INTERVALS, SPOT_MISS_LEVEL } = await D;
  const u = { ...user(), sr: { A_w1: { level: 5, nextDate: today }, A_w4: { level: 5, grad: true, gradDate: '2026-10-01', nextDate: today } } };
  const ws = [words[0], words[3]];
  let s = startQuiz(ws, u, 'A', []);
  for (const q of s.quiz) s = quizAnswer(s, q[0] === 'w1', '');
  const r = finishPatch({ st: s, user: u, classId: 'A', key: 'A_' + today, words: ws, courses: [], allWords: ws, today, intervals: GRAD_INTERVALS.standard });
  assert.equal(r.patch.sr.A_w1.grad, true); assert.deepEqual(r.graduated, ['w1']);
  assert.equal(r.patch.sr.A_w4.level, SPOT_MISS_LEVEL); assert.deepEqual(r.spotMissed, ['w4']);
});

test('背完寫的內容：studyDone、forgotIds、doneIds（老師看得到背完未測驗）', async () => {
  const { studyDonePatch } = await R;
  const p = studyDonePatch({ user: user(), key: 'A_' + today, words, forgot: ['w1'] });
  assert.deepEqual(Object.keys(p), ['daily_progress']);
  assert.deepEqual(p.daily_progress['A_' + today], { total: 4, done: 4, doneIds: ['w1', 'w2', 'w3', 'w4'], studyDone: true, quizDone: false, forgotIds: ['w1'] });
});

test('接續狀態：和今天的字對得上才接著做，壞掉或換了字就丟掉', async () => {
  const { startStudy, startQuiz, startFix, quizAnswer, validResume, whereText } = await R;
  const s = startStudy(words);
  assert.equal(validResume(s, words), s);
  assert.equal(validResume({ ...s, queue: ['zz'] }, words), null);
  assert.equal(validResume({ stage: 'quiz', quiz: [], ans: [] }, words), null);
  assert.equal(validResume('junk', words), null);
  let q = startQuiz(words, user(), 'A', []);
  q = quizAnswer(q, false, 'x');
  assert.match(whereText(q), /測驗第 2 \/ 4 題/);
  assert.equal(validResume(q, words), q);
  for (let i = 1; i < 4; i++) q = quizAnswer(q, true, '');
  const f = startFix(q);
  assert.equal(validResume(f, words), f);
  assert.match(whereText(f), /訂正還有 1 個字/);
  assert.equal(validResume({ ...f, ans: f.ans.slice(1) }, words), null, '訂正階段一定要有完整作答');
  assert.equal(validResume({ stage: 'done' }, words).stage, 'done');
});

test('排今天的字（合成資料）：照 planDailyWords，新字從最後學到的字往後接', async () => {
  const { planToday } = await P;
  const seed = await S;
  const courses = seed.COURSES.filter(c => c.classIds.includes('demo-A')).sort((a, b) => a.sortOrder - b.sortOrder);
  const ws = seed.WORDS.filter(w => courses.some(c => c.id === w.cid));
  const p = planToday({ user: seed.seedUser('demo-s1', today), classInfo: seed.CLASSES['demo-A'], settings: seed.CLASS_SETTINGS['demo-A'], courses, words: ws, today });
  assert.deepEqual(p.words.map(w => w.en), ['basket', 'rabbit', 'pen', 'cup', 'sun', 'hat', 'apple', 'map']);
  assert.equal(p.newIds.size, 4);
  assert.equal(p.key, 'demo-A_' + today);
  assert.ok(!p.words.some(w => w.cid === 'cX' || w.cid === 'cB1'), '沒有別班的字');
});
