// 新平台課程練習：考試紀錄的形狀、ID、重複寫入拒絕；練習不碰積分和複習排程；單元／規則組選字；每個班看到的課本（含兩班的學生）；錯題紀錄分開存。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const A = import('../platform/data/adapter.mjs');
const ST = import('../platform/data/store.mjs');
const SEED = import('../platform/data/synthetic-seed.mjs');
const SEL = import('../platform/features/course-select.mjs');
const SES = import('../platform/features/course-session.mjs');
const EX = import('../platform/features/exam-record.mjs');
const PL = import('../platform/features/practice-log.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const today = () => '2026-12-23';
const rec = (o = {}) => ({ studentId: 'demo-s1', classId: 'demo-A', courseId: 'cA1', range: '合成 A 課本 1・Unit 1', total: 4, correct: 3, wrongIds: ['w-cA1-cat'], ...o });

test('考試 ID：學號_16 碼英數，每次不同；測試用 rand 可重現', async () => {
  const { newExamId, EXAM_ID_RE } = await EX;
  const a = newExamId('demo-s1'), b = newExamId('demo-s1');
  assert.match(a, /^demo-s1_[A-Za-z0-9]{16}$/); assert.notEqual(a, b);
  assert.equal(EXAM_ID_RE.exec(a)[1], 'demo-s1');
  let x = 0; const r = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  x = 1; const c = newExamId('s', r); x = 1; assert.equal(newExamId('s', r), c);
  assert.throws(() => newExamId(''), /bad studentId/); assert.throws(() => newExamId('a/b'), /bad studentId/);
});

test('考試紀錄：從作答算出第一次答對和答錯的字（不重複），沒有 completedAt', async () => {
  const { buildExamRecord, examRecordProblem, newExamId } = await EX;
  const qs = [['w1', 'mc'], ['w2', 'type'], ['w3', 'mc'], ['w2', 'mc']], ans = [{ ok: true }, { ok: false }, { ok: true }, { ok: false }];
  const r = buildExamRecord({ studentId: 'u', classId: 'A', courseId: 'c', range: 'x'.repeat(200), qs, ans });
  assert.deepEqual(Object.keys(r).sort(), ['classId', 'correct', 'courseId', 'range', 'studentId', 'total', 'wrongIds']);
  assert.equal(r.total, 4); assert.equal(r.correct, 2); assert.deepEqual(r.wrongIds, ['w2']); assert.equal(r.range.length, 120);
  assert.equal(examRecordProblem(newExamId('u'), r), '');
});

test('考試紀錄形狀檢查（和草稿規則一樣）', async () => {
  const { examRecordProblem } = await EX;
  const id = 'demo-s1_ABCDEFGHijklmnop';
  assert.equal(examRecordProblem(id, rec()), '');
  assert.match(examRecordProblem('demo-s1_short', rec()), /16/);
  assert.match(examRecordProblem('demo-s2_ABCDEFGHijklmnop', rec()), /start with the studentId/);
  assert.match(examRecordProblem(id, { ...rec(), score: 10 }), /fields must be exactly/);
  assert.match(examRecordProblem(id, { ...rec(), completedAt: 1 }), /fields must be exactly/, '前端不能自己填完成時間');
  assert.match(examRecordProblem(id, rec({ total: 0, correct: 0, wrongIds: [] })), /total/);
  assert.match(examRecordProblem(id, rec({ total: 51, correct: 51, wrongIds: [] })), /total/);
  assert.match(examRecordProblem(id, rec({ correct: 5 })), /correct/);
  assert.match(examRecordProblem(id, rec({ correct: 1.5 })), /correct/);
  assert.match(examRecordProblem(id, rec({ wrongIds: ['a', 'a'] , correct: 2 })), /unique/);
  assert.match(examRecordProblem(id, rec({ wrongIds: ['a', 'b'] })), /too many/);
  assert.match(examRecordProblem(id, rec({ range: 'x'.repeat(121) })), /120/);
  assert.match(examRecordProblem(id, rec({ classId: '' })), /classId/);
});

test('合成資料層：考試紀錄只能新增一次，資料層補完成時間；不同班、沒分派的課本都拒絕', async () => {
  const { createAdapter } = await A;
  let clock = 1000;
  const ad = createAdapter('synthetic', { storage: memStorage(), today, now: () => clock });
  const id = 'demo-s1_ABCDEFGHijklmnop';
  const saved = await ad.saveExamRecord(id, rec());
  assert.equal(saved.completedAt, 1000);
  assert.deepEqual(Object.keys(saved).sort(), ['classId', 'completedAt', 'correct', 'courseId', 'range', 'studentId', 'total', 'wrongIds']);
  clock = 2000;
  await assert.rejects(ad.saveExamRecord(id, rec({ correct: 4, wrongIds: [] })), e => e.code === 'already-exists');
  assert.equal((await ad.getExamRecord(id)).correct, 3, '第二次寫入不會改到原本的紀錄');
  await assert.rejects(ad.saveExamRecord('demo-s1_ABCDEFGHijklmnoq', rec({ classId: 'demo-B' })), /not in this class/);
  await assert.rejects(ad.saveExamRecord('demo-s1_ABCDEFGHijklmnoq', rec({ courseId: 'cB1' })), /not assigned/);
  await assert.rejects(ad.saveExamRecord('demo-s2_ABCDEFGHijklmnoq', rec()), /start with the studentId/);
  await ad.saveExamRecord('demo-s3_ABCDEFGHijklmnoq', rec({ studentId: 'demo-s3', classId: 'demo-B', courseId: 'cB1' }));
  assert.equal((await ad.listExamRecords('demo-s1')).length, 1);
  assert.equal((await ad.listExamRecords('demo-s3', 'demo-A')).length, 0, '丙在 A 班看不到 B 班的考試');
  assert.equal((await ad.listExamRecords('demo-s3', 'demo-B')).length, 1);
  assert.equal(await ad.getExamRecord('nope'), null);
});

test('考試和練習不碰學生資料：課程練習的程式不呼叫 updateUser，也不寫 score、sr、daily_progress、quiz_stats、notebook', () => {
  const dir = path.join(__dirname, '..', 'platform');
  const files = ['views/course.mjs', 'views/course-run.mjs', 'views/course-games.mjs', 'views/course-quest.mjs', 'features/course-select.mjs', 'features/course-session.mjs', 'features/exam-record.mjs', 'features/practice-log.mjs', 'ui/questions-course.mjs'];
  for (const f of files) {
    const t = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/updateUser|applyPatch|setUser|commit(DailyTask|StudyDone|Notebook)/.test(t), f + ' 不能寫學生資料');
    assert.ok(!/\.(score|sr|daily_progress|quiz_stats|notebook|known|completed_courses)\s*=[^=]/.test(t), f + ' 不能改積分或排程');
  }
});

