// 把 platform/unified 打包成一個可以離線開啟的 HTML。
//   node tools/build-unified.cjs <輸出.html> [教材.js]    沒給教材就用公開測試教材（platform/unified/demo/material.js）
//   加 --formal＝要帳號密碼登入、資料存 Firestore；目前只會連本機模擬器（demo- 專案），不能連正式站
//   加 --check＝帳號檢查版：連正式專案、只能讀。網頁裡沒有教材；寫入由 readonly.mjs 擋，瀏覽器也只准連 CSP 列的讀取和登入網址。
//   加 --trial＝上線的正式版 english.html（內部名稱沿用 trial）：連正式專案、可以存，但只開給主管有排新教材的班，也只存得進那些班在新平台的資料（data/firestore/trial.mjs）。網頁裡沒有教材。
//     Firebase 程式從本機 npm 的 firebase@10.12.0 包進來；專案設定讀 app.js 的那一份，不另外抄。
// 圖片和錄音一課一個檔：輸出檔旁邊要有 a/<課>.js。教材檔旁邊有 a 資料夾就一起複製過去。
// 真的教材（出版社字表、圖、音）只在本機傳路徑進來，絕對不要放進這個公開 repo。
const fs = require('fs'), path = require('path'), { buildSync, transformSync } = require('esbuild');
const dir = path.join(__dirname, '..', 'platform', 'unified'), r = f => fs.readFileSync(path.join(dir, f), 'utf8');
const [out, material = path.join(dir, 'demo', 'material.js')] = process.argv.slice(2).filter(a => !a.startsWith('--')), check = process.argv.includes('--check'), trial = process.argv.includes('--trial'), formal = check || trial || process.argv.includes('--formal');
if (check && trial || process.argv.some(a => a.startsWith('--trial='))) { console.error('上線版用 --trial，不用寫班名，也不能和 --check 一起用'); process.exit(1); }
if (!out) { console.error('用法：node tools/build-unified.cjs <輸出.html> [教材.js]'); process.exit(1); }
const pack = (f, name) => buildSync({ entryPoints: [path.join(dir, f)], bundle: true, format: 'iife', globalName: name, write: false, charset: 'utf8', target: 'es2020', logLevel: 'error' }).outputFiles[0].text, bhd = pack('data-entry.mjs', 'BHD');
const live = () => Object.fromEntries([...fs.readFileSync(path.join(dir, '../../app.js'), 'utf8').match(/const firebaseConfig = \{([^}]*)\}/)[1].matchAll(/(\w+): "([^"]*)"/g)].map(m => [m[1], m[2]]).filter(([k]) => ['apiKey', 'authDomain', 'projectId', 'appId'].includes(k)));
// 檢查版的瀏覽器限制：讀取（Listen）、登入、換登入憑證以外的網址都連不出去；Firestore 的寫入（Write、commit）和改密碼（accounts:update）不在裡面
const csp = net => ["default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", 'img-src data: blob:', 'media-src data: blob:', "base-uri 'none'", "form-action 'none'", net].join('; ');
const CSP = csp('connect-src https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/ https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword https://identitytoolkit.googleapis.com/v1/accounts:lookup https://securetoken.googleapis.com/v1/token');
// 試用版多了存檔和學生改自己的密碼；建帳號（accounts:signUp）、刪帳號、寄信的網址一樣連不出去
const TRIAL_CSP = csp('connect-src https://firestore.googleapis.com/google.firestore.v1.Firestore/ https://firestore.googleapis.com/v1/projects/ https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword https://identitytoolkit.googleapis.com/v1/accounts:lookup https://identitytoolkit.googleapis.com/v1/accounts:update https://securetoken.googleapis.com/v1/token');
const config = check ? { ...live(), check: true } : trial ? { ...live(), trial } : formal ? { projectId: 'demo-bhcs-platform', apiKey: 'demo-key', authDomain: 'demo-bhcs-platform.firebaseapp.com', emulatorHost: '127.0.0.1', firestorePort: 8086, authPort: 9099 } : null;
// 切換帳號要整個重來：在 claude.ai 的框裡不能重新整理，所以程式放在 RUN 裡重跑；localStorage 不能用時改放記憶體
// 正式版的網頁檔不放字表：登入後才讀自己班有開的教材（教材包由 tools/make-packs.cjs 產生、主管放進資料庫）
const js = [formal ? `const DATA=FORMAL.f.material();\nconst ZH={},IMG={},AUD={i:{},d:"",f:{}},AUD_OK=true,AUD_NOTE="";` : fs.readFileSync(material, 'utf8'), bhd, r('core.js'), r('app.js'), r('lesson.js'), r('quiz.js'), r('exams.js'), r('plog.js'), r('cards.js'), r('manage.js'), r('gtopic.js'), r('grammar.js'), r('staff.js'), r('ui.js')].join('\n').replace(/<\/script/gi, '<\\/script');
// 檢查版不在那台電腦留東西：localStorage 換成記憶體，關掉就沒有
const MEM = `{const m=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:k=>{m.delete(String(k))},key:i=>[...m.keys()][i]??null,get length(){return m.size}}})}\n`;
const html = `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8">${check ? `<meta http-equiv="Content-Security-Policy" content="${CSP}"><title>百宏英文｜帳號檢查版（只能看）</title>` : trial ? `<meta http-equiv="Content-Security-Policy" content="${TRIAL_CSP}"><title>百宏英文</title>` : '<title>百宏英文｜三站整合試用版</title>'}${check || trial ? '' : '<meta name="claude:search" content="百宏英文三站整合試用版：字母、拼讀、主題單字和國高中單字，一課一課練。用示範帳號登入，學生看規則、拼單字，再練聽、讀、意思和拼寫，還有過關測驗；老師可以跨書派任務、看全班成果、設定每課獎勵點數並確認。">'}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="only light"><meta name="theme-color" content="#ffcf3f"><meta name="robots" content="noindex">
<style>
:root,:root[data-theme]{color-scheme:only light}
${r('app.css')}
${r('unified.css')}</style></head><body>${check ? '<div class="ckbar"><b>檢查版：只能看，不能存</b><button type="button" id="ckback">回到核對頁</button></div>' : ''}<div id="app"><div id="wait" data-k="page" role="status" style="padding:30px"><p>網頁下載中…</p></div></div><div class="tool" id="tool"><button id="tbtn">工具</button></div><p id="sync" class="sync" role="status"></p><footer id="cred" class="cred"></footer>
<script>${r('wait.js')}</script>
<script>
{
${check ? MEM : ''}${r('cloud.js')}
${check ? pack('../data/firestore/check.mjs', 'BHF').replace(/<\/script/gi, '<\\/script') + r('check.js') : trial ? pack('../data/firestore/trial-open.mjs', 'BHF').replace(/<\/script/gi, '<\\/script') : formal ? pack('../data/firestore/unified.mjs', 'BHF') : ''}
const FORMAL_CONFIG=${JSON.stringify(config)};
${r('formal.js')}
let stop=null;
const boot=()=>{if(stop)stop.abort();stop=new AbortController();document.querySelectorAll('.dlg').forEach(e=>e.remove());
 document.getElementById('app').outerHTML='<div id="app"></div>';document.getElementById('tool').outerHTML='<div class="tool" id="tool"><button id="tbtn">工具</button></div>';
 const sig=stop.signal;window.__bhu=RUN(CLOUD.store,{hash:'',pathname:'',search:'',reload(){setTimeout(FORMAL?FORMAL.reload:boot,0)}},{replaceState(){}},(k,f,o)=>window.addEventListener(k,f,typeof o==='object'?{...o,signal:sig}:{capture:!!o,signal:sig}));window.scrollTo(0,0);CLOUD.stale=false;CLOUD.note()};
function RUN(localStorage,location,history,addEventListener){
${js}
return BHP.ready}
// 別台裝置改了資料：正在做題、開著視窗或正在打字就先不動
let rt=null;CLOUD.onRemote(()=>{CLOUD.stale=true;clearTimeout(rt);rt=setTimeout(function go(){if(!CLOUD.stale)return;const a=document.activeElement;if(document.querySelector('#app[data-pg=shelf] #lback,.stage,.gplay,.dlg,[data-v][aria-selected=true]:not([data-v=result])')||a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)){rt=setTimeout(go,3000);return}boot()},700)});
if(FORMAL){FORMAL.onReady(boot);FORMAL.start()${check ? ";document.getElementById('ckback').onclick=()=>FORMAL.check()" : ''}}else CLOUD.open().catch(()=>{}).then(boot);
}
</script></body></html>`;
// 上線的檔壓縮過再放：檔案小三分之一，實際下載少兩成。只壓最後那一大段程式，前面看門的那段照原樣
const small = h => { const a = h.lastIndexOf('<script>') + 8, b = h.lastIndexOf('</script>'); return h.slice(0, a) + transformSync(h.slice(a, b), { minify: true, charset: 'utf8', target: 'es2020', logLevel: 'error' }).code.replace(/<\/script/gi, '<\\/script') + h.slice(b); }, page = trial ? small(html) : html;
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, page); if (!formal) { const a = path.join(path.dirname(path.resolve(material)), 'a'), b = path.join(path.dirname(path.resolve(out)), 'a'); if (fs.existsSync(a) && a !== b) fs.cpSync(a, b, { recursive: true }); }
console.log(out, (page.length / 1e6).toFixed(2) + ' MB');
