// 第 4 批：我的學習、老師端的資料層和純函式。排名遮名字、成就、複習本一次改一次寫、老師課程指派的拒絕、
// 考試紀錄（老師只看自己班、學生只看自己）、兩個班的學生每班分開。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const RK = import('../platform/features/rank.mjs');
const AC = import('../platform/features/achievements.mjs');
const ME = import('../platform/features/me-data.mjs');
const AX = import('../platform/features/access.mjs');
const TD = import('../platform/features/teacher-data.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const today = () => '2026-12-23', NOW = Date.parse('2026-12-23T04:00:00Z');
const strict = async () => (await A).createAdapter('synthetic', { storage: memStorage(), today, now: () => NOW, strict: true });
const refused = (reason, code = 'permission-denied') => e => e.code === code && (!reason || e.reason === reason);

test('排名：名字照 VocabMaster rankName 遮；本週＝score − weekBase；自己顯示全名、只看這一班', async () => {
  const { rankName, rankWeek, weekGain, rankRows, rankSummary } = await RK;
  assert.equal(rankName('王小明'), '王○明'); assert.equal(rankName('歐陽小明'), '歐○明'); assert.equal(rankName('王明'), '王○'); assert.equal(rankName('王'), '王'); assert.equal(rankName(''), '');
  assert.equal(rankName('合成同學甲'), '合○甲');
  assert.equal(rankWeek(Date.parse('2026-12-21T16:00:00Z')), rankWeek(Date.parse('2026-12-27T15:59:00Z')), '台灣時間週一 00:00 換週');
  assert.notEqual(rankWeek(Date.parse('2026-12-27T15:59:00Z')), rankWeek(Date.parse('2026-12-27T16:00:00Z')));
  const w = rankWeek(NOW);
  assert.equal(weekGain({ score: 150, week: w, weekBase: 120 }, w), 30);
  assert.equal(weekGain({ score: 150, week: w - 1, weekBase: 120 }, w), 0, '上週的起點不算');
  const s = rankSummary({ id: 'x1', name: '王小明', score: 10, classes: ['A'], known: { a: 1, b: 1 }, completed: ['c'], week: w, weekBase: 0 });
  assert.equal(s.name, '王○明'); assert.equal(s.learned, 2); assert.equal(s.done, 1);
  const docs = [{ id: 'a', name: '王○明', score: 50, classes: ['A'], week: w, weekBase: 40 }, { id: 'b', name: '李○華', score: 80, classes: ['A'], week: w, weekBase: 80 }, { id: 'c', name: '陳○', score: 90, classes: ['B'] }];
  const rows = rankRows(docs, 'class', { classId: 'A', week: w, me: { id: 'a', name: '王小明' } });
  assert.deepEqual(rows.map(r => [r.id, r.name, r.pts]), [['b', '李○華', 80], ['a', '王小明', 50]]);
  assert.deepEqual(rankRows(docs, 'week', { classId: 'A', week: w, me: { id: 'a' } }).map(r => [r.id, r.pts]), [['a', 10], ['b', 0]]);
  assert.equal(rankRows(docs, 'school', { classId: 'A', week: w, me: { id: 'a' } }).length, 3);
});

test('排名的資料層：名字遮過；學生只能讀自己班；老師不能讀排名', async () => {
  const ad = await strict();
  ad.signIn('demo-s1');
  const docs = await ad.listRank('class', 'demo-A');
  assert.deepEqual(docs.map(d => d.id).sort(), ['demo-s1', 'demo-s3', 'demo-s4']);
  assert.ok(docs.every(d => /^合○[甲丙丁]$/.test(d.name)), '摘要裡的名字一律遮過（自己的全名只在畫面上換回來）');
  assert.deepEqual(Object.keys(docs[0]).sort(), ['classes', 'done', 'id', 'learned', 'name', 'score', 'updatedAt', 'week', 'weekBase'], '形狀照 vm_rank');
  await assert.rejects(ad.listRank('class', 'demo-B'), refused('other-class'));
  assert.equal((await ad.listRank('school', 'demo-A')).length, 5);
  ad.signIn('demo-t1');
  await assert.rejects(ad.listRank('class', 'demo-A'), refused('not-student'));
});

test('成就：定義照 VocabMaster ACHIEVEMENTS（id、門檻不變）；已拿到的保留；新達成的才寫', async () => {
  const { ACHIEVEMENTS, achievementList, earnAchievements, monsterDex, dexKinds, dexDefeats, MONSTERS } = await AC;
  assert.equal(ACHIEVEMENTS.length, 23);
  assert.deepEqual(ACHIEVEMENTS.slice(0, 13).map(a => a.id), ['first_day', 'three_days', 'seven_days', 'thirty_days', 'first_course', 'all_courses', 'words_50', 'words_200', 'words_500', 'first_try', 'perfect_quiz', 'score_100', 'score_500']);
  assert.equal(ACHIEVEMENTS.filter(a => a.long).length, 10);
  assert.equal(MONSTERS.length, 15);
  const dp = d => ({ ['demo-A_' + d]: { quizDone: true, finalPct: 100 } });
  const u = { score: 120, known: {}, daily_progress: { ...dp('2026-12-23'), ...dp('2026-12-22'), ...dp('2026-12-21') }, achievements: ['words_50'] };
  const list = achievementList(u, { today: '2026-12-23', courseCount: 3 }), by = id => list.find(a => a.id === id);
  assert.ok(by('first_day').done && by('three_days').done && by('first_try').done && by('score_100').done);
  assert.ok(by('words_50').done, '存過的成就保留（就算現在字數不夠）');
  assert.ok(!by('seven_days').done && !by('all_courses').done);
  assert.equal(by('perfect_quiz').n, 3, '有目標的成就顯示進度');
  const e = earnAchievements(u, { today: '2026-12-23', courseCount: 3 });
  assert.deepEqual(e.achievements.slice(0, 1), ['words_50'], '原本的先留著，新的接在後面');
  assert.deepEqual(e.achievements.slice(1).sort(), ['first_day', 'first_try', 'score_100', 'three_days'].sort());
  assert.equal(earnAchievements({ ...u, achievements: e.achievements }, { today: '2026-12-23', courseCount: 3 }), null, '沒有新的就不用寫');
  const dexU = { achievements: ['first_day', 'dex:slime:2026-12-01:3', 'dex:bat:2026-12-10:1'] };
  assert.deepEqual(monsterDex(dexU).slime, { first: '2026-12-01', n: 3 });
  assert.equal(dexKinds(dexU), 2); assert.equal(dexDefeats(dexU), 4);
  assert.ok(!earnAchievements({ achievements: [] }, { today: '2026-12-23' }), '空的帳號沒有成就');
});

test('複習本：加入、移出一次改一次寫（只改 notebook）；重複加入不寫；全部移出只移這班的字、只寫一次', async () => {
  const { notebookPatch, notebookClearPatch, notebookView } = await ME;
  const ad = await strict();
  ad.signIn('demo-s1');
  const u = await ad.getUser('demo-s1');
  assert.deepEqual(u.notebook, ['w-cA1-map']);
  assert.equal(notebookPatch(u, 'w-cA1-map', true), null, '已經在複習本：不用寫');
  assert.equal(notebookPatch(u, 'w-cA1-cat', false), null, '不在複習本：不用移出');
  const p = notebookPatch(u, 'w-cA1-cat', true);
  assert.deepEqual(Object.keys(p), ['notebook']);
  await ad.updateUser('demo-s1', p);
  assert.equal(ad.writeLog('demo-s1').length, 1); assert.deepEqual(ad.writeLog('demo-s1')[0].fields, ['notebook']);
  const u2 = await ad.getUser('demo-s1');
  assert.deepEqual(u2.notebook, ['w-cA1-map', 'w-cA1-cat']);
  await ad.updateUser('demo-s1', notebookPatch(u2, 'w-cA1-map', false));
  assert.deepEqual((await ad.getUser('demo-s1')).notebook, ['w-cA1-cat']); assert.equal(ad.writeLog('demo-s1').length, 2);
  const words = [{ id: 'w-cA1-cat', cid: 'cA1' }, { id: 'w-cS-star', cid: 'cS' }];
  const mixed = { notebook: ['w-cA1-cat', 'w-cB1-dog', 'w-cS-star'] };
  assert.deepEqual(notebookClearPatch(mixed, words), { notebook: ['w-cB1-dog'] }, '別班課程的字留著');
  assert.equal(notebookClearPatch({ notebook: ['w-cB1-dog'] }, words), null);
  assert.deepEqual(notebookView(mixed, words), { here: words, elsewhere: 1 });
});

test('單字本搜尋、狀態標籤（照 renderStuSearch）；複習排程只看這一班', async () => {
  const { searchWords, wordStatus, reviewBuckets } = await ME;
  const ws = [{ id: 'a', en: 'cat', zh: '貓' }, { id: 'b', en: 'panda', zh: '貓熊', ex: 'A big panda.' }, { id: 'c', en: 'dog', zh: '狗' }];
  assert.deepEqual(searchWords(ws, 'CAT').list.map(w => w.id), ['a']);
  assert.deepEqual(searchWords(ws, '貓').list.map(w => w.id), ['a', 'b']);
  assert.deepEqual(searchWords(ws, 'big').list.map(w => w.id), ['b'], '也搜例句');
  assert.ok(searchWords(ws, '  ').empty);
  const u = { known: { a: true, b: true, c: true }, sr: { A_a: { level: 5, grad: true, nextDate: '2027-02-01' }, A_b: { level: 4, nextDate: '2026-12-30' }, B_c: { level: 2, nextDate: '2026-12-23' }, c: { level: 0, nextDate: '2026-12-24' } } };
  assert.equal(wordStatus(u, 'A', 'a').text, '畢業'); assert.equal(wordStatus(u, 'A', 'b').text, '熟練');
  assert.equal(wordStatus(u, 'B', 'c').text, '複習中'); assert.equal(wordStatus(u, 'A', 'c').text, '學習中', 'A 班用舊的單字 ID 排程');
  assert.equal(wordStatus({ known: {} }, 'A', 'a').text, '未學習');
  const bA = reviewBuckets(u, { id: 'A', level: '國小' }, { planTotal: 10 }, ws, '2026-12-23');
  assert.deepEqual([bA.due, bA.tomorrow, bA.week, bA.later, bA.graduated, bA.total], [0, 1, 1, 0, 1, 3], 'A 班：A_ 開頭的和這班看得到的舊 key');
  const bB = reviewBuckets(u, { id: 'B', level: '國小' }, {}, [ws[2]], '2026-12-23');
  assert.deepEqual([bB.due, bB.total], [1, 2]);
});

test('老師課程指派（照 vmTeacherCourseOk、saveCourseClasses）：只改自己的班、別班照舊、至少留一班；未分派只有主管', async () => {
  const { courseClassChange, canEditCourse, AccessError } = await AX;
  const t1 = { id: 't1', role: 'teacher', assignedClasses: ['A'] }, admin = { id: 'ad', role: 'admin', isSuper: true }, student = { id: 's', role: 'student', classes: ['A'] };
  const known = ['A', 'B', 'C'], c = (id, classIds) => ({ id, classIds });
  assert.deepEqual(courseClassChange(t1, c('s', ['A', 'B']), ['B'], known), ['B'], '取消自己的班，別班留著');
  assert.deepEqual(courseClassChange(t1, c('a', ['A']), ['A'], known), ['A']);
  const why = (fn, reason, code = 'permission-denied') => assert.throws(fn, e => e instanceof AccessError && e.reason === reason && e.code === code);
  why(() => courseClassChange(t1, c('b', ['B']), ['A', 'B'], known), 'not-your-course');
  why(() => courseClassChange(t1, c('s', ['A', 'B']), ['A'], known), 'other-class');
  why(() => courseClassChange(t1, c('a', ['A']), ['A', 'C'], known), 'other-class');
  why(() => courseClassChange(t1, c('a', ['A']), [], known), 'keep-one', 'failed-precondition');
  why(() => courseClassChange(t1, c('u', []), ['A'], known), 'admin-only');
  why(() => courseClassChange(student, c('a', ['A']), ['A'], known), 'not-staff');
  why(() => courseClassChange(admin, c('a', ['A']), ['Z'], known), 'unknown-class', 'invalid-argument');
  assert.deepEqual(courseClassChange(admin, c('u', []), ['A', 'C'], known), ['A', 'C']);
  assert.deepEqual(courseClassChange(admin, c('a', ['A']), [], known), [], '主管可以全部取消');
  assert.ok(canEditCourse(t1, { classId: 'A' }), '舊資料只有 classId 也認得');
  assert.ok(!canEditCourse(t1, c('b', ['B'])) && canEditCourse(admin, c('b', ['B'])));
});

test('課程指派的資料層：老師改不了別班；改好以後學生看得到的課本跟著變', async () => {
  const { visibleCourses } = await A;
  const ad = await strict();
  await assert.rejects(ad.setCourseClasses('cA1', ['demo-A']), refused('not-staff'), '沒登入不能改');
  ad.signIn('demo-t1');
  await assert.rejects(ad.setCourseClasses('cB1', ['demo-B', 'demo-A']), refused('not-your-course'));
  await assert.rejects(ad.setCourseClasses('cS', ['demo-A']), refused('other-class'));
  await assert.rejects(ad.setCourseClasses('cU', ['demo-A']), refused('admin-only'));
  await assert.rejects(ad.setCourseClasses('cA1', []), refused('keep-one', 'failed-precondition'));
  assert.deepEqual(await ad.setCourseClasses('cS', ['demo-B']), ['demo-B']);
  const book = list => list.map(c => c.id).filter(id => !/^ph\d$/.test(id));   // 百宏自然拼讀那 5 本不在這個測試裡改
  assert.deepEqual(book(visibleCourses(await ad.getCourses(), 'demo-A')), ['cA1', 'cA2']);
  ad.signIn('demo-s1');
  await assert.rejects(ad.setCourseClasses('cS', ['demo-A', 'demo-B']), refused('not-staff'), '學生不能指派');
  ad.signIn('demo-admin');
  await ad.setCourseClasses('cU', ['demo-A']);
  assert.deepEqual(book(visibleCourses(await ad.getCourses(), 'demo-A')), ['cA1', 'cA2', 'cU']);
});

test('考試紀錄：學生只看自己的；老師只看自己負責的班；主管看全部', async () => {
  const ad = await strict();
  ad.signIn('demo-s1');
  await ad.saveExamRecord('demo-s1_AAAAAAAAAAAAAAAA', { studentId: 'demo-s1', classId: 'demo-A', courseId: 'cA1', range: 'x', total: 2, correct: 1, wrongIds: ['w-cA1-cat'] });
  assert.equal((await ad.listExamRecords('demo-s1')).length, 1);
  await assert.rejects(ad.listExamRecords('demo-s4'), refused('not-self'), '同班同學的也不行');
  await assert.rejects(ad.getExamRecord('demo-s4_SeedExamA1aaaaaa'), refused('not-self'));
  await assert.rejects(ad.saveExamRecord('demo-s4_BBBBBBBBBBBBBBBB', { studentId: 'demo-s4', classId: 'demo-A', courseId: 'cA1', range: 'x', total: 1, correct: 1, wrongIds: [] }), refused('not-self'), '不能幫別人交卷');
  assert.equal((await ad.getExamRecord('demo-s1_AAAAAAAAAAAAAAAA')).correct, 1);
  ad.signIn('demo-t1');
  const a = await ad.listClassExamRecords('demo-A');
  assert.deepEqual(a.map(r => r.studentId).sort(), ['demo-s1', 'demo-s4']);
  assert.ok(a.every(r => r.classId === 'demo-A'));
  await assert.rejects(ad.listClassExamRecords('demo-B'), refused('other-class'));
  await assert.rejects(ad.listClassExamRecords(), refused('other-class'), '老師不能不帶班');
  assert.equal((await ad.getExamRecord('demo-s4_SeedExamA1aaaaaa')).classId, 'demo-A', '自己班的那一場可以讀');
  await assert.rejects(ad.getExamRecord('demo-s5_SeedExamB1bbbbbb'), refused('not-self'));
  await assert.rejects(ad.listExamRecords('demo-s1'), refused('not-self'), '老師不用學生的方法讀');
  ad.signIn('demo-t2');
  assert.deepEqual((await ad.listClassExamRecords('demo-B')).map(r => r.studentId), ['demo-s5']);
  ad.signIn('demo-admin');
  assert.equal((await ad.listClassExamRecords()).length, 3);
  assert.equal((await ad.listClassExamRecords('demo-C')).length, 0);
  ad.signOut();
  await assert.rejects(ad.listExamRecords('demo-s1'), refused('signed-out', 'unauthenticated'), '沒登入：strict 一律拒絕');
});

test('老師只拿得到自己班的摘要；兩個班的學生（丙）每班分開', async () => {
  const ad = await strict();
  ad.signIn('demo-t1');
  assert.deepEqual((await ad.staffClasses()).map(c => c.id), ['demo-A']);
  const p = await ad.listClassProgress('demo-A', ['2026-12-22']);
  assert.deepEqual(p.map(x => x.id), ['demo-s1', 'demo-s3', 'demo-s4']);
  const d = p.find(x => x.id === 'demo-s4').days['2026-12-22'];
  assert.deepEqual(Object.keys(d).sort(), ['finalPct', 'quizCorrect', 'quizDone', 'quizStarted', 'quizTotal', 'started', 'studyDone', 'wrongWords'], '只有摘要欄位，沒有 sr、notebook、quiz_stats');
  assert.ok(!('sr' in p[0]) && !('notebook' in p[0]));
  await assert.rejects(ad.getUser('demo-s3'), refused('not-self'));
  ad.signIn('demo-admin');
  assert.deepEqual((await ad.staffClasses()).map(c => c.id), ['demo-A', 'demo-B', 'demo-C']);
  // 丙：A、B 兩班的錯題紀錄、拼讀技能、考試紀錄各自一份
  ad.signIn('demo-s3');
  await ad.savePracticeLog('demo-s3', 'demo-A', { mistakes: [{ id: 'w-cS-star', from: '課程練習', at: '2026-12-23' }], pending: { 'w-cS-star': { n: 1 } } });
  assert.deepEqual((await ad.getPracticeLog('demo-s3', 'demo-B')).mistakes, []);
  await ad.saveExamRecord('demo-s3_CCCCCCCCCCCCCCCC', { studentId: 'demo-s3', classId: 'demo-B', courseId: 'cB1', range: 'x', total: 1, correct: 0, wrongIds: ['w-cB1-dog'] });
  assert.equal((await ad.listExamRecords('demo-s3', 'demo-A')).length, 0);
  assert.equal((await ad.listExamRecords('demo-s3', 'demo-B')).length, 1);
  ad.signIn('demo-t1');
  assert.ok(!(await ad.listClassExamRecords('demo-A')).some(r => r.studentId === 'demo-s3'), 'T1 看不到丙在 B 班的考試');
  ad.signIn('demo-t2');
  assert.ok((await ad.listClassExamRecords('demo-B')).some(r => r.studentId === 'demo-s3'));
});

test('老師端的整理：今日狀態、易錯字（至少 3 人才排名、每人每天一次）、CSV 防公式', async () => {
  const { dayStatus, tallyWrong, csvLine, todayCounts, todayRows } = await TD;
  assert.equal(dayStatus({ quizDone: true }), 'done'); assert.equal(dayStatus({ studyDone: true }), 'studied');
  assert.equal(dayStatus({ started: true }), 'partial'); assert.equal(dayStatus(null), 'waiting');
  const P = (id, days) => ({ id, name: id, days });
  const rows = todayRows([P('b', { d1: { quizDone: true } }), P('a', { d1: null })], 'd1');
  assert.deepEqual(todayCounts(rows), { done: 1, doing: 0, waiting: 1, total: 2 });
  const cat = new Map([['x', { en: 'x' }], ['y', { en: 'y' }]]);
  const two = tallyWrong([P('a', { d1: { quizDone: true, wrongWords: ['x'] } }), P('b', { d1: { quizDone: true, wrongWords: ['x', 'y'] } })], ['d1'], cat);
  assert.equal(two.ranked, false, '2 個人不排名');
  const three = tallyWrong([P('a', { d1: { quizDone: true, wrongWords: ['x'] }, d2: { quizDone: true, wrongWords: ['x'] } }), P('b', { d1: { quizDone: true, wrongWords: ['x', 'y', 'z'] } }), P('c', { d1: { quizDone: true, wrongWords: [] } }), P('d', { d1: { studyDone: true, wrongWords: ['y'] } })], ['d1', 'd2'], cat);
  assert.ok(three.ranked);
  assert.deepEqual(three.rows.map(r => [r.id, r.n]), [['x', 3], ['y', 1]], '沒做完的不算；同一人不同天各算 1 次');
  assert.equal(three.unavailable, 1); assert.equal(three.complete, 4);
  assert.equal(tallyWrong([P('a', { d1: { quizDone: true, wrongWords: ['x', 'x'] } })], ['d1'], cat).evidence, 0, '重複的錯字清單不採用');
  assert.equal(csvLine(['=1+1', 'a"b', '-2', 3]), `"'=1+1","a""b","'-2","3"`);
});

test('全校摘要以總積分取前30，不暴露班級或獎勵明細', async () => {
 const {schoolRankSnapshot}=await import('../platform/features/rank.mjs');
 const base=Array.from({length:30},(_,i)=>({id:'s'+i,score:100+i,name:'測○生',classes:['A'],rewardTotal:0}));
 const rows=schoolRankSnapshot([...base,{id:'winner',name:'王小明',score:99,rewardTotal:100,classes:['B']}]);
 assert.equal(rows.length,30);
 assert.deepEqual(rows[0],{id:'winner',name:'王○明',score:199,learned:0,done:0});
 assert.ok(rows.every(r=>!('classes' in r)&&!('rewardTotal' in r)));
});