test('合成資料層：錯題紀錄每個帳號、每個班分開存，不寫學生資料', async () => {
  const { createAdapter } = await A;
  const { addMistakes, markFixed, pendingIds } = await PL;
  const storage = memStorage();
  const ad = createAdapter('synthetic', { storage, today });
  const before = await ad.getUser('demo-s3');
  await ad.savePracticeLog('demo-s3', 'demo-A', addMistakes(await ad.getPracticeLog('demo-s3', 'demo-A'), ['w1', 'w2'], { from: '課程練習', at: '2026-12-23' }));
  assert.deepEqual(pendingIds(await ad.getPracticeLog('demo-s3', 'demo-A')).sort(), ['w1', 'w2']);
  assert.deepEqual(pendingIds(await ad.getPracticeLog('demo-s3', 'demo-B')), [], '丙在 B 班是另一份');
  assert.deepEqual(pendingIds(await ad.getPracticeLog('demo-s1', 'demo-A')), [], '甲看不到丙的');
  const fixed = markFixed(await ad.getPracticeLog('demo-s3', 'demo-A'), 'w1');
  await ad.savePracticeLog('demo-s3', 'demo-A', fixed);
  const L = await ad.getPracticeLog('demo-s3', 'demo-A');
  assert.deepEqual(pendingIds(L), ['w2']); assert.equal(L.mistakes.length, 2, '訂正後錯題紀錄保留');
  await assert.rejects(ad.savePracticeLog('demo-s2', 'demo-A', L), /not in this class/);
  assert.deepEqual(await ad.getUser('demo-s3'), before);
  assert.equal(ad.writeLog('demo-s3').length, 0);
});

test('錯題紀錄規則：最多 50 筆；魔王關已訂正的字不放進待訂正', async () => {
  const { addMistakes, emptyLog, pendingIds } = await PL;
  let l = emptyLog();
  for (let i = 0; i < 30; i++) l = addMistakes(l, ['a' + i, 'b' + i], { from: 'x', at: 'd' });
  assert.equal(l.mistakes.length, 50); assert.equal(l.mistakes[0].id, 'b29', '最新的在最前面');
  const q = addMistakes(emptyLog(), ['z'], { from: '單元闖關', at: 'd', pend: false });
  assert.equal(q.mistakes.length, 1); assert.deepEqual(pendingIds(q), []);
});

