// P1 複驗（YenYu 2026-12-24）：聽寫同音字會誤判——第 24 堂播 one，學生打 won 被判錯。
// 要給中文或句子語境；沒辦法消除歧義就不計分。聽音選字、聽音選意思的選項不能同時有兩個同音字。
const test = require('node:test');
const assert = require('node:assert/strict');
const D = import('../platform/data/phonics-lessons.mjs');
const I = import('../platform/features/phonics-items.mjs');
const Wd = import('../platform/core/words.mjs');
const S = import('../platform/data/synthetic-seed.mjs');

const lessonOf = async n => { const { phonicsLesson } = await D, { PHONICS_LESSONS, WORDS } = await S; const byEn = new Map(WORDS.filter(w => w.id.startsWith('w-ph-')).map(w => [w.en, w]));
  return { n, words: phonicsLesson(n).deck.map(en => byEn.get(en)).filter(Boolean), extra: PHONICS_LESSONS[n], data: phonicsLesson(n) }; };

test('第 24 堂聽寫 one：題目帶中文語境（one 和 won 同音），只收 one', async () => {
  const { buildItems } = await I;
  const L = await lessonOf(24), it = buildItems('dict', L).find(x => x.wid === 'w-ph-one');
  assert.ok(it, '第 24 堂聽寫有 one');
  assert.ok(it.context && it.context.zh === '一', '有中文語境「一」');
  assert.ok(!it.unscored, '有語境：照常計分');
});

test('聽音選意思、看英文選中文：選項不會同時有兩個同音字', async () => {
  const { meaningChoices } = await Wd;
  const w = (id, en, zh) => ({ id, en, zh });
  const meet = w('a', 'meet', '遇見'), pool = [meet, w('b', 'meat', '肉'), w('c', 'cat', '貓'), w('d', 'dog', '狗'), w('e', 'sun', '太陽')];
  for (let k = 0; k < 20; k++) {
    const opts = meaningChoices(meet, pool, () => (k * 0.37) % 1).map(o => o.en);
    assert.ok(opts.includes('meet') && !opts.includes('meat'), `第 ${k} 次：${opts}`);
  }
  const one = w('o', 'one', '一'), two = w('t', 'two', '二');
  const opts = meaningChoices(two, [one, two, w('x', 'to', '到'), w('y', 'too', '也'), w('c', 'cat', '貓'), w('d', 'dog', '狗'), w('s', 'sun', '太陽')], () => 0.5).map(o => o.en);
  assert.ok(!opts.includes('to') && !opts.includes('too'), `two 的選項 ${opts}`);
});

test('陌生字救援：有同音字的陌生字（沒有語境可以分）先不出；不得不出就不計分', async () => {
  const { buildItems } = await I, { PHONICS_DATA } = await D;
  const HOMO = new Set(['daze', 'mite', 'cite', 'lode', 'nay', 'wail', 'bail', 'raid', 'reek', 'vain', 'vice', 'yoke', 'sum', 'dam', 'wit', 'capital']);
  for (const P of PHONICS_DATA) {
    if (!P.skills.check) continue;
    const L = await lessonOf(P.n), items = buildItems('check', L);
    const rescue = L.extra.rescue || [];
    for (const x of items) {
      const en = rescue[+x.key.slice(1)].en;
      if (HOMO.has(en)) assert.equal(x.unscored, 'homophone', `第 ${P.n} 堂 ${en} 有同音字：不計分`);
    }
    const fresh = rescue.filter(x => !HOMO.has(x.en)).length;
    if (fresh >= items.length) assert.ok(items.every(x => !HOMO.has(rescue[+x.key.slice(1)].en)), `第 ${P.n} 堂：沒有同音字的陌生字夠用，就不出有同音字的`);
  }
});

// ── 修正之後：整個字庫 ──
const HM = import('../platform/features/homophones.mjs');
const HD = import('../platform/data/homophones.mjs');

test('同音字表（CMU 發音表＋人工核對）：有審查的例子和課程本身的同音字表；對稱；不收人名、字母名', async () => {
  const { HOMOPHONES, VARIANTS } = await HD, { sameSound, hasHomophone } = await HM;
  for (const [a, b] of [['one', 'won'], ['meet', 'meat'], ['two', 'too'], ['to', 'two'], ['sea', 'see'], ['be', 'bee'], ['mane', 'main'], ['made', 'maid'], ['sail', 'sale'], ['tale', 'tail'],
    ['pale', 'pail'], ['mail', 'male'], ['road', 'rode'], ['week', 'weak'], ['heal', 'heel'], ['lode', 'load'], ['cite', 'sight'], ['might', 'mite'], ['hi', 'high'], ['flea', 'flee'], ['wail', 'whale']])
    assert.ok(sameSound(a, b), `${a}／${b}`);
  for (const [k, xs] of Object.entries(HOMOPHONES)) for (const x of xs) {
    assert.ok(/^[a-z]+$/.test(x) && (x.length > 1 || x === 'i'), `${k}：${x}`);
    if (HOMOPHONES[x]) assert.ok(HOMOPHONES[x].includes(k), `${k}↔${x} 對稱`);
  }
  for (const x of ['gail', 'kat', 'phil', 'c', 'b', 'yu']) assert.ok(!Object.values(HOMOPHONES).flat().includes(x), `${x} 不算`);
  assert.ok(!hasHomophone('cat') && !hasHomophone('apple'));
  assert.deepEqual(VARIANTS.ax, ['axe']);
});

test('40 堂：聽了再拼、聽了再選的題目，字有同音字就帶中文語境；沒有中文就不計分', async () => {
  const { buildItems } = await I, { PHONICS_DATA } = await D, { hasHomophone } = await HM, { WORDS } = await S;
  let withCtx = 0;
  for (const P of PHONICS_DATA) {
    const L = await lessonOf(P.n);
    for (const sk of ['dict', 'blend', 'swap', 'listen']) for (const it of buildItems(sk, L, () => 0.3)) {
      const en = sk === 'swap' ? it.to : WORDS.find(w => w.id === it.wid).en;
      if (!hasHomophone(en)) { assert.ok(!it.context && !it.unscored, `第 ${P.n} 堂 ${sk} ${en}`); continue; }
      assert.ok((it.context && it.context.zh) || it.unscored === 'homophone', `第 ${P.n} 堂 ${sk} ${en}：有語境或不計分`);
      withCtx++;
    }
  }
  assert.ok(withCtx >= 40, `帶語境的題目 ${withCtx} 題`);
});

test('課程練習：每個單元、每個字當題目，聽音選意思的選項沒有同音字；美式、英式拼法都算對', async () => {
  const { meaningChoices, spellingVariants, spellingOptions } = await Wd, { sameSound } = await HM, { WORDS } = await S;
  const byUnit = new Map();
  WORDS.forEach(w => { const k = w.cid + ':' + (w.unit || ''); if (!byUnit.has(k)) byUnit.set(k, []); byUnit.get(k).push(w); });
  let n = 0;
  for (const pool of [...byUnit.values(), WORDS]) for (const w of pool.slice(0, 80)) {
    const opts = meaningChoices(w, pool, () => 0.42);
    for (let a = 0; a < opts.length; a++) for (let b = a + 1; b < opts.length; b++) assert.ok(!sameSound(opts[a].en, opts[b].en), `${w.en}：${opts[a].en}／${opts[b].en}`);
    n++;
  }
  assert.ok(n > 500);
  assert.ok(spellingVariants('ax').includes('axe') && spellingVariants('gray').includes('grey'));
  assert.ok(!spellingOptions({ en: 'one', zh: '一' }, []).has('won'), '有中文：won 不算 one');
});
