'use strict';
/* ===== 資料 ===== */
const $=(s,e=document)=>e.querySelector(s),$$=(s,e=document)=>[...e.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const BOOK=Object.fromEntries(DATA.books.map(b=>[b.id,b]));
const UNITS=DATA.units.map(u=>{const b=BOOK[u.b];return{...u,book:b,key:[u.b,u.u,u.l].join('-'),
  les:u.l?(u.r==='Review'?'Review ':'Lesson ')+u.l+(u.r&&u.r!=='Review'?' '+u.r:''):'',name:u.title||'Unit '+u.u+(u.l?' · '+(u.r==='Review'?'Review ':'Lesson ')+u.l:''),short:u.code||'U'+u.u+(u.l?(u.r==='Review'?' R':' L')+u.l:'')}});
for(const u of UNITS){u.items=u.w.map(([t,img,n,c,cx,from,zh,id,x])=>({...x,id,t,img,n,c,cx,from:from||[],zh,u,q:BHP.quiet(u.key,id)}));u.by=Object.fromEntries(u.items.map(i=>[i.id,i]))}
// 依發音規則分組：標籤和該組單字
const grpOf=u=>{let p=0;return u.g?u.g.map(([l,n])=>[l,u.items.slice(p,p+=n)]):[['',u.items]]};
const UKEY=Object.fromEntries(UNITS.map(u=>[u.key,u]));
const norm=s=>s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g,'');
const art=t=>(t.match(/^(a|an) (?!few |little |lot )/)||[''])[0];
const core=t=>t.slice(art(t).length);
const right=(it,s)=>{const n=norm(s);return n!==''&&(n===norm(it.t)||n===norm(core(it.t)))};
/* 音節：以美式字典分法為準；MORE 是也通用的切法或唸法 */
/* 中文意思：同一個字在不同教材圖意不同時，用「字@教材」區分 */
const zhOf=(t,b)=>{const k=t.toLowerCase(),c=core(k);return ZH[k+'@'+b]||ZH[c+'@'+b]||ZH[k]||ZH[c]||''};
const sylOf=w=>{const k=w.toLowerCase().replace(/-/g,''),s=DATA.syl[k];if(!s)return[w];
  const L=w.replace(/-/g,'');let p=0;return s.split('-').map(x=>{const r=L.slice(p,p+x.length);p+=x.length;return r})};
const MORE={measure:['meas-ure'],pleasure:['pleas-ure'],treasure:['treas-ure'],diamond:['dia-mond'],vacuum:['vac-u-um'],piano:['pia-no'],yeti:['yet-i'],adept:['ad-ept']};
const VARY={tired:'1 或 2',campfire:'2 或 3',fireflies:'2 或 3',umpire:'2 或 3',firefighter:'3 或 4',diamond:'2 或 3',vacuum:'2 或 3',family:'2 或 3',restaurant:'2 或 3',traveler:'2 或 3',oranges:'2 或 3',camera:'2 或 3',usually:'3 或 4'};
const wordsOf=t=>t.split(' ');
const onset=w=>{const m=w.match(/^(qu|[^aeiou]+)(?=.)/i);if(!m)return['',w];let o=m[1];if(/y/i.test(o.slice(1)))o=o.slice(0,o.toLowerCase().indexOf('y',1));return o.length<w.length?[o,w.slice(o.length)]:['',w]};
const sylJoin=(t,dot)=>wordsOf(t).map(w=>{let p=0;const s=sylOf(w);return '<span style="white-space:nowrap">'+s.map((x,i)=>{p+=x.length;const hy=w[p]==='-'&&i<s.length-1;if(hy)p++;return`<span class="sy${i%3+1}">${esc(x)}</span>`+(hy?'-':i<s.length-1&&dot?'<i class="dt">·</i>':'')}).join('')+'</span>'}).join(' ');
const sylHTML=t=>sylJoin(t,true);
const ansHTML=t=>`<div class="big w">${sylJoin(t)}</div>${beatsOf(t)>wordsOf(t).length?`<div class="w" style="font-size:1.4rem">${sylHTML(t)}</div>`:''}`;
const beatsOf=t=>wordsOf(t).reduce((a,w)=>a+sylOf(w).length,0);
const varies=t=>wordsOf(t).some(w=>VARY[w.toLowerCase()]);
const pic=(it,cls='')=>it.img>=0?`<img class="${cls}" alt="圖卡" draggable="false" src="${BHP.img(it.img)}">`:`<span class="no">${opt.zh==='no'?'原教材沒有圖，<br>請聽發音作答':`<b class="zh">${esc(it.zh)}</b>${it.pos||it.from.some(f=>f[0]==='PH')?'':'<small>原教材沒有圖，請看中文、聽發音作答</small>'}`}</span>`;
/* 意思太近、看圖容易混淆的字，不放在同一題的選項 */
const NEAR=['dog pup puppy hound pet','cop police officer','lad boy kid man','ill sick','pig hog','hen chicken fowl','road street lane way track','shrub bush','creek stream river','couch sofa','cab taxi','auto car','pal friend friends peer','sea ocean tide wave bay gulf','quiet silent mute','huge big','jacket coat','glad happy joy joyful fun smile','yum yummy','yuck terrible','grasp hold grip','film movie','dune desert','cob corn','photo picture','phone call','deer elk','home house villa','hare rabbits','pond lake','quit break','hat cap','scream shout yell','world map globe','cup mug','dad man men','mom woman','fat full gain','road town','jug bottle','sleep nap sleeping','stair up','cry sad','test quiz','rock stone','gem diamond','bud flower flowers','ship boat yacht','log wood','weed grass lawn','fair amusement park','blow wind air','steer helm','rod pole','quick fast run','lecture session teacher','quill ink','oink pig','shelf bookshelf bookcase','store shopping mall','bass guitar','mill windmill','barrage dam','sphere ball','great good','curl perm curly hair','hop jump jumping','fix tool','smell nose','soar fly','pause stop','left right this','that there this here'].map(s=>s.split(' '));
const clash=(a,b)=>{if(a.img===b.img&&a.img>=0)return true;const x=norm(core(a.t)),y=norm(core(b.t));if(x===y||x.startsWith(y)||y.startsWith(x))return true;
  const p=core(a.t).toLowerCase().split(' '),q=core(b.t).toLowerCase().split(' ');
  return NEAR.some(g=>p.length<3&&q.length<3&&p.some(w=>g.includes(w))&&q.some(w=>g.includes(w)))};
