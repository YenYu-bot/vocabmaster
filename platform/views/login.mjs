// 合成資料的「登入」：選一個合成學生，或合成老師、主管（沒有密碼）。給測換帳號、換班、老師端。
// 正式版走 VocabMaster 原本的登入，這個畫面不會出現在正式資料層。
import { esc } from '../core/dom.mjs';

function formalLogin(ctx){
  const signed=ctx.adapter.whoami();
  // Multiple routes for the same signed-out state must not clear an in-progress form.
  const existing=ctx.doc.getElementById('firebase-login-form');
  if(!signed&&existing&&(ctx.doc.getElementById('login-issue')?.textContent||'')===(ctx.loginIssue||''))return;
  const force=signed?.role==='student'&&signed.mustChangePassword;
  const passwordForm=force?'<form id="change-password-form" class="stack"><label>目前密碼 <input id="current-password" type="password" autocomplete="current-password" required></label><label>新密碼（8～128 字元） <input id="new-password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><label>再輸入一次新密碼 <input id="confirm-password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><p role="alert" id="password-issue" class="dim"></p><button class="btn" id="change-password-submit" type="submit">設定新密碼</button></form>':'';
  ctx.shell.show(`<div class="card" id="firebase-login"><h1>百宏英文學習平台</h1>
    <p class="dim">使用 VocabMaster 的學生學號或老師帳號登入。</p>
    ${ctx.loginIssue?`<p class="notice warn" role="alert" id="login-issue">${esc(ctx.loginIssue)}</p>`:''}
    ${signed?`<p>目前登入：${esc(signed.name)}</p>${passwordForm}${ctx.state.account||ctx.state.staff?`<a class="btn" href="${signed.role==='student'?'#home':'#staff'}">繼續學習／管理</a>`:''}<button class="btn ghost" id="firebase-logout" type="button">登出</button>`:
      '<form id="firebase-login-form" class="stack"><label>帳號 <input id="firebase-id" autocomplete="username" required></label><label>密碼 <input id="firebase-password" type="password" autocomplete="current-password" required></label><button class="btn" type="submit" id="firebase-submit">登入</button></form>'}
  </div>`,'');
  ctx.doc.getElementById('firebase-logout')?.addEventListener('click',()=>ctx.logout());
  const change=ctx.doc.getElementById('change-password-form');
  if(change)change.onsubmit=e=>{
    e.preventDefault();
    const fields=['current-password','new-password','confirm-password'].map(id=>ctx.doc.getElementById(id));
    const [current,next,confirm]=fields.map(f=>f.value);
    if(next!==confirm||current===next){
      ctx.doc.getElementById('password-issue').textContent=next!==confirm?'兩次新密碼不一致。':'新密碼不可和目前密碼相同。';return;
    }
    fields.forEach(f=>f.value='');ctx.doc.getElementById('change-password-submit').disabled=true;
    ctx.changeOwnPassword(current,next);
  };
  const form=ctx.doc.getElementById('firebase-login-form');
  if(form)form.onsubmit=e=>{e.preventDefault();const login=ctx.doc.getElementById('firebase-id').value,pw=ctx.doc.getElementById('firebase-password');const password=pw.value;pw.value='';ctx.doc.getElementById('firebase-submit').disabled=true;ctx.loginWithPassword(login,password);};
}
export async function viewLogin(ctx) {
  if(!ctx.synthetic)return formalLogin(ctx);
  const accounts = await ctx.adapter.listAccounts(), staff = ctx.adapter.listStaff ? await ctx.adapter.listStaff() : [];
  const classes = await ctx.adapter.getClasses([...new Set([...accounts.flatMap(a => a.classes), ...staff.flatMap(s => s.assignedClasses || [])])]);
  const cname = id => classes.find(c => c.id === id)?.name || id;
  const cur = ctx.state.account?.id || ctx.state.staff?.id;
  const btn = (attr, a, sub) => `<button class="station ${a.id === cur ? 'done' : ''}" type="button" ${attr}="${esc(a.id)}">
      <span class="n" aria-hidden="true">${a.id === cur ? '✓' : attr === 'data-login' ? '👤' : '🧑‍🏫'}</span><span><b>${esc(a.name)}</b><br><span class="dim">${esc(sub)}</span></span></button>`;
  const secondaryLink='<a class="btn ghost small" id="secondary-enter" href="?pilot=secondary#login">國高中試跑</a>';
  let intro='';
  if(ctx.synthetic){
    if(ctx.pilotIntegrated)intro='<h2>百宏英文學習平台・整合試跑</h2><p>國小 Fast Phonics、自然拼讀與國高中課本共用一個入口。選擇合成學生、老師或主管試玩。國高中教材為自編示例；不連正式資料、不計正式積分。</p>';
    else if(ctx.pilotSecondary)intro='<h2>國高中單元試跑</h2><p>自編合成教材，國中兩冊、高中一冊。不計正式積分。</p><a class="btn ghost small" href="?#login">回一般整合測試</a><a class="btn ghost small" href="?pilot=fp12#login">國小12課試跑</a>';
    else if(ctx.pilotFull)intro='<h2>Fast Phonics 12 課試跑</h2><p>獨立合成資料。先選老師派發，再選學生完成任務。</p><a class="btn ghost small" href="?pilot=fp1#login">Unit 1 獎勵試跑</a><a class="btn ghost small" href="?#login">一般整合測試</a>'+secondaryLink;
    else if(ctx.pilotFastPhonics)intro='<h2>Fast Phonics Unit 1 試跑</h2><p>選 T1 老師派發，再選學生完成任務。只有合成帳號與紀錄。</p><a class="btn ghost small" id="pilot-exit" href="?#login">返回一般整合測試</a><a class="btn ghost small" id="pilot-full-enter" href="?pilot=fp12#login">12 課試跑</a>'+secondaryLink;
    else intro='<h2>Fast Phonics Unit 1 新任務試跑</h2><p>用老師及學生的合成帳號試完整派發與闖關流程。</p><a class="btn" id="pilot-enter" href="?pilot=fp1#login">進入 Unit 1 試跑</a><a class="btn ghost small" id="pilot-full-enter" href="?pilot=fp12#login">12 課試跑</a>'+secondaryLink;
  }
  ctx.shell.show(`<div class="stack">${intro?'<div class="card pilot-callout">'+intro+'</div>':''}<div class="card" id="login">
    <h1>選擇合成學生</h1>
    <p class="dim">試玩用的合成帳號，沒有密碼。每個帳號的紀錄分開存，換帳號不會看到別人的進度。</p>
    <div class="grid g3" style="margin-top:12px">${accounts.map(a => btn('data-login', a, a.classes.map(cname).join('、'))).join('')}</div>
  </div>
  ${staff.length ? `<div class="card" id="login-staff"><h2>老師端（合成老師、主管）</h2>
    <p class="dim">老師只看得到、改得到自己負責的班；主管看全部。老師端和學生畫面分開。</p>
    <div class="grid g3" style="margin-top:12px">${staff.map(s => btn('data-staff', s, s.isSuper ? '主管：全部的班' : '負責 ' + (s.assignedClasses || []).map(cname).join('、'))).join('')}</div></div>` : ''}</div>`, '');
  ctx.doc.querySelectorAll('[data-login]').forEach(b => b.onclick = () => ctx.switchAccount(b.dataset.login));
  ctx.doc.querySelectorAll('[data-staff]').forEach(b => b.onclick = () => ctx.switchStaff(b.dataset.staff));
}
