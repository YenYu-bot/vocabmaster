// 新平台自然拼讀（第 3 批；P1-3 換成百宏自然拼讀 40 堂的真正字表）：40 堂路線、同一個字庫、字母音計分規則、拼讀技能進度、陌生字救援不洩漏答案、共用圖卡。
const test = require('node:test');
const assert = require('node:assert/strict');
const route = import('../platform/features/phonics-route.mjs');
const sounds = import('../platform/features/phonics-sounds.mjs');
const skills = import('../platform/features/phonics-skills.mjs');
const seedP = import('../platform/data/synthetic-seed.mjs');
const pics = import('../platform/data/pictures.mjs');
const audioP = import('../platform/ui/audio.mjs');
const phData = import('../platform/data/phonics-lessons.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const lessonFor = async (n, classId) => {
  const { lessonSet } = await route, S = await seedP;
  const courses = S.COURSES.filter(c => c.classIds.includes(classId)), set = lessonSet(n, courses, S.WORDS);
  return { n, set, words: set ? set.ids.map(id => S.WORDS.find(w => w.id === id)) : [], extra: S.PHONICS_LESSONS[n] || {}, data: (await phData).phonicsLesson(n) };
};

test('40 堂、5 段、每段 8 堂；堂名照百宏自然拼讀', async () => {
  const { LESSONS, SEGMENTS, segLessons, lessonOf, SKILLS } = await route;
  assert.equal(LESSONS.length, 40); assert.equal(SEGMENTS.length, 5);
  for (let k = 0; k < 5; k++) assert.deepEqual(segLessons(k).map(l => l.n), Array.from({ length: 8 }, (_, j) => k * 8 + j + 1));
  assert.equal(lessonOf(9).title, '短 a'); assert.equal(lessonOf(40).title, '期末過關'); assert.equal(lessonOf(41), null);
  assert.deepEqual(SKILLS.map(s => s.name), ['字母名還是字母音', '字母音辨識', '拼讀列車', '換音列車', '拼法分類', '拆音節', '拼字切塊', '聽寫', '陌生字救援']);
});

test('同一個字庫：每一堂的字是百宏自然拼讀那一段課本的同一批單字 ID；沒分派給這班的那一段不會接進來', async () => {
  const { lessonSet, loadedLessons } = await route, S = await seedP, D = await phData;
  const vis = cid => S.COURSES.filter(c => c.classIds.includes(cid));
  assert.deepEqual(loadedLessons(vis('demo-A'), S.WORDS), Array.from({ length: 40 }, (_, i) => i + 1), 'A 班：40 堂都有字');
  assert.deepEqual(loadedLessons(vis('demo-B'), S.WORDS), Array.from({ length: 32 }, (_, i) => i + 1), 'B 班：第 5 段沒分派');
  const l9 = lessonSet(9, vis('demo-A'), S.WORDS);
  assert.equal(l9.course.id, 'ph2'); assert.equal(l9.unit.id, 'L9'); assert.equal(l9.unit.lesson, 9);
  assert.deepEqual(l9.ids, D.phonicsLesson(9).deck.map(D.phonicsWordId), '字卡＝這一堂的必教字');
  assert.ok(l9.all.length > l9.ids.length && l9.all.every(id => S.WORDS.find(w => w.id === id).unit === 'L9'), '單元裡還有額外練習的字');
  assert.equal(lessonSet(33, vis('demo-B'), S.WORDS), null, 'B 班看不到第 5 段，第 33 堂沒有字');
  // 每個字只有一筆：ID 不重複；同一個英文在不同課本中文一樣
  const ids = S.WORDS.map(w => w.id); assert.equal(new Set(ids).size, ids.length);
  const byEn = new Map(); for (const w of S.WORDS) { assert.ok(!byEn.has(w.en) || byEn.get(w.en) === w.zh, w.en); byEn.set(w.en, w.zh); }
  // 百宏自然拼讀裡同一個英文只有一個 ID（第一次出現的那一堂）；後面的堂（複習堂）用同一個 ID
  const ph = S.WORDS.filter(w => /^ph\d$/.test(w.cid)); assert.equal(new Set(ph.map(w => w.en.toLowerCase())).size, ph.length);
  for (const L of D.PHONICS_DATA) for (const en of L.deck) assert.ok(ph.some(w => w.id === D.phonicsWordId(en)), `第 ${L.n} 堂字卡 ${en} 在字庫裡`);
  // 換音列車裡在字庫的字，中文和字庫一樣
  for (const L of Object.values(S.PHONICS_LESSONS)) for (const x of L.swap) if (byEn.has(x.en)) assert.equal(x.zh, byEn.get(x.en), x.en);
  // 陌生字救援的字都不是那一堂教的字（字庫裡那一堂的單元、這一堂的字卡）
  for (const L of D.PHONICS_DATA) {
    const taught = new Set([...L.words.map(w => w[0]), ...L.deck]);
    for (const x of S.PHONICS_LESSONS[L.n].rescue) assert.ok(!taught.has(x.en), `第 ${L.n} 堂救援 ${x.en} 不能是教過的字`);
  }
});

