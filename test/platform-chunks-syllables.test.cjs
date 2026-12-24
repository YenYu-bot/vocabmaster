// P1 複驗（YenYu 2026-12-24）：把「拼字切塊」和「口語音節」明確分開。
//   口語音節（唸音節）：照 VocabMaster 的唸音切法（fa-mi-ly；第 23、32 堂兩種切法都算對），標「口語音節／唸音節」。
//   拼字切塊：onset／rime、子音組合、母音組合、字尾 e、組字的塊（c｜a_e｜k、sh｜i｜p），標「拼字切塊」，永遠不叫音節。
//   資料欄位名稱分開、畫面用字分開；沒有一個畫面把拼字切塊叫成音節（反過來也一樣）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const D = import('../platform/data/phonics-lessons.mjs');
const SND = import('../platform/features/phonics-sounds.mjs');
const I = import('../platform/features/phonics-items.mjs');
const R = import('../platform/features/phonics-route.mjs');
const ROOT = path.join(__dirname, '..', 'platform');

test('資料欄位：拼字切塊叫 spellingChunks、口語音節叫 spokenSyllables，沒有含糊的 sounds／[英文, 切法]', async () => {
  const { PHONICS_DATA } = await D;
  let chunks = 0, sylls = 0;
  for (const L of PHONICS_DATA) {
    assert.ok(!('sounds' in L), `第 ${L.n} 堂沒有 sounds 欄位`);
    for (const [en, s] of Object.entries(L.spellingChunks || {})) { chunks++; assert.match(s, /^[^|]+:(letter|blend|pattern)-/, `${en} 的拼字切塊帶聲音 ID`); }
    for (const x of L.skills.syll || []) {
      sylls++;
      assert.ok(x && typeof x === 'object' && !Array.isArray(x) && Array.isArray(x.spokenSyllables), `第 ${L.n} 堂拆音節：{en, spokenSyllables}`);
      assert.equal(x.spokenSyllables.join('').toLowerCase(), x.en.toLowerCase());
      assert.ok(x.spokenSyllables.length >= 2 && x.spokenSyllables.every(p => /[aeiouy]/i.test(p)), `${x.en}：每個口語音節都有母音（${x.spokenSyllables}）`);
    }
  }
  assert.ok(chunks > 300 && sylls > 40, `拼字切塊 ${chunks} 字、拆音節 ${sylls} 題`);
});

test('程式名稱：spellingChunks（拼字切塊）和 spokenBeatItem（口語音節：聽到幾拍）分開', async () => {
  const S = await SND, It = await I;
  assert.equal(typeof S.spellingChunks, 'function');
  assert.ok(!('segments' in S), '不再用含糊的 segments');
  assert.deepEqual(S.spellingChunks('cake').map(c => c.g), ['c', 'a', 'k']);
  assert.equal(typeof It.spokenBeatItem, 'function');
  assert.deepEqual(It.spokenBeatItem('banana', ['ba', 'na', 'na']), { beats: 3, spoken: 'ba|na|na', options: [1, 2, 3, 4] });
  assert.ok(!('syllableAnswers' in It) && !('spokenSyllableAnswers' in It), '不再用好幾種切法當口語音節的答案（platform-11）');
});

test('站名、說明：拼讀列車、陌生字救援講拼字切塊、不提音節；拆音節講口語音節、不提切塊', async () => {
  const { SKILLS } = await R, by = id => SKILLS.find(s => s.id === id);
  for (const id of ['blend', 'check']) { assert.match(by(id).desc, /拼字切塊/, id); assert.doesNotMatch(by(id).name + by(id).desc, /音節/, id); }
  assert.match(by('syll').desc, /口語音節/); assert.doesNotMatch(by('syll').name + by('syll').desc, /切塊/);
  assert.match(by('cut').name, /拼字切塊/); assert.doesNotMatch(by('cut').name + by('cut').desc, /音節/);
});

test('畫面用字：沒有一個字串同時把同一個東西叫成拼字切塊和音節', () => {
  const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'phonics') walk(p); } else if (/\.mjs$/.test(e.name)) files.push(p); });
  ['ui', 'views', 'features'].forEach(d => walk(path.join(ROOT, d)));
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    for (const m of src.matchAll(/'([^'\n]*)'|`([^`]*)`/g)) {
      const s = m[1] ?? m[2];
      if (/切塊/.test(s) && /音節/.test(s) && !/口語音節.*拼字切塊|拼字切塊.*口語音節/.test(s)) bad.push(`${path.relative(ROOT, f)}：${s.slice(0, 60)}`);
      if (/音節積木|切音節塊|音節切塊/.test(s)) bad.push(`${path.relative(ROOT, f)}：${s.slice(0, 60)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('拼讀列車：每一塊拼字切塊亮它自己的車廂（a_e 亮 a 和字尾 e；sh 亮兩節）', async () => {
  const { chunkCars } = await I, { spellingChunks } = await SND, { buildItems } = await I, { phonicsLesson } = await D;
  assert.deepEqual(chunkCars('cake', spellingChunks('cake')), [[0], [1, 3], [2]]);
  assert.deepEqual(chunkCars('ship', spellingChunks('ship')), [[0, 1], [2], [3]]);
  const L = n => ({ n, words: phonicsLesson(n).deck.map(en => ({ en })), extra: {}, data: phonicsLesson(n) });
  for (const n of [9, 13, 17, 20, 22, 25, 27]) for (const it of buildItems('blend', L(n))) {
    assert.ok(Array.isArray(it.cars) && it.cars.length === it.sounds.length, `第 ${n} 堂 ${it.key}：每一塊都對到車廂`);
    assert.ok(it.cars.flat().every(j => j >= 0 && j < it.len));
  }
});
