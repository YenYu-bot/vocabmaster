/* 三站整合樣板，老師端：派任務、看成果。每一次讀寫都由資料契約檢查班級，畫面只列自己的班。 */
const STAFF=(()=>{
 const me=BHP.me,D=BHP.data,C=D.contract,ST={notStarted:['未開始','n'],inProgress:['進行中','p'],needsCorrection:['待訂正','c'],done:['完成','d'],overdue:['逾期','o']};
 const mine=D.myClasses(),ITEM=Object.fromEntries(UNITS.flatMap(u=>u.items).map(i=>[i.id,i]));
 let cls=store.get('cls',mine[0]);if(!mine.includes(cls))cls=mine[0];
 let tab='result';const today=()=>BHD.twDate(Date.now()),md=d=>d.slice(5).replace('-','/'),wk=d=>'日一二三四五六'[new Date(d+'T00:00:00Z').getUTCDay()];
 const fail=(el,e)=>{if(el&&el.isConnected)el.innerHTML=`<p class="msg bad">${esc(e.message)}</p>`};
 const ordered=u=>u.items.slice().sort((a,b)=>a.n-b.n);
 function home(){leave();scrollTo(0,0);document.documentElement.classList.add('nostage');app.innerHTML=`<header class="top st"><div class="hl"><h1>百宏英文　老師</h1><button class="btn sm bhp-who" id="bwho">${esc(me.name)}</button></div>
  <div class="sttabs"><div class="clsb" role="group" aria-label="班級">${mine.map(c=>`<button data-cls="${c}" aria-pressed="${c===cls}">${esc(BHP.CLASSES[c].name)}</button>`).join('')}</div>
  <div class="vw" role="tablist"><button role="tab" data-v="result" aria-selected="${tab==='result'}">看成果</button><button role="tab" data-v="assign" aria-selected="${tab==='assign'}">派任務</button></div></div></header><main class="stm" id="stm"><p class="note">讀取中…</p></main>`;
  $('#bwho').onclick=BHP.switchUser;$$('[data-cls]').forEach(b=>b.onclick=()=>{cls=b.dataset.cls;store.set('cls',cls);home()});$$('[data-v]').forEach(b=>b.onclick=()=>{tab=b.dataset.v;home()});
  const el=$('#stm');(tab==='assign'?assign(el):result_(el)).catch(e=>fail(el,e))}

 /* 看成果 */
 async function result_(el){const all=(await C.listClassTaskRuns(cls)).filter(r=>r.date<=today()&&!r.cancelled);if(!el.isConnected)return;
  if(!all.length){el.innerHTML='<div class="stcard"><h2>還沒有任務</h2><p>先派一項任務，學生做完就會出現在這裡。</p><button class="btn go" id="go">派任務</button></div>';$('#go').onclick=()=>{tab='assign';home()};return}
  const rows=Object.fromEntries(await Promise.all(all.slice(0,14).map(async r=>[r.id,await C.listRunProgress(r.id)])));if(!el.isConnected)return;
  const nm=Object.fromEntries(D.classStudents(cls).map(s=>[s.id,s.name]));let cur=all[0].id;
  const weak=new Map();for(const l of Object.values(rows))for(const r of l)for(const w of r.wrongIds)weak.set(w,(weak.get(w)||new Set()).add(r.studentId));
  const W=[...weak].filter(([w])=>ITEM[w]).sort((a,b)=>b[1].size-a[1].size).slice(0,8);
  const draw=()=>{const run=all.find(r=>r.id===cur),l=rows[cur],n=k=>l.filter(r=>r.status===k).length,u=UKEY[run.spec.scope.unitIds[0]],todo=l.filter(r=>r.status!=='done');
   el.innerHTML=`<section class="stcard"><div class="runs" role="group" aria-label="日期">${all.slice(0,14).map(r=>{const x=rows[r.id],d=x.filter(y=>y.status==='done').length;return `<button data-run="${r.id}" aria-pressed="${r.id===cur}"><b>${r.date===today()?'今天':md(r.date)+'（'+wk(r.date)+'）'}</b><small>${d} / ${x.length} 完成</small></button>`}).join('')}</div>
    <h2>${esc(u?u.name:'')}</h2><p class="note">${run.spec.wordIds.map(i=>ITEM[i]?ITEM[i].t:'').map(esc).join('、')}</p>
    <div class="sums">${['done','needsCorrection','inProgress','notStarted','overdue'].filter(k=>n(k)||k==='done').map(k=>`<span class="s-${ST[k][1]}"><b>${n(k)}</b>${ST[k][0]}</span>`).join('')}</div>
    <div class="tw"><table class="rtab"><tr><th>學生</th><th>狀態</th><th>第一次就答對</th><th>錯的字</th></tr>${l.map(r=>`<tr><td><b>${esc(nm[r.studentId]||r.studentId)}</b></td><td><span class="stp s-${ST[r.status][1]}">${ST[r.status][0]}</span>${r.late?'<small>補做</small>':''}</td><td>${r.firstTryRate==null?'—':`${r.firstTryRate}%${r.passed?'':'<small>未達標準</small>'}`}</td><td>${r.firstTryRate==null?'—':r.wrongIds.length?r.wrongIds.map(w=>`<span class="w ${r.corrected.includes(w)?'fx':''}">${esc(ITEM[w]?ITEM[w].t:w)}</span>`).join(' '):'全對'}</td></tr>`).join('')}</table></div>
    <p class="note">畫刪除線的字已經訂正。標準：第一次就答對 ${run.spec.pass.minAccuracy}%。</p>
    ${todo.length?`<div class="todo"><p><b>還沒完成：</b>${todo.map(r=>esc(nm[r.studentId]||r.studentId)).join('、')}</p><button class="btn sm" id="copy">複製名單</button></div>`:'<p class="msg ok">全班都完成了！</p>'}</section>
    <section class="stcard"><h2>全班最常錯的字</h2>${W.length?`<ul class="weak">${W.map(([w,s])=>`<li><span class="w">${esc(ITEM[w].t)}</span><span class="zh">${esc(ITEM[w].zh)}</span><b>${s.size} 人</b><small>${[...s].map(x=>esc(nm[x]||x)).join('、')}</small></li>`).join('')}</ul><button class="btn go" id="again">用這些字派任務</button>`:'<p class="note">目前沒有錯字。</p>'}</section>`;
   $$('[data-run]').forEach(b=>b.onclick=()=>{cur=b.dataset.run;draw()});
   const c=$('#copy');if(c)c.onclick=async()=>{const t=`${BHP.CLASSES[cls].name} ${md(run.date)} 英文任務還沒完成：${todo.map(r=>nm[r.studentId]).join('、')}`;try{await navigator.clipboard.writeText(t);c.textContent='複製好了'}catch(e){dialog(`<h2>請長按複製</h2><p>${esc(t)}</p><div class="row"><button class="btn go" data-close>關閉</button></div>`)}};
   const a=$('#again');if(a)a.onclick=()=>{preset=W.map(x=>x[0]);tab='assign';home()}};
  draw()}

 /* 派任務 */
 let preset=null,editing=null;
 async function assign(el){const [tasks,studs]=[await C.listTasks(cls),D.classStudents(cls)];if(!el.isConnected)return;
  const t0=today(),E=editing&&tasks.find(t=>t.id===editing);editing=null;
  const us=UNITS.filter(u=>BHP.CLASSES[cls].open.includes(u.key)),u=us[0],W=ordered(u);
  const F=E?{id:E.id,aud:E.audience.includes('*')?null:new Set(E.audience),words:new Set(E.scope.type==='words'?E.scope.wordIds:W.map(i=>i.id)),n:E.dailyCount,acts:new Map(E.activities.map(a=>[a.id,a.count])),start:E.startDate,due:E.dueDate,min:E.pass.minAccuracy,fix:E.requireCorrection,rep:E.repeat}
   :{id:null,aud:null,words:new Set(preset||W.filter(i=>i.from[0]&&i.from[0][0]===BHP.books(u)[0].id).map(i=>i.id)),n:0,acts:null,start:t0,due:BHD.addDays(t0,preset?0:4),min:80,fix:true,rep:preset?'once':'daily'};
  preset=null;if(!F.n)F.n=Math.min(8,F.words.size);const books=BHP.books(u);
  const list=()=>W.filter(i=>F.words.has(i.id)),cnt=()=>Math.min(F.n,list().length);
  const days=()=>F.rep==='once'?1:Math.max(1,BHD.dayIndex(F.start,F.due)+1);
  const cap=k=>k==='rescue'?ADV.rescueOf(u).length:cnt();
  const setActs=()=>{const d=ADV.DEF(cnt()),old=F.acts;F.acts=new Map(ADV.STEPS.map(([k])=>[k,old&&!old.has(k)?0:Math.min(d[k],cap(k))]))};
  if(!F.acts)setActs();else for(const[k]of ADV.STEPS)if(!F.acts.has(k))F.acts.set(k,0);
  el.innerHTML=`<form class="stcard" id="fm"><h2>${F.id?'修改任務':'派新任務'}</h2>${F.id?'<p class="note">今天和以前的任務不會變，從明天開始用新的設定。</p>':''}
   <fieldset><legend>派給誰</legend><label class="ck"><input type="radio" name="aud" value="all" ${F.aud?'':'checked'}>全班（${studs.length} 人）</label><label class="ck"><input type="radio" name="aud" value="some" ${F.aud?'checked':''}>選學生</label><div class="studs" id="studs" ${F.aud?'':'hidden'}>${studs.map(s=>`<label class="ck"><input type="checkbox" data-s="${s.id}" ${F.aud&&F.aud.has(s.id)?'checked':''}>${esc(s.name)}</label>`).join('')}</div></fieldset>
   <fieldset><legend>練哪些字：${esc(u.name)}</legend><div class="srcbar"><button type="button" class="btn sm" data-b="">全部（${W.length}）</button>${books.map(b=>`<button type="button" class="btn sm" data-b="${b.id}" style="--c:${b.color}"><i class="dot"></i>${esc(b.name)}（${b.n}）</button>`).join('')}</div><div class="pickw" id="pw"></div></fieldset>
   <fieldset><legend>日期</legend><label class="ck">重複 <select id="rep" ${F.id?'disabled':''}><option value="daily" ${F.rep==='daily'?'selected':''}>每天一份</option><option value="once" ${F.rep==='once'?'selected':''}>只派一次</option></select></label><label class="ck">開始 <input type="date" id="d1" value="${F.start}" min="${F.id?'':t0}" ${F.id&&F.start<=t0?'disabled':''}></label><label class="ck">截止 <input type="date" id="d2" value="${F.due}"></label><label class="ck"><span id="nl"></span> <input type="number" id="n" inputmode="numeric" min="1" max="30" value="${F.n}"> 個字</label></fieldset>
   <fieldset><legend>要完成的關卡</legend><div class="acts" id="acts"></div></fieldset>
   <fieldset><legend>標準</legend><label class="ck">第一次就答對 <select id="min">${[60,70,80,90,100].concat([60,70,80,90,100].includes(F.min)?[]:[F.min]).sort((a,b)=>a-b).map(v=>`<option ${v===F.min?'selected':''} value="${v}">${v}%</option>`).join('')}</select></label><label class="ck"><input type="checkbox" id="fix" ${F.fix?'checked':''}>錯的字要訂正完才算完成</label></fieldset>
   <div class="pv" id="pv"></div><div id="fmsg" role="status"></div><div class="row"><button class="btn go" id="sv">${F.id?'儲存修改':'派出任務'}</button>${F.id?'<button type="button" class="btn" id="cx">不改了</button>':''}</div></form>
   <section class="stcard"><h2>已經派的任務</h2>${tasks.length?tasks.sort((a,b)=>b.dueDate.localeCompare(a.dueDate)).map(t=>`<div class="tk ${t.dueDate<t0?'old':''}"><div><b>${esc(UKEY[t.scope.unitIds[0]].name)}</b><span>${t.repeat==='daily'?`${md(t.startDate)}～${md(t.dueDate)} 每天 ${t.dailyCount} 個字`:`${md(t.startDate)}～${md(t.dueDate)} 一次，${t.dailyCount} 個字`}・${t.audience.includes('*')?'全班':t.audience.length+' 人'}</span></div>${t.dueDate>=t0?`<button class="btn sm" data-ed="${t.id}">修改</button>${t.dueDate>t0&&t.repeat==='daily'?`<button class="btn sm" data-stop="${t.id}">明天起停止</button>`:''}`:'<span class="note">已結束</span>'}</div>`).join(''):'<p class="note">還沒有派過任務。</p>'}</section>`;
  const drawW=()=>{$('#pw').innerHTML=W.map(i=>`<label class="${F.words.has(i.id)?'on':''}"><input type="checkbox" data-w="${i.id}" ${F.words.has(i.id)?'checked':''}>${BHP.wordFrom(i)}</label>`).join('');$$('[data-w]').forEach(x=>x.onchange=()=>{x.checked?F.words.add(x.dataset.w):F.words.delete(x.dataset.w);setActs();drawW();drawA()})};
  const drawA=()=>{const L=list(),n=cnt();$('#nl').textContent=F.rep==='daily'?'每天':'共';
   $('#acts').innerHTML=ADV.STEPS.map(([k,t])=>{const m=cap(k),v=Math.min(F.acts.get(k)||0,m);return `<div class="act"><label class="ck"><input type="checkbox" data-a="${k}" ${v?'checked':''} ${m?'':'disabled'}>${ico(k)}${t}</label><select data-c="${k}" aria-label="${t}題數" ${v?'':'disabled'}>${Array.from({length:m},(_,j)=>j+1).map(x=>`<option ${x===v?'selected':''}>${x}</option>`).join('')}</select>題</div>`}).join('');
   $$('[data-a]').forEach(x=>x.onchange=()=>{F.acts.set(x.dataset.a,x.checked?Math.max(1,Math.min(ADV.DEF(n)[x.dataset.a],cap(x.dataset.a))):0);drawA()});$$('[data-c]').forEach(x=>x.onchange=()=>{F.acts.set(x.dataset.c,+x.value);pv()});pv()};
  const wordsOn=i=>BHD.dailyWords(list().map(x=>x.id),F.n,i).map(x=>ITEM[x].t).join('、');
  const pv=()=>{const L=list(),q=[...F.acts].filter(([k,v])=>v&&k!=='flash').reduce((s,[k,v])=>s+Math.min(v,cap(k)),0);$('#pv').innerHTML=L.length?`<b>第一天：</b>${esc(wordsOn(0))}${days()>1?`<br><b>第二天：</b>${esc(wordsOn(1))}`:''}<br>每份 ${q} 題，共 ${days()} 份。`:'先選要練的字。'};
  $$('[data-b]').forEach(b=>b.onclick=()=>{F.words=new Set(W.filter(i=>!b.dataset.b||i.from.some(f=>f[0]===b.dataset.b)).map(i=>i.id));setActs();drawW();drawA()});
  $$('[name=aud]').forEach(r=>r.onchange=()=>{F.aud=r.value==='some'&&r.checked?new Set($$('[data-s]:checked').map(x=>x.dataset.s)):null;$('#studs').hidden=!F.aud});$$('[data-s]').forEach(x=>x.onchange=()=>{x.checked?F.aud.add(x.dataset.s):F.aud.delete(x.dataset.s)});
  $('#rep').onchange=e=>{F.rep=e.target.value;drawA()};$('#d1').onchange=e=>{F.start=e.target.value;if(F.due<F.start)$('#d2').value=F.due=F.start;pv()};$('#d2').onchange=e=>{F.due=e.target.value;pv()};$('#min').onchange=e=>{F.min=+e.target.value};$('#fix').onchange=e=>{F.fix=e.target.checked};
  $('#n').oninput=e=>{F.n=Math.max(1,Math.min(30,Math.floor(+e.target.value)||1));setActs();drawA()};$('#n').onblur=e=>{e.target.value=F.n};
  drawW();drawA();const cx=$('#cx');if(cx)cx.onclick=home;
  $$('[data-ed]').forEach(b=>b.onclick=()=>{editing=b.dataset.ed;home()});
  $$('[data-stop]').forEach(b=>b.onclick=()=>{const t=tasks.find(x=>x.id===b.dataset.stop),d=dialog('<h2>明天起停止這項任務？</h2><p>今天和以前的任務、成績都會保留。</p><div class="row"><button class="btn" data-close>先不要</button><button class="btn go" id="yes">明天起停止</button></div>');
   $('#yes',d).onclick=async()=>{try{const {createdAt,createdBy,updatedAt,version,rewardVersion,...x}=t;if(t.startDate>t0){const rs=(await C.listClassTaskRuns(cls)).filter(r=>r.taskId===t.id&&r.date>t0&&!r.cancelled);await C.cancelRuns(t.id,rs.map(r=>r.date))}else await C.saveTask({...x,dueDate:t0});d.close();home()}catch(e){$('p',d).textContent=e.message}}});
  let busy=false;const newId=BHD.newTaskId();
  $('#fm').onsubmit=async e=>{e.preventDefault();if(busy)return;const L=list(),msg=$('#fmsg'),acts=[...F.acts].filter(([k,v])=>v).map(([id,v])=>({id,count:Math.min(v,cap(id))}));
   const bad=!L.length?'先選要練的字。':F.aud&&!F.aud.size?'先選學生。':!acts.some(a=>!['flash','rescue'].includes(a.id))?'至少要選一個會計分的關卡（聽音辨識到聽寫）。':!F.id&&F.start<t0?'開始日不能早於今天。':F.due<t0?'截止日不能早於今天。':days()>31?'一次最多派 31 天。':'';
   if(bad){msg.innerHTML=`<p class="msg bad">${bad}</p>`;return}
   busy=true;$('#sv').disabled=true;msg.innerHTML='<p class="note">儲存中…</p>';
   const full=L.length===W.length,task={id:F.id||newId,classId:cls,audience:F.aud?[...F.aud]:['*'],scope:{type:full?'unit':'words',courseId:u.b,unitIds:[u.key],...(full?{}:{wordIds:L.map(i=>i.id)})},dailyCount:Math.min(F.n,30),activities:acts,pass:{minAccuracy:F.min,needAllRequired:true},startDate:F.start,dueDate:F.due,requireCorrection:F.fix,reward:false,repeat:F.rep};
   try{const r=await C.saveTask(task);const d=dialog(`<h2>${F.id?'改好了':'派出去了'}</h2><p>${F.id?`從明天開始用新的設定${r.revised.length?`，更新了 ${r.revised.length} 天`:''}${r.cancelled.length?`，取消了 ${r.cancelled.length} 天`:''}。`:`${esc(BHP.CLASSES[cls].name)}${F.aud?` ${F.aud.size} 位學生`:'全班'}，共 ${r.runs.length} 份。學生登入後會在書架上方看到。`}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`);home()}
   catch(err){busy=false;$('#sv').disabled=false;msg.innerHTML=`<p class="msg bad">沒有存成功：${esc(err.message)}</p>`}}}
 return{home}
})();
