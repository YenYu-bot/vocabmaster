// P0-1：學習紀錄的原子提交（features/user-commit.mjs、data/synthetic.mjs commit*）。
// 兩個資料層實例共用同一份儲存＝同一個瀏覽器的兩個分頁；各自先讀一份（舊快照），再各自提交。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const UC = import('../platform/features/user-commit.mjs');
const DT = import('../modules/daily-task.js');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const TODAY = '2026-12-23';
const today = () => TODAY;
// 一次全對的今日任務 delta
async function delta(ad, uid, classId, { wrong = [] } = {}) {
  const { GRAD_INTERVALS } = await DT;
  const courses = (await ad.getCourses()).filter(c => c.classIds.includes(classId));
  const words = await ad.getWords(courses.map(c => c.id));
  const batch = words.slice(0, 5).map(w => w.id);
  const quiz = batch.map(id => [id, 'mc']);
  return { key: classId + '_' + TODAY, classId, today: TODAY, intervals: GRAD_INTERVALS.standard,
    st: { quiz, ans: quiz.map((q, i) => ({ ok: !wrong.includes(i), given: '' })), forgot: [] }, wordIds: batch,
    courseWords: courses.map(c => ({ id: c.id, wordIds: words.filter(w => w.cid === c.id).map(w => w.id) })), courseCount: courses.length };
}
async function twoTabs(uid) {
  const { createAdapter } = await A;
  const s = memStorage();
  const a = createAdapter('synthetic', { storage: s, today }), b = createAdapter('synthetic', { storage: s, today });
  a.signIn(uid); b.signIn(uid);
  return { s, a, b, staleA: await a.getUser(uid), staleB: await b.getUser(uid) };
}

test('丙兩個分頁兩個班：先後提交，分數相加、兩班紀錄和排程都在', async () => {
  const { a, b, staleA } = await twoTabs('demo-s3');
  assert.equal(staleA.score, 200);
  const rA = await a.commitDailyTask('demo-s3', await delta(a, 'demo-s3', 'demo-A'));
  const rB = await b.commitDailyTask('demo-s3', await delta(b, 'demo-s3', 'demo-B', { wrong: [4] }));
  assert.equal(rA.applied, true); assert.equal(rB.applied, true);
  assert.equal(rA.gain, 50); assert.equal(rB.gain, 40);
  const u = await a.getUser('demo-s3');
  assert.equal(u.score, 290);
  assert.equal(u.daily_progress['demo-A_' + TODAY].quizDone, true);
  assert.equal(u.daily_progress['demo-B_' + TODAY].quizDone, true);
  assert.ok(Object.keys(staleA.sr).every(k => u.sr[k]), '原本的排程都在');
  assert.ok(Object.keys(u.sr).some(k => k.startsWith('demo-A_')) && Object.keys(u.sr).some(k => k.startsWith('demo-B_')));
  assert.deepEqual(rB.user, u, '回傳寫完後最新的整份');
});

test('同一班重送、另一個分頁再送：只加一次，不覆寫第一次的紀錄', async () => {
  const { a, b } = await twoTabs('demo-s1');
  const d = await delta(a, 'demo-s1', 'demo-A', { wrong: [1] });
  const r1 = await a.commitDailyTask('demo-s1', d);
  const after = await a.getUser('demo-s1');
  const r2 = await a.commitDailyTask('demo-s1', d);
  const r3 = await b.commitDailyTask('demo-s1', await delta(b, 'demo-s1', 'demo-A'));
  assert.equal(r1.applied, true); assert.equal(r2.applied, false); assert.equal(r3.applied, false);
  assert.deepEqual(await a.getUser('demo-s1'), after);
  assert.equal(after.score, 120 + 40);
  assert.equal(a.writeLog('demo-s1').length, 1, '沒有寫的就不記寫入');
});

test('背完：不會把已經完成的那一天改回還沒測驗；只動這一班這一天', async () => {
  const { a, b } = await twoTabs('demo-s3');
  await a.commitDailyTask('demo-s3', await delta(a, 'demo-s3', 'demo-A'));
  const r = await b.commitStudyDone('demo-s3', { classId: 'demo-A', key: 'demo-A_' + TODAY, wordIds: ['w-cS-star'], forgot: [] });
  assert.equal(r.applied, false);
  assert.equal((await a.getUser('demo-s3')).daily_progress['demo-A_' + TODAY].quizDone, true);
  const r2 = await b.commitStudyDone('demo-s3', { classId: 'demo-B', key: 'demo-B_' + TODAY, wordIds: ['w-cS-star'], forgot: [] });
  assert.equal(r2.applied, true);
  const u = await a.getUser('demo-s3');
  assert.equal(u.daily_progress['demo-A_' + TODAY].quizDone, true, 'A 班的完成紀錄還在');
  assert.equal(u.daily_progress['demo-B_' + TODAY].studyDone, true);
  await assert.rejects(b.commitStudyDone('demo-s3', { classId: 'demo-C', key: 'demo-C_' + TODAY, wordIds: [], forgot: [] }), e => e.reason === 'other-class');
});

