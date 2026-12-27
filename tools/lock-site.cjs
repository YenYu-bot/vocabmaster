// 把打包好的試用版整個加密：沒有密碼，網頁、字表、圖片和錄音都打不開。
//   BHCS_PW=密碼 node tools/lock-site.cjs <打包好的 index.html（旁邊有 a/）> <輸出資料夾> <私人金鑰檔>
// 內容用隨機金鑰（AES-256-GCM）加密，金鑰再用密碼（PBKDF2-SHA256 60 萬次）鎖住。密碼和私人金鑰檔絕對不要放進 repo。
// 同一把金鑰、內容沒變，輸出的檔就完全一樣，更新時只會多出有改的檔。
// 限制：檔案放在公開網站，別人可以下載回去慢慢猜密碼，所以密碼的強度就是保護的強度；換密碼也鎖不住已經被下載的舊檔。
const fs = require('fs'), path = require('path'), C = require('crypto'), ROUNDS = 600000;
async function lock(src, out, keyFile, pw, old) {
  const { packMedia } = await import('../platform/data/firestore/media.mjs');
  if (!pw || pw.length < 8) throw Error('請用環境變數 BHCS_PW 給密碼（至少 8 個字）');
  const K = fs.existsSync(keyFile) ? JSON.parse(fs.readFileSync(keyFile, 'utf8')) : { key: C.randomBytes(32).toString('base64'), salt: C.randomBytes(16).toString('base64') }; if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, JSON.stringify(K));
  const key = Buffer.from(K.key, 'base64'), mac = (t, b) => C.createHmac('sha256', key).update(t + '\0').update(b).digest();
  const seal = (k, name, body, iv) => { const c = C.createCipheriv('aes-256-gcm', k, iv); c.setAAD(Buffer.from(name)); return Buffer.concat([iv, c.update(body), c.final(), c.getAuthTag()]); };
  const d = path.join(out, 'd'), keep = new Set(); fs.mkdirSync(d, { recursive: true });
  const put = (name, body) => { const f = mac('file ' + name, body).toString('hex').slice(0, 32) + '.bin'; fs.writeFileSync(path.join(d, f), seal(key, name, body, mac('iv ' + name, body).subarray(0, 12))); keep.add(f); return f; };
  const map = {}, a = path.join(path.dirname(src), 'a'); for (const f of fs.readdirSync(a).filter(f => f.endsWith('.js'))) { const s = fs.readFileSync(path.join(a, f), 'utf8'); map[f.slice(0, -3)] = put(f.slice(0, -3), Buffer.from(packMedia(JSON.parse(s.slice(s.indexOf('BHA(') + 4, s.lastIndexOf(')')))))); }
  const main = put('main', Buffer.from(JSON.stringify({ html: fs.readFileSync(src, 'utf8'), map })));
  for (const f of fs.readdirSync(d)) if (/^[0-9a-f]{32}\.bin$/.test(f) && !keep.has(f)) fs.rmSync(path.join(d, f));
  const salt = Buffer.from(K.salt, 'base64'), kek = C.pbkdf2Sync(pw.normalize('NFKC'), salt, ROUNDS, 32, 'sha256'), wrap = seal(kek, 'key', key, C.createHmac('sha256', kek).update('iv').digest().subarray(0, 12));
  const { buildSync } = require('esbuild'), un = buildSync({ stdin: { contents: "export { unpackMedia } from './media.mjs'", resolveDir: path.join(__dirname, '../platform/data/firestore') }, bundle: true, format: 'iife', globalName: 'BHM', write: false, target: 'es2020', minify: true }).outputFiles[0].text;
  fs.writeFileSync(path.join(out, 'index.html'), page(JSON.stringify({ salt: K.salt, wrap: wrap.toString('base64'), rounds: ROUNDS, main }), un, old)); return { files: keep.size };
}
const page = (cfg, un, old) => `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>百宏英文</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#ffcf3f">
<style>*{box-sizing:border-box}body{margin:0;font:18px/1.6 system-ui,"Microsoft JhengHei",sans-serif;color:#17223b;background:#fff8e1}header{background:#ffcf3f;border-bottom:10px solid #f5b400;padding:20px}h1{margin:0;font-size:28px}main{max-width:440px;margin:28px auto;padding:0 16px}form{background:#fff;border-radius:22px;padding:22px;box-shadow:0 2px 12px rgba(0,0,0,.08)}label{display:block;font-weight:700}input{width:100%;font:inherit;padding:10px 14px;border:3px solid #cfd6e4;border-radius:12px;margin-top:6px}button{font:inherit;font-weight:700;min-height:48px;padding:8px 18px;border:0;border-radius:14px;cursor:pointer}.go{background:#1d4ea3;color:#fff}.row{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}#m{min-height:1.6em;margin:12px 0 0;font-weight:700;color:#b3261e}:focus-visible{outline:3px solid #17223b;outline-offset:2px}</style></head>
<body><header><h1>百宏英文</h1></header><main><form id="f"><label>密碼<input id="p" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required maxlength="80"></label><div class="row"><button class="go" id="g">進入</button><button type="button" id="s">顯示密碼</button></div><p id="m" role="alert"></p><p style="margin:8px 0 0">給百宏的學生使用。不知道密碼，請問老師。</p></form>${old ? `<p style="text-align:center"><a href="${old}" style="color:#1d4ea3;font-weight:700">原本的 VocabMaster（用學號登入）</a></p>` : ''}</main>
<script>${un}
(()=>{const G=${cfg},E=new TextEncoder,$=i=>document.getElementById(i),b=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),S='bhcs-english-key';
const open=async(k,n,u)=>new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:E.encode(n)},k,u.subarray(12)));
const aes=r=>crypto.subtle.importKey('raw',r,'AES-GCM',false,['decrypt']),get=async f=>{const r=await fetch(new URL('d/'+f,base));if(!r.ok)throw Error('net');return new Uint8Array(await r.arrayBuffer())},base=location.href.split(/[?#]/)[0];
const say=t=>{$('m').textContent=t};
const enter=async raw=>{const k=await aes(raw),o=JSON.parse(new TextDecoder().decode(await open(k,'main',await get(G.main))));
 window.__bhaGet=async n=>{if(!o.map[n])return{g:{},f:{}};return BHM.unpackMedia(await open(k,n,await get(o.map[n])))};
 document.open();document.write(o.html);document.close()};
$('s').onclick=()=>{const i=$('p'),v=i.type==='password';i.type=v?'text':'password';$('s').textContent=v?'隱藏密碼':'顯示密碼'};
$('f').onsubmit=async e=>{e.preventDefault();const g=$('g');if(g.disabled)return;g.disabled=true;$('m').style.color='#17223b';say('正在打開…');let raw;
 try{const pk=await crypto.subtle.importKey('raw',E.encode($('p').value.trim().normalize('NFKC')),'PBKDF2',false,['deriveBits']);raw=await open(await aes(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:b(G.salt),iterations:G.rounds},pk,256))),'key',b(G.wrap))}catch(x){$('m').style.color='';say(window.crypto&&crypto.subtle?'密碼不對，再試一次。':'這個瀏覽器太舊，請更新後再開。');g.disabled=false;return}
 try{try{sessionStorage.setItem(S,btoa(String.fromCharCode(...raw)))}catch(x){}await enter(raw)}catch(x){$('m').style.color='';say('下載失敗，請檢查網路再試一次。');g.disabled=false}};
let had=null;try{had=sessionStorage.getItem(S)}catch(x){}if(had){say('正在打開…');enter(b(had)).catch(()=>{try{sessionStorage.removeItem(S)}catch(x){}say('請再輸入一次密碼。')})}else $('p').focus()})();
</script></body></html>`;
module.exports = { lock };
if (require.main === module) { const [src, out, key, old] = process.argv.slice(2); if (!key) { console.error('用法：BHCS_PW=密碼 node tools/lock-site.cjs <index.html> <輸出資料夾> <私人金鑰檔> [舊版網頁]'); process.exit(1); } lock(path.resolve(src), path.resolve(out), path.resolve(key), process.env.BHCS_PW, old).then(r => console.log('加密 ' + r.files + ' 個檔 → ' + out), e => { console.error(e.message); process.exit(1); }); }
