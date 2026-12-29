/* 三站整合，匯出學生帳號：選班級，做成可以列印的登入卡（姓名、學號、班級、網址、QR code），或下載名單。
   QR code 在這個網頁裡畫，只放網址，不放學號和密碼；名單只用這個人本來就看得到的班。密碼讀不到，卡片上不印。 */
const CARDS=(()=>{
 const LINK='https://www.bhcs.com.tw/english/',SHOW='www.bhcs.com.tw/english',CL=BHP.CLASSES;
 function mount(el,cls){const ids=BHP.data.myClasses();if(!ids.length)return;
  el.insertAdjacentHTML('beforeend',`<section class="stcard" id="crd"><h2>匯出學生帳號和 QR code</h2><p class="note">做成一張一張的登入卡，剪下來發給學生。卡片上有姓名、學號、班級、網址和 QR code，沒有密碼。</p>${ids.length>1?'<div class="row"><button type="button" class="btn sm" id="cral">全部班級</button><button type="button" class="btn sm" id="crno">全部取消</button></div>':''}<div class="ckl">${ids.map(c=>`<label class="ck"><input type="checkbox" name="crc" value="${esc(c)}" ${c===cls?'checked':''}><span>${esc(CL[c].name)}${CL[c].open.length?'':'<small class="note">（還沒排教材）</small>'}</span></label>`).join('')}</div><label class="ck"><input type="checkbox" id="crp">留一格，讓老師手寫密碼</label><div id="crm" role="status"></div><div class="row"><button type="button" class="btn go" id="crgo">做登入卡</button><button type="button" class="btn" id="crcsv">下載名單（Excel 可以開）</button></div></section>`);
  const m=$('#crm',el),tell=(t,ok)=>{m.innerHTML=t?`<p class="msg ${ok?'ok':'bad'}">${esc(t)}</p>`:''},all=on=>$$('[name=crc]',el).forEach(x=>{x.checked=on}),A=$('#cral',el);if(A){A.onclick=()=>all(true);$('#crno',el).onclick=()=>all(false)}
  const run=(b,f)=>{b.onclick=async()=>{const cs=$$('[name=crc]:checked',el).map(x=>x.value);if(!cs.length)return tell('先勾選班級。');b.disabled=true;m.innerHTML='<p class="note">讀取名單中…</p>';try{const L=await list(cs);if(!m.isConnected)return;if(!L.length)return tell('勾選的班級還沒有學生。');tell('');await f(L,cs)}catch(e){tell('沒有做成功：'+e.message)}finally{b.disabled=false}}};
  run($('#crgo',el),L=>show(L,$('#crp',el).checked));
  run($('#crcsv',el),async(L,cs)=>{const T=[['班級','姓名','帳號（學號）','網址'],...L.map(s=>[s.cls.join('、'),s.name,s.id,LINK])];try{tell(await STAFF.saveCsv(`學生帳號_${cs.length>1?cs.length+'班':CL[cs[0]].name}.csv`,T),true)}catch(e){tell('這裡不能下載檔案，請改用「做登入卡」。')}})}
 // 一班一班讀，勾了才讀；同一位學生在兩班，只做一張
 async function list(cs){const by=new Map();for(const c of cs){await BHP.roster(c);for(const s of BHP.data.classStudents(c)){const o=by.get(s.id);if(o)o.cls.push(CL[c].name);else by.set(s.id,{...s,cls:[CL[c].name]})}}return[...by.values()].sort((a,b)=>a.cls[0]===b.cls[0]?a.id.localeCompare(b.id):0)}
 function show(L,pw){const qr=BHD.qrSvg(LINK,'百宏英文的網址'),o=document.createElement('div');o.id='cds';
  o.innerHTML=`<style>@page{size:A4;margin:8mm}</style><div class="cbar"><b>${L.length} 張登入卡</b><button class="btn go" id="cpr">列印</button><button class="btn" id="ccl">關閉</button><p class="note">一張 A4 印 10 張。手機按「列印」後，也可以選「儲存為 PDF」。</p></div><div class="cgrid">${L.map(s=>`<article class="lcard"><div><h3>百宏英文</h3><b class="cn">${esc(s.name)}</b><p>${esc(s.cls.join('、'))}</p><p class="cid"><small>帳號</small>${esc(s.id)}</p><p class="cpw"><small>密碼</small>${pw?'<i></i>':'請問老師'}</p></div><div class="cqr">${qr}<small>掃 QR code，或輸入<br>${SHOW}</small></div></article>`).join('')}</div>`;
  const root=document.documentElement;document.body.append(o);root.classList.add('cdson');scrollTo(0,0);$('#cpr').onclick=()=>print();$('#cpr').focus();
  $('#ccl').onclick=()=>{o.remove();root.classList.remove('cdson');const b=$('#crgo');if(b)b.scrollIntoView({block:'center'})}}
 return{mount,LINK}
})();
