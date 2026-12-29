// 一課一課上線：打包時只收新聲音錄好的課；放進去時一課一課合併，別的課不動。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process'), { voicePacks } = require('../tools/make-packs.cjs'), { voiceDir, isNew, isMan, MAN, readA, SRC, A } = require('./unified-voice-fixture.cjs');
const tmp = f => async () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vo-')); try { await f(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } }, M = () => import('../platform/data/firestore/media.mjs'), P = () => import('../platform/data/firestore/packs.mjs');

test('只收每個字都錄好的課；可疑的字不放聲音、記在 q；聲音全部是新的，舊錄音一個都不混進來', tmp(async d => {
  const { unpackMedia } = await M(), from = voiceDir(path.join(d, 'k'), { none: ['cake', '@b'], ear: ['fish', '#-ap'], own: { 'PL-1:man': 'man' } }), r = await voicePacks(SRC, A, { from });
  assert(!r.ready.some(k => ['PL-2-0', 'AZ-1-0'].includes(k)) && ['PL-1-0', 'PL-3-0', 'PL-4-0', 'J1-1-0'].every(k => r.ready.includes(k))); const w = Object.fromEntries(r.wait.map(x => [x.k, x])); assert.deepEqual([w['PL-2-0'].none, w['AZ-1-0'].none], [['cake'], ['@b']]); assert.deepEqual([r.quietWords.filter(x => x[0] === 'PL-3-0'), r.packs.books.find(b => b.book.id === 'PL').units.map(u => u.q)], [[['PL-3-0', 'fish']], [undefined, ['fish'], undefined]]);
  assert.equal(r.packs.voice, 'af_heart'); const pl = r.packs.books.find(b => b.book.id === 'PL'); assert.deepEqual([pl.n, pl.units.map(u => u.u)], [1, [1, 3, 4]]); assert(!r.packs.books.some(b => b.book.id === 'AZ'));
  for (const b of r.packs.books) for (const u of b.units) { const m = unpackMedia(r.media[[u.b, u.u, u.l].join('-')]); for (const x of u.w) { if (x[1] >= 0) assert(m.g[x[1]], x[0] + ' 的圖'); if ((u.q || []).includes(x[0])) { assert(!(x[0] in m.f), '可疑的不能混進檔案'); continue; } assert(isNew(m.f[x[0]], b.book.id === 'PL' && u.u === 1 && x[0] === 'man' ? 'PL-1:man' : x[0]), x[0]); } }
  const snd = unpackMedia(r.media.snd).f, old = readA('snd').f; assert(isNew(snd['#-an'], '#-an')); assert.equal(snd['#a'], old['#a']); assert(!('#-ap' in snd)); assert.deepEqual(r.quiet, ['#-ap']);
}));
test('聽過可以的就放行；可以只挑幾課；沒有的課、沒有錄音資料夾會說出來', tmp(async d => {
  const from = voiceDir(path.join(d, 'k'), { heard: ['fish', '@b'] }), r = await voicePacks(SRC, A, { from }); assert.deepEqual([r.wait, r.quiet], [[], []]); assert(r.ready.includes('PL-3-0') && r.ready.includes('AZ-1-0'));
  assert.deepEqual((await voicePacks(SRC, A, { from, lessons: ['PL-1-0'] })).ready, ['PL-1-0']); await assert.rejects(voicePacks(SRC, A, { from, lessons: ['PL-9-0'] }), /沒有這一課/); await assert.rejects(voicePacks(SRC, A, { from: d }), /plan\.json/);
  const T = path.join(__dirname, '../tools/make-packs.cjs'), out = path.join(d, 'x.bhcs'), run = (...a) => spawnSync(process.execPath, [T, SRC, out, ...a], { encoding: 'utf8' }); assert.notEqual(run('--lessons=PL-1-0').status, 0); assert.notEqual(run('--vioce=' + from).status, 0); assert(!fs.existsSync(out)); const ok = run('--voice=' + from, '--lessons=PL-1-0'); assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /可以放：1 課（PL-1-0）/);
  const { openPackFile } = await M(), X = await openPackFile(new Blob([fs.readFileSync(out)])); assert.equal(X.packs.voice, 'af_heart'); assert.deepEqual(Object.keys(X.media), ['PL-1-0', 'snd']);
}));
test('圖片號碼跟著圖走：重做教材、號碼換過，同一張圖還是同一號', tmp(async d => {
  const from = voiceDir(path.join(d, 'k')), a = await voicePacks(SRC, A, { from, lessons: ['PL-1-0'] }), D = path.join(d, 'm'), s = fs.readFileSync(SRC, 'utf8'); fs.mkdirSync(path.join(D, 'a'), { recursive: true });
  const m = /const DATA=(\{.*?\});\r?\nconst ZH/s.exec(s), data = JSON.parse(m[1]); for (const u of data.units) for (const w of u.w) if (w[1] >= 0) w[1] += 100; fs.writeFileSync(path.join(D, 'material.js'), s.replace(m[1], () => JSON.stringify(data)));
  for (const k of ['PL-1-0', 'snd']) { const o = readA(k); fs.writeFileSync(path.join(D, 'a', k + '.js'), 'BHA(' + JSON.stringify({ ...o, g: Object.fromEntries(Object.entries(o.g).map(([i, g]) => [+i + 100, g])) }) + ');\n'); }
  const b = await voicePacks(path.join(D, 'material.js'), path.join(D, 'a'), { from, lessons: ['PL-1-0'] }); assert.deepEqual(b.packs.books[0].units, a.packs.books[0].units); assert(Buffer.from(b.media['PL-1-0']).equals(Buffer.from(a.media['PL-1-0'])));
}));
test('合併：新的課加進去、改過的課換掉、檔案裡沒有的課照舊；同一份再放一次沒有變化', tmp(async d => {
  const { readPacks, mergePack } = await P(), { writePackFile, openPackFile } = await M(), from = voiceDir(path.join(d, 'k')), one = async (...lessons) => { const r = await voicePacks(SRC, A, { from, lessons }), X = await openPackFile(new Blob([await writePackFile(r.packs, r.media)])); return (await readPacks(X.packs, X.media))[0]; };
  const names = l => l.map(u => u.u), first = await mergePack(await one('PL-2-0'), null); assert.deepEqual([names(first.lessons.added), first.base, first.order], [[2], '', 1 - 1000]); assert.equal((await mergePack(await one('PL-2-0'), first.json)).hash, first.hash);
  const two = await mergePack(await one('PL-1-0'), first.json), j = JSON.parse(two.json), was = JSON.parse(first.json); assert.deepEqual([names(j.units), names(two.lessons.added), names(two.lessons.changed), two.base], [[1, 2], [1], [], first.hash]); assert.deepEqual(j.media['PL-2-0'], was.media['PL-2-0']); assert(j.media['PL-1-0'] && j.media.snd); assert.deepEqual(j.units[1], was.units[0]);
  const x = await one('PL-1-0'), alt = JSON.parse(x.json); alt.units[0].w[0][6] = '改過'; const three = await mergePack({ ...x, json: JSON.stringify(alt) }, two.json); assert.deepEqual([names(three.lessons.added), names(three.lessons.changed)], [[], [1]]); assert.equal(JSON.parse(three.json).units.length, 2);
}));
test('白名單：可以收起一課；別的書的課、舊課程、夾帶別的欄位都擋', async () => {
  const { trialAllows } = await import('../platform/data/firestore/trial.mjs'), now = { items: { PL: { shared: true }, cold1: { name: '舊' }, OLD: { name: '舊' } } }, ok = (id, x, old = now) => trialAllows({ kind: 'merge', path: 'vm_bundles/courses', data: { ver: 2, items: { [id]: x } }, old, classes: ['c'] });
  assert.equal(ok('PL', { off: ['PL-1-0'] }), true); assert.equal(ok('PL', { off: [] }), true); for (const [t, ...a] of [['別本的課', 'PL', { off: ['AZ-1-0'] }], ['舊課程', 'cold1', { off: [] }], ['不是共用的', 'OLD', { off: [] }], ['夾帶', 'PL', { off: [], classIds: ['x'] }], ['格式不對', 'PL', { off: 'PL-1-0' }], ['沒先讀過', 'PL', { off: [] }, null]]) assert.equal(ok(...a), false, t);
});
test('男聲：整課都錄好才一起放，沒好也不擋住這一課；女聲的「聽過可以」不算男聲的', tmp(async d => {
  const { unpackMedia } = await M(), from = voiceDir(path.join(d, 'k'), { heard: ['cake'] }); voiceDir(from, { ...MAN, none: ['fish'], ear: ['cake'] }); const r = await voicePacks(SRC, A, { from, lessons: ['PL-1-0', 'PL-2-0', 'PL-3-0'], male: MAN.voice });
  assert.deepEqual([r.ready, r.men, r.menWait.map(x => [x.k, x.none]), r.packs.books[0].units.map(u => u.mq)], [['PL-1-0', 'PL-2-0', 'PL-3-0'], ['PL-1-0', 'PL-2-0'], [['PL-3-0', ['fish']]], [undefined, ['cake'], undefined]]);
  const f = unpackMedia(r.media['PL-1-0']).f, m = unpackMedia(r.media['PL-1-0-m']), W = r.packs.books[0].units[0].w.map(w => w[0]); assert.deepEqual([Object.keys(m.f), m.g], [W, {}]); for (const w of W) assert(isNew(f[w], w) && isMan(m.f[w], w), w);
  assert(!('cake' in unpackMedia(r.media['PL-2-0-m']).f)); voiceDir(from, { ...MAN, heard: ['cake'] }); { const x = await voicePacks(SRC, A, { from, lessons: ['PL-2-0'], male: MAN.voice }); assert.deepEqual([x.men, x.packs.books[0].units[0].mq], [['PL-2-0'], undefined]); } assert(!('men' in await voicePacks(SRC, A, { from })));
}));
test('男聲之後才補：算這一課有更新；再放只有女聲的檔，男聲留著；字換過，舊的男聲就拿掉', tmp(async d => {
  const { readPacks, mergePack } = await P(), { writePackFile, openPackFile } = await M(), from = voiceDir(path.join(d, 'k')); voiceDir(from, MAN);
  const one = async male => { const r = await voicePacks(SRC, A, { from, lessons: ['PL-1-0'], male }), X = await openPackFile(new Blob([await writePackFile(r.packs, r.media)])); return (await readPacks(X.packs, X.media))[0]; }, keys = p => Object.keys(JSON.parse(p.json).media);
  const a = await mergePack(await one(null), null), b = await mergePack(await one(MAN.voice), a.json); assert.deepEqual([keys(a), keys(b), b.lessons.added.length, b.lessons.changed.length], [['PL-1-0', 'snd'], ['PL-1-0', 'PL-1-0-m', 'snd'], 0, 1]);
  const c = await mergePack(await one(null), b.json); assert.deepEqual([c.hash === b.hash, c.lessons.changed.length], [true, 0]); assert.equal((await mergePack(await one(MAN.voice), b.json)).hash, b.hash);
  const x = await one(null), alt = JSON.parse(x.json); alt.units[0].w[0][0] = 'new'; assert.deepEqual(keys(await mergePack({ ...x, json: JSON.stringify(alt) }, b.json)), ['PL-1-0', 'snd']);
}));
test('一次聽完的網頁：只列錄完的課裡可疑的音，同一個音只出現一次；字尾音和男聲另外列', tmp(async d => {
  const { pending, page } = require('../tools/listen-page.cjs'), from = voiceDir(path.join(d, 'k'), { none: ['cake'], ear: ['fish', '#-ap', '@b'] }); voiceDir(from, { ...MAN, ear: ['fish'] });
  const r = pending(SRC, A, from, { books: ['AZ', 'PL'], male: MAN.voice }), L = r.groups.map(g => [g.sex, g.items.map(i => i.key)]); assert.deepEqual(L, [['f', ['@b']], ['f', ['fish']], ['f', ['#-ap']], ['m', ['fish']]]); assert.deepEqual([r.more, r.un], [{ f: 2, m: 1 }, { f: 1, m: 0 }]); assert.deepEqual(r.groups[1].items[0].why, ['字尾偏弱']);
  const h = page(r); assert.equal(h.match(/class="r"/g).length, 4); assert.match(h, /共 4 個[\s\S]*女聲有 2 課會多出這些字的發音和題目、男聲有 1 課/); assert.doesNotThrow(() => new Function(/<script>([\s\S]*)<\/script>/.exec(h)[1])); assert.throws(() => pending(SRC, A, from, { books: ['ZZ'] }), /沒有這本書/);
}));
test('可疑的字太多就整課先不放：至少留 4 個字、每本教材 1 個、字母課每個字母 1 個', tmp(async d => {
  const all = k => require('../tools/make-packs.cjs').packsOf(SRC).books.flatMap(b => b.units).find(u => [u.b, u.u, u.l].join('-') === k), pl = all('PL-1-0').w.map(w => w[0]), az = all('AZ-1-0'), one = az.texts[0].groups[0][1];
  const go = (n, ear, lessons) => voicePacks(SRC, A, { from: voiceDir(path.join(d, n), { ear }), lessons }); assert.deepEqual((await go('a', pl.slice(3), ['PL-1-0'])).ready, []); const r = await go('b', [...one], ['AZ-1-0', 'PL-1-0']); assert.deepEqual([r.ready, r.wait.map(x => [x.k, x.ear.length > 0])], [['PL-1-0'], [['AZ-1-0', true]]]);
}));
test('後來聽過可以：同一課再放一次，字就有聲音，算這一課有改', tmp(async d => {
  const { readPacks, mergePack } = await P(), { writePackFile, openPackFile } = await M(), one = async o => { const r = await voicePacks(SRC, A, { from: voiceDir(path.join(d, 'k'), o), lessons: ['PL-3-0'] }), X = await openPackFile(new Blob([await writePackFile(r.packs, r.media)])); return (await readPacks(X.packs, X.media))[0]; };
  const a = await mergePack(await one({ ear: ['fish'] }), null), b = await mergePack(await one({ heard: ['fish'] }), a.json); assert.deepEqual([JSON.parse(a.json).units[0].q, JSON.parse(b.json).units[0].q, b.lessons.changed.length, b.lessons.added.length], [['fish'], undefined, 1, 0]);
}));

