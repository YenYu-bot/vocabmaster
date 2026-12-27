// 教材.js（＋旁邊的 a/ 圖音）→ 教材包（.bhcs）：主管登入後在「教材」頁選這個檔，放進資料庫。打包好的正式網頁裡不含字表、圖片和錄音。
//   node tools/make-packs.cjs <教材.js> <輸出.bhcs> [a 資料夾]
// 真的教材包有出版社內容，只能放在 repo 外面的私人資料夾。
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
function packsOf(file) {
  const s = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), D = JSON.parse(/const DATA=(\{.*?\});\nconst ZH/s.exec(s)[1]);
  const plain = w => w.toLowerCase().replace(/-/g, '');
  return { format: 'bhcs-packs/1', snd: D.snd ? 1 : 0, credit: D.credit || '', books: D.books.map(book => {
    const units = D.units.filter(u => u.b === book.id), used = new Set(units.flatMap(u => u.w.map(w => plain(w[0]))));
    return { book, units, views: (D.views || []).filter(v => v.b === book.id), syl: Object.fromEntries(Object.entries(D.syl || {}).filter(([k]) => used.has(k))) };
  }) };
}
// 一課一個 a/<課>.js：BHA({k,g,f})
async function mediaOf(dir, packs) {
  const { packMedia } = await import('../platform/data/firestore/media.mjs'), out = {}, miss = [];
  for (const k of [...packs.books.flatMap(b => b.units.map(u => [u.b, u.u, u.l].join('-'))), ...(packs.snd ? ['snd'] : [])]) { const f = path.join(dir, k + '.js'); if (!fs.existsSync(f)) { miss.push(k); continue; } const s = fs.readFileSync(f, 'utf8'); out[k] = packMedia(JSON.parse(s.slice(s.indexOf('BHA(') + 4, s.lastIndexOf(')')))); }
  return { media: out, miss };
}
async function packFile(src, dir = path.join(path.dirname(src), 'a')) { const packs = packsOf(src), { media, miss } = await mediaOf(dir, packs), { writePackFile } = await import('../platform/data/firestore/media.mjs'); return { bytes: await writePackFile(packs, media), packs, media, miss }; }
module.exports = { packsOf, packFile };
if (require.main === module) {
  const [src, out, dir] = process.argv.slice(2).map(p => path.resolve(p)); if (!out) { console.error('用法：node tools/make-packs.cjs <教材.js> <輸出.bhcs> [a 資料夾]'); process.exit(1); }
  if (!path.relative(root, out).startsWith('..') && path.relative(root, src).startsWith('..')) { console.error('私人教材包不能放在 repo 裡'); process.exit(1); }
  packFile(src, dir).then(r => { fs.writeFileSync(out, r.bytes); console.log(`${r.packs.books.length} 本、${Object.keys(r.media).length} 份圖音，${(r.bytes.length / 1e6).toFixed(1)} MB${r.miss.length ? '；沒有圖音的課：' + r.miss.join('、') : ''}`); });
}
