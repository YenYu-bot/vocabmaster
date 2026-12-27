/* 三站整合，學生端：每課獎勵點數、過關測驗。能不能做、批改、領點數都在 rewards.mjs，這裡只有畫面。 */
const RW=(()=>{
 const R=BHP.data.rewards,NAME={main:'主教材任務',extra:'額外練習',quiz:'過關測驗'},ST={open:'還沒拿到',pending:'等老師確認',confirmed:'已得到',rejected:'老師退回'};let mine={lessons:{},confirmed:0,pending:0};
 const refresh=async()=>{mine=await R.mine(BHP.clsId);return mine},of=l=>mine.lessons[l]&&mine.lessons[l].enabled?mine.lessons[l]:null;
 const got=r=>r.conds.filter(c=>c.status==='confirmed').reduce((n,c)=>n+c.points,0);
 const badge=l=>{const r=of(l);if(!r)return'';const g=got(r);return `<span class="ptb ${g>=r.cap?'full':''}">${g?`已得 ${g} / ${r.cap} 點`:`可得 ${r.cap} 點`}</span>`};
 // 這一課的點數條件，和過關測驗的入口
 const box=l=>{const r=of(l);if(!r)return'';return `<section class="ptbox"><h3>這一課可以拿 ${r.cap} 點</h3><ul>${r.conds.map(c=>`<li class="p-${c.status}"><b>${NAME[c.id]}</b><span>${c.id==='quiz'?`答對 ${c.minAccuracy}% 以上`:`每天都做完，平均答對 ${c.minAccuracy}% 以上`}</span><em>${c.points} 點・${ST[c.status]}</em>${c.status==='rejected'&&c.reason?`<small>老師說：${esc(c.reason)}</small>`:''}</li>`).join('')}</ul>${r.conds.some(c=>c.id==='quiz'&&(c.status==='open'||c.status==='rejected'))?'<button class="btn go" id="qzgo">開始過關測驗</button>':''}<p class="note">每一項只能拿一次。自己練習、玩遊戲、重做不會多拿點數。</p></section>`};
 const tell=(h,p)=>dialog(`<h2>${h}</h2><p>${esc(p)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`);
 async function ask(l){let s;try{s=await R.quizState(BHP.clsId,l)}catch(e){return tell('現在不能測驗',e.message)}
  if(s.status==='pending'||s.status==='confirmed'){await refresh();home();return}
  if(!s.live&&!s.left)return tell('今天的測驗次數用完了',`每一課每天可以測驗 ${BHD.QUIZ.perDay} 次。今天先練要加強的字，明天再來。`);
  const d=dialog(`<h2>${s.live?'測驗還沒交卷':'過關測驗'}</h2><ul class="qzr"><li>共 ${s.count} 題，答對 ${s.minAccuracy}% 以上可以拿 ${s.points} 點。</li><li>每題只能答一次，作答中不會說對或錯。</li><li>要在 ${BHD.QUIZ.maxMinutes} 分鐘內做完。離開也算用掉一次。</li><li>答得太快，不會算點數。</li></ul><p class="note">${s.live?'剛才那一次還可以接著做。':`今天還可以測驗 ${s.left} 次。`}</p><div class="row"><button class="btn" data-close>先不要</button><button class="btn go" id="qzs">${s.live?'接著做':'開始'}</button></div>`);
  $('#qzs',d).onclick=async()=>{$('#qzs',d).disabled=true;try{await BHP.load([l]);const q=await R.startQuiz(BHP.clsId,l);d.close();run(l,q)}catch(e){d.close();tell('現在不能測驗',e.message)}}}
 function run(l,{ticket,plan}){leave();const key='qz-'+ticket.id,saved=store.get(key,null),A=saved&&saved.length<=plan.length?saved:[],u=UKEY[l],end=ticket.startedAt+BHD.QUIZ.maxMinutes*6e4;let over=false;
  stage('過關測驗');$('#quit').textContent='離開';$('#quit').onclick=()=>{const d=dialog('<h2>要離開測驗嗎？</h2><p>時間會繼續算。時間內回來可以接著做，不然這一次就用掉了。</p><div class="row"><button class="btn" data-close>繼續作答</button><button class="btn go" id="yes">離開</button></div>');$('#yes',d).onclick=()=>{d.close();over=true;home()}};
  const next=()=>{store.set(key,A);A.length<plan.length?show():send()};
  const show=()=>{const i=A.length,q=plan[i],it=u.by[q.id];setP(i+1,plan.length);$('#src').innerHTML=`<b>${esc(u.name)}</b>`;let v=null;
   const os=(q.options||[]).map(x=>u.by[x]),sp=q.kind==='spell',H=`<button class="spk sm2" data-hear aria-label="聽">${SPK}<span>聽</span></button>`;
   $('#bd').innerHTML=(q.kind==='mean'?`<div class="big w">${esc(it.t)}</div><p class="ask">這個字是什麼意思？</p>`:q.kind==='hear'?`${H}<p class="ask">聽到的是哪一個？</p>`:`${H}<div class="zh">${esc(it.zh)}</div><p class="ask">聽單字，把字寫出來。</p><input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出聽到的字" placeholder="在這裡打字">`)+(sp?'':`<div class="opts ${q.kind==='hear'?'one':''}">${os.map((o,j)=>`<button class="opt" data-j="${j}"><em>${j+1}</em>${q.kind==='mean'?`<span>${esc(o.zh)}</span>`:`<span class="w">${esc(o.t)}</span>`}</button>`).join('')}</div>`);
   if(q.kind!=='mean'){bindHear(it);say(it.t)}
   const go=()=>{const x=sp?$('#inp').value.trim():v;if(!x){let h=$('#hint');if(!h){h=document.createElement('p');h.id='hint';h.className='msg bad';h.setAttribute('role','status');$('#bd').append(h)}h.textContent=sp?'先把聽到的字打出來。':'先選一個答案。';return}A.push(x);next()};
   $$('[data-j]').forEach(b=>b.onclick=()=>{v=os[b.dataset.j].id;$$('[data-j]').forEach(x=>x.classList.toggle('sel',x===b))});
   foot([[i+1<plan.length?'下一題':'交卷',go,'go']]);ctl={next:go,prev(){},hear:()=>q.kind!=='mean'&&say(it.t),key(e){if(!sp&&/^[1-4]$/.test(e.key)){const b=$(`[data-j="${e.key-1}"]`);b&&b.click()}},end(){}}};
  const tick=()=>{if(over||!$('#pn'))return;const left=Math.max(0,Math.ceil((end-Date.now())/6e4));if(Date.now()>=end){over=true;home();return tell('時間到了',`超過 ${BHD.QUIZ.maxMinutes} 分鐘，這一次不算。`)}if(left<=3)$('#src').innerHTML=`<b>${esc(u.name)}</b> 剩 ${left} 分鐘`;setTimeout(tick,15e3)};setTimeout(tick,15e3);
  async function send(){over=true;setP(plan.length,plan.length);$('#bd').innerHTML='<p class="note">交卷中…</p>';foot([]);ctl={next(){},prev(){}};let r;
   try{r=await R.finishQuiz(BHP.clsId,ticket.id,A)}catch(e){if(!['done','expired','no-ticket'].includes(e.reason)){$('#bd').innerHTML=`<p class="msg bad">還沒交出去：${esc(e.message)}。答案都還在，請再按一次。</p>`;foot([['再交一次',send,'go']]);return}store.set(key,null);home();return tell('這一次不能交卷',e.message)}
   store.set(key,null);LES.mark(plan.map((q,i)=>[q.id,{hear:'h',mean:'m',spell:'p'}[q.kind],r.ok[i]]),plan.map(q=>({id:q.id,u:{key:l}})));await refresh();const w=r.reward,s=mine.lessons[l],c=s&&s.conds.find(x=>x.id==='quiz')||{points:0,minAccuracy:0},left=BHD.QUIZ.perDay-r.n;
   const msg=w.ok?`通過了！拿到 ${c.points} 點，等老師確認`:w.reason==='too-fast'?'作答太快，這次不算點數':w.reason==='not-met'?`還差一點，要 ${c.minAccuracy}% 才算通過`:w.reason==='duplicate'?'這一課的測驗點數已經領過了':'這次沒有點數';
   $('#bd').innerHTML=`<div class="score">${ring(r.rate,r.rate+'<i>%</i>','答對')}<div class="sc"><b>${msg}</b>${w.ok?'':left>0?`今天還可以測驗 ${left} 次。先練練下面的字。`:'今天的次數用完了，明天再來。'}</div></div>${r.wrongIds.length?`<div class="rvs">${r.wrongIds.map(i=>review(u.by[i])).join('')}</div>`:''}`;bindSay();
   foot([['回書架',home],...(r.wrongIds.length?[[`加強 ${Math.min(8,r.wrongIds.length)} 個字`,()=>LES.fix(null,r.wrongIds.slice(0,8),l),'go']]:[])])}
  A.length<plan.length?show():send()}
 return{refresh,of,badge,box,ask,get mine(){return mine},NAME,ST,got}
})();