test('女聲沒確認、男聲可以的字照樣放得進去；之後只補女聲，男聲還沒確認的字照舊不出聲', async () => {
  const { readPacks, mergePack } = await import('../platform/data/firestore/packs.mjs'), from = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-mq-')), pack = async male => { const r = await voicePacks(SRC, A, { from, lessons: ['PL-3-0'], male }); return (await readPacks(r.packs, r.media))[0]; }, unit = p => JSON.parse(p.json).units[0];
  voiceDir(from, { ear: ['fish'] }); voiceDir(from, { ...MAN, ear: ['ship'] }); const a = await mergePack(await pack(MAN.voice), null); assert.deepEqual([unit(a).q, unit(a).mq], [['fish'], ['ship']]);
  voiceDir(from, { ear: ['fish'], heard: ['fish'] }); const b = await mergePack(await pack(null), a.json); assert.deepEqual([unit(b).q, unit(b).mq, 'PL-3-0-m' in JSON.parse(b.json).media], [undefined, ['ship'], true]);
  assert.equal((await mergePack(await pack(null), b.json)).hash, b.hash); fs.rmSync(from, { recursive: true, force: true });
});

// 12/29 正式的教材檔：button、shorten 這類字兩個聲音都還沒確認，舊的做檔工具只記在 q，男聲的 mq 沒寫 → 網頁整份擋下來
test('兩個聲音都還沒確認、只記了女聲的字：補上男聲的記號就放得進去；之後只補女聲，男聲還是不出聲；真的漏錄的照樣擋', tmp(async d => {
  const { readPacks, mergePack, checkSound } = await P(), { writePackFile, openPackFile, soundsOf } = await M(), { check } = require('../tools/check-pack.cjs'), from = voiceDir(path.join(d, 'k'), { ear: ['fish', 'ship'] }); voiceDir(from, { ...MAN, ear: ['fish'] });
  const r = await voicePacks(SRC, A, { from, lessons: ['PL-3-0'], male: MAN.voice }), u0 = r.packs.books[0].units[0]; assert.deepEqual([u0.q.slice().sort(), u0.mq], [['fish', 'ship'], ['fish']]);
  const file = async f => { const p = JSON.parse(JSON.stringify(r.packs)); f(p.books[0].units[0]); return new Blob([await writePackFile(p, r.media)]); }, open = async b => openPackFile(b), read = async X => (await readPacks(X.packs, X.media))[0];
  const old = await file(u => { delete u.mq; }), X = await open(old), good = await open(await file(() => {})); assert.deepEqual([await checkSound(X), X.packs.books[0].units[0].mq, await checkSound(good)], [[], ['fish'], []]);   // 女聲沒確認但男聲可以的 ship 不補，男聲照樣有
  assert(!soundsOf(await X.read('PL-3-0-m')).includes('fish') && soundsOf(await X.read('PL-3-0-m')).includes('ship')); const a = await mergePack(await read(X), null); assert.equal(a.hash, (await mergePack(await read(good), null)).hash, '補完和新工具做的一模一樣');
  voiceDir(from, { heard: ['fish', 'ship'] }); const w = await voicePacks(SRC, A, { from, lessons: ['PL-3-0'] }), b = await mergePack((await readPacks(w.packs, w.media))[0], a.json), u = JSON.parse(b.json).units[0]; assert.deepEqual([u.q, u.mq], [undefined, ['fish']]);
  for (const [f, re] of [[u => { delete u.q; delete u.mq; }, /女聲 2 個字（.*）、男聲 1 個字（fish）/], [u => { u.q = ['fish']; }, /」女聲 1 個字（ship）$/], [u => { u.mq = ['fish', 'ship']; }, /」男聲 1 個字（ship）$/], [u => { u.q = ['fish', 'ship', u.w.map(w => w[0]).find(w => !['fish', 'ship'].includes(w))]; }, /」女聲 1 個字/]]) assert.match((await checkSound(await open(await file(f))))[0], re);
  const at = path.join(d, 'x.bhcs'); fs.writeFileSync(at, Buffer.from(await old.arrayBuffer())); const c = await check(at); assert.deepEqual([c.bad, c.lessons, c.male, c.quiet, c.filled], [[], 1, 1, 2, 1]);
}));

