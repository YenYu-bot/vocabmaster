// platform-12（YenYu 2026-12-24）：課程練習的選取只有一份——「哪一課選了哪個字」（features/course-picks.mjs）。
//   看得到的字＝各課選的字的聯集；每個字的來源單元＝課本順序裡第一個選了它的課（錯題紀錄的 unitId 記這個）。
//   在字表取消一個字＝每一課都拿掉；勾回來＝算在勾的那一課；取消一組或一課＝只拿掉別的選了的課沒有的字。
const test = require('node:test');
const assert = require('node:assert/strict');
const P = import('../platform/features/course-picks.mjs');
const SEL = import('../platform/features/course-select.mjs');
const SEED = import('../platform/data/synthetic-seed.mjs');
const ROUTE = import('../platform/features/phonics-route.mjs');

async function ph5() {
  const { courseUnits } = await SEL, { COURSES, WORDS } = await SEED;
  const c = COURSES.find(x => x.id === 'ph5');
  return { c, units: courseUnits(c, WORDS) };
}
const W = en => 'w-ph-' + en;

test('問題 1：第 38、40 堂都選了，在字表取消 cake：兩堂都拿掉，總數少 1；勾回來算勾的那一課', async () => {
  const p = await P, { c, units } = await ph5();
  let picks = p.addPicks(units, p.addPicks(units, [], 'L38', p.unitWordIds(units, 'L38')), 'L40', p.unitWordIds(units, 'L40'));
  assert.equal(p.pickedIds(units, picks).length, 19);
  assert.deepEqual(p.pickedUnits(units, picks).map(u => u.id), ['L38', 'L40']);
  const r = p.removeWord(units, picks, W('cake'));
  assert.deepEqual(r.from, ['L38', 'L40'], '從兩堂都拿掉');
  picks = r.picks;
  assert.equal(p.pickedIds(units, picks).length, 18);
  assert.ok(!p.pickedIds(units, picks).includes(W('cake')));
  assert.equal(p.unitState(units.find(u => u.id === 'L38'), picks).all, false);
  assert.equal(p.unitState(units.find(u => u.id === 'L40'), picks).all, false);
  assert.ok(!(W('cake') in p.sourceUnits(units, picks)));
  // 勾回來：在第 40 堂勾
  picks = p.addPicks(units, picks, 'L40', [W('cake')]);
  assert.equal(p.pickedIds(units, picks).length, 19);
  assert.equal(p.sourceUnits(units, picks)[W('cake')], 'L40', '算在勾的那一課');
  assert.equal(p.sourceUnits(units, picks)[W('home')], 'L38', '其他共用的字還是課本順序第一個選了它的課');
  assert.equal(p.unitState(units.find(u => u.id === 'L40'), picks).all, true);
  assert.equal(p.unitState(units.find(u => u.id === 'L38'), picks).all, false);
  assert.match(p.rangeLabel(c, units, picks), /第 38 堂[^（]*（複習第 3 段、複習第 4 段）、第 40 堂 期末過關$/);
});

test('問題 2：兩堂都選了，取消第 38 堂的一組：第 40 堂有的字留著，改記第 40 堂', async () => {
  const p = await P, { units } = await ph5();
  const L38 = units.find(u => u.id === 'L38');
  let picks = p.addPicks(units, p.addPicks(units, [], 'L38', p.unitWordIds(units, 'L38')), 'L40', p.unitWordIds(units, 'L40'));
  const g0 = L38.groups[0].ids;
  const r = p.removePicks(units, picks, 'L38', g0);
  assert.deepEqual(r.gone, [], '沒有字離開練習');
  assert.deepEqual(r.kept, g0, '6 個字都還在第 40 堂');
  picks = r.picks;
  assert.equal(p.pickedIds(units, picks).length, 19);
  assert.ok(g0.every(id => p.sourceUnits(units, picks)[id] === 'L40'));
  assert.deepEqual(p.unitState(L38, picks).groups, [false, true]);
  assert.deepEqual(p.pickedUnits(units, picks).map(u => u.id), ['L38', 'L40'], '第 38 堂還有第二組，還是選了的課');
  // 只選第 38 堂時取消一組：13 → 7
  const only = p.addPicks(units, [], 'L38', p.unitWordIds(units, 'L38'));
  const r2 = p.removePicks(units, only, 'L38', g0);
  assert.equal(r2.gone.length, 6); assert.equal(p.pickedIds(units, r2.picks).length, 7);
});

test('取消一整課、全選、全部取消、舊選取轉換、清掉不在這本的', async () => {
  const p = await P, { c, units } = await ph5();
  let picks = p.addPicks(units, p.addPicks(units, [], 'L38', p.unitWordIds(units, 'L38')), 'L40', p.unitWordIds(units, 'L40'));
  const r = p.removePicks(units, picks, 'L38');
  assert.deepEqual(r.gone, []); assert.equal(r.kept.length, 13);
  assert.deepEqual(p.pickedUnits(units, r.picks).map(u => u.id), ['L40']);
  const r2 = p.removePicks(units, r.picks, 'L40');
  assert.equal(r2.gone.length, 19); assert.deepEqual(r2.picks, []);
  const all = p.allPicks(units);
  assert.equal(p.pickedUnits(units, all).length, units.length);
  assert.equal(p.pickedIds(units, all).length, new Set(units.flatMap(u => u.groups.flatMap(g => g.ids))).size);
  // 舊的選取（只有字）：每個字算第一個有它的課
  const old = p.picksFromIds(units, p.unitWordIds(units, 'L40'));
  assert.ok(old.every(([u, w]) => u === units.find(x => x.groups.some(g => g.ids.includes(w))).id), '每個字算課本順序第一個有它的課');
  assert.equal(p.pickedIds(units, old).length, 19);
  // 不在這本課本、或這一課沒有的字：清掉
  assert.deepEqual(p.cleanPicks(units, [['L38', 'w-cA1-map'], ['Lxx', W('cake')], ['L38', W('cake')], ['L38', W('cake')]]), [['L38', W('cake')]]);
  assert.equal(p.rangeChip(c, units, [['L38', W('cake')]])[1], '第 38 堂 總複習一：一個音節的字');
});

