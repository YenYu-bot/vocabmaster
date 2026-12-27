/* 三站整合樣板，第 3 段：登入、書架上的今日任務、首音＋字族、錯字本與訂正。任務和成績走 VocabMaster 資料契約（BHP.data）。 */
(()=>{
const me=BHP.me,C=BHP.data.contract;
const day=t=>BHD.twDate(t||Date.now());
const RK='bhu-rec-'+(me?me.id:'guest'),CK='bhu-fix-'+(me?me.id:'guest');
const rd=k=>{try{return JSON.parse(localStorage.getItem(k))||[]}catch(e){return[]}};
const wr=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const ITEM=Object.fromEntries(UNITS.flatMap(u=>u.items).map(i=>[i.id,i]));
const LABEL=k=>k==='adv'?'拼讀闖關':(MODES.find(x=>x[0]===k)||[k,k])[1];

MODES.push(['chunk','首音＋字族','選開頭的字母和後面那一塊']);
ICO.chunk='<rect x="2" y="7" width="7" height="10" rx="2"/><rect x="12" y="7" width="10" height="10" rx="2"/>';
KIND.chunk=(it,api)=>{
 const w=core(it.t),[o,r]=onset(w),U=it.u.items.map(x=>onset(core(x.t)));
 const oc=shuffle([o,...shuffle([...new Set(U.map(x=>x[0]).filter(x=>x&&x!==o))]).slice(0,3)]),rc=shuffle([r,...shuffle([...new Set(U.map(x=>x[1]).filter(x=>x!==r))]).slice(0,2)]);
 let po=null,pr=null,tries=0;
 $('#bd').innerHTML=`${picQ(it)}<p class="ask">開頭是哪個字母？後面是哪一塊？</p>
  <div class="tiles ansline chunkline"><span class="tile slot" id="so">?</span><span class="plus" aria-hidden="true">+</span><span class="tile slot" id="sr">?</span></div>
  <p class="clab">開頭</p><div class="tiles" id="co">${oc.map((x,j)=>`<button class="tile" data-co="${j}" aria-pressed="false">${esc(x)}</button>`).join('')}</div>
  <p class="clab">後面那一塊</p><div class="tiles" id="cr">${rc.map((x,j)=>`<button class="tile wide" data-cr="${j}" aria-pressed="false">-${esc(x)}</button>`).join('')}</div>${listenBtn}`;
 bindHear(it);say(it.t);
 const draw=()=>{$('#so').textContent=po??'?';$('#sr').textContent=pr??'?';$('#so').classList.toggle('on',po!=null);$('#sr').classList.toggle('on',pr!=null);
  $$('[data-co]').forEach(b=>b.setAttribute('aria-pressed',oc[b.dataset.co]===po));$$('[data-cr]').forEach(b=>b.setAttribute('aria-pressed',rc[b.dataset.cr]===pr))};
 const chk=()=>{if(po==null||pr==null)return api.hint('開頭和後面那一塊都要選。');
  if(po===o&&pr===r)return api.done(true);api.miss();if(++tries>1)return api.done(false);
  api.hint(po!==o?'開頭的字母不對，再看一次圖。':'後面那一塊不對，再看一次圖。');if(po!==o)po=null;else pr=null;draw()};
 const pick=()=>{draw();const h=$('#hint');h&&h.remove();if(po!=null&&pr!=null)chk()};
 $$('[data-co]').forEach(b=>b.onclick=()=>{po=oc[b.dataset.co];pick()});$$('[data-cr]').forEach(b=>b.onclick=()=>{pr=rc[b.dataset.cr];pick()});
 return{extra:[['清除',()=>{po=pr=null;draw()}]],check:chk,key(e){const k=e.key.toLowerCase();if(oc.includes(k)){po=k;pick()}},
  show(){$('#bd').innerHTML=`${picBox(it,'s')}<div class="big w"><span class="sy1">${esc(o)}</span><span class="sy2">${esc(r)}</span></div>`}}};
/* 聽音選圖的選項：優先挑只差一個音的字 */
BHP.pairs=(it,all)=>{const w=norm(core(it.t)),[o,r]=onset(w);
 const score=x=>{const v=norm(core(x.t)),[o2,r2]=onset(v);return v.length===w.length&&[...v].filter((c,i)=>c!==w[i]).length===1?3:(r2===r||o2===o)?2:0};
 const seen=new Set(),cand=[...it.u.items,...all].filter(x=>x.img>=0&&!clash(x,it)&&!seen.has(x.t)&&seen.add(x.t)),out=[];
 for(const x of shuffle(cand).sort((a,b)=>score(b)-score(a))){if(out.length>2)break;if(!out.some(y=>clash(x,y)))out.push(x)}
 return shuffle([it,...out])};

/* 這台裝置上的練習紀錄、錯字本 */
const rec=BHP.record=r=>{const a=rd(RK);a.unshift({...r,at:Date.now(),day:day()});wr(RK,a.slice(0,300))};
const wrongBook=()=>{const fixed=new Set(rd(CK)),m=new Map();for(const r of rd(RK).slice().reverse())for(const id of r.wrong||[])if(ITEM[id]&&!fixed.has(id+'@'+r.at))m.set(id,r.at);return[...m].map(([id,at])=>({id,at}))};
const markFixed=(all,wrong)=>{const bad=new Set(wrong.map(i=>i.id)),add=wrongBook().filter(w=>all.some(i=>i.id===w.id)&&!bad.has(w.id)).map(w=>w.id+'@'+w.at);if(add.length)wr(CK,[...rd(CK),...add]);return add.length};

let fixing=null; // 正在訂正的任務實例
BHP.fix=(rid,items)=>{fixing=rid?{rid}:null;start(BHP.audio?'dict':'spell',items)};
const _finish=finish;
finish=function(m,all,wrong,note){
 if(ADV.finished(m,all,wrong))return;
 const f=fixing;fixing=null;
 const fixed=markFixed(all,wrong);
 rec({kind:f?'fix':'practice',m,n:all.length,wrong:wrong.map(i=>i.id)});
 _finish(m,all,wrong,note);
 if(fixed)$('#bd').insertAdjacentHTML('beforeend',`<p class="msg ok">訂正了 ${fixed} 個之前錯過的字。</p>`);
 if(f){const ids=all.filter(i=>!wrong.includes(i)).map(i=>i.id);
  foot([['回書架',home],...(wrong.length?[[`再訂正 ${wrong.length} 個字`,()=>BHP.fix(f.rid,wrong),'go']]:[])]);
  const box=document.createElement('div');box.setAttribute('role','status');$('#bd').append(box);if(!ids.length)return;
  const send=()=>C.commitTaskProgress(f.rid,me.id,{type:'correct',ids}).then(x=>{box.innerHTML=x.progress&&x.progress.fullyDone?'<p class="msg ok">任務全部完成了！</p>':'<p class="note">訂正存好了，還有字要再訂正。</p>'})
   .catch(e=>{box.innerHTML=`<p class="msg bad">訂正還沒存好：${esc(e.message)}</p><button class="btn go">再存一次</button>`;$('button',box).onclick=send});send()}};
const _result=result;
result=function(Q,corr,ans,t0,all){const ok=Q.filter(corr).length;
 rec({kind:'exam',m:'exam',n:Q.length,score:Math.round(ok/Q.length*100),wrong:Q.filter(q=>!corr(q)).map(q=>q.it.id)});_result(Q,corr,ans,t0,all)};

/* 書架 */
let runs=null;
const names=run=>run.spec.activities.map(a=>ADV.NAME(a.id)).join('、');
const taskRows=()=>{if(!runs)return[];return[...runs.overdue.map(x=>({...x,late:true})),...runs.runs]};
const bar=()=>{if(!runs)return'<div class="bhp-task none"><b>今日任務</b><span>讀取中…</span></div>';
 const L=taskRows();if(!L.length)return'<div class="bhp-task none"><b>今日任務</b><span>老師還沒有派任務，可以自己選課練習。</span></div>';
 return L.map((x,i)=>{const s=x.run.spec,left=x.progress?(x.progress.wrongIds||[]).filter(w=>!(x.progress.corrected||[]).includes(w)).length:0;
  const t=x.status==='done'?`完成了，第一次就答對 ${x.progress.firstTryRate}%`:x.status==='needsCorrection'?`還有 ${left} 個字要訂正，按這裡開始`:x.status==='inProgress'?'做到一半，按這裡接著做':`${s.wordIds.length} 個字：${names(x.run)}`;
  return `<button class="bhp-task ${x.status==='done'?'done':x.late?'late':''}" data-task="${i}" ${x.status==='done'?'disabled':''}><b>${x.late?`逾期補做（${x.run.date.slice(5).replace('-','/')}）`:'今日任務'}：${esc(UKEY[s.scope.unitIds[0]].name)}</b><span>${t}</span></button>`}).join('')};
const drawBar=()=>{const b=$('#tasks');if(!b)return;b.innerHTML=bar();$$('[data-task]',b).forEach(x=>x.onclick=()=>{const r=taskRows()[x.dataset.task];
 if(r.status==='needsCorrection')BHP.fix(r.run.id,r.progress.wrongIds.filter(w=>!(r.progress.corrected||[]).includes(w)).map(i=>ITEM[i]));else ADV.task(r.run)})};
const loadRuns=()=>C.myTaskRuns(me.id,BHP.clsId).then(r=>{runs=r;drawBar()}).catch(e=>{const b=$('#tasks');if(b)b.innerHTML=`<div class="bhp-task late"><b>任務讀不到</b><span>${esc(e.message)}</span></div>`});
const _home=home;
home=function(){ADV.reset();fixing=null;if(me&&me.role!=='student')return STAFF.home();_home();if(!me)return;
 const wb=wrongBook().length;
 $('#help').insertAdjacentHTML('afterend',`<button class="btn sm" id="bme">我的學習${wb?`<i class="bhp-n">${wb}</i>`:''}</button><button class="btn sm bhp-who" id="bwho" aria-label="切換帳號，目前是 ${esc(me.name)}">${esc(me.name)}・${esc(BHP.cls.name)}</button>`);
 $('.hl').insertAdjacentHTML('afterend','<div id="tasks" class="tasks"></div>');$('#bwho').onclick=BHP.switchUser;$('#bme').onclick=myLearning;drawBar();loadRuns()};
BHP.advCard=no=>`<button class="advgo" id="advgo" ${no||BHP.closed('hear')?'disabled':''}><span class="ads">${ADV.STEPS.slice(1).map(s=>ico(s[0])).join('')}</span><b>拼讀闖關</b><small>${BHP.closed('hear')||(no?'先勾選單元':'圖卡加五關，每次最多練 8 個字')}</small></button>`;
addEventListener('click',e=>{if(!e.target.closest||!e.target.closest('#app'))return;
 if(e.target.closest('#advgo'))return ADV.free(pool());
 const s=e.target.closest('[data-src]');if(!s||!BHP.cls)return;const b=s.dataset.src;
 for(const u of UNITS.filter(u=>u.b===curBook&&BHP.unitOpen(u.key))){setUnit(u.key,true);if(b){u.items.forEach(i=>{if(!i.from.some(f=>f[0]===b))off.add(i.id)});if(u.items.every(i=>off.has(i.id)))setUnit(u.key,false)}}
 save();drawBooks();drawUnits();drawSide();$$('[data-src]').forEach(x=>x.setAttribute('aria-pressed',x.dataset.src===b))});

function myLearning(){const R=rd(RK).slice(0,30),wb=wrongBook();
 const row=r=>{const t=new Date(r.at);return `<tr><td>${t.getMonth()+1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2,'0')}</td><td>${esc(r.kind==='exam'?'考試':r.kind==='task'?'今日任務':r.kind==='fix'?'訂正':LABEL(r.m))}</td><td>${r.kind==='exam'?`${r.score} 分`:r.rate!=null?r.rate+'%':`${r.n-r.wrong.length} / ${r.n}`}</td><td>${esc(r.wrong.map(id=>ITEM[id]?ITEM[id].t:'').filter(Boolean).join('、')||'全對')}</td></tr>`};
 const d=dialog(`<div class="row"><h2 style="flex:1">我的學習</h2><button class="btn go sm" data-close>關閉</button></div>
 <h3>錯字本（${wb.length}）</h3>${wb.length?`<div class="wrow">${wb.map(w=>`<span class="w">${esc(ITEM[w.id].t)}</span>`).join('')}</div><div class="row"><button class="btn go" id="fixs">練習這些字</button></div>`:'<p class="msg ok">目前沒有要訂正的字。</p>'}
 <h3>最近紀錄</h3>${R.length?`<div class="tw"><table><tr><th>時間</th><th>活動</th><th>第一次就答對</th><th>錯的字</th></tr>${R.map(row).join('')}</table></div>`:'<p class="note">還沒有紀錄。</p>'}`);
 const s=$('#fixs',d);if(s)s.onclick=()=>{d.close();BHP.fix(null,wb.map(w=>ITEM[w.id]))}}

/* 登入（示範帳號，沒有密碼） */
const group=(t,l)=>`<h2 class="lh">${t}</h2><div class="bhp-login">${l.map(a=>`<button class="mode" data-u="${a.id}" ${me&&me.id===a.id?'disabled':''}><span class="ic bhp-av ${a.role}">${esc(a.name[0])}</span><span><b>${esc(a.name)}</b><small>${a.role==='admin'?'看全部班級':esc((a.classes||a.assignedClasses).map(c=>BHP.CLASSES[c].name).join('、'))}</small></span></button>`).join('')}</div>`;
const login=()=>group('學生',BHP.ACCOUNTS.filter(a=>a.role==='student'))+group('老師',BHP.ACCOUNTS.filter(a=>a.role!=='student'))+(AUD_NOTE?`<p class="note">${esc(AUD_NOTE)}</p>`:'');
const bind=root=>$$('[data-u]',root).forEach(b=>b.onclick=()=>{try{localStorage.setItem('bhu-user',b.dataset.u)}catch(e){}location.reload()});
BHP.switchUser=()=>bind(dialog(`<div class="row"><h2 style="flex:1">切換帳號</h2><button class="btn sm" data-close>取消</button></div>${login()}`));

/* 示範資料：昨天和今天各一份任務，兩位同學已經做完，老師端才有東西可看。只在第一次開啟時建立。 */
async function seed(){if(localStorage.getItem('bhu-seed'))return;const D=BHP.data,now=Date.now(),keep=me&&me.id,u=UNITS.find(x=>x.key==='PL-1-0'),ord=u.items.slice().sort((a,b)=>a.n-b.n);
 try{const y=BHD.addDays(day(),-1),id='demo-'+y,n=8,d=ADV.DEF(n);
  await D.at(now-86400e3,async()=>{D.signIn('t1');await C.saveTask({id,classId:'c3a',audience:['*'],scope:{type:'unit',courseId:'PL',unitIds:[u.key]},dailyCount:n,activities:ADV.STEPS.map(([k])=>({id:k,count:d[k]})),pass:{minAccuracy:80,needAllRequired:true},startDate:y,dueDate:BHD.addDays(y,4),requireCorrection:true,reward:false,repeat:'daily'})});
  const acts=ADV.STEPS.map(([k])=>({id:k,count:d[k]})),done=async(at,date,s,rate,w,fix)=>D.at(at,async()=>{D.signIn(s);const rid=id+'_'+date,W=BHD.dailyWords(ord.map(i=>i.id),n,BHD.dayIndex(y,date));const bad=w.map(j=>W[j]);await C.commitTaskProgress(rid,s,{type:'complete',firstTryRate:rate,wrongIds:bad,completedActivities:acts});if(fix)await C.commitTaskProgress(rid,s,{type:'correct',ids:bad})});
  await done(now-86400e3,y,'s1',92,[1],true);await done(now-86400e3,y,'s2',75,[1,3,6],true);await done(now-86400e3,y,'s4',88,[3],false);await done(now,day(),'s2',83,[0,5],false);
  localStorage.setItem('bhu-seed',day())}
 catch(e){console.error('示範資料沒有建立：'+e.message)}finally{D.signIn(keep)}}

BHP.boot=async()=>{await seed();
 document.documentElement.classList.toggle('nostage',!me||me.role!=='student');
 if(!me){scrollTo(0,0);app.innerHTML=`<header class="top"><div class="hl"><h1>百宏英文</h1></div><div class="bhp-hello">選一個示範帳號登入</div></header><main class="bhp-in">${login()}</main>`;bind(app);return}
 home()};
BHP.ready=BHP.boot();
})();