test('單元和發音規則組：照課程 units 順序；沒標單元、規則的舊資料放進「全部單字」「單字」', async () => {
  const { COURSES, WORDS } = await SEED;
  const { courseUnits, unitIds, DEFAULT_RULE } = await SEL;
  const cA1 = COURSES.find(c => c.id === 'cA1');
  const us = courseUnits(cA1, WORDS);
  assert.deepEqual(us.map(u => u.name), ['Unit 1', 'Unit 2']);
  assert.equal(us[0].lesson, null, 'P1-3：合成課本不再接自然拼讀的堂次（堂次只在百宏自然拼讀那 5 本）');
  assert.deepEqual(us[0].groups.map(g => g.rule), ['-at', '-ap', '-ag', '-un']);
  assert.deepEqual(us[0].groups[0].ids, ['w-cA1-cat', 'w-cA1-hat']);
  assert.deepEqual(unitIds(us[1]), ['w-cA1-apple', 'w-cA1-basket', 'w-cA1-rabbit']);
  const old = courseUnits({ id: 'cX', name: 'C' }, WORDS);
  assert.equal(old.length, 1); assert.equal(old[0].name, '全部單字'); assert.equal(old[0].groups[0].rule, DEFAULT_RULE);
  const mixed = courseUnits({ id: 'm', units: [{ id: 'u1', name: 'U1' }] }, [{ id: 'a', cid: 'm', unit: 'u1' }, { id: 'b', cid: 'm' }, { id: 'c', cid: 'm', unit: 'nope' }]);
  assert.deepEqual(mixed.map(u => [u.name, unitIds(u)]), [['U1', ['a']], ['其他單字', ['b', 'c']]]);
  assert.equal(courseUnits({ id: 'e', units: [{ id: 'u1' }] }, []).length, 0, '沒有字的單元不顯示');
});

test('選字：整課、規則組、挑單字、題數、打亂；考試最多 50 題；範圍文字 120 字內', async () => {
  const { COURSES, WORDS } = await SEED;
  const S = await SEL, { picksFromIds } = await import('../platform/features/course-picks.mjs');
  const pk = (units, sel) => picksFromIds(units, [...sel]);   // platform-12：範圍文字從選取（哪一課選了哪個字）算
  const cA1 = COURSES.find(c => c.id === 'cA1'), us = S.courseUnits(cA1, WORDS);
  let sel = new Set(S.unitIds(us[0]));
  sel = S.toggleIds(sel, us[0].groups[0].ids, false);
  assert.deepEqual(S.selectedIds(us, sel), ['w-cA1-map', 'w-cA1-bag', 'w-cA1-sun']);
  assert.equal(S.rangeLabel(cA1, us, pk(us, sel)), '合成 A 課本 1・Unit 1（-ap、-ag、-un）');
  sel = S.toggleIds(sel, S.unitIds(us[1]));
  assert.equal(S.rangeLabel(cA1, us, pk(us, sel)), '合成 A 課本 1・Unit 1（-ap、-ag、-un）、Unit 2');
  assert.deepEqual(S.rangeChip(cA1, us, pk(us, sel)), ['合成 A 課本 1', '2 課']);
  assert.equal(S.toggleIds(sel, S.unitIds(us[1])).size, 3, '整課都選了再點一次是取消');
  assert.deepEqual(S.sessionIds(us, sel, { count: '2' }), ['w-cA1-map', 'w-cA1-bag']);
  assert.deepEqual(S.sessionIds(us, sel, { shuffle: true }, ids => ids.slice().reverse()).at(0), 'w-cA1-rabbit');
  assert.equal(S.cleanSelection(new Set(['w-cB1-dog', 'w-cA1-map']), us).size, 1, '別本課本的字不算');
  const big = [{ id: 'u', name: 'U', groups: [{ rule: 'r', ids: Array.from({ length: 80 }, (_, i) => 'w' + i) }] }];
  const all = new Set(big[0].groups[0].ids);
  assert.equal(S.sessionIds(big, all, { exam: true }).length, 50);
  assert.equal(S.sessionIds(big, all, {}).length, 80);
  const longName = { id: 'L', name: '長'.repeat(130) };
  assert.ok(S.rangeLabel(longName, big, pk(big, all)).length <= 120);
});

