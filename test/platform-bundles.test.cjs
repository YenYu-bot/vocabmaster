// platform-13：教材打包和借字投影（vm_bundles/r_{課程}，和 bhcs-system 規則對齊）。
//   一門課程的單元借了別門課程的字，只把用到的那幾個字抄一份到 r_{這門課程}（ID、家的 cid 不變）；不會讓這一班讀到別門課程整份的 w_。
//   合成資料層的 getWords 和正式資料層的發布用同一個 borrowedWords，結果要和以前「全部的字裡挑看得到的」一模一樣。
const test = require('node:test');
const assert = require('node:assert/strict');

test('借字投影：只抄用到的字，ID 和家的 cid 不變；登記誰引用誰', async () => {
  const { borrowedWords, borrowRegistry } = await import('../platform/features/course-words.mjs');
  const { buildBundles, borrowedBundle } = await import('../platform/features/bundles.mjs');
  const words = [{ id: 'w1', cid: 'cHome', en: 'ship' }, { id: 'w2', cid: 'cHome', en: 'shop' }, { id: 'w3', cid: 'cB', en: 'pen' }];
  const cB = { id: 'cB', classIds: ['B'], units: [{ id: 'u1', groups: [{ rule: 'sh', wordIds: ['w1', 'w3', 'nope'] }] }] };
  const cHome = { id: 'cHome', classIds: ['C'] };
  assert.deepEqual(Object.keys(borrowedWords(cB, words)), ['w1'], '自己家的 w3、不存在的字不算借');
  assert.deepEqual(borrowRegistry([cB, cHome], words), { cHome: ['cB'] });
  assert.deepEqual(borrowedBundle(cB, words, 7), { cid: 'cB', ver: 7, src: { cHome: 7 }, words: { w1: { cid: 'cHome', en: 'ship' } } }, 'platform-14：src 記家的版本');
  const b = buildBundles({ courses: [cB, cHome], words, ver: 7 });
  assert.deepEqual(b._index, { c: 7, w: { cB: 7, cHome: 7 }, r: { cB: 7 }, s: { cHome: ['cB'] } });
  assert.deepEqual(Object.keys(b).sort(), ['_index', 'courses', 'r_cB', 'w_cB', 'w_cHome']);
  assert.deepEqual(Object.keys(b.w_cHome.words), ['w1', 'w2']);
  assert.equal(b.courses.items.cB.id, undefined, '課程內容不放 id（照 VocabMaster 打包格式）');
});

test('合成資料：getWords（w_＋r_）和以前從全部的字挑出來的結果一樣；百宏自然拼讀第 5 段只借用到的字', async () => {
  const { COURSES, WORDS } = await import('../platform/data/synthetic-seed.mjs');
  const { wordsInCourses, borrowedWords } = await import('../platform/features/course-words.mjs');
  const { buildBundles } = await import('../platform/features/bundles.mjs');
  const { createAdapter } = await import('../platform/data/adapter.mjs');
  const m = new Map(), storage = { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  const ad = createAdapter('synthetic', { storage, today: () => '2026-12-24' });
  for (const c of COURSES) {
    const now = (await ad.getWords([c.id])).map(w => w.id).sort();
    const old = wordsInCourses([c], WORDS).map(w => w.id).sort();
    assert.deepEqual(now, old, c.id);
  }
  const b = buildBundles({ courses: COURSES, words: WORDS, ver: 1 });
  const ph5 = COURSES.find(c => c.id === 'ph5'), lent = borrowedWords(ph5, WORDS);
  assert.ok(Object.keys(lent).length > 0, '第 38～40 堂複習前面的字');
  assert.deepEqual(Object.keys(b.r_ph5.words).sort(), Object.keys(lent).sort());
  const homes = new Set(Object.values(b.r_ph5.words).map(w => w.cid));
  assert.ok([...homes].every(h => h !== 'ph5' && /^ph[1-4]$/.test(h)));
  const fromHomes = [...homes].reduce((n, h) => n + Object.keys(b['w_' + h].words).length, 0);
  assert.ok(Object.keys(b.r_ph5.words).length < fromHomes, `r_ph5 只有 ${Object.keys(b.r_ph5.words).length} 個字，不是第 1～4 段全部 ${fromHomes} 個`);
  assert.deepEqual(await ad.publishBorrowedWords(['ph5']), { ph5: Object.keys(lent).length });
});
