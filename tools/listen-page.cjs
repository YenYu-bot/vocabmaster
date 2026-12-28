// 可疑的錄音，一次聽完：做一個自己就能開的網頁，照課排好，每個音按了就播，聽完按「複製結果」。
//   node tools/listen-page.cjs <教材.js> <a 資料夾> <錄音資料夾> <輸出.html> [--books=PL,AZ] [--male=am_fenrir]
//   只列已經錄完的課裡可疑的音；同一個音只出現一次。這些字現在先不出聲、不出題，聽過可以的寫進「聽過可以.txt」（男聲是「聽過可以-男聲.txt」）。
// 網頁裡有出版社的字和錄音，只能放在 repo 外面的私人資料夾。
const fs = require('fs'), path = require('path'), { packsOf, voiceClips, readA, keyOf } = require('./make-packs.cjs'), root = path.join(__dirname, '..');
const OK = { f: '聽過可以.txt', m: '聽過可以-男聲.txt' };
function pending(src, dir, from, { books = null, voice = 'af_heart', male = null } = {}) {
  const all = packsOf(src).books, no = (books || []).filter(b => !all.some(x => x.book.id === b)); if (no.length) throw new Error('沒有這本書：' + no.join('、'));
  const out = [], seen = new Set(), more = { f: 0, m: 0 }, un = { f: 0, m: 0 }, list = books ? books.map(b => all.find(x => x.book.id === b)) : all;
  for (const [sex, v] of [['f', voice], ...(male ? [['m', male]] : [])]) {
    const V = voiceClips(from, v, OK[sex]);
    for (const { book, units } of list) for (const u of units) {
      const f = path.join(dir, keyOf(u) + '.js'); if (!fs.existsSync(f)) continue; const R = u.w.map(w => [V.word(u, w[0]), w]); if (sex === 'f') for (const n of Object.keys(readA(f).f || {})) if (/^[@#]/.test(n)) R.push([V.sound(n), null]);
      if (R.some(([r]) => r[0] === 'none')) { un[sex]++; continue; } const ear = R.filter(([r]) => r[0] === 'ear'); if (!ear.length) continue; more[sex]++;
      const items = []; for (const [r, w] of ear) { const id = sex + r[1]; if (seen.has(id)) continue; seen.add(id); items.push({ sex, key: r[1], zh: (w && w[6]) || (r[1][0] === '@' ? '字母的名稱' : ''), ...V.flagged(r[1]) }); }
      if (items.length) out.push({ sex, name: `${[book.series, book.vol].filter(Boolean).join(' ')}　${u.title || u.code || keyOf(u)}`, items });
    }
    // 整段的字尾音（-an 這類）不在課的檔案裡，另外列
    if (sex === 'f') { const items = V.sounds.filter(k => k[0] === '#' && V.sound(k)[0] === 'ear' && !seen.has('f' + k)).map(k => ({ sex, key: k, zh: '整段的字尾音', ...V.flagged(k) })); if (items.length) out.push({ sex, name: '字尾音', items }); }
  }
  return { groups: out, more, un };
}
function page({ groups, more }) {
  const E = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), n = groups.reduce((a, g) => a + g.items.length, 0), D = groups.flatMap(g => g.items); let i = 0;
  const top = [more.f ? `女聲有 ${more.f} 課會多出這些字的發音和題目` : '', more.m ? `男聲有 ${more.m} 課` : ''].filter(Boolean).join('、');
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>聽聽看</title><style>
:root{color-scheme:light dark;--b:#1d5fd1;--bad:#b3261e;--ln:#8886}body{font:17px/1.6 system-ui,"Microsoft JhengHei",sans-serif;margin:0 auto;max-width:760px;padding:16px 16px 110px}h1{font-size:22px;margin:0}h2{font-size:17px;margin:26px 0 6px}
.r{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--ln)}.r div{flex:1;min-width:0}.r b{font-size:20px;overflow-wrap:anywhere}.r small{display:block;opacity:.75}button{font:inherit;min-height:44px;min-width:44px;padding:4px 14px;border:1px solid var(--ln);border-radius:10px;background:transparent;color:inherit;cursor:pointer}
button:focus-visible{outline:3px solid var(--b)}.p{background:var(--b);color:#fff}.r.done b::after{content:" ✓";color:#1a7f37}.r.no b{text-decoration:line-through}.r.no .x{background:var(--bad);color:#fff}footer{position:fixed;inset:auto 0 0;background:Canvas;border-top:1px solid var(--ln);padding:10px 16px;display:flex;gap:10px;align-items:center;justify-content:center}textarea{width:100%;height:9em;font:inherit}</style>
<h1>可疑的錄音，請你聽</h1><p>共 ${n} 個。都可以的話，${top || '就能換上新的音'}。</p><p>按「聽」播放。唸得不對、聽不清楚的，按「重錄」。其他不用按。做到哪裡會記住，可以分幾次聽。</p>
${groups.map(g => `<h2>${E(g.name)}${g.sex === 'm' ? '（男聲）' : ''}</h2>${g.items.map(x => `<div class="r" data-i="${i++}"><button class="p" aria-label="聽 ${E(x.key)}">聽</button><div><b>${E(x.key.replace(/^#/, '').replace(/^@(.)$/, (_, c) => c.toUpperCase()).replace(/^[A-Z][A-Za-z0-9]*-\d+:/, ''))}</b><small>${E([x.zh, x.why.join('、')].filter(Boolean).join('｜'))}</small></div><button class="x" aria-pressed="false">重錄</button></div>`).join('')}`).join('')}
<div id="out" hidden><h2>結果</h2><textarea readonly aria-label="結果"></textarea></div><footer><span id="n" role="status"></span><button class="p" id="cp">複製結果</button></footer>
<script>const D=${JSON.stringify(D.map(x => [x.sex, x.key, x.mp3])).replace(/</g, '\\u003c')},K='listen-'+D.length+'-'+(D[0]?D[0][1]:'');let S={};try{S=JSON.parse(localStorage.getItem(K))||{}}catch(e){}
const A=new Audio(),$=s=>document.querySelector(s),R=[...document.querySelectorAll('.r')],key=x=>x[0]+x[1],keep=()=>{try{localStorage.setItem(K,JSON.stringify(S))}catch(e){}draw()};
const draw=()=>{R.forEach((r,i)=>{const s=S[key(D[i])]||{};r.classList.toggle('done',!!s.h&&!s.x);r.classList.toggle('no',!!s.x);r.querySelector('.x').setAttribute('aria-pressed',!!s.x)});$('#n').textContent='聽了 '+D.filter(x=>(S[key(x)]||{}).h).length+' / '+D.length+'，重錄 '+D.filter(x=>(S[key(x)]||{}).x).length};
R.forEach((r,i)=>{const k=key(D[i]);r.querySelector('.p').onclick=()=>{A.src='data:audio/mpeg;base64,'+D[i][2];A.play().catch(()=>{});S[k]={...S[k],h:1};keep()};r.querySelector('.x').onclick=()=>{S[k]={...S[k],h:1,x:S[k]&&S[k].x?0:1};keep()}});
$('#cp').onclick=()=>{const pick=(s,f)=>D.filter(x=>x[0]===s&&f(S[key(x)]||{})).map(x=>x[1]).join('、')||'無',t=['f','m'].filter(s=>D.some(x=>x[0]===s)).map(s=>{const n=s==='f'?'女聲':'男聲';return n+'可以：'+pick(s,v=>v.h&&!v.x)+'\\n'+n+'重錄：'+pick(s,v=>v.x)+'\\n'+n+'還沒聽：'+pick(s,v=>!v.h)}).join('\\n');$('#out').hidden=false;const a=$('#out textarea');a.value=t;a.select();(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).catch(()=>document.execCommand('copy'));$('#cp').textContent='複製好了'};draw()</script></html>`;
}
module.exports = { pending, page };
if (require.main === module) try {
  const A = process.argv.slice(2), opt = Object.fromEntries(A.filter(a => a.startsWith('--')).map(a => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), ''] : [a.slice(2, i), a.slice(i + 1)]; })), [src, dir, from, out] = A.filter(a => !a.startsWith('--')).map(p => path.resolve(p));
  if (!out || Object.entries(opt).some(([k, v]) => !['books', 'male'].includes(k) || !v)) throw new Error('用法：node tools/listen-page.cjs <教材.js> <a 資料夾> <錄音資料夾> <輸出.html> [--books=PL,AZ] [--male=am_fenrir]');
  if (!path.relative(root, out).startsWith('..') && path.relative(root, src).startsWith('..')) throw new Error('私人教材的網頁不能放在 repo 裡');
  const r = pending(src, dir, from, { books: opt.books ? opt.books.split(',') : null, male: opt.male || null }), n = r.groups.reduce((a, g) => a + g.items.length, 0); if (n) fs.writeFileSync(out, page(r));
  console.log(`${n ? `${path.basename(out)}：${n} 個音要聽` : '沒有要聽的，沒有做網頁'}；用到的課：女聲 ${r.more.f} 課${opt.male ? `、男聲 ${r.more.m} 課` : ''}；還沒錄完：女聲 ${r.un.f} 課${opt.male ? `、男聲 ${r.un.m} 課` : ''}`);
} catch (e) { console.error(e.message); process.exit(1); }
