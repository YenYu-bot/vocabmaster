// 教材.js（＋旁邊的 a/ 圖音）→ 教材包（.bhcs）：主管登入後在「教材」頁選這個檔，放進資料庫。打包好的正式網頁裡不含字表、圖片和錄音。
//   node tools/make-packs.cjs <教材.js> <輸出.bhcs> [a 資料夾]
//   node tools/make-packs.cjs <教材.js> <輸出.bhcs> [a 資料夾] --voice=<錄音資料夾> [--lessons=PL-1-0,PL-2-0]
//     一課一課上線用：發音直接拿新聲音的檔（不拿 a/ 裡的舊錄音），只收「每個字都錄好」的課，其他課列出原因、不放進檔案。
//     錄好但可疑的字：先不放聲音，記在課的 q（男聲是 mq），網頁上照列、不出聲、不出題，不擋住整課。
//     再加 --male=am_fenrir：男聲整課都錄好、沒有可疑的，就一起放進去（檔案裡叫「課-m」）；男聲還沒好不會擋住這一課。
//     可疑的錄音聽過覺得可以：把那個字寫進錄音資料夾的「聽過可以.txt」，一行一個（同字不同唸法寫 書-課:字，例如 J2-9:close）。男聲另外寫在「聽過可以-男聲.txt」。
// 真的教材包有出版社內容，只能放在 repo 外面的私人資料夾。
const fs = require('fs'), path = require('path'), { createHash } = require('crypto'), root = path.join(__dirname, '..');
const keyOf = u => [u.b, u.u, u.l].join('-'), readA = f => { const s = fs.readFileSync(f, 'utf8'); return JSON.parse(s.slice(s.indexOf('BHA(') + 4, s.lastIndexOf(')'))); };
function packsOf(file) {
  const s = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), D = JSON.parse(/const DATA=(\{.*?\});\nconst ZH/s.exec(s)[1]);
  const plain = w => w.toLowerCase().replace(/-/g, '');
  return { format: 'bhcs-packs/1', snd: D.snd ? 1 : 0, credit: D.credit || '', books: D.books.map((book, n) => {
    const units = D.units.filter(u => u.b === book.id), used = new Set(units.flatMap(u => u.w.map(w => plain(w[0]))));
    return { n, book, units, views: (D.views || []).filter(v => v.b === book.id), syl: Object.fromEntries(Object.entries(D.syl || {}).filter(([k]) => used.has(k))) };
  }) };
}
// 一課一個 a/<課>.js：BHA({k,g,f})
async function mediaOf(dir, packs) {
  const { packMedia } = await import('../platform/data/firestore/media.mjs'), out = {}, miss = [];
  for (const k of [...packs.books.flatMap(b => b.units.map(u => [u.b, u.u, u.l].join('-'))), ...(packs.snd ? ['snd'] : [])]) { const f = path.join(dir, k + '.js'); if (!fs.existsSync(f)) { miss.push(k); continue; } out[k] = packMedia(readA(f)); }
  return { media: out, miss };
}
// 新聲音的錄音資料夾：plan.json／plan2.json（唸法表）、words40/<聲音>/<指紋>.mp3、meta/<聲音>/<指紋>.json（錄完才有；bad 不是空的＝可疑）
function voiceClips(dir, voice, okName = '聽過可以.txt') {
  const J = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}), P = J(path.join(dir, 'plan.json')), P2 = J(path.join(dir, 'plan2.json')), okf = path.join(dir, okName);
  if (!Object.keys(P).length) throw new Error('錄音資料夾裡沒有 plan.json');
  const heard = new Set(fs.existsSync(okf) ? fs.readFileSync(okf, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).map(x => x.trim()).filter(Boolean) : []);
  // → [狀態, 名稱, 音檔]。沒列在唸法表的一律當成還沒錄
  const files = k => { const h = createHash('sha1').update(k).digest('hex').slice(0, 16); return [path.join(dir, 'meta', voice, h + '.json'), path.join(dir, 'words40', voice, h + '.mp3')]; };
  const at = k => { const [m, f] = files(k); if (!(k in P || k in P2) || !fs.existsSync(m) || !fs.existsSync(f)) return ['none', k]; const bad = J(m).bad; if (!(Array.isArray(bad) && !bad.length) && !heard.has(k)) return ['ear', k]; return ['ok', k, fs.readFileSync(f).toString('base64')]; };
  return { flagged: k => { const [m, f] = files(k), b = J(m).bad; return { why: Array.isArray(b) ? b.map(String) : ['沒有檢查結果'], mp3: fs.readFileSync(f).toString('base64') }; }, word: (u, w) => at(`${u.b}-${u.u}:${w}` in P ? `${u.b}-${u.u}:${w}` : w), sound: at, sounds: Object.keys(P2) };
}
// 圖片的號碼改用內容的指紋：原本的號碼每次重做教材都可能換，分批放的課會對錯圖
const picId = uri => parseInt(createHash('sha256').update(uri).digest('hex').slice(0, 12), 16);
async function voicePacks(src, dir, { from, voice = 'af_heart', lessons = null, male = null }) {
  const { packMedia } = await import('../platform/data/firestore/media.mjs'), V = voiceClips(from, voice), all = packsOf(src), media = {}, ready = [], wait = [], quietWords = [], men = [], menWait = [], Man = male && voiceClips(from, male, '聽過可以-男聲.txt');
  if (lessons) { const have = new Set(all.books.flatMap(b => b.units.map(keyOf))), no = lessons.filter(k => !have.has(k)); if (no.length) throw new Error('沒有這一課：' + no.join('、')); }
  const books = all.books.map(b => ({ ...b, units: b.units.map(u => {
    const k = keyOf(u), f = path.join(dir, k + '.js'); if (lessons && !lessons.includes(k)) return null; if (!fs.existsSync(f)) { wait.push({ k, file: true, none: [], ear: [] }); return null; }
    const old = readA(f), clip = {}, q = [], why = { none: [], ear: [] }, take = (name, r) => { if (r[0] === 'ok') clip[name] = r[2]; else if (!why[r[0]].includes(r[1])) why[r[0]].push(r[1]); };
    for (const w of u.w) { const r = V.word(u, w[0]); if (r[0] === 'ear') { if (!q.includes(w[0])) q.push(w[0]); } else take(w[0], r); } for (const n of Object.keys(old.f || {})) if (/^[@#]/.test(n)) take(n, V.sound(n));   // 字母的名稱也在課的檔案裡
    const nopic = u.w.filter(w => w[1] >= 0 && !(old.g || {})[w[1]]).map(w => w[0]); // 可疑的太多，這一課就練不起來：整課至少留 4 個字，每本教材至少 1 個；字母課每個字母至少 1 個
    const few = u.w.length - q.length < Math.min(4, u.w.length) || u.texts.some(t => (t.groups.some(g => g[1].length) && t.groups.every(g => g[1].every(w => q.includes(w)))) || (b.book.kind === 'letters' && t.groups.some(g => g[1].length && g[1].every(w => q.includes(w))))); if (few) why.ear.push(...q);
    if (why.none.length || why.ear.length || nopic.length) { wait.push({ k, ...why, nopic }); return null; }
    const id = Object.fromEntries(Object.entries(old.g || {}).map(([i, g]) => [i, picId(g)])); media[k] = packMedia({ g: Object.fromEntries(Object.entries(old.g || {}).map(([i, g]) => [id[i], g])), f: clip }); ready.push(k);
    let mq = []; if (Man) { const f = {}, no = { none: [], ear: [] }; for (const w of u.w) { const r = Man.word(u, w[0]); if (r[0] === 'ok') f[w[0]] = r[2]; else if (!no[r[0]].includes(r[1])) no[r[0]].push(r[1]); } if (no.none.length || no.ear.length > u.w.length / 2) menWait.push({ k, ...no }); else { mq = no.ear.map(w => w.replace(/^[A-Z][A-Za-z0-9]*-\d+:/, '')); media[k + '-m'] = packMedia({ g: {}, f }); men.push(k); } }
    if (q.length) quietWords.push(...q.map(w => [k, w])); return { ...u, ...(q.length ? { q } : {}), ...(mq.length ? { mq } : {}), w: u.w.map(w => (w[1] >= 0 ? [w[0], id[w[1]], ...w.slice(2)] : w)) };
  }).filter(Boolean) })).filter(b => b.units.length);
  // 單獨的字母讀音照舊；-an 這類整段的音換成新聲音，還沒好的先拿掉（畫面不會出現那顆按鈕）
  const quiet = []; if (all.snd && books.length) { const f = { ...readA(path.join(dir, 'snd.js')).f }; for (const k of V.sounds) if (k in f) { const r = V.sound(k); if (r[0] === 'ok') f[k] = r[2]; else { delete f[k]; quiet.push(k); } } media.snd = packMedia({ g: {}, f }); }
  return { packs: { ...all, voice, books }, media, ready, wait, quiet, quietWords, ...(male ? { men, menWait } : {}) };
}
async function packFile(src, dir = path.join(path.dirname(src), 'a')) { const packs = packsOf(src), { media, miss } = await mediaOf(dir, packs), { writePackFile } = await import('../platform/data/firestore/media.mjs'); return { bytes: await writePackFile(packs, media), packs, media, miss }; }
const say = r => [`可以放：${r.ready.length} 課${r.ready.length ? '（' + r.ready.join('、') + '）' : ''}`, ...(r.quietWords.length ? [`先不出聲、不出題的字：${r.quietWords.length} 個（${new Set(r.quietWords.map(x => x[0])).size} 課）`] : []), `先不放：${r.wait.length} 課`,
  ...r.wait.filter(x => !x.none.length && !x.file).sort((a, b) => a.ear.length - b.ear.length).slice(0, 40).map(x => `  ${x.k}　${[x.ear.length ? '等人聽：' + x.ear.join('、') : '', x.nopic.length ? '沒有圖：' + x.nopic.join('、') : ''].filter(Boolean).join('；')}`),
  `  還沒錄完的有 ${r.wait.filter(x => x.none.length).length} 課${r.wait.some(x => x.file) ? `；沒有圖音檔的有 ${r.wait.filter(x => x.file).length} 課` : ''}`, ...(r.quiet.length ? [`先不出現的字尾音：${r.quiet.join('、')}`] : []), ...(r.men ? [`有男聲：${r.men.length} 課${r.men.length ? '（' + r.men.join('、') + '）' : ''}`, ...r.menWait.filter(x => !x.none.length).slice(0, 40).map(x => `  ${x.k} 的男聲先不放　等人聽：${x.ear.join('、')}`), ...(r.menWait.some(x => x.none.length) ? [`  男聲還沒錄完的有 ${r.menWait.filter(x => x.none.length).length} 課`] : [])] : [])].join('\n');
module.exports = { packsOf, packFile, voicePacks, voiceClips, readA, keyOf };
if (require.main === module) (async () => {
  const opt = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), ''] : [a.slice(2, i), a.slice(i + 1)]; })), [src, out, dir = src && path.join(path.dirname(src), 'a')] = process.argv.slice(2).filter(a => !a.startsWith('--')).map(p => path.resolve(p));
  if (!out || Object.entries(opt).some(([k, v]) => !['voice', 'lessons', 'male'].includes(k) || !v) || (('lessons' in opt || 'male' in opt) && !opt.voice)) throw new Error('用法：node tools/make-packs.cjs <教材.js> <輸出.bhcs> [a 資料夾] [--voice=<錄音資料夾> [--lessons=PL-1-0,…] [--male=am_fenrir]]');
  if (!path.relative(root, out).startsWith('..') && path.relative(root, src).startsWith('..')) throw new Error('私人教材包不能放在 repo 裡');
  if (opt.voice) {
    const r = await voicePacks(src, dir, { from: path.resolve(opt.voice), lessons: opt.lessons ? opt.lessons.split(',') : null, male: opt.male || null }); console.log(say(r)); if (!r.ready.length) throw new Error('沒有可以放的課，沒有做出檔案');
    const M = await import('../platform/data/firestore/media.mjs'), b = await M.writePackFile(r.packs, r.media), X = await M.openPackFile(new Blob([b])), P = await import('../platform/data/firestore/packs.mjs'), no = await P.checkSound(X); await P.readPacks(X.packs, X.media); if (no.length) throw new Error('有字沒有錄音也沒有標明，沒有做出檔案：' + no.join('；'));   // 先照網頁收教材檔的規矩檢查一次（每個字的錄音、每本 1 MB 以內…）
    fs.writeFileSync(out, b); return console.log(`${path.basename(out)}：${r.ready.length} 課，${(b.length / 1e6).toFixed(1)} MB`);
  }
  const r = await packFile(src, dir); fs.writeFileSync(out, r.bytes); console.log(`${r.packs.books.length} 本、${Object.keys(r.media).length} 份圖音，${(r.bytes.length / 1e6).toFixed(1)} MB${r.miss.length ? '；沒有圖音的課：' + r.miss.join('、') : ''}`);
})().catch(e => { console.error(e.message); process.exit(1); });
