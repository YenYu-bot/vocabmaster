// platform-11（YenYu 2026-12-24 複驗）：第 40 堂的 19 個字正確，但跳到課程練習後顯示「已選 2 課」。
//   原因：單元引用單字（多對多）以後，「已選幾課」用「整課的字都選到了」來猜——第 38 堂的 13 個字都在第 40 堂裡，
//   所以從第 40 堂跳過去，第 38 堂也被算成選了；報表的範圍、錯題紀錄就跟著歸到錯的單元。
//   要求：記住學生實際是從哪個單元選的（來源單元），跳轉只選那一堂（1 課）；錯題紀錄、待訂正、範圍文字記來源單元。
//   platform-12：選取改成只有一份（picks＝[[單元, 單字]]，features/course-picks.mjs），這裡改用新的寫法，要求不變。
const test = require('node:test');
const assert = require('node:assert/strict');
const SEL = import('../platform/features/course-select.mjs');
const PK = import('../platform/features/course-picks.mjs');
const ROUTE = import('../platform/features/phonics-route.mjs');
const SEED = import('../platform/data/synthetic-seed.mjs');
const LOG = import('../platform/features/practice-log.mjs');

test('40 堂都跳：只選那一堂的單元（1 課），每個字的來源單元都是那一堂', async () => {
  const { courseUnits } = await SEL, { pickedUnits, sourceUnits, rangeChip, rangeLabel, addPicks } = await PK, { lessonSet } = await ROUTE, { COURSES, WORDS } = await SEED;
  const courses = COURSES.filter(c => c.classIds.includes('demo-A'));
  const bad = [];
  for (let n = 1; n <= 40; n++) {
    const set = lessonSet(n, courses, WORDS);
    assert.ok(set, `第 ${n} 堂有字`);
    const units = courseUnits(set.course, WORDS), picks = addPicks(units, [], set.unit.id, set.ids);
    const ch = pickedUnits(units, picks).map(u => u.id);
    if (ch.length !== 1 || ch[0] !== set.unit.id) bad.push(`第 ${n} 堂：${ch.join(',')}`);
    const map = sourceUnits(units, picks);
    assert.ok(set.ids.every(id => map[id] === set.unit.id), `第 ${n} 堂：每個字的來源單元都是 ${set.unit.id}`);
    assert.equal(rangeChip(set.course, units, picks)[1], set.unit.name.replace('Unit ', 'U'), `第 ${n} 堂：遊戲畫面標籤是這一堂`);
    const label = rangeLabel(set.course, units, picks), others = units.filter(u => u.id !== set.unit.id && label.includes(u.name + '（') || (u.id !== set.unit.id && label.endsWith(u.name)));
    assert.ok(label.split('・')[1].startsWith(set.unit.name) && !others.length, `第 ${n} 堂：範圍只有這一堂（${label}）`);
  }
  assert.deepEqual(bad, []);
});

test('課程練習自己選、有共用的字：選了哪一課就算哪一課，不會因為字被別課包住多算一課', async () => {
  const { courseUnits, unitIds } = await SEL, { pickedUnits, sourceUnits, addPicks, removePicks, picksFromIds, pickedIds } = await PK, { COURSES, WORDS } = await SEED;
  const ph5 = COURSES.find(c => c.id === 'ph5'), units = courseUnits(ph5, WORDS), U = id => units.find(u => u.id === id);
  const l38 = unitIds(U('L38')), l40 = unitIds(U('L40'));
  assert.ok(l38.every(id => l40.includes(id)), '第 38 堂的字都在第 40 堂（共用的字）');
  // 只點第 40 堂
  const only40 = addPicks(units, [], 'L40', l40);
  assert.deepEqual(pickedUnits(units, only40).map(u => u.id), ['L40']);
  // 點第 38 堂再點第 40 堂：兩課；共用的字算第一個選的單元（照課本順序）第 38 堂
  const both = addPicks(units, addPicks(units, [], 'L38', l38), 'L40', l40);
  assert.deepEqual(pickedUnits(units, both).map(u => u.id), ['L38', 'L40']);
  const m = sourceUnits(units, both);
  assert.ok(l38.every(id => m[id] === 'L38') && l40.filter(id => !l38.includes(id)).every(id => m[id] === 'L40'));
  // 從第 40 堂取消一組字以後，第 40 堂還有字就還是第 40 堂
  assert.deepEqual(pickedUnits(units, addPicks(units, [], 'L40', l40.slice(3))).map(u => u.id), ['L40']);
  // 選了第 38、40 堂，取消第 38 堂：共用的字還在第 40 堂裡，留著、改算第 40 堂
  const d = removePicks(units, both, 'L38');
  assert.deepEqual(pickedUnits(units, d.picks).map(u => u.id), ['L40']); assert.equal(pickedIds(units, d.picks).length, l40.length);
  // 只選第 40 堂、取消第 40 堂：全部拿掉
  assert.equal(pickedIds(units, removePicks(units, only40, 'L40').picks).length, 0);
  // 只有字的舊選取：算進第一個有它的單元
  assert.deepEqual(pickedUnits(units, picksFromIds(units, l40.slice(0, 1))).map(u => u.id).length, 1);
});

test('錯題紀錄、待訂正記來源單元（unitId）；重送只記一次', async () => {
  const { mergePracticeLog, practiceOpProblem, emptyLog } = await LOG;
  const op = { opId: 'm-test1', add: { ids: ['w-ph-muffin', 'w-ph-baby'], units: ['L40', 'L40'], from: '課程練習', at: '2026-12-24', courseId: 'ph5' } };
  assert.equal(practiceOpProblem(op), '');
  assert.notEqual(practiceOpProblem({ ...op, add: { ...op.add, units: ['L40'] } }), '', '來源單元要一個字一個');
  const { log } = mergePracticeLog(emptyLog(), op);
  assert.deepEqual(log.mistakes.map(m => [m.id, m.unitId, m.courseId]), [['w-ph-baby', 'L40', 'ph5'], ['w-ph-muffin', 'L40', 'ph5']]);
  assert.equal(log.pending['w-ph-muffin'].unitId, 'L40');
  assert.equal(mergePracticeLog(log, op).applied, false);
  // 舊的變更（沒有 units）照舊可以存
  const old = mergePracticeLog(emptyLog(), { opId: 'm-old', add: { ids: ['w-ph-baby'], from: '課程練習', at: '2026-12-24', courseId: 'ph5' } }).log;
  assert.equal(old.mistakes[0].unitId, '');
});
