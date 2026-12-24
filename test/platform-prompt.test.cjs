// P1-5：圖卡與「中文意思何時出現」。有圖卡的字照設定；沒有圖的字是中文卡（看中文選字、聽音選意思），中文一定顯示，不說成圖。
const test = require('node:test');
const assert = require('node:assert');
const P = import('../platform/ui/prompt.mjs');
const peg = { id: 'p', en: 'peg', zh: '衣夾', pos: 'n.' }, cat = { id: 'c', en: 'cat', zh: '貓', pos: 'n.' };
const pics = ['desk', 'belt', 'nest', 'wig'].map((en, i) => ({ id: 'x' + i, en, zh: '中' + i }));
const texts = ['dog', 'sun', 'hat'].map((en, i) => ({ id: 't' + i, en, zh: '字' + i }));
const noPicWords = s => !/圖/.test(s.replace(/<svg[\s\S]*?<\/svg>/g, '')) && !/role="img"/.test(s);

test('中文何時出現：沒有圖一定顯示；有圖照設定（看答案時才出現要作答後才出現）', async () => {
  const { zhVisible } = await P;
  for (const m of ['看答案時才出現', '一直顯示', '不顯示']) assert.equal(zhVisible(cat, m), true, '沒有圖：' + m);
  assert.equal(zhVisible(peg, '一直顯示'), true);
  assert.equal(zhVisible(peg, '看答案時才出現'), false); assert.equal(zhVisible(peg, '看答案時才出現', true), true);
  assert.equal(zhVisible(peg, '不顯示'), false); assert.equal(zhVisible(peg, '不顯示', true), false);
});

test('提示卡：中文卡沒有「圖」字眼、沒有 role="img"；圖卡中文還沒出現時 aria-label 不念出中文', async () => {
  const { promptCard, revealZh } = await P;
  for (const m of ['看答案時才出現', '一直顯示', '不顯示']) {
    const c = promptCard(cat, m);
    assert.ok(noPicWords(c) && /data-prompt="zh"/.test(c) && /中文意思/.test(c) && /<b>貓<\/b>/.test(c), '中文卡：' + m);
  }
  const later = promptCard(peg, '看答案時才出現');
  assert.match(later, /data-prompt="pic"/); assert.match(later, /data-later="1"/); assert.ok(!later.includes('衣夾'), '還沒作答：沒有中文（連 aria-label 都沒有）');
  assert.ok(promptCard(peg, '看答案時才出現', { answered: true }).includes('<b>衣夾</b>'));
  assert.ok(promptCard(peg, '一直顯示').includes('<b>衣夾</b>'));
  const never = promptCard(peg, '不顯示', { answered: true });
  assert.ok(!never.includes('衣夾') && !/data-later/.test(never), '不顯示：作答後也沒有中文');
  // revealZh：作答後補上中文
  const fake = { attrs: {}, html: '', removeAttribute(k) { delete this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; }, insertAdjacentHTML(_, h) { this.html += h; } };
  revealZh({ querySelector: () => fake }, peg);
  assert.equal(fake.html, '<b>衣夾</b><small>n.</small>'); assert.equal(fake.attrs['aria-label'], '圖卡：衣夾');
});

test('題名：一題一題照那個字；列表照這一組字（全有圖、全沒圖、混在一起）', async () => {
  const { typeName, listName } = await P;
  assert.equal(typeName('pic', true), '看圖選字'); assert.equal(typeName('pic', false), '看中文選字');
  assert.equal(typeName('listen', true), '聽音選圖'); assert.equal(typeName('listen', false), '聽音選意思');
  assert.equal(typeName('card', true), '圖卡'); assert.equal(typeName('card', false), '中文卡');
  assert.equal(typeName('mc', false), null);
  assert.equal(listName('pic', 4, 4).name, '看圖選字'); assert.equal(listName('pic', 0, 4).name, '看中文選字');
  assert.equal(listName('listen', 0, 4).name, '聽音選意思'); assert.equal(listName('card', 0, 3).name, '中文卡');
  assert.equal(listName('pic', 2, 5).name, '看圖／看中文選字'); assert.equal(listName('listen', 1, 5).name, '聽音選圖／選意思');
  assert.ok(!/圖/.test(listName('pic', 0, 4).desc + listName('listen', 0, 4).desc + listName('card', 0, 4).desc), '全沒圖：說明也沒有「圖」');
});

test('聽音題：要聽的字有圖、湊得到 3 個有圖的其他字才是聽音選圖；否則聽音選意思', async () => {
  const { listenPool } = await P;
  assert.equal(listenPool(peg, [peg, ...pics]).picture, true);
  assert.ok(listenPool(peg, [peg, ...pics, ...texts]).pool.every(w => ['peg', 'desk', 'belt', 'nest', 'wig'].includes(w.en)), '選項只從有圖的字挑');
  assert.equal(listenPool(peg, [peg, pics[0], pics[1], ...texts]).picture, false, '有圖的字不夠：聽音選意思');
  assert.equal(listenPool(cat, [cat, ...pics]).picture, false, '要聽的字沒有圖：聽音選意思');
});
