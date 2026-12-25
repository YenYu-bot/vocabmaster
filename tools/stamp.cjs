// 先更新 app.js 的本機模組版本，再把 app.js、styles.css 的版本寫進 index.html。
// 改完程式或樣式後執行：node tools/stamp.cjs（測試會檢查有沒有忘記）
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const hash = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex').slice(0, 10);
const stamp = html => html.replace(/((?:app\.js|styles\.css))\?v=[0-9a-f]+/g, (_, f) => `${f}?v=${hash(f)}`);
const localModule = /(from\s+['"])(\.\/(?:modules\/)?(?:daily-task|vocab-import|vocab-file-readers|vocab-import-ui|vocab-print|syllables|word-games|rank-compat|legacy-content|class-settings-compat|class-order-compat)\.js)\?v=[0-9a-f]+/g;
const stampModule = (code,dir) => code.replace(localModule, (_, prefix, f) => prefix + f + '?v=' + hash(path.posix.join(dir,f)));
const stampApp = app => stampModule(app,'.');
module.exports = { stamp, stampApp, stampModule };
if (require.main === module) {
  for(const f of ['vocab-file-readers.js','vocab-import-ui.js']){
    const name=path.join(root,'modules',f);
    const old=fs.readFileSync(name,'utf8'),next=stampModule(old,'modules');
    if(old!==next)fs.writeFileSync(name,next);
  }
  const app = path.join(root, 'app.js'), beforeApp = fs.readFileSync(app, 'utf8'), afterApp = stampApp(beforeApp);
  if (afterApp !== beforeApp) fs.writeFileSync(app, afterApp);
  const p = path.join(root, 'index.html'), before = fs.readFileSync(p, 'utf8'), after = stamp(before);
  if (after !== before) fs.writeFileSync(p, after);
  console.log(after !== before || afterApp !== beforeApp ? '已更新版本戳' : '版本戳已是最新');
}
