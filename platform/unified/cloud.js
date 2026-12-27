/* 試用資料存到哪裡：私人網頁有自己的資料空間時就存那裡，手機、電腦看到同一份，關掉再開也還在；沒有就存在這個瀏覽器。
   每個鍵一份文件，太長就切段（一份最多 256 KB）。只放示範帳號的資料。登入的是誰只記在這台裝置，不同步。 */
const CLOUD=(()=>{
 const COL='trial',LOCAL=k=>k==='bhu4.user',PART=60000,mem={},rev={},parts={},dirty=new Set();let col=null,busy=false,timer=null,again=()=>{},note='';
 const loc=f=>{try{return f(window.localStorage)}catch(e){return null}};
 const say=t=>{note=t;const e=document.getElementById('sync');if(e)e.textContent=t};
 const enc=k=>encodeURIComponent(k).replace(/[%!'()*]/g,c=>c==='%'?'~':'~'+c.charCodeAt(0).toString(16));
 const store={
  getItem(k){if(k in mem)return mem[k];return col&&!LOCAL(k)?null:loc(s=>s.getItem(k))},
  setItem(k,v){v=String(v);if(mem[k]===v)return;mem[k]=v;if(!col||LOCAL(k))loc(s=>s.setItem(k,v));else touch(k)},
  removeItem(k){mem[k]=null;loc(s=>s.removeItem(k));if(col&&!LOCAL(k))touch(k)}};
 const touch=k=>{dirty.add(k);clearTimeout(timer);timer=setTimeout(flush,500)};
 async function flush(){if(busy||!col)return;busy=true;try{while(dirty.size){const k=[...dirty][0],v=mem[k],r=Math.random().toString(36).slice(2,10),n=v==null?1:Math.max(1,Math.ceil(v.length/PART));dirty.delete(k);rev[k]=r;
   try{for(let i=0;i<n;i++)await col.doc(enc(k)+'.'+i).set({k,r,i,n,v:v==null?null:v.slice(i*PART,(i+1)*PART)});say('試用資料已存好，手機和電腦看到同一份。')}
   catch(e){dirty.add(k);say('試用資料還沒存好，會再試一次。先不要關掉。');if(['invalid_argument','quota_exceeded','revoked','not_granted'].includes(e&&e.code)){say('試用資料存不進去，關掉後會不見。');break}await new Promise(f=>setTimeout(f,3000))}}}finally{busy=false}}
 // 讀到別台裝置存的：每一段都到齊、而且是同一次存的才用
 const take=snap=>{const got=[];for(const d of snap.docs){const x=d.data();if(!x||typeof x.k!=='string')continue;(parts[x.k]=parts[x.k]||[])[x.i]=x}
  for(const k in parts){const P=parts[k],h=P[0];if(!h||rev[k]===h.r||dirty.has(k))continue;const L=P.slice(0,h.n);if(L.length<h.n||Array.from(L).some(x=>!x||x.r!==h.r))continue;rev[k]=h.r;const v=h.v==null?null:L.map(x=>x.v).join('');if(mem[k]!==v){mem[k]=v;got.push(k)}}return got};
 async function open(){if(!window.claude||!window.claude.use)return;
  const late=(p,ms)=>Promise.race([p,new Promise(f=>setTimeout(()=>f(null),ms))]),db=await late(window.claude.use('db').catch(()=>null),9000);
  if(!db)return say('這次連不上試用資料，現在做的關掉後會不見。請重新打開一次。');const c=db.collection(COL);
  const first=await late(new Promise(ok=>{let on=false;c.onSnapshot(s=>{if(!on){if(s.metadata.fromCache)return;on=true;return ok(s)}if(!col)return;const g=take(s).filter(k=>k.includes('.synthetic.'));if(g.length)again()},()=>{if(!on)ok(null);else say('和其他裝置的同步中斷了，請重新打開。')})}),9000);
  if(!first)return say('這次連不上試用資料，現在做的關掉後會不見。請重新打開一次。');
  take(first);col=c;say('試用資料已存好，手機和電腦看到同一份。');
  // 第一次用：把這個瀏覽器原本留著的試用資料帶過去
  if(!first.docs.length)loc(s=>{for(let i=0;i<s.length;i++){const k=s.key(i);if(k.startsWith('bhu4.')&&!LOCAL(k)){mem[k]=s.getItem(k);touch(k)}}})}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
 return{stale:false,page:'',store,open,note:()=>say(note),onRemote:f=>{again=f}}
})();