test('每個班看得到的課本；沒分派的只留名字（鎖住）；兩班的學生每班不同', async () => {
  const { createAdapter, visibleCourses, lockedCourses } = await A;
  const ad = createAdapter('synthetic', { storage: memStorage(), today });
  const all = await ad.getCourses();
  const acc = await ad.getAccount('demo-s3');
  assert.deepEqual(acc.classes, ['demo-A', 'demo-B']);
  // P1-3：另外有百宏自然拼讀 5 本（ph1～ph5）：第 1～4 段兩班都有，第 5 段只有 A 班
  assert.deepEqual(visibleCourses(all, 'demo-A').map(c => c.id), ['cS', 'cA1', 'cA2', 'ph1', 'ph2', 'ph3', 'ph4', 'ph5']);
  assert.deepEqual(lockedCourses(all, 'demo-A').map(c => c.id), ['cB1', 'cX']);
  assert.deepEqual(visibleCourses(all, 'demo-B').map(c => c.id), ['cS', 'cB1', 'ph1', 'ph2', 'ph3', 'ph4']);
  assert.deepEqual(lockedCourses(all, 'demo-B').map(c => c.id).sort(), ['cA1', 'cA2', 'cX', 'ph5']);
  for (const c of lockedCourses(all, 'demo-A')) assert.deepEqual(Object.keys(c).sort(), ['id', 'locked', 'name', 'sortOrder'], '鎖住的課本不帶分派班級或單字');
});

test('出題、作答、接續：考試選意思和打字輪流；答過的題不能重答；提前交卷沒答的算錯', async () => {
  const S = await SES;
  const qs = S.buildQuestions('exam', 'exam', ['a', 'b', 'c']);
  assert.deepEqual(qs, [['a', 'mc'], ['b', 'type'], ['c', 'mc']]);
  assert.deepEqual(S.buildQuestions('p', 'pic', ['a']), [['a', 'pic']]);
  let st = { kind: 'exam', examId: 'u_ABCDEFGHijklmnop', qs, ans: [] };
  st = S.answer(S.answer(st, true, 'x'), false, 'y');
  assert.equal(S.firstTry(st), 1); assert.deepEqual(S.wrongIds(st), ['b']);
  const e = S.submitEarly(st);
  assert.equal(e.ans.length, 3); assert.deepEqual(S.wrongIds(e), ['b', 'c']);
  assert.equal(S.answer(e, true).ans.length, 3, '答滿了不能再加');
  assert.equal(S.validRun(st, ['a', 'b', 'c']), st);
  assert.equal(S.validRun(st, ['a', 'b']), null, '字不在了就丟掉');
  assert.equal(S.validRun({ ...st, examId: 'bad' }, ['a', 'b', 'c']), null, '考試一定要有考試 ID');
  assert.equal(S.validRun({ ...st, ans: [1, 2, 3, 4] }, ['a', 'b', 'c']), null);
  assert.equal(S.runWhere(st), '第 3 / 3 題');
  assert.equal(S.gameName('p:scramble'), '字母重組'); assert.equal(S.gameName('g:rain'), '單字雨'); assert.equal(S.gameName('exam'), '考試'); assert.equal(S.gameName('q:quest'), '單元闖關');
  assert.equal(S.PRACTICE.length, 7); assert.equal(S.GAMES.length, 3);
});

test('接續狀態 key 帶帳號、班級，練習、考試、闖關各一格', async () => {
  const { courseRunKey, practiceLogKey, examsKey } = await ST;
  const ks = new Set([courseRunKey('u1', 'A', 'exam'), courseRunKey('u1', 'B', 'exam'), courseRunKey('u2', 'A', 'exam'), courseRunKey('u1', 'A', 'practice')]);
  assert.equal(ks.size, 4);
  assert.notEqual(practiceLogKey('u1', 'A'), practiceLogKey('u1', 'B'));
  assert.notEqual(examsKey('u1'), examsKey('u2'));
});
 
test('跨教材考試：一筆結果保留所有實際出題課程，別班課程拒絕，舊格式相容',async()=>{
  const {createAdapter}=await A;
  const ad=createAdapter('synthetic',{storage:memStorage(),today,now:()=>1000});
  const id='demo-s1_1234567890abcdef';
  const saved=await ad.saveExamRecord(id,rec({courseIds:['cA1','cA2']}));
  assert.deepEqual(saved.courseIds,['cA1','cA2']);assert.equal((await ad.listExamRecords('demo-s1')).length,1);
  assert.deepEqual((await ad.getExamRecord(id)).courseIds,['cA1','cA2']);
  await assert.rejects(ad.saveExamRecord(id,rec({courseIds:['cA1','cA2']})),e=>e.code==='already-exists');
  await assert.rejects(ad.saveExamRecord('demo-s1_1234567890abcdeg',rec({courseIds:['cA1','cB1']})),/not assigned/);
  await assert.rejects(ad.saveExamRecord('demo-s1_1234567890abcdeg',rec({courseIds:['cA1','cU']})),/not assigned/);
});