// 12/29 YenYu：「讓學生自己選，50以內自訂，也加下一批按鈕。」勾了 50 個字，原本只在同 8 個字裡轉
test('一次練幾個字：1～50 自己填，填錯用預設；選的字全部練過一輪才重複', async () => {
  const { batchSize, nextBatch, BATCH } = await import('../platform/unified/batch.mjs'); assert.deepEqual(BATCH, { max: 50, free: 8, mix: 10 });
  assert.deepEqual([12, '12', 50, 51, 999, 0, -3, 7.9, '', null, undefined, 'abc', NaN].map(v => batchSize(v, 8)), [12, 12, 50, 50, 50, 1, 1, 7, 8, 8, 8, 8, 8]);
  const items = Array.from({ length: 50 }, (_, i) => ({ id: 'w' + i, u: i < 30 ? 'A' : 'B', r: i % 3 }));
  for (const mix of [true, false]) for (const n of [1, 7, 8, 20, 50]) { const done = []; let k = 0; for (;;) { const b = nextBatch(items, { n, done, mix }); if (!b.now.length) break; k++; assert(b.now.length <= n && b.now.every(i => !done.includes(i)), '還沒練完就重複'); done.push(...b.now); assert.equal(b.left, 50 - done.length); if (b.left) assert.equal(b.now.length, n); } assert.deepEqual([k, new Set(done).size], [Math.ceil(50 / n), 50]); }
  const m = nextBatch(items, { n: 10, mix: true }).now; assert.equal(m.filter(i => +i.slice(1) < 30).length, 5, '兩課輪流出');
  const f = nextBatch(items, { n: 8 }).now; assert.deepEqual(f, ['w0', 'w3', 'w6', 'w9', 'w12', 'w15', 'w18', 'w21'], '還不會的先出，照教材順序'); assert.deepEqual(nextBatch(items, { n: 8, first: ['w5', 'w1'] }).now, ['w1', 'w5']); assert.deepEqual(nextBatch(items.slice(0, 3), { n: 50, mix: true }).now.sort(), ['w0', 'w1', 'w2']);
});