test('複習本：在最新的那一份上加入、移出', async () => {
  const { a, b, staleB } = await twoTabs('demo-s1');
  await a.commitNotebook('demo-s1', { add: ['w-cA1-cat'] });
  assert.ok(!staleB.notebook.includes('w-cA1-cat'));
  await b.commitNotebook('demo-s1', { add: ['w-cA1-hat'] });
  assert.deepEqual((await a.getUser('demo-s1')).notebook, ['w-cA1-map', 'w-cA1-cat', 'w-cA1-hat']);
  await b.commitNotebook('demo-s1', { remove: ['w-cA1-map'] });
  assert.deepEqual((await a.getUser('demo-s1')).notebook, ['w-cA1-cat', 'w-cA1-hat']);
  const r = await b.commitNotebook('demo-s1', { add: ['w-cA1-cat'] });
  assert.equal(r.applied, false, '已經在複習本：不寫');
});

test('寫不進去要丟錯（不能假裝存好），再送一次只加一次', async () => {
  const { createAdapter } = await A;
  const s = memStorage(), real = s.setItem;
  const ad = createAdapter('synthetic', { storage: s, today }); ad.signIn('demo-s2'); await ad.getUser('demo-s2');
  let fail = true;
  s.setItem = (k, v) => { if (fail && /synthetic\.user\./.test(k)) { fail = false; throw new Error('quota'); } return real(k, v); };
  const d = await delta(ad, 'demo-s2', 'demo-B');
  await assert.rejects(ad.commitDailyTask('demo-s2', d), e => e.code === 'unavailable');
  assert.equal((await ad.getUser('demo-s2')).score, 80);
  assert.equal((await ad.commitDailyTask('demo-s2', d)).applied, true);
  assert.equal((await ad.commitDailyTask('demo-s2', d)).applied, false);
  assert.equal((await ad.getUser('demo-s2')).score, 130);
});

test('壞掉的 delta、別人的帳號、別班：拒絕', async () => {
  const { createAdapter } = await A;
  const { dailyDeltaProblem } = await UC;
  const ad = createAdapter('synthetic', { storage: memStorage(), today, strict: true });
  ad.signIn('demo-s1');
  const d = await delta(ad, 'demo-s1', 'demo-A');
  assert.equal(dailyDeltaProblem(d), '');
  assert.match(dailyDeltaProblem({ ...d, key: 'demo-B_' + TODAY }), /bad key/);
  assert.match(dailyDeltaProblem({ ...d, today: '2026-12-22' }), /bad day/);
  assert.match(dailyDeltaProblem({ ...d, wordIds: d.wordIds.slice(1) }), /not in batch/);
  await assert.rejects(ad.commitDailyTask('demo-s1', { ...d, key: 'demo-B_' + TODAY, classId: 'demo-B' }), e => e.reason === 'other-class');
  await assert.rejects(ad.commitDailyTask('demo-s2', d), e => e.reason === 'not-self');
  await assert.rejects(ad.commitNotebook('demo-s2', { add: ['x'] }), e => e.reason === 'not-self');
});

test('老師朗讀：只有這班的學生送得出去、只有這班的老師主管讀得到；可以清掉', async () => {
  const { createAdapter } = await A;
  const s = memStorage();
  const stu = createAdapter('synthetic', { storage: s, today, strict: true }), t1 = createAdapter('synthetic', { storage: s, today, strict: true }), t2 = createAdapter('synthetic', { storage: s, today, strict: true });
  stu.signIn('demo-s1'); t1.signIn('demo-t1'); t2.signIn('demo-t2');
  await assert.rejects(stu.postReadAloudCue('demo-B', 'cat'), e => e.reason === 'other-class');
  await stu.postReadAloudCue('demo-A', 'cat');
  assert.equal((await t1.readAloudCue()).word, 'cat');
  await assert.rejects(t2.readAloudCue(), e => e.reason === 'other-class');
  await assert.rejects(stu.readAloudCue(), e => e.reason === 'not-staff');
  await assert.rejects(t1.postReadAloudCue('demo-A', 'cat'), e => e.reason === 'not-self');
  stu.clearReadAloudCue();
  assert.equal(await t1.readAloudCue(), null);
});

test('正式資料層的空殼也有原子提交和老師朗讀的方法（呼叫就丟錯，不連網路）', async () => {
  const { createAdapter } = await A;
  const ad = createAdapter('vocabmaster');
  for (const m of ['commitStudyDone', 'commitDailyTask', 'commitNotebook', 'watchUser', 'postReadAloudCue', 'readAloudCue', 'clearReadAloudCue']) assert.throws(() => ad[m](), /還沒接上/);
});
