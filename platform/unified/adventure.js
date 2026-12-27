/* 三站整合樣板，第 2 段（在 app.js 之後）：自然拼讀第 9 堂的五關「拼讀闖關」，接在原版練習舞台上。
   聽音辨識 → 字母列車 → 換音列車 → 聽寫 → 單字救援。每一題第一次就答對才算「首次答對」。 */
const ADV=(()=>{
 const STEPS=[['flash','圖卡','先認識這些字'],['hear','聽音辨識','聽單字，選出正確的字'],['train','字母列車','把字母裝進車廂'],['swap','換音列車','換一節車廂，變成新的字'],['dict','聽寫','聽單字，自己拼'],['rescue','單字救援','拼出沒學過的字']];
 const NAME=k=>STEPS.find(s=>s[0]===k)[1];
 const ICON={flash:ICO.flash,hear:ICO.listen,train:'<rect x="2" y="8" width="9" height="8" rx="1.5"/><rect x="13" y="8" width="9" height="8" rx="1.5"/><circle cx="6.500" cy="18.500" r="1.500"/><circle cx="17.500" cy="18.500" r="1.500"/>',swap:'<path d="M4 8h13l-3-3M20 16H7l3 3"/>',dict:'<path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"/>',rescue:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.600 5.600l3.600 3.600M14.800 14.800l3.600 3.600M18.400 5.600l-3.600 3.600M9.200 14.800l-3.600 3.600"/>'};
 const TITLES={hear:'聽音辨識',train:'字母列車',swap:'換音列車',dict:'聽寫',rescue:'單字救援'};
 for(const k in TITLES){if(!MODES.some(m=>m[0]===k))MODES.push([k,TITLES[k],'']);ICO[k]=ICON[k]}
 const diff1=(a,b)=>a.length===b.length&&[...a].filter((c,i)=>c!==b[i]).length===1;
 const hearBtn=(id,t)=>`<button class="spk sm2" ${id} aria-label="${t}">${SPK}<span>${t}</span></button>`;
 const reveal=(it,extra='')=>`${picBox(it,'s')}<div class="big w">${esc(it.t)}</div>${opt.zh==='no'?`<div class="zh">${esc(it.zh)}</div>`:zhBox(it)}${extra}<p class="froms">${BHP.srcLine(it)}</p>`;
 // 干擾字：先挑只差一個字母的，再挑同一組的，都在同一課裡
 const near=(it,n)=>{const w=it.t,S=x=>diff1(x.t,w)?2:x.t.slice(1)===w.slice(1)||x.t[0]===w[0]?1:0;
  return shuffle(it.u.items.filter(x=>x.t!==w)).sort((a,b)=>S(b)-S(a)).slice(0,n)};
 KIND.hear=(it,api)=>{const os=shuffle([it,...near(it,2)]);let tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}<p class="ask">聽到哪一個字？</p><div class="opts one">${os.map((o,j)=>`<button class="opt" data-j="${j}"><em>${j+1}</em><span class="w">${esc(o.t)}</span></button>`).join('')}</div>`;
  bindHear(it);say(it.t);
  const go=j=>{const b=$(`[data-j="${j}"]`);if(!b||b.disabled)return;if(os[j]===it)return api.done(true);b.disabled=true;b.classList.add('bad');api.miss();if(++tries>1)return api.done(false);say(it.t);api.hint('不是這個，再聽一次。')};
  $$('[data-j]').forEach(b=>b.onclick=()=>go(+b.dataset.j));
  return{own:true,key(e){if(/^[1-3]$/.test(e.key))go(e.key-1)},show(){$('#bd').innerHTML=reveal(it)}}};
 const LOCO='<svg class="loco" viewBox="0 0 64 74" aria-hidden="true"><path d="M5 49h54v9H5z" fill="#44615a"/><path d="M7 27h30v25H7z" fill="#d68a42"/><path d="M36 15h19v37H36z" fill="#427b9e"/><path d="M40 20h11v12H40z" fill="#e8f5fb"/><path d="M13 13h9v15h-9z" fill="#44615a"/><circle cx="17" cy="61" r="8" fill="#33414f"/><circle cx="46" cy="61" r="8" fill="#33414f"/></svg>';
 // 字母庫固定是這一課用到的全部字母，不會因為答案不同而變，看不出答案
 const bank=u=>[...new Set([...u.w,...(u.x||[])].flatMap(w=>[...w[0]]))].sort();
 const cars=(L,sel,mark)=>`<div class="cars">${LOCO}${L.map((c,j)=>`<button class="car ${c?'':'empty'} ${/[aeiou]/.test(c||'')?'vow':''} ${sel===j?'sel':''} ${mark===j?'new':''}" data-car="${j}" aria-pressed="${sel===j}" aria-label="第 ${j+1} 節車廂${c?'，'+c:'，空的'}">${esc(c||'?')}</button>`).join('')}</div>`;
 const bankHTML=u=>`<div class="bank">${bank(u).map(c=>`<button class="tile" data-c="${c}">${c}</button>`).join('')}</div>`;
 KIND.train=(it,api)=>{const w=it.t;let L=[...w].map(()=>''),cur=0,tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}<p class="ask">聽單字，把字母照順序裝進車廂。</p><div id="cr"></div>${bankHTML(it.u)}`;bindHear(it);say(it.t);
  const draw=()=>{$('#cr').innerHTML=cars(L,cur);$$('[data-car]').forEach(b=>b.onclick=()=>{cur=+b.dataset.car;draw()})};
  const put=c=>{const h=$('#hint');h&&h.remove();L[cur]=c;const e=L.indexOf('');cur=e<0?cur:e;draw()};
  $$('[data-c]').forEach(b=>b.onclick=()=>put(b.dataset.c));draw();
  return{extra:[['清空',()=>{L=L.map(()=>'');cur=0;draw()}]],own:true,
   check(){if(L.includes(''))return api.hint('還有空的車廂。');if(L.join('')===w)return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=L.findIndex((c,i)=>c!==w[i]);cur=j;say(it.t);draw();api.hint(`第 ${j+1} 節車廂再聽一次。`)},
   key(e){const k=e.key.toLowerCase();if(e.key==='Backspace'){L[cur]='';draw()}else if(bank(it.u).includes(k))put(k)},
   show(){$('#bd').innerHTML=cars([...w])+reveal(it)}}};
 KIND.swap=(it,api)=>{const from=it.swapFrom,w=it.t,j0=[...w].findIndex((c,i)=>c!==from.t[i]);let cur=null,tries=0;
  $('#bd').innerHTML=`<div class="two">${hearBtn('data-old','原來的字')}<span class="arrow" aria-hidden="true">→</span>${hearBtn('data-hear','新的字')}</div><p class="ask">現在是 <b class="w">${esc(from.t)}</b>。聽新的字，換掉一節車廂。</p><div id="cr"></div><div id="bk"></div>`;
  bindHear(it);$('[data-old]').onclick=()=>say(from.t);say(it.t);
  const draw=()=>{$('#cr').innerHTML=cars([...from.t],cur);$$('[data-car]').forEach(b=>b.onclick=()=>{cur=+b.dataset.car;draw()});
   $('#bk').innerHTML=cur==null?'<p class="note">先點要換的那一節。</p>':bankHTML(it.u);$$('[data-c]').forEach(b=>b.onclick=()=>put(b.dataset.c))};
  const put=c=>{const h=$('#hint');h&&h.remove();const L=[...from.t];if(L[cur]===c)return api.hint('要換成不一樣的字母。');L[cur]=c;if(L.join('')===w)return api.done(true);api.miss();if(++tries>1)return api.done(false);
   api.hint(cur===j0?'車廂選對了，字母再聽一次。':'要換的不是這一節，再聽一次。');if(cur!==j0)cur=null;say(it.t);draw()};draw();
  return{own:true,key(e){const k=e.key.toLowerCase();if(cur!=null&&bank(it.u).includes(k))put(k)},show(){$('#bd').innerHTML=`<p class="ask"><b class="w">${esc(from.t)}</b> → <b class="w">${esc(w)}</b></p>`+cars([...w],null,j0)+reveal(it)}}};
 const writer=(it,api,head,after)=>{let tries=0;
  $('#bd').innerHTML=`${head}${hearBtn('data-hear','聽')}<input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出聽到的字" placeholder="在這裡打字">`;bindHear(it);say(it.t);
  const I=$('#inp');if(matchMedia('(pointer:fine)').matches)I.focus({preventScroll:true});I.oninput=()=>{const h=$('#hint');h&&h.remove()};
  return{own:true,check(){const v=norm(I.value);if(!v){api.hint('先把聽到的字打出來。');return I.focus()}if(right(it,I.value))return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=[...it.t].findIndex((c,i)=>c!==v[i]);say(it.t);api.hint(j>=0&&j<v.length?`第 ${j+1} 個字母再聽一次。`:v.length<it.t.length?'還少字母，再聽一次。':'多打了字母，再聽一次。');I.focus();I.select()},
   show(ok){I.blur();$('#bd').innerHTML=after(ok)}}};
 KIND.dict=(it,api)=>writer(it,api,'<p class="ask">聽單字，自己拼出來。</p>',()=>reveal(it));
 const CHEST='<svg class="chest" viewBox="0 0 120 96" aria-hidden="true"><path d="M10 44C10 18 30 8 60 8s50 10 50 36z" fill="#b9772f"/><rect x="10" y="44" width="100" height="44" rx="5" fill="#d68a42"/><path d="M10 44h100v8H10z" fill="#7a4a1c"/><rect x="50" y="40" width="20" height="24" rx="4" fill="#ffcf3f"/><circle cx="60" cy="51" r="3.500" fill="#7a4a1c"/><path d="M59 52h2v7h-2z" fill="#7a4a1c"/></svg>';
 KIND.rescue=(it,api)=>writer(it,api,`${CHEST}<p class="ask">這個字還沒學過。用學過的聲音拼出來，打開寶箱！</p>`,ok=>`<p class="ask"><b>${ok?'救援成功！':'寶箱先幫你打開，記住這個字'}</b></p>`+reveal(it));

 /* 出題 */
 const pickN=(a,n)=>shuffle(a).slice(0,n);
 function chain(words,n){const all=words[0].u.items,left=new Set(words),out=[];let cur=null;
  while(out.length<n&&left.size){let nx=cur&&shuffle([...left]).find(x=>diff1(x.t,cur.t));let from=cur;
   if(!nx){nx=shuffle([...left])[0];const c=x=>x.t!==nx.t&&diff1(x.t,nx.t);from=shuffle(words.filter(c))[0]||shuffle(all.filter(c))[0]}
   left.delete(nx);if(!from)continue;out.push({...nx,swapFrom:from});cur=nx}
  return out}
 const rescueOf=u=>(u.x||[]).map(([t,img,n,c,cx,from])=>({id:u.key+'-'+n,t,img,n,c,cx,from,u,zh:zhOf(t,u.b)}));
 const build=(k,words,n)=>k==='flash'?words.slice(0,n):k==='swap'?chain(words,n):k==='rescue'?pickN(rescueOf(words[0].u),n):pickN(words,n);
 const maxOf=(k,words)=>!words.length?0:k==='rescue'?rescueOf(words[0].u).length:k==='swap'?chain(words,words.length).length:words.length;
 const DEF=n=>({flash:n,hear:n,train:Math.min(4,n),swap:Math.min(4,n),dict:n,rescue:4});

 /* 一趟闖關：state＝{words, acts:[{id,count}], done:{關卡:{n,wrong:[字ID]}}, run?（任務實例）} */
 let st=null;
 const keyOf=s=>s.run?'adv-'+s.run.id:'adv-free';
 const saveSt=()=>store.set(keyOf(st),{words:st.words.map(w=>w.id),acts:st.acts,done:st.done});
 const rate=s=>{let n=0,bad=0;for(const a of s.acts)if(s.done[a.id]&&!['flash','rescue'].includes(a.id)){n+=s.done[a.id].n;bad+=s.done[a.id].wrong.length}return n?Math.round((n-bad)/n*100):100};
 // 沒學過的救援字不算這一課的錯字
 const wrongIds=s=>{const mine=new Set(s.words.map(w=>w.id));return[...new Set(s.acts.filter(a=>a.id!=='flash').flatMap(a=>(s.done[a.id]||{wrong:[]}).wrong))].filter(i=>mine.has(i))};
 function open(s){st=s;map()}
 function map(){leave();const A=st.acts,ok=A.filter(a=>st.done[a.id]).length,nx=A.find(a=>!st.done[a.id]);
  stage(st.title);$('#pn').textContent=`${ok} / ${A.length}`;$('#pb').style.width=ok/A.length*100+'%';paint(st.words[0].u);
  $('#src').innerHTML=`<b>${esc(st.words[0].u.name)}</b>　${st.words.length} 個字${st.run?`　${esc(st.run.date.slice(5).replace('-','/'))} 的任務`:''}`;
  $('#bd').innerHTML=`<ol class="route">${A.map((a,i)=>{const s=STEPS.find(x=>x[0]===a.id),d=st.done[a.id],on=nx&&nx.id===a.id,lock=!d&&!on;
   return `<li class="${d?'done':on?'now':'lock'}"><button data-go="${a.id}" ${lock?'disabled':''}><span class="badge">${d?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>':ico(a.id)}</span><span class="rt"><b>${i+1}. ${s[1]}</b><small>${d?(a.id==='flash'?'看完了':`第一次就答對 ${d.n-d.wrong.length} / ${d.n}`):lock?'先完成前一關':`${s[2]}・${a.count} ${a.id==='flash'?'張':'題'}`}</small></span></button></li>`}).join('')}</ol>`;
  $$('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
  foot([['回書架',home],...(nx?[[ok?'下一關：'+NAME(nx.id):'出發',()=>go(nx.id),'go']]:[])]);ctl={next(){nx&&go(nx.id)},prev(){}}}
 let playing=null;
 function go(k){const a=st.acts.find(x=>x.id===k),q=build(k,st.words,a.count);if(q.length!==a.count){dialog('<h2>這一關的題目不夠</h2><p>請告訴老師重新派這項任務。</p><div class="row"><button class="btn go" data-close>知道了</button></div>');return}
  playing=k;start(k,q);$('#quit').textContent='回路線圖';$('#quit').onclick=()=>{playing=null;map()}}
 // 原版舞台做完會呼叫 finish：闖關時接過來記錄，不是闖關就交回原版
 function finished(m,all,wrong){if(!playing||playing!==m)return false;const k=playing;playing=null;leave();
  const again=!!st.done[k];if(!again){st.done[k]={n:all.length,wrong:wrong.map(w=>w.id)};saveSt()}
  const left=st.acts.filter(a=>!st.done[a.id]),good=all.length-wrong.length;
  if(!left.length&&!again){end();return true}
  stage(NAME(k)+'：完成');setP(all.length,all.length);$('#quit').textContent='回路線圖';$('#quit').onclick=map;
  $('#bd').innerHTML=`<div class="score">${ring(good/all.length*100,good,'/ '+all.length)}<div class="sc"><b>${k==='flash'?'圖卡看完了！':wrong.length?'過關！錯的字等一下還會練到':'過關，全部一次答對！'}</b>${again?'這次是重玩，第一次的結果不會變。':k==='flash'?`記住 ${good} 個`:`第一次就答對 ${good} 題`}</div></div>${wrong.length?`<div class="rvs">${wrong.map(i=>review(i)).join('')}</div>`:''}`;bindSay();
  const nx=left[0];foot([['回路線圖',map],...(nx?[['下一關：'+NAME(nx.id),()=>go(nx.id),'go']]:[])]);ctl={next(){nx?go(nx.id):map()},prev(){}};return true}
 async function end(){const s=st,r=rate(s),bad=wrongIds(s).map(i=>s.words.find(w=>w.id===i)),res=s.done.rescue;
  stage('闖關完成');setP(s.acts.length,s.acts.length);paint(s.words[0].u);
  $('#bd').innerHTML=`<div class="score">${ring(r,r+'<i>%</i>','首次答對')}<div class="sc"><b>${bad.length?'全部關卡完成！':'全部關卡完成，沒有錯字！'}</b>${res?`單字救援：自己拼對 ${res.n-res.wrong.length} / ${res.n} 個沒學過的字`:''}</div></div><div id="saved" role="status"></div>${bad.length?`<p class="ask">${s.run&&s.run.spec.requireCorrection?'這些字要訂正，訂正完任務才算完成':'這些字可以再練一次'}</p><div class="rvs">${bad.map(i=>review(i)).join('')}</div>`:''}`;bindSay();
  const btns=()=>foot([['回書架',home],...(bad.length?[[s.run&&s.run.spec.requireCorrection?`訂正 ${bad.length} 個字`:`再練 ${bad.length} 個字`,()=>BHP.fix(s.run?s.run.id:null,bad),'go']]:[])]);
  ctl={next(){},prev(){}};
  if(!s.run){BHP.record({kind:'adv',m:'adv',n:s.words.length,rate:r,wrong:bad.map(w=>w.id)});btns();return}
  const send=async()=>{const box=$('#saved');box.innerHTML='<p class="note">正在存成績…</p>';foot([]);
   try{const x=await BHP.data.contract.commitTaskProgress(s.run.id,BHP.me.id,{type:'complete',firstTryRate:r,wrongIds:bad.map(w=>w.id),completedActivities:s.acts.map(a=>({id:a.id,count:a.count}))});
    if(!x.applied&&x.reason!=='done')throw Error(x.reason);const p=x.progress;if(x.applied)BHP.record({kind:'task',m:'adv',n:s.words.length,rate:r,wrong:bad.map(w=>w.id)});
    if($('#saved')===box)box.innerHTML=`<p class="msg ok">成績存好了，老師看得到。${p.late?'（逾期補做）':''}</p>${p.passed?'':`<p class="note">老師設定的標準是 ${s.run.spec.pass.minAccuracy}%，這次還沒達到。訂正時把錯的字練熟。</p>`}`;if($('#saved')===box)btns()}
   catch(e){if($('#saved')===box){box.innerHTML=`<p class="msg bad">成績還沒存好：${esc(e.message)}。作答都還在，請再按一次。</p>`;foot([['回書架',home],['重新存成績',send,'go']])}}};
  await send()}
 const ITEMS=Object.fromEntries(UNITS.flatMap(u=>u.items).map(i=>[i.id,i]));
 return{STEPS,NAME,DEF,maxOf,chain,build,rescueOf,finished,near,diff1,
  // 自由闖關：用現在勾選的字
  free(words){const n=Math.min(words.length,8),w=pickN(words,n),d=DEF(n);open({title:'拼讀闖關',words:w,acts:STEPS.map(([k])=>({id:k,count:Math.min(d[k],maxOf(k,w))})).filter(a=>a.count&&!BHP.closed(a.id)),done:{}})},
  // 任務：字、關卡、題數都照任務實例；做到一半離開可以接著做
  async task(run){const words=run.spec.wordIds.map(i=>ITEMS[i]);if(words.some(w=>!w))return dialog('<h2>這項任務的教材有變</h2><p>請告訴老師重新派。</p><div class="row"><button class="btn go" data-close>知道了</button></div>');
   const s={title:'今日任務',words,acts:run.spec.activities,done:{},run},old=store.get(keyOf(s),null);
   if(old&&JSON.stringify([old.words,old.acts])===JSON.stringify([run.spec.wordIds,run.spec.activities]))s.done=old.done;
   try{await BHP.data.contract.commitTaskProgress(run.id,BHP.me.id,{type:'start'})}catch(e){return dialog(`<h2>現在不能做這項任務</h2><p>${esc(e.message)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`)}
   open(s);if(s.acts.every(a=>s.done[a.id]))end()},
  reset(){playing=null}}
})();