test('切音：短母音 CVC、雙寫和 sh 類用規則；第 17～40 堂用課程的切音表（長母音、字尾 e 不發音、多音節）', async () => {
  const { spellingChunks, firstSound, graphemeSound, soundKind } = await sounds;
  assert.deepEqual(spellingChunks('cat').map(s => s.id), ['letter-c', 'letter-a-short', 'letter-t']);
  assert.deepEqual(spellingChunks('doll').map(s => s.g), ['d', 'o', 'll']);
  assert.deepEqual(spellingChunks('ship').map(s => s.id), ['blend-sh', 'letter-i-short', 'letter-p']);
  assert.deepEqual(spellingChunks('cake').map(s => [s.g, s.id]), [['c', 'letter-c'], ['a', 'pattern-a_e'], ['k', 'letter-k']], '字尾 e 不發音，不算一格');
  assert.deepEqual(spellingChunks('night').map(s => s.id), ['letter-n', 'pattern-igh', 'letter-t']);
  for (const w of ['a', 'ice cream', 'zzzzzz']) assert.equal(spellingChunks(w), null, w);
  assert.equal(firstSound('map').g, 'm'); assert.equal(graphemeSound('sh'), 'blend-sh'); assert.equal(graphemeSound('bl'), 'blend-bl'); assert.equal(graphemeSound('tch'), 'blend-ch');
  assert.equal(soundKind('pattern-a_e'), 'pattern'); assert.equal(soundKind('blend-bl'), 'blend'); assert.equal(soundKind('letter-b'), 'letter');
});

test('計分規則：用到還沒確認的字母音就不計分；只用整個字的題目照常計分；老師朗讀的字母音也不計分', async () => {
  const { scorable, UNSCORED_NOTE } = await sounds;
  const { createRecordingRegistry, SYNTHETIC_PLACEHOLDERS } = await audioP;
  const real = createRecordingRegistry([{ id: 'letter-m', kind: 'letter', src: 'm.mp3', license: '授權', verified: true }, { id: 'letter-a-short', kind: 'letter', src: 'a.mp3', license: '授權', verified: false }]);
  const syn = createRecordingRegistry(SYNTHETIC_PLACEHOLDERS, { allowPlaceholders: true });
  assert.equal(scorable(['letter-m'], { canScore: real.canScore }), true);
  assert.equal(scorable(['letter-m', 'letter-a-short'], { canScore: real.canScore }), false, '還沒聽過確認（verified:false）');
  assert.equal(scorable(['letter-t'], { canScore: real.canScore }), false, '沒有錄音');
  assert.equal(scorable(['letter-a-short'], { canScore: syn.canScore }), false, '替代音永遠不計分');
  assert.equal(scorable([], { canScore: () => false }), true, '換音列車只用整個字');
  assert.equal(scorable(['letter-m'], { canScore: real.canScore, teacher: true }), false);
  assert.equal(UNSCORED_NOTE, '這個音還沒確認，不計成績');
});

test('出題：每站最多 4 題；字母音辨識、拼讀列車、救援都用到字母音，換音列車沒有', async () => {
  const { buildItems, itemSounds } = await skills;
  const L = await lessonFor(9, 'demo-A');
  const it = k => buildItems(k, L, () => 0.3);
  assert.equal(it('listen').length, 4); assert.equal(it('blend').length, 4); assert.equal(it('swap').length, 4); assert.equal(it('check').length, 4);
  for (const x of it('listen')) { assert.equal(x.options.length, 3); assert.ok(x.options.includes(x.answer)); assert.equal(new Set(x.options).size, 3); assert.ok(itemSounds('listen', L, x).length === 3); }
  assert.deepEqual(it('swap').map(x => [x.from, x.to]), [['cat', 'hat'], ['hat', 'had'], ['had', 'dad'], ['dad', 'mad']], '第 9 堂換字梯（百宏課程）');
  assert.ok(it('swap').every(x => itemSounds('swap', L, x).length === 0));
  assert.ok(it('check').every(x => itemSounds('check', L, x).length === 3));
  assert.deepEqual(buildItems('check', { n: 13, words: [], extra: {} }), []);
});

