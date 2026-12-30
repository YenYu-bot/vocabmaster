/* 三站整合，第 2 段（在 app.js 之後）：一套學習流程。
   拼讀：認識（看出規則 → 拼出單字 → 換音變新字）→ 練一練（聽、讀、意思混著出）→ 寫一寫 → 挑戰沒學過的字。
   字母：認大小寫、字母名、單字開頭的聲音 → 聽一聽、找開頭 → 補上字母。
   主題單字、國高中：看圖或例句認識 → 拼出來（片語排順序）→ 聽、讀、意思 → 寫一寫。
   每個字只有一份學習狀況（聽 h、讀 r、意思 m、拼 p），任務、自己練、遊戲、考試都記在同一份。 */
const LES=(()=>{
 const PART={abc:'先學',ear:'分辨',card:'先學',rev:'複習',learn:'拼一拼',check:'練一練',write:'寫一寫',new:'挑戰新字',one:'加強練習'};
 const SK={h:'聽',r:'讀',m:'意思',p:'拼'};
 const ITEM=Object.fromEntries([...UNITS.filter(u=>!BHP.unitOpen(u.key)).reverse(),...UNITS.filter(u=>BHP.unitOpen(u.key)).reverse()].flatMap(u=>u.items.slice().reverse()).map(i=>[i.id,i])); // 同一個字在好幾課：用自己有開放的、最前面那一課的
 const at=(id,k)=>k&&UKEY[k]&&UKEY[k].by[id]||ITEM[id],kindOf=u=>u.kind||BHP.BK[u.b].kind;
 const lv=(id,k)=>BHD.level(BHP.skills,id,k),weak=id=>BHD.weakSkills(BHP.skills,id),fresh=id=>BHD.SKILLS.every(k=>!lv(id,k));
 const dots=(id,words=BHP.skills)=>`<span class="sk4">${BHD.SKILLS.map(k=>{const l=BHD.level(words,id,k);return `<i class="k${l}" title="${SK[k]}：${['還沒練','要加強','會了'][l]}">${SK[k]}</i>`}).join('')}</span>`;

 /* ---- 拆字：這一課教的字母組合合成一節，例如 rain → r・ai・n ---- */
 const DIG=['tch','sh','ch','th','wh','ph','ck','qu','ll','ss','ff','zz'],lab=l=>l.replace(/\(.*?\)|（.*?）/g,'').split('/').map(x=>x.trim().toLowerCase()).filter(Boolean);
 const PATS={},patsOf=u=>PATS[u.key]=PATS[u.key]||[...new Set(u.texts.flatMap(t=>t.groups.flatMap(g=>/Expand/.test(g[0])?[]:lab(g[0]))))].sort((a,b)=>b.length-a.length);
 const SEG={},seg=it=>{const w=core(it.t),k=it.u.key+'|'+w;if(SEG[k])return SEG[k];if(it.sp)return SEG[k]=it.sp;const kind=kindOf(it.u),P=kind==='letters'?[]:[...new Set([...(kind==='phonics'?patsOf(it.u).filter(p=>p.length>1&&/^[a-z]+$/.test(p)):[]),...DIG])].sort((a,b)=>b.length-a.length),out=[],L=w.toLowerCase();
  for(let i=0;i<w.length;){const p=P.find(x=>L.startsWith(x,i)),n=p?p.length:1;out.push(w.slice(i,i+n));i+=n}return SEG[k]=out};
 const diff1=(a,b)=>{const x=seg(a),y=seg(b);return x.length===y.length&&x.filter((c,i)=>c!==y[i]).length===1};
 // 把這一課教的地方標出來：先用這一組的標題，延伸字再從整課的規則裡找
 const mark1=(t,p)=>{const L=t.toLowerCase(),e=esc,cut=(i,n)=>`<span>${e(t.slice(0,i))}</span><b>${e(t.slice(i,i+n))}</b><span>${e(t.slice(i+n))}</span>`;
  if(p[0]==='-')return L.length>p.length-1&&L.endsWith(p.slice(1))?cut(t.length-p.length+1,p.length-1):'';
  if(/^[aeiou]_e$/.test(p)){const m=new RegExp(p[0]+'[^aeiou]+e$').exec(L);return m?`<span>${e(t.slice(0,m.index))}</span><b>${e(t[m.index])}</b><span>${e(t.slice(m.index+1,-1))}</span><b>${e(t.slice(-1))}</b>`:''}
  if(p.includes('_')){const m=/i(?=[^aeiou]{2})/.exec(L);return m?cut(m.index,1):''}const i=L.indexOf(p);return i<0?'':cut(i,p.length)};
 const hl=(it,l)=>{if(it.sp)return it.sp.map((c,i)=>i%2?`<b>${esc(c)}</b>`:`<span>${esc(c)}</span>`).join('<i class="dotc">・</i>');for(const p of [...(l&&!/Expand/.test(l)?lab(l):[]),...patsOf(it.u)]){const h=mark1(it.t,p);if(h)return h}return `<span>${esc(it.t)}</span>`};
 const hearBtn=(id,t)=>`<button class="spk sm2" ${id} aria-label="${t}">${SPK}<span>${t}</span></button>`;
 // 有同音字的字，只聽聲音分不出來，要給中文
 const sense=it=>BHD.hasHomophone(core(it.t))?`<p class="ask">意思是「${esc(it.zh)}」</p>`:'';
 const reveal=it=>`${picBox(it,'s')}<div class="big w">${esc(it.t)}</div><div class="zh">${esc(it.zh)}</div>${BHP.srcLine(it)}`;

 /* ---- 題目 ---- */
 const same=(a,b)=>norm(core(a.t))===norm(core(b.t))||BHD.sameSound(core(a.t),core(b.t));
 const near=(it,n)=>{const w=it.t,S=x=>diff1(x,it)?2:x.t.slice(1)===w.slice(1)||x.t[0]===w[0]?1:0,seen=[];return shuffle(it.u.items.filter(x=>!same(x,it)&&!seen.some(y=>same(x,y))&&seen.push(x))).sort((a,b)=>S(b)-S(a)).slice(0,n)};
 // 聽音選圖的選項：優先挑只差一個音的字
 BHP.pairs=(it,all)=>{const seen=new Set(),cand=[...it.u.items,...all].filter(x=>x.img>=0&&!clash(x,it)&&!same(x,it)&&!seen.has(x.t)&&seen.add(x.t)),out=[],S=x=>diff1(x,it)?2:x.t.slice(1)===it.t.slice(1)||x.t[0]===it.t[0]?1:0;
  for(const x of shuffle(cand).sort((a,b)=>S(b)-S(a))){if(out.length>2)break;if(!out.some(y=>clash(x,y)))out.push(x)}return shuffle([it,...out])};
 KIND.hear=(it,api)=>{const os=shuffle([it,...near(it,2)]);let tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}<p class="ask">這幾個字很像。聽到的是哪一個？</p><div class="opts one">${os.map((o,j)=>`<button class="opt" data-j="${j}"><em>${j+1}</em><span class="w">${esc(o.t)}</span></button>`).join('')}</div>`;bindHear(it);say(it.t);
  const go=j=>{const b=$(`[data-j="${j}"]`);if(!b||b.disabled)return;if(os[j]===it)return api.done(true);b.disabled=true;b.classList.add('bad');api.miss();if(++tries>1)return api.done(false);say(it.t);api.hint('不是這個，再聽一次。')};
  $$('[data-j]').forEach(b=>b.onclick=()=>go(+b.dataset.j));return{own:true,key(e){if(/^[1-3]$/.test(e.key))go(e.key-1)},show(){$('#bd').innerHTML=reveal(it)}}};
 const LOCO='<svg class="loco" viewBox="0 0 64 74" aria-hidden="true"><path d="M5 49h54v9H5z" fill="#44615a"/><path d="M7 27h30v25H7z" fill="#d68a42"/><path d="M36 15h19v37H36z" fill="#427b9e"/><path d="M40 20h11v12H40z" fill="#e8f5fb"/><path d="M13 13h9v15h-9z" fill="#44615a"/><circle cx="17" cy="61" r="8" fill="#33414f"/><circle cx="46" cy="61" r="8" fill="#33414f"/></svg>';
 // 可以選的車廂：這個字要用的，加上同一課其他字的，最多 12 個，照字母順序排，看不出答案
 const bank=it=>{const mine=[...new Set(seg(it))],more=[...new Set(it.u.items.flatMap(seg))].filter(c=>!mine.includes(c)&&/^[a-z]+$/i.test(c)),h=c=>[...(it.id+c)].reduce((a,x)=>(a*31+x.charCodeAt(0))>>>0,7);return[...mine,...more.sort((a,b)=>h(a)-h(b)).slice(0,Math.max(3,12-mine.length))].sort()};
 const cars=(L,sel,mark)=>`<div class="cars">${LOCO}${L.map((c,j)=>`<button class="car ${c?'':'empty'} ${/^[aeiou]/i.test(c||'')?'vow':''} ${sel===j?'sel':''} ${mark===j?'new':''}" data-car="${j}" aria-pressed="${sel===j}" aria-label="第 ${j+1} 節車廂${c?'，'+esc(c):'，空的'}">${esc(c||'?')}</button>`).join('')}</div>`;
 const bankHTML=it=>`<div class="bank">${bank(it).map(c=>`<button class="tile" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
 KIND.train=(it,api)=>{const W=seg(it),a=art(it.t);let L=W.map(()=>''),cur=0,tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}<p class="ask">聽單字，把字母照順序裝進車廂。</p>${sense(it)}${a?`<div class="w artw">${esc(a)}</div>`:''}<div id="cr"></div>${bankHTML(it)}`;bindHear(it);say(it.t);
  const draw=()=>{$('#cr').innerHTML=cars(L,cur);$$('[data-car]').forEach(b=>b.onclick=()=>{cur=+b.dataset.car;draw()})};
  const put=c=>{const h=$('#hint');h&&h.remove();L[cur]=c;const e=L.indexOf('');cur=e<0?cur:e;draw()};$$('[data-c]').forEach(b=>b.onclick=()=>put(b.dataset.c));draw();
  return{extra:[['清空',()=>{L=L.map(()=>'');cur=0;draw()}]],own:true,
   check(){if(L.includes(''))return api.hint('還有空的車廂。');if(L.join('')===W.join(''))return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=L.findIndex((c,i)=>c!==W[i]);cur=j;say(it.t);draw();api.hint(`第 ${j+1} 節車廂再聽一次。`)},
   key(e){const k=e.key.toLowerCase();if(e.key==='Backspace'){L[cur]='';draw()}else if(bank(it).includes(k))put(k)},show(){$('#bd').innerHTML=cars(W)+reveal(it)}}};
 KIND.swap=(it,api)=>{const from=it.swapFrom,W=seg(it),O=seg(from),j0=W.findIndex((c,i)=>c!==O[i]);let cur=null,tries=0;
  $('#bd').innerHTML=`<div class="two">${hearBtn('data-old','原來的字')}<span class="arrow" aria-hidden="true">→</span>${hearBtn('data-hear','新的字')}</div><p class="ask">現在是 <b class="w">${esc(from.t)}</b>。聽新的字，換掉一節車廂。</p>${sense(it)}<div id="cr"></div><div id="bk"></div>`;bindHear(it);$('[data-old]').onclick=()=>say(from.t);say(it.t);
  const draw=()=>{$('#cr').innerHTML=cars(O,cur);$$('[data-car]').forEach(b=>b.onclick=()=>{cur=+b.dataset.car;draw()});$('#bk').innerHTML=cur==null?'<p class="note">先點要換的那一節。</p>':bankHTML(it);$$('[data-c]').forEach(b=>b.onclick=()=>put(b.dataset.c))};
  const put=c=>{const h=$('#hint');h&&h.remove();const L=[...O];if(L[cur]===c)return api.hint('要換成不一樣的。');L[cur]=c;if(L.join('')===W.join(''))return api.done(true);api.miss();if(++tries>1)return api.done(false);api.hint(cur===j0?'車廂選對了，再聽一次要換成什麼。':'要換的不是這一節，再聽一次。');if(cur!==j0)cur=null;say(it.t);draw()};draw();
  return{own:true,key(e){const k=e.key.toLowerCase();if(cur!=null&&bank(it).includes(k))put(k)},show(){$('#bd').innerHTML=`<p class="ask"><b class="w">${esc(from.t)}</b> → <b class="w">${esc(it.t)}</b></p>`+cars(W,null,j0)+reveal(it)}}};
 // 片語：把打散的字排回順序
 KIND.order=(it,api)=>{const W=it.t.split(' '),T=(()=>{let x=shuffle(W.map((t,i)=>({t,i})));if(x.map(y=>y.t).join(' ')===it.t)x=[...x.slice(1),x[0]];return x})();let P=[],tries=0;
  $('#bd').innerHTML=`${hearBtn('data-hear','聽')}${picBox(it,'s')}<p class="ask">聽一聽，照順序點單字。</p><div class="ordl w" id="ol"></div><div class="bank wide2" id="ot"></div>`;bindHear(it);say(it.t);
  const draw=()=>{$('#ol').innerHTML=P.map((p,j)=>`<button class="tile" data-p="${j}">${esc(T[p].t)}</button>`).join('')||'<span class="note">點下面的字</span>';$('#ot').innerHTML=T.map((x,j)=>`<button class="tile" data-o="${j}" ${P.includes(j)?'disabled':''}>${esc(x.t)}</button>`).join('');$$('[data-o]').forEach(b=>b.onclick=()=>{const h=$('#hint');h&&h.remove();P.push(+b.dataset.o);draw()});$$('[data-p]').forEach(b=>b.onclick=()=>{P.splice(+b.dataset.p,1);draw()})};draw();
  return{extra:[['清空',()=>{P=[];draw()}]],own:true,check(){if(P.length<T.length)return api.hint('還有字沒放上去。');if(P.map(p=>T[p].t).join(' ')===it.t)return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=P.findIndex((p,i)=>T[p].t!==W[i]);P=P.slice(0,j);say(it.t);draw();api.hint(`第 ${j+1} 個字開始再聽一次。`)},show(){$('#bd').innerHTML=reveal(it)}}};
 /* 字母課：大小寫、字母名、單字裡的聲音 */
 const LET={},letOf=it=>{const k=it.u.key;LET[k]=LET[k]||Object.fromEntries(it.u.texts.flatMap(t=>t.groups.flatMap(([l,ws])=>ws.map(w=>[w,l]))));return LET[k][it.t]},ABC=[...'abcdefghijklmnopqrstuvwxyz'];
 // 聲音會混淆的字母不放在一起
 const MIXL={c:'kqs',k:'cq',q:'ck',g:'j',j:'g',s:'cz',z:'s',x:'ksz',e:'ia',i:'ey',y:'i',u:'ao',a:'ueo',o:'ua',f:'v',v:'f'};
 const spot=it=>{const l=letOf(it)[1],i=it.t.toLowerCase().indexOf(l);return{l,i,where:i===0?'開頭':i===it.t.length-1?'結尾':'裡面'}};
 const letters=(l,n,no='')=>shuffle([l,...shuffle(ABC.filter(c=>c!==l&&!no.includes(c))).slice(0,n-1)]);
 const pickL=(it,api,head,os,show,up)=>{let tries=0;$('#bd').innerHTML=head+`<div class="opts lets">${os.map((c,j)=>`<button class="opt" data-j="${j}" data-l="${c}"><span class="w">${up?c.toUpperCase():c}</span></button>`).join('')}</div>`;bindHear(it);const l=spot(it).l;
  const go=j=>{const b=$(`[data-j="${j}"]`);if(!b||b.disabled)return;if(os[j]===l)return api.done(true);b.disabled=true;b.classList.add('bad');api.miss();if(++tries>1)return api.done(false);api.hint('不是這個，再試一次。')};$$('[data-j]').forEach(b=>b.onclick=()=>go(+b.dataset.j));
  return{own:true,key(e){const j=os.indexOf(e.key.toLowerCase());if(j>=0)go(j)},show}};
 // 字母的名字（A 唸 ay）和常見的發音（apple 開頭的音）分開教，每張卡、每一題都標明是哪一種
 const TAG={n:'<p class="ltag n">字母的名字</p>',s:'<p class="ltag s">常見的發音</p>'};
 KIND.case=(it,api)=>{const{l}=spot(it),K=pickL(it,api,`${TAG.n}<div class="rule w">${l.toUpperCase()}</div><p class="ask">這個大寫字母，小寫是哪一個？</p>`,letters(l,4),()=>{$('#bd').innerHTML=`<div class="rule w">${l.toUpperCase()} ${l}</div>`});say('@'+l);return K};
 // 聽字母音選字母
 KIND.snd=(it,api)=>{const{l}=spot(it),K=pickL(it,api,`${TAG.s}${hearBtn('data-snd','聽發音')}<p class="ask">這是哪個字母的發音？</p>`,letters(l,4,MIXL[l]),()=>{$('#bd').innerHTML=`<div class="rule w">${l.toUpperCase()} ${l}</div>`});$('[data-snd]').onclick=()=>say('#'+l);say('#'+l);return K};
 KIND.nm=(it,api)=>{const{l}=spot(it),K=pickL(it,api,`${TAG.n}${hearBtn('data-snd','聽名字')}<p class="ask">這是哪個字母的名字？</p>`,letters(l,4),()=>{$('#bd').innerHTML=`<div class="rule w">${l.toUpperCase()} ${l}</div>`});$('[data-snd]').onclick=()=>say('@'+l);say('@'+l);return K};
 // 剛才聽到的是名字，還是發音？
 KIND.which=(it,api)=>{const{l}=spot(it),s=it.v+l,L=[['@','字母的名字'],['#','常見的發音']];$('#bd').innerHTML=`<div class="rule w">${l.toUpperCase()} ${l}</div>${hearBtn('data-snd','再聽一次')}<p class="ask">剛才聽到的，是字母的名字，還是它的發音？</p><div class="opts one which">${L.map(([k,t],j)=>`<button class="opt" data-j="${j}" data-v="${k}"><em>${j+1}</em><span>${t}</span></button>`).join('')}</div>`;$('[data-snd]').onclick=()=>say(s);say(s);
  const go=j=>{if(L[j][0]===it.v)return api.done(true);api.miss();api.done(false)};$$('[data-j]').forEach(b=>b.onclick=()=>go(+b.dataset.j));return{own:true,key(e){if(/^[12]$/.test(e.key))go(e.key-1)},show(){$('#bd').innerHTML=`${it.v==='@'?TAG.n:TAG.s}<div class="rule w">${l.toUpperCase()} ${l}</div><div class="row two2"><button class="btn sm" data-say="@${l}">${SPK} 聽名字</button><button class="btn sm" data-say="#${l}">${SPK} 聽發音</button></div>`;bindSay()}}};
 KIND.first=(it,api)=>{const{l,where}=spot(it);const K=pickL(it,api,`${TAG.s}${hearBtn('data-hear','聽')}${picBox(it,'s')}<p class="ask">聽單字，${where}是哪個字母的發音？</p>`,letters(l,4,MIXL[l]),()=>{$('#bd').innerHTML=`<div class="rule w">${l.toUpperCase()} ${l}</div>`+reveal(it)},true);say(it.t);return K};
 KIND.fill=(it,api)=>{const{l,i}=spot(it),w=it.t;const K=pickL(it,api,`${hearBtn('data-hear','聽')}${picBox(it,'s')}<p class="ask">聽單字，補上少掉的字母。</p><div class="big w">${esc(w.slice(0,i))}<u class="gap">&nbsp;&nbsp;</u>${esc(w.slice(i+1))}</div>`,letters(l,6,MIXL[l]).sort(),()=>{$('#bd').innerHTML=reveal(it)});say(it.t);return K};
 const writer=(it,api,head,after)=>{let tries=0;
  $('#bd').innerHTML=`${head}${hearBtn('data-hear','聽')}<input id="inp" class="spin" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="打出聽到的字" placeholder="在這裡打字">`;bindHear(it);say(it.t);
  const I=$('#inp');if(matchMedia('(pointer:fine)').matches)I.focus({preventScroll:true});I.oninput=()=>{const h=$('#hint');h&&h.remove()};
  return{own:true,check(){const v=norm(I.value),W=norm(core(it.t));if(!v){api.hint('先把聽到的字打出來。');return I.focus()}if(right(it,I.value))return api.done(true);api.miss();if(++tries>1)return api.done(false);const j=[...W].findIndex((c,i)=>c!==v[i]);say(it.t);api.hint(j>=0&&j<v.length?`第 ${j+1} 個字母再聽一次。`:v.length<W.length?'還少字母，再聽一次。':'多打了字母，再聽一次。');I.focus();I.select()},show(ok){I.blur();$('#bd').innerHTML=after(ok)}}};
 KIND.write=(it,api)=>writer(it,api,picBox(it,'s')+(it.ex&&gapEx(it)?`<p class="exs">${gapEx(it)}</p>`:'')+`<p class="ask">${it.img>=0?'看圖、':''}聽單字，把字寫出來。</p>${sense(it)}`,()=>reveal(it));
 KIND.dict=(it,api)=>writer(it,api,`<p class="ask">${BHD.hasHomophone(core(it.t))?`聽單字，把字寫出來。意思是「${esc(it.zh)}」。`:'這次沒有圖。聽單字，把字寫出來。'}</p>`,()=>reveal(it));
 const CHEST='<svg class="chest" viewBox="0 0 120 96" aria-hidden="true"><path d="M10 44C10 18 30 8 60 8s50 10 50 36z" fill="#b9772f"/><rect x="10" y="44" width="100" height="44" rx="5" fill="#d68a42"/><path d="M10 44h100v8H10z" fill="#7a4a1c"/><rect x="50" y="40" width="20" height="24" rx="4" fill="#ffcf3f"/><circle cx="60" cy="51" r="3.500" fill="#7a4a1c"/><path d="M59 52h2v7h-2z" fill="#7a4a1c"/></svg>';
 KIND.rescue=(it,api)=>writer(it,api,`${CHEST}<p class="ask">這個字還沒教過。用剛學的規則拼出來，打開寶箱！${BHD.hasHomophone(core(it.t))?`<br>意思是「${esc(it.zh)}」。`:''}</p>`,ok=>`<p class="ask"><b>${ok?'打開寶箱了！':'寶箱先幫你打開，記住這個字'}</b></p>`+reveal(it));
 // 例句：練寫字時把這個字挖空
 const exRe=t=>new RegExp('\\b'+t.replace(/[^a-z ]/gi,'')+'\\b','i'),exHit=it=>{const x=exRe(it.t);if(x.test(it.ex))return x;const b=it.t.replace(/[ey]$/i,'');return b.length>2&&/^[a-z]+$/i.test(b)?new RegExp('\\b'+b+'[a-z]{0,5}\\b','i'):x},
  // 例句裡把答案挖空（seize 也要挖掉 seized）；找不到就不放例句，免得答案露出來
  gapEx=it=>exHit(it).test(it.ex)?esc(it.ex).replace(new RegExp(exHit(it).source,'gi'),'<u class="gap">&nbsp;&nbsp;&nbsp;&nbsp;</u>'):'';
 // 規則卡：把一樣的地方標出來
 // 每個音＝[音檔, 按鈕上寫的字]：-an 就播整段 an，不可只播母音 a
 const sndOf=gs=>(gs||[]).filter(([k])=>AUD.f['#'+k]);
 const ruleHTML=(its,l,gs)=>{const p=lab(l||'')[0]||'',sfx=p[0]==='-',big=/Expand/.test(l)||!p?'':l.replace(/\(.*?\)|（.*?）/g,'').trim(),how=(/（(.*?)）/.exec(l)||[])[1],snd=sndOf(gs);
  return `${big?`<div class="rule w ${big.length>7?'long':''}">${esc([...new Set(big.split('/').map(x=>x.trim()))].join('、'))}</div>`:''}${snd.length?`<div class="sndb">${snd.map(([k,l])=>`<button class="btn sm" data-say="#${k}" aria-label="聽 ${esc(l)} 的音">${SPK} 聽 ${esc(l)}</button>`).join('')}</div>`:''}${how?`<p class="note">${esc(how)}</p>`:''}<p class="ask">${big?its.every(i=>i.sp)?'一塊一塊唸，再合起來':sfx&&its.length>1?'看一看、聽一聽，這些字後面都一樣':'看一看、聽一聽，找出一樣的地方':'這些字也用一樣的規則'}</p>${its[0].u.rule?`<p class="note rl2">${esc(its[0].u.rule)}</p>`:''}
  <div class="rws">${its.map(i=>`<button class="rw w" data-say="${esc(i.t)}" aria-label="聽 ${esc(i.t)}">${hl(i,l)}${SPK}</button>`).join('')}</div>`};
 // 一張卡只教一件事：先認名字，再認常見的發音。單字不自動唸，想聽再點
 const abcHTML=its=>{const l=letOf(its[0]);return `${TAG.n}<button class="abc w" data-say="@${l[1]}" aria-label="聽字母 ${l[0]} 的名字"><b>${l[0]}</b><b>${l[1]}</b>${SPK}</button><p class="ask">大寫 ${l[0]}、小寫 ${l[1]}。這個字母的名字這樣唸。</p>`};
 const absHTML=its=>{const s=spot(its[0]),l=s.l,has=!!AUD.f['#'+l];return `${TAG.s}<button class="abc snd w" data-say="${has?'#'+l:esc(its[0].t)}" aria-label="聽 ${l} 的發音"><b>${l}</b>${SPK}</button><p class="ask">${has?`在單字裡，${l} 常常這樣唸。`:`聽單字${s.where}，${l} 的發音。`}</p><p class="note">點單字聽聽看，找出 ${l} 的發音。</p><div class="rws">${its.map(i=>{const k=spot(i).i;return `<button class="rw w pw" data-say="${esc(i.t)}" aria-label="聽 ${esc(i.t)}">${thumb(i)}<span>${esc(i.t.slice(0,k))}</span><b>${esc(i.t[k])}</b><span>${esc(i.t.slice(k+1))}</span></button>`}).join('')}</div>`};
 // 一批字母都學完，先自己點來聽，準備好了才練
 const allHTML=(its,v)=>`${v==='@'?TAG.n:TAG.s}<p class="ask">${v==='@'?'這幾個字母的名字，再點來聽一次。':'這幾個字母的發音，再點來聽一次。'}</p><div class="allb">${its.map(it=>{const s=spot(it),L=s.l.toUpperCase();return v==='@'?`<button class="abc w" data-say="@${s.l}" aria-label="聽字母 ${L} 的名字"><b>${L}</b><b>${s.l}</b>${SPK}</button>`:`<button class="abc snd w" data-say="${AUD.f['#'+s.l]?'#'+s.l:esc(it.t)}" aria-label="聽 ${s.l} 的發音"><b>${s.l}</b>${SPK}</button>`}).join('')}</div><p class="note">都記得了，就開始練。</p>`;
 // 課程頁最上面的字母表：不用開始練習，點了就能聽
 const lettersHTML=(u,t)=>{const its=t.groups.map(([l,ws])=>u.by[ws[0]]).filter(Boolean);return kindOf(u)!=='letters'?'':`<section class="ltp"><h3>先學字母</h3><p class="note">每個字母有自己的名字，在單字裡又有常見的發音，兩個不一樣。</p><div class="ltl">${its.map(it=>{const l=spot(it).l;return `<div class="lt1"><div class="w"><b>${l.toUpperCase()}</b> <b>${l}</b></div><button class="btn sm n" data-say="@${l}" aria-label="聽 ${l} 的名字">${SPK}名字</button>${DATA.snd?`<button class="btn sm s" data-say="#${l}" aria-label="聽 ${l} 的發音">${SPK}發音</button>`:''}</div>`}).join('')}</div><button class="btn go" id="ltgo">開始學這幾個字母</button></section>`};
 const meetHTML=it=>`${picBoxIf(it)}<div class="big w wcd ${it.t.length>12?'bigs':''}">${kindOf(it.u)==='phonics'?hl(it,it.gl):esc(it.t)}</div><div class="zh">${it.pos?`<small>${esc(it.pos)}</small> `:''}${esc(it.zh)}</div>${it.us?`<p class="note">${esc(it.us)}</p>`:''}${it.ex?`<p class="exs">${esc(it.ex).replace(exHit(it),m=>`<b>${m}</b>`)}</p>`:''}<button class="btn" data-hear>${SPK.replace('<svg','<svg width="22" height="22" style="vertical-align:-5px"')} 聽發音</button>${manBtn(it)}`;
 const picBoxIf=it=>it.img>=0?picBox(it,'s'):'';
 // 分組照教材原本的組別
 const groups=words=>{const out=[];for(const w of words){const g=w.tg||'',l=out.at(-1);l&&l.g===g?l.w.push(w):out.push({g,w:[w]})}return out.map(x=>x.w)};

 /* ---- 排課 ---- */
 const S=(p,k,it,s,x)=>({p,k,id:it.id,u:it.u.key,...(s?{s}:{}),...x});
 const phrase=it=>core(it.t).includes(' ');
 const learnSteps=words=>{const kd=kindOf(words[0].u);
  if(kd==='letters'){ // 先全部學完（名字 → 發音），才開始分辨；最後在單字裡找
   const G=groups(words),A=G.map(g=>g[0]),u=A[0].u.key,all=v=>A.length>1?[{p:'abc',k:'all',v,ids:A.map(i=>i.id),u}]:[],card=(k,g)=>({p:'abc',k,ids:g.map(i=>i.id),u}),ask=(k,x)=>shuffle(A).map(it=>S('ear',k,it,null,x&&x()));
   return[...G.map(g=>card('abc',g)),...all('@'),...G.map(g=>card('abs',g)),...all('#'),...ask('case'),...ask('nm'),...(DATA.snd?[...ask('snd'),...ask('which',()=>({v:Math.random()<.5?'@':'#'}))]:[]),...words.map(it=>S('learn','first',it))]}
  // 一次教 8 個字：先把這 8 個的字卡看完，才開始拼；一批超過 8 個就一段一段教
  const out=[];for(let i=0;i<words.length;i+=8){const b=words.slice(i,i+8);out.push(...cardSteps(b),...drill(b,kd))}return out};
 const wcard=it=>({p:'card',k:'meet',ids:[it.id],u:it.u.key,gl:it.gl});
 const cardSteps=words=>kindOf(words[0].u)!=='phonics'?words.map(wcard):groups(words).flatMap(g=>[{p:'card',k:'rule',ids:g.map(i=>i.id),u:g[0].u.key,g:g[0].gl,gs:g[0].gs},...g.map(wcard)]);
 const drill=(words,kd)=>{if(kd!=='phonics')return words.map(it=>S('learn',phrase(it)?'order':'train',it));
  return groups(words).flatMap(g=>{const L=[];g.forEach((it,j)=>{const f=g.slice(0,j).reverse().find(x=>diff1(x,it));L.push(f?S('learn','swap',it,null,{f:f.id}):S('learn','train',it))});return L})};
 const pics=it=>it.img>=0&&it.u.items.filter(i=>i.img>=0).length>3;
 const Q={h:it=>pics(it)&&(kindOf(it.u)==='letters'||Math.random()<.5)?'listen':'hear',r:it=>kindOf(it.u)==='letters'?'first':'choose',m:()=>'mean',p:it=>kindOf(it.u)==='letters'?'fill':phrase(it)?'order':lv(it.id,'p')===2?'dict':'write'};
 const sk=it=>kindOf(it.u)==='letters'?['h','r']:['h','r','m'];
 // 每個字考兩種：先挑上次答錯的，再挑還沒練過的
 const checkSteps=words=>{const one=words.map(it=>shuffle(sk(it)).sort((a,b)=>[1,0,2][lv(it.id,a)]-[1,0,2][lv(it.id,b)]).slice(0,2).map(s=>S('check',Q[s](it),it,s,{g:1})));return[...shuffle(one.map(x=>x[0])),...shuffle(one.map(x=>x[1]))]};
 const writeSteps=words=>shuffle(words).map(it=>S('write',Q.p(it),it,'p',{g:1}));
 // 之前答錯、今天沒排到的字，自動加幾題複習；不算今天的分數
 const reviewSteps=words=>{const mine=new Set(words.map(w=>w.id));return shuffle(words[0].u.items.filter(i=>!i.q&&!mine.has(i.id)&&weak(i.id).length)).slice(0,3).map(it=>{const s=weak(it.id)[0];return S(s==='p'?'write':'check',Q[s](it),it,s,{rv:1})})};
 const newPool=(u,skip)=>{const no=new Set(skip);return kindOf(u)==='phonics'?u.items.filter(i=>!i.q&&!no.has(i.id)):[]}; // 只有拼讀課能用規則拼沒教過的字
 const newSteps=(u,skip,n)=>shuffle(newPool(u,skip)).sort((a,b)=>fresh(b.id)-fresh(a.id)).slice(0,n).map(it=>S('new','rescue',it,'p'));
 const acts=(n,others)=>[{id:'learn',count:n},{id:'check',count:2*n},{id:'write',count:n},...(others?[{id:'new',count:Math.min(3,others)}]:[])];
 // 單字帶上它在這本教材的組別（規則卡用）
 const inText=(ids,keys)=>ids.map(id=>{for(const k of keys)for(const[g,ws,snd]of BHP.TEXT[k]?BHP.TEXT[k].groups:[])if(ws.includes(id))return{...at(id,BHP.TEXT[k].lesson),tg:k+g,gl:g,gs:snd};return ITEM[id]&&{...ITEM[id]}});
 function lessonSteps(words,skip,A){const n=k=>(A.find(a=>a.id===k)||{count:0}).count,rv=reviewSteps(words);
  return[...(n('learn')?learnSteps(words):[]),...(n('check')?[...checkSteps(words),...rv.filter(s=>s.p==='check')]:[]),...(n('write')?[...writeSteps(words),...rv.filter(s=>s.p==='write')]:[]),...(n('new')?newSteps(words[0].u,skip,n('new')):[])]}

 /* ---- 上課：st={sid,title,label,steps,i,ok:{題號:對錯},redo,sent,words,run?} ---- */
 let st=null,playing=false;
 const keyOf=s=>s.run?'ses-'+s.run.id:s.g?'ses-go':'ses-free';   // ses-go：開始學、一起練，離開可以接著做
 const keep=()=>{const{run,...x}=st;store.set(keyOf(st),x)};
 const drop=s=>store.set(keyOf(s),null);
 // 還沒存的作答一次送出（一段做完、離開時），省讀寫次數；同一個編號重送不會重複記
 let chain=Promise.resolve();
 const send=(op)=>{const go=()=>BHP.data.saveSkills(BHP.clsId,op).then(w=>{BHP.skills=w});return chain=chain.catch(()=>{}).then(go)};
 const mark=(marks,items=[])=>marks.length?send({opId:'m-'+BHD.newTaskId(),marks,src:Object.fromEntries(items.map(i=>[i.id,i.u.key]))}).catch(e=>console.warn(e.message)):Promise.resolve();
 function flush(){const s=st,m=[],src={};let to=s.sent;for(let i=s.sent;i<s.steps.length&&i<s.i;i++){const x=s.steps[i];if(x.s&&!x.redo&&i in s.ok)m.push([x.id,x.s,s.ok[i]]),src[x.id]=x.u;to=i+1}
  if(to===s.sent)return Promise.resolve();const op={opId:`${s.sid}-${s.sent}-${to}`,marks:m,src};s.sent=to;keep();return m.length?send(op).catch(e=>console.warn(e.message)):Promise.resolve()}
 const partsOf=s=>[...new Set(s.steps.map(x=>x.p))];
 const paths=()=>{const P=partsOf(st),now=(st.steps[st.i]||{}).p;return P.length<2?'':`<ol class="path">${P.map(p=>`<li class="${p===now?'now':P.indexOf(p)<P.indexOf(now)||!now?'done':''}">${p==='learn'&&P.includes('abc')?'找字母':PART[p]}</li>`).join('')}</ol>`};
 const sayOf=(x,it)=>x.k==='case'||x.k==='nm'?'@'+spot(it).l:x.k==='which'?x.v+spot(it).l:x.k==='snd'?'#'+spot(it).l:it.t;
 function play(){leave();playing=true;const s=st;stage(esc(s.title));$('#src').insertAdjacentHTML('beforebegin','<div id="pth"></div>');$('#quit').textContent='先離開';$('#quit').onclick=()=>{keep();flush();playing=false;home()};
  let K=null,phase=0,missed=false,t0=Date.now();
  // 實際練習的時間：每一題最多算 1 分鐘，放著不動不會一直加
  const beat=()=>{const n=Date.now();s.sec=(s.sec||0)+Math.max(0,Math.min(60,(n-t0)/1000));t0=n};
  const next=()=>{if(s.i>=s.steps.length){flush();playing=false;return s.done()}
   const x=s.steps[s.i];if(s.i&&s.steps[s.i-1].p!==x.p)flush();phase=0;missed=false;$('#bd').classList.remove('done');setP(s.i+1,s.steps.length);$('#pth').innerHTML=paths();
   if(x.ids){const its=x.ids.map(i=>x.gl?{...at(i,x.u),gl:x.gl}:at(i,x.u)),cd=x.p==='abc'||x.p==='card';paint(its[0].u);$('#src').innerHTML=s.label;$('#bd').innerHTML=x.k==='abc'?abcHTML(its):x.k==='abs'?absHTML(its):x.k==='all'?allHTML(its,x.v):x.k==='meet'?meetHTML(its[0]):ruleHTML(its,x.g,x.gs);bindSay();if(x.k==='meet'){bindHear(its[0]);bindMan(its[0])}K={check:adv};let j=0;const L=x.k==='abc'?['@'+spot(its[0]).l]:x.k==='abs'?[AUD.f['#'+spot(its[0]).l]?'#'+spot(its[0]).l:its[0].t]:x.k==='all'?[]:[...(x.k==='rule'?sndOf(x.gs).map(([k])=>'#'+k):[]),...(x.k==='rule'&&x.p==='card'?[]:its.map(i=>i.t))],sayNext=()=>{if(j<L.length){say(L[j++]);later(sayNext,1100)}};sayNext();const nx=s.steps[s.i+1],pv=s.steps[s.i-1];foot([...(pv&&pv.ids&&cd?[['上一個',()=>{s.i-=2;adv()}]]:[]),...(cd&&L.length?[['再聽一次',()=>say(L[0])]]:[]),[cd?nx&&nx.ids?'下一個':'開始練':x.k==='meet'?'換我拼':'開始拼',adv,'go']]);return}
   const it={...at(x.id,x.u),...(x.f?{swapFrom:at(x.f,x.u)}:{}),...(x.v?{v:x.v}:{})};paint(it.u);$('#src').innerHTML=(x.rv?'<b class="tagrv">複習</b>':x.redo?'<b class="tagrv">再試一次</b>':'')+s.label;K=KIND[x.k](it,api(it,x));
   foot([['看答案',()=>finishQ(it,x,false)],...(K.extra||[]),...(K.check?[['檢查',()=>K.check(),'go']]:[])])};
  const adv=()=>{const c=s.steps[s.i];if(c&&c.ids&&(c.p==='abc'||c.p==='card'&&c.k==='meet'))see(c.ids);timers.forEach(clearTimeout);timers=[];hush();beat();s.i++;keep();next()};
  const finishQ=(it,x,ok)=>{if(phase)return;phase=1;const good=ok&&!missed;$('#bd').classList.add('done');s.ok[s.i]=good;
   if(!good&&!x.redo&&!x.again){x.again=1;let e=s.i+1;while(e<s.steps.length&&s.steps[e].p===x.p&&!s.steps[e].ids)e++;s.steps.splice(e,0,{...x,redo:1,g:0,again:0})}
   // 這題算做完了：現在就往前存，離開再回來從下一題開始
   beat();s.i++;keep();K.show(ok);say(sayOf(x,it));if(!K.own&&!$('#bd .zh'))$('#bd').insertAdjacentHTML('beforeend',`<div class="zh">${esc(it.zh)}</div>`);
   const p=document.createElement('p');p.className='msg '+(ok?'ok':'bad');p.setAttribute('role','status');p.textContent=ok?good?'答對了！':x.redo?'這次答對了':'答對了，等一下再練一次':x.redo?'看一下答案，下次再試':'記住答案，等一下會再出現';$('#bd').append(p);
   foot([['聽發音',()=>say(sayOf(x,it))],['下一題',next,'go']]);p.scrollIntoView({block:'nearest'})};
  const api=(it,x)=>({all:it.u.items,done(ok){finishQ(it,x,ok)},miss(){missed=true},hint(t){let h=$('#hint');if(!h){h=document.createElement('p');h.id='hint';h.className='msg bad';h.setAttribute('role','status');$('#bd').append(h)}h.textContent=t}});
  ctl={next(){phase?next():K&&K.check&&K.check()},prev(){},hear:()=>{const x=s.steps[phase?s.i-1:s.i];x&&x.id&&say(sayOf(x,at(x.id,x.u)))},key(e){if(!phase&&K&&K.key)K.key(e)},end(){}};next()}
 const rate=(s,f)=>{const g=s.steps.map((x,i)=>[x,s.ok[i]]).filter(([x])=>x.g&&(!f||f(x)));return g.length?Math.round(g.filter(x=>x[1]).length/g.length*100):100};
 const wrongOf=s=>[...new Set(s.steps.filter((x,i)=>x.g&&s.ok[i]===false).map(x=>x.id))];
 const why=(s,id)=>[...new Set(s.steps.filter((x,i)=>x.id===id&&x.s&&!x.redo&&s.ok[i]===false).map(x=>SK[x.s]))].join('、')||'聽字母';
 // 答錯的字照剛剛練的那一課標示；同一個字可能好幾課都有
 // 自己練習做完一次就記一筆（任務、訂正另外有成績，不記在這裡）
 const logOf=(s,bad)=>{const kd=s.kd||s.g&&s.g.k,G=s.steps.filter((x,i)=>x.g&&i in s.ok);if(s.run||!kd||!G.length)return;const box=$('#saved'),p=PLOG.add(kd,G.map(x=>x.u),G.length,rate(s),bad,s.sec);
  if(p)p.then(ok=>{if(box&&box.isConnected)box.innerHTML=`<p class="note">${ok?'這次的成績存好了，老師看得到。':'這次的成績先留在這台裝置，下次打開會再存。'}</p>`})};
 const lesAt=s=>Object.fromEntries(s.steps.filter(x=>x.id).map(x=>[x.id,x.u]));
 const summary=(s,big,msg)=>{const bad=wrongOf(s),U=lesAt(s),nw=s.steps.map((x,i)=>[x,s.ok[i]]).filter(([x])=>x.p==='new'&&!x.redo);
  stage(big);setP(1,1);$('#pn').textContent='';$('#bd').innerHTML=`<div class="score">${ring(rate(s),rate(s)+'<i>%</i>','首次答對')}<div class="sc"><b>${bad.length?'學完了，還有幾個字要加強':'學完了，全部都會！'}</b>${nw.length?`沒教過的字，自己拼對 ${nw.filter(x=>x[1]).length} / ${nw.length} 個`:''}</div></div><div id="saved" role="status"></div>${msg||''}${bad.length?`<div class="rvs">${bad.map(i=>review(at(i,U[i]),`<p class="note need">要加強：${why(s,i)}</p>`)).join('')}</div>`:''}`;bindSay();ctl={next(){},prev(){}};logOf(s,bad);return bad};
 // 加強：這些字弱在哪一項就練哪一項，都沒有就練寫
 const fixSteps=(ids,k0)=>ids.flatMap(id=>{const it=at(id,k0&&typeof k0==='object'?k0[id]:k0),k=weak(id).filter(s=>s!=='m'||kindOf(it.u)!=='letters');return(k.length?k:['p']).map(s=>S('one',Q[s](it),it,s,{g:1}))});
 // 先把用到的課的圖音載好再開始
 async function open(s){st=s;st.sid=st.sid||BHD.newTaskId();const need=[...new Set(s.steps.map(x=>x.u))];let wait=null;if(need.some(k=>!BHP.has(k))){leave();stage(esc(s.title));$('#bd').innerHTML='<p class="ask">圖片和聲音載入中…</p>';wait=$('#bd .ask');$('#quit').onclick=()=>{st=null;home()}}
  // 下載時已經離開，就不要再把人拉回來
  const gone=()=>st!==s||wait&&!wait.isConnected;try{await BHP.load(need)}catch(e){if(gone())return;home();return dialog(`<h2>現在打不開</h2><p>${esc(e.message)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`)}if(!gone())play()}
 const mk=(title,label,steps,words,done)=>({title,label,steps,words,i:0,ok:{},sent:0,done,v:4});
 // 今天看過的字卡：接著練就不用再看一次
 const seenKey=()=>'cards'+BHD.twDate(Date.now()),seen=()=>new Set(store.get(seenKey(),[])),see=ids=>store.set(seenKey(),[...new Set([...seen(),...ids])]),unseen=L=>{const s=seen();return L.filter(x=>!(x.p==='abc'||x.p==='card')||x.ids.some(i=>!s.has(i)))};
 // rs＝要訂正的任務（一天好幾課就有好幾項），沒有就是自己加強
 function fix(rs,ids,k0,nx){const rid=!!rs,s=mk(rid?'訂正':'加強練習',rid?'<b>訂正</b>':'<b>弱在哪裡就練哪裡</b>',fixSteps(ids,k0),ids,()=>{drop(s);const bad=summary(s,rid?'訂正完成':'加強完成'),good=ids.filter(i=>!bad.includes(i));
   const btns=()=>foot([['回書架',home],...(bad.length?[[`再練 ${bad.length} 個字`,()=>fix(rs,bad,k0,nx),'go']]:[]),...(nx?[[nx[0],nx[1],bad.length?'':'go']]:[])]);btns();if(!rid||!good.length)return;
   const box=$('#saved'),go=async()=>{try{const X=[];for(const r of rs){const g=good.filter(i=>r.spec.wordIds.includes(i));if(g.length)X.push([r,(await BHP.data.contract.commitTaskProgress(r.id,BHP.me.id,{type:'correct',ids:g})).progress])}
    const full=X.filter(([,p])=>p&&p.fullyDone).map(([r])=>r);box.innerHTML=`${bad.length?'<p class="note">訂正存好了，還有字要再訂正。</p>':'<p class="msg ok">任務全部完成了！</p>'}${ptsHTML(full)}`;claimAll(full)}
    catch(e){box.innerHTML=`<p class="msg bad">訂正還沒存好：${esc(e.message)}</p><button class="btn go">再存一次</button>`;$('button',box).onclick=go}};go()});if(!rid)s.kd='fix';open(s)}
 const ok=items=>items.filter(i=>!i.q);   // 發音還沒確認的字不出題
 const where=items=>Object.fromEntries(items.map(i=>[i.id,i.u.key])),multi=items=>new Set(items.map(i=>i.u.key)).size>1;
 const labelOf=(items,t)=>{const us=[...new Set(items.map(i=>i.u))];return us.length<2?`<b>${esc((BHP.TEXT[t]||BHP.curText()).full)}</b>`:us.map(u=>`<span class="from" style="--c:${u.book.color}"><b>${esc(u.book.code)}</b>${esc(u.short)}</span>`).join(' ')};
 /* 開始學（free：從勾選的字裡，先學還沒學過的）、一起練（mix：每一課輪流出字，還不熟的先出，不重教）、字母課（abc：一次整課的字母）
    一次幾個字由學生自己填；g＝{k, ids, at:字→課, n, done:這一輪練過的, t:教材}，跟著這一輪存起來 */
 const nOf=k=>BHD.batchSize(opt[k],BHD.BATCH[k]);
 const plan=(k,items)=>({k,ids:items.map(i=>i.id),at:where(items),n:nOf(k==='mix'?'mix':'free'),done:[],t:BHP.curText().key});
 const itemsOf=g=>g.k==='mix'?g.ids.map(i=>at(i,g.at[i])):g.ids.map(i=>inText([i],[g.t])[0]);
 function go(g,first){const all=itemsOf(g);let w;
  if(g.k==='abc')w=groups(all).flatMap(x=>{const b=x.filter(i=>lv(i.id,'p')<2);return(b.length?b:x).slice(0,2)});
  else{const by=new Map(all.map(i=>[i.id,i]));w=BHD.nextBatch(all.map(i=>({id:i.id,u:i.u.key,r:g.k==='free'?+(lv(i.id,'p')===2):weak(i.id).length?0:fresh(i.id)?1:2})),{n:g.n,done:g.done,first,mix:g.k==='mix'}).now.map(i=>by.get(i))}
  if(!w.length)return;const ids=w.map(i=>i.id),s=g.k==='mix'?mk('一起練',labelOf(all,g.t),[...unseen(w.filter(i=>fresh(i.id)).map(wcard)),...checkSteps(w),...writeSteps(w)],ids):mk('自己學',labelOf(w.slice(0,1),g.t),unseen(lessonSteps(w,g.ids,acts(w.length,newPool(w[0].u,g.ids).length))),ids);
  s.g={...g,done:[...g.done,...ids]};s.c=BHP.clsId;s.done=()=>fin(s);open(s)}
 // 一批做完：有沒有答錯都可以接下一批；選的字都練過了才重新開始
 function fin(s){drop(s);const g=s.g,abc=g.k==='abc',all=g.ids.length,left=abc?0:all-g.done.length,
   bad=summary(s,g.k==='mix'?'練完了':'學完了',abc?'':`<p class="note" id="bleft">${left?`選了 ${all} 個字，練過 ${g.done.length} 個，還有 ${left} 個。`:`選的 ${all} 個字都練過一輪了。`}</p>`),
   nx=left?[`下一批 ${Math.min(g.n,left)} 個字`,()=>go(g)]:[abc?'再學一次':'再練一輪',()=>go({...g,done:[],n:nOf(g.k==='mix'?'mix':'free')})];
  foot([['回書架',home],...(bad.length?[[`加強 ${bad.length} 個字`,()=>fix(null,bad,g.at,nx),'go']]:[]),[nx[0],nx[1],bad.length?'':'go']])}
 // 做到一半離開的那一批；課收起來、字先不出聲了，就不接
 const half=()=>{const x=store.get('ses-go',null);if(!x||x.v!==4||!x.g||x.c!==BHP.clsId||!(x.i>0))return null;const yes=(i,k)=>UKEY[k]&&BHP.unitOpen(k)&&UKEY[k].by[i]&&!UKEY[k].by[i].q;
  if(x.steps.every(p=>(p.ids||[p.id,...(p.f?[p.f]:[])]).every(i=>yes(i,p.u)))&&x.g.ids.every(i=>yes(i,x.g.at[i])))return x;store.set('ses-go',null);return null};
 const halfNote=x=>`${x.title}（${x.g.k==='mix'?`${new Set(Object.values(x.g.at)).size} 課`:(BHP.TEXT[x.g.t]||BHP.curText()).full}）・${x.words.length} 個字，做到第 ${Math.min(x.i+1,x.steps.length)}／${x.steps.length} 題`;
 const resume=()=>{const x=half();if(x){x.done=()=>fin(x);open(x)}};
 const begin=f=>{const x=half();if(!x)return f();const d=dialog(`<h2>上次還沒練完</h2><p>${halfNote(x)}。</p><div class="row"><button class="btn" id="hnew">不接了，練新的</button><button class="btn go" id="hgo">接著練</button></div>`);$('#hnew',d).onclick=()=>{d.close();store.set('ses-go',null);f()};$('#hgo',d).onclick=()=>{d.close();resume()}};
 function free(items){items=ok(items);if(items.length)begin(()=>go(plan(kindOf(items[0].u)==='letters'?'abc':'free',items)))}
 function mix(items){items=ok(items);if(items.length)begin(()=>go(plan('mix',items)))}
 // 先學：一次看幾個字的字卡，和一次練幾個字一樣（字母課是整課的字母），不出題；看完可以看下一組，或練剛剛學的
 function cards(items,many,from=0){items=ok(items);if(!items.length)return;const abc=!many&&kindOf(items[0].u)==='letters',g=plan(many?'mix':abc?'abc':'free',items),all=itemsOf(g),w=abc?all:all.slice(from,from+g.n),L=abc?learnSteps(all).filter(x=>x.ids):many?w.map(wcard):cardSteps(w),nx=abc||from+g.n>=all.length?0:from+g.n;
  const s=mk('先學',labelOf(many?all:w.slice(0,1),g.t),L,w.map(i=>i.id),()=>{drop(s);stage('學完了');setP(1,1);$('#pn').textContent='';$('#bd').innerHTML=`<div class="sc"><b>${abc?'字母都學過了':`${w.length} 個字都看過了`}</b></div><p class="ask">現在練習看看，記得比較牢。</p>`;ctl={next(){},prev(){}};foot([['回書架',home],['再看一次',()=>cards(items,many,from)],...(nx?[['下一組字卡',()=>cards(items,many,nx)]]:[]),[abc?'開始練':`練這 ${w.length} 個字`,()=>begin(()=>go(g,abc?null:w.map(i=>i.id))),'go']])});open(s)}
 const last=id=>{const k=BHP.review.src[id];return k&&BHP.unitOpen(k)&&UKEY[k]&&UKEY[k].by[id]||ITEM[id]};
 // 今天該複習的字：弱在哪就練哪；都會了就考一題聽或讀、再寫一次。一次 10 個字
 function review_(ids){ids=ids.filter(i=>!last(i).q);const w=ids.slice(0,10).map(last),s=mk('今天的複習','<b>複習</b>',[...shuffle(w.flatMap(it=>{const k=weak(it.id).filter(x=>x!=='p'&&sk(it).includes(x));return(k.length?k:[shuffle(sk(it))[0]]).map(q=>S('rev',Q[q](it),it,q,{g:1}))})),...shuffle(w).map(it=>S('rev',Q.p(it),it,'p',{g:1}))],w.map(i=>i.id),()=>{drop(s);const bad=summary(s,'複習完了',`<p class="note">答對的字過幾天再出現，答錯的字明天再複習。</p>`),more=ids.slice(10);foot([['回書架',home],...(more.length?[[`再複習 ${Math.min(10,more.length)} 個字`,()=>review_(more),'go']]:bad.length?[[`加強 ${bad.length} 個字`,()=>fix(null,bad,where(w)),'go']]:[])])});s.kd='rev';open(s)}
 // 單項：聽、拼、換、寫
 function one(k,items){items=ok(items);const w=shuffle(items).sort((a,b)=>(lv(a.id,k==='h'?'h':'p')===2)-(lv(b.id,k==='h'?'h':'p')===2)).slice(0,10);let L;
  if(k==='nm'||k==='sd'){const o=new Set();L=shuffle(items).filter(i=>!o.has(spot(i).l)&&o.add(spot(i).l)).map(i=>S('one',k==='nm'?'nm':'snd',i,null,{g:1}))}
  else if(k==='h')L=[...w.map(i=>S('one',pics(i)?'listen':'hear',i,'h',{g:1})),...w.slice(0,5).map(i=>S('one','hear',i,'h',{g:1}))];
  else if(k==='swap'){L=[];for(const i of w){const f=shuffle(i.u.items.filter(x=>!x.q&&diff1(x,i)))[0];if(f)L.push(S('one','swap',i,'p',{f:f.id,g:1}))}}
  else L=w.map(i=>S('one',k==='train'?phrase(i)?'order':'train':k==='first'?'first':Q.p(i),i,k==='first'?'r':'p',{g:1}));
  if(!L.length)return dialog('<h2>這幾個字不能換音</h2><p>多選幾個字再試試看。</p><div class="row"><button class="btn go" data-close>知道了</button></div>');
  const s=mk(ONE.find(o=>o[0]===k)[1],labelOf(items),L,w.map(i=>i.id),()=>{drop(s);const bad=summary(s,s.title+'：完成');foot([['回書架',home],...(bad.length?[[`加強 ${bad.length} 個字`,()=>fix(null,bad,where(items)),'go']]:[['再練一次',()=>one(k,items),'go']])])});s.kd=k;open(s)}
 const ONE=[['h','聽一聽','聽單字選圖，再分辨很像的字','listen'],['train','拼一拼','聽單字，用字母列車拼','train'],['swap','換一換','換一個字母，變成新的字','swap'],['write','寫一寫','先看圖寫，熟了只聽音寫','spell'],['nm','聽名字','聽字母的名字，找出字母','listen'],['sd','聽發音','聽字母常見的發音，找出字母','listen'],['first','找字母','聽單字，找出是哪個字母的發音','train']];
 // 換音只有拼讀課有；字母課不拼整個字
 const oneFor=u=>ONE.filter(([k])=>({letters:[...(DATA.snd?['nm','sd']:['nm']),'h','first','write'],phonics:['h','train','swap','write']}[kindOf(u)]||['h','train','write']).includes(k));
 ICO.train='<rect x="2" y="8" width="9" height="8" rx="1.5"/><rect x="13" y="8" width="9" height="8" rx="1.5"/><circle cx="6.500" cy="18.500" r="1.500"/><circle cx="17.500" cy="18.500" r="1.500"/>';ICO.swap='<path d="M4 8h13l-3-3M20 16H7l3 3"/>';
 // 任務：字、題數照派出那天的設定；做到一半離開可以接著做。同一天排了好幾課時一次做完，成績分開記在每一課
 async function task(runs,role){runs=[].concat(runs);const C=BHP.data.contract,P=runs.map(run=>({run,sp:run.spec,w:inText(run.spec.wordIds,run.spec.scope.unitIds)})),say_=(t,m)=>dialog(`<h2>${t}</h2><p>${esc(m)}</p><div class="row"><button class="btn go" data-close>知道了</button></div>`);
  if(P.some(p=>p.w.some(x=>!x)))return say_('這項任務的教材有變','請告訴老師重新派。');
  const words=P.flatMap(p=>p.sp.wordIds),id=runs.map(r=>r.id).join('+'),old=store.get('ses-'+id,null);
  try{for(const p of P)await C.commitTaskProgress(p.run.id,BHP.me.id,{type:'start'})}catch(e){return say_('現在不能做這項任務',e.message)}
  const s=old&&old.v===4&&old.words.join()===words.join()?old:mk(role,`<b>${role}</b> ${P.flatMap(p=>p.sp.scope.unitIds).map(k=>BHP.chip(BHP.TEXT[k])).join(' ')}`,P.flatMap(p=>lessonSteps(p.w,[...new Set([...p.sp.wordIds,...(p.sp.scope.wordIds||[])])],p.sp.activities)),words);
  s.run={id,runs};s.done=()=>finishTask(s);open(s)}
 const lessonOf=r=>r.spec.lessonId||BHP.TEXT[r.spec.scope.unitIds[0]].lesson,lesNm=r=>(UKEY[lessonOf(r)]||{name:''}).name;
 // 任務做完：這一課有設點數就試著領。領不到要說清楚還差什麼
 async function points(rid,q='#pts',nm=''){const box=$(q);let r;try{r=await BHP.data.rewards.claimTask(BHP.clsId,rid)}catch(e){r={ok:false,reason:'error'}}if(!box||!box.isConnected)return;const h=nm?`<b>${esc(nm)}</b>：`:'';
  const t=r.ok?`<p class="ptm">${h}拿到 ${r.points} 點，等老師確認</p>`:r.reason==='task-not-done'&&r.points?`<p class="note">${h}這項任務已經做完 ${r.done||0} / ${r.days||'?'} 天，全部做完可以拿 ${r.points} 點。</p>`:r.reason==='not-met'?`<p class="note">${h}這項任務平均答對 ${r.rate}%，還沒到老師的標準，這次沒有點數。</p>`:r.reason==='duplicate'?`<p class="note">${h}這一課的任務點數已經領過了。</p>`:r.reason==='error'?`<p class="note">${h}點數還沒記上，下次打開會再試一次。</p>`:'';box.innerHTML=t}
 const ptsHTML=L=>L.map((_,i)=>`<div id="pts${i||''}"></div>`).join(''),claimAll=L=>L.forEach((r,i)=>points(r.id,'#pts'+(i||''),L.length>1?lesNm(r):''));
 async function finishTask(s){const R=s.run.runs,many=R.length>1,again=R[0].spec.requireCorrection,bad=summary(s,'今天的'+s.title+'完成'),of=r=>{const ids=new Set(r.spec.wordIds);return{r,rate:rate(s,x=>ids.has(x.id)),bad:bad.filter(i=>ids.has(i))}},Q=R.map(of);
  const btns=()=>foot([['回書架',home],...(bad.length?[[again?`訂正 ${bad.length} 個字`:`加強 ${bad.length} 個字`,()=>fix(again?Q.filter(q=>q.bad.length).map(q=>q.r):null,bad,Object.fromEntries(Q.flatMap(q=>q.bad.map(i=>[i,lessonOf(q.r)])))),'go']]:[])]);
  const go=async()=>{const box=$('#saved');box.innerHTML='<p class="note">正在存成績…</p>';foot([]);
   try{await chain.catch(()=>{});const X=[];for(const q of Q){const x=await BHP.data.contract.commitTaskProgress(q.r.id,BHP.me.id,{type:'complete',firstTryRate:q.rate,wrongIds:q.bad,completedActivities:q.r.spec.activities});if(!x.applied&&x.reason!=='done')throw Error(x.reason);X.push(x.progress)}drop(s);
    if($('#saved')!==box)return;const low=R.filter((r,i)=>X[i].passed===false),full=R.filter((r,i)=>X[i].fullyDone);box.innerHTML=`<p class="msg ok">成績存好了，老師看得到。${X.some(p=>p.late)?'（逾期補做）':''}</p>${many?`<p class="note">${Q.map(q=>`${esc(lesNm(q.r))}：答對 ${q.rate}%`).join('、')}</p>`:''}${low.length?`<p class="note">老師設定的標準是 ${low[0].spec.pass.minAccuracy}%，${many?esc(low.map(lesNm).join('、')):'這次'}還沒達到。</p>`:''}${bad.length&&again?'<p class="ask">訂正完，今天的任務才算完成</p>':''}${ptsHTML(full)}`;btns();claimAll(full)}
   catch(e){if($('#saved')===box){box.innerHTML=`<p class="msg bad">成績還沒存好：${esc(e.message)}。作答都還在，請再按一次。</p>`;foot([['回書架',home],['重新存成績',go,'go']])}}};await go()}
 return{lettersHTML,SK,ONE,oneFor,ITEM,at,kindOf,seg,PART,points,summary,dots,acts,task,fix,free,one,mix,multi,cards,nOf,half,halfNote,resume,last,review:review_,mark,weak,lv,fresh,reveal,playing:()=>playing}
})();
