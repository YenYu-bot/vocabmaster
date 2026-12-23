// 合成資料的「登入」：選一個合成學生（沒有密碼）。給之後的批次測換帳號、換班。
// 正式版走 VocabMaster 原本的登入，這個畫面不會出現在正式資料層。
import { esc } from '../core/dom.mjs';

export async function viewLogin(ctx) {
  const accounts = await ctx.adapter.listAccounts();
  const classes = await ctx.adapter.getClasses([...new Set(accounts.flatMap(a => a.classes))]);
  const cname = id => classes.find(c => c.id === id)?.name || id;
  const cur = ctx.state.account?.id;
  ctx.shell.show(`<div class="stack"><div class="card" id="login">
    <h1>選擇合成學生</h1>
    <p class="dim">試玩用的合成帳號，沒有密碼。每個帳號的紀錄分開存，換帳號不會看到別人的進度。</p>
    <div class="grid g3" style="margin-top:12px">${accounts.map(a => `<button class="station ${a.id === cur ? 'done' : ''}" type="button" data-login="${esc(a.id)}">
      <span class="n" aria-hidden="true">${a.id === cur ? '✓' : '👤'}</span><span><b>${esc(a.name)}</b><br><span class="dim">${a.classes.map(cname).map(esc).join('、')}</span></span></button>`).join('')}</div>
  </div></div>`, '');
  ctx.doc.querySelectorAll('[data-login]').forEach(b => b.onclick = () => ctx.switchAccount(b.dataset.login));
}
