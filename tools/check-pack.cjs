// 已經做好的教材檔（.bhcs），不用上網、不寫任何東西，照網頁收檔的規矩檢查一次
//   node tools/check-pack.cjs <教材檔.bhcs>
const fs = require('fs'), path = require('path');
async function check(file) {
  const M = await import('../platform/data/firestore/media.mjs'), P = await import('../platform/data/firestore/packs.mjs'), X = await M.openPackFile(new Blob([fs.readFileSync(file)])), marks = () => X.packs.books.flatMap(b => b.units).reduce((n, u) => n + (u.mq || []).length, 0);
  const before = marks(), bad = X.packs.voice ? await P.checkSound(X) : ['用的還是舊的發音'], packs = await P.readPacks(X.packs, X.media); for (const p of packs) await P.mergePack(p, null);
  const U = X.packs.books.flatMap(b => b.units); return { bad, books: packs.length, lessons: U.length, male: U.filter(u => X.media[[u.b, u.u, u.l].join('-') + '-m']).length, quiet: U.reduce((n, u) => n + (u.q || []).length, 0), filled: marks() - before };
}
module.exports = { check };
if (require.main === module) check(process.argv[2]).then(r => { console.log(`${path.basename(process.argv[2])}：${r.books} 本、${r.lessons} 課（有男聲 ${r.male} 課），女聲不出聲 ${r.quiet} 個，補上男聲記號 ${r.filled} 個。${r.bad.length ? '放不進去：' + r.bad.join('；') : '可以放進去'}`); process.exit(r.bad.length ? 1 : 0); }).catch(e => { console.error(e.message); process.exit(1); });
