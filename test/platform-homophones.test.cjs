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
