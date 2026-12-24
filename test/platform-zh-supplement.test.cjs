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
