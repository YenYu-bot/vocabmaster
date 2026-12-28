/* 三站整合，考試紀錄和每課的通過條件。一場一份（vm_exams），存進資料庫，老師看得到；重考錯字只是練習，不記成績。
   通過一課：只考那一課，10 題以上（字不夠就考全部），答對 80%。老師有設過關測驗的課，看過關測驗。 */
const EXAMS=(()=>{
 const D=BHP.data,me=BHP.me,PASS=80,MIN=10,TTL=6e5,stu=!!me&&me.role==='student',KEY='exl-'+BHP.clsId;let mine=[],busy=null;
 const items=l=>UKEY[l].items.filter(i=>!i.q),need=l=>Math.min(MIN,items(l).length),score=r=>Math.round(r.correct/r.total*100);
 // range：「課的代號（空白隔開）|給人看的課名」。最多 120 個字，放不下的課寫成 +幾課
 const rangeOf=ks=>{const a=[];for(const k of ks){if([...a,k].join(' ').length>90)break;a.push(k)}if(a.length<ks.length)a.push('+'+(ks.length-a.length));return(a.join(' ')+'|'+ks.map(k=>UKEY[k].book.code+' '+UKEY[k].short).join('、')).slice(0,120)};
 const keysOf=r=>String(r.range||'').split('|')[0].split(' ').filter(Boolean),rangeText=r=>keysOf(r).map(k=>k[0]==='+'?`另外 ${k.slice(1)} 課`:UKEY[k]?bname(UKEY[k].book)+' '+UKEY[k].name:'').filter(Boolean).join('、')||String(r.range||'').split('|')[1]||'';
 const best=(L,l)=>L.filter(r=>UKEY[l]&&r.total>=need(l)&&keysOf(r).join()===l).reduce((m,r)=>Math.max(m,score(r)),-1),passed=L=>[...new Set(L.map(r=>keysOf(r).join()))].filter(l=>UKEY[l]&&best(L,l)>=PASS);
 const sort=L=>[...new Map(L.map(r=>[r.id,r])).values()].sort((a,b)=>b.completedAt-a.completedAt),keep=()=>store.set(KEY,{at:Date.now(),L:mine.slice(0,200)});
 const when=r=>{const d=new Date(r.completedAt),p=n=>String(n).padStart(2,'0');return`${p(d.getMonth()+1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`};
 // 考完先放在這台裝置，再存進資料庫；斷線就留著，下次打開再存。同一場的編號固定，不會存成兩份
 const queue=()=>store.get('exq',[]),drop=id=>store.set('exq',queue().filter(x=>x.id!==id));
 const flush=()=>busy=busy||(async()=>{const tried=new Set();let err=null;for(;;){const x=queue().find(x=>!tried.has(x.id));if(!x)return err;tried.add(x.id);
  try{await D.saveExam(x.id,x.rec);drop(x.id);if(x.rec.classId===BHP.clsId){mine=sort([{id:x.id,...x.rec,completedAt:Date.now()},...mine]);keep()}}
  catch(e){err=e;if(['rules','bad-exam','other-class','not-self'].includes(e.reason))store.set('exq',queue().filter(y=>y.id!==x.id||(y.n||0)<4).map(y=>y.id===x.id?{...y,n:(y.n||0)+1}:y))}}})().finally(()=>{busy=null});
 // 自己的紀錄：10 分鐘內不重讀，省讀取次數
 async function load(){if(!stu)return;const c=store.get(KEY,null);if(c&&Array.isArray(c.L))mine=c.L;await flush();if(BHP.formal&&c&&Date.now()-c.at<TTL)return;mine=sort(await D.myExams(BHP.clsId));keep()}
 // 字母課不考整個字的意思和拼字
 const abc=its=>its.length&&its.every(i=>LES.kindOf(i.u)==='letters');BHP.examTypes=(its,ty)=>{ty=ty.filter(BHP.examOK);if(!ty.length)ty=['choose','listen','mean','spell'].filter(BHP.examOK);if(!abc(its))return ty;const t=ty.filter(x=>x==='listen'||x==='choose');return t.length?t:['listen','choose']};
 function done(Q,corr){const ks=[...new Set(Q.map(q=>q.it.u.key))],cs=[...new Set(Q.map(q=>BHP.courseOf(q.it.u.b)))],id=D.newExamId(),rec={studentId:me.id,classId:BHP.clsId,courseId:cs[0],...(cs.length>1?{courseIds:cs}:{}),range:rangeOf(ks),total:Q.length,correct:Q.filter(corr).length,wrongIds:[...new Set(Q.filter(q=>!corr(q)).map(q=>q.it.id))]};
  store.set('exq',[...queue(),{id,rec}]);const l=ks.length===1&&!quizOn(ks[0])?ks[0]:'',s=score(rec),b=$('#bd .score');if(!b)return;
  b.insertAdjacentHTML('afterend',`${l&&rec.total>=need(l)?`<p class="msg ${s>=PASS?'ok':'bad'}" id="expass">${s>=PASS?'這一課通過了！':`答對 ${PASS}% 才算通過這一課。先練錯的字，再考一次。`}</p>`:''}<div id="saved" role="status"></div>`);
  const box=$('#saved'),go=async()=>{box.innerHTML='<p class="note">正在存成績…</p>';const e=await flush();if(!box.isConnected)return;if(!queue().some(x=>x.id===id)&&!e){box.innerHTML='<p class="msg ok">成績存好了，老師看得到。</p>';return}
   if(!queue().some(x=>x.id===id)){box.innerHTML=mine.some(r=>r.id===id)?'<p class="msg ok">成績存好了，老師看得到。</p>':`<p class="msg bad">成績沒有存成：${esc(e.message)}</p>`;return}
   box.innerHTML=`<p class="msg bad">成績還沒存好：${esc(e.message)}　成績留在這台裝置，下次打開會再存一次。</p><button class="btn go">現在再存一次</button>`;$('button',box).onclick=go};go()}
 /* 學生看得到的：課程頁的通過條件、書架上的記號、複習頁的考試紀錄 */
 const quizOn=l=>{const r=RW.of(l);return!!r&&r.conds.some(c=>c.id==='quiz')};
 const badge=l=>!quizOn(l)&&best(mine,l)>=PASS?'<span class="ptb full">考試通過</span>':'';
 const box=l=>{if(quizOn(l)||!need(l))return'';const b=best(mine,l),n=Math.min(items(l).length,ex.n||50);return`<section class="ptbox exb"><h3>這一課的通過條件</h3><p>考試 ${need(l)} 題以上，答對 ${PASS}%。</p><p class="${b>=PASS?'msg ok':'note'}">${b<0?'還沒考過。':b>=PASS?`通過了，最高 ${b} 分。`:`最高 ${b} 分，還差一點。`}</p><button class="btn ${b>=PASS?'':'go'}" id="exgo">考這一課（${n} 題）</button></section>`};
 const start=l=>BHP.load([l]).then(()=>exam(items(l))).catch(e=>dialog(`<h2>現在打不開</h2><p>${esc(e.message)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`));
 const word=i=>LES.ITEM[i]?LES.ITEM[i].t:'',table=(L,n=20)=>`<div class="tw"><table class="rtab ext"><tr><th>時間</th><th>範圍</th><th>分數</th><th>錯的字</th></tr>${L.slice(0,n).map(r=>`<tr><td>${when(r)}</td><td>${esc(rangeText(r))}</td><td><b>${score(r)}</b><small>${r.correct} / ${r.total}</small></td><td>${r.wrongIds.length?r.wrongIds.map(w=>`<span class="w">${esc(word(w))}</span>`).join(' '):'全對'}</td></tr>`).join('')}</table></div>${L.length>n?`<p class="note">只列最近 ${n} 次，總共 ${L.length} 次。</p>`:''}`;
 const card=()=>`<section class="stcard" id="exc"><h2>考試紀錄（${mine.length}）</h2>${queue().length?`<p class="msg bad">有 ${queue().length} 次成績還沒存好，連上網路後會自動再存。</p>`:''}${mine.length?table(mine):'<p class="note">還沒考過。在書架點一課，按「考這一課」。成績會存起來，老師也看得到。</p>'}</section>`;
 return{PASS,load,flush,done,badge,box,start,card,table,score,passed,rangeText,when,word,get mine(){return mine}}
})();
