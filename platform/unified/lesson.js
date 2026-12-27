/* 三站整合，第 2 段（在 app.js 之後）：一套學習流程。
   認識（看出規則 → 拼出單字 → 換音變新字）→ 練一練（聽、讀、意思混著出）→ 寫一寫 → 挑戰沒學過的字。
   每個字只有一份學習狀況（聽 h、讀 r、意思 m、拼 p），任務、自己練、遊戲、考試都記在同一份。 */
const LES=(()=>{
 const PART={learn:'認識單字',check:'練一練',write:'寫一寫',new:'挑戰新字',one:'加強練習'};
 const SK={h:'聽',r:'讀',m:'意思',p:'拼'};
 const ITEM=Object.fromEntries(UNITS.flatMap(u=>u.items).map(i=>[i.id,i]));
 const lv=(id,k)=>BHD.level(BHP.skills,id,k),weak=id=>BHD.weakSkills(BHP.skills,id),fresh=id=>BHD.SKILLS.every(k=>!lv(id,k));
 const dots=(id,words=BHP.skills)=>`<span class="sk4">${BHD.SKILLS.map(k=>{const l=BHD.level(words,id,k);return `<i class="k${l}" title="${SK[k]}：${['還沒練','要加強','會了'][l]}">${SK[k]}</i>`}).join('')}</span>`;
 const diff1=(a,b)=>a.length===b.length&&[...a].filter((c,i)=>c!==b[i]).length===1;
 const hearBtn=(id,t)=>`<button class="spk sm2" ${id} aria-label="${t}">${SPK}<span>${t}</span></button>`;
 const reveal=it=>`${picBox(it,'s')}<div class="big w">${esc(it.t)}</div><div class="zh">${esc(it.zh)}</div>${BHP.srcLine(it)}`;

 /* ---- 題目 ---- */
 const near=(it,n)=>{const w=it.t,S=x=>diff1(x.t,w)?2:x.t.slice(1)===w.slice(1)||x.t[0]===w[0]?1:0;return shuffle(it.u.items.filter(x=>x.t!==w)).sort((a,b)=>S(b)-S(a)).slice(0,n)};
 // 聽音選圖的選項：優先挑只差一個音的字
 BHP.pairs=(it,all)=>{const seen=new Set(),cand=[...it.u.items,...all].filter(x=>x.img>=0&&!clash(x,it)&&!seen.has(x.t)&&seen.add(x.t)),out=[],S=x=>diff1(x.t,it.t)?2:x.t.slice(1)===it.t.slice(1)||x.t[0]===it.t[0]?1:0;
  for(const x of shuffle(cand).sort((a,b)=>S(b)-S(a))){if(out.length>2)break;if(!out.some(y=>clash(x,y)))out.push(x)}return shuffle([it,...out])};
 KIND.hear=(it,api)=>{const os=shuffle([it,...near(it,2)]);let tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}<p class="ask">這幾個字很像。聽到的是哪一個？</p><div class="opts one">${os.map((o,j)=>`<button class="opt" data-j="${j}"><em>${j+1}</em><span class="w">${esc(o.t)}</span></button>`).join('')}</div>`;bindHear(it);say(it.t);
  const go=j=>{const b=$(`[data-j="${j}"]`);if(!b||b.disabled)return;if(os[j]===it)return api.done(true);b.disabled=true;b.classList.add('bad');api.miss();if(++tries>1)return api.done(false);say(it.t);api.hint('不是這個，再聽一次。')};
  $$('[data-j]').forEach(b=>b.onclick=()=>go(+b.dataset.j));return{own:true,key(e){if(/^[1-3]$/.test(e.key))go(e.key-1)},show(){$('#bd').innerHTML=reveal(it)}}};
 const LOCO='<svg class="loco" viewBox="0 0 64 74" aria-hidden="true"><path d="M5 49h54v9H5z" fill="#44615a"/><path d="M7 27h30v25H7z" fill="#d68a42"/><path d="M36 15h19v37H36z" fill="#427b9e"/><path d="M40 20h11v12H40z" fill="#e8f5fb"/><path d="M13 13h9v15h-9z" fill="#44615a"/><circle cx="17" cy="61" r="8" fill="#33414f"/><circle cx="46" cy="61" r="8" fill="#33414f"/></svg>';
 const bank=u=>[...new Set(u.items.flatMap(i=>[...i.t]))].sort(); // 固定是整課的字母，看不出答案
 const cars=(L,sel,mark)=>`<div class="cars">${LOCO}${L.map((c,j)=>`<button class="car ${c?'':'empty'} ${/[aeiou]/.test(c||'')?'vow':''} ${sel===j?'sel':''} ${mark===j?'new':''}" data-car="${j}" aria-pressed="${sel===j}" aria-label="第 ${j+1} 節車廂${c?'，'+c:'，空的'}">${esc(c||'?')}</button>`).join('')}</div>`;
 const bankHTML=u=>`<div class="bank">${bank(u).map(c=>`<button class="tile" data-c="${c}">${c}</button>`).join('')}</div>`;
 KIND.train=(it,api)=>{const w=it.t;let L=[...w].map(()=>''),cur=0,tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}<p class="ask">聽單字，把字母照順序裝進車廂。</p><div id="cr"></div>${bankHTML(it.u)}`;bindHear(it);say(it.t);
  const draw=()=>{$('#cr').innerHTML=cars(L,cur);$$('[data-car]').forEach(b=>b.onclick=()=>{cur=+b.dataset.car;draw()})};
  const put=c=>{const h=$('#hint');h&&h.remove();L[cur]=c;const e=L.indexOf('');cur=e<0?cur:e;draw()};$$('[data-c]').forEach(b=>b.onclick=()=>put(b.dataset.c));draw();
  return{extra:[['清空',()=>{L=L.map(()=>'');cur=0;draw()}]],own:true,
   check(){if(L.includes(''))return api.hint('還有空的車廂。');if(L.join('')===w)return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=L.findIndex((c,i)=>c!==w[i]);cur=j;say(it.t);draw();api.hint(`第 ${j+1} 節車廂再聽一次。`)},
   key(e){const k=e.key.toLowerCase();if(e.key==='Backspace'){L[cur]='';draw()}else if(bank(it.u).includes(k))put(k)},show(){$('#bd').innerHTML=cars([...w])+reveal(it)}}};
 KIND.swap=(it,api)=>{const from=it.swapFrom,w=it.t,j0=[...w].findIndex((c,i)=>c!==from.t[i]);let cur=null,tries=0;
  $('#bd').innerHTML=`<div class="two">${hearBtn('data-old','原來的字')}<span class="arrow" aria-hidden="true">→</span>${hearBtn('data-hear','新的字')}</div><p class="ask">現在是 <b class="w">${esc(from.t)}</b>。聽新的字，換掉一節車廂。</p><div id="cr"></div><div id="bk"></div>`;bindHear(it);$('[data-old]').onclick=()=>say(from.t);say(it.t);
  const draw=()=>{$('#cr').innerHTML=cars([...from.t],cur);$$('[data-car]').forEach(b=>b.onclick=()=>{cur=+b.dataset.car;draw()});$('#bk').innerHTML=cur==null?'<p class="note">先點要換的那一節。</p>':bankHTML(it.u);$$('[data-c]').forEach(b=>b.onclick=()=>put(b.dataset.c))};
  const put=c=>{const h=$('#hint');h&&h.remove();const L=[...from.t];if(L[cur]===c)return api.hint('要換成不一樣的字母。');L[cur]=c;if(L.join('')===w)return api.done(true);api.miss();if(++tries>1)return api.done(false);api.hint(cur===j0?'車廂選對了，字母再聽一次。':'要換的不是這一節，再聽一次。');if(cur!==j0)cur=null;say(it.t);draw()};draw();
  return{own:true,key(e){const k=e.key.toLowerCase();if(cur!=null&&bank(it.u).includes(k))put(k)},show(){$('#bd').innerHTML=`<p class="ask"><b class="w">${esc(from.t)}</b> → <b class="w">${esc(w)}</b></p>`+cars([...w],null,j0)+reveal(it)}}};
 const writer=(it,api,head,after)=>{let tries=0;
  $('#bd').innerHTML=`${head}${hearBtn('data-hear','聽')}<input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出聽到的字" placeholder="在這裡打字">`;bindHear(it);say(it.t);
  const I=$('#inp');if(matchMedia('(pointer:fine)').matches)I.focus({preventScroll:true});I.oninput=()=>{const h=$('#hint');h&&h.remove()};
  return{own:true,check(){const v=norm(I.value);if(!v){api.hint('先把聽到的字打出來。');return I.focus()}if(right(it,I.value))return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=[...it.t].findIndex((c,i)=>c!==v[i]);say(it.t);api.hint(j>=0&&j<v.length?`第 ${j+1} 個字母再聽一次。`:v.length<it.t.length?'還少字母，再聽一次。':'多打了字母，再聽一次。');I.focus();I.select()},show(ok){I.blur();$('#bd').innerHTML=after(ok)}}};
 KIND.write=(it,api)=>writer(it,api,picBox(it,'s')+'<p class="ask">看圖、聽單字，把字寫出來。</p>',()=>reveal(it));
 KIND.dict=(it,api)=>writer(it,api,'<p class="ask">這次沒有圖。聽單字，把字寫出來。</p>',()=>reveal(it));
 const CHEST='<svg class="chest" viewBox="0 0 120 96" aria-hidden="true"><path d="M10 44C10 18 30 8 60 8s50 10 50 36z" fill="#b9772f"/><rect x="10" y="44" width="100" height="44" rx="5" fill="#d68a42"/><path d="M10 44h100v8H10z" fill="#7a4a1c"/><rect x="50" y="40" width="20" height="24" rx="4" fill="#ffcf3f"/><circle cx="60" cy="51" r="3.500" fill="#7a4a1c"/><path d="M59 52h2v7h-2z" fill="#7a4a1c"/></svg>';
 KIND.rescue=(it,api)=>writer(it,api,`${CHEST}<p class="ask">這個字還沒教過。用剛學的規則拼出來，打開寶箱！</p>`,ok=>`<p class="ask"><b>${ok?'打開寶箱了！':'寶箱先幫你打開，記住這個字'}</b></p>`+reveal(it));
 // 規則：把後面一樣的字排在一起看
 const ruleOf=its=>{const r=its[0].t.slice(1);return its.every(i=>i.t.slice(1)===r)?'-'+r:null};
 const ruleHTML=its=>{const r=ruleOf(its);return `<p class="ask">${r?its.length>1?'看一看、聽一聽，這些字後面都一樣':'這個字後面是':'看一看、聽一聽，這些字中間都是 a'}</p><div class="rule w">${r||'a'}</div>
  <div class="rws">${its.map(i=>`<button class="rw w" data-say="${esc(i.t)}" aria-label="聽 ${esc(i.t)}">${r?`<span>${esc(i.t[0])}</span><b>${esc(i.t.slice(1))}</b>`:`<span>${esc(i.t[0])}</span><b>${esc(i.t[1])}</b><span>${esc(i.t.slice(2))}</span>`}${SPK}</button>`).join('')}</div>`};
 // 分組照教材原本的組別
 const groups=words=>{const out=[];for(const w of words){const g=w.tg||'',l=out.at(-1);l&&l.g===g?l.w.push(w):out.push({g,w:[w]})}return out.map(x=>x.w)};

 /* ---- 排課 ---- */
 const S=(p,k,it,s,x)=>({p,k,id:it.id,...(s?{s}:{}),...x});
 const learnSteps=words=>groups(words).flatMap(g=>{const L=[{p:'learn',k:'rule',ids:g.map(i=>i.id)}];g.forEach((it,j)=>{const f=g.slice(0,j).reverse().find(x=>diff1(x.t,it.t));L.push(f?S('learn','swap',it,null,{f:f.id}):S('learn','train',it))});return L});
 const Q={h:()=>Math.random()<.5?'listen':'hear',r:()=>'choose',m:()=>'mean'};
 // 每個字考兩種：先挑上次答錯的，再挑還沒練過的
 const checkSteps=words=>{const one=words.map(it=>shuffle(['h','r','m']).sort((a,b)=>[1,0,2][lv(it.id,a)]-[1,0,2][lv(it.id,b)]).slice(0,2).map(s=>S('check',Q[s](),it,s,{g:1})));return[...shuffle(one.map(x=>x[0])),...shuffle(one.map(x=>x[1]))]};
 const writeSteps=words=>shuffle(words).map(it=>S('write',lv(it.id,'p')===2?'dict':'write',it,'p',{g:1}));
 // 之前答錯、今天沒排到的字，自動加幾題複習；不算今天的分數
 const reviewSteps=words=>{const mine=new Set(words.map(w=>w.id));return shuffle(words[0].u.items.filter(i=>!mine.has(i.id)&&weak(i.id).length)).slice(0,3).map(it=>{const s=weak(it.id)[0];return S(s==='p'?'write':'check',s==='p'?'write':Q[s](),it,s,{rv:1})})};
 const newPool=(u,skip)=>{const no=new Set(skip);return u.items.filter(i=>!no.has(i.id))};
 const newSteps=(u,skip,n)=>shuffle(newPool(u,skip)).sort((a,b)=>fresh(b.id)-fresh(a.id)).slice(0,n).map(it=>S('new','rescue',it,'p'));
 const acts=(n,others)=>[{id:'learn',count:n},{id:'check',count:2*n},{id:'write',count:n},...(others?[{id:'new',count:Math.min(3,others)}]:[])];
 // 單字帶上它在這本教材的組別（規則卡用）
 const inText=(ids,keys)=>ids.map(id=>{for(const k of keys)for(const[g,ws]of BHP.TEXT[k].groups)if(ws.includes(id))return{...ITEM[id],tg:k+g};return ITEM[id]&&{...ITEM[id]}});
 function lessonSteps(words,skip,A){const n=k=>(A.find(a=>a.id===k)||{count:0}).count,rv=reviewSteps(words);
  return[...(n('learn')?learnSteps(words):[]),...(n('check')?[...checkSteps(words),...rv.filter(s=>s.p==='check')]:[]),...(n('write')?[...writeSteps(words),...rv.filter(s=>s.p==='write')]:[]),...(n('new')?newSteps(words[0].u,skip,n('new')):[])]}

 /* ---- 上課：st={sid,title,label,steps,i,ok:{題號:對錯},redo,sent,words,run?} ---- */
 let st=null,playing=false;
 const keyOf=s=>s.run?'ses-'+s.run.id:'ses-free';
 const keep=()=>{const{run,...x}=st;store.set(keyOf(st),x)};
 const drop=s=>store.set(keyOf(s),null);
 // 還沒存的作答一次送出（一段做完、離開時），省讀寫次數；同一個編號重送不會重複記
 let chain=Promise.resolve();
 const send=(op)=>{const go=()=>BHP.data.saveSkills(BHP.clsId,op).then(w=>{BHP.skills=w});return chain=chain.catch(()=>{}).then(go)};
 const mark=marks=>marks.length?send({opId:'m-'+BHD.newTaskId(),marks}).catch(e=>console.warn(e.message)):Promise.resolve();
 function flush(){const s=st,m=[];let to=s.sent;for(let i=s.sent;i<s.steps.length&&i<s.i;i++){const x=s.steps[i];if(x.s&&!x.redo&&i in s.ok)m.push([x.id,x.s,s.ok[i]]);to=i+1}
  if(to===s.sent)return Promise.resolve();const op={opId:`${s.sid}-${s.sent}-${to}`,marks:m};s.sent=to;keep();return m.length?send(op).catch(e=>console.warn(e.message)):Promise.resolve()}
 const partsOf=s=>[...new Set(s.steps.map(x=>x.p))];
 const paths=()=>{const P=partsOf(st),now=(st.steps[st.i]||{}).p;return P.length<2?'':`<ol class="path">${P.map(p=>`<li class="${p===now?'now':P.indexOf(p)<P.indexOf(now)||!now?'done':''}">${PART[p]}</li>`).join('')}</ol>`};
 function play(){leave();playing=true;const s=st;stage(esc(s.title));$('#src').insertAdjacentHTML('beforebegin','<div id="pth"></div>');$('#quit').textContent='先離開';$('#quit').onclick=()=>{keep();flush();playing=false;home()};
  let K=null,phase=0,missed=false;
  const next=()=>{if(s.i>=s.steps.length){flush();playing=false;return s.done()}
   const x=s.steps[s.i];if(s.i&&s.steps[s.i-1].p!==x.p)flush();phase=0;missed=false;$('#bd').classList.remove('done');setP(s.i+1,s.steps.length);$('#pth').innerHTML=paths();
   if(x.k==='rule'){const its=x.ids.map(i=>ITEM[i]);$('#src').innerHTML=s.label;$('#bd').innerHTML=ruleHTML(its);bindSay();K={check:adv};let j=0;const sayNext=()=>{if(j<its.length){say(its[j++].t);later(sayNext,1100)}};sayNext();foot([['開始拼',adv,'go']]);return}
   const it={...ITEM[x.id],...(x.f?{swapFrom:ITEM[x.f]}:{})};paint(it.u);$('#src').innerHTML=(x.rv?'<b class="tagrv">複習</b>':x.redo?'<b class="tagrv">再試一次</b>':'')+s.label;K=KIND[x.k](it,api(it,x));
   foot([['看答案',()=>finishQ(it,x,false)],...(K.extra||[]),...(K.check?[['檢查',()=>K.check(),'go']]:[])])};
  const adv=()=>{timers.forEach(clearTimeout);timers=[];hush();s.i++;keep();next()};
  const finishQ=(it,x,ok)=>{if(phase)return;phase=1;const good=ok&&!missed;$('#bd').classList.add('done');s.ok[s.i]=good;
   if(!good&&!x.redo&&!x.again){x.again=1;let e=s.i+1;while(e<s.steps.length&&s.steps[e].p===x.p&&s.steps[e].k!=='rule')e++;s.steps.splice(e,0,{...x,redo:1,g:0,again:0})}
   // 這題算做完了：現在就往前存，離開再回來從下一題開始
   s.i++;keep();K.show(ok);say(it.t);if(!K.own&&!$('#bd .zh'))$('#bd').insertAdjacentHTML('beforeend',`<div class="zh">${esc(it.zh)}</div>`);
   const p=document.createElement('p');p.className='msg '+(ok?'ok':'bad');p.setAttribute('role','status');p.textContent=ok?good?'答對了！':x.redo?'這次答對了':'答對了，等一下再練一次':x.redo?'看一下答案，下次再試':'記住答案，等一下會再出現';$('#bd').append(p);
   foot([['聽發音',()=>say(it.t)],['下一題',next,'go']]);p.scrollIntoView({block:'nearest'})};
  const api=(it,x)=>({all:it.u.items,done(ok){finishQ(it,x,ok)},miss(){missed=true},hint(t){let h=$('#hint');if(!h){h=document.createElement('p');h.id='hint';h.className='msg bad';h.setAttribute('role','status');$('#bd').append(h)}h.textContent=t}});
  ctl={next(){phase?next():K&&K.check&&K.check()},prev(){},hear:()=>{const x=s.steps[phase?s.i-1:s.i];x&&x.id&&say(ITEM[x.id].t)},key(e){if(!phase&&K&&K.key)K.key(e)},end(){}};next()}
 const rate=s=>{const g=s.steps.map((x,i)=>[x,s.ok[i]]).filter(([x])=>x.g);return g.length?Math.round(g.filter(x=>x[1]).length/g.length*100):100};
 const wrongOf=s=>[...new Set(s.steps.filter((x,i)=>x.g&&s.ok[i]===false).map(x=>x.id))];
 const why=(s,id)=>[...new Set(s.steps.filter((x,i)=>x.id===id&&x.s&&!x.redo&&s.ok[i]===false).map(x=>SK[x.s]))].join('、');
 const summary=(s,big,msg)=>{const bad=wrongOf(s),nw=s.steps.map((x,i)=>[x,s.ok[i]]).filter(([x])=>x.p==='new'&&!x.redo);
  stage(big);setP(1,1);$('#pn').textContent='';$('#bd').innerHTML=`<div class="score">${ring(rate(s),rate(s)+'<i>%</i>','首次答對')}<div class="sc"><b>${bad.length?'學完了，還有幾個字要加強':'學完了，全部都會！'}</b>${nw.length?`沒教過的字，自己拼對 ${nw.filter(x=>x[1]).length} / ${nw.length} 個`:''}</div></div><div id="saved" role="status"></div>${msg||''}${bad.length?`<div class="rvs">${bad.map(i=>review(ITEM[i],`<p class="note need">要加強：${why(s,i)}</p>`)).join('')}</div>`:''}`;bindSay();ctl={next(){},prev(){}};return bad};
 // 加強：這些字弱在哪一項就練哪一項，都沒有就練寫
 const fixSteps=ids=>ids.flatMap(id=>{const k=weak(id);return(k.length?k:['p']).map(s=>S('one',s==='p'?'write':Q[s](),ITEM[id],s,{g:1}))});
 function open(s){st=s;st.sid=st.sid||BHD.newTaskId();play()}
 const mk=(title,label,steps,words,done)=>({title,label,steps,words,i:0,ok:{},sent:0,done});
 function fix(rid,ids){const s=mk(rid?'訂正':'加強練習',rid?'<b>訂正</b>':'<b>弱在哪裡就練哪裡</b>',fixSteps(ids),ids,()=>{drop(s);const bad=summary(s,rid?'訂正完成':'加強完成'),good=ids.filter(i=>!bad.includes(i));
   const btns=()=>foot([['回書架',home],...(bad.length?[[`再練 ${bad.length} 個字`,()=>fix(rid,bad),'go']]:[])]);btns();if(!rid||!good.length)return;
   const box=$('#saved'),go=()=>BHP.data.contract.commitTaskProgress(rid,BHP.me.id,{type:'correct',ids:good}).then(x=>{box.innerHTML=x.progress&&x.progress.fullyDone?'<p class="msg ok">任務全部完成了！</p>':'<p class="note">訂正存好了，還有字要再訂正。</p>'}).catch(e=>{box.innerHTML=`<p class="msg bad">訂正還沒存好：${esc(e.message)}</p><button class="btn go">再存一次</button>`;$('button',box).onclick=go});go()});open(s)}
 // 自己學：從勾選的字裡，先學還沒學過的
 function free(items){const n=Math.min(8,items.length),seen=items.filter(i=>lv(i.id,'p')<2),w=(seen.length?seen:items).slice(0,n);const s=mk('自己學',`<b>${esc(BHP.curText().full)}</b>`,lessonSteps(w,items.map(i=>i.id),acts(w.length,newPool(w[0].u,items.map(i=>i.id)).length)),w.map(i=>i.id),()=>{drop(s);const bad=summary(s,'學完了');foot([['回書架',home],...(bad.length?[[`加強 ${bad.length} 個字`,()=>fix(null,bad),'go']]:[['再學幾個字',()=>free(items),'go']])])});open(s)}
 // 單項：聽、拼、換、寫
 function one(k,items){const w=shuffle(items).sort((a,b)=>(lv(a.id,k==='h'?'h':'p')===2)-(lv(b.id,k==='h'?'h':'p')===2)).slice(0,10);let L;
  if(k==='h')L=[...w.map(i=>S('one','listen',i,'h',{g:1})),...w.slice(0,5).map(i=>S('one','hear',i,'h',{g:1}))];
  else if(k==='swap'){L=[];for(const i of w){const f=shuffle(i.u.items.filter(x=>diff1(x.t,i.t)))[0];if(f)L.push(S('one','swap',i,'p',{f:f.id,g:1}))}}
  else L=w.map(i=>S('one',k==='train'?'train':lv(i.id,'p')===2?'dict':'write',i,'p',{g:1}));
  if(!L.length)return dialog('<h2>這幾個字不能換音</h2><p>多選幾個字再試試看。</p><div class="row"><button class="btn go" data-close>知道了</button></div>');
  const s=mk(ONE.find(o=>o[0]===k)[1],`<b>${esc(BHP.curText().full)}</b>`,L,w.map(i=>i.id),()=>{drop(s);const bad=summary(s,s.title+'：完成');foot([['回書架',home],...(bad.length?[[`加強 ${bad.length} 個字`,()=>fix(null,bad),'go']]:[['再練一次',()=>one(k,items),'go']])])});open(s)}
 const ONE=[['h','聽一聽','聽單字選圖，再分辨很像的字','listen'],['train','拼一拼','聽單字，用字母列車拼','train'],['swap','換一換','換一個字母，變成新的字','swap'],['write','寫一寫','先看圖寫，熟了只聽音寫','spell']];
 ICO.train='<rect x="2" y="8" width="9" height="8" rx="1.5"/><rect x="13" y="8" width="9" height="8" rx="1.5"/><circle cx="6.500" cy="18.500" r="1.500"/><circle cx="17.500" cy="18.500" r="1.500"/>';ICO.swap='<path d="M4 8h13l-3-3M20 16H7l3 3"/>';
 // 任務：字、題數照派出那天的設定；做到一半離開可以接著做
 async function task(run,role){const C=BHP.data.contract,sp=run.spec,w=inText(sp.wordIds,sp.scope.unitIds),say_=(t,m)=>dialog(`<h2>${t}</h2><p>${esc(m)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`);
  if(w.some(x=>!x))return say_('這項任務的教材有變','請告訴老師重新派。');
  const skip=[...new Set([...sp.wordIds,...(sp.scope.wordIds||[])])],old=store.get('ses-'+run.id,null);
  try{await C.commitTaskProgress(run.id,BHP.me.id,{type:'start'})}catch(e){return say_('現在不能做這項任務',e.message)}
  const s=old&&old.words.join()===sp.wordIds.join()?old:mk(role,`<b>${role}</b> ${sp.scope.unitIds.map(k=>BHP.chip([BHP.TEXT[k].id,BHP.TEXT[k].loc])).join(' ')}`,lessonSteps(w,skip,sp.activities),sp.wordIds);
  s.run=run;s.done=()=>finishTask(s);open(s)}
 async function finishTask(s){const sp=s.run.spec,bad=summary(s,'今天的'+s.title+'完成'),again=sp.requireCorrection;
  const btns=()=>foot([['回書架',home],...(bad.length?[[again?`訂正 ${bad.length} 個字`:`加強 ${bad.length} 個字`,()=>fix(again?s.run.id:null,bad),'go']]:[])]);
  const go=async()=>{const box=$('#saved');box.innerHTML='<p class="note">正在存成績…</p>';foot([]);
   try{await chain.catch(()=>{});const x=await BHP.data.contract.commitTaskProgress(s.run.id,BHP.me.id,{type:'complete',firstTryRate:rate(s),wrongIds:bad,completedActivities:sp.activities});if(!x.applied&&x.reason!=='done')throw Error(x.reason);drop(s);
    if($('#saved')!==box)return;box.innerHTML=`<p class="msg ok">成績存好了，老師看得到。${x.progress.late?'（逾期補做）':''}</p>${x.progress.passed===false?`<p class="note">老師設定的標準是 ${sp.pass.minAccuracy}%，這次還沒達到。</p>`:''}${bad.length&&again?'<p class="ask">訂正完，今天的任務才算完成</p>':''}`;btns()}
   catch(e){if($('#saved')===box){box.innerHTML=`<p class="msg bad">成績還沒存好：${esc(e.message)}。作答都還在，請再按一次。</p>`;foot([['回書架',home],['重新存成績',go,'go']])}}};await go()}
 return{SK,ONE,ITEM,PART,dots,acts,task,fix,free,one,mark,weak,lv,fresh,reveal,playing:()=>playing}
})();
