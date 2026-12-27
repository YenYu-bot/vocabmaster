/* 三站整合，第 1 段（在原版 app.js 之前載入）：示範帳號、班級、每本教材的字表。全部是假帳號，沒有密碼。 */
const BHP=(()=>{
 const ACCOUNTS=[
  {id:'s1',name:'王小明',role:'student',classes:['c3a']},{id:'s2',name:'林小華',role:'student',classes:['c3a']},
  {id:'s4',name:'張小宇',role:'student',classes:['c3a']},{id:'s5',name:'李小安',role:'student',classes:['c3a']},
  {id:'s3',name:'陳小美',role:'student',classes:['c3b']},{id:'s6',name:'黃小樂',role:'student',classes:['c3b']},
  {id:'t1',name:'吳老師',role:'teacher',assignedClasses:['c3a']},{id:'t2',name:'李老師',role:'teacher',assignedClasses:['c3b']},
  {id:'a1',name:'主管',role:'admin',isSuper:true}];
 const CLASSES={c3a:{name:'三年甲班',open:['PL-1-0']},c3b:{name:'三年乙班',open:['PL-1-0']}};
 const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // 資料換過格式，用新的前綴存，舊試用版留下的紀錄不會混進來
 const LS={getItem:k=>localStorage.getItem('bhu3.'+k),setItem:(k,v)=>localStorage.setItem('bhu3.'+k,v),removeItem:k=>localStorage.removeItem('bhu3.'+k)};
 let id=null;try{id=LS.getItem('user')}catch(e){}
 // 教材單元：課的 key＋_＋教材，例如 PL-1-0_FP。字的順序就是那本教材的順序
 const TEXT={};
 for(const u of DATA.units){const key=[u.b,u.u,u.l].join('-'),wid=Object.fromEntries(u.w.map(w=>[w[0],key+'-'+w[2]]));
  for(const t of u.texts)TEXT[key+'_'+t.id]={...t,key:key+'_'+t.id,lesson:key,full:t.name+' '+t.loc,groups:t.groups.map(([l,ws])=>[l,ws.map(w=>wid[w])]),ids:t.groups.flatMap(g=>g[1].map(w=>wid[w]))}}
 const words=DATA.units.flatMap(u=>u.w.map(w=>w[0])),hasClip=t=>!!(AUD.f&&AUD.f[t]||AUD.i&&AUD.i[t]);
 const missing=words.filter(t=>!hasClip(t)),audio=AUD_OK===true&&words.length>0&&!missing.length;
 const data=BHD.createUnifiedData({storage:LS,accounts:ACCOUNTS,classes:CLASSES,
  pool:scope=>{const all=[...new Set((scope.unitIds||[]).flatMap(k=>TEXT[k]?TEXT[k].ids:[]))];return scope.type==='words'?(scope.wordIds.every(i=>all.includes(i))?scope.wordIds.slice():[]):all},
  limits:(k,n)=>!audio?0:k==='learn'||k==='write'?n:k==='check'?2*n:k==='new'?3:0});
 const me=data.signIn(id),clsId=me&&me.role==='student'?me.classes[0]:null,cls=clsId?CLASSES[clsId]:null;
 const texts=l=>Object.values(TEXT).filter(t=>t.lesson===l);
 const T=(b,l)=>Object.values(TEXT).find(t=>t.id===b&&(!l||t.lesson===l));
 const chip=([b,loc])=>`<span class="from" style="--c:${T(b).color}"><b>${safe(T(b).code)}</b>${safe(loc)}</span>`;
 const also=it=>it.u.also&&it.u.also[it.t]||[];
 return{chip,ACCOUNTS,CLASSES,LS,TEXT,texts,me,clsId,cls,data,audio,missing,ns:'v2-'+(me?me.id:'guest')+'-',safe,skills:{},
  img:i=>IMG[i],
  srcLine:it=>`<span class="froms">${it.from.length?'教材 '+it.from.map(chip).join(''):''}${also(it).length?`<small>也出現在 ${safe(also(it).join('、'))}</small>`:''}</span>`,
  wordFrom:it=>safe(it.t),srcBar(){return ''},
  examOK(t){return ['choose','listen','mean','spell'].includes(t)&&(t!=='listen'||audio)},
  bookOpen(b){return !!cls&&cls.open.some(k=>k.startsWith(b+'-'))},
  unitOpen(k){return !!cls&&cls.open.includes(k)},
  closedBook(b){return `<div class="bhp-closed"><b>${safe(b.series)} ${safe(b.vol)}</b><p>第一課驗收後才會加入這本的內容。</p></div>`},
  cover(b){return `<span class="nocv">${safe(b.code)}</span>`},
  started(){},boot(){},lessonView(){return false},pane(){}}
 })();
document.documentElement.classList.toggle('noaud',!BHP.audio);
