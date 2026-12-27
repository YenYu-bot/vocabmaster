// 把 platform/unified 打包成一個可以離線開啟的 HTML。
//   node tools/build-unified.cjs <輸出.html> [教材.js]    沒給教材就用公開測試教材（platform/unified/demo/material.js）
// 真的教材（出版社字表、圖、音）只在本機傳路徑進來，絕對不要放進這個公開 repo。
const fs = require('fs'), path = require('path'), { buildSync } = require('esbuild');
const dir = path.join(__dirname, '..', 'platform', 'unified'), r = f => fs.readFileSync(path.join(dir, f), 'utf8');
const [out, material = path.join(dir, 'demo', 'material.js')] = process.argv.slice(2);
if (!out) { console.error('用法：node tools/build-unified.cjs <輸出.html> [教材.js]'); process.exit(1); }
const bhd = buildSync({ entryPoints: [path.join(dir, 'data-entry.mjs')], bundle: true, format: 'iife', globalName: 'BHD', write: false, charset: 'utf8', target: 'es2020' }).outputFiles[0].text;
// 切換帳號要整個重來：在 claude.ai 的框裡不能重新整理，所以程式放在 RUN 裡重跑；localStorage 不能用時改放記憶體
const js = [fs.readFileSync(material, 'utf8'), bhd, r('core.js'), r('app.js'), r('lesson.js'), r('staff.js'), r('ui.js')].join('\n').replace(/<\/script/gi, '<\\/script');
const html = `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>百宏英文｜三站整合第一課</title><meta name="claude:search" content="百宏英文三站整合第一課（短母音 a）試用版。用示範帳號登入：學生照教材順序看規則、拼單字、換音學新字，再練聽、讀、意思和拼寫；老師可以指定主教材和額外練習教材，看全班成果。"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="only light"><meta name="theme-color" content="#ffcf3f"><meta name="robots" content="noindex">
<style>
:root,:root[data-theme]{color-scheme:only light}
${r('app.css')}
${r('unified.css')}</style></head><body><div id="app"><p style="padding:30px">單字和圖片載入中…</p></div><div class="tool" id="tool"><button id="tbtn">工具</button></div>
<script>
{
const mem={};
const lstore={getItem(k){try{const v=window.localStorage.getItem(k);if(v!=null)return v}catch(e){}return k in mem?mem[k]:null},setItem(k,v){mem[k]=String(v);try{window.localStorage.setItem(k,v)}catch(e){}},removeItem(k){delete mem[k];try{window.localStorage.removeItem(k)}catch(e){}}};
let stop=null;
const boot=()=>{if(stop)stop.abort();stop=new AbortController();document.querySelectorAll('.dlg').forEach(e=>e.remove());
 document.getElementById('app').outerHTML='<div id="app"></div>';document.getElementById('tool').outerHTML='<div class="tool" id="tool"><button id="tbtn">工具</button></div>';
 const sig=stop.signal;window.__bhu=RUN(lstore,{hash:'',pathname:'',search:'',reload(){setTimeout(boot,0)}},{replaceState(){}},(k,f,o)=>window.addEventListener(k,f,typeof o==='object'?{...o,signal:sig}:{capture:!!o,signal:sig}));window.scrollTo(0,0)};
function RUN(localStorage,location,history,addEventListener){
${js}
document.documentElement.style.setProperty('--nb',DATA.books.length);
return BHP.ready}
boot();
}
</script></body></html>`;
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, html); console.log(out, (html.length / 1e6).toFixed(2) + ' MB');
