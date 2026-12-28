// 一課一課上線：打包時只收新聲音錄好的課；放進去時一課一課合併，別的課不動。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process'), { voicePacks } = require('../tools/make-packs.cjs'), { voiceDir, isNew, readA, SRC, A } = require('./unified-voice-fixture.cjs');
const tmp = f => async () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vo-')); try { await f(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } }, M = () => import('../platform/data/firestore/media.mjs'), P = () => import('../platform/data/firestore/packs.mjs');

test('只收每個字都錄好、沒有可疑的課；聲音全部是新的，舊錄音一個都不混進來', tmp(async d => {
  const { unpackMedia } = await M(), from = voiceDir(path.join(d, 'k'), { none: ['cake', '@b'], ear: ['fish', '#-ap'], own: { 'PL-1:man': 'man' } }), r = await voicePacks(SRC, A, { from });
  assert(!r.ready.some(k => ['PL-2-0', 'PL-3-0', 'AZ-1-0'].includes(k)) && ['PL-1-0', 'PL-4-0', 'J1-1-0'].every(k => r.ready.includes(k))); const w = Object.fromEntries(r.wait.map(x => [x.k, x])); assert.deepEqual([w['PL-2-0'].none, w['PL-3-0'].ear, w['AZ-1-0'].none], [['cake'], ['fish'], ['@b']]);
  assert.equal(r.packs.voice, 'af_heart'); const pl = r.packs.books.find(b => b.book.id === 'PL'); assert.deepEqual([pl.n, pl.units.map(u => u.u)], [1, [1, 4]]); assert(!r.packs.books.some(b => b.book.id === 'AZ'));
  for (const b of r.packs.books) for (const u of b.units) { const m = unpackMedia(r.media[[u.b, u.u, u.l].join('-')]); for (const x of u.w) { assert(isNew(m.f[x[0]], b.book.id === 'PL' && u.u === 1 && x[0] === 'man' ? 'PL-1:man' : x[0]), x[0]); if (x[1] >= 0) assert(m.g[x[1]], x[0] + ' 的圖'); } }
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
  const m = /const DATA=(\{.*?\});\nconst ZH/s.exec(s), data = JSON.parse(m[1]); for (const u of data.units) for (const w of u.w) if (w[1] >= 0) w[1] += 100; fs.writeFileSync(path.join(D, 'material.js'), s.replace(m[1], () => JSON.stringify(data)));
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
  const { trialAllows } = await import('../platform/data/firestore/trial.mjs'), now = { items: { PL: { shared: true }, cold1: { name: '舊' }, OLD: { name: '舊' } } }, ok = (id, x, old = now) => trialAllows({ kind: 'merge', path: 'vm_bundles/courses', data: { ver: 2, items: { [id]: x } }, old, classId: 'c' });
  assert.equal(ok('PL', { off: ['PL-1-0'] }), true); assert.equal(ok('PL', { off: [] }), true); for (const [t, ...a] of [['別本的課', 'PL', { off: ['AZ-1-0'] }], ['舊課程', 'cold1', { off: [] }], ['不是共用的', 'OLD', { off: [] }], ['夾帶', 'PL', { off: [], classIds: ['x'] }], ['格式不對', 'PL', { off: 'PL-1-0' }], ['沒先讀過', 'PL', { off: [] }, null]]) assert.equal(ok(...a), false, t);
});
