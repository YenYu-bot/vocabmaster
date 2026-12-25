// P1-3：百宏自然拼讀 40 堂完整遷移的盤點。字表、規則、目標都來自 YenYu-bot/bhcs-phonics（tools/import-phonics.cjs 產生）；沒有聲音檔。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const D = import('../platform/data/phonics-lessons.mjs');
const items = import('../platform/features/phonics-items.mjs');
const sounds = import('../platform/features/phonics-sounds.mjs');
const audio = import('../platform/ui/audio.mjs');
const REPO = path.join(__dirname, '..');

test('40 堂都有：教學目標、字卡、至少一個挑戰站；沒有的站都寫原因', async () => {
  const { PHONICS_DATA, inventory } = await D;
  const inv = inventory();
  assert.equal(inv.length, 40);
  for (const x of inv) {
    assert.ok(x.goal.length > 8, `第 ${x.n} 堂目標`);
    assert.ok(x.deck >= 6, `第 ${x.n} 堂字卡 ${x.deck}`);
    assert.ok(x.skills.length >= 1, `第 ${x.n} 堂挑戰站`);
    for (const k of ['name', 'listen', 'blend', 'swap', 'sort', 'syll', 'cut', 'dict', 'check']) assert.ok(x.skills.includes(k) || (x.off[k] && x.off[k].length > 6), `第 ${x.n} 堂 ${k}：有站，或寫原因`);
  }
  const words = PHONICS_DATA.reduce((a, L) => a + L.words.length, 0);
  assert.ok(words > 1000, `字庫 ${words} 字（課程目標 1000 字）`);
  // 每堂照目的開站：字母堂有字母名／字母音，短母音堂有拼讀列車和換音，長字堂有拆音節和聽寫
  const has = (n, k) => PHONICS_DATA[n - 1].skills[k];
  for (let n = 1; n <= 8; n++) assert.ok(has(n, 'name') && has(n, 'listen') && !has(n, 'blend'), `第 ${n} 堂（字母）`);
  for (let n = 9; n <= 15; n++) assert.ok(has(n, 'blend') && has(n, 'swap') && has(n, 'dict') && has(n, 'check'), `第 ${n} 堂（CVC）`);
  for (const n of [17, 18, 19, 20, 21, 22]) assert.ok(has(n, 'sort') && has(n, 'blend'), `第 ${n} 堂（母音拼法）`);
  for (const n of [25, 26, 27, 28]) assert.ok(has(n, 'listen') && has(n, 'listen').kind === 'cluster', `第 ${n} 堂（子音組合：開頭／結尾）`);
  for (const n of [33, 34, 35, 36, 37, 39, 40]) assert.ok(has(n, 'syll') && has(n, 'dict') && !has(n, 'blend'), `第 ${n} 堂（音節、長字聽寫）`);
});

test('一個字一個 ID：字庫裡同一個英文只有一筆；每堂字卡的字都在字庫', async () => {
  const { PHONICS_DATA, phonicsWords, phonicsWordId, phonicsCourses } = await D;
  const ws = phonicsWords(), ids = ws.map(w => w.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const L of PHONICS_DATA) for (const en of L.deck) assert.ok(ids.includes(phonicsWordId(en)), `第 ${L.n} 堂 ${en}`);
  const cs = phonicsCourses([[], [], [], [], []]);
  assert.deepEqual(cs.map(c => c.id), ['ph1', 'ph2', 'ph3', 'ph4', 'ph5']);
  assert.deepEqual(cs.flatMap(c => c.units.map(u => u.lesson)), Array.from({ length: 40 }, (_, i) => i + 1));
  assert.ok(ws.every(w => cs.find(c => c.id === w.cid).units.some(u => u.id === w.unit)));
});

test('每一種站都有題目；只用整個字的站沒有字母音，用到字母音的站都有聲音 ID', async () => {
  const { buildItems, itemSounds } = await items, { phonicsLesson } = await D, S = await import('../platform/data/synthetic-seed.mjs');
  const L = n => ({ n, words: phonicsLesson(n).deck.map(en => ({ en })), extra: S.PHONICS_LESSONS[n], data: phonicsLesson(n) });
  const cases = { name: 1, listen: 25, blend: 17, swap: 9, sort: 20, syll: 35, cut: 35, dict: 39, check: 33 };
  for (const [k, n] of Object.entries(cases)) {
    const it = buildItems(k, L(n), () => 0.4);
    assert.ok(it.length >= 2 && it.length <= 4, `${k} 第 ${n} 堂 ${it.length} 題`);
    const s = it.flatMap(x => itemSounds(k, L(n), x));
    if (['swap', 'sort', 'syll', 'cut', 'dict'].includes(k)) assert.equal(s.length, 0, k); else assert.ok(s.length > 0 && s.every(id => /^(letter|blend|pattern)-/.test(id)), k);
  }
  assert.ok(buildItems('blend', L(17)).some(x => x.sounds.some(id => id === 'pattern-a_e' || id === 'pattern-i_e')), '第 17 堂拼讀列車用到 a_e、i_e（字尾 e 不發音）');
  assert.ok(buildItems('listen', L(26)).some(x => x.pos === 'e'), '第 26 堂有字尾組合（-nd…）');
  const sy = buildItems('syll', L(29)); assert.ok(sy.every(x => x.beats >= 2 && x.spoken.split('|').length === x.beats));
  const cu = buildItems('cut', L(29)); assert.ok(cu.every(x => x.answers.length === 1 && x.answers[0].includes('|')));
});

test('聲音規則：字母音、子音組合、母音拼法只走授權錄音；清單是空的，替代音永遠不計分；資料檔沒有聲音', async () => {
  const { LICENSED_RECORDINGS, SYNTHETIC_PLACEHOLDERS, createRecordingRegistry, SOUND_KINDS } = await audio, { soundKind } = await sounds;
  assert.deepEqual(LICENSED_RECORDINGS, []);
  assert.deepEqual(SOUND_KINDS, ['letter', 'blend', 'pattern']);
  const reg = createRecordingRegistry(SYNTHETIC_PLACEHOLDERS, { allowPlaceholders: true });
  for (const p of SYNTHETIC_PLACEHOLDERS) assert.equal(reg.canScore(p.id), false, p.id);
  assert.throws(() => createRecordingRegistry([{ id: 'pattern-ee', kind: 'pattern', src: 'https://phonicademy.com/ee.mp3', license: 'x' }]), /Phonicademy/);
  assert.equal(soundKind('pattern-schwa'), 'pattern');
  for (let s = 1; s <= 5; s++) {
    const txt = fs.readFileSync(path.join(REPO, 'platform/data/phonics', `seg${s}.mjs`), 'utf8');
    assert.ok(!/\.(mp3|wav|ogg|m4a)\b|data:audio|base64/i.test(txt), `seg${s} 沒有聲音`);
  }
});

test('盤點表（docs/platform-phonics-inventory.md）有 40 堂；新平台的程式檔都不超過 500 行', async () => {
  const md = fs.readFileSync(path.join(REPO, 'docs/platform-phonics-inventory.md'), 'utf8');
  for (let n = 1; n <= 40; n++) assert.match(md, new RegExp(`\\n\\| ${n} \\| `), `第 ${n} 堂`);
  const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(mjs|cjs|js|css|html)$/.test(e.name)) files.push(p); });
  walk(path.join(REPO, 'platform')); files.push(path.join(REPO, 'tools/import-phonics.cjs'));
  for (const f of files) { const n = fs.readFileSync(f, 'utf8').split('\n').length; assert.ok(n <= 500, `${path.relative(REPO, f)} ${n} 行`); }
});