test('陌生字救援的題目物件沒有答案：只有代號和字母數；答案另外用 rescueSecret 拿', async () => {
  const { buildItems, rescueSecret, letterBank, newRun } = await skills, S = await seedP;
  for (const n of [9, 12, 17, 25, 33, 40]) {
    const L = await lessonFor(n, 'demo-A'), items = buildItems('check', L);
    const blob = JSON.stringify(items) + JSON.stringify(newRun(n, 'check', items));
    for (const x of S.PHONICS_LESSONS[n].rescue) { assert.ok(!blob.includes(x.en) && !(x.zh && blob.includes(x.zh)), `第 ${n} 堂 ${x.en}`); }
    assert.ok(items.every(x => /^r\d+$/.test(x.key) && Object.keys(x).sort().join() === 'key,len'));
    assert.ok(!/letter-|blend-|pattern-/.test(blob), '題目也沒有字母音 ID（等於拼法）');
    assert.equal(rescueSecret(L, items[0].key).en, S.PHONICS_LESSONS[n].rescue[0].en);
    assert.equal(rescueSecret(L, 'r99'), null);
    // 字母盤是整堂共用、照字母排，看不出是哪個字
    const bank = letterBank(L); assert.deepEqual(bank, bank.slice().sort()); assert.ok(bank.length >= 14);
  }
});

test('作答：第一次作答決定第一次對不對和算不算分；之後再試另外算；試兩次才可以看答案', async () => {
  const { newRun, attempt, reveal, current, finished, runSummary, validRun } = await skills;
  const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  let r = newRun(9, 'swap', items);
  r = attempt(r, 0, false, true, 'x'); r = attempt(r, 0, true, false, 'y');
  assert.deepEqual([r.att[0].first, r.att[0].scored, r.att[0].tries, r.att[0].done], [false, true, 2, true], '第二次作答不能改掉第一次的結果和計分');
  assert.equal(attempt(r, 0, false, true), r, '做完的題不能再作答');
  r = attempt(r, 1, true, true);
  assert.equal(current(r), 2);
  assert.equal(reveal(r, 2), r, '還沒試兩次不能看答案');
  r = attempt(r, 2, false, false); r = attempt(r, 2, false, false); r = reveal(r, 2);
  assert.ok(finished(r) && r.att[2].revealed);
  assert.deepEqual(runSummary(r), { n: 3, scoredN: 2, firstOk: 1, unscored: 1, retries: 1 });
  assert.equal(validRun(r, 9, 'swap', items), r);
  assert.equal(validRun(r, 9, 'swap', items.slice(1)), null, '題目對不上就丟掉');
  assert.equal(validRun(r, 10, 'swap', items), null);
  assert.equal(validRun({ ...r, v: 2 }, 9, 'swap', items), null);
});

test('拼讀技能進度：只記計分的題目；第一次的結果只記一次；沒有計分的題目就不用寫', async () => {
  const { newRun, attempt, applyRun, normalizeProgress, skillSummary, emptyProgress } = await skills;
  const items = [{ key: 's1' }, { key: 's2' }];
  let r = newRun(9, 'swap', items);
  r = attempt(attempt(r, 0, false, true), 0, true, true); r = attempt(r, 1, true, true);
  let p = applyRun(emptyProgress(), r, '2026-12-23');
  assert.deepEqual(p, { v: 1, lessons: { 9: { swap: { first: { s1: false, s2: true }, retries: { s1: 1, s2: 0 }, runs: 1, done: true, at: '2026-12-23' } } } });
  let r2 = newRun(9, 'swap', items); r2 = attempt(r2, 0, true, true); r2 = attempt(r2, 1, true, true);
  p = applyRun(p, r2, '2026-12-24');
  assert.equal(p.lessons[9].swap.first.s1, false, '第一次的結果不會因為再做一次就變成對');
  assert.equal(p.lessons[9].swap.runs, 2);
  assert.deepEqual(skillSummary(p, 9, 'swap'), { done: true, firstOk: 1, firstN: 2, retries: 1, at: '2026-12-24' });
  let u = newRun(9, 'listen', items); u = attempt(u, 0, true, false); u = attempt(u, 1, true, false);
  assert.equal(applyRun(p, u, '2026-12-24'), null, '全部不計分：不寫');
  // 中途放棄：只記作答過、計分的題，done 還是 false
  let half = newRun(10, 'check', items); half = attempt(half, 0, false, true);
  assert.deepEqual(applyRun(emptyProgress(), half, 'd').lessons[10].check, { first: { s1: false }, retries: { s1: 0 }, runs: 1, done: false, at: 'd' });
  assert.deepEqual(normalizeProgress({ v: 9, lessons: { x: {}, 9: { bogus: {}, swap: { first: { a: 1 }, runs: '2' } } }, score: 999 }),
    { v: 1, lessons: { 9: { swap: { first: { a: 1 }, retries: {}, runs: 2, done: false, at: '' } } } });
});

