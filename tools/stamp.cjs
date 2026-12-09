// 把 app.js、styles.css 的內容雜湊寫進 index.html 的 ?v=，讓瀏覽器在檔案有變時一定重新下載。
// 改完程式或樣式後執行：node tools/stamp.cjs（測試會檢查有沒有忘記）
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const hash = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex').slice(0, 10);
const stamp = html => html.replace(/((?:app\.js|styles\.css))\?v=[0-9a-f]+/g, (_, f) => `${f}?v=${hash(f)}`);
module.exports = { stamp };
if (require.main === module) {
  const p = path.join(root, 'index.html'), before = fs.readFileSync(p, 'utf8'), after = stamp(before);
  if (after !== before) fs.writeFileSync(p, after);
  console.log(after !== before ? 'index.html 已更新版本戳' : '版本戳已是最新');
}
