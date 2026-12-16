// 闖關小遊戲的純邏輯：選遊戲、星星、連對、字母寶石。畫面和作答流程在 test/auth.e2e.cjs。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const games = import('../modules/word-games.js');

const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };

test('each question type only gets games of its own kind, the same seed always gives the same game', async () => {
  const { pickGame, GAMES } = await games;
  for (let k = 0; k < 200; k++) {
    const mc = pickGame('mc', 'day|' + k), fill = pickGame('fill', 'day|' + k);
    assert.equal(GAMES[mc].family, 'mc');
    assert.equal(GAMES[fill].family, 'fill');
    assert.equal(pickGame('mc', 'day|' + k), mc);
  }
  const seen = new Set();
  for (let k = 0; k < 200; k++) { seen.add(pickGame('mc', 's' + k)); seen.add(pickGame('fill', 's' + k)); }
  assert.deepEqual([...seen].sort(), ['balloon', 'blocks', 'chest', 'listen', 'spell']);
});

test('a game is not repeated back to back when another one fits, and unfit games are skipped', async () => {
  const { pickGame } = await games;
  for (let k = 0; k < 100; k++) assert.notEqual(pickGame('mc', 'x' + k, () => true, 'balloon'), 'balloon');
  // 一拍的字不能疊積木：就算上一題是拼字魔法，也只能再出拼字魔法
  assert.equal(pickGame('fill', 'y', g => g !== 'blocks', 'spell'), 'spell');
  // 沒有語音：不出聽音雷達
  for (let k = 0; k < 100; k++) assert.notEqual(pickGame('mc', 'z' + k, g => g !== 'listen'), 'listen');
  // 都不行時退回最基本的
  assert.equal(pickGame('mc', 'q', () => false), 'balloon');
  assert.equal(pickGame('fill', 'q', () => false), 'spell');
});

test('forcing a game only works inside its own kind and when the word fits', async () => {
  const { pickGame } = await games;
  assert.equal(pickGame('mc', 'a', () => true, null, { mc: 'chest', fill: 'blocks' }), 'chest');
  assert.equal(pickGame('fill', 'a', () => true, null, { mc: 'chest', fill: 'blocks' }), 'blocks');
  assert.equal(pickGame('fill', 'a', g => g !== 'blocks', null, { fill: 'blocks' }), 'spell');
  assert.notEqual(pickGame('mc', 'a', () => true, null, { mc: 'blocks' }), 'blocks');
});

test('stages, stars and combos come from first-try answers only', async () => {
  const { stageOf, stageCount, stageStars, allStars, comboOf, STAGE_SIZE } = await games;
  assert.equal(STAGE_SIZE, 5);
  assert.deepEqual([0, 4, 5, 9, 10].map(stageOf), [0, 0, 1, 1, 2]);
  assert.deepEqual([1, 5, 6, 20, 0].map(stageCount), [1, 1, 2, 4, 1]);
  const ok = { ok: true }, no = { ok: false };
  assert.equal(stageStars([ok, ok, ok, ok, ok]), 3);
  assert.equal(stageStars([ok, no, ok, ok, ok]), 2);
  assert.equal(stageStars([no, no, ok, ok, ok]), 1);
  // 沒打完的關卡是 0 顆；最後一關不滿 5 題也算打完
  assert.deepEqual(allStars([ok, ok, ok, ok, ok, ok, no], 7), [3, 2]);
  assert.deepEqual(allStars([ok, ok, ok, ok, ok, ok], 7), [3, 0]);
  assert.equal(comboOf([ok, no, ok, ok]), 2);
  assert.equal(comboOf([ok, ok, no]), 0);
  assert.equal(comboOf([]), 0);
});

test('letter gems hold exactly the word letters plus decoys, and rebuild the answer with spaces and hyphens', async () => {
  const { letterTiles, tilesAnswer } = await games;
  const t = letterTiles('Look up', seq([.1, .7, .3, .9, .5, .2]));
  assert.deepEqual(t.slots.map(s => s.ch).join(''), 'look up');
  assert.ok(t.slots[4].fixed);
  const letters = 'lookup'.split('');
  const pool = [...t.pool];
  for (const ch of letters) pool.splice(pool.indexOf(ch), 1);
  assert.equal(pool.length, 2, '6 個字母配 2 個干擾字母');
  assert.ok(pool.every(ch => !letters.includes(ch)), '干擾字母不和答案重複');
  assert.equal(tilesAnswer(t.slots, letters), 'look up');
  assert.equal(tilesAnswer(letterTiles('ice-cream').slots, 'icecream'.split('')), 'ice-cream');
  assert.equal(tilesAnswer(letterTiles("don't").slots, 'dont'.split('')), "don't");
  // 有好幾種拼法、太長、一個字母、其他符號：改用打字
  assert.equal(letterTiles('color / colour'), null);
  assert.equal(letterTiles('a'), null);
  assert.equal(letterTiles('internationalization'), null);
  assert.equal(letterTiles('T-shirt (L)'), null);
  // 打亂後不會剛好是原本的順序
  for (let k = 0; k < 50; k++) {
    const r = letterTiles('cat');
    assert.notEqual(r.pool.slice(0, 3).join(''), 'cat');
  }
});

test('HTML builders escape word text', async () => {
  const { questionHtml, mapHtml, hudHtml, bossHtml } = await games;
  const w = { en: '<b>x</b>', zh: '"中"', pos: 'n.' };
  for (const g of ['balloon', 'listen', 'chest', 'blocks', 'spell']) {
    const html = questionHtml(g, { w, opts: [{ label: '<i>a</i>' }], tiles: g === 'spell' });
    assert.ok(!html.includes('<b>x</b>') && !html.includes('<i>a</i>'), g);
  }
  assert.ok(mapHtml({ total: 12, stars: [3], current: 1 }).includes('第 3 關'));
  assert.ok(hudHtml({ stage: 1, stages: 3, game: 'chest', combo: 3 }).includes('連對 3'));
  assert.ok(!bossHtml({ img: '"><script>', hp: 2, max: 3 }).includes('"><script>'));
});