test('資料層：拼讀技能每個帳號、每個班一份；不在這班就拒絕讀寫；不改學生的學習紀錄', async () => {
  const { createSyntheticAdapter } = await import('../platform/data/synthetic.mjs');
  const { skillKey } = await import('../platform/data/store.mjs');
  const storage = memStorage(), ad = createSyntheticAdapter({ storage, today: () => '2026-12-23' });
  const before = await ad.getUser('demo-s3');
  await ad.saveSkillProgress('demo-s3', 'demo-A', { v: 1, lessons: { 10: { swap: { first: { s1: true } } } } });
  assert.deepEqual((await ad.getSkillProgress('demo-s3', 'demo-B')).lessons, {}, '丙的 B 班是另一份');
  assert.equal((await ad.getSkillProgress('demo-s3', 'demo-A')).lessons[10].swap.first.s1, true);
  await assert.rejects(ad.getSkillProgress('demo-s2', 'demo-A'), /not in this class/);
  await assert.rejects(ad.saveSkillProgress('demo-s1', 'demo-B', {}), /not in this class/);
  assert.notEqual(skillKey('demo-s3', 'demo-A'), skillKey('demo-s3', 'demo-B'));
  assert.deepEqual(await ad.getUser('demo-s3'), before);
  assert.equal(ad.writeLog('demo-s3').length, 0, '沒有呼叫 updateUser');
  assert.deepEqual(Object.keys(await ad.getPhonicsLessons()).map(Number), Array.from({ length: 40 }, (_, i) => i + 1));
});

test('共用圖卡：自繪 SVG 用英文查；沒有圖的字回 null（畫面改用中文卡）；圖上沒有寫出那個字', async () => {
  const { pictureOf, hasPicture, pictureWords, PICTURES, PICTURE_ALIASES } = await pics;
  assert.equal(Object.keys(PICTURES).length, 40); assert.equal(pictureWords().length, 41);
  assert.ok(pictureOf('peg').startsWith('<svg viewBox="0 0 100 100">') && pictureOf('Peg') === pictureOf('peg'));
  assert.equal(pictureOf('cat'), null); assert.equal(hasPicture('apple'), false);
  assert.equal(pictureOf('benches'), pictureOf(PICTURE_ALIASES.benches));
  for (const [en, svg] of Object.entries(PICTURES)) {
    assert.ok(/^<svg viewBox="0 0 100 100">[\s\S]*<\/svg>$/.test(svg), en);
    assert.ok(!/<script|<image|<foreignObject|href|url\(|on\w+=/i.test(svg), en + ' 只能是畫出來的形狀');
    const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1].trim().toLowerCase());
    assert.ok(!texts.includes(en), en + ' 的圖不能寫出答案');
  }
  const S = await seedP;
  assert.ok(S.WORDS.filter(w => hasPicture(w.en)).length >= 12, '合成字裡有好幾個字有圖');
});

test('提示卡：有圖放圖（中文照設定，一直顯示時還在），沒圖是標明「中文意思」的中文卡（不是圖）', async () => {
  const { zhBox } = await import('../platform/ui/questions.mjs');
  const withPic = zhBox({ en: 'peg', zh: '衣夾', pos: 'n.' }), noPic = zhBox({ en: 'cat', zh: '貓', pos: 'n.' });
  assert.match(withPic, /class="prompt-card has-pic" data-prompt="pic" role="img"/); assert.match(withPic, /<svg/); assert.match(withPic, /<b>衣夾<\/b>/); assert.match(withPic, /aria-hidden="true"/);
  assert.ok(!/peg/.test(withPic.replace(/<svg[\s\S]*<\/svg>/, '')), '卡上沒有英文');
  assert.equal(noPic, '<div class="prompt-card zh-card" data-prompt="zh"><span class="ptag">中文意思</span><b>貓</b><small>n.</small></div>');
});
