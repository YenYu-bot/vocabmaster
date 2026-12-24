// platform-12 資料契約：單元裡每個字恰好一個角色（必學、對比、複習、例外、未見挑戰），課的定義（目標、聲音、規則、分組、活動、通關）。
//   YenYu 12/24：不符本課規則的字分類、不刪除；只有必學字算本課通關。
const test = require('node:test');
const assert = require('node:assert/strict');
const LS = import('../platform/features/contract/lesson.mjs');
const RP = import('../platform/features/contract/rule-patterns.mjs');
const PL = import('../platform/data/phonics-lessons.mjs');
const SEED = import('../platform/data/synthetic-seed.mjs');
const SEL = import('../platform/features/course-select.mjs');
const ROUTE = import('../platform/features/phonics-route.mjs');

const units = async () => { const { COURSES } = await SEED; return COURSES.filter(c => /^ph[1-5]$/.test(c.id)).flatMap(c => c.units); };
const en = id => id.replace(/^w-ph-/, '');

test('40 堂的單元定義都通過檢查：每個字恰好一個角色、引用的字存在、通關的站都在活動裡、有必學字', async () => {
  const { unitDefProblems, ROLES } = await LS, { WORDS } = await SEED, { SKILL_IDS } = await ROUTE, { STATION_ORDER } = await PL;
  assert.deepEqual([...STATION_ORDER], [...SKILL_IDS], '活動的順序和挑戰站一樣');
  const known = new Set(WORDS.map(w => w.id)), us = await units();
  assert.equal(us.length, 40);
  const bad = us.flatMap(u => unitDefProblems(u, { known, activityIds: SKILL_IDS }));
  assert.deepEqual(bad, []);
  for (const u of us) {
    const ids = new Set(u.groups.flatMap(g => g.wordIds));
    assert.deepEqual(Object.keys(u.roles).sort(), [...ids].sort(), `${u.id}：每個字都有角色、沒有多的`);
    assert.ok(Object.values(u.roles).every(r => ROLES.includes(r) && r !== 'challenge'), `${u.id}：字表裡的字不是未見挑戰`);
    assert.ok(typeof u.goal === 'string' && u.goal, `${u.id}：有學習目標`);
    assert.ok(Array.isArray(u.sounds) && Array.isArray(u.rules) && u.rules.length, `${u.id}：有聲音、規則`);
    assert.deepEqual(u.pass.stations, u.activities, `${u.id}：通關＝這一課的站都做完`);
  }
});

test('YenYu 指定的字：分類、不刪除', async () => {
  const { roleOf } = await LS, us = await units(), U = n => us.find(u => u.lesson === n), W = e => 'w-ph-' + e;
  for (const w of ['fan', 'fat', 'hat']) { assert.ok(U(13).groups.some(g => g.wordIds.includes(W(w))), `第 13 堂還有 ${w}`); assert.ok(['review', 'contrast'].includes(roleOf(U(13), W(w))), `第 13 堂 ${w} 是複習或對比`); }
  for (const w of ['help', 'milk', 'dance']) assert.ok(['contrast', 'exception'].includes(roleOf(U(26), W(w))), `第 26 堂 ${w} 是對比或例外`);
  assert.equal(roleOf(U(26), W('help')), 'contrast'); assert.equal(roleOf(U(26), W('dance')), 'exception');
  for (const w of ['most', 'post', 'host']) assert.equal(roleOf(U(29), W(w)), 'exception', `第 29 堂 ${w} 是例外`);
  assert.equal(roleOf(U(35), W('blanket')), 'contrast');
  // 第 9 堂短 a 沒有混進別的母音（規格的例子）
  assert.ok(!U(9).groups.some(g => g.wordIds.some(id => ['cake', 'rain', 'play'].includes(en(id)))));
  // 陌生字救援的字是未見挑戰，不在字表
  for (const u of us) for (const c of u.challenge) assert.ok(!u.groups.some(g => g.wordIds.includes(W(c.toLowerCase()))), `${u.id}：未見挑戰字 ${c} 不在字表`);
});

test('必學字都符合這一組的規則（能用拼法檢查的組）；不能檢查的列出來', async () => {
  const { coreIds } = await LS, { rulePattern } = await RP, us = await units();
  const bad = [], unchecked = {};
  for (const u of us) {
    const core = new Set(coreIds(u));
    for (const g of u.groups) {
      const ws = g.wordIds.filter(id => core.has(id)).map(en);
      if (!ws.length) continue;
      const re = rulePattern(u.lesson, g.rule);
      if (!re) { (unchecked[u.lesson] ||= []).push(g.rule); continue; }
      ws.filter(w => !re.test(w.toLowerCase())).forEach(w => bad.push(`第 ${u.lesson} 堂「${g.rule}」：${w}`));
    }
  }
  assert.deepEqual(bad, []);
  console.log('  不能用拼法檢查的組：' + Object.entries(unchecked).map(([n, rs]) => `第 ${n} 堂（${rs.join('、')}）`).join('；'));
  assert.deepEqual(Object.keys(unchecked).map(Number), [8, 16, 24, 32, 33, 36, 37, 38, 39, 40]);
});

test('只有必學字算通關；舊單元沒有角色＝都是必學；未見挑戰的字不列在字表', async () => {
  const { lessonPassed, roleOf, coreIds, roleCounts, unitDefProblems } = await LS, { courseUnits } = await SEL;
  const u = { id: 'u', groups: [{ rule: '-at', wordIds: ['a', 'b', 'c'] }], roles: { a: 'core', b: 'core', c: 'contrast' }, activities: ['dict'], pass: { stations: ['dict'], words: 'core', minRate: 0.5 } };
  assert.deepEqual(unitDefProblems(u), []);
  assert.equal(lessonPassed(u, { done: [], first: {} }).reason, 'stations');
  assert.equal(lessonPassed(u, { done: ['dict'], first: { a: true, b: false, c: false } }).passed, true, '對比字答錯不算');
  assert.equal(lessonPassed(u, { done: ['dict'], first: { a: false, b: false, c: true } }).passed, false, '對比字答對也不算');
  assert.deepEqual(unitDefProblems({ ...u, roles: { a: 'core', b: '必學' } }).length, 3, '少角色、角色不在五類、c 沒角色');
  assert.ok(unitDefProblems({ ...u, pass: { stations: ['blend'], words: 'all' } }).length >= 2, '通關的站不在活動裡、words 只能是 core');
  const old = { id: 'o', groups: [{ rule: 'r', wordIds: ['x', 'y'] }] };
  assert.equal(roleOf(old, 'x'), 'core'); assert.deepEqual(coreIds(old), ['x', 'y']);
  assert.deepEqual(roleCounts({ ...u, challenge: ['zap'] }), { core: 2, contrast: 1, review: 0, exception: 0, challenge: 1 });
  const words = ['a', 'b', 'c'].map(id => ({ id, cid: 'k', en: id, zh: id }));
  const shown = courseUnits({ id: 'k', units: [{ id: 'u', name: 'U', groups: [{ rule: 'r', wordIds: ['a', 'b', 'c'] }], roles: { a: 'core', b: 'challenge', c: 'review' } }] }, words);
  assert.deepEqual(shown[0].groups.flatMap(g => g.ids), ['a', 'c'], '未見挑戰的字不列在字表（家在這門課程也不會補回）');
});
