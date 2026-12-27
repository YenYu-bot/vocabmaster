/* 三站整合，第 4 段：登入、今日任務、每本教材的字表、我的學習、示範資料。任務和學習狀況都走 VocabMaster 資料契約（BHP.data）。 */
(()=>{
const me=BHP.me,C=BHP.data.contract,day=t=>BHD.twDate(t||Date.now()),{ITEM,SK}=LES;
/* 學生現在看的教材：字照那本教材的順序排 */
const lesson='PL-1-0',TX=BHP.texts(lesson),U=UKEY[lesson];let cur=store.get('text',TX[0].key);if(!BHP.TEXT[cur])cur=TX[0].key;
BHP.curText=()=>BHP.TEXT[cur];
const pick=ids=>{const on=new Set(ids);sel.add(lesson);U.items.forEach(i=>on.has(i.id)?off.delete(i.id):off.add(i.id));if(!ids.length)sel.delete(lesson);save()};
const chosen=()=>sel.has(lesson)?BHP.curText().ids.filter(i=>!off.has(i)):[];
const useText=k=>{cur=k;store.set('text',k);pick(BHP.TEXT[k].ids)};
if(me&&me.role==='student'&&!chosen().length)useText(cur);
pool=function(){return chosen().map(i=>ITEM[i])};
const role=r=>BHD.taskRole(r.taskId||r.id)==='extra'?'額外練習':'主教材';

/* 任務 */
let runs=null;
const taskRows=()=>!runs?[]:[...runs.overdue.map(x=>({...x,late:true})),...runs.runs].sort((a,b)=>!!b.late-!!a.late||a.run.date.localeCompare(b.run.date)||(role(a.run)==='額外練習')-(role(b.run)==='額外練習'));
const textNames=s=>s.unitIds.map(k=>BHP.TEXT[k]?BHP.TEXT[k].full:k).join('、');
const bar=()=>{if(!runs)return'<div class="bhp-task none"><b>今日任務</b><span>讀取中…</span></div>';const L=taskRows();if(!L.length)return'<div class="bhp-task none"><b>今日任務</b><span>老師還沒有派任務，可以自己選教材練習。</span></div>';
 return L.map((x,i)=>{const s=x.run.spec,p=x.progress,left=p?(p.wrongIds||[]).filter(w=>!(p.corrected||[]).includes(w)).length:0;
  const t=x.status==='done'?`完成了，第一次就答對 ${p.firstTryRate}%`:x.status==='needsCorrection'?`還有 ${left} 個字要訂正，按這裡開始`:x.status==='inProgress'?'做到一半，按這裡接著做':`${s.wordIds.length} 個字：${s.wordIds.map(w=>ITEM[w]?ITEM[w].t:'').join('、')}`;
  return `<button class="bhp-task ${x.status==='done'?'done':x.late?'late':''} ${role(x.run)==='主教材'?'':'extra'}" data-task="${i}" ${x.status==='done'?'disabled':''}><b><i class="rl">${role(x.run)}</i>${x.late?`逾期補做 ${x.run.date.slice(5).replace('-','/')}　`:''}${esc(textNames(s.scope))}</b><span>${esc(t)}</span></button>`}).join('')};
const drawBar=()=>{const b=$('#tasks');if(!b)return;b.innerHTML=bar();$$('[data-task]',b).forEach(x=>x.onclick=()=>{const r=taskRows()[x.dataset.task];if(r.status==='needsCorrection')LES.fix(r.run.id,r.progress.wrongIds.filter(w=>!(r.progress.corrected||[]).includes(w)));else LES.task(r.run,role(r.run))})};
const load=()=>Promise.all([C.myTaskRuns(me.id,BHP.clsId),BHP.data.mySkills(BHP.clsId)]).then(([r,k])=>{runs=r;BHP.skills=k;if($('#tasks')){drawBar();drawUnits()}}).catch(e=>{const b=$('#tasks');if(b)b.innerHTML=`<div class="bhp-task late"><b>任務讀不到</b><span>${esc(e.message)}</span></div>`});

/* 書架 */
const _home=home;
home=function(){if(me&&me.role!=='student')return STAFF.home();_home();if(!me)return;
 $('#help').insertAdjacentHTML('afterend',`<button class="btn sm" id="bme">我的學習</button><button class="btn sm bhp-who" id="bwho" aria-label="切換帳號，目前是 ${esc(me.name)}">${esc(me.name)}・${esc(BHP.cls.name)}</button>`);
 $('.hl').insertAdjacentHTML('afterend','<div id="tasks" class="tasks"></div>');$('#bwho').onclick=BHP.switchUser;$('#bme').onclick=myLearning;drawBar();load()};
/* 一課的字表：每本教材一頁，照那本的組別和順序 */
BHP.lessonView=b=>{if(b!==U.b||!BHP.unitOpen(lesson))return false;const t=BHP.curText(),on=new Set(chosen());let n=0;
 $('#ulist').innerHTML=`<div class="bkhead"><h2>${esc(U.name)}</h2></div><div class="txs" role="tablist" aria-label="教材">${TX.map(x=>`<button role="tab" data-tx="${x.key}" aria-selected="${x.key===cur}" style="--c:${x.color}"><b>${esc(x.name)}</b><small>${esc(x.loc)}・${x.ids.length} 字</small></button>`).join('')}</div>
 <div class="txb" style="--c:${t.color}"><p class="note">照《${esc(t.name)}》${esc(t.loc)}的順序排列。點單字可以看圖、聽發音。</p>${t.groups.map(([l,ws],j)=>`<section class="tg"><label><input type="checkbox" data-tg="${j}" ${ws.every(w=>on.has(w))?'checked':''}><b>${esc(l)}</b><small>${ws.length} 字</small></label><div class="tws">${ws.map(w=>{const i=ITEM[w];return `<button class="tw1 ${on.has(w)?'':'offw'}" data-w="${w}"><em>${++n}</em><span class="w">${esc(i.t)}</span>${LES.dots(w)}${other(i,t.id)}</button>`}).join('')}</div></section>`).join('')}${t.pending&&t.pending.length?`<p class="note">這本還有 ${esc(t.pending.join('、'))}，沒有錄音，補好才會放進來。</p>`:''}</div>`;
 $$('[data-tx]').forEach(x=>x.onclick=()=>{useText(x.dataset.tx);drawUnits();drawSide()});
 $$('[data-tg]').forEach(x=>x.onchange=()=>{const g=new Set(t.groups[x.dataset.tg][1]),now=new Set(chosen());pick(t.ids.filter(i=>g.has(i)?x.checked:now.has(i)));drawUnits();drawSide()});
 $$('[data-w]',$('#ulist')).forEach(x=>x.onclick=()=>card(ITEM[x.dataset.w]));return true};
const other=(i,id)=>`<span class="oth">${i.from.filter(f=>f[0]!==id).map(f=>{const t=TX.find(x=>x.id===f[0]);return `<i style="--c:${t.color}">${esc(t.code)}</i>`}).join('')}</span>`;
function card(i){say(i.t);const d=dialog(`<div class="wcard">${LES.reveal(i)}${LES.dots(i.id)}<div class="row"><button class="btn" data-say2>聽發音</button><button class="btn go" data-close>關閉</button></div></div>`);$('[data-say2]',d).onclick=()=>say(i.t)}
/* 右邊：學、單項加強、遊戲 */
const GAMES=['memory','rain','guess'];
BHP.pane=(pn,no)=>{const w=$('#words');if(w)w.remove();const m=(a,k,t,d,i)=>`<button class="mode" ${a}="${k}" ${no?'disabled':''}>${ico(i)}<span><b>${t}</b><small>${d}</small></span></button>`;
 pn.innerHTML=`<button class="advgo" id="learn" ${no?'disabled':''}><b>開始學</b><small>${no?'先選要學的字':'看規則、拼單字、換音變新字，再聽、讀、寫。每次最多 8 個字'}</small></button>
 <div class="modes"><h3>只練一項</h3>${LES.ONE.map(([k,t,d,i])=>m('data-one',k,t,d,i)).join('')}<h3>複習遊戲</h3><div class="games">${MODES.filter(x=>GAMES.includes(x[0])).map(([k,t,d])=>m('data-m',k,t,d,k)).join('')}</div></div>
 <div class="row"><label class="ck">發音速度 <select id="or">${[[.6,'慢'],[.85,'中'],[1.05,'快']].map(v=>`<option value="${v[0]}" ${v[0]==opt.rate?'selected':''}>${v[1]}</option>`).join('')}</select></label></div>`;
 $('#or').onchange=e=>{opt.rate=+e.target.value;save()};$('#learn').onclick=()=>LES.free(pool());$$('[data-one]',pn).forEach(x=>x.onclick=()=>LES.one(x.dataset.one,pool()));$$('[data-m]',pn).forEach(x=>x.onclick=()=>start(x.dataset.m,pool()))};
/* 遊戲、考試的對錯記在同一份 */
const GK={memory:'m',rain:'p',guess:'p',spell:'p'},EK={choose:'r',listen:'h',mean:'m',spell:'p'};
const _finish=finish;finish=function(m,all,wrong,note){const bad=new Set(wrong.map(i=>i.id));if(GK[m])LES.mark(all.map(i=>[i.id,GK[m],!bad.has(i.id)]));_finish(m,all,wrong,note)};
const _result=result;result=function(Q,corr,ans,t0,all){LES.mark(Q.filter(q=>EK[q.t]).map(q=>[q.it.id,EK[q.t],!!corr(q)]));_result(Q,corr,ans,t0,all)};

function myLearning(){const done=U.items.filter(i=>!LES.fresh(i.id)),bad=done.filter(i=>LES.weak(i.id).length);
 const d=dialog(`<div class="row"><h2 style="flex:1">我的學習</h2><button class="btn go sm" data-close>關閉</button></div>
 <h3>要加強的字（${bad.length}）</h3>${bad.length?`<ul class="lw">${bad.map(i=>`<li><span class="w">${esc(i.t)}</span>${LES.dots(i.id)}</li>`).join('')}</ul><button class="btn go" id="fixs">練這些字</button><p class="note">弱在哪一項，就練哪一項。</p>`:'<p class="msg ok">目前沒有要加強的字。</p>'}
 <h3>練過的字（${done.length} / ${U.items.length}）</h3><ul class="lw">${done.map(i=>`<li><span class="w">${esc(i.t)}</span>${LES.dots(i.id)}</li>`).join('')||'<li>還沒開始。</li>'}</ul><p class="note"><span class="sk4"><i class="k2">會了</i><i class="k1">要加強</i><i class="k0">還沒練</i></span></p>`);
 const s=$('#fixs',d);if(s)s.onclick=()=>{d.close();LES.fix(null,bad.slice(0,8).map(i=>i.id))}}

/* 登入（示範帳號，沒有密碼） */
const group=(t,l)=>`<h2 class="lh">${t}</h2><div class="bhp-login">${l.map(a=>`<button class="mode" data-u="${a.id}" ${me&&me.id===a.id?'disabled':''}><span class="ic bhp-av ${a.role}">${esc(a.name[0])}</span><span><b>${esc(a.name)}</b><small>${a.role==='admin'?'看全部班級':esc((a.classes||a.assignedClasses).map(c=>BHP.CLASSES[c].name).join('、'))}</small></span></button>`).join('')}</div>`;
const login=()=>group('學生',BHP.ACCOUNTS.filter(a=>a.role==='student'))+group('老師',BHP.ACCOUNTS.filter(a=>a.role!=='student'))+(AUD_NOTE?`<p class="note">${esc(AUD_NOTE)}</p>`:'');
const bind=root=>$$('[data-u]',root).forEach(b=>b.onclick=()=>{BHP.LS.setItem('user',b.dataset.u);location.reload()});
BHP.switchUser=()=>bind(dialog(`<div class="row"><h2 style="flex:1">切換帳號</h2><button class="btn sm" data-close>取消</button></div>${login()}`));

/* 示範資料：主教材和額外練習各一項，從昨天開始；幾位同學做完了，老師端才有東西可看。只在第一次開啟時建立。 */
async function seed(){if(BHP.LS.getItem('seed'))return;const D=BHP.data,now=Date.now(),y=BHD.addDays(day(),-1),keep=me&&me.id,[A,B]=TX,X=B.ids.filter(i=>!A.ids.includes(i)),T={t:[A,A.ids,Math.min(6,A.ids.length)],x:[B,X,Math.min(3,X.length)]};
 try{await D.at(now-864e5,async()=>{D.signIn('t1');for(const k in T){const[t,w,n]=T[k];await C.saveTask({id:k+'demo'+y.replace(/-/g,''),classId:'c3a',audience:['*'],scope:{type:'words',courseId:U.b,unitIds:[t.key],wordIds:w},dailyCount:n,activities:LES.acts(n,k==='x'?0:U.items.length-w.length),pass:{minAccuracy:80,needAllRequired:true},startDate:y,dueDate:BHD.addDays(y,4),requireCorrection:true,reward:false,repeat:'daily'})}});
  const put=async(at,date,s,k,rate,bad,fix)=>D.at(at,async()=>{D.signIn(s);const[,w,n]=T[k],rid=k+'demo'+y.replace(/-/g,'')+'_'+date,W=BHD.dailyWords(w,n,BHD.dayIndex(y,date)),bi=bad.map(b=>W[b[0]]);
   await C.commitTaskProgress(rid,s,{type:'complete',firstTryRate:rate,wrongIds:bi,completedActivities:LES.acts(n,k==='x'?0:U.items.length-w.length)});if(fix&&bi.length)await C.commitTaskProgress(rid,s,{type:'correct',ids:bi});
   await D.saveSkills('c3a',{opId:'seed-'+rid,marks:W.flatMap((id,j)=>BHD.SKILLS.map(q=>[id,q,!bad.some(b=>b[0]===j&&b[1]===q&&!fix)]))})});
  const a=now-864e5;await put(a,y,'s1','t',94,[[1,'p']],true);await put(a,y,'s1','x',89,[[0,'h']],true);await put(a,y,'s2','t',78,[[1,'h'],[3,'p']],true);await put(a,y,'s4','t',83,[[3,'h'],[2,'m']],false);await put(now,day(),'s2','t',83,[[0,'h'],[4,'h']],false);
  BHP.LS.setItem('seed',day())}
 catch(e){console.error('示範資料沒有建立：'+e.message)}finally{D.signIn(keep)}}
BHP.boot=async()=>{await seed();document.documentElement.classList.toggle('nostage',!me||me.role!=='student');
 if(!me){scrollTo(0,0);app.innerHTML=`<header class="top"><div class="hl"><h1>百宏英文</h1></div><div class="bhp-hello">選一個示範帳號登入</div></header><main class="bhp-in">${login()}</main>`;bind(app);return}home()};
BHP.ready=BHP.boot();
})();
