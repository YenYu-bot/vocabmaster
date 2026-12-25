// 版面外框：上方導覽（桌機）、底部導覽（手機）、書背列、主畫面。照原型的 show()。
import { esc } from '../core/dom.mjs';
import { navHtml, NAV, STAFF_NAV } from '../core/router.mjs';

const spineHtml = s => {
  const tag = s.href && !s.locked ? 'a' : 'button';
  const attrs = tag === 'a' ? `href="${esc(s.href)}"` : 'type="button"';
  const label = s.s1 + ' ' + s.s2 + (s.locked ? (s.lockText || '（未開放）') : '');
  return `<${tag} class="spine ${s.color} ${s.locked ? 'locked' : ''}" ${attrs} ${s.data ? `data-spine="${esc(s.data)}"` : ''} ${s.active ? 'aria-current="true"' : ''} ${s.locked ? 'aria-disabled="true"' : ''} aria-label="${esc(label)}">
    ${s.badge ? `<span class="badge">${esc(s.badge)}</span>` : s.locked ? '<span class="badge" aria-hidden="true">🔒</span>' : ''}<span class="s1">${esc(s.s1)}</span><span class="s2">${esc(s.s2)}</span><span class="img" aria-hidden="true">${s.img}</span></${tag}>`;
};

export function createShell(ctx) {
  const { doc, win } = ctx;
  const $ = id => doc.getElementById(id);
  // 老師端用自己的導覽，學生的入口不出現
  const setNav = cur => { const nav = ctx.state.staff ? (ctx.pilotSecondary?STAFF_NAV.filter(([id])=>id!=='staff-skills'):STAFF_NAV) : (ctx.pilotSecondary?NAV.filter(([id])=>id!=='phonics'):NAV); $('topnav').innerHTML = navHtml(cur, false, nav); $('bottomnav').innerHTML = navHtml(cur, true, nav); $('bottomnav').classList.toggle('staff', !!ctx.state.staff); };
  const setWho = () => {
    const a = ctx.state.account || ctx.state.staff, c = ctx.state.classInfo;
    $('who').innerHTML = a ? `<span class="who-name">${esc(a.name)}</span><span class="who-class">${esc(c?.name || '')}</span>` : '';
    $('who').hidden = !a;
  };
  return {
    // 換畫面：先停掉舊題目的語音和計時器、關掉遊戲畫面
    show(html, navId, spines) {
      ctx.token.bump();
      if (ctx.frame.isOpen()) ctx.frame.close();
      setNav(navId); setWho();
      doc.body.classList.toggle('integrated-student',!!ctx.pilotIntegrated&&!!ctx.state.account);
      $('shelf').hidden = !spines;
      $('spines').innerHTML = spines ? spines.map(spineHtml).join('') : '';
      doc.body.classList.remove('has-startbar');
      // 只顯示一次的說明（例如別的分頁換了帳號，這個分頁跟著換）
      const flash = ctx.flash || ''; ctx.flash = null;
      $('view').innerHTML = flash + html;
      try { win.scrollTo(0, 0); } catch {}
    },
    setWho,
  };
}
