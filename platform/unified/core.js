/* 三站整合，第 1 段（在原版 app.js 之前載入）：示範帳號、班級、每課每本教材的字表、圖音分課載入。全部是假帳號，沒有密碼。 */
const BHP=(()=>{
 // 課搬到另一本時（DATA.moved），把這個瀏覽器裡的舊紀錄一起改過去，只做一次
 try{const R=window.localStorage,mv=Object.entries(DATA.moved||{});if(mv.length&&!R.getItem('bhu4.moved1')){const fix=s=>mv.reduce((x,[a,[b,n]])=>x.replace(new RegExp('(?<![A-Za-z])'+a+'-(\\d+)-0','g'),(m,u)=>b+'-'+(+u+n)+'-0'),s);
  for(const k of Object.keys(R).filter(k=>/^(bhu4\.|bhw-v4-)/.test(k))){const v=R.getItem(k),k2=fix(k),v2=fix(v);if(k2!==k)R.removeItem(k);if(k2!==k||v2!==v)R.setItem(k2,v2)}R.setItem('bhu4.moved1','1')}}catch(e){}
 const SEED=[
  {id:'s1',name:'王小明',role:'student',classes:['c3a']},{id:'s2',name:'林小華',role:'student',classes:['c3a']},
  {id:'s4',name:'張小宇',role:'student',classes:['c3a']},{id:'s5',name:'李小安',role:'student',classes:['c3a']},
  {id:'s3',name:'陳小美',role:'student',classes:['c3b']},{id:'s6',name:'黃小樂',role:'student',classes:['c3b']},
  {id:'s7',name:'周小杰',role:'student',classes:['j2a']},{id:'s8',name:'鄭小雅',role:'student',classes:['h1a']},
  {id:'t1',name:'吳老師',role:'teacher',assignedClasses:['c3a']},{id:'t2',name:'李老師',role:'teacher',assignedClasses:['c3b']},{id:'t3',name:'許老師',role:'teacher',assignedClasses:['j2a','h1a']},
  {id:'a1',name:'主管',role:'admin',isSuper:true}];
 // 一個班打開同學部的全部教材：國小看不到國高中的書
 const FX=FORMAL&&FORMAL.f,CLASSES=FX?FX.classes:{c3a:{name:'三年甲班',level:'國小'},c3b:{name:'三年乙班',level:'國小'},j2a:{name:'國二甲班',level:'國中'},h1a:{name:'高一甲班',level:'高中'}};
  const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // 資料換過格式，用新的前綴存，舊試用版留下的紀錄不會混進來
 const LP=FX?'bhf.'+FX.actor().id+'.':'bhu4.',LS={getItem:k=>localStorage.getItem(LP+k),setItem:(k,v)=>localStorage.setItem(LP+k,v),removeItem:k=>localStorage.removeItem(LP+k)};
 let id=null;try{id=FX?FX.actor().id:LS.getItem('user')}catch(e){}
 // 老師、主管新增的帳號和教材：存在同一個地方，開啟時一起放進名單和書架
 let data=null;const manage=FX?Object.assign(FX.manage,{books:()=>{const L=FX.manage.ownCourses();return BHD.toBooks(L,L.flatMap(c=>c.words),CLASSES)}}):BHD.createManage({storage:LS,students:SEED.filter(a=>a.role==='student'),staff:SEED.filter(a=>a.role!=='student'),classes:CLASSES,getActor:()=>data&&data.actor()});
 const ACCOUNTS=FX?FX.accounts:manage.accounts(),syncAccounts=c=>{if(FX)return FX.roster(c,true);ACCOUNTS.splice(0,ACCOUNTS.length,...manage.accounts())};
 {const own=manage.books();DATA.books.unshift(...own.books);DATA.units.push(...own.units)}
 const keyOf=u=>[u.b,u.u,u.l].join('-'),BK=Object.fromEntries(DATA.books.map(b=>[b.id,b]));
 // 自己新增的教材看指定的班；原本的教材照學部
 const courseOf=b=>BK[b]&&BK[b].course||b;   // 自己新增的教材：書代號 → 資料庫裡的課程
 const vis=(b,c)=>b.classIds?b.classIds.includes(c):b.level===CLASSES[c].level;
 for(const c in CLASSES)CLASSES[c].open=DATA.units.filter(u=>vis(BK[u.b],c)).map(keyOf);
 // 教材單元：課的 key＋_＋教材，例如 PL-1-0_FP。字的順序就是那本教材的順序；同一個字在每一課都是同一個字號
 const TEXT={},UN={},WHERE={},QUIET={};   // QUIET：發音還沒確認的字。字表照列，但不發音、不出題，所以不在 ids 裡
 for(const u of DATA.units){const key=keyOf(u),wid=Object.fromEntries(u.w.map(w=>[w[0],w[7]]));UN[key]=u;const no=QUIET[key]=new Set((u.q||[]).map(t=>wid[t]));
  for(const t of u.texts){const x=TEXT[key+'_'+t.id]={...t,key:key+'_'+t.id,lesson:key,full:t.name+' '+t.loc,groups:t.groups.map(([l,ws,snd])=>[l,ws.map(w=>wid[w]),snd||[]]),all:[...new Set(t.groups.flatMap(g=>g[1].map(w=>wid[w])))]};x.ids=x.all.filter(i=>!no.has(i));
   for(const i of x.all)(WHERE[i]=WHERE[i]||[]).push(x)}}
 /* 圖片和錄音一課一個檔，打開那一課才下載 */
 const C=window.__bhaData=window.__bhaData||{},W=window.__bhaWait=window.__bhaWait||{},put=k=>{if(k.endsWith('-m'))return;Object.assign(IMG,C[k].g);Object.assign(AUD.f,C[k].f)};
 window.BHA=o=>{C[o.k]=o};for(const u of DATA.units)if(u.own)C[keyOf(u)]={g:{},f:{}};Object.keys(C).forEach(put);
 // 新增的教材沒有自己的錄音：其他教材錄過的字就借來用（最多多載 4 課），剩下的用裝置的語音
 const REC={};for(const u of DATA.units)if(!u.own)for(const w of u.w)(REC[w[0]]=REC[w[0]]||[]).push(keyOf(u));
 const borrow=k=>{if(!UN[k]||!UN[k].own)return[];let left=UN[k].w.map(w=>w[0]).filter(t=>REC[t]&&!AUD.f[t]);const out=[];while(left.length&&out.length<4){const n={};for(const t of left)for(const x of REC[t])n[x]=(n[x]||0)+1;const b=Object.keys(n).sort((x,y)=>n[y]-n[x])[0];out.push(b);left=left.filter(t=>!REC[t].includes(b))}return out};
 const one=k=>C[k]?(put(k),Promise.resolve()):(W[k]=W[k]||(FX||window.__bhaGet?(FX?FX.media(k):window.__bhaGet(k)).then(o=>{delete W[k];C[k]={k,...o}},e=>{delete W[k];throw Error(e.reason==='no-media'?e.message:'圖片和聲音下載失敗，請檢查網路再試一次')}):new Promise((ok,no)=>{const s=document.createElement('script');s.src='a/'+k+'.js';s.onload=()=>{delete W[k];C[k]?ok():no(Error('教材檔不完整'))};s.onerror=()=>{delete W[k];s.remove();no(Error('圖片和聲音下載失敗，請檢查網路再試一次'))};document.head.append(s)}))).then(()=>put(k));
 // 字母音（Phonicademy）全站一個檔；沒載到也不擋上課，只是沒有字母音按鈕
 const load=keys=>Promise.all([...[...new Set(keys)].map(one),...[...new Set(keys.flatMap(borrow))].map(k=>one(k).catch(()=>{})),...(DATA.snd?[one('snd').catch(()=>{})]:[])]);
 // 男聲：DATA.male 列出有男聲的課。另外一份（<課>-m），按了才下載；不和女聲放在一起，免得蓋掉
 const MALE=new Set(DATA.male||[]),noMan=Object.fromEntries(DATA.units.filter(u=>u.mq||u.q).map(u=>[keyOf(u),new Set([...(u.mq||[]),...(u.q||[])])])),man=(k,t)=>one(k+'-m').then(()=>{const c=C[k+'-m'];return(c.m||c.f)[t]||''});
 const audio=AUD_OK===true;
 data=BHD.createUnifiedData({...(FX?{store:FX.store,getActor:FX.actor,now:FX.now}:{}),storage:LS,accounts:ACCOUNTS,classes:CLASSES,
  pool:scope=>{const all=[...new Set((scope.unitIds||[]).flatMap(k=>TEXT[k]?TEXT[k].ids:[]))];return scope.type==='words'?(scope.wordIds.every(i=>all.includes(i))?scope.wordIds.slice():[]):all},
  limits:(k,n)=>!audio?0:k==='learn'||k==='write'?n:k==='check'?2*n:k==='new'?3:0,
  lexicon:l=>UN[l]?UN[l].w.filter(w=>!QUIET[l].has(w[7])).map(w=>({id:w[7],t:w[0],zh:w[6]})):[],lessonMeta:l=>({courseId:courseOf(UN[l].b),unitIds:Object.values(TEXT).filter(t=>t.lesson===l).map(t=>t.key)})});
 const me=data.signIn(id),clsId=me&&me.role==='student'?FX?FORMAL.myClass(me):me.classes[0]:null,cls=clsId?CLASSES[clsId]:null;
 /* 書架：同一套很多冊的收成一格（書的 fold），點進去再選冊；DATA.views 是從另一本教材的角度看同一本書（例如 Fast Phonics 看自然拼讀） */
 const src=t=>t.code.split(' ')[0],num=t=>t.code+t.loc.replace(/\d+/g,x=>x.padStart(3,'0')),split=v=>{const i=v.indexOf('@');return i<0?[v,'']:[v.slice(0,i),v.slice(i+1)]};
 const shelfOf=B=>{const out=[],seen=new Set();for(const b of B){if(!b.fold){out.push(b);for(const v of DATA.views||[])if(v.b===b.id)out.push({...v,id:v.b+'@'+v.src,view:1});continue}if(seen.has(b.series))continue;seen.add(b.series);const vs=B.filter(x=>x.fold&&x.series===b.series);out.push({id:'>'+b.series,series:b.series,vol:'共 '+vs.length+' 冊',code:b.series,color:b.color,cover:(vs[1]||b).cover,vols:vs})}return out};
 // 這本書的課；指定教材時只留有那本教材的課，照那本教材的順序
 const srcText=(k,s)=>Object.values(TEXT).find(t=>t.lesson===k&&src(t)===s);
 const lessons=(v,open)=>{const[b,s]=split(v),L=open.filter(k=>k.startsWith(b+'-'));return s?L.filter(k=>srcText(k,s)).sort((x,y)=>num(srcText(x,s)).localeCompare(num(srcText(y,s)))):L};
 const srcs=b=>b&&b.tabs?[...new Set(Object.values(TEXT).filter(t=>t.lesson.startsWith(b.id+'-')).map(src))]:[];
 const unitName=(k,s)=>{const n=UN[k].title,t=s&&srcText(k,s);return t?t.loc+'　'+n.replace(/^第 \d+ 課 /,''):n};
 // 老師的選書清單：同一套的冊數放在一組
 const bookOpts=(c,cur)=>{const o=b=>`<option value="${safe(b.id)}" ${b.id===cur?'selected':''}>${safe(b.series+(b.vol?' '+b.vol:''))}</option>`;return shelfOf(DATA.books.filter(b=>vis(b,c))).map(b=>b.vols?`<optgroup label="${safe(b.series)}">${b.vols.map(o).join('')}</optgroup>`:o(b)).join('')};
 const chip=t=>`<span class="from" style="--c:${t.color}"><b>${safe(t.code)}</b>${safe(t.loc)}</span>`;
 const inHere=it=>it.from.map(f=>TEXT[it.u.key+'_'+f[0]]).filter(Boolean);
 return{hasMan:(k,t)=>MALE.has(k)&&!(noMan[k]&&noMan[k].has(t)),man,quiet:(k,i)=>!!QUIET[k]&&QUIET[k].has(i),chip,courseOf,split,shelfOf,srcText,lessons,srcs,unitName,bookOpts,ACCOUNTS,CLASSES,LS,TEXT,BK,texts:l=>Object.values(TEXT).filter(t=>t.lesson===l),me,clsId,cls,data,audio,ns:(FX?'f-':'')+'v4-'+(me?me.id:'guest')+'-',safe,skills:{},review:{due:[],later:0,grad:[],stuck:[],going:[],book:[],src:{}},load,has:k=>!!C[k],
  booksFor:c=>DATA.books.filter(b=>c&&vis(b,c)),books:cls?DATA.books.filter(b=>vis(b,clsId)):[],shelf:cls?shelfOf(DATA.books.filter(b=>vis(b,clsId))):[],manage,syncAccounts,formal:!!FX,roster:c=>FX?FX.roster(c):null,dirty:false,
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
