// P1 複驗（YenYu 2026-12-24）：171 個陌生字（陌生字救援／新字遷移）沒有中文，請補齊。
// 補的中文放在另外一個檔（platform/data/phonics/zh-supplement.mjs，標明是 Claude 補的、等 YenYu 審），不混進課程本身的資料。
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
test('補的中文另外放一個檔、標明是 Claude 補的；剛好是課程沒給中文的那些字，不蓋掉課程本身的中文；是繁體中文', async () => {
  const { ZH_SUPPLEMENT, ZH_SUPPLEMENT_BY, ZH_SUPPLEMENT_UNSURE } = await Z, { PHONICS_DATA } = await D, { PHONICS_LESSONS } = await S;
  assert.match(ZH_SUPPLEMENT_BY, /Claude/);
  const lacking = new Set(PHONICS_DATA.flatMap(L => (L.skills.check || []).filter(([, zh]) => !zh).map(([en]) => en)));
  assert.deepEqual(Object.keys(ZH_SUPPLEMENT).sort(), [...lacking].sort(), '剛好補課程沒給中文的字');
  assert.equal(lacking.size, 150);
  for (const L of PHONICS_DATA) for (const [en, zh] of L.skills.check || []) {
    const x = PHONICS_LESSONS[L.n].rescue.find(r => r.en === en);
    if (zh) assert.ok(x.zh === zh && !x.zhBy, `${en}：課程本身的中文不動`); else assert.ok(x.zh === ZH_SUPPLEMENT[en] && x.zhBy === 'supplement', `${en}：用補的中文、標出來源`);
  }
  const SIMPLIFIED = /[们这个来说时会对发经过还没为学习写语问题听读号码长门间页车马鸟鱼东国见观关开动电话爱让医网录线红绿蓝岁笔钟认识带边远运连进选递]/;
  for (const [en, zh] of Object.entries(ZH_SUPPLEMENT)) { assert.ok(zh.trim().length >= 1 && !/[a-z]{3,}/.test(zh.replace(/spit/, '')), en); assert.ok(!SIMPLIFIED.test(zh), `${en}：${zh} 用繁體`); }
  assert.ok(ZH_SUPPLEMENT_UNSURE.every(en => en in ZH_SUPPLEMENT));
});
