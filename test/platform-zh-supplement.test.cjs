// P1 複驗（YenYu 2026-12-24）：171 個陌生字（陌生字救援／新字遷移）沒有中文，請補齊。
// 補的中文放在另外一個檔（platform/data/phonics/zh-supplement.mjs），不混進課程本身的資料。
// platform-11：YenYu 12/24 審完 150 個字（108 個照 Claude 初稿、42 個改寫或補充），用 YenYu 的版本，檔案標成已審定。
const test = require('node:test');
const assert = require('node:assert/strict');
const D = import('../platform/data/phonics-lessons.mjs');
const S = import('../platform/data/synthetic-seed.mjs');

test('每一堂的陌生字救援都有中文（答完時顯示）', async () => {
  const { PHONICS_LESSONS } = await S, { PHONICS_DATA } = await D;
  const miss = [];
  for (const L of PHONICS_DATA) for (const x of PHONICS_LESSONS[L.n].rescue) if (!x.zh || !x.zh.trim()) miss.push(`第 ${L.n} 堂 ${x.en}`);
  assert.deepEqual(miss, [], `${miss.length} 個陌生字沒有中文`);
});

const Z = import('../platform/data/phonics/zh-supplement.mjs');
test('補的中文另外放一個檔、標明是 Claude 初稿、YenYu 審定；剛好是課程沒給中文的那些字，不蓋掉課程本身的中文；是繁體中文', async () => {
  const { ZH_SUPPLEMENT, ZH_SUPPLEMENT_BY } = await Z, { PHONICS_DATA } = await D, { PHONICS_LESSONS } = await S;
  assert.match(ZH_SUPPLEMENT_BY, /Claude 初稿/); assert.match(ZH_SUPPLEMENT_BY, /YenYu 12\/24 審定/); assert.doesNotMatch(ZH_SUPPLEMENT_BY, /待/);
  const lacking = new Set(PHONICS_DATA.flatMap(L => (L.skills.check || []).filter(([, zh]) => !zh).map(([en]) => en)));
  assert.deepEqual(Object.keys(ZH_SUPPLEMENT).sort(), [...lacking].sort(), '剛好補課程沒給中文的字');
  assert.equal(lacking.size, 150);
  for (const L of PHONICS_DATA) for (const [en, zh] of L.skills.check || []) {
    const x = PHONICS_LESSONS[L.n].rescue.find(r => r.en === en);
    if (zh) assert.ok(x.zh === zh && !x.zhBy, `${en}：課程本身的中文不動`); else assert.ok(x.zh === ZH_SUPPLEMENT[en] && x.zhBy === 'supplement', `${en}：用補的中文、標出來源`);
  }
  const SIMPLIFIED = /[们这个来说时会对发经过还没为学习写语问题听读号码长门间页车马鸟鱼东国见观关开动电话爱让医网录线红绿蓝岁笔钟认识带边远运连进选递]/;
  for (const [en, zh] of Object.entries(ZH_SUPPLEMENT)) { assert.ok(zh === zh.trim() && zh.length >= 1, en); assert.ok(!SIMPLIFIED.test(zh), `${en}：${zh} 用繁體`); }
});

test('YenYu 12/24 審定：用審過的版本（108 個照初稿、42 個改寫或補充），沒有「待審」「不確定」清單', async () => {
  const Zm = await Z, { ZH_SUPPLEMENT, ZH_SUPPLEMENT_CHANGED } = Zm;
  assert.ok(!('ZH_SUPPLEMENT_UNSURE' in Zm), '不確定的字已經審完，不再列');
  assert.equal(ZH_SUPPLEMENT_CHANGED.length, 42);
  assert.ok(ZH_SUPPLEMENT_CHANGED.every(en => en in ZH_SUPPLEMENT));
  assert.equal(Object.keys(ZH_SUPPLEMENT).length - ZH_SUPPLEMENT_CHANGED.length, 108);
  // YenYu 特別點出來的幾個（照 CSV 最後一欄，全形標點、彎引號照寫）
  assert.equal(ZH_SUPPLEMENT.maim, '使人受到嚴重且永久的身體傷害');
  assert.equal(ZH_SUPPLEMENT.loam, '壤土（沙、粉砂與黏土混合的土壤）');
  assert.equal(ZH_SUPPLEMENT.hunted, '獵捕了、搜尋了（hunt 的過去式）；被追捕的');
  assert.equal(ZH_SUPPLEMENT.bide, '等待（時機）；常見於 bide one\u2019s time');
  assert.equal(ZH_SUPPLEMENT.lice, '蝨子（louse 的複數）');
  // 照初稿的字不動
  assert.equal(ZH_SUPPLEMENT.vice, '壞習慣、惡習'); assert.equal(ZH_SUPPLEMENT.grub, '幼蟲；食物（口語）'); assert.equal(ZH_SUPPLEMENT.jade, '玉');
  for (const en of ['vice', 'grub', 'jade', 'tofu']) assert.ok(!ZH_SUPPLEMENT_CHANGED.includes(en), en);
});
