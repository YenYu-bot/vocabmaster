// 切音節：只影響畫面提示，但學生會照著背，所以每個 Smart English 字的切法都鎖在 syllables-smart-english.json。
// 改規則後如果這裡失敗，逐字看差異：確定新的切法比較好，再更新 json。
const test = require('node:test');
const assert = require('node:assert/strict');
const expected = require('./syllables-smart-english.json');
const mod = import('../modules/syllables.js');
const show = (m, t) => m.syllableSegments(t).map(s => s.sep ?? s.s.join('-')).join('');

test('Smart English 545 筆（Starter–Book 6）切法都和鎖定的一樣', async () => {
  const m = await mod;
  const wrong = Object.entries(expected).filter(([w, want]) => show(m, w) !== want).map(([w, want]) => `${w}: ${show(m, w)}（應為 ${want}）`);
  assert.deepEqual(wrong, []);
});

test('切完接回去和原文一模一樣（不掉字、不改大小寫）', async () => {
  const m = await mod;
  for (const w of [...Object.keys(expected), "Mr. O'Neil's E-mail", 'go/went', '  a  b  ', '', 'ÀB']) {
    const back = m.syllableSegments(w).map(s => s.sep ?? s.s.join('')).join('');
    assert.equal(back, w);
  }
});

test('片語逐字切，空格和斜線不會被切進音節', async () => {
  const m = await mod;
  assert.equal(show(m, 'ice cream'), 'ice cream');
  assert.equal(show(m, 'go/went to the movies'), 'go/went to the mov-ies');
  assert.equal(show(m, "1 o'clock"), "1 o'clock");
  assert.equal(m.syllableText('take a nap'), '');
  assert.equal(m.syllableText('hamburger'), 'ham・bur・ger');
  assert.equal(m.syllableText('swimming pool'), 'swim・ming pool');
  assert.equal(m.hasMultiSyllable('take a nap'), false);
  assert.deepEqual(m.wordSyllables('picnic table'), ['pic', 'nic', 'ta', 'ble']);
});

test('常見規則：magic e、字母組合、字尾、複合字', async () => {
  const m = await mod;
  const cases = {
    yellow: 'yel-low', young: 'young', square: 'square', tired: 'tired', skates: 'skates', eyes: 'eyes',
    notebooks: 'note-books', baseball: 'base-ball', homework: 'home-work', headache: 'head-ache',
    jumping: 'jump-ing', running: 'run-ning', painted: 'paint-ed', cleaned: 'cleaned', glasses: 'glass-es',
    friendly: 'friend-ly', sandwich: 'sand-wich', eighteen: 'eigh-teen', castle: 'cas-tle', noodles: 'noo-dles',
    office: 'of-fice', notice: 'no-tice', station: 'sta-tion', English: 'Eng-lish', robot: 'ro-bot',
  };
  for (const [w, want] of Object.entries(cases)) assert.equal(show(m, w), want, w);
});

test('怪字不會讓程式出錯，切不動就整個字一拍', async () => {
  const m = await mod;
  for (const w of ['rhythm', 'xyz', 'aaaaaa', 'b', 'qwrtpsdfghjklzxcvbnm', 'Ⅳ', null, undefined, 123]) {
    assert.doesNotThrow(() => m.syllableSegments(w));
  }
  assert.equal(show(m, 'rhythm'), 'rhythm');
});

test('音節積木題：只出給 2–6 拍的單字，打亂後一定和原本順序不同', async () => {
  const m = await mod;
  assert.deepEqual(m.blockSyllables('hamburger'), ['ham', 'bur', 'ger']);
  assert.equal(m.blockSyllables('cat'), null);
  assert.equal(m.blockSyllables('ice cream'), null);
  assert.equal(m.blockSyllables('go/went'), null);
  assert.equal(m.blockSyllables('yo-yo'), null);
  for (let seed = 0; seed < 50; seed++) {
    let x = seed + 1; const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    const s = m.shuffleBlocks(['ba', 'nan', 'a'], rand);
    assert.notEqual(s.join(''), 'banana');
    assert.deepEqual([...s].sort(), ['a', 'ba', 'nan']);
  }
  const all = Object.keys(require('./syllables-smart-english.json')).filter(w => m.blockSyllables(w));
  assert.ok(all.length >= 100, `Smart English 可出積木題的字：${all.length}`);
  for (const w of all) assert.equal(m.blockSyllables(w).join(''), w);
});

test('Smart English 以外的常見字：短母音、-tional/-cially、-y', async () => {
  const m = await mod;
  const cases = {
    banana: 'ba-nan-a', cabin: 'cab-in', planet: 'plan-et', dragon: 'drag-on', Saturday: 'Sat-ur-day',
    technology: 'tech-nol-o-gy', international: 'in-ter-na-tion-al', especially: 'es-pe-cial-ly', officially: 'of-fi-cial-ly',
    rainy: 'rain-y', sleepy: 'sleep-y', party: 'par-ty', early: 'ear-ly', grasshopper: 'grass-hop-per',
    dumpling: 'dump-ling', cereal: 'ce-re-al', already: 'al-read-y', dictionary: 'dic-tion-ar-y', computer: 'com-put-er',
  };
  for (const [w, want] of Object.entries(cases)) assert.equal(show(m, w), want, w);
});
