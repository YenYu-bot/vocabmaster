/* 帳號檢查版（tools/build-unified.cjs --check）才有這一段：登入後先列出「資料庫裡這個帳號是誰、有哪些班」，讓主管、老師、學生自己核對。
   只用 FORMAL.f 的讀取方法；存檔、改密碼由 data/firestore/readonly.mjs 和網頁的 CSP 擋掉。名單按了那一班才讀，不掃全校。 */
const CHECK=(()=>{
 const ROLE={student:'學生',teacher:'老師',admin:'主管'};
 return{page({a,f,page,E,$,go,out}){
  const root=()=>document.getElementById('app'),ids=Object.keys(f.classes),sup=a.role==='admin',stu=a.role==='student',must=!!a.mustChangePassword,cn=c=>f.classes[c]?f.classes[c].name:c;
  const foot=()=>{const n=$('#ckn'),s=f.ad.readStats();if(n)n.textContent=`這次登入讀了 ${s.reads} 份資料，存了 ${s.writes} 次。`};
  const people=L=>L.length?`<ul class="ckp">${L.map(s=>`<li><b>${E(s.name)}</b> <small>${E(s.id)}</small></li>`).join('')}</ul>`:'<p class="note">沒有學生。</p>';
  // 按了才讀；讀完留著，再按一次收起來
  const reveal=(b,read)=>{b.onclick=async()=>{const x=b.closest('li,section').querySelector('.ckb');if(b.dataset.on){x.hidden=!x.hidden;return}b.disabled=true;x.innerHTML='<p class="note">讀取中…</p>';try{x.innerHTML=await read();b.dataset.on='1'}catch(e){x.innerHTML=`<p class="msg bad">${E(f.say(e))}</p>`}finally{b.disabled=false;foot()}}};
  const roster=async c=>{await f.roster(c,true);const L=f.accounts.filter(s=>s.role==='student'&&s.classes.includes(c)).sort((x,y)=>x.id<y.id?-1:1);return `<p><b>${L.length} 位學生</b></p>${people(L)}`};
  page('登入成功，請核對',`<dl class="ckd"><dt>身分</dt><dd id="ckrole">${ROLE[a.role]}</dd><dt>姓名</dt><dd id="ckname">${E(a.name)}</dd><dt>帳號</dt><dd>${E(a.id)}</dd></dl>
   ${must?`<p class="msg bad">這個帳號還沒換過第一次密碼。正式版會先請${stu?'學生換密碼':'老師到教室日誌換密碼'}；檢查版不能換，只看資料。</p>`:''}
   <h3>${sup?'全部班級':stu?'我的班級':'負責的班級'}（${ids.length} 班）</h3>
   ${ids.length?`<ul class="ckc">${ids.map(c=>`<li><div class="row"><span style="flex:1"><b>${E(cn(c))}</b><small>${f.bare(c)?'這一班沒有設定檔，照代號顯示':E(f.classes[c].level)}</small></span>${stu?'':`<button class="btn sm" data-ros="${E(c)}">看名單</button>`}</div><div class="ckb"></div></li>`).join('')}</ul>`:`<p class="note">${stu?'這個學生沒有班級。':'這個帳號沒有負責的班級。'}</p>`}
   ${sup?'<section id="ckt"><h3>老師和負責的班</h3><div class="ckb"></div></section><section><div class="row"><h3 style="flex:1">沒有班級的學生</h3><button class="btn sm" id="cknone">看名單</button></div><div class="ckb"></div></section>':''}
   <p class="note">教材：${f.bookCount()} 本${f.bookCount()?'':'（還沒放進資料庫，現在是 0 本才對）'}</p>
   <div class="row">${must?'':'<button class="btn go" id="ckgo">看新版畫面</button>'}<button class="btn" id="out">登出，換下一個帳號</button></div><p class="note" id="ckn"></p>`);
  root().querySelector('main').classList.add('ckw');
  root().querySelectorAll('[data-ros]').forEach(b=>reveal(b,()=>roster(b.dataset.ros)));$('#out').onclick=out;if(!must)$('#ckgo').onclick=go;
  if(sup){reveal($('#cknone'),async()=>people(await f.noClass()));const x=$('#ckt .ckb');x.innerHTML='<p class="note">讀取中…</p>';
   f.staffList().then(T=>{x.innerHTML=`<ul class="ckc">${T.sort((p,q)=>q.assignedClasses.length-p.assignedClasses.length||(p.id<q.id?-1:1)).map(t=>`<li><b>${E(t.name)}</b> <small>${E(t.id)}</small><span>${t.assignedClasses.map(c=>E(cn(c))).join('、')||'沒有英文班'}</span></li>`).join('')}</ul>`}).catch(e=>{x.innerHTML=`<p class="msg bad">${E(f.say(e))}</p>`}).finally(foot)}
  foot()}}
})();
