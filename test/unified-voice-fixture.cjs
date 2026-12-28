// 假的新聲音錄音資料夾（格式和 bhcs 電腦上的一樣），內容是公開測試教材的測試音，尾巴多一個記號，看得出有沒有換成新的。
//   none：還沒錄的；ear：錄好但可疑的；heard：可疑但已經聽過可以的
const fs = require('fs'), path = require('path'), { createHash } = require('crypto'), DEMO = path.join(__dirname, '../platform/unified/demo'), VOICE = 'af_heart', MARK = Buffer.from('NEW!');
const readA = k => { const s = fs.readFileSync(path.join(DEMO, 'a', k + '.js'), 'utf8'); return JSON.parse(s.slice(s.indexOf('BHA(') + 4, s.lastIndexOf(')'))); };
//   voice、mark、okName：同一個資料夾可以再放一個聲音（男聲）
const MAN = { voice: 'am_fenrir', mark: Buffer.from('MAN!'), okName: '聽過可以-男聲.txt' };
function voiceDir(dir, { none = [], ear = [], heard = [], own = {}, voice = VOICE, mark = MARK, okName = '聽過可以.txt' } = {}) {
  const f = {}; for (const n of fs.readdirSync(path.join(DEMO, 'a'))) Object.assign(f, readA(n.replace(/\.js$/, '')).f); for (const [k, w] of Object.entries(own)) f[k] = f[w];   // own：同字不同唸法（書-課:字）
  const plan = {}, plan2 = {}, md = path.join(dir, 'meta', voice), wd = path.join(dir, 'words40', voice); fs.mkdirSync(md, { recursive: true }); fs.mkdirSync(wd, { recursive: true });
  for (const [k, b] of Object.entries(f)) { if (/^#[a-z]/.test(k)) continue; (/^[@#]/.test(k) ? plan2 : plan)[k] = { t: k, ps: 'x' }; if (none.includes(k)) continue; const h = createHash('sha1').update(k).digest('hex').slice(0, 16);   // 單獨的字母讀音不重錄
    fs.writeFileSync(path.join(wd, h + '.mp3'), Buffer.concat([Buffer.from(b, 'base64'), mark, Buffer.from(k)])); fs.writeFileSync(path.join(md, h + '.json'), JSON.stringify({ key: k, bad: ear.includes(k) || heard.includes(k) ? ['字尾偏弱'] : [] })); }
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan)); fs.writeFileSync(path.join(dir, 'plan2.json'), JSON.stringify(plan2)); fs.writeFileSync(path.join(dir, okName), heard.join('\r\n')); return dir;
}
const isNew = (b64, k, mark = MARK) => { const b = Buffer.from(b64, 'base64'); return b.subarray(b.length - mark.length - Buffer.byteLength(k)).toString() === mark + k; }, isMan = (b64, k) => isNew(b64, k, MAN.mark);
module.exports = { voiceDir, isNew, isMan, MAN, readA, SRC: path.join(DEMO, 'material.js'), A: path.join(DEMO, 'a') };
