// P1 複驗（ChatGPT／YenYu 2026-12-24）：11 堂的單字和課程練習對應不完整（第 1 堂 19→6、第 8 堂 26→5、第 38 堂 13→0）。
// 同一個字要能屬於好幾個單元（單元引用單字 ID），不是複製單字、也不是放寬班級權限：
//   每一堂的課程練習單元要有這一堂的全部字；一個字一筆、同一個 ID；學生只看得到「分派給自己班的單元」裡有的字。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const D = import('../platform/data/phonics-lessons.mjs');
const CS = import('../platform/features/course-select.mjs');
const R = import('../platform/features/phonics-route.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const today = () => '2026-12-24';

async function classView(uid, classId) {
  const { createAdapter, visibleCourses } = await A;
  const ad = createAdapter('synthetic', { storage: memStorage(), today, strict: true });
  ad.signIn(uid);
  const courses = visibleCourses(await ad.getCourses(), classId);
  const words = await ad.getWords(courses.map(c => c.id));
  return { ad, courses, words };
}

test('40 堂：課程練習的單元有這一堂字卡的每一個字（單元引用單字 ID）', async () => {
  const { PHONICS_DATA, phonicsWordId } = await D, { courseUnits, unitIds } = await CS;
  const { courses, words } = await classView('demo-s1', 'demo-A');
  const short = [];
  for (const L of PHONICS_DATA) {
    const c = courses.find(x => (x.units || []).some(u => u.lesson === L.n));
    const u = courseUnits(c, words).find(x => x.lesson === L.n);
    const have = new Set(u ? unitIds(u) : []);
    const miss = L.deck.filter(en => !have.has(phonicsWordId(en)));
    if (miss.length) short.push(`第 ${L.n} 堂 ${L.deck.length}→${L.deck.length - miss.length}`);
  }
  assert.deepEqual(short, [], '字卡的字沒有全部進課程練習的單元');
});

test('第 1、8、38 堂（審查的例子）：單元字數不少於字卡字數，自然拼讀「這一堂的字」＝課程練習同一批', async () => {
  const { phonicsLesson } = await D, { courseUnits, unitIds } = await CS, { lessonSet } = await R;
  const { courses, words } = await classView('demo-s1', 'demo-A');
  for (const n of [1, 8, 38]) {
    const set = lessonSet(n, courses, words);
    assert.ok(set, `第 ${n} 堂接得到單元`);
    const u = courseUnits(set.course, words).find(x => x.lesson === n);
    assert.ok(unitIds(u).length >= phonicsLesson(n).deck.length, `第 ${n} 堂 ${phonicsLesson(n).deck.length}→${unitIds(u).length}`);
    assert.ok(set.ids.every(id => unitIds(u).includes(id)), `第 ${n} 堂字卡都在單元裡`);
  }
});

test('一個字一筆：同一個 ID 只出現一次（不複製單字），排程、複習本用的是同一個 ID', async () => {
  const { words } = await classView('demo-s1', 'demo-A');
  const ids = words.map(w => w.id);
  assert.equal(new Set(ids).size, ids.length, 'getWords 不重複');
  const ens = words.filter(w => w.id.startsWith('w-ph-')).map(w => w.en.toLowerCase());
  assert.equal(new Set(ens).size, ens.length, '同一個英文只有一筆');
});

test('不放寬班級權限：B 班沒有分派第 5 段，拿不到只在第 5 段的字；第 5 段引用前幾段的字照樣從前幾段看得到', async () => {
  const { PHONICS_DATA, phonicsWordId } = await D;
  const { ad, words } = await classView('demo-s2', 'demo-B');
  const have = new Set(words.map(w => w.id));
  // 家在第 5 段、第 1～4 段的單元也沒有引用的字（第 1～4 段單元引用的字，B 班本來就看得到）
  const inSeg1to4 = new Set(PHONICS_DATA.filter(L => L.seg < 4).flatMap(L => (L.unitWords || L.words).map(([en]) => phonicsWordId(en))));
  const onlySeg5 = PHONICS_DATA.filter(L => L.seg === 4).flatMap(L => L.words.map(([en]) => phonicsWordId(en))).filter(id => !inSeg1to4.has(id));
  assert.ok(onlySeg5.length > 0);
  assert.ok(onlySeg5.every(id => !have.has(id)), 'B 班看不到第 5 段自己的字');
  // 直接要第 5 段的字也拿不到（資料層檢查：學生只拿得到分派給自己班的課程）
  const direct = await ad.getWords(['ph5']).catch(e => e);
  assert.ok(direct instanceof Error ? /permission|refused|denied/i.test(direct.message + direct.code) : direct.length === 0, 'B 班的學生直接讀第 5 段被拒絕');
  // 第 38 堂（第 5 段）複習的字家在前幾段：B 班從前幾段看得到，同一個 ID
  const L38 = PHONICS_DATA[37].deck.map(phonicsWordId);
  assert.ok(L38.length && L38.every(id => have.has(id)), '第 38 堂的複習字 B 班從第 1～4 段看得到');
});

// ── 修正之後：用到「一個字一門課程」的地方都改成看單元引用，一個字不會因為在兩個單元就算兩次，也不會因此看得到別班的字 ──
const W = import('../platform/features/course-words.mjs');
const TP = import('../platform/features/today-plan.mjs');
const UC = import('../platform/features/user-commit.mjs');

test('每一堂的單元＝這一堂全部的字（字卡、拼法組、字母圖卡、對比、高頻字），不收這一堂的陌生字', async () => {
  const { PHONICS_DATA, phonicsWordId } = await D, { courseUnits, unitIds } = await CS;
  const { courses, words } = await classView('demo-s1', 'demo-A');
  for (const L of PHONICS_DATA) {
    const c = courses.find(x => (x.units || []).some(u => u.lesson === L.n)), u = courseUnits(c, words).find(x => x.lesson === L.n);
    const ids = unitIds(u);
    assert.deepEqual([...new Set(ids)].sort(), L.unitWords.map(([en]) => phonicsWordId(en)).sort(), `第 ${L.n} 堂單元`);
    assert.equal(new Set(ids).size, ids.length, `第 ${L.n} 堂單元裡沒有重複的字`);
    for (const [en] of L.words) assert.ok(ids.includes(phonicsWordId(en)), `第 ${L.n} 堂：家在這一堂的 ${en} 也在單元裡`);
    for (const [en] of L.skills.check || []) assert.ok(!ids.includes(phonicsWordId(en)), `第 ${L.n} 堂：陌生字 ${en} 不在單元裡`);
  }
});

test('今日任務、逾期複習：一個字在好幾個單元也只排一次（同一個 ID、同一份排程）', async () => {
  const { planToday } = await TP, { placeWords, memberIds } = await W;
  for (const [uid, cid] of [['demo-s1', 'demo-A'], ['demo-s4', 'demo-A'], ['demo-s3', 'demo-B']]) {
    const { ad, courses, words } = await classView(uid, cid);
    const user = await ad.getUser(uid), p = planToday({ user, classInfo: { id: cid, level: '國小' }, settings: await ad.getClassSettings(cid), courses, words, today: today() });
    const ids = p.words.map(w => w.id), od = p.overdue.map(w => w.id);
    assert.equal(new Set(ids).size, ids.length, `${uid} 今日任務不重複`);
    assert.equal(new Set(od).size, od.length, `${uid} 逾期複習不重複`);
    assert.ok(p.words.every(w => words.includes(w)), '畫面拿到的是原本那一筆字');
    const placed = placeWords(courses, words);
    assert.equal(placed.length, new Set(placed.map(w => w.id)).size);
    assert.equal(placed.length, memberIds(courses, words).size, '排程用的字＝這班看得到的字，一個一次');
  }
});

test('課程完成：要這門課程（含單元引用的字）每個字都學過；別門也有的字不會讓這門提早完成', async () => {
  const { mergeDailyTask } = await UC, { courseWordIds } = await W;
  const { courses, words } = await classView('demo-s1', 'demo-A');
  const ph1 = courses.find(c => c.id === 'ph1'), ids = courseWordIds(ph1, words);
  assert.ok(ids.some(id => words.find(w => w.id === id).cid !== 'ph1'), '第 1 段有家在別段的字');
  const homeOnly = words.filter(w => w.cid === 'ph1').map(w => w.id);
  const delta = known => ({ key: 'demo-A_2026-12-24', classId: 'demo-A', today: today(), intervals: [1, 2, 4, 7, 15, 30], wordIds: ['w-cA1-cat'],
    st: { quiz: [['w-cA1-cat', 'mc']], ans: [{ ok: true, given: '貓' }], forgot: [] }, courseWords: courses.map(c => ({ id: c.id, wordIds: courseWordIds(c, words) })), courseCount: courses.length });
  const base = { score: 0, sr: {}, daily_progress: {}, quiz_stats: {}, notebook: [], completed_courses: [] };
  const part = mergeDailyTask({ ...base, known: Object.fromEntries(homeOnly.map(id => [id, true])) }, delta());
  assert.ok(!part.patch.completed_courses.includes('ph1'), '只學完家在第 1 段的字：第 1 段還沒完成');
  const all = mergeDailyTask({ ...base, known: Object.fromEntries(ids.map(id => [id, true])) }, delta());
  assert.ok(all.patch.completed_courses.includes('ph1'), '第 1 段（含引用的字）都學過：完成');
});

test('老師：進度表的課程字數＝這門課程的字（一個一次）；別班老師讀不到沒分派給自己班的課程，主管可以', async () => {
  const { createAdapter } = await A, { courseWordIds } = await W;
  const ad = createAdapter('synthetic', { storage: memStorage(), today, strict: true });
  ad.signIn('demo-t2');
  await assert.rejects(ad.getWords(['ph5']), e => e.code === 'permission-denied');
  await assert.rejects(ad.getWords(['cA1']), e => e.code === 'permission-denied');
  ad.signIn('demo-admin');
  const cs = await ad.getCourses(), ws = await ad.getWords(cs.map(c => c.id));
  const ph5 = cs.find(c => c.id === 'ph5'), ids = courseWordIds(ph5, ws);
  assert.equal(new Set(ids).size, ids.length);
  const rows = await ad.listClassReport('demo-A', [today()]);
  const s1 = rows.find(r => r.id === 'demo-s1');
  assert.equal(s1.courses.ph5, '0%');
  // 單元引用的字不能在引用它的課程改（要到它的家改，改了每個單元都一樣）
  const ref = ws.find(w => ids.includes(w.id) && w.cid !== 'ph5');
  await assert.rejects(ad.saveWord('ph5', { id: ref.id, en: ref.en, zh: ref.zh }), e => e.reason === 'no-word');
});

test('課程練習選字：選第 9 堂的字只算 1 課；一個字在兩個單元，這次練習也只出一次', async () => {
  const { courseUnits, selectedIds, sessionIds, unitIds } = await CS, { lessonSet } = await R, { addPicks, pickedUnits } = await import('../platform/features/course-picks.mjs');
  const { courses, words } = await classView('demo-s1', 'demo-A');
  const set = lessonSet(9, courses, words), units = courseUnits(set.course, words);
  const sel = new Set(set.ids);
  assert.deepEqual(pickedUnits(units, addPicks(units, [], set.unit.id, [...sel])).map(u => u.lesson), [9]);
  const all = new Set(units.flatMap(unitIds)), every = sessionIds(units, all);
  assert.equal(every.length, all.size, '全選這冊：每個字一次');
  assert.equal(selectedIds(units, all).length, all.size);
});
