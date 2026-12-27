// 教材.js → 教材包（json）：主管登入後在「教材」頁選這個檔，放進資料庫。打包好的正式網頁裡不含字表。
//   node tools/make-packs.cjs <教材.js> <輸出.json>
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
module.exports = { packsOf };
if (require.main === module) {
  const [src, out] = process.argv.slice(2).map(p => path.resolve(p)); if (!out) { console.error('用法：node tools/make-packs.cjs <教材.js> <輸出.json>'); process.exit(1); }
  if (!path.relative(root, out).startsWith('..') && path.relative(root, src).startsWith('..')) { console.error('私人教材包不能放在 repo 裡'); process.exit(1); }
  const p = packsOf(src); fs.writeFileSync(out, JSON.stringify(p)); console.log(`${p.books.length} 本 ${(fs.statSync(out).size / 1e6).toFixed(2)} MB`);
}
