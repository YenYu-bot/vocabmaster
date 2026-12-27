/* 三站整合樣板，第 1 段（在原版 app.js 之前載入）：示範帳號、班級、教材來源標示、每課設定。全部是假帳號，沒有密碼。 */
const BHP=(()=>{
 const ACCOUNTS=[
  {id:'s1',name:'王小明',role:'student',classes:['c3a']},{id:'s2',name:'林小華',role:'student',classes:['c3a']},
  {id:'s4',name:'張小宇',role:'student',classes:['c3a']},{id:'s5',name:'李小安',role:'student',classes:['c3a']},
  {id:'s3',name:'陳小美',role:'student',classes:['c3b']},{id:'s6',name:'黃小樂',role:'student',classes:['c3b']},
  {id:'t1',name:'吳老師',role:'teacher',assignedClasses:['c3a']},{id:'t2',name:'李老師',role:'teacher',assignedClasses:['c3b']},
  {id:'a1',name:'主管',role:'admin',isSuper:true}];
 const CLASSES={c3a:{name:'三年甲班',open:['PL-1-0']},c3b:{name:'三年乙班',open:['PL-1-0']}};
 const LESSON={'PL-1-0':{goal:'短母音 a',practice:['flash','listen','choose','chunk','tiles','spell'],games:['memory','rain'],exam:['choose','listen','spell']}};
 const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let id=null;try{id=localStorage.getItem('bhu-user')}catch(e){}
 const words=DATA.units.flatMap(u=>[...u.w,...(u.x||[])].map(w=>w[0]));
 const hasClip=t=>!!(AUD.f&&AUD.f[t]||AUD.i&&AUD.i[t]);
 const missing=words.filter(t=>!hasClip(t)),audio=AUD_OK===true&&words.length>0&&!missing.length;
 const data=BHD.createUnifiedData({storage:localStorage,accounts:ACCOUNTS,classes:CLASSES,
  pool:scope=>{const all=DATA.units.filter(u=>(scope.unitIds||[]).includes([u.b,u.u,u.l].join('-'))).flatMap(u=>u.w.map(w=>({id:[u.b,u.u,u.l,w[2]].join('-'),n:w[2]})).sort((a,b)=>a.n-b.n)).map(x=>x.id);
   return scope.type==='words'?(scope.wordIds.every(i=>all.includes(i))?scope.wordIds.slice():[]):all},
  limits:(k,n)=>k==='rescue'?Math.min(4,...DATA.units.map(u=>(u.x||[]).length)):['flash','hear','train','swap','dict'].includes(k)&&(audio||k==='flash')?n:0});
 const me=data.signIn(id),clsId=me&&me.role==='student'?me.classes[0]:null,cls=clsId?CLASSES[clsId]:null;
 const S=DATA.sources;
 const closed=k=>['listen','hear','train','swap','dict','rescue'].includes(k)&&!audio?'發音還沒確認，暫不出題':'';
 const lessonOf=()=>{for(const k of cls?cls.open:[])if(LESSON[k])return LESSON[k];return null};
 const chip=([b,loc])=>`<span class="from" style="--c:${S[b].color}"><b>${safe(S[b].code)}</b>${safe(loc)}</span>`;
 return{ACCOUNTS,CLASSES,LESSON,me,clsId,cls,data,audio,missing,ns:'u-'+(me?me.id:'guest')+'-',closed,safe,
  img:i=>IMG[i],
  chips:it=>it.from.map(chip).join(''),
  srcLine:it=>`<span class="froms">${it.from.length?'出自 '+it.from.map(chip).join(''):''}</span>`,
  wordFrom:it=>`<span class="wf">${safe(it.t)}${it.from.map(([b])=>`<i style="--c:${S[b].color}" title="${safe(S[b].name)}"></i>`).join('')}</span>`,
  books(u){const n=new Map();u.items.forEach(i=>new Set(i.from.map(x=>x[0])).forEach(b=>n.set(b,(n.get(b)||0)+1)));return Object.keys(S).filter(b=>n.has(b)).map(b=>({id:b,...S[b],n:n.get(b)}))},
  srcBar(b){const us=UNITS.filter(u=>u.b===b&&B.unitOpen(u.key)&&u.items.some(i=>i.from.length));if(!us.length)return'';const L=B.books(us[0]);
   return `<div class="srcbar"><span>只選教材：</span><button class="btn sm" data-src="">全部</button>${L.map(x=>`<button class="btn sm" title="${safe(x.name)}" data-src="${x.id}" style="--c:${x.color}"><i class="dot"></i>${safe(x.code)} ${x.n}</button>`).join('')}</div>`+(us[0].pending&&us[0].pending.length?`<p class="note pend">${safe(us[0].pending.join('、'))} 還沒有錄音，補好才會放進來。</p>`:'')},
  modes(M,g){const L=lessonOf();if(!L)return[];return(g?L.games:L.practice).map(k=>M.find(x=>x[0]===k)).filter(Boolean)},
  examOK(t){const L=lessonOf();return !!L&&L.exam.includes(t)&&!closed(t)},
  bookOpen(b){return !!cls&&cls.open.some(k=>k.startsWith(b+'-'))},
  unitOpen(k){return !!cls&&cls.open.includes(k)},
  closedBook(b){return `<div class="bhp-closed"><b>${safe(b.series)}</b><p>第一課驗收後才會加入這本的內容。</p></div>`},
  cover(b){return `<span class="nocv">${safe(b.code)}</span>`},
  badge(){return ''},advCard(){return ''},started(){},boot(){}}
 })();
const B=BHP;
document.documentElement.classList.toggle('noaud',!BHP.audio);
