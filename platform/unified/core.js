/* 三站整合，第 1 段（在原版 app.js 之前載入）：示範帳號、班級、每課每本教材的字表、圖音分課載入。全部是假帳號，沒有密碼。 */
const BHP=(()=>{
 // 課搬到另一本時（DATA.moved），把這個瀏覽器裡的舊紀錄一起改過去，只做一次
 try{const R=window.localStorage,mv=Object.entries(DATA.moved||{});if(mv.length&&!R.getItem('bhu4.moved1')){const fix=s=>mv.reduce((x,[a,[b,n]])=>x.replace(new RegExp('(?<![A-Za-z])'+a+'-(\\d+)-0','g'),(m,u)=>b+'-'+(+u+n)+'-0'),s);
  for(const k of Object.keys(R).filter(k=>/^(bhu4\.|bhw-v4-)/.test(k))){const v=R.getItem(k),k2=fix(k),v2=fix(v);if(k2!==k)R.removeItem(k);if(k2!==k||v2!==v)R.setItem(k2,v2)}R.setItem('bhu4.moved1','1')}}catch(e){}
 const ACCOUNTS=[
  {id:'s1',name:'王小明',role:'student',classes:['c3a']},{id:'s2',name:'林小華',role:'student',classes:['c3a']},
  {id:'s4',name:'張小宇',role:'student',classes:['c3a']},{id:'s5',name:'李小安',role:'student',classes:['c3a']},
  {id:'s3',name:'陳小美',role:'student',classes:['c3b']},{id:'s6',name:'黃小樂',role:'student',classes:['c3b']},
  {id:'s7',name:'周小杰',role:'student',classes:['j2a']},{id:'s8',name:'鄭小雅',role:'student',classes:['h1a']},
  {id:'t1',name:'吳老師',role:'teacher',assignedClasses:['c3a']},{id:'t2',name:'李老師',role:'teacher',assignedClasses:['c3b']},{id:'t3',name:'許老師',role:'teacher',assignedClasses:['j2a','h1a']},
  {id:'a1',name:'主管',role:'admin',isSuper:true}];
 const keyOf=u=>[u.b,u.u,u.l].join('-'),BK=Object.fromEntries(DATA.books.map(b=>[b.id,b]));
 // 一個班打開同學部的全部教材：國小看不到國高中的書
 const CLASSES={c3a:{name:'三年甲班',level:'國小'},c3b:{name:'三年乙班',level:'國小'},j2a:{name:'國二甲班',level:'國中'},h1a:{name:'高一甲班',level:'高中'}};
 for(const c of Object.values(CLASSES))c.open=DATA.units.filter(u=>BK[u.b].level===c.level).map(keyOf);
 const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // 資料換過格式，用新的前綴存，舊試用版留下的紀錄不會混進來
 const LS={getItem:k=>localStorage.getItem('bhu4.'+k),setItem:(k,v)=>localStorage.setItem('bhu4.'+k,v),removeItem:k=>localStorage.removeItem('bhu4.'+k)};
 let id=null;try{id=LS.getItem('user')}catch(e){}
 // 教材單元：課的 key＋_＋教材，例如 PL-1-0_FP。字的順序就是那本教材的順序；同一個字在每一課都是同一個字號
 const TEXT={},UN={},WHERE={};
 for(const u of DATA.units){const key=keyOf(u),wid=Object.fromEntries(u.w.map(w=>[w[0],w[7]]));UN[key]=u;
  for(const t of u.texts){const x=TEXT[key+'_'+t.id]={...t,key:key+'_'+t.id,lesson:key,full:t.name+' '+t.loc,groups:t.groups.map(([l,ws,snd])=>[l,ws.map(w=>wid[w]),snd||[]]),ids:[...new Set(t.groups.flatMap(g=>g[1].map(w=>wid[w])))]};
   for(const i of x.ids)(WHERE[i]=WHERE[i]||[]).push(x)}}
 /* 圖片和錄音一課一個檔，打開那一課才下載 */
 const C=window.__bhaData=window.__bhaData||{},W=window.__bhaWait=window.__bhaWait||{},put=k=>{Object.assign(IMG,C[k].g);Object.assign(AUD.f,C[k].f)};
 window.BHA=o=>{C[o.k]=o};Object.keys(C).forEach(put);
 const one=k=>C[k]?(put(k),Promise.resolve()):(W[k]=W[k]||new Promise((ok,no)=>{const s=document.createElement('script');s.src='a/'+k+'.js';s.onload=()=>{delete W[k];C[k]?ok():no(Error('教材檔不完整'))};s.onerror=()=>{delete W[k];s.remove();no(Error('圖片和聲音下載失敗，請檢查網路再試一次'))};document.head.append(s)})).then(()=>put(k));
 // 字母音（Phonicademy）全站一個檔；沒載到也不擋上課，只是沒有字母音按鈕
 const load=keys=>Promise.all([...[...new Set(keys)].map(one),...(DATA.snd?[one('snd').catch(()=>{})]:[])]);
 const audio=AUD_OK===true;
 const data=BHD.createUnifiedData({storage:LS,accounts:ACCOUNTS,classes:CLASSES,
  pool:scope=>{const all=[...new Set((scope.unitIds||[]).flatMap(k=>TEXT[k]?TEXT[k].ids:[]))];return scope.type==='words'?(scope.wordIds.every(i=>all.includes(i))?scope.wordIds.slice():[]):all},
  limits:(k,n)=>!audio?0:k==='learn'||k==='write'?n:k==='check'?2*n:k==='new'?3:0,
  lexicon:l=>UN[l]?UN[l].w.map(w=>({id:w[7],t:w[0],zh:w[6]})):[],lessonMeta:l=>({courseId:UN[l].b,unitIds:Object.values(TEXT).filter(t=>t.lesson===l).map(t=>t.key)})});
 const me=data.signIn(id),clsId=me&&me.role==='student'?me.classes[0]:null,cls=clsId?CLASSES[clsId]:null;
 /* 書架：同一套很多冊的收成一格（書的 fold），點進去再選冊；DATA.views 是從另一本教材的角度看同一本書（例如 Fast Phonics 看自然拼讀） */
 const src=t=>t.code.split(' ')[0],num=t=>t.code+t.loc.replace(/\d+/g,x=>x.padStart(3,'0')),split=v=>{const i=v.indexOf('@');return i<0?[v,'']:[v.slice(0,i),v.slice(i+1)]};
 const shelfOf=B=>{const out=[],seen=new Set();for(const b of B){if(!b.fold){out.push(b);for(const v of DATA.views||[])if(v.b===b.id)out.push({...v,id:v.b+'@'+v.src,view:1});continue}if(seen.has(b.series))continue;seen.add(b.series);const vs=B.filter(x=>x.fold&&x.series===b.series);out.push({id:'>'+b.series,series:b.series,vol:'共 '+vs.length+' 冊',code:b.series,color:b.color,cover:(vs[1]||b).cover,vols:vs})}return out};
 // 這本書的課；指定教材時只留有那本教材的課，照那本教材的順序
 const srcText=(k,s)=>Object.values(TEXT).find(t=>t.lesson===k&&src(t)===s);
 const lessons=(v,open)=>{const[b,s]=split(v),L=open.filter(k=>k.startsWith(b+'-'));return s?L.filter(k=>srcText(k,s)).sort((x,y)=>num(srcText(x,s)).localeCompare(num(srcText(y,s)))):L};
 const srcs=b=>b&&b.tabs?[...new Set(Object.values(TEXT).filter(t=>t.lesson.startsWith(b.id+'-')).map(src))]:[];
 const unitName=(k,s)=>{const n=UN[k].title,t=s&&srcText(k,s);return t?t.loc+'　'+n.replace(/^第 \d+ 課 /,''):n};
 // 老師的選書清單：同一套的冊數放在一組
 const bookOpts=(c,cur)=>{const o=b=>`<option value="${safe(b.id)}" ${b.id===cur?'selected':''}>${safe(b.series+(b.vol?' '+b.vol:''))}</option>`;return shelfOf(DATA.books.filter(b=>b.level===CLASSES[c].level)).map(b=>b.vols?`<optgroup label="${safe(b.series)}">${b.vols.map(o).join('')}</optgroup>`:o(b)).join('')};
 const chip=t=>`<span class="from" style="--c:${t.color}"><b>${safe(t.code)}</b>${safe(t.loc)}</span>`;
 const inHere=it=>it.from.map(f=>TEXT[it.u.key+'_'+f[0]]).filter(Boolean);
 return{chip,split,shelfOf,srcText,lessons,srcs,unitName,bookOpts,ACCOUNTS,CLASSES,LS,TEXT,BK,texts:l=>Object.values(TEXT).filter(t=>t.lesson===l),me,clsId,cls,data,audio,ns:'v4-'+(me?me.id:'guest')+'-',safe,skills:{},load,has:k=>!!C[k],
  booksFor:c=>DATA.books.filter(b=>c&&b.level===CLASSES[c].level),books:cls?DATA.books.filter(b=>b.level===cls.level):[],shelf:cls?shelfOf(DATA.books.filter(b=>b.level===cls.level)):[],
  img:i=>IMG[i]||'',inHere,
  srcLine:it=>{const more=(WHERE[it.id]||[]).filter(t=>t.lesson!==it.u.key),n=[...new Set(more.map(t=>t.code+' '+t.loc))];return `<span class="froms">${it.from.length?'教材 '+inHere(it).map(chip).join(''):''}${n.length?`<small>也出現在 ${safe(n.slice(0,3).join('、'))}${n.length>3?` 等 ${n.length} 處`:''}</small>`:''}</span>`},
  wordFrom:it=>safe(it.t),srcBar(){return ''},
  examOK(t){return ['choose','listen','mean','spell'].includes(t)&&(t!=='listen'||audio)},
  bookOpen(b){return !!cls&&cls.open.some(k=>k.startsWith(b+'-'))},
  unitOpen(k){return !!cls&&cls.open.includes(k)},
  closedBook(b){return `<div class="bhp-closed"><b>${safe(b.series)} ${safe(b.vol)}</b><p>這本還沒開放。</p></div>`},
  cover(b){return b.cover?`<img alt="" draggable="false" src="${b.cover}">`:`<span class="nocv">${safe(b.code)}</span>`},
  started(){},boot(){},lessonView(){return false},pane(){}}
 })();
document.documentElement.classList.toggle('noaud',!BHP.audio);