test('40 堂都跳：選取＝那一堂的字，只選那一堂，來源單元都是那一堂', async () => {
  const p = await P, { courseUnits } = await SEL, { lessonSet } = await ROUTE, { COURSES, WORDS } = await SEED;
  const courses = COURSES.filter(x => x.classIds.includes('demo-A'));
  for (let n = 1; n <= 40; n++) {
    const set = lessonSet(n, courses, WORDS), units = courseUnits(set.course, WORDS);
    const picks = p.addPicks(units, [], set.unit.id, set.ids);
    assert.deepEqual(p.pickedUnits(units, picks).map(u => u.id), [set.unit.id], `第 ${n} 堂`);
    assert.equal(p.pickedIds(units, picks).length, new Set(set.ids).size);
    assert.ok(set.ids.every(id => p.sourceUnits(units, picks)[id] === set.unit.id));
  }
});

test('每一對有共用字的課（同一本）：聯集、來源單元、取消字、勾回、取消一組、取消一課都一致', async () => {
  const p = await P, { courseUnits } = await SEL, { COURSES, WORDS } = await SEED;
  let pairs = 0;
  for (const c of COURSES.filter(x => /^ph[1-5]$/.test(x.id))) {
    const units = courseUnits(c, WORDS), ids = u => u.groups.flatMap(g => g.ids);
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
      const A = units[i], B = units[j], a = ids(A), b = ids(B), shared = a.filter(x => b.includes(x));
      if (!shared.length) continue;
      pairs++;
      const tag = `${c.id} ${A.id}+${B.id}`;
      let picks = p.addPicks(units, p.addPicks(units, [], A.id, a), B.id, b);
      const union = new Set([...a, ...b]);
      assert.equal(p.pickedIds(units, picks).length, union.size, tag + ' 聯集');
      const src = p.sourceUnits(units, picks);
      assert.ok(shared.every(x => src[x] === A.id), tag + ' 共用的字記課本順序前面的課');
      assert.ok(b.filter(x => !a.includes(x)).every(x => src[x] === B.id), tag + ' 只有後面那一課有的字記後面那一課');
      assert.deepEqual(Object.keys(src).sort(), [...union].sort(), tag + ' 每個選到的字都有一個來源單元');
      // 字表取消一個共用字：兩課都拿掉
      const s = shared[0], rw = p.removeWord(units, picks, s);
      assert.deepEqual(rw.from, [A.id, B.id], tag + ' 從兩課拿掉');
      assert.equal(p.pickedIds(units, rw.picks).length, union.size - 1, tag);
      assert.ok(!p.unitState(A, rw.picks).all && !p.unitState(B, rw.picks).all, tag + ' 兩課都不是整課');
      // 勾回到後面那一課：算後面那一課
      const back = p.addPicks(units, rw.picks, B.id, [s]);
      assert.equal(p.sourceUnits(units, back)[s], B.id, tag + ' 勾回算勾的那一課');
      // 取消前面那一課有共用字的那一組：共用字留著（改記後面那一課），其他離開
      const gk = A.groups.findIndex(g => g.ids.includes(s)), g = A.groups[gk].ids;
      const rg = p.removePicks(units, picks, A.id, g);
      assert.deepEqual([...rg.kept].sort(), g.filter(x => b.includes(x)).sort(), tag + ' 留著的＝後面那一課也有的');
      assert.deepEqual([...rg.gone].sort(), g.filter(x => !b.includes(x)).sort(), tag + ' 離開的＝後面那一課沒有的');
      assert.equal(p.pickedIds(units, rg.picks).length, union.size - rg.gone.length, tag + ' 字數照離開的算');
      assert.ok(rg.kept.every(x => p.sourceUnits(units, rg.picks)[x] === B.id), tag + ' 留著的記後面那一課');
      // 取消整課：剩後面那一課的字
      const ru = p.removePicks(units, picks, A.id);
      assert.deepEqual(p.pickedIds(units, ru.picks).sort(), [...new Set(b)].sort(), tag + ' 取消前面那一課＝剩後面那一課');
      const rb = p.removePicks(units, picks, B.id);
      assert.deepEqual(p.pickedIds(units, rb.picks).sort(), [...new Set(a)].sort(), tag + ' 取消後面那一課＝剩前面那一課');
      assert.ok(Object.values(p.sourceUnits(units, rb.picks)).every(u => u === A.id), tag);
    }
  }
  assert.ok(pairs >= 50, `有共用字的課 ${pairs} 對`);
});