/* 中文意思有重疊的字，不放在「看英文選中文」的同一題 */
const zhKeys=i=>i.zh.replace(/（.*?）/g,'').split(/[、，]/).map(x=>x.replace(/[…！的]/g,'').trim()).filter(Boolean);
const zhClash=(a,b)=>zhKeys(a).some(x=>zhKeys(b).some(y=>x.includes(y)||y.includes(x)));
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
/* ===== 設定儲存 ===== */
const store={get(k,d){try{const v=localStorage.getItem('bhw-'+BHP.ns+k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem('bhw-'+BHP.ns+k,JSON.stringify(v))}catch(e){}}};
const sel=new Set(store.get('sel',[]).filter(k=>UKEY[k])),off=new Set(store.get('off2',[]));
/* 沒選的字記成「課|字」，同一個字在別課不受影響 */
const offK=(u,i)=>u.key+'|'+i.id,isOff=(u,i)=>off.has(offK(u,i));
const opt=Object.assign({shuffle:false,n:0,rate:.85,first:'pic',beat:'',tab:'practice',zh:'after'},store.get('opt',{}));
const ex=Object.assign({n:20,sec:0,types:['choose','listen','mean','spell','beat'],name:''},store.get('ex',{}));
const BK0=(BHP.books[0]||DATA.books[0]||{id:''}).id;let curBook=store.get('book',BK0);if(curBook[0]==='>'?!BHP.shelf.some(b=>b.id===curBook):!BHP.books.some(b=>b.id===curBook))curBook=BK0;let curSrc=store.get('src','');if(!BHP.srcs(BHP.BK[curBook]).includes(curSrc))curSrc='';
const save=()=>{store.set('sel',[...sel]);store.set('off2',[...off]);store.set('opt',opt);store.set('ex',ex);store.set('book',curBook);store.set('src',curSrc)};
const selUnits=()=>UNITS.filter(u=>sel.has(u.key));
/* 同一張字卡出現在多課時合併，並列出每一課的來源 */
// 整課：清掉這課之前取消的字。單字組：只改那一組
const setUnit=(k,on)=>{UKEY[k].items.forEach(i=>off.delete(offK(UKEY[k],i)));on?sel.add(k):sel.delete(k)};
const setGrp=(u,j,on)=>{const g=grpOf(u);if(!sel.has(u.key)){sel.add(u.key);u.items.forEach(i=>off.add(offK(u,i)))}g[j][1].forEach(i=>on?off.delete(offK(u,i)):off.add(offK(u,i)));if(u.items.every(i=>isOff(u,i)))setUnit(u.key,false)};
const onN=(u,its=u.items)=>sel.has(u.key)?its.filter(i=>!isOff(u,i)).length:0;
// 只選一部分時的說明，例如「-ag、-at」
const partOf=u=>{const n=onN(u);if(!n||n===u.items.length)return'';const g=grpOf(u).filter(([,w])=>onN(u,w));return u.g&&g.every(([,w])=>onN(u,w)===w.length)&&g.length<5?g.map(x=>x[0]).join('、'):`${n}／${u.items.length} 字`};
function syncCards(){$$('.unit').forEach(e=>{const u=UKEY[e.dataset.uk],n=onN(u),c=$('[data-k]',e);c.checked=n>0&&n===u.items.length;c.indeterminate=n>0&&n<u.items.length;e.classList.toggle('on',n>0);$('em',e).textContent=n&&n<u.items.length?`已選 ${n}／${u.items.length} 字`:u.items.length+' 字';$$('[data-grp]',e).forEach(x=>{const w=grpOf(u)[+x.dataset.grp][1],m=onN(u,w);x.checked=m===w.length;x.indeterminate=m>0&&m<w.length})})}
function pool(){const m=new Map();for(const u of selUnits())for(const it of u.items){if(isOff(u,it))continue;const k=it.t+'|'+(it.img<0?it.id:it.img);const o=m.get(k);o?o.srcs.push(it):m.set(k,{...it,srcs:[it]})}return[...m.values()]}
const tag=u=>`<span class="tag" style="--c:${u.book.color}"><b>${esc(u.book.code)}</b><span>${esc(u.short)}</span></span>`;
const bname=b=>b.series+(b.vol?' '+b.vol:'');
const srcLine=it=>it.from.length?BHP.srcLine(it):`${tag(it.u)}<b>${esc(bname(it.u.book))}｜${esc(it.u.name)}｜第 ${it.n} 字${it.c?`（字卡 ${it.c}）`:''}</b>`+(it.srcs&&it.srcs.length>1?`<span class="also">也出現在 ${it.srcs.slice(1).map(s=>tag(s.u)).join(' ')}</span>`:'');
/* ===== 發音 ===== */
/* 發音已預先錄好放在檔案裡（每格 96 bytes、24 毫秒），不靠裝置的語音功能，離線也能播 */
let bytes=null,curURL='';const AU=new Audio();AU.preload='auto';
const unb=s=>{const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u};
const clip=t=>{if(AUD.f&&AUD.f[t])return unb(AUD.f[t]);const c=AUD.i[t];if(!c)return null;if(!bytes){const b=atob(AUD.d);bytes=new Uint8Array(b.length);for(let i=0;i<b.length;i++)bytes[i]=b.charCodeAt(i);AUD.d=''}return bytes.subarray(c[0]*96,(c[0]+c[1])*96)};
let sayN=0;
// 正式教材沒有錄音就是還沒確認：不出聲，也不用裝置的語音代替。只有老師自己新增的字才用
const OWNW=BHP.formal?new Set(UNITS.filter(u=>u.own).flatMap(u=>u.items.map(i=>i.t))):null;
function say(t,rate){if(!BHP.audio)return;const c=clip(t);if(!c)return OWNW&&!OWNW.has(t)?hush():tts(t,rate);playClip(c,rate)}
// 男聲：下載完才播；等的時候又按了別的，就不播這個
function sayMan(it,b){if(!BHP.audio)return;hush();const n=++sayN;b.disabled=true;BHP.man(it.u.key,it.t).then(c=>{b.textContent=c?'男聲':'沒有男聲';if(n===sayN&&c)playClip(unb(c))},()=>{b.textContent='下載失敗，再按一次'}).finally(()=>{b.disabled=false})}
const manBtn=it=>BHP.audio&&!it.q&&BHP.hasMan(it.u.key,it.t)?`<button class="btn sm man" data-man aria-label="用男聲聽 ${esc(it.t)}">男聲</button>`:'';
const bindMan=(it,root)=>{const b=$('[data-man]',root);if(b)b.onclick=()=>sayMan(it,b)};
function playClip(c,rate){hush();if(curURL)URL.revokeObjectURL(curURL);curURL=URL.createObjectURL(new Blob([c],{type:c[0]===82&&c[1]===73?'audio/wav':'audio/mpeg'}));AU.src=curURL;AU.defaultPlaybackRate=AU.playbackRate=(rate||opt.rate)/.85;const p=AU.play();p&&p.catch(()=>{})}
// 沒有錄音的字（老師自己新增的教材）用裝置的語音
const tts=(t,rate)=>{const T=window.speechSynthesis;if(/^[@#]/.test(t)||!T||!window.SpeechSynthesisUtterance)return;hush();const u=new SpeechSynthesisUtterance(t);u.lang='en-US';u.rate=(rate||opt.rate)/.85*.9;T.speak(u)};
const hush=()=>{sayN++;AU.pause();const T=window.speechSynthesis;T&&T.speaking&&T.cancel()};
const SPK='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm12.5 3a4 4 0 0 0-2-3.5v7a4 4 0 0 0 2-3.5zM13.5 3.6v2.1a6.5 6.5 0 0 1 0 12.6v2.1a8.5 8.5 0 0 0 0-16.8z"/></svg>';
/* ===== 首頁 ===== */
const app=$('#app');let ctl=null,timers=[];
const later=(f,ms)=>{const t=setTimeout(f,ms);timers.push(t);return t};
function leave(){timers.forEach(clearTimeout);timers=[];if(ctl&&ctl.end)ctl.end();ctl=null;hush()}
const MODES=[['flash','圖卡','看圖想單字，下一步才出現答案'],['cut','切音節','在字母間切開，數出幾拍'],['spell','打字拼字','看圖聽音，把字打出來'],['tiles','字母重組','把打散的字母排回去'],['choose','看圖選字','四選一'],['listen','聽音選圖','聽單字，選出圖'],['mean','看英文選中文','看單字，選出意思'],
 ['memory','翻牌配對','圖和字配成一對'],['rain','單字雨','落地前把字打出來'],['guess','猜字母','氣球飛走前猜出單字']];
const ICO={flash:'<rect x="3" y="7" width="13" height="13" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v11"/>',cut:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',spell:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',tiles:'<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',choose:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',listen:'<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"/>',mean:'<path d="M12 3v3M4 6h16M7 6c1 6 5 11 12 14M17 6c-1 6-5 11-12 14"/>',memory:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><path d="M14 17l2.5 2.5L21 15"/>',rain:'<path d="M7 15a4 4 0 1 1 .8-7.9A5.5 5.5 0 0 1 18 9a3.2 3.2 0 0 1 0 6zM8 18v3M12 18v3M16 18v3"/>',guess:'<ellipse cx="12" cy="9" rx="6" ry="7"/><path d="m12 16-1.5 2h3zM12 18q-2 2 0 4"/>'};
const ico=k=>'<span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+ICO[k]+'</svg></span>';
const thumb=i=>`<img alt="" draggable="false" src="${BHP.img(i.img)}">`;
function home(){leave();scrollTo(0,0);app.innerHTML=`<header class="top"><div class="hl"><h1>百宏英文單字練習</h1><button class="btn sm" id="hist">考試紀錄</button><button class="btn sm" id="help">操作說明</button></div><div class="books" id="books"></div></header>
<main class="home"><section><div id="ulist"></div></section>
<aside class="side" id="side"></aside></main><button class="btn go jump" id="jump"></button>`;
 $('#hist').onclick=history_;$('#help').onclick=help;$('#jump').onclick=()=>$('#side').scrollIntoView({behavior:'smooth'});drawBooks();drawUnits();drawSide();const j=$('#jump');new IntersectionObserver(e=>j.hidden=e[0].isIntersecting,{rootMargin:'0px 0px -35% 0px'}).observe($('#side'))}
const COVER={FP:'frog',HS:'robot',H1:'a horse',H2:'a lion',H3:'playing badminton',H4:'an astronaut',H5:'giraffe',H6:'ride a camel',KA:'alligator',KB:'owl'};
const shelfSel=()=>{const f=BHP.BK[curBook];return f&&f.fold?'>'+f.series:curBook+(curSrc&&BHP.shelf.some(b=>b.id===curBook+'@'+curSrc)?'@'+curSrc:'')};
const goBook=id=>{[curBook,curSrc]=id[0]==='>'?[id,'']:BHP.split(id);save();drawBooks();drawUnits()};
function drawBooks(){const box=$('#books'),x0=box.scrollLeft,on=shelfSel();box.innerHTML=BHP.shelf.map(b=>{const ids=b.vols?b.vols.map(v=>v.id):[b.id],n=b.view?0:UNITS.filter(u=>ids.includes(u.b)&&sel.has(u.key)).length;return`<button class="bk ${b.vols||BHP.bookOpen(BHP.split(b.id)[0])?'':'lock'} ${b.vols?'set':''}" style="--c:${b.color}" data-b="${esc(b.id)}" aria-pressed="${b.id===on}" aria-label="${esc(bname(b))}${n?'，已選 '+n+' 課':''}"><span class="se">${esc(b.series)}</span><span class="vo">${esc(b.vol.replace('Book ',''))}</span><span class="cv">${BHP.cover(b)}</span>${n?`<i>${n}</i>`:''}</button>`}).join('');box.scrollLeft=x0;
 $$('#books .bk').forEach(x=>x.onclick=()=>goBook(x.dataset.b))}
function drawUnits(){if(BHP.lessonView(curBook))return;const b=BOOK[curBook],us=UNITS.filter(u=>u.b===curBook&&BHP.unitOpen(u.key));if(!us.length){$('#ulist').innerHTML=BHP.closedBook(b);return}let h=`<div class="bkhead"><h2>${esc(bname(b))}<span class="note">　共 ${us.length} 課、${us.reduce((a,u)=>a+u.items.length,0)} 字</span></h2><button class="btn sm" data-all="1">全選這冊</button><button class="btn sm" data-all="0">取消這冊</button></div>${BHP.srcBar(curBook)}`;
 const grpHTML=u=>u.g?grpOf(u).map(([l,w],j)=>{const big=u.items.length>40&&w.length>5,x=big?w.slice(0,4):w;return`<label class="gr"><input type="checkbox" data-grp="${j}"><span><i>${esc(l)}</i>${x.map(BHP.wordFrom).join(' ')}${big?`…<span style="white-space:nowrap">共 ${w.length} 字</span>`:''}</span></label>`}).join(''):`<span class="pl">${esc(u.items.map(i=>i.t).join('、'))}</span>`;
 const card=u=>`<div class="unit" data-uk="${u.key}" style="--c:${b.color}"><label class="hd1"><span class="th">${u.items.filter(i=>i.img>=0).slice(0,3).map(thumb).join('')}</span><span class="tx"><b>${esc(u.les||u.name)}</b><em></em></span><input type="checkbox" data-k="${u.key}" aria-label="${esc((u.les||u.name)+' 整課')}"></label><div class="gs">${grpHTML(u)}</div></div>`;
 if(us[0].l)for(const n of[...new Set(us.map(u=>u.u))])h+=`<div class="ugroup">Unit ${n}<button class="btn sm" data-unit="${n}">全選 Unit ${n}</button></div><div class="units">${us.filter(u=>u.u===n).map(card).join('')}</div>`;
 else h+=`<div class="units">${us.map(card).join('')}</div>`;
 const box=$('#ulist');box.innerHTML=h;
 $$('input',box).forEach(i=>i.onchange=()=>{const u=UKEY[i.closest('.unit').dataset.uk];i.dataset.k?setUnit(u.key,i.checked):setGrp(u,+i.dataset.grp,i.checked);save();drawBooks();drawSide()});
 $$('[data-all],[data-unit]',box).forEach(x=>x.onclick=()=>{const t=us.filter(u=>!x.dataset.unit||u.u==x.dataset.unit),all=x.dataset.unit?!t.every(u=>onN(u)===u.items.length):x.dataset.all==='1';t.forEach(u=>setUnit(u.key,all));save();drawBooks();drawUnits();drawSide()})}
function drawSide(){const us=selUnits(),p=pool(),s=$('#side'),no=!p.length,n=us.length;
 $('#jump').textContent=n?`已選 ${n} 課、${p.length} 字，往下開始`:'請先勾選單元';
 syncCards();s.innerHTML=`<h2>已選 ${n} 課、${p.length} 個單字</h2>${n?`<div class="chips">${us.map(u=>`<button data-x="${u.key}" title="取消 ${esc(bname(u.book)+' '+u.name)}" aria-label="取消 ${esc(bname(u.book)+' '+u.name)}">${tag(u)}${partOf(u)?`<span class="pt">${esc(partOf(u))}</span>`:''}</button>`).join('')}</div><div class="row"><button class="btn sm" id="words">看字表／挑單字</button><button class="btn sm" id="clear">全部取消</button></div>`:'<p class="note">從左邊勾選整課，或只勾課裡的單字組。可以跨教材一起選。</p>'}
 <div class="tabs" role="tablist"><button role="tab" data-t="practice" aria-selected="${opt.tab==='practice'}">練習</button><button role="tab" data-t="exam" aria-selected="${opt.tab==='exam'}">考試</button></div><div id="pane"></div>`;
 $$('[data-x]',s).forEach(x=>x.onclick=()=>{setUnit(x.dataset.x,false);save();drawBooks();drawUnits();drawSide()});
 if(n){$('#words').onclick=wordList;$('#clear').onclick=()=>{[...sel].forEach(k=>setUnit(k,false));save();drawBooks();drawUnits();drawSide()}}
 $$('[data-t]',s).forEach(x=>x.onclick=()=>{opt.tab=x.dataset.t;save();drawSide()});
 const pn=$('#pane');
 if(opt.tab==='practice')BHP.pane(pn,no);else{const T=[['choose','看圖選字'],['listen','聽音選圖'],['mean','看英文選中文'],['spell',BHP.audio?'看圖聽音拼字':'看圖拼字'],['beat','數音節拍數']].filter(x=>BHP.examOK(x[0]));ex.types=ex.types.filter(BHP.examOK);
  pn.innerHTML=`<div class="row"><label class="ck">題數 <select id="eq">${[10,20,30,50].map(v=>`<option value="${v}" ${v==ex.n?'selected':''}>${v||'全部'}</option>`).join('')}</select></label><label class="ck">每題限時 <select id="es">${[0,10,20,30,60].map(v=>`<option value="${v}" ${v==ex.sec?'selected':''}>${v?v+' 秒':'不限'}</option>`).join('')}</select></label></div>
  <b>題型</b><div class="row">${T.map(([k,t])=>`<label class="ck"><input type="checkbox" data-y="${k}" ${ex.types.includes(k)?'checked':''}>${t}</label>`).join('')}</div><p class="note">考試中不顯示對錯，交卷後才計分，並列出錯字和來源。成績會存起來，老師看得到。</p><button class="btn go" id="eg" style="width:100%" ${no||!ex.types.length?'disabled':''}>開始考試</button>`;
  $('#eq').onchange=e=>{ex.n=+e.target.value;save()};$('#es').onchange=e=>{ex.sec=+e.target.value;save()};
  $$('[data-y]',pn).forEach(x=>x.onchange=()=>{ex.types=$$('[data-y]:checked',pn).map(y=>y.dataset.y);save();$('#eg').disabled=no||!ex.types.length});$('#eg').onclick=()=>exam(pool())}}
/* ===== 對話框 ===== */
function dialog(html){const d=document.createElement('div');d.className='dlg';d.innerHTML=`<div role="dialog" aria-modal="true">${html}</div>`;document.body.append(d);const back=document.activeElement;const close=()=>{d.remove();back&&back.focus&&back.focus()};d.close=close;d.onclick=e=>{if(e.target===d||e.target.closest('[data-close]'))close()};($('[data-close]',d)||d).focus();return d}
const QT='<i class="qt">發音確認中</i>';
function wordList(){const d=dialog(`<div class="row"><h2 style="flex:1">字表／挑單字</h2><button class="btn go sm" data-close>完成</button></div><p class="note">取消勾選的字，練習和考試都不會出現。${BHP.audio?'點單字右邊可以聽發音。':''}</p><div id="wl"></div>`),box=$('#wl',d);
 box.innerHTML=selUnits().map(u=>`<div class="row">${tag(u)}<b>${esc(bname(u.book)+' '+u.name)}</b><button class="btn sm" data-u="${u.key}">全選／全不選</button></div><div class="wl">${grpOf(u).map(([l,w],j)=>(l?`<h4 class="gh">${esc(l)}<button class="btn sm" data-u="${u.key}" data-j="${j}">選／不選這組</button></h4>`:'')+w.map(i=>`<label>${i.img>=0?`<img alt="" data-i="${i.img}">`:'<span class="no">無圖</span>'}<input type="checkbox" data-id="${esc(offK(u,i))}" ${isOff(u,i)?'':'checked'}><span><span class="w">${esc(i.t)}</span>${zhBox(i)}</span> ${i.q?QT:`<button class="btn sm" data-say="${esc(i.t)}" aria-label="聽 ${esc(i.t)}" style="padding:0 8px;min-height:30px">聽</button>`}</label>`).join('')).join('')}</div>`).join('');
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.src=BHP.img(e.target.dataset.i);io.unobserve(e.target)}}),{root:d.firstChild,rootMargin:'300px'});$$('img',box).forEach(i=>io.observe(i));
 box.onchange=e=>{const id=e.target.dataset.id;if(id){e.target.checked?off.delete(id):off.add(id);save();drawSide()}};
 box.addEventListener('click',e=>{const s=e.target.closest('[data-say]'),u=e.target.closest('[data-u]');if(s){e.preventDefault();say(s.dataset.say)}if(u){const U=UKEY[u.dataset.u],its=u.dataset.j?grpOf(U)[+u.dataset.j][1]:U.items,on=its.some(i=>isOff(U,i));its.forEach(i=>{on?off.delete(offK(U,i)):off.add(offK(U,i));$(`[data-id="${offK(U,i)}"]`,box).checked=on});save();drawSide()}})}
function help(){dialog(`<div class="row"><h2 style="flex:1">操作說明</h2><button class="btn go sm" data-close>關閉</button></div><div class="tw"><table><tr><th>動作</th><th>鍵盤</th><th>簡報筆</th></tr><tr><td>下一步／看答案／檢查</td><td>→、PageDown、Enter、空白鍵</td><td>下一頁</td></tr><tr><td>上一張（圖卡、考試）</td><td>←、PageUp</td><td>上一頁</td></tr><tr><td>選答案</td><td>1、2、3、4</td><td></td></tr><tr><td>再聽一次</td><td>Ctrl + 空白鍵</td><td></td></tr><tr><td>離開畫筆、關視窗</td><td>Esc</td><td></td></tr></table></div>
 <p>右下角「工具」有計時器、畫筆、抽號碼、分組計分和全螢幕。</p><p>打字時大小寫、空格、連字號都不計較；開頭的 a／an 可以不打。</p><p>中文意思依每張字卡的圖來寫。同一個字在不同教材的圖不同時，中文也會不同，例如 bat 是蝙蝠或球棒。練習設定可以選「看答案時才出現」、「一直顯示」或「不顯示」；考試作答時不會出現，交卷後的回顧才有。</p><p>音節切法以美式字典為準。少數字有兩種唸法（例如 tired、family），練習時會註明，考試不會拿來考拍數。</p><p>發音已經放在網頁裡，不用網路也能聽。勾選的單元和考試紀錄只存在這台裝置的瀏覽器裡。</p>`)}
function history_(){const h=store.get('hist',[]);const d=dialog(`<div class="row"><h2 style="flex:1">考試紀錄</h2>${h.length?'<button class="btn sm" id="hc">清除紀錄</button>':''}<button class="btn go sm" data-close>關閉</button></div>${h.length?`<div class="tw"><table><tr><th>時間</th><th>姓名</th><th>分數</th><th>範圍</th><th>錯的字</th></tr>${h.map(r=>`<tr><td>${esc(r.d)}</td><td>${esc(r.name||'—')}</td><td><b>${r.s}</b>（${r.ok}/${r.n}）</td><td>${esc(r.u)}</td><td>${esc(r.w||'全對')}</td></tr>`).join('')}</table></div>`:'<p>還沒有紀錄。考完試會自動記在這台裝置。</p>'}`);
 const c=$('#hc',d);if(c)c.onclick=()=>{if(c.dataset.y){store.set('hist',[]);d.close()}else{c.dataset.y=1;c.textContent='再按一次就清除'}}}
/* ===== 練習舞台 ===== */
function stage(title){app.innerHTML=`<div class="stage"><div class="bar"><button class="btn sm" id="quit">回選單</button><span class="t">${title}</span><span class="p" id="pn"></span></div><div class="prog"><i id="pb" style="width:0"></i></div><div class="src" id="src"></div><main class="body" id="bd"></main><div class="foot" id="ft"></div></div>`;
 $('#quit').onclick=home;paint(selUnits()[0]);scrollTo(0,0)}
const ring=(p,big,small)=>`<div class="ring" style="--p:${p}"><div class="n">${big}<small>${small}</small></div></div>`;
const setP=(a,b)=>{const B=$('#bd');if(B&&B.dataset.q!=a){B.dataset.q=a;B.classList.remove('in');void B.offsetWidth;B.classList.add('in')}$('#pn').textContent=`${a} / ${b}`;$('#pb').style.width=(b?a/b*100:0)+'%'};
const paint=u=>{const x=$('.stage');x&&u&&x.style.setProperty('--c',u.book.color)};
const setSrc=it=>{if(it)paint(it.u);$('#src').innerHTML=it?srcLine(it):''};
const foot=a=>{$('#ft').innerHTML='';for(const[t,f,c]of a){const b=document.createElement('button');b.className='btn '+(c||'');b.textContent=t;b.onclick=f;$('#ft').append(b)}};
const picBox=(it,s)=>`<div class="pic ${s||''}">${pic(it)}</div>`+(it.cx?`<div class="cx w">${it.cx} ______</div>`:'');
const zhBox=it=>opt.zh==='no'?'':`<div class="zh">${esc(it.zh)}</div>`;
const picQ=it=>picBox(it,'s')+(opt.zh==='always'&&it.img>=0?zhBox(it):'');
const listenBtn=!BHP.audio?'':`<button class="btn" data-hear>${SPK.replace('<svg','<svg width="22" height="22" style="vertical-align:-5px"')} 聽發音</button>`;
const bindHear=it=>$$('[data-hear]').forEach(b=>b.onclick=()=>{say(it.t);const i=$('#inp');i&&i.focus()});
function start(m,q){if(!q.length)return;leave();const t=MODES.find(x=>x[0]===m)[1];stage(t);
 BHP.started(m,q);if(m==='flash')flash(q);else if(m==='memory')memory(q);else if(m==='rain')rain(q);else runner(m,q)}
function finish(m,all,wrong,note){leave();const t=MODES.find(x=>x[0]===m)[1],good=all.length-wrong.length;stage(t+'：完成');setP(all.length,all.length);$('#src').innerHTML=unitsUsed(all);
 $('#bd').innerHTML=`<div class="score">${ring(good/all.length*100,good,'/ '+all.length)}<div class="sc"><b>${wrong.length?(good/all.length>=.8?'很棒，再加強幾個就全會了':'再練一次會更熟'):'太厲害了，全部過關！'}</b>${note||'一次就答對'} ${good} 個</div></div>${wrong.length?`<p class="ask">再加強這 ${wrong.length} 個字</p><div style="width:100%;max-width:820px;text-align:left">${wrong.map(i=>review(i)).join('')}</div>`:'<p class="msg ok">全部記住了！</p>'}`;
 bindSay();foot([['回選單',home],['同一批再練一次',()=>start(m,opt.shuffle?shuffle(all):all)],...(wrong.length?[['只練這些字',()=>start(m==='rain'||m==='memory'?'spell':m,wrong),'go']]:[])]);ctl={next(){}}}
const unitsUsed=q=>{const m=new Map();q.forEach(i=>(i.srcs||[i]).forEach(s=>m.set(s.u.key,s.u)));return '<b>範圍</b> '+[...m.values()].map(u=>tag(u)+(partOf(u)?`<span class="pt">${esc(partOf(u))}</span>`:'')).join(' ')};
const review=(i,extra='',ok)=>`<div class="rv ${ok?'right':''}">${i.img>=0?pic(i):'<span class="note">無圖</span>'}<div><span class="w">${i.cx?`<small>(${i.cx})</small> `:''}${sylHTML(i.t)}</span>${zhBox(i)}${extra}<div class="note" style="display:flex;flex-wrap:wrap;gap:5px;align-items:center">${srcLine(i)}</div></div>${BHP.audio?`<button class="btn sm noprint" data-say="${esc(i.t)}">聽</button>`:''}</div>`;
const bindSay=()=>$$('#app [data-say]').forEach(b=>b.onclick=()=>say(b.dataset.say));
/* 圖卡 */
function flash(q){let i=0,open=false;const again=new Set();
 const draw=()=>{const it=q[i];setP(i+1,q.length);setSrc(it);const fp=opt.first==='pic';$('#bd').classList.toggle('open',open);
  $('#bd').innerHTML=fp?`${picBox(it)}${opt.zh==='always'&&!open&&it.img>=0?zhBox(it):''}${open?`${ansHTML(it.t)}${it.img>=0?zhBox(it):''}${listenBtn}`:'<p class="ask">這個字怎麼說、怎麼拼？先想一想，再按下一步。</p>'}`
   :`<div class="big w">${esc(it.t)}</div>${listenBtn}${open?(it.img>=0?zhBox(it)+picBox(it,'s'):zhBox(it)||`<div class="zh">${esc(it.zh)}</div>`):'<p class="ask">這個字是什麼意思？先想一想，再按下一步。</p>'}`;
  bindHear(it);if(open&&fp||!open&&!fp)say(it.t);
  foot([['上一張',c.prev],[fp?'改成先看字':'改成先看圖',()=>{opt.first=fp?'word':'pic';save();open=false;draw()}],...(open?[['還不熟',()=>{again.add(it);c.go()}],['記住了，下一張',()=>{again.delete(it);c.go()},'go']]:[['下一步：看答案',c.next,'go']])])};
 const c={next(){if(!open){open=true;draw()}else c.go()},go(){if(i<q.length-1){i++;open=false;draw()}else finish('flash',q,q.filter(x=>again.has(x)),'已經記住')},prev(){if(open)open=false;else if(i)i--;draw()},hear:()=>say(q[i].t)};ctl=c;draw()}
/* 逐題練習：切音節、打字、重組、選擇、猜字母。錯的字會排到最後再練一次 */
function runner(m,all){let q=[...all],i=-1,phase=0,redo=new Set(),wrong=new Set(),K;
 const next=()=>{if(++i>=q.length){leave();return finish(m,all,all.filter(x=>wrong.has(x)))}phase=0;$('#bd').classList.remove('done');const it=q[i];setP(Math.min(i+1,q.length),q.length);setSrc(it);K=KIND[m](it,api);base()};
 const base=()=>foot([['看答案',()=>api.done(false,true)],...(K.extra||[]),...(K.check?[['檢查',()=>K.check(),'go']]:[])]);
 const api={all,done(ok,gave){if(phase)return;phase=1;$('#bd').classList.add('done');const it=q[i];if(!ok){wrong.add(it);if(!redo.has(it)){redo.add(it);q.push(it)}}K.show(ok);say(it.t);if(!K.own&&!$('#bd .zh'))$('#bd').insertAdjacentHTML('beforeend',zhBox(it));
   const p=document.createElement('p');p.className='msg '+(ok?'ok':'bad');p.textContent=ok?(wrong.has(it)?'答對了，這次記住了':'答對了！'):(gave?'答案在上面，等一下會再出現一次':'差一點，等一下會再出現一次');p.setAttribute('role','status');$('#bd').append(p);
   foot([...(BHP.audio?[['聽發音',()=>say(it.t)]]:[]),['下一題',next,'go']]);p.scrollIntoView({block:'nearest'})},
  miss(){wrong.add(q[i])},hint(t){let h=$('#hint');if(!h){h=document.createElement('p');h.id='hint';h.className='msg bad';h.setAttribute('role','status');$('#bd').append(h)}h.textContent=t}};
 ctl={next(){phase?next():K.check&&K.check()},prev(){},hear:()=>say(q[i].t),key(e){if(!phase&&K.key)K.key(e)},end(){}};next()}
const beatDots=n=>`<div class="beats">${'<i></i>'.repeat(n)} ${n} 拍</div>`;
const KIND={
 cut(it,api){const ws=wordsOf(it.t),on=new Set();
  $('#bd').innerHTML=`${picQ(it)}<p class="ask">先拍手唸唸看，再點字母中間切開。只有 1 拍就不用切。</p><div class="cutter" id="cw">${ws.map((w,a)=>`<span class="cw" style="--n:${w.length}">${[...w].map((c,b)=>`<span>${c}</span>`+(b<w.length-1&&c!=='-'&&w[b+1]!=='-'?`<button class="cut" data-c="${a}-${b+1}" aria-pressed="false" aria-label="在 ${esc(w.slice(0,b+1))} 後面切開"></button>`:'')).join('')}</span>`).join('')}</div>${listenBtn}`;bindHear(it);say(it.t);
  $$('.cut').forEach(b=>b.onclick=()=>{const k=b.dataset.c;on.has(k)?on.delete(k):on.add(k);b.classList.toggle('on');b.setAttribute('aria-pressed',on.has(k))});
  $$('.cw').forEach(c=>c.onclick=e=>{if(e.target.closest('.cut'))return;const d=b=>{const r=b.getBoundingClientRect();return Math.abs(r.left+r.width/2-e.clientX)},b=$$('.cut',c).sort((x,y)=>d(x)-d(y))[0];b&&b.click()});
  const cuts=(w,s)=>{let p=0,o=[];const raw=s.split('-');for(const x of raw.slice(0,-1)){p+=x.length;let j=0,n=0;while(n<p){if(w[j]!=='-')n++;j++}if(w[j]!=='-')o.push(j)}return o.join()};
  const std=w=>DATA.syl[w.toLowerCase().replace(/-/g,'')]||w.replace(/-/g,'');
  let tries=0;
  return{extra:[['清除',()=>{on.clear();$$('.cut').forEach(b=>{b.classList.remove('on');b.setAttribute('aria-pressed',false)})}]],
   check(){const bad=ws.filter((w,a)=>{const mine=[...on].filter(k=>k.startsWith(a+'-')).map(k=>+k.split('-')[1]).sort((x,y)=>x-y).join();return![std(w),...(MORE[w.toLowerCase()]||[])].some(s=>cuts(w,s)===mine)});
    if(!bad.length)return api.done(true);api.miss();if(++tries>1&&ws.length<2||tries>2)return api.done(false);api.hint(ws.length>1?`${bad.join('、')} 再想一下，唸慢一點。`:`再想一下：${it.t} 唸起來有 ${beatsOf(it.t)} 拍。`)},
   show(){const n=beatsOf(it.t),h=$('#hint');h&&h.remove();let x='';if(ws.length===1&&n===1){const[o,r]=onset(it.t);x=`<p class="ask">只聽到 1 個母音，所以是 1 拍，不用切。${o?`拼讀時可以想成 <b class="w sy1">${esc(o)}</b> + <b class="w sy2">${esc(r)}</b>`:''}</p>`}
    const v=ws.filter(w=>VARY[w.toLowerCase()]);if(v.length)x+=`<p class="ask">${v.map(w=>`${esc(w)} 有人唸 ${VARY[w.toLowerCase()]} 拍`).join('；')}。</p>`;
    $('#cw').outerHTML=`<div class="big w" style="font-size:min(clamp(2.2rem,7vw,5.2rem),calc(116vw / ${Math.max(...ws.map(w=>w.length+sylOf(w).length*.6))}))">${sylHTML(it.t)}</div>${beatDots(n)}${x}`;$('.ask').remove()}}},
 spell(it,api){const a=art(it.t),c=core(it.t);let h=0,tries=0,miss='';
  const bl=(typed)=>`${a?`<span>${a.trim()}</span>`:''}`+(()=>{let k=0;const T=typed==null?null:norm(typed).slice(0);const L=T!=null&&a&&T.startsWith(a.trim())&&!norm(c).startsWith(T)?T.slice(a.trim().length):T,N=norm(c);let bad=0;if(L!=null){while(bad<L.length&&L[bad]===N[bad])bad++;miss=bad<N.length&&bad<L.length?'從紅色字母那裡開始不對，再試一次。':L.length<N.length?'還少幾個字母，再試一次。':'多打了幾個字母，再試一次。'}return wordsOf(c).map(w=>`<span>${[...w].map(x=>{if(!/[a-z]/i.test(x))return x;const j=k++;if(L!=null&&j<L.length)return`<u class="${j<bad?'g':j===bad?'b':''}">${esc(L[j])}</u>`;return`<u>${j<h?x:''}</u>`}).join('')}</span>`).join('')})();
  $('#bd').innerHTML=`${picQ(it)}<div class="blanks" id="bl">${bl()}</div><input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出單字" placeholder="在這裡打字">${listenBtn}`;bindHear(it);say(it.t);const I=$('#inp');if(matchMedia('(pointer:fine)').matches||document.activeElement)I.focus({preventScroll:true});
  I.oninput=()=>{$('#bl').innerHTML=bl();const x=$('#hint');x&&x.remove()};
  return{extra:[['提示一個字母',()=>{api.miss();h=Math.min(h+1,norm(c).length);$('#bl').innerHTML=bl();I.focus()}]],
   check(){if(!norm(I.value)){api.hint('先把字打出來，再按檢查。');return I.focus()}if(right(it,I.value))return api.done(true);api.miss();$('#bl').innerHTML=bl(I.value);if(++tries>2)return api.done(false);api.hint(miss);I.focus();I.select()},
   show(ok){const x=$('#hint');x&&x.remove();I.disabled=true;$('#bl').outerHTML=ansHTML(it.t);if(ok||!I.value)I.remove();I.blur()}}},
 tiles(it,api){const a=art(it.t),c=core(it.t),byWord=wordsOf(c).length>2||norm(c).length>13&&c.includes(' '),parts=byWord?wordsOf(c):[...c];
  const tl=parts.map((x,i)=>({x,i})).filter(p=>byWord||/[a-z]/i.test(p.x));let bag=shuffle(tl);for(let n=0;n<8&&tl.length>1&&bag.map(p=>p.x).join()===tl.map(p=>p.x).join();n++)bag=shuffle(tl);const used=[];
  $('#bd').innerHTML=`${picQ(it)}<div class="tiles ansline" id="al"></div><div class="tiles" id="bg"></div>${listenBtn}`;bindHear(it);say(it.t);
  const draw=()=>{const x=$('#hint');x&&x.remove();let h=a?`<span class="tile" style="border-style:dashed">${a.trim()}</span><span class="gap"></span>`:'',k=0;if(byWord)h+=used.map((p,j)=>`<button class="tile" data-o="${j}">${esc(p.x)}</button>`).join('');else for(const p of parts){if(!/[a-z]/i.test(p)){h+=p===' '?'<span class="gap"></span>':`<span class="tile" style="border:0;background:none;min-width:0">${p}</span>`;continue}if(k<used.length)h+=`<button class="tile" data-o="${k}">${esc(used[k].x)}</button>`;k++}
   $('#al').innerHTML=h;$('#bg').innerHTML=bag.map((p,j)=>`<button class="tile" data-p="${j}" ${used.includes(p)?'disabled':''}>${esc(p.x)}</button>`).join('');
   $$('[data-p]').forEach(b=>b.onclick=()=>put(bag[b.dataset.p]));$$('[data-o]').forEach(b=>b.onclick=()=>{used.splice(b.dataset.o,1);draw()})};
  let tries=0;const put=p=>{used.push(p);draw();if(used.length===tl.length)chk()};
  const chk=()=>{if(used.length<tl.length)return api.hint('還沒排完，把剩下的也放上去。');if(used.map(p=>p.x).join('')===tl.map(p=>p.x).join(''))return api.done(true);api.miss();if(++tries>2)return api.done(false);api.hint('順序不對，點上面的字塊拿下來再排一次。')};draw();
  return{extra:[['全部拿下來',()=>{used.length=0;draw()}]],check:chk,key(e){if(byWord)return;if(e.key==='Backspace'){used.pop();return draw()}if(/^[a-z]$/i.test(e.key)){const p=bag.find(p=>!used.includes(p)&&p.x.toLowerCase()===e.key.toLowerCase());p&&put(p)}},
   show(){const x=$('#hint');x&&x.remove();$('#bg').remove();$('#al').outerHTML=ansHTML(it.t)}}},
 choose:(it,api)=>mc(it,api,false),listen:(it,api)=>mc(it,api,true),mean:(it,api)=>mc(it,api,false,true),
 guess(it,api){const a=art(it.t),c=core(it.t),hit=new Set(),L=new Set(norm(c));let left=7;
  $('#bd').innerHTML=`<div class="gz">${picQ(it)}<div><svg class="ball" id="ball" viewBox="0 0 90 130" aria-hidden="true"><ellipse cx="45" cy="46" rx="36" ry="43" fill="#d8401c"/><path d="M40 88h10l-5-6z" fill="#a92d10"/><path d="M45 88q-9 18 0 40" fill="none" stroke="#54637f" stroke-width="2"/></svg><div class="lives" id="lv"></div></div></div><div class="blanks" id="bl" style="font-size:2.3rem"></div><div class="keys">${[...'abcdefghijklmnopqrstuvwxyz'].map(k=>`<button data-l="${k}">${k}</button>`).join('')}</div>`;
  const draw=()=>{$('#bl').innerHTML=(a?`<span>${a.trim()}</span>`:'')+wordsOf(c).map(w=>`<span>${[...w].map(x=>/[a-z]/i.test(x)?`<u>${hit.has(x.toLowerCase())?x:''}</u>`:x).join('')}</span>`).join('');$('#lv').textContent=`還有 ${left} 次`;$('#ball').style.transform=`translateY(${(left-7)*7}px) scale(${.55+left*.065})`};
  const go=k=>{const b=$(`[data-l="${k}"]`);if(!b||b.disabled)return;b.disabled=true;if(L.has(k)){hit.add(k);b.className='g';draw();if([...L].every(x=>hit.has(x)))api.done(true)}else{left--;b.className='b';draw();if(!left)api.done(false)}};
  $$('[data-l]').forEach(b=>b.onclick=()=>go(b.dataset.l));draw();return{extra:[['聽發音（提示）',()=>say(it.t)]],key(e){if(/^[a-z]$/i.test(e.key))go(e.key.toLowerCase())},show(){$('.keys').remove();$('#bl').outerHTML=ansHTML(it.t)}}}};
function options(it,all,mean){mean=mean||it.img<0;const cl=(a,b)=>clash(a,b)||mean&&zhClash(a,b),out=[],ok=x=>!cl(x,it)&&!out.some(o=>cl(x,o))&&(mean||it.img<0||x.img>=0);for(const src of[it.u.items,all,UNITS.filter(u=>u.b===it.u.b&&BHP.has(u.key)).flatMap(u=>u.items)]){for(const x of shuffle(src)){if(out.length>2)break;if(ok(x))out.push(x)}}return shuffle([it,...out])}
const wordQ=it=>`<div class="big w">${it.cx?`<small style="font-size:.55em;color:var(--mute)">${esc(it.cx)}</small> `:''}${esc(it.t)}</div>${listenBtn}`;
const optHTML=(os,pics,sel,zh)=>`<div class="opts">${os.map((o,j)=>`<button class="opt ${pics?'pic2':''} ${sel===j?'sel':''}" data-j="${j}"><em>${j+1}</em>${pics?pic(o):zh?`<span>${esc(o.zh)}</span>`:`<span class="w">${esc(o.t)}</span>`}</button>`).join('')}</div>`;
function mc(it,api,listen,mean){if(it.img<0)listen=false;const os=listen?BHP.pairs(it,api.all):options(it,api.all,mean);
 $('#bd').innerHTML=mean?`${wordQ(it)}<p class="ask">選出正確的中文意思。</p>${optHTML(os,false,null,true)}`:listen?`<button class="spk" data-hear>${SPK}聽</button><p class="ask">聽單字，選出正確的圖。</p>${optHTML(os,true)}`:`${picQ(it)}${it.img<0?listenBtn:''}${optHTML(os,false)}`;bindHear(it);if(listen||mean||it.img<0)say(it.t);let tries=0;
 const go=j=>{const b=$(`[data-j="${j}"]`);if(!b||b.disabled)return;if(os[j]===it)api.done(true);else{b.classList.add('bad');b.disabled=true;api.miss();if(++tries>1)return api.done(false);api.hint('不是這個，再選一次。')}};
 $$('[data-j]').forEach(b=>b.onclick=()=>go(+b.dataset.j));
 return{own:mean,key(e){if(/^[1-4]$/.test(e.key))go(e.key-1)},show(){if(mean&&it.img>=0)$('.ask').outerHTML=picBox(it,'s');const h=$('#hint');h&&h.remove();$$('[data-j]').forEach(b=>{b.disabled=true;if(os[b.dataset.j]===it){b.classList.add('ok');if(listen)b.insertAdjacentHTML('beforeend',`<span class="w">${esc(it.t)}</span>`)}})}}}
/* 翻牌配對：一回合 6 對 */
function memory(all){let rd=0;const packs=[];{let left=all.filter(i=>i.img>=0);while(left.length){const p=[];left=left.filter(x=>{if(p.length<6&&!p.some(y=>clash(x,y))){p.push(x);return false}return true});packs.push(p)}if(packs.length>1&&packs.at(-1).length<3){const l=packs.at(-1);while(l.length<4){const x=all.find(y=>y.img>=0&&!l.some(z=>clash(y,z)));if(!x)break;l.push(x)}}}
 if(!packs.length){$('#bd').innerHTML='<p class="msg bad">選到的字沒有圖，不能玩翻牌配對。</p>';foot([['回選單',home]]);return}
 const wrong=new Set(),played=all.filter(i=>i.img>=0);
 const round=()=>{const p=packs[rd],cs=shuffle(p.flatMap(it=>[{it,k:'p'},{it,k:'w'}]));let up=[],done=0,lock=false,flips=0;setP(rd+1,packs.length);$('#src').innerHTML=unitsUsed(p);const seen=new Map();
  $('#bd').innerHTML=`<p class="ask" id="ms">翻兩張，找出同一個單字的圖和字。</p><div class="mem">${cs.map((c,j)=>`<button class="mc" data-m="${j}" aria-label="第 ${j+1} 張，還沒翻">${j+1}</button>`).join('')}</div>`;
  const face=c=>c.k==='p'?pic(c.it):`<span class="w">${esc(c.it.t)}</span>`;
  const flip=j=>{const b=$(`[data-m="${j}"]`);if(lock||up.includes(j)||b.classList.contains('done'))return;const c=cs[j];b.classList.add('up');b.innerHTML=face(c);b.setAttribute('aria-label',c.k==='w'?c.it.t:'圖');setSrc(c.it);if(c.k==='w')say(c.it.t);up.push(j);
   if(up.length===2){flips++;const[x,y]=up,ok=cs[x].it===cs[y].it;lock=true;later(()=>{for(const z of up){const e=$(`[data-m="${z}"]`);e.classList.remove('up');if(ok)e.classList.add('done');else{e.textContent=z+1;e.setAttribute('aria-label',`第 ${z+1} 張，還沒翻`);}}if(!ok)for(const z of[x,y]){const n=(seen.get(cs[z].it)||0)+1;seen.set(cs[z].it,n);if(n>3)wrong.add(cs[z].it)}up=[];lock=false;if(ok){say(cs[x].it.t);$('#ms').innerHTML=`配對成功：<b class="w">${esc(cs[x].it.t)}</b>${opt.zh==='no'?'':'　'+esc(cs[x].it.zh)}`;if(++done===p.length){$('#ms').innerHTML=`<span class="msg ok">這回合完成，翻了 ${flips} 次。</span>`;foot([['回選單',home],[rd<packs.length-1?'下一回合':'看結果',ctl.next,'go']])}}},ok?450:1100)}};
  $$('[data-m]').forEach(b=>b.onclick=()=>flip(+b.dataset.m));foot([['回選單',home]]);
  ctl={next(){if(done<p.length)return;if(++rd<packs.length)round();else finish('memory',played,played.filter(i=>wrong.has(i)),'配對順利')},prev(){},hear(){}}};round()}
/* 單字雨 */
const SCENE=`<div class="sun"></div>${['a','b','c'].map(c=>`<svg class="cl ${c}" viewBox="0 0 200 90" aria-hidden="true"><path fill="#dcecf8" d="M36 82a26 26 0 0 1-3-52 36 36 0 0 1 66-12 29 29 0 0 1 43 18 24 24 0 0 1 25 46z"/><path fill="#fff" d="M36 74a24 24 0 0 1-1-46 34 34 0 0 1 63-10 28 28 0 0 1 42 18 21 21 0 0 1 24 38z"/></svg>`).join('')}
<svg class="land" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9d6dc"/><stop offset="1" stop-color="#c9e8dc"/></linearGradient><linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fcf86"/><stop offset="1" stop-color="#6fb96c"/></linearGradient><linearGradient id="g3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cbd62"/><stop offset="1" stop-color="#4a9c50"/></linearGradient><linearGradient id="g4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4fa655"/><stop offset="1" stop-color="#2f7d43"/></linearGradient>
<g id="tr"><rect x="-4" y="-22" width="8" height="26" rx="3" fill="#8a5f3f"/><circle cy="-46" r="27" fill="#3f9150"/><circle cx="-17" cy="-32" r="18" fill="#3f9150"/><circle cx="17" cy="-32" r="18" fill="#358346"/><circle cx="-8" cy="-54" r="13" fill="#5bab62"/></g><g id="pn"><rect x="-3" y="-12" width="6" height="16" fill="#7c5438"/><path d="M0-86 20-46H10L26-10H-26L-10-46h-10z" fill="#2f7d52"/><path d="M0-86-20-46h10L-26-10H0z" fill="#3c9161"/></g><g id="fl"><path d="M0 0v14" stroke="#23693a" stroke-width="2.5"/><g fill="currentColor"><circle cx="-5" cy="-3" r="4.6"/><circle cx="5" cy="-3" r="4.6"/><circle cx="0" cy="-8" r="4.6"/><circle cx="0" cy="2" r="4.6"/></g><circle cy="-3" r="3.4" fill="#ffcf3f"/></g></defs>
<path fill="url(#g1)" d="M0 190 150 92l110 78 130-120 170 142 120-74 150 92 170-130 190 140 130-86 140 92 140-60v300H0z"/><path fill="url(#g2)" d="M0 236c220-76 420-62 640-14s460 44 960-42v240H0z"/><use href="#pn" x="1190" y="232"/><use href="#pn" transform="translate(1236 236) scale(.8)"/><use href="#pn" transform="translate(1150 238) scale(.7)"/><use href="#tr" transform="translate(330 214) scale(.8)"/>
<g transform="translate(456 178)"><path fill="#fff6e6" d="M0 14h84v44H0z"/><path fill="#d9583f" d="M-10 18 42-20 94 18z"/><path fill="#8a5f3f" d="M34 30h17v28H34z"/><path fill="#7fc4e8" d="M9 27h15v14H9zM60 27h15v14H60z"/></g>
<path fill="url(#g3)" d="M0 300c260-84 520-50 800-10s560 26 800-46v176H0z"/><use href="#tr" transform="translate(118 278) scale(1.5)"/><use href="#tr" transform="translate(206 270) scale(1.05)"/><use href="#tr" transform="translate(1480 268) scale(1.6)"/><use href="#tr" transform="translate(1386 282) scale(1.1)"/>
<path fill="url(#g4)" d="M0 356c300-44 560-32 860-12s520 14 740-20v96H0z"/><g style="color:#fff"><use href="#fl" x="90" y="352"/><use href="#fl" x="520" y="350"/><use href="#fl" x="1330" y="352"/></g><g style="color:#ff9db0"><use href="#fl" x="150" y="366"/><use href="#fl" x="1060" y="362"/><use href="#fl" x="1540" y="346"/></g><g style="color:#ffe27a"><use href="#fl" x="300" y="346"/><use href="#fl" x="1420" y="360"/></g></svg>`;
const HEART='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 15.500 2 12 2 8a5.300 5.300 0 0 1 10-2.500A5.300 5.300 0 0 1 22 8c0 4-3 7.500-10 13z"/></svg>';
const UMB='<svg class="umb" viewBox="0 0 160 62" aria-hidden="true"><path d="M80 10V60" stroke="#6b4a33" stroke-width="4"/><path d="M80 2V10" stroke="#6b4a33" stroke-width="5" stroke-linecap="round"/><path fill="var(--c)" d="M4 54C8 24 40 7 80 7s72 17 76 47c-9-9-21-9-29 0-8-9-20-9-28 0-9-9-29-9-38 0-8-9-20-9-28 0-8-9-20-9-29 0z"/><path fill="#fff" opacity=".28" d="M80 7C57 13 38 30 33 54c-8-9-20-9-29 0C8 24 40 7 80 7zM80 7c-10 11-18 28-19 47 9-9 29-9 38 0C98 35 90 18 80 7z"/></svg>';
let AC;const tone=(ns,ty)=>{try{AC=AC||new(window.AudioContext||webkitAudioContext)();AC.resume();ns.forEach(([f,t,d])=>{const o=AC.createOscillator(),g=AC.createGain(),s=AC.currentTime+t;o.type=ty||'sine';o.frequency.value=f;g.gain.setValueAtTime(.0001,s);g.gain.exponentialRampToValueAtTime(.16,s+.015);g.gain.exponentialRampToValueAtTime(.0001,s+d);o.connect(g).connect(AC.destination);o.start(s);o.stop(s+d+.02)})}catch(e){}};
function rain(all){const fit=all.filter(i=>norm(core(i.t)).length<=14),q=shuffle(fit.length?fit:all).slice(0,30);let k=0,live=[],lives=5,pts=0,row=0,raf=0,last=0,wait=0,busy=0,speed=1,run=false,over=false;const missed=[],still=matchMedia('(prefers-reduced-motion:reduce)').matches;$('#src').innerHTML=unitsUsed(q);
 const st=$('.stage');st.classList.add('rainy');
 $('#bd').innerHTML=`<div class="sky" id="sky">${SCENE}<div class="hud"><span class="pill hp" id="lv" role="img"></span><span class="pill cb" id="cb" hidden></span><span class="pill sc" id="sc" aria-live="polite"></span><label class="pill sd">速度 <select id="sp"><option value=".7">慢</option><option value="1" selected>中</option><option value="1.5">快</option></select></label></div><div class="panel" id="sm"><b>單字雨</b><p>看圖想單字，在圖卡落地前打出來。</p><p>漏接 5 張就結束。</p></div><div class="ent"><input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出單字" placeholder="在這裡打單字"><p id="tip" role="status"></p></div></div>`;
 const I=$('#inp'),sky=$('#sky'),ent=$('.ent'),re=(e,c)=>{e.classList.remove(c);void e.offsetWidth;e.classList.add(c)},tip=(t,c)=>{const p=$('#tip');p.textContent=t;p.className=c||''};
 const info=()=>{$('#lv').innerHTML=Array.from({length:5},(_,j)=>`<i class="${j<lives?'':'off'}">${HEART}</i>`).join('');$('#lv').setAttribute('aria-label',`剩 ${lives} 條命`);$('#sc').innerHTML=`答對 <b>${pts}</b>`;$('#cb').hidden=row<2;$('#cb').textContent=`連對 ${row}`;$('#pn').textContent=`${k} / ${q.length}`;$('#pb').style.width=k/q.length*100+'%'};info();
 const slots=(it,open)=>(it.cx?`<em>${esc(it.cx)}</em>`:'')+(art(it.t)?`<em>${art(it.t).trim()}</em>`:'')+wordsOf(core(it.t)).map(w=>`<span>${[...w].map((c,j)=>/[a-z]/i.test(c)?`<u class="${j?'':'f'}">${open||!j?esc(c):'&nbsp;'}</u>`:esc(c)).join('')}</span>`).join('');
 const size=()=>{sky.classList.toggle('low',sky.clientHeight<400);sky.classList.toggle('tiny',sky.clientHeight<290)},floor=()=>sky.clientHeight-ent.offsetHeight-14,put=o=>{o.e.style.transform=`translate(${o.x}px,${o.y}px)`};
 const drop=()=>{const it=q[k++],e=document.createElement('div'),n=core(it.t).length;e.className='drop';e.style.setProperty('--c',it.u.book.color);
  e.innerHTML=`<div class="sway">${UMB}<div class="dc">${it.img>=0?pic(it):`<b class="zh">${opt.zh==='no'?'聽發音':esc(it.zh)}</b>`}<div class="sl${n>8?' lg':''}">${slots(it)}</div>${opt.zh==='always'&&it.img>=0?zhBox(it):''}${tag(it.u)}</div></div>`;sky.append(e);
  const w=Math.max(0,sky.clientWidth-e.offsetWidth-16);let x=0;for(let n=0;n<16;n++){x=8+Math.random()*w;if(!live.some(o=>Math.abs(o.x-x)<e.offsetWidth+10&&o.y<e.offsetHeight))break}
  const y=-e.offsetHeight*.45,o={it,e,x,y,y0:y};live.push(o);put(o);say(it.t);info()};
 // 答對或漏接後，圖卡停下來顯示完整單字
 const show=(o,c,label)=>{live=live.filter(x=>x!==o);busy++;const e=o.e;o.x=Math.min(o.x,Math.max(8,sky.clientWidth-e.offsetWidth-8));e.classList.add(c);$('.sl',e).innerHTML=slots(o.it,true);$('.zh',e)||opt.zh==='no'||$('.sl',e).insertAdjacentHTML('afterend',zhBox(o.it));$('.dc',e).insertAdjacentHTML('beforeend',`<span class="mk">${label}</span>`);
  o.y=Math.max($('.hud').offsetHeight+14-($('.umb',e).getBoundingClientRect().height||0),Math.min(o.y,floor()-e.offsetHeight));e.style.transition='transform .22s ease-out';put(o);setSrc(o.it);
  later(()=>e.classList.add('bye'),1500);later(()=>{e.remove();busy--},1850)};
 const burst=o=>{if(still)return;const b=document.createElement('div');b.className='burst';b.style.left=o.x+o.e.offsetWidth/2+'px';b.style.top=o.y+o.e.offsetHeight*.55+'px';b.innerHTML=Array.from({length:22},(_,j)=>{const a=j/22*6.283+Math.random()*.25,d=95+Math.random()*95;return`<i style="--x:${Math.cos(a)*d|0}px;--y:${Math.sin(a)*d*.85|0}px;--r:${Math.random()*540|0}deg;background:${['#ffcf3f','#ff7d66','#2f9e63','#3b82d6','#ff9db0'][j%5]}"></i>`}).join('');sky.append(b);later(()=>b.remove(),1000)};
 const hit=o=>{pts++;row++;I.value='';show(o,'yes','答對了');burst(o);info();re($('#sc'),'pop');row>1&&re($('#cb'),'pop');re(I,'good');tip(`答對了：${o.it.t}`,'ok');tone([[659,0,.16],[784,.1,.16],[1047,.2,.32]]);later(()=>say(o.it.t),430);wait=Math.max(wait,1.7*speed)};
 const lose=o=>{lives--;row=0;missed.push(o.it);show(o,'no','沒接到');info();re($('#lv'),'shake');tip(`沒接到：${o.it.t}`,'bad');tone([[260,0,.2],[196,.16,.34]],'triangle');later(()=>say(o.it.t),430);wait=Math.max(wait,1.7*speed)};
 const end=()=>{if(over)return;over=true;run=false;const pl=q.slice(0,k);live.forEach(o=>missed.includes(o.it)||missed.push(o.it));later(()=>finish('rain',pl,pl.filter(i=>missed.includes(i)),'落地前打對'),busy?1900:300)};
 const tick=t=>{if(!run)return;const dt=Math.min(60,t-last)/1000;last=t;wait-=dt*speed;if(k<q.length&&wait<=0&&live.length<4){drop();wait=5.5}else if(k<q.length&&!live.length)wait=Math.min(wait,1.7*speed);
  const f=floor();for(const o of[...live]){const h=o.e.offsetHeight;o.y+=dt*speed*(f-h-o.y0)/14;if(o.y+h>=f){o.y=f-h;lose(o);if(lives<=0)break}else put(o)}
  if(lives<=0||k>=q.length&&!live.length)return end();raf=requestAnimationFrame(tick)};
 const test=ent=>{if(!run)return;const o=live.find(o=>right(o.it,I.value));if(o)hit(o);else if(ent&&I.value.trim()){I.select();re(I,'bad');tip('還不對，再看一次圖和格數','bad');tone([[220,0,.14]],'triangle')}else if(I.value)tip('')};I.oninput=()=>test(false);$('#sp').onchange=e=>{speed=+e.target.value;I.focus()};
 const go=()=>{$('#sm').hidden=true;run=true;last=performance.now();raf=requestAnimationFrame(tick);sky.classList.remove('hold');I.focus();foot([['暫停',pause],['結束',()=>{if(over)return;if(!k)return home();cancelAnimationFrame(raf);end()}]])},pause=()=>{if(!run)return;run=false;cancelAnimationFrame(raf);sky.classList.add('hold');$('#sm').innerHTML='<b>暫停中</b><p>按「繼續」接著玩。</p>';$('#sm').hidden=false;foot([['繼續',go,'go'],['回選單',home]])};
 const vis=()=>document.hidden&&pause(),vv=window.visualViewport,fitKb=()=>{const kb=vv&&vv.scale<1.05&&vv.height<innerHeight-120;st.classList.toggle('kb',!!kb);st.style.height=kb?vv.height+'px':'';if(kb)scrollTo(0,0);size()};document.addEventListener('visibilitychange',vis);vv&&vv.addEventListener('resize',fitKb);addEventListener('resize',fitKb);foot([['開始',go,'go']]);size();
 ctl={next(){if(!run&&k===0)go();else if(run)test(true)},prev(){},hear(){live[0]&&say(live[0].it.t)},end(){run=false;cancelAnimationFrame(raf);document.removeEventListener('visibilitychange',vis);vv&&vv.removeEventListener('resize',fitKb);removeEventListener('resize',fitKb)}}}
/* ===== 考試 ===== */
function exam(all,again){leave();let src=shuffle(all);if(!again&&ex.n){const seen=new Set(),a=[],b=[];for(const i of src){const k=norm(core(i.t));seen.has(k)?b.push(i):(seen.add(k),a.push(i))}src=[...a,...b].slice(0,ex.n)}
 const ty=BHP.examTypes?BHP.examTypes(all,ex.types):ex.types;let z=0;
 const Q=src.map(it=>{let t=ty[z++%ty.length];const bad=t=>t==='listen'&&it.img<0||t==='beat'&&(it.t.includes(' ')&&core(it.t).includes(' ')||varies(it.t));if(bad(t))t=ty.find(x=>!bad(x))||'spell';return{it,t,a:null,os:t==='listen'?BHP.pairs(it,all):t==='choose'||t==='mean'?options(it,all,t==='mean'):null}});
 let i=0,left=0,iv=0,sub=false;const t0=Date.now();stage('考試'+(ex.name?`：${esc(ex.name)}`:''));
 const ask={choose:'看圖，選出正確的單字。',listen:'聽單字，選出正確的圖。',mean:'看英文，選出正確的中文意思。',spell:BHP.audio?'看圖、聽發音，把單字打出來。':'看圖，把單字打出來。',beat:'這個字有幾拍（幾個音節）？'};
 const ans=q=>q.a!==null&&q.a!=='',corr=q=>!ans(q)?false:q.t==='spell'?right(q.it,q.a):q.t==='beat'?q.a===beatsOf(core(q.it.t)):q.os[q.a]===q.it;
 const keep=()=>{const I=$('#inp');if(I)Q[i].a=I.value.trim()};
 const draw=()=>{clearInterval(iv);const q=Q[i],it=q.it;setP(i+1,Q.length);setSrc(it);
  const nb=wordsOf(core(it.t)).map(w=>`<span>${[...w].map(x=>/[a-z]/i.test(x)?'<u></u>':x).join('')}</span>`).join('');
  $('#bd').innerHTML=`<p class="ask">第 ${i+1} 題　${ask[q.t]}<span id="tm" style="font-weight:700;color:var(--bad)"></span></p>`+(q.t==='listen'?`<button class="spk" data-hear>${SPK}聽</button>${optHTML(q.os,true,q.a)}`:q.t==='choose'?`${picBox(it,'s')}${it.img<0?listenBtn:''}${optHTML(q.os,false,q.a)}`:q.t==='mean'?`${wordQ(it)}${optHTML(q.os,false,q.a,true)}`:q.t==='spell'?`${picBox(it,'s')}<div class="blanks">${art(it.t)?`<span>${art(it.t).trim()}</span>`:''}${nb}</div><input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出單字" value="${esc(q.a||'')}">${listenBtn}`
   :`${picBox(it,'s')}<div class="big w">${esc(core(it.t))}</div><div class="tiles">${[1,2,3,4,5].map(n=>`<button class="tile" data-n="${n}" aria-pressed="${q.a===n}" style="${q.a===n?'background:#1c4fa3;color:#fff':''}">${n}</button>`).join('')}</div>${listenBtn}`)
   +(ex.sec?'':`<div class="gridq">${Q.map((x,j)=>`<button data-g="${j}" class="${ans(x)?'a':''} ${j===i?'c':''}" aria-label="第 ${j+1} 題${ans(x)?'，已作答':''}">${j+1}</button>`).join('')}</div>`);
  bindHear(it);if(q.t==='listen'||q.t==='mean'||q.t==='spell'||it.img<0)say(it.t);const I=$('#inp');if(I){I.focus({preventScroll:true});I.oninput=()=>{q.a=I.value.trim()}}
  $$('[data-j]').forEach(b=>b.onclick=()=>pick(+b.dataset.j));$$('[data-n]').forEach(b=>b.onclick=()=>pick(+b.dataset.n));$$('[data-g]').forEach(b=>b.onclick=()=>{keep();i=+b.dataset.g;draw()});
  foot([...(ex.sec?[]:[['上一題',c.prev]]),i<Q.length-1?['下一題',c.next,'go']:['交卷',c.next,'go']]);
  if(ex.sec){left=ex.sec;const s=()=>{$('#tm').textContent=`　剩 ${left} 秒`};s();iv=setInterval(()=>{if(--left<=0){clearInterval(iv);keep();i<Q.length-1?(i++,draw()):submit()}else s()},1000)}};
 const pick=v=>{Q[i].a=v;$$('[data-j]').forEach(b=>b.classList.toggle('sel',+b.dataset.j===v));$$('[data-n]').forEach(b=>{const s=+b.dataset.n===v;b.style.cssText=s?'background:#1c4fa3;color:#fff':'';b.setAttribute('aria-pressed',s)});const g=$(`[data-g="${i}"]`);g&&g.classList.add('a')};
 const submit=()=>{if(sub)return;sub=true;clearInterval(iv);leave();$$('.dlg').forEach(d=>d.remove());result(Q,corr,ans,t0,all)};
 const c={next(){if($('.dlg'))return;keep();if(i<Q.length-1){i++;draw()}else{const n=Q.filter(q=>!ans(q)).length;if(ex.sec)return submit();const d=dialog(`<h2>要交卷嗎？</h2><p>${n?`還有 ${n} 題沒有作答，沒作答會算錯。`:'全部都作答了。'}</p><div class="row"><button class="btn" data-close>再檢查一下</button><button class="btn go" id="yes">交卷</button></div>`);$('#yes',d).onclick=submit;$('#yes',d).focus()}},
  prev(){if(ex.sec)return;keep();if(i){i--;draw()}},hear:()=>{if(Q[i].t!=='choose')say(Q[i].it.t)},key(e){if(/^[1-5]$/.test(e.key)&&Q[i].t!=='spell'&&(Q[i].t==='beat'||e.key-1<Q[i].os.length))pick(Q[i].t==='beat'?+e.key:e.key-1)},end(){clearInterval(iv)}};ctl=c;
 $('#quit').onclick=()=>{const d=dialog('<h2>要離開考試嗎？</h2><p>離開後這次作答不會保留。</p><div class="row"><button class="btn" data-close>繼續考試</button><button class="btn" id="yes">離開</button></div>');$('#yes',d).onclick=()=>{d.remove();home()}};draw()}
function result(Q,corr,ans,t0,all){const part=u=>Q.some(q=>q.it.u.key===u.key&&(!sel.has(u.key)||isOff(u,q.it)))?'':partOf(u); // 考的不只勾選的字（考這一課）就不寫「幾／幾 字」
 const T={choose:'看圖選字',listen:'聽音選圖',mean:'看英文選中文',spell:'拼字',beat:'音節拍數'},ok=Q.filter(corr),bad=Q.filter(q=>!corr(q)),s=Math.round(ok.length/Q.length*100),sec=Math.round((Date.now()-t0)/1000),now=new Date(),d=`${now.getFullYear()}/${now.getMonth()+1}/${now.getDate()} ${now.getHours()}:${String(now.getMinutes()).padStart(2,'0')}`;
 const us=[...new Map(Q.flatMap(q=>(q.it.srcs||[q.it]).map(x=>[x.u.key,x.u]))).values()],by=(f,n)=>{const m=new Map();Q.forEach(q=>{const k=f(q),r=m.get(k)||[0,0];r[1]++;if(corr(q))r[0]++;m.set(k,r)});return`<div class="tw"><table><tr><th>${n}</th><th>答對</th><th>題數</th></tr>${[...m].map(([k,r])=>`<tr><td>${k}</td><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table></div>`};
 const h=store.get('hist',[]);h.unshift({d,name:ex.name,s,ok:ok.length,n:Q.length,u:us.map(u=>u.book.code+' '+u.short+(part(u)?`（${part(u)}）`:'')).join('、'),w:bad.map(q=>q.it.t).join('、')});store.set('hist',h.slice(0,200));
 const mine=q=>!ans(q)?'沒有作答':q.t==='spell'?q.a:q.t==='beat'?q.a+' 拍':q.t==='mean'?q.os[q.a].zh:q.os[q.a].t,rv=q=>review(q.it,`<div>${T[q.t]}｜你的答案：<b style="color:${corr(q)?'var(--ok)':'var(--bad)'}">${esc(mine(q))}</b>${q.t==='beat'?`｜正確：<b>${beatsOf(core(q.it.t))} 拍</b>`:q.t==='mean'&&opt.zh==='no'?`｜正確：<b>${esc(q.it.zh)}</b>`:''}</div>`,corr(q));
 stage('考試結果');setP(Q.length,Q.length);$('#src').innerHTML=`<b>考試範圍</b> ${us.map(u=>tag(u)+(part(u)?`<span class="pt">${esc(part(u))}</span>`:'')).join(' ')}`;$('#bd').outerHTML=`<main class="res" id="bd"><div class="score">${ring(s,s,'分')}<div class="sc"><b>${esc(ex.name||'未填姓名')}</b><br>答對 ${ok.length} 題，共 ${Q.length} 題<br>用時 ${sec/60|0} 分 ${sec%60} 秒<br><span class="note">${d}</span></div></div>
 ${by(q=>T[q.t],'題型')}${by(q=>tag(q.it.u)+' '+esc(bname(q.it.u.book)+' '+q.it.u.name),'來源單元')}<h2>錯字回顧（${bad.length}）</h2>${bad.length?bad.map(rv).join(''):'<p class="msg ok">全部答對！</p>'}<details><summary class="btn noprint">看答對的 ${ok.length} 題</summary>${ok.map(rv).join('')}</details></main>`;bindSay();
 const wi=bad.map(q=>q.it);foot([['回選單',home],['列印成績',()=>print()],...(wi.length?[['用圖卡練錯字',()=>start('flash',wi)],['重考錯字',()=>exam(wi,true),'go']]:[['再考一次',()=>exam(all),'go']])]);ctl={next(){},prev(){}}}
/* ===== 鍵盤與簡報筆 ===== */
addEventListener('keydown',e=>{if(e.key==='Escape'){const p=$('#pen');if(p)return penOff();const d=$$('.dlg').at(-1);if(d)return d.close();return}
 if(!ctl||e.altKey||e.metaKey)return;if($('#pen')&&!/Page/.test(e.key))return;if(e.isComposing)return;
 if(e.ctrlKey){if(e.code==='Space'){e.preventDefault();ctl.hear&&ctl.hear()}return}
 if($('.dlg'))return;const t=e.target,typing=t.matches('input,select,textarea'),mine=t.id==='inp';if(typing&&!mine)return;
 const go=e.key==='PageDown'||e.key==='Enter'||!typing&&(e.key==='ArrowRight'||e.key===' '),back=e.key==='PageUp'||!typing&&e.key==='ArrowLeft';
 if(go){if((e.key==='Enter'||e.key===' ')&&t.closest('button,summary')&&!t.closest('.foot .go'))return;e.preventDefault();if(!e.repeat)ctl.next()}else if(back){e.preventDefault();ctl.prev&&ctl.prev()}else if(!typing&&ctl.key)ctl.key(e)});
/* ===== 老師工具 ===== */
const tool=$('#tool');
$('#tbtn').onclick=()=>{const m=$('.tmenu');if(m)return m.remove();const d=document.createElement('div');d.className='tmenu';for(const[t,f]of[['計時器',timer],['畫筆',penOn],['抽號碼',picker],['分組計分',scores],['全螢幕',full]]){const b=document.createElement('button');b.className='btn sm';b.textContent=t;b.onclick=()=>{d.remove();f()};d.append(b)}tool.append(d)};
const full=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.();
function float(id,title,html){let f=$('#'+id);if(f){f.remove();return null}f=document.createElement('div');f.className='float';f.id=id;f.innerHTML=`<div class="hd"><span>${title}</span><button class="btn sm" data-z>關閉</button></div>${html}`;document.body.append(f);$('[data-z]',f).onclick=()=>{f.stop&&f.stop();f.remove()};
 const h=$('.hd',f);h.onpointerdown=e=>{if(e.target.closest('button'))return;const r=f.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;h.setPointerCapture(e.pointerId);h.onpointermove=m=>{f.style.left=Math.max(0,Math.min(innerWidth-60,m.clientX-dx))+'px';f.style.top=Math.max(0,Math.min(innerHeight-50,m.clientY-dy))+'px';f.style.right='auto'};h.onpointerup=()=>h.onpointermove=null};return f}
function beep(){try{const a=new(window.AudioContext||webkitAudioContext)();[0,.3,.6].forEach(t=>{const o=a.createOscillator(),g=a.createGain();o.frequency.value=880;g.gain.value=.15;o.connect(g).connect(a.destination);o.start(a.currentTime+t);o.stop(a.currentTime+t+.18)})}catch(e){}}
function timer(){const f=float('ftimer','計時器',`<div class="num">1:00</div><div class="row">${[30,60,180,300].map(s=>`<button class="btn sm" data-s="${s}">${s<60?s+' 秒':s/60+' 分'}</button>`).join('')}</div><div class="row"><button class="btn go" data-go>開始</button><button class="btn" data-re>重設</button></div>`);if(!f)return;let set=60,end=0,left=60,iv=0;const n=$('.num',f),sh=()=>{const s=Math.ceil(left);n.textContent=(s/60|0)+':'+String(s%60).padStart(2,'0')},g=$('[data-go]',f),stop=()=>{clearInterval(iv);iv=0;g.textContent='開始'};f.stop=stop;
 g.onclick=()=>{if(iv)return stop();if(left<=0)left=set;end=Date.now()+left*1000;g.textContent='暫停';n.style.color='';iv=setInterval(()=>{left=Math.max(0,(end-Date.now())/1000);sh();if(!left){stop();n.style.color='var(--bad)';beep()}},200)};
 $('[data-re]',f).onclick=()=>{stop();left=set;n.style.color='';sh()};$$('[data-s]',f).forEach(b=>b.onclick=()=>{stop();left=set=+b.dataset.s;n.style.color='';sh()})}
function picker(){const f=float('fpick','抽號碼',`<div class="num">？</div><div class="row">人數 <input type="number" min="1" max="99" value="${store.get('pn',20)}" style="width:80px"><button class="btn go" data-go>抽一個</button></div><p class="note" data-l>抽過的不會重複</p><button class="btn sm" data-re>重新開始</button>`);if(!f)return;let used=[];const I=$('input',f),L=$('[data-l]',f);const re=()=>{used=[];$('.num',f).textContent='？';L.textContent='抽過的不會重複'};I.onchange=()=>{store.set('pn',+I.value||20);re()};$('[data-re]',f).onclick=re;
 $('[data-go]',f).onclick=()=>{const n=Math.max(1,Math.min(99,+I.value||1)),r=[...Array(n)].map((_,i)=>i+1).filter(x=>!used.includes(x));if(!r.length)return L.textContent='全部抽完了，請按重新開始';const x=r[Math.random()*r.length|0];used.push(x);$('.num',f).textContent=x;L.textContent='已抽：'+used.join('、')}}
function scores(){const f=float('fscore','分組計分','<div data-b></div><div class="row"><button class="btn sm" data-a>加一組</button><button class="btn sm" data-m>減一組</button><button class="btn sm" data-re>歸零</button></div>');if(!f)return;let s=store.get('team',[0,0]);const d=()=>{store.set('team',s);$('[data-b]',f).innerHTML=s.map((v,i)=>`<div class="row"><b>第 ${i+1} 組</b><button class="btn sm" data-d="${i}" aria-label="第 ${i+1} 組減 1">−</button><span style="font-size:2rem;font-weight:800;min-width:48px;text-align:center">${v}</span><button class="btn sm go" data-u="${i}" aria-label="第 ${i+1} 組加 1">＋</button></div>`).join('');$$('[data-d]',f).forEach(b=>b.onclick=()=>{s[b.dataset.d]--;d()});$$('[data-u]',f).forEach(b=>b.onclick=()=>{s[b.dataset.u]++;d()})};d();$('[data-a]',f).onclick=()=>{if(s.length<6)s.push(0);d()};$('[data-m]',f).onclick=()=>{if(s.length>1)s.pop();d()};$('[data-re]',f).onclick=()=>{s=s.map(()=>0);d()}}
function penOff(){$('#pen')?.remove();$('.penbar')?.remove()}
function penOn(){if($('#pen'))return penOff();document.activeElement?.blur();const c=document.createElement('canvas');c.id='pen';const r=devicePixelRatio||1;c.width=innerWidth*r;c.height=innerHeight*r;c.style.width=innerWidth+'px';c.style.height=innerHeight+'px';const g=c.getContext('2d');g.scale(r,r);g.lineCap=g.lineJoin='round';let col='#d8261c',wide=5,p=null;document.body.append(c);
 const b=document.createElement('div');b.className='penbar';b.innerHTML=['#d8261c','#1c4fa3','#17284a'].map((x,i)=>`<button class="c ${i?'':'on'}" style="background:${x}" data-c="${x}" aria-label="${['紅','藍','黑'][i]}筆"></button>`).join('')+'<button class="btn sm" data-c="x">橡皮擦</button><button class="btn sm" data-k>全擦</button><button class="btn sm go" data-z>結束</button>';document.body.append(b);
 $$('[data-c]',b).forEach(x=>x.onclick=()=>{col=x.dataset.c;$$('.c',b).forEach(y=>y.classList.toggle('on',y===x))});$('[data-k]',b).onclick=()=>g.clearRect(0,0,innerWidth,innerHeight);$('[data-z]',b).onclick=penOff;
 const dr=e=>{g.globalCompositeOperation=col==='x'?'destination-out':'source-over';g.strokeStyle=col==='x'?'#000':col;g.lineWidth=col==='x'?34:wide;g.beginPath();g.moveTo(p[0],p[1]);g.lineTo(e.clientX,e.clientY);g.stroke();p=[e.clientX,e.clientY]};c.onpointerdown=e=>{p=[e.clientX,e.clientY];c.setPointerCapture(e.pointerId);dr(e)};c.onpointermove=e=>p&&dr(e);c.onpointerup=c.onpointercancel=()=>p=null}
BHP.boot();
