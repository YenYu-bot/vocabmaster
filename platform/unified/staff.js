/* 三站整合，第 3 段，老師端：指定主教材和額外練習教材、看成果。每次讀寫都由資料契約檢查班級，畫面只列自己的班。 */
const STAFF=(()=>{
 const me=BHP.me,D=BHP.data,C=D.contract,{ITEM,SK}=LES,ST={notStarted:['未開始','n'],inProgress:['進行中','p'],needsCorrection:['待訂正','c'],done:['完成','d'],overdue:['逾期','o']};
 const mine=D.myClasses();let cls=store.get('cls',mine[0]);if(!mine.includes(cls))cls=mine[0];
 let tab='result',preset=null,editing=null;const today=()=>BHD.twDate(Date.now()),md=d=>d.slice(5).replace('-','/'),wk=d=>'日一二三四五六'[new Date(d+'T00:00:00Z').getUTCDay()];
 const fail=(el,e)=>{if(el&&el.isConnected)el.innerHTML=`<p class="msg bad">${esc(e.message)}</p>`},isX=t=>BHD.taskRole(t.taskId||t.id)==='extra',T=k=>BHP.TEXT[k],nameOf=s=>s.unitIds.map(k=>T(k)?T(k).full:k).join('、'),wn=ids=>ids.map(i=>ITEM[i]?ITEM[i].t:i).join('、');
 function home(){leave();scrollTo(0,0);document.documentElement.classList.add('nostage');app.innerHTML=`<header class="top st"><div class="hl"><h1>百宏英文　老師</h1><button class="btn sm bhp-who" id="bwho">${esc(me.name)}</button></div>
  <div class="sttabs"><div class="clsb" role="group" aria-label="班級">${mine.map(c=>`<button data-cls="${c}" aria-pressed="${c===cls}">${esc(BHP.CLASSES[c].name)}</button>`).join('')}</div>
  <div class="vw" role="tablist"><button role="tab" data-v="result" aria-selected="${tab==='result'}">看成果</button><button role="tab" data-v="assign" aria-selected="${tab==='assign'}">派任務</button></div></div></header><main class="stm" id="stm"><p class="note">讀取中…</p></main>`;
  $('#bwho').onclick=BHP.switchUser;$$('[data-cls]').forEach(b=>b.onclick=()=>{cls=b.dataset.cls;store.set('cls',cls);home()});$$('[data-v]').forEach(b=>b.onclick=()=>{tab=b.dataset.v;home()});
  const el=$('#stm');(tab==='assign'?assign(el):results(el)).catch(e=>fail(el,e))}

 /* 看成果：一天一格，主教材和額外練習分開兩欄 */
 async function results(el){const all=(await C.listClassTaskRuns(cls)).filter(r=>r.date<=today()&&!r.cancelled);if(!el.isConnected)return;
  if(!all.length){el.innerHTML='<div class="stcard"><h2>還沒有任務</h2><p>先派一項任務，學生做完就會出現在這裡。</p><button class="btn go" id="go">派任務</button></div>';$('#go').onclick=()=>{tab='assign';home()};return}
  // 同一天、同一次派的主教材和額外練習放在一起
  const m=new Map();for(const r of all){const k=r.date+BHD.pairId(r.taskId,'main');m.has(k)||m.set(k,{k,date:r.date});m.get(k)[isX(r)?'x':'t']=r}
  const days=[...m.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,10),rows={};
  const[skills]=await Promise.all([D.classSkills(cls),...days.flatMap(d=>[d.t,d.x]).filter(Boolean).map(async r=>{rows[r.id]=await C.listRunProgress(r.id)})]);if(!el.isConnected)return;
  const studs=D.classStudents(cls),nm=Object.fromEntries(studs.map(s=>[s.id,s.name]));let cur=days[0].k;
  const W=Object.keys(ITEM).map(w=>({w,by:Object.fromEntries(BHD.SKILLS.map(k=>[k,studs.filter(s=>BHD.level(skills[s.id],w,k)===1).map(s=>s.id)]))})).map(x=>({...x,who:[...new Set(Object.values(x.by).flat())]})).filter(x=>x.who.length).sort((a,b)=>b.who.length-a.who.length).slice(0,8);
  const cell=r=>!r?'<td class="xt">—</td>':`<td><span class="stp s-${ST[r.status][1]}">${ST[r.status][0]}</span>${r.late?'<small>補做</small>':''}${r.firstTryRate==null?'':`<small>答對 ${r.firstTryRate}%${r.passed===false?'，未達標準':''}</small>`}</td>`;
  const draw=()=>{const d=days.find(x=>x.k===cur),R=[d.t,d.x].filter(Boolean),of=(r,s)=>r&&rows[r.id].find(p=>p.studentId===s),main=d.t||d.x,todo=rows[main.id].filter(r=>r.status!=='done'),n=k=>rows[main.id].filter(r=>r.status===k).length,who=studs.filter(s=>R.some(r=>of(r,s.id)));
   el.innerHTML=`<section class="stcard"><div class="runs" role="group" aria-label="日期">${days.map(x=>{const l=rows[(x.t||x.x).id];return `<button data-run="${x.k}" aria-pressed="${x.k===cur}"><b>${x.date===today()?'今天':md(x.date)+'（'+wk(x.date)+'）'}</b><small>${l.filter(y=>y.status==='done').length} / ${l.length} 完成</small></button>`}).join('')}</div>
    ${R.map(r=>`<p class="rh"><b class="rl ${isX(r)?'x':''}">${isX(r)?'額外練習':'主教材'}</b> <b>${esc(nameOf(r.spec.scope))}</b><br><span class="note">${esc(wn(r.spec.wordIds))}</span></p>`).join('')}
    <div class="sums">${['done','needsCorrection','inProgress','notStarted','overdue'].filter(k=>n(k)||k==='done').map(k=>`<span class="s-${ST[k][1]}"><b>${n(k)}</b>${ST[k][0]}</span>`).join('')}</div>
    <div class="tw"><table class="rtab"><tr><th>學生</th>${d.t?'<th>主教材</th>':''}${d.x?'<th>額外練習</th>':''}<th>錯的字</th></tr>${who.map(s=>{const p=R.map(r=>of(r,s.id)).filter(Boolean),bad=p.flatMap(r=>r.wrongIds.map(w=>[w,r.corrected.includes(w)]));return `<tr><td><button class="lnk" data-st="${s.id}">${esc(s.name)}</button></td>${R.map(r=>cell(of(r,s.id))).join('')}<td>${bad.length?bad.map(([w,f])=>`<span class="w ${f?'fx':''}">${esc(ITEM[w].t)}</span>`).join(' '):p.some(r=>r.firstTryRate!=null)?'全對':'—'}</td></tr>`}).join('')}</table></div>
    <p class="note">畫刪除線的字已經訂正。按學生名字，看每個字會不會聽、讀、意思、拼。</p>
    ${todo.length?`<div class="todo"><p><b>${isX(main)?'額外練習':'主教材'}還沒完成：</b>${todo.map(r=>esc(nm[r.studentId]||r.studentId)).join('、')}</p><button class="btn sm" id="copy">複製名單</button></div>`:'<p class="msg ok">全班都完成了！</p>'}</section>
    <section class="stcard"><h2>全班要加強的字</h2>${W.length?`<ul class="weak">${W.map(x=>`<li><span class="w">${esc(ITEM[x.w].t)}</span><span class="zh">${esc(ITEM[x.w].zh)}</span><b>${x.who.length} 人</b><small>${BHD.SKILLS.filter(k=>x.by[k].length).map(k=>`${SK[k]}：${x.by[k].map(i=>esc(nm[i])).join('、')}`).join('；')}</small></li>`).join('')}</ul><button class="btn go" id="again">用這些字派任務</button>`:'<p class="note">目前沒有要加強的字。</p>'}</section>`;
   $$('[data-run]').forEach(b=>b.onclick=()=>{cur=b.dataset.run;draw()});
   $$('[data-st]').forEach(b=>b.onclick=()=>{const s=b.dataset.st,k=skills[s]||{};dialog(`<div class="row"><h2 style="flex:1">${esc(nm[s])}</h2><button class="btn go sm" data-close>關閉</button></div>${BHP.texts(main.spec.scope.unitIds[0].split('_')[0]).map(t=>`<h3 style="color:${t.color}">${esc(t.full)}</h3><ul class="lw">${t.ids.map(i=>`<li><span class="w">${esc(ITEM[i].t)}</span>${LES.dots(i,k)}</li>`).join('')}</ul>`).join('')}`)});
   const c=$('#copy');if(c)c.onclick=async()=>{const t=`${BHP.CLASSES[cls].name} ${md(main.date)} 英文任務還沒完成：${todo.map(r=>nm[r.studentId]).join('、')}`;try{await navigator.clipboard.writeText(t);c.textContent='複製好了'}catch(e){dialog(`<h2>請長按複製</h2><p>${esc(t)}</p><div class="row"><button class="btn go" data-close>關閉</button></div>`)}};
   const a=$('#again');if(a)a.onclick=()=>{preset=W.map(x=>x.w);tab='assign';home()}};
  draw()}

 /* 派任務 */
 const perDay=(n,days,min)=>n?Math.min(n,Math.max(min,Math.ceil(n/days))):0;
 async function assign(el){const tasks=await C.listTasks(cls),studs=D.classStudents(cls);if(!el.isConnected)return;
  const t0=today(),E=editing&&tasks.find(t=>t.id===editing),EX=E&&tasks.find(t=>t.id===BHD.pairId(E.id,'extra')&&t.dueDate>=t0);editing=null;
  const key=BHP.CLASSES[cls].open[0],TX=BHP.texts(key),u=UKEY[key],span=E?BHD.dayIndex(E.startDate,E.dueDate)+1:0;
  const best=preset&&[...TX].sort((a,b)=>b.ids.filter(i=>preset.includes(i)).length-a.ids.filter(i=>preset.includes(i)).length)[0];
  const F=E?{ms:new Set(E.scope.unitIds),mw:new Set(E.scope.wordIds),xs:new Set(EX?EX.scope.unitIds:[]),xw:EX?new Set(EX.scope.wordIds):new Set(),aud:E.audience.includes('*')?null:new Set(E.audience),start:E.startDate,days:span,min:E.pass.minAccuracy,fix:E.requireCorrection}
   :{ms:new Set([(best||TX[0]).key]),mw:new Set(best?preset:TX[0].ids),xs:new Set(),xw:new Set(),aud:null,start:t0,days:best?1:3,min:80,fix:true};
  if(best){let left=preset.filter(i=>!best.ids.includes(i));for(const t of TX)if(t.ids.some(i=>left.includes(i))){F.ms.add(t.key);left=left.filter(i=>!t.ids.includes(i))}}preset=null;
  // 跨書選字：照書的順序接起來，後面的書和前面重複的字只算一次
  const inMs=()=>TX.filter(t=>F.ms.has(t.key)),first=w=>inMs().find(t=>t.ids.includes(w));
  const main=()=>[...new Set(inMs().flatMap(t=>t.ids))].filter(i=>F.mw.has(i));
  const mainKeys=()=>inMs().filter(t=>t.ids.some(i=>F.mw.has(i)&&first(i)===t)).map(t=>t.key);
  // 額外練習照各本教材的順序；主教材已經有的字不重複派
  const extra=()=>[...new Set(TX.filter(t=>F.xs.has(t.key)).flatMap(t=>t.ids))].filter(i=>F.xw.has(i)&&!F.mw.has(i));
  const pairs=tasks.filter(t=>!isX(t)||!tasks.some(m=>m.id===BHD.pairId(t.id,'main'))).sort((a,b)=>b.dueDate.localeCompare(a.dueDate));
  el.innerHTML=`<form class="stcard" id="fm"><h2>${E?'修改任務':'派新任務'}：${esc(u.name)}</h2>${E?'<p class="note">今天和以前的任務不會變，從明天開始用新的設定。</p>':''}
   <fieldset><legend>1. 主教材（可以跨書一起選）</legend><div class="bks" id="bm"></div><div class="wbox" id="wm"></div></fieldset>
   <fieldset><legend>2. 額外練習教材（可以不選）</legend><div class="bks" id="bx"></div><div class="wbox" id="wx"></div></fieldset>
   <fieldset><legend>3. 派給誰</legend><label class="ck"><input type="radio" name="aud" value="all" ${F.aud?'':'checked'}>全班（${studs.length} 人）</label><label class="ck"><input type="radio" name="aud" value="some" ${F.aud?'checked':''}>選學生</label><div class="studs" id="studs" ${F.aud?'':'hidden'}>${studs.map(s=>`<label class="ck"><input type="checkbox" data-s="${s.id}" ${F.aud&&F.aud.has(s.id)?'checked':''}>${esc(s.name)}</label>`).join('')}</div></fieldset>
   <fieldset><legend>4. 日期和標準</legend><label class="ck">開始 <input type="date" id="d1" value="${F.start}" min="${E?'':t0}" ${E&&F.start<=t0?'disabled':''}></label><label class="ck">練 <input type="number" id="dn" inputmode="numeric" min="1" max="31" value="${F.days}"> 天</label><label class="ck">第一次就答對 <select id="min">${[...new Set([60,70,80,90,100,F.min])].sort((a,b)=>a-b).map(v=>`<option ${v===F.min?'selected':''} value="${v}">${v}%</option>`).join('')}</select></label><label class="ck"><input type="checkbox" id="fix" ${F.fix?'checked':''}>錯的字要訂正完才算完成</label></fieldset>
   ${(u.pending||[]).length?`<p class="note">自然拼讀還有 ${esc(u.pending.join('、'))}，其他教材沒有，也還沒有錄音，補好錄音才能派。</p>`:''}<div class="pv" id="pv"></div><div id="fmsg" role="status"></div><div class="row"><button class="btn go" id="sv">${E?'儲存修改':'派出任務'}</button>${E?'<button type="button" class="btn" id="cx">不改了</button>':''}</div></form>
   <section class="stcard"><h2>已經派的任務</h2>${pairs.length?pairs.map(t=>{const x=isX(t)?null:tasks.find(y=>y.id===BHD.pairId(t.id,'extra'));return `<div class="tk ${t.dueDate<t0?'old':''}"><div><b>${isX(t)?'額外練習':'主教材'}：${esc(nameOf(t.scope))}</b>${x?`<b>額外練習：${esc(nameOf(x.scope))}</b>`:''}<span>${md(t.startDate)}～${md(t.dueDate)}，每天 ${t.dailyCount}${x?`＋${x.dailyCount}`:''} 個字・${t.audience.includes('*')?'全班':t.audience.length+' 人'}</span></div>${t.dueDate>=t0?`${isX(t)?'':`<button class="btn sm" data-ed="${t.id}">修改</button>`}${t.dueDate>t0?`<button class="btn sm" data-stop="${t.id}">明天起停止</button>`:''}`:'<span class="note">已結束</span>'}</div>`}).join(''):'<p class="note">還沒有派過任務。</p>'}</section>`;
  // 重複的字不再列一次，只留一行說明
  const words=(t,set,isMain)=>{const dup=w=>isMain?first(w)!==t:F.mw.has(w)||TX.some(x=>x!==t&&F.xs.has(x.key)&&TX.indexOf(x)<TX.indexOf(t)&&x.ids.includes(w)),d=t.ids.filter(dup);
   return `<h4 style="color:${t.color}">${esc(t.full)}</h4>${t.groups.map(([l,ws])=>{const L=ws.filter(w=>!dup(w));return !L.length?'':`<div class="g" style="--c:${t.color}"><b>${esc(l)}</b><div class="pickw">${L.map(w=>`<label class="${set.has(w)?'on':''}"><input type="checkbox" data-${isMain?'mw':'xw'}="${w}" ${set.has(w)?'checked':''}>${esc(ITEM[w].t)}${t.at?` <small>${esc(t.at[ITEM[w].t])}</small>`:''}</label>`).join('')}</div></div>`}).join('')}${d.length?`<p class="note dupn">重複的 ${d.length} 個字不再列：${esc(wn(d))}</p>`:''}`};
  const draw=()=>{
   $('#bm').innerHTML=TX.map(t=>`<label style="--c:${t.color}"><input type="checkbox" name="bm" value="${t.key}" ${F.ms.has(t.key)?'checked':''}><span><b>${esc(t.name)}</b><small>${esc(t.loc)}・${t.ids.length} 字</small></span></label>`).join('');
   $('#bx').innerHTML=TX.filter(t=>!F.ms.has(t.key)).map(t=>{const n=t.ids.filter(i=>!F.mw.has(i)).length;return `<label style="--c:${t.color}"><input type="checkbox" name="bx" value="${t.key}" ${F.xs.has(t.key)?'checked':''} ${n?'':'disabled'}><span><b>${esc(t.name)}</b><small>${esc(t.loc)}・主教材沒有的 ${n} 字</small></span></label>`}).join('');
   $('#bx').insertAdjacentHTML('beforeend',F.ms.size===TX.length?'<p class="note">這一課的教材都選成主教材了。</p>':'');$('#wm').innerHTML=inMs().map(t=>words(t,F.mw,true)).join('');$('#wx').innerHTML=TX.filter(t=>F.xs.has(t.key)).map(t=>words(t,F.xw,false)).join('');
   $$('[name=bm]').forEach(r=>r.onchange=()=>{const t=T(r.value);if(r.checked){F.ms.add(t.key);F.xs.delete(t.key);t.ids.forEach(i=>F.mw.add(i))}else{F.ms.delete(t.key);t.ids.forEach(i=>first(i)||F.mw.delete(i))}draw()});
   $$('[name=bx]').forEach(r=>r.onchange=()=>{r.checked?(F.xs.add(r.value),T(r.value).ids.forEach(i=>F.xw.add(i))):F.xs.delete(r.value);draw()});
   $$('[data-mw]').forEach(x=>x.onchange=()=>{x.checked?F.mw.add(x.dataset.mw):F.mw.delete(x.dataset.mw);draw()});$$('[data-xw]').forEach(x=>x.onchange=()=>{x.checked?F.xw.add(x.dataset.xw):F.xw.delete(x.dataset.xw);draw()});pv()};
  const pv=()=>{const M=main(),X=extra(),a=perDay(M.length,F.days,4),b=perDay(X.length,F.days,3),row=i=>`<tr><th>第 ${i+1} 天</th><td>${esc(wn(BHD.dailyWords(M,a,i)))}</td>${X.length?`<td>${esc(wn(BHD.dailyWords(X,b,i)))}</td>`:''}</tr>`;
   $('#pv').innerHTML=!M.length?'先選主教材要練的字。':`<table><tr><th></th><th>主教材，每天 ${a} 字</th>${X.length?`<th>額外練習，每天 ${b} 字</th>`:''}</tr>${Array.from({length:Math.min(F.days,5)},(_,i)=>row(i)).join('')}</table><p>共 ${F.days} 天${a*F.days>M.length||b*F.days>X.length?'；字學完了就從第一個字開始複習':''}。</p>${a>10?`<p class="need">每天 ${a} 個字太多，建議練 ${Math.ceil(M.length/8)} 天以上。</p>`:''}<p class="note">規則、拼字、聽、讀、寫和錯字複習，系統會自動排好。</p>`};
  $$('[name=aud]').forEach(r=>r.onchange=()=>{F.aud=r.value==='some'&&r.checked?new Set($$('[data-s]:checked').map(x=>x.dataset.s)):null;$('#studs').hidden=!F.aud});$$('[data-s]').forEach(x=>x.onchange=()=>{x.checked?F.aud.add(x.dataset.s):F.aud.delete(x.dataset.s)});
  $('#d1').onchange=e=>{F.start=e.target.value};$('#dn').oninput=e=>{F.days=Math.max(1,Math.min(31,Math.floor(+e.target.value)||1));pv()};$('#dn').onblur=e=>{e.target.value=F.days};$('#min').onchange=e=>{F.min=+e.target.value};$('#fix').onchange=e=>{F.fix=e.target.checked};
  draw();const cx=$('#cx');if(cx)cx.onclick=home;$$('[data-ed]').forEach(b=>b.onclick=()=>{editing=b.dataset.ed;home()});
  $$('[data-stop]').forEach(b=>b.onclick=()=>{const L=tasks.filter(t=>BHD.pairId(t.id,'main')===BHD.pairId(b.dataset.stop,'main')&&t.dueDate>t0),d=dialog('<h2>明天起停止這項任務？</h2><p>主教材和額外練習都會停止。今天和以前的任務、成績都會保留。</p><div class="row"><button class="btn" data-close>先不要</button><button class="btn go" id="yes">明天起停止</button></div>');$('#yes',d).onclick=async()=>{try{for(const t of L)await stop(t);d.close();home()}catch(e){$('p',d).textContent=e.message}}});
  const strip=t=>{const{createdAt,createdBy,updatedAt,version,rewardVersion,...x}=t;return x};
  const stop=async t=>{if(t.startDate>t0){const rs=(await C.listClassTaskRuns(cls)).filter(r=>r.taskId===t.id&&r.date>t0&&!r.cancelled);await C.cancelRuns(t.id,rs.map(r=>r.date))}else await C.saveTask({...strip(t),dueDate:t0})};
  let busy=false;const id=E?E.id:BHD.newTaskId();
  $('#fm').onsubmit=async e=>{e.preventDefault();if(busy)return;const M=main(),X=extra(),msg=$('#fmsg'),due=F.start&&BHD.addDays(F.start,F.days-1),a=perDay(M.length,F.days,4),b=perDay(X.length,F.days,3);
   const bad=!M.length?'先選主教材要練的字。':a>30?'一天最多 30 個字，請多排幾天。':F.xs.size&&!X.length?'額外練習還沒選字；不需要的話，把額外教材取消勾選。':F.aud&&!F.aud.size?'先選學生。':!F.start||!E&&F.start<t0?'開始日不能早於今天。':due<t0?'練到的日期已經過了，請多排幾天。':'';
   if(bad){msg.innerHTML=`<p class="msg bad">${bad}</p>`;return}busy=true;$('#sv').disabled=true;msg.innerHTML='<p class="note">儲存中…</p>';
   const mk=(id,keys,w,n,others,start)=>({id,classId:cls,audience:F.aud?[...F.aud]:['*'],scope:{type:'words',courseId:u.b,unitIds:keys,wordIds:w},dailyCount:n,activities:LES.acts(n,others),pass:{minAccuracy:F.min,needAllRequired:true},startDate:start,dueDate:due,requireCorrection:F.fix,reward:false,repeat:'daily'});
   try{await C.saveTask(mk(id,mainKeys(),M,a,u.items.length-M.length,F.start));
    if(X.length){const xs=EX?EX.startDate:E&&F.start<=t0?BHD.addDays(t0,1):F.start;if(xs<=due)await C.saveTask(mk(BHD.pairId(id,'extra'),TX.filter(t=>F.xs.has(t.key)&&t.ids.some(i=>X.includes(i))).map(t=>t.key),X,b,0,xs))}else if(EX&&EX.dueDate>t0)await stop(EX);
    dialog(`<h2>${E?'改好了':'派出去了'}</h2><p>${E?'從明天開始用新的設定。':`${esc(BHP.CLASSES[cls].name)}${F.aud?` ${F.aud.size} 位學生`:'全班'}，${F.days} 天。`}</p><p>主教材：${esc(mainKeys().map(k=>T(k).full).join('、'))}，每天 ${a} 字${X.length?`<br>額外練習：${esc(TX.filter(t=>F.xs.has(t.key)).map(t=>t.full).join('、'))}，每天 ${b} 字`:''}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`);home()}
   catch(err){busy=false;$('#sv').disabled=false;msg.innerHTML=`<p class="msg bad">沒有存成功：${esc(err.message)}</p>`}}}
 return{home}
})();
