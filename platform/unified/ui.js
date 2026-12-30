/* 三站整合，最後一段：登入、今日任務、每本書的課、每課每本教材的字表、我的學習、示範資料。任務和學習狀況都走 VocabMaster 資料契約（BHP.data）。 */
(()=>{
const me=BHP.me,C=BHP.data.contract,day=t=>BHD.twDate(t||Date.now()),{ITEM}=LES,stu=me&&me.role==='student';
/* 學生現在看的課和教材：字照那本教材的順序排。view＝這本書正在看哪一課（沒有就列出全部課） */
let cur=store.get('text',null);if(!BHP.TEXT[cur]||!BHP.unitOpen(BHP.TEXT[cur].lesson)){const b=BHP.books.find(x=>x.id==='PL')||BHP.books[0];cur=(Object.values(BHP.TEXT).find(t=>b&&t.lesson.startsWith(b.id+'-'))||Object.values(BHP.TEXT)[0]||{key:''}).key}
const les=()=>BHP.TEXT[cur].lesson;let view=null;
BHP.curText=()=>BHP.TEXT[cur];
const pick=ids=>{const on=new Set(ids),u=UKEY[les()];if(multi)u.items.forEach(i=>off.delete(offK(u,i)));else{sel.clear();off.clear()}if(ids.length)sel.add(u.key);else sel.delete(u.key);if(ids.length||!multi)u.items.forEach(i=>on.has(i.id)||off.add(offK(u,i)));save()};
/* multi：勾選很多課一起練。這時打開某一課只是看，不會動到勾選 */
const MAXL=10;let multi=!!store.get('multi',false)&&sel.size>0;const setMulti=v=>{multi=v;store.set('multi',v)};
const tickLesson=(k,on,s)=>{if(on){if(!multi){sel.clear();off.clear();setMulti(true)}if(sel.size>=MAXL)return dialog(`<h2>一次最多選 ${MAXL} 課</h2><p>先取消幾課，再選別的。</p><div class="row"><button class="btn go" data-close>知道了</button></div>`),redraw();setUnit(k,true);const t=s&&BHP.srcText(k,s);if(t){const m=new Set(t.ids),u=UKEY[k];u.items.forEach(i=>m.has(i.id)||off.add(offK(u,i)))}}else setUnit(k,false);redraw()};
const redraw=()=>{if(multi&&!sel.size){setMulti(false);useText(cur)}save();drawBooks();drawUnits();drawSide()};
const chosen=()=>sel.has(les())?BHP.curText().ids.filter(i=>!off.has(les()+'|'+i)):[];
const useText=k=>{cur=k;store.set('text',k);if(!multi)pick(BHP.TEXT[k].ids)};
if(stu&&!multi&&!chosen().length)useText(cur);
if(stu&&!store.get('book',null))curBook=les().split('-')[0];
pool=function(){if(multi){const seen=new Set();return selUnits().flatMap(u=>u.items.filter(i=>!i.q&&!isOff(u,i)&&!seen.has(i.id)&&seen.add(i.id)))}const l=les();return chosen().map(i=>LES.at(i,l))};
const role=r=>BHD.taskRole(r.taskId||r.id)==='extra'?'額外練習':'主教材';
// 遊戲、考試、字表都要先有圖和聲音
const ready=f=>async(...a)=>{const h=app.firstElementChild,p=app.dataset.pg,gone=()=>app.firstElementChild!==h||app.dataset.pg!==p;try{await BHP.load([...sel])}catch(e){if(gone())return;return dialog(`<h2>現在打不開</h2><p>${esc(e.message)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`)}if(!gone())return f(...a)};
if(stu)ex.name=me.name;if(!ex.n||!ex.v){ex.n=50;ex.v=2}let retake=false;const _exam=exam;exam=(all,again,most)=>{retake=!!again;_exam(all,again,most)};let gt0=0;const _start0=start;start=(m,q)=>{gt0=Date.now();return _start0(m,q)};start=ready(start);exam=ready(exam);wordList=ready(wordList);

/* 任務 */
let runs=null;
// 教材被收起來的任務先不列（開不了），再開放就會回來
const shut=x=>x.run.spec.scope.unitIds.some(k=>!BHP.TEXT[k]||!BHP.unitOpen(BHP.TEXT[k].lesson)),shutN=()=>runs?[...runs.overdue,...runs.runs].filter(x=>x.status!=='done'&&shut(x)).length:0;
// 同一次派的好幾課排在同一天：學生看到一項任務，一次做完
const DONE=['needsCorrection','done'],taskRows=()=>{if(!runs)return[];const L=[...runs.overdue.map(x=>({...x,late:true})),...runs.runs].filter(x=>!shut(x)).sort((a,b)=>!!b.late-!!a.late||a.run.date.localeCompare(b.run.date)||(role(a.run)==='額外練習')-(role(b.run)==='額外練習')),M=new Map();
 for(const x of L){const k=[!!x.late,x.run.date,role(x.run),BHD.groupOf(x.run.taskId)].join();M.has(k)?M.get(k).push(x):M.set(k,[x])}
 return[...M.values()].map(X=>{const ord=k=>BHP.cls.open.indexOf(lesOf(k.run));X.sort((a,b)=>ord(a)-ord(b));const todo=X.filter(x=>!DONE.includes(x.status));return{...X[0],X,todo,status:todo.length?todo.length<X.length||todo.some(x=>x.status==='inProgress')?'inProgress':todo[0].status:X.some(x=>x.status==='needsCorrection')?'needsCorrection':'done'}})};
const leftOf=x=>x.progress?(x.progress.wrongIds||[]).filter(w=>!(x.progress.corrected||[]).includes(w)):[];
const textNames=s=>s.unitIds.map(k=>BHP.TEXT[k]?BHP.TEXT[k].full:k).join('、'),lesOf=r=>(BHP.TEXT[r.spec.scope.unitIds[0]]||{}).lesson,lesName=r=>UKEY[lesOf(r)]?UKEY[lesOf(r)].name:'';
// 今天的任務 → 今天複習 → 逾期的（兩項以上收成一行，不要把書架擠下去）
const bar=()=>{const[a,late,k]=tbar();return halfBar()+a+revBar()+(k>1?`<button class="bhp-task late" data-late><b>還有 ${k} 項逾期的任務</b><span>按這裡打開</span></button>`:late)};
const halfBar=()=>{const x=LES.half();return x?`<button class="bhp-task half" data-half><b>上次練到一半，接著練</b><span>${esc(LES.halfNote(x))}</span></button>`:''};
const revBar=()=>{const n=dueNow();return n.length?`<button class="bhp-task rev" data-rev><b>今天複習 ${n.length} 個字</b><span>${esc(n.slice(0,8).map(i=>ITEM[i].t).join('、'))}${n.length>8?'…':''}</span></button>`:''};
const tbar=()=>{if(!runs)return['<div class="bhp-task none"><b>今日任務</b><span>讀取中…</span></div>','',0];const L=taskRows(),sn=shutN();if(!L.length)return[`<div class="bhp-task none"><b>今日任務</b><span>${sn?`有 ${sn} 項任務的教材收起來了，先不用做。`:'老師還沒有派任務，可以自己選教材練習。'}</span></div>`,'',0];
 const H=L.map((x,i)=>{const W=x.X.flatMap(y=>y.run.spec.wordIds),left=x.X.flatMap(leftOf).length,rt=Math.round(x.X.reduce((n,y)=>n+(y.progress&&y.progress.firstTryRate||0)*y.run.spec.wordIds.length,0)/W.length);
  const t=x.status==='done'?`完成了，第一次就答對 ${rt}%`:x.status==='needsCorrection'?`還有 ${left} 個字要訂正，按這裡開始`:x.status==='inProgress'?'做到一半，按這裡接著做':`${W.length} 個字：${W.map(w=>ITEM[w]?ITEM[w].t:'').join('、')}`;
  return `<button class="bhp-task ${x.status==='done'?'done':x.late?'late':''} ${role(x.run)==='主教材'?'':'extra'}" data-task="${i}" ${x.status==='done'?'disabled':''}><b><i class="rl">${role(x.run)}</i>${x.late?`逾期補做 ${x.run.date.slice(5).replace('-','/')}　`:''}${esc(x.X.map(y=>lesName(y.run)).join('、'))}</b><span>${esc(x.X.map(y=>textNames(y.run.spec.scope)).join('、'))}</span><span>${esc(t)}</span></button>`}),lt=H.filter((h,i)=>L[i].late);return[H.filter((h,i)=>!L[i].late).join(''),lt.join(''),lt.length]};
const drawBar=()=>{const b=$('#tasks');if(!b)return;b.innerHTML=bar();const lo=$('[data-late]',b);if(lo)lo.onclick=()=>page('tasks');const hf=$('[data-half]',b);if(hf)hf.onclick=()=>LES.resume();const rv=$('[data-rev]',b);if(rv)rv.onclick=()=>LES.review(dueNow());bindTasks(b)};
const bindTasks=b=>{$$('[data-task]',b).forEach(x=>x.onclick=()=>{const r=taskRows()[x.dataset.task];if(r.status==='needsCorrection'){const F=r.X.filter(x=>leftOf(x).length);LES.fix(F.map(x=>x.run),F.flatMap(leftOf),Object.fromEntries(F.flatMap(x=>leftOf(x).map(w=>[w,lesOf(x.run)]))))}else LES.task(r.todo.map(x=>x.run),role(r.run))})};
const drawPts=()=>{const b=$('#bpt');if(b){const m=RW.mine;b.hidden=false;b.textContent=`${m.confirmed} 點・排名`}};
let claimed=false;
const load=()=>Promise.all([C.myTaskRuns(me.id,BHP.clsId),BHP.data.mySkills(BHP.clsId),RW.refresh(),BHP.data.myReview(BHP.clsId),EXAMS.load().catch(e=>console.warn(e.message)),PLOG.flush()]).then(async([r,k,,v])=>{runs=r;BHP.skills=k;BHP.review=v;if($('#tasks')){drawBar();drawUnits();drawPts();if(pg!=='grammar')page(pg)}
  // 上次做完但點數沒記上（例如斷線），再試一次；已經領過的不會重複
  if(!claimed){claimed=true;let n=0;for(const x of r.runs.concat(r.overdue))if(x.status==='done'&&x.run.spec.reward){const c=await BHP.data.rewards.claimTask(BHP.clsId,x.run.id).catch(()=>({}));if(c.ok)n++}if(n){await RW.refresh();if($('#tasks')){drawUnits();drawPts()}}}})
 .catch(e=>{const b=$('#tasks');if(b)b.innerHTML=`<div class="bhp-task late"><b>任務讀不到</b><span>${esc(e.message)}</span></div>`});

/* 書架 */
const _home=home;
home=function(){if(me&&me.role!=='student')return STAFF.home();_home();if(!me)return;$('.hl h1').textContent='百宏英文';
 $('#help').insertAdjacentHTML('afterend',`<button class="btn sm ptc" id="bpt" hidden></button><button class="btn sm bhp-who" id="bwho" aria-label="${BHP.formal?'我的帳號':'切換帳號'}，目前是 ${esc(me.name)}">${esc(me.name)}・${esc(BHP.cls.name)}</button>`);
 $('.hl').insertAdjacentHTML('afterend','<nav class="vw stv" aria-label="分頁"><button id="bshelf" data-pg="shelf">書架</button><button id="btask" data-pg="tasks">任務<i></i></button><button id="bme" data-pg="review">複習<i></i></button><button id="bgram" data-pg="grammar">文法</button></nav><div id="tasks" class="tasks"></div>');app.insertAdjacentHTML('beforeend','<main class="stm" id="pg" hidden></main>');$$('[data-pg]').forEach(b=>b.onclick=()=>{if(CLOUD.stale){CLOUD.page=b.dataset.pg;location.reload()}else page(b.dataset.pg)});page(first&&CLOUD.page||'shelf');first=false;document.documentElement.style.setProperty('--nb',BHP.shelf.length);$('#bwho').onclick=BHP.switchUser;$('#bpt').onclick=myPoints;drawBar();drawPts();load()};
const _side=drawSide;drawSide=function(){if(multi&&!sel.size){setMulti(false);useText(cur);drawUnits()}_side()};
const _drawBooks=drawBooks;drawBooks=function(){_drawBooks();$$('#books .bk').forEach(x=>{const f=x.onclick;x.onclick=e=>{view=null;f(e)}})};
/* 一本書：先列出每一課；點一課看字表。每本教材一頁，照那本的組別和順序 */
const learned=u=>u.items.filter(i=>!LES.fresh(i.id)).length;
const KD={letters:'先認字母的名字，再認它常見的發音。',phonics:'先看規則，再拼、再聽讀寫。',topic:'看圖認識單字，再聽、讀、寫。',grade:'單字、例句、聽讀寫。'};
BHP.lessonView=b=>{const box=$('#ulist');
 // 一套很多冊：先選冊
 if(b[0]==='>'){const f=BHP.shelf.find(x=>x.id===b);box.innerHTML=`<div class="bkhead"><h2>${esc(f.series)}<span class="note">　${f.vols.length} 冊</span></h2></div><p class="note">先選一冊，再選課。</p><div class="vols">${f.vols.map(v=>{const us=UNITS.filter(u=>u.b===v.id&&BHP.unitOpen(u.key)),n=us.filter(u=>sel.has(u.key)).length;return `<button class="vl" style="--c:${v.color}" data-b="${v.id}"><span class="cv">${BHP.cover(v)}</span><b>${esc(v.vol)}</b><small>${us.length} 課・${new Set(us.flatMap(u=>u.items.map(i=>i.id))).size} 字${n?'・已選':''}</small></button>`}).join('')}</div>`;$$('.vl',box).forEach(x=>x.onclick=()=>{view=null;goBook(x.dataset.b)});return true}
 const B=BHP.BK[b],us=BHP.lessons(b+(curSrc?'@'+curSrc:''),UNITS.map(u=>u.key).filter(BHP.unitOpen)).map(k=>UKEY[k]),SR=BHP.srcs(B),st=u=>curSrc&&BHP.srcText(u.key,curSrc)||BHP.texts(u.key)[0];if(!us.length)return false;
 if(!view||!view.startsWith(b+'-')){box.innerHTML=`<div class="bkhead">${B.fold?`<button class="btn sm" id="fback">全部冊</button>`:''}<h2>${esc(bname(BHP.shelf.find(x=>x.id===b+'@'+curSrc)||B))}<span class="note">　${us.length} 課</span></h2></div><p class="note">${B.demo?'示範單字，正式單字會從 VocabMaster 的課程帶進來。':KD[B.kind]}點一課進去學；想把好幾課的字放在一起練，就勾選那幾課。</p>${SR.length>1?`<div class="srcs" role="group" aria-label="照哪一本教材看">${['',...SR].map(s=>`<button data-src="${esc(s)}" aria-pressed="${s===curSrc}">${s?esc(s)+' 的順序':'全部課'}</button>`).join('')}</div>`:''}<div class="lsl" style="--c:${B.color}">${us.map(u=>{const n=learned(u),on=multi?sel.has(u.key):u.key===les();return `<div class="lsw"><label class="lck"><input type="checkbox" data-ck="${u.key}" ${multi&&on?'checked':''} aria-label="一起練 ${esc(u.name)}"></label><button class="lsn ${on?'on':''}" data-l="${u.key}"><b>${esc(BHP.unitName(u.key,curSrc))}</b><span class="lst">${u.texts.map(t=>`<i style="--c:${t.color}">${esc(t.code)} ${esc(t.loc)}</i>`).join('')}</span><small>${u.items.length} 個字${n?`・練過 ${n} 個`:''}</small>${RW.badge(u.key)}${EXAMS.badge(u.key)}</button></div>`}).join('')}</div>`;
  $$('[data-ck]',box).forEach(x=>x.onchange=()=>tickLesson(x.dataset.ck,x.checked,curSrc));
  const fb=$('#fback');if(fb)fb.onclick=()=>goBook('>'+B.series);$$('[data-src]',box).forEach(x=>x.onclick=()=>goBook(b+(x.dataset.src?'@'+x.dataset.src:'')));
  $$('[data-l]',box).forEach(x=>x.onclick=()=>{view=x.dataset.l;const t=st(UKEY[view]);if(les()!==view||curSrc&&t.key!==cur)useText(t.key);drawUnits();drawSide();scrollTo(0,Math.max(0,box.getBoundingClientRect().top+scrollY-12))});return true}
 const u=UKEY[view],TX=BHP.texts(view);if(les()!==view)useText(TX[0].key);const t=BHP.curText(),on=new Set(multi?sel.has(view)?u.items.filter(i=>!i.q&&!isOff(u,i)).map(i=>i.id):[]:chosen()),j0=us.indexOf(u);let n=0;
 BHP.load([view]).catch(()=>{});
 box.innerHTML=`<div class="bkhead lh2"><button class="btn sm" id="lback">全部課</button><h2>${esc(u.name)}</h2><button class="btn sm" data-go="${j0?us[j0-1].key:''}" ${j0?'':'disabled'} aria-label="上一課">上一課</button><button class="btn sm" data-go="${us[j0+1]?us[j0+1].key:''}" ${us[j0+1]?'':'disabled'} aria-label="下一課">下一課</button></div>${multi?`<div class="mixb"><span>正在一起練 ${sel.size} 課，${sel.has(view)?'這一課也在裡面':'這一課不在裡面'}。</span><button class="btn sm" id="solo">只練這一課</button></div>`:''}<div class="txs" role="tablist" aria-label="教材">${TX.map(x=>`<button role="tab" data-tx="${x.key}" aria-selected="${x.key===cur}" style="--c:${x.color}"><b>${esc(x.name)}</b><small>${esc(x.loc)}・${x.all.length} 字</small></button>`).join('')}</div>
 <div class="txb" style="--c:${t.color}">${LES.lettersHTML(u,t)?`<div class="ltw">${LES.lettersHTML(u,t)}<section class="ltp stp one">${EXAMS.step(view)}</section></div>`:`<section class="ltp stp"><div><h3><em>1</em>先學</h3><p class="note">看字卡，聽發音、看意思。不出題。</p><button class="btn go" id="sp1">看字卡</button></div><div><h3><em>2</em>再練</h3><p class="note">拼、聽、讀、寫。沒看過的先教。</p><button class="btn" id="sp2">開始練</button></div>${EXAMS.step(view)}</section>`}<p class="note">${u.rule&&!LES.lettersHTML(u,t)?esc(u.rule)+'<br>':''}照《${esc(t.name)}》${esc(t.loc)}的順序排列。點單字可以${u.items[0].img>=0?'看圖、':''}聽發音。</p>${t.groups.map(([l,ws],j)=>`<section class="tg"><label><input type="checkbox" data-tg="${j}" ${(g=>g.length?g.every(w=>on.has(w))?'checked':'':'disabled')(ws.filter(w=>!u.by[w].q))}><b>${esc(l||'全部單字')}</b><small>${ws.length} 字</small></label><div class="tws">${ws.map(w=>{const i=u.by[w];return `<button class="tw1 ${on.has(w)?'':'offw'}" data-w="${w}"><em>${++n}</em><span class="w">${esc(i.t)}</span>${i.q?QT:LES.dots(w)}${other(i,t.id)}</button>`}).join('')}</div></section>`).join('')}</div>${RW.box(view)}${EXAMS.box(view)}`;
 const so=$('#solo');if(so)so.onclick=()=>{setMulti(false);useText(cur);redraw()};
 $('#lback').onclick=()=>{view=null;drawUnits()};$$('[data-go]',box).forEach(x=>x.onclick=()=>{view=x.dataset.go;useText(st(UKEY[view]).key);drawUnits();drawSide()});const q=$('#qzgo');if(q)q.onclick=()=>RW.ask(view);$$('#exgo,[data-exgo]',box).forEach(x=>x.onclick=()=>EXAMS.start(view));
 $$('[data-tx]').forEach(x=>x.onclick=()=>{useText(x.dataset.tx);drawUnits();drawSide()});
 $$('[data-tg]').forEach(x=>x.onchange=()=>{const g=new Set(t.groups[x.dataset.tg][1]);if(multi&&x.checked&&!sel.has(view)&&sel.size>=MAXL)return tickLesson(view,true);pick((multi?u.items.map(i=>i.id):t.ids).filter(i=>g.has(i)?x.checked:on.has(i)));redraw()});
 $$('[data-say]',box).forEach(x=>x.onclick=()=>BHP.load([view]).then(()=>say(x.dataset.say)).catch(()=>{}));const alone=()=>{if(multi){setMulti(false);useText(cur);redraw()}else if(!chosen().length){useText(cur);redraw()}},on1=(q,f)=>{const b=$(q);if(b)b.onclick=()=>{alone();f()}};on1('#ltgo',()=>LES.free(pool()));on1('#sp1',()=>LES.cards(pool()));on1('#sp2',()=>LES.free(pool()));
 $$('[data-w]',box).forEach(x=>x.onclick=()=>card(u.by[x.dataset.w]));return true};
const other=(i,id)=>`<span class="oth">${BHP.inHere(i).filter(t=>t.id!==id).map(t=>`<i style="--c:${t.color}">${esc(t.code)}</i>`).join('')}</span>`;
const inBook=id=>BHP.review.book.includes(id),setBook=(id,on)=>BHP.data.setBook(BHP.clsId,id,on).then(b=>{BHP.review.book=b});
const dueNow=()=>BHP.review.due.filter(id=>ITEM[id]&&!ITEM[id].q&&BHP.unitOpen(ITEM[id].u.key));
const card=ready(i=>{if(!i.q)say(i.t);const d=dialog(`<div class="wcard">${LES.reveal(i)}${i.q?'<p class="note">這個字的發音還在確認，先看圖和意思。確認好就會有聲音，也會開始出題。</p>':LES.dots(i.id)}<div class="row">${i.q?'':`<button class="btn" data-say2>聽發音</button>${manBtn(i)}`}${stu&&!i.q?`<button class="btn" data-bk>${inBook(i.id)?'從複習本拿掉':'加入複習本'}</button>`:''}<button class="btn go" data-close>關閉</button></div></div>`);if(!i.q){$('[data-say2]',d).onclick=()=>say(i.t);bindMan(i,d)}const k=$('[data-bk]',d);if(k)k.onclick=()=>{k.disabled=true;setBook(i.id,!inBook(i.id)).then(()=>{k.textContent=inBook(i.id)?'從複習本拿掉':'加入複習本'}).catch(e=>{k.textContent=e.message}).finally(()=>{k.disabled=false})}});
/* 右邊：學、單項加強、遊戲 */
const GAMES=['memory','rain','guess'],GO={letters:'先把每個字母的名字和發音學一遍，再練分辨，最後在單字裡找出來',phonics:'先看規則和字卡，再拼、聽、讀、寫',topic:'先看完字卡，再拼、聽、讀、寫',grade:'先看完字卡和例句，再拼、聽、讀、寫'};
BHP.pane=(pn,no)=>{const w=$('#words');if(w&&!multi)w.remove();const MU=multi?selUnits():[UKEY[les()]],KDS=[...new Set(MU.map(LES.kindOf))],u=MU[0]||UKEY[les()],kd=KDS.length<2?LES.kindOf(u):'mix',m=(a,k,t,d,i)=>`<button class="mode" ${a}="${k}" ${no?'disabled':''}>${ico(i)}<span><b>${t}</b><small>${d}</small></span></button>`,G=GAMES.filter(k=>KDS.every(kd=>kd==='letters'?k==='memory':kd==='grade'?k!=='memory':1)),NK=multi?'mix':'free',have=no?0:pool().length;
 pn.innerHTML=`<button class="advgo" id="learn" ${no?'disabled':''}>${multi?`<b>一起練</b><small>${sel.size} 課輪流出題，還不熟的字先出。練聽、讀、意思和寫</small>`:`<b>開始學</b><small>${no?'先選要學的字':GO[kd]}</small>`}</button><button class="btn seec" id="seec" ${no?'disabled':''}>先學：只看字卡，不出題</button>${!multi&&kd==='letters'?'':`<div class="bqty"><b id="mxl">每次練幾個字</b><div role="group" aria-labelledby="mxl">${[8,10,20,30,50].map(v=>`<button type="button" data-n="${v}">${v}</button>`).join('')}<label>自己填<input id="mxn" type="number" inputmode="numeric" min="1" max="${BHD.BATCH.max}"></label></div><p class="note" id="mxt" role="status"></p></div>`}
 <div class="modes"><h3>學過了，想多練一項</h3>${LES.oneFor(u).filter(o=>MU.every(x=>LES.oneFor(x).includes(o))).map(([k,t,d,i])=>m('data-one',k,kd==='letters'&&k==='write'?'補字母':t,kd==='letters'&&k==='write'?'聽單字，補上少掉的字母':d,i)).join('')}<h3>複習遊戲</h3><div class="games">${MODES.filter(x=>G.includes(x[0])).map(([k,t,d])=>m('data-m',k,t,d,k)).join('')}</div></div>
 <div class="row"><label class="ck">發音速度 <select id="or">${[[.6,'慢'],[.85,'中'],[1.05,'快']].map(v=>`<option value="${v[0]}" ${v[0]==opt.rate?'selected':''}>${v[1]}</option>`).join('')}</select></label></div>`;
 $('#or').onchange=e=>{opt.rate=+e.target.value;save()};$('#seec').onclick=()=>LES.cards(pool(),multi);$('#learn').onclick=()=>multi?LES.mix(pool()):LES.free(pool());
 // 改數字只更新這一格，不重畫，免得手機鍵盤收掉或剛按的「開始學」沒反應
 const mn=$('#mxn');if(mn){const show=(n,over)=>{const b=Math.ceil(have/n);$$('[data-n]',pn).forEach(x=>x.setAttribute('aria-pressed',+x.dataset.n===n));$('#mxt').textContent=(over?`一次最多 ${BHD.BATCH.max} 個字。`:'')+(!have?'先選要練的字。':`選了 ${have} 個字，${b<2?'一次練完':`分 ${b} 批，每個字都會練到`}。一批大約 ${Math.min(n,have)*(multi?3:4)} 題。`)},num=v=>BHD.batchSize(v,BHD.BATCH[NK]),over=()=>+mn.value>BHD.BATCH.max,set=(v,o)=>{opt[NK]=num(v);save();mn.value=opt[NK];show(opt[NK],o)};
  mn.value=LES.nOf(NK);show(LES.nOf(NK));mn.oninput=()=>show(num(mn.value),over());mn.onchange=()=>set(mn.value,over());$$('[data-n]',pn).forEach(x=>x.onclick=()=>set(x.dataset.n))}
 $$('[data-one]',pn).forEach(x=>x.onclick=()=>LES.one(x.dataset.one,pool()));$$('[data-m]',pn).forEach(x=>x.onclick=()=>start(x.dataset.m,pool()))};
/* 遊戲、考試的對錯記在同一份 */
const GK={memory:'m',rain:'p',guess:'p',spell:'p'},EK={choose:'r',listen:'h',mean:'m',spell:'p'};
const _finish=finish;finish=function(m,all,wrong,note){const bad=new Set(wrong.map(i=>i.id));if(GK[m]){LES.mark(all.map(i=>[i.id,GK[m],!bad.has(i.id)]),all);if(all.length)PLOG.add(m,all.map(i=>i.u.key),all.length,Math.round((all.length-bad.size)/all.length*100),[...bad],Math.min(all.length*60,(Date.now()-gt0)/1000))}_finish(m,all,wrong,note)};
const _result=result;result=function(Q,corr,ans,t0,all,most){LES.mark(Q.filter(q=>EK[q.t]).map(q=>[q.it.id,EK[q.t],!!corr(q)]),Q.map(q=>q.it));_result(Q,corr,ans,t0,all,most);if(stu&&!retake)EXAMS.done(Q,corr)};
history_=()=>{page('review');const c=$('#exc');c&&c.scrollIntoView({behavior:'smooth',block:'start'})};

/* 分頁：書架、任務、複習 */
let pg='shelf',first=true;
function page(p){pg=p;CLOUD.page=p;app.dataset.pg=p;$$('.stv [data-pg]').forEach(b=>b.setAttribute('aria-current',b.dataset.pg===p?'page':'false'));const n=taskRows().filter(x=>x.status!=='done').length,m=dueNow().length,A=$('#btask i'),B=$('#bme i');if(A)A.textContent=n||'';if(B)B.textContent=m||'';const el=$('#pg');if(!el)return;el.hidden=p==='shelf';el.innerHTML='';if(p==='tasks')taskPage(el);if(p==='review')myLearning(el);if(p==='grammar')GRAM.student(el)}
function taskPage(d){if(!runs){d.innerHTML='<div class="stcard"><p class="note">讀取中…</p></div>';return}const L=taskRows(),[a,late,k]=tbar(),H=runs.history||[],open=L.filter(x=>!x.late).length;
 d.innerHTML=`<section class="stcard"><h2>今天的任務</h2>${open?`<div class="tkl">${a}</div>`:'<p>現在沒有任務。老師派任務後，會出現在這裡。</p><button class="btn go" data-shelf>去書架自己練</button>'}</section>${k?`<section class="stcard"><h2>逾期，要補做（${k}）</h2><div class="tkl">${late}</div></section>`:''}${H.length?`<section class="stcard"><h2>做完的任務</h2><ul class="mga">${H.map(x=>`<li><b>${esc(lesName(x.run))}</b><small>${x.run.date.slice(5).replace('-','/')}</small><span>${role(x.run)}・第一次就答對 ${x.progress.firstTryRate}%</span></li>`).join('')}</ul></section>`:''}`;
 bindTasks(d);const s=$('[data-shelf]',d);if(s)s.onclick=()=>page('shelf')}
const wl=(L,f)=>`<ul class="lw">${L.map(i=>`<li><span class="w">${esc(i.t)}</span>${f(i)}</li>`).join('')}</ul>`;
function myLearning(d){const R=BHP.review,G=R.grad.filter(i=>ITEM[i]).map(LES.last),K=R.stuck.filter(i=>ITEM[i]).map(LES.last),go=R.going.filter(x=>ITEM[x.w]).sort((a,b)=>a.left-b.left),all=Object.values(ITEM).filter(i=>BHP.unitOpen(i.u.key)&&!LES.fresh(i.id)),bad=all.filter(i=>LES.weak(i.id).length),bk=BHP.review.book.filter(i=>ITEM[i]).map(LES.last),due=dueNow();
 d.innerHTML=`<section class="stcard"><h2>今天複習${due.length?` ${due.length} 個字`:''}</h2>${due.length?`<p>${esc(due.slice(0,20).map(i=>ITEM[i].t).join('、'))}</p><button class="btn go" id="revs">開始複習</button>`:'<p class="msg ok">今天沒有要複習的字。</p>'}${R.later?`<p class="note">還有 ${R.later} 個字，明天再複習，今天不用做完。</p>`:''}</section>
 <section class="stcard"><h2>單字畢業</h2><div class="sums"><span class="s-p"><b>${go.length}</b>複習中</span><span class="s-d"><b>${G.length}</b>畢業了</span>${K.length?`<span class="s-c"><b>${K.length}</b>先停下來</span>`:''}</div><p class="note">照日期複習，答對 6 次就畢業，大約兩個月，之後不會再出現。畢業後又在任務或考試答錯，才會回來。</p>
 ${go.length?`<h3>複習中</h3><ul class="lw bkl">${go.slice(0,60).map(x=>`<li><span class="w">${esc(ITEM[x.w].t)}</span><small>再答對 ${x.left} 次畢業・${x.next.slice(5).replace('-','/')}</small></li>`).join('')}</ul>`:''}${G.length?`<h3>畢業了</h3>${wl(G.slice(0,120),()=>'')}`:''}
 ${K.length?`<h3>一直學不會，先停下來</h3><p class="note">錯了 5 天，先不再出現。請老師教一次，再重新開始。</p><ul class="lw bkl">${K.map(i=>`<li><span class="w">${esc(i.t)}</span><button class="btn sm" data-rs="${i.id}" aria-label="重新開始 ${esc(i.t)}">重新開始</button></li>`).join('')}</ul>`:''}</section>
 <section class="stcard"><h2>複習本（${bk.length}）</h2>${bk.length?`<ul class="lw bkl">${bk.map(i=>`<li><span class="w">${esc(i.t)}</span>${LES.dots(i.id)}<button class="btn sm" data-ub="${i.id}" aria-label="拿掉 ${esc(i.t)}">拿掉</button></li>`).join('')}</ul><button class="btn go" id="bks">練複習本</button>`:'<p class="note">在書架點任何單字，按「加入複習本」，就會放在這裡。</p>'}</section>
 <section class="stcard"><h2>要加強的字（${bad.length}）</h2>${bad.length?`${wl(bad.slice(0,40),i=>LES.dots(i.id))}<button class="btn go" id="fixs">練這些字</button><p class="note">弱在哪一項，就練哪一項。每次最多 8 個字。</p>`:'<p class="msg ok">目前沒有要加強的字。</p>'}<h3>練過的字（${all.length}）</h3>${all.length?wl(all.slice(0,120),i=>LES.dots(i.id)):'<p class="note">還沒開始。</p>'}<p class="note"><span class="sk4"><i class="k2">會了</i><i class="k1">要加強</i><i class="k0">還沒練</i></span></p></section>${EXAMS.card()}`;
 const on=(q,f)=>{const b=$(q,d);if(b)b.onclick=f};on('#revs',()=>LES.review(due));on('#bks',()=>LES.mix(bk));on('#fixs',()=>LES.fix(null,bad.slice(0,8).map(i=>i.id),Object.fromEntries(bad.map(i=>[i.id,LES.last(i.id).u.key]))));
 $$('[data-ub]',d).forEach(b=>b.onclick=()=>setBook(b.dataset.ub,false).then(()=>page('review')));$$('[data-rs]',d).forEach(b=>b.onclick=()=>BHP.data.restartWord(BHP.clsId,b.dataset.rs).then(load))}
function myPoints(){const m=RW.mine,L=Object.entries(m.lessons).filter(([l,r])=>UKEY[l]&&(r.enabled||r.conds.some(c=>c.status!=='open'))).sort((a,b)=>UNITS.indexOf(UKEY[a[0]])-UNITS.indexOf(UKEY[b[0]]));
 dialog(`<div class="row"><h2 style="flex:1">我的點數</h2><button class="btn go sm" data-close>關閉</button></div><div class="ptsum"><span><b>${m.confirmed}</b>已得到</span><span><b>${m.pending}</b>等老師確認</span></div><h3>班級排名</h3><div class="seg2" role="group" aria-label="排名範圍"><button data-rk="week" aria-pressed="true">這個星期</button><button data-rk="all" aria-pressed="false">全部</button></div><div id="rkl" role="status"></div>${L.map(([l,r])=>`<h3>${esc(UKEY[l].name)}</h3><ul class="ptl">${r.conds.map(c=>`<li class="p-${c.status}"><b>${RW.NAME[c.id]}</b><em>${c.points} 點・${RW.ST[c.status]}</em></li>`).join('')}</ul>`).join('')}<p class="note">老師確認後才會算進總點數和排名。</p>`);rankIn('week')}
async function rankIn(m){const d=$('.dlg'),el=$('#rkl',d);$$('[data-rk]',d).forEach(b=>{b.setAttribute('aria-pressed',b.dataset.rk===m);b.onclick=()=>rankIn(b.dataset.rk)});let h;try{const L=await BHP.data.rewards.rank(BHP.clsId,m),my=L.find(r=>r.isMe);h=`${my&&!my.pts?`<p class="note">你${m==='week'?'這個星期':''}還沒有點數。完成有點數的課，老師確認後就會上榜。</p>`:''}${L.some(r=>r.pts)?`<ol class="rkl">${L.filter(r=>r.pts).map(r=>`<li class="${r.isMe?'me':''}"><i>${r.pos}</i><b>${esc(r.name)}${r.isMe?'（我）':''}</b><em>${r.pts} 點</em></li>`).join('')}</ol><p class="note">列出前 10 名和你自己，同學的名字會遮住。</p>`:'<p>還沒有人上榜。</p>'}`}catch(e){h=`<p class="msg bad">${esc(e.message)}</p>`}if(el&&el.isConnected&&$(`[data-rk=${m}]`,d).getAttribute('aria-pressed')==='true')el.innerHTML=h}

/* 登入（示範帳號，沒有密碼） */
const group=(t,l)=>`<h2 class="lh">${t}</h2><div class="bhp-login">${l.map(a=>`<button class="mode" data-u="${a.id}" ${me&&me.id===a.id||a.role==='student'&&!a.classes.length?'disabled':''}><span class="ic bhp-av ${a.role}">${esc(a.name[0])}</span><span><b>${esc(a.name)}</b><small>${a.role==='admin'?'看全部班級':esc((a.classes||a.assignedClasses||[]).map(c=>BHP.CLASSES[c].name).join('、')||'還沒有班級')}</small></span></button>`).join('')}</div>`;
const login=()=>group('學生',BHP.ACCOUNTS.filter(a=>a.role==='student'))+group('老師',BHP.ACCOUNTS.filter(a=>a.role!=='student'))+(AUD_NOTE?`<p class="note">${esc(AUD_NOTE)}</p>`:'');
$('#cred').textContent=DATA.credit||'';
const bind=root=>$$('[data-u]',root).forEach(b=>b.onclick=()=>{BHP.LS.setItem('user',b.dataset.u);location.reload()});
BHP.switchUser=()=>BHP.formal?FORMAL.account(dialog,BHP.clsId):bind(dialog(`<div class="row"><h2 style="flex:1">切換帳號</h2><button class="btn sm" data-close>取消</button></div>${login()}`));

/* 示範資料：第 1 課設了點數，主教材和額外練習各一項，從昨天開始；幾位同學做完了，老師端才有東西可看。只在第一次開啟時建立。 */
async function seed(){if(BHP.LS.getItem('seed'))return;const D=BHP.data,now=Date.now(),y=BHD.addDays(day(),-1),keep=me&&me.id,L='PL-1-0',U=UKEY[L],[A,B]=BHP.texts(L),X=B.ids.filter(i=>!A.ids.includes(i)),T={t:[A,A.ids,Math.min(6,A.ids.length)],x:[B,X,Math.min(3,X.length)]},id=k=>k+'demo'+y.replace(/-/g,'');
 try{await D.demoRewardConfirm();await D.at(now-864e5,async()=>{D.signIn('t1');await D.rewards.saveLesson('c3a',L,{points:{main:10,extra:5,quiz:10},minAccuracy:80});for(const k in T){const[t,w,n]=T[k];await C.saveTask({id:id(k),classId:'c3a',audience:['*'],scope:{type:'words',courseId:U.b,unitIds:[t.key],wordIds:w},lessonId:L,dailyCount:n,activities:LES.acts(n,k==='x'?0:U.items.length-w.length),pass:{minAccuracy:80,needAllRequired:true},startDate:y,dueDate:BHD.addDays(y,k==='x'?0:4),requireCorrection:true,reward:true,repeat:'daily'})}});
  const put=async(t0,sec,date,s,k,rate,bad,fix)=>{const[,w,n]=T[k],rid=id(k)+'_'+date,W=BHD.dailyWords(w,n,BHD.dayIndex(y,date)),bi=bad.map(b=>W[b[0]]);D.signIn(s);await D.at(t0,()=>C.commitTaskProgress(rid,s,{type:'start'}));
   await D.at(t0+sec*1e3,async()=>{await C.commitTaskProgress(rid,s,{type:'complete',firstTryRate:rate,wrongIds:bi,completedActivities:LES.acts(n,k==='x'?0:U.items.length-w.length)});if(fix&&bi.length)await C.commitTaskProgress(rid,s,{type:'correct',ids:bi});
    await D.saveSkills('c3a',{opId:'seed-'+rid,marks:W.flatMap((id,j)=>BHD.SKILLS.map(q=>[id,q,!bad.some(b=>b[0]===j&&b[1]===q&&!fix)]))});if(fix||!bi.length)await D.rewards.claimTask('c3a',rid)})};
  const a=now-864e5;await put(a,400,y,'s1','t',94,[[1,'p']],true);await put(a,150,y,'s1','x',89,[[0,'h']],true);await put(a,420,y,'s2','t',78,[[1,'h'],[3,'p']],true);await put(a,9,y,'s2','x',100,[],false);await put(a,390,y,'s4','t',83,[[3,'h'],[2,'m']],false);await put(now-5e5,380,day(),'s2','t',83,[[0,'h'],[4,'h']],false);
  BHP.LS.setItem('seed',day())}
 catch(e){console.error('示範資料沒有建立：'+e.message)}finally{D.signIn(keep)}}
// 示範文法題組（自編），只建立一次
async function seedGram(){if(BHP.LS.getItem('seedg'))return;const D=BHP.data,keep=me&&me.id;try{D.signIn('t1');const s=await D.grammar.create({name:'示範：現在進行式',classId:'c3a',note:'現在正在做的事，用「be 動詞＋V-ing」。\nI am reading.　我正在看書。\nShe is reading.　她正在看書。\nThey are reading.　他們正在看書。\n看到 now、Look! 常常要用現在進行式。'});
 await D.grammar.addQuestions(s.id,BHD.parseGrammar(`1. Tom ___ a book now.
(A) read (B) is reading (C) reads (D) reading
答案：B
解析：now 是「現在」，用 is＋reading。
2. They ___ in the park now.
(A) are playing (B) is playing (C) playing (D) plays
答案：A
解析：They 配 are，再加 playing。
3. Look! The cat ___.
(A) run (B) running (C) is running (D) are running
答案：C
解析：The cat 是一隻，配 is。
4. I ___ my homework now.
(A) is doing (B) am doing (C) doing (D) does
答案：B
解析：I 配 am。
5. ___ you eating lunch now?
(A) Do (B) Is (C) Am (D) Are
答案：D
解析：問句把 be 動詞放到最前面，you 配 are。`),1);BHP.LS.setItem('seedg','1')}catch(e){console.error('示範文法沒有建立：'+e.message)}finally{D.signIn(keep)}}
BHP.boot=async()=>{if(!BHP.formal){await seed();await seedGram()}document.documentElement.classList.toggle('nostage',!stu);
 if(!me){scrollTo(0,0);app.innerHTML=`<header class="top"><div class="hl"><h1>百宏英文</h1></div><div class="bhp-hello">選一個示範帳號登入</div></header><main class="bhp-in">${login()}</main>`;bind(app);return}home()};
BHP.ready=BHP.boot();
})();
