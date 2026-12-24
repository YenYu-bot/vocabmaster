// platform-12 資料契約：國高中課程（版本、冊次、學部；詞性、例句、易混淆字、老師設定的可接受答案）與判分。
//   YenYu 12/24：同義答案由老師明確設定可接受答案，或照例句語境判定；不是所有中文一樣的英文都算對。
//   用資料契約的課程（字上有 accept 欄位）：看中文拼英文只收這個字（和它的拼法變體）＋老師設定的 accept；
//   舊資料（字上沒有 accept）照舊：同一批裡中文一樣的字也算對（VocabMaster 原本的規則），等老師設定以後就照契約。
//   題目顯示例句時，照例句判：只收例句裡的那個字（accept 裡標 inSentence 的才另外算對）。
const test = require('node:test');
const assert = require('node:assert/strict');
const WD = import('../platform/core/words.mjs');
const AN = import('../platform/features/contract/answers.mjs');
const SEED = import('../platform/data/synthetic-seed.mjs');

const big = { id: 'w1', en: 'big', zh: '大的', pos: 'adj.', accept: ['large'] };
const large = { id: 'w2', en: 'large', zh: '大的', pos: 'adj.', accept: [] };
const huge = { id: 'w3', en: 'huge', zh: '大的', pos: 'adj.' };

test('用契約的字：只收這個字＋老師設定的 accept，不收同一批中文一樣的別的字', async () => {
  const { spellingOptions } = await WD;
  const k = spellingOptions(big, [big, large, huge]);
  assert.ok(k.has('big') && k.has('large'));
  assert.ok(!k.has('huge'), 'huge 中文一樣，但老師沒設定，不算對');
  const k2 = spellingOptions(large, [big, large, huge]);
  assert.deepEqual([...k2], ['large'], 'large 的 accept 是空的：只收 large（big 的 accept 不會反過來算）');
});

test('舊資料（沒有 accept）照舊：同一批裡中文一樣的字也算對', async () => {
  const { spellingOptions } = await WD;
  const k = spellingOptions(huge, [huge, { id: 'w4', en: 'giant', zh: '大的' }]);
  assert.ok(k.has('huge') && k.has('giant'));
});

test('顯示例句時照例句判：只收例句裡的字；accept 標 inSentence 的才算', async () => {
  const { acceptedSpellings } = await AN;
  const w = { id: 'w5', en: 'start', zh: '開始', ex: 'Let us start the game.', accept: ['begin', { en: 'commence', inSentence: true }] };
  assert.deepEqual([...acceptedSpellings(w, { sentence: false })].sort(), ['begin', 'commence', 'start']);
  assert.deepEqual([...acceptedSpellings(w, { sentence: true })].sort(), ['commence', 'start'], '例句是 start the game：begin 沒標可以放進這個句子');
  assert.deepEqual([...acceptedSpellings(huge, { batch: [huge, { id: 'x', en: 'giant', zh: '大的' }], sentence: true })], ['huge'], '舊資料有例句時也只收例句裡的字');
  // 拼法變體照舊（color／colour）
  assert.ok(acceptedSpellings({ id: 'w6', en: 'color / colour', zh: '顏色', accept: [] }).has('colour'));
});

test('課程、單字的契約欄位檢查', async () => {
  const { courseMetaProblems, wordMetaProblems } = await AN;
  assert.deepEqual(courseMetaProblems({ edition: '康軒', volume: '第 1 冊', gradeLevel: '國中' }), []);
  assert.ok(courseMetaProblems({ gradeLevel: '大學' }).length === 1);
  assert.deepEqual(courseMetaProblems({}), [], '舊課程沒有這些欄位也可以');
  assert.deepEqual(wordMetaProblems({ ...big, ex: 'A big dog.', confusables: ['w2'] }, { known: new Set(['w1', 'w2']) }), []);
  assert.ok(wordMetaProblems({ ...big, accept: 'large' }).length, 'accept 要是清單');
  assert.ok(wordMetaProblems({ ...big, accept: [''] }).length, 'accept 不能有空的');
  assert.ok(wordMetaProblems({ ...big, accept: ['big'] }).length, 'accept 不用放這個字自己');
  assert.ok(wordMetaProblems({ ...big, confusables: ['w9'] }, { known: new Set(['w1']) }).length, '易混淆字要是存在的字');
  assert.ok(wordMetaProblems({ ...big, confusables: ['w1'] }).length, '易混淆字不能是自己');
});

test('合成國中課程（C 班）用契約：版本、冊次、學部；字有詞性、例句、易混淆字、accept', async () => {
  const { COURSES, WORDS } = await SEED, { courseMetaProblems, wordMetaProblems } = await AN;
  const cX = COURSES.find(c => c.id === 'cX');
  assert.equal(cX.gradeLevel, '國中'); assert.ok(cX.edition && cX.volume);
  assert.deepEqual(courseMetaProblems(cX), []);
  const ws = WORDS.filter(w => w.cid === 'cX'), known = new Set(WORDS.map(w => w.id));
  assert.ok(ws.every(w => Array.isArray(w.accept) && w.pos && w.ex), '每個字都有 accept（可以是空的）、詞性、例句');
  assert.deepEqual(ws.flatMap(w => wordMetaProblems(w, { known })), []);
  assert.ok(ws.some(w => w.confusables?.length), '有易混淆字');
});
