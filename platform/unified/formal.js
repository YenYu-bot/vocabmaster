/* 三站整合，正式登入的畫面：帳號＋密碼、第一次登入改密碼、登出。登入後才把書架和資料放進來。試用版沒有這一段（FORMAL＝null）。 */
const FORMAL=(cfg=>{if(!cfg)return null;
 const E=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),$=q=>document.querySelector(q);let f=null,run=null,uid=null,busy=false;
 const page=(t,h)=>{document.querySelectorAll('.dlg,#cds').forEach(e=>e.remove());document.documentElement.classList.remove('cdson');document.getElementById('app').outerHTML=`<div id="app"><header class="top"><div class="hl"><h1>百宏英文</h1></div></header><main class="flog"><section class="stcard"><h2 tabindex="-1">${t}</h2>${h}</section></main></div>`;document.documentElement.classList.add('nostage');scrollTo(0,0)};
 const field=(id,t,ac)=>`<label>${t}<span class="pwf"><input id="${id}" type="password" autocomplete="${ac}" required maxlength="128"><button type="button" class="btn sm" data-eye="${id}" aria-label="顯示${t}">顯示</button></span></label>`;
 const eyes=(r=document)=>r.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>{const i=r.querySelector('#'+b.dataset.eye),on=i.type==='password';i.type=on?'text':'password';b.textContent=on?'隱藏':'顯示'});
 const submit=(q,go)=>{$(q).onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;const b=$(q+' .go'),m=$('#fmsg'),t=b.textContent;b.disabled=true;b.textContent='請稍等…';m.innerHTML='';try{await go()}catch(x){if(m.isConnected){m.innerHTML=`<p class="msg bad">${E(f.say(x))}</p>`;b.disabled=false;b.textContent=t}}finally{busy=false}}};
 const login=note=>{uid=null;window.__bhaData={};window.__bhaWait={};CLOUD.page='';page('登入',`${cfg.check?'<p class="note">用原本 VocabMaster 的帳號密碼登入，看資料有沒有帶對。這裡不會存任何東西。</p>':cfg.trial?`<p class="note">帳號密碼和 VocabMaster 一樣。</p>`:''}${note?`<p class="msg bad">${E(note)}</p>`:''}<form id="lf"><label>帳號<input id="lid" type="text" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" required maxlength="80" placeholder="學號或老師帳號"></label>${field('lpw','密碼','current-password')}<div id="fmsg" role="alert"></div><button class="btn go">登入</button></form><p class="note">忘記密碼，請告訴老師，由主管重設。</p>`);eyes();
  submit('#lf',async()=>{const p=$('#lpw');const a=await f.login($('#lid').value,p.value);p.value='';await enter(a)})};
 const first=()=>{page('先換成自己的密碼',`<p>這是第一次登入，或密碼剛重設過。請設一個自己記得住、別人猜不到的密碼。</p><form id="pf1">${field('p0','現在的密碼','current-password')}${field('p1','新密碼（8 個字以上）','new-password')}${field('p2','再打一次新密碼','new-password')}<div id="fmsg" role="alert"></div><button class="btn go">換密碼</button></form><button class="btn" id="out">登出</button>`);eyes();$('#out').onclick=()=>out();
  submit('#pf1',async()=>{const[a,b,c]=['#p0','#p1','#p2'].map(q=>$(q).value);if(b.length<8)throw Error('新密碼要 8 個字以上。');if(b!==c)throw Error('兩次打的新密碼不一樣。');if(a===b)throw Error('新密碼不能和現在的一樣。');await enter(await f.firstPassword(a,b))})};
 const enter=a=>{if(!a)return login();uid=a.uid;if(cfg.check)return check(a);if(a.outside){page('你的班級還沒開放',`<p>${a.role==='student'?'你的班級':'你的班'}還沒有排教材。排好以前，請先用 VocabMaster。</p><button class="btn go" id="out">登出</button>`);$('#out').onclick=()=>out();return}if(a.mustChangePassword&&a.role!=='student'){page('請先到教室日誌改密碼','<p>這個老師帳號還沒換過密碼。老師的密碼和教室日誌共用，請先在教室日誌登入、改好密碼，再用新密碼登入這裡。</p><button class="btn go" id="out">回到登入</button>');$('#out').onclick=()=>out();return}if(a.mustChangePassword)return first();
  if(a.role==='student'&&!a.classes.length){page('還沒有班級','<p>請老師把你加到班級，再重新登入。</p><button class="btn go" id="out">登出</button>');$('#out').onclick=()=>out();return}
  go()};
 // 檢查版：先看核對頁，再決定要不要進新版畫面
 const check=(a=f&&f.actor())=>a?CHECK.page({a,f,page,E,$,go,out}):login();
 const classBtns=(a,cls)=>a.classes.filter(c=>f.classes[c]).map(c=>`<button class="btn ${c===cls?'go':''}" data-mc="${E(c)}">${E(f.classes[c].name)}</button>`).join('');
 const pickClass=(r,a,then)=>r.querySelectorAll('[data-mc]').forEach(b=>b.onclick=()=>{localStorage.setItem('bhf.cls.'+a.id,b.dataset.mc);then();go()});
 // 這一班還沒有教材的學生，先說明，不進空的書架
 const go=()=>{const a=f.actor(),c=a&&a.role==='student'&&myClass(a);if(c&&!f.inClass(c)){page('還沒有教材',`<p>${E(f.classes[c].name)}還沒有教材。老師放好以後，再按「重新整理」。</p><div class="row"><button class="btn go" id="ag">重新整理</button><button class="btn" id="out">登出</button></div>${a.classes.length>1?`<h3>換班級</h3><div class="row">${classBtns(a,c)}</div>`:''}`);$('#ag').onclick=()=>reload(true);$('#out').onclick=()=>out();pickClass(document,a,()=>{});return}
  document.documentElement.classList.remove('nostage');run()};
 const myClass=a=>{const c=localStorage.getItem('bhf.cls.'+a.id);return a.classes.includes(c)?c:a.classes[0]};
 // 教材改過：重讀教材再重畫（內容沒變就不會再讀資料庫）
 const reload=async fresh=>{try{if(fresh)f.ad.clearCache();await f.loadMaterial();go()}catch(e){down(e)}};
 const down=e=>{page('現在連不上',`<p>${E(f?f.say(e):'請檢查網路，再試一次。')}</p><button class="btn go" id="ag">再試一次</button>`);$('#ag').onclick=start};
 // 先清 uid：自己登出時，不要讓「帳號變了」再畫一次登入頁，把剛填的帳號密碼洗掉
 const out=async()=>{uid=null;await f.logout().catch(()=>{});login()};
 const start=async()=>{page('連線中','<div id="wait" data-k="link" role="status"><p class="note">請稍等…</p></div>');try{if(!f){f=await(cfg.check?BHF.openCheck(cfg):cfg.trial?BHF.openTrial(cfg):BHF.openFormal(cfg));
    // 被擋下來時，確認一次身分：登入失效就回登入頁
    let checking=null;f.onDenied(()=>{const u=uid;if(!u)return;checking=checking||f.recheck().then(a=>{if(!a&&uid===u){uid=null;return f.logout().catch(()=>{}).then(()=>login('登入已經失效，可能是密碼重設了。請用新密碼登入。'))}}).catch(()=>{}).finally(()=>{setTimeout(()=>{checking=null},3000)})});
    f.watchSession(u=>{if(!busy&&uid&&u!==uid)start()})}
   await enter(await f.restore())}catch(e){down(e)}};
 // 帳號視窗：換班級、改密碼、登出
 const account=(dialog,cls)=>{const a=f.actor(),st=a.role==='student',d=dialog(`<div class="row"><h2 style="flex:1">${E(a.name)}</h2><button class="btn sm" data-close>關閉</button></div><p class="note">${E(a.id)}</p>${st&&a.classes.length>1?`<h3>我的班級</h3><div class="row">${classBtns(a,cls)}</div>`:''}${st&&!cfg.check?`<form id="cpf"><h3>改密碼</h3>${field('c0','現在的密碼','current-password')}${field('c1','新密碼（8 個字以上）','new-password')}<div id="fmsg" role="alert"></div><button class="btn go">改密碼</button></form>`:`<p class="note">${st?'檢查版不能改密碼。':'老師的密碼請在原本的系統改。'}</p>`}<div class="row"><button class="btn" id="out">登出</button></div>`);
  eyes(d);$('#out').onclick=()=>{d.close();out()};pickClass(d,a,()=>d.close());
  if(st&&!cfg.check)submit('#cpf',async()=>{await f.changePassword($('#c0').value,$('#c1').value);$('#c0').value=$('#c1').value='';$('#fmsg').innerHTML='<p class="msg ok">改好了，下次用新密碼登入。</p>';const b=$('#cpf .go');b.disabled=false;b.textContent='改密碼'})};
 return{start,account,reload,check,onReady:g=>{run=g},get f(){return f},myClass}
})(FORMAL_CONFIG);
