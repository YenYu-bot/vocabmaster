// 帳號管理（#staff-accounts）：照 VocabMaster 管理端「帳號」（renderAccountList、openAddStudents、editAccountName、manageStudentClass、manageAdminClass）
// 和「學生 → 班級名單」（openRoster、rosterRemove、canTransferStudent）。
//   主管：所有學生、老師帳號；新增學生（貼姓名、選班，學號照順序編）、改姓名、改班級；新增老師、改老師負責的班。
//   老師：只看得到自己負責班的學生；可以在自己的班新增學生、把學生移到自己的另一班或移出自己的班（別班照舊，只有主管能改）。
//   合成版沒有密碼欄位：正式版的帳號和密碼由 Firebase Auth 建立、重設，畫面不顯示、也不存明文密碼。
//   改班級、改姓名都不動學習紀錄和積分（換回原來的班，排程、紀錄都還在）。
import { esc, modal, toast } from '../core/dom.mjs';
import { openRosterReview } from './staff-roster-review.mjs';
import { isAdmin } from '../features/access.mjs';
import { staffPage } from './staff.mjs';

const ui = ctx => (ctx.accUI ||= { q: '' });
const refused = e => (e && e.code !== 'unavailable' && e.message) || '沒有存起來，請再按一次';

export async function viewStaffAccounts(ctx) {
  const { staff, classes } = ctx.state, epoch = ctx.state.epoch, admin = isAdmin(staff);
  const front=()=>ctx.state.epoch===epoch&&ctx.win.location.hash==='#staff-accounts'&&(ctx.synthetic||ctx.adapter.whoami()?.id===staff.id);
  let data;
  try { data = await ctx.adapter.listManagedAccounts(); } catch (e) {
    if (!front()) return;
    return staffPage(ctx, 'staff-accounts', '帳號', `<div class="notice warn" id="acc-denied" role="alert">${esc(refused(e))}</div>`);
  }
  if (!front()) return;
  let allClasses;
  try { allClasses = await ctx.adapter.getClasses([...new Set([...classes.map(c => c.id), ...data.students.flatMap(s => s.classes), ...data.staff.flatMap(s => s.assignedClasses || [])])]); } catch (e) {
    if (!front()) return;
    return staffPage(ctx, 'staff-accounts', '帳號', `<div class="notice warn" id="acc-denied" role="alert">${esc(refused(e))}</div>`);
  }
  if (!front()) return;
  const cname = id => allClasses.find(c => c.id === id)?.name || id, q = ui(ctx).q.trim().toLowerCase();
  const matches = s => !q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.classes.some(c => cname(c).toLowerCase().includes(q));
  const canReset=admin&&!ctx.synthetic&&ctx.adapter.canResetStudentPassword?.();
  const row = s => `<li data-acc="${esc(s.id)}"${matches(s) ? '' : ' style="display:none"'}><b>${esc(s.name)}</b><span class="dim">${esc(s.id)}</span>${s.classes.map(c => `<span class="pill">${esc(cname(c))}</span>`).join('') || '<span class="pill warn">沒有班級</span>'}
    ${s.otherClasses ? `<span class="dim">另外在 ${s.otherClasses} 個別的班</span>` : ''}<span class="spacer"></span>${admin ? `<button class="btn ghost small" type="button" data-rename="${esc(s.id)}">改姓名</button>` : ''}${canReset?`<button class="btn ghost small" type="button" data-reset-password="${esc(s.id)}">重設密碼</button>`:''}<button class="btn ghost small" type="button" data-classes="${esc(s.id)}">班級</button></li>`;
  const staffRow = s => `<li data-staff-acc="${esc(s.id)}"><b>${esc(s.name)}</b><span class="dim">${esc(s.id)}</span>${s.isSuper ? '<span class="pill ok">主管（全部的班）</span>' : (s.assignedClasses || []).map(c => `<span class="pill">${esc(cname(c))}</span>`).join('') || '<span class="pill warn">沒有負責的班</span>'}
    <span class="spacer"></span>${s.isSuper ? '' : `<button class="btn ghost small" type="button" data-staff-rename="${esc(s.id)}">英文平台名稱</button><button class="btn ghost small" type="button" data-staff-classes="${esc(s.id)}">負責的班</button>`}</li>`;
  const pickable = admin ? allClasses : classes, canCreate=ctx.synthetic||ctx.adapter.canCreateStudents?.();
  staffPage(ctx, 'staff-accounts', '帳號', `<div class="card" id="acc-help"><p>${admin ? '主管：所有學生和老師帳號。' : `老師：只看得到自己負責班（${classes.map(c => esc(c.name)).join('、')}）的學生。可以把學生移到自己負責的另一班或移出自己的班；別班的名單只有主管能改。`}</p>
     <p class="dim" id="acc-password-note">${ctx.synthetic?'合成版沒有密碼欄位，僅供操作試跑；正式版使用 VocabMaster 的 Firebase Auth。':canCreate?'學生帳號沿用 VocabMaster，新增初始密碼只在本次輸入，主管可重設學生密碼（本機模擬器）。':'使用既有 VocabMaster 帳號。新增學生及重設密碼目前仍由舊版管理，不在此入口建立。'} 改班級、改姓名都不會動學習紀錄和積分。列印登入單、刪除帳號、學期升班還沒搬（見盤點表）。</p></div>
    <div class="grid g3"><div class="stat"><div class="k">學生帳號</div><div class="v" id="acc-n">${data.students.length}</div></div>${admin ? `<div class="stat"><div class="k">老師帳號</div><div class="v" id="acc-staff-n">${data.staff.length}</div></div>` : ''}</div>
    ${canCreate?'<div class="card" id="acc-add"><h2>新增學生</h2>'+`<p class="dim">一位或一整班都一樣：一行一個姓名，或從 Excel 貼上座號與姓名，先預覽再新增。</p>
      <textarea id="acc-names" rows="3" aria-label="學生姓名，一行一個" placeholder="王小明&#10;李小華"></textarea>
      <div class="row" style="margin-top:8px"><label>班級 <select id="acc-class">${pickable.map(c => `<option value="${esc(c.id)}" ${c.id === ctx.state.classInfo?.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
       <button class="btn small" type="button" id="acc-create">預覽新增</button><span class="dim" id="acc-msg" role="status"></span></div></div>`:'<div class="card" id="acc-add"><h2>新增學生</h2><p class="dim">正式帳號建立尚未開放，請先用既有 VocabMaster 帳號管理。</p><button class="btn ghost small" type="button" id="acc-create" disabled>尚未開放新增</button></div>'}
    <div class="card"><h2>學生</h2><label class="me-search"><span>搜尋姓名、學號或班級</span><input type="search" id="acc-q" value="${esc(ui(ctx).q)}" autocomplete="off"></label>
      <ul class="list" id="acc-list">${data.students.map(row).join('')}<li id="acc-empty" class="dim" style="${data.students.some(matches) ? 'display:none' : ''}">沒有符合的學生。</li></ul></div>
    ${admin ? `<div class="card" id="acc-staff"><h2>老師帳號</h2><ul class="list" id="acc-staff-list">${data.staff.map(staffRow).join('')}</ul>
      ${ctx.synthetic?`<h3 style="margin-top:12px">新增老師</h3><div class="row"><input id="acc-staff-name" aria-label="老師姓名" placeholder="老師姓名">
       ${allClasses.map(c => `<label class="pill pick"><input type="checkbox" data-new-staff-class value="${esc(c.id)}"> ${esc(c.name)}</label>`).join('')}<button class="btn small" type="button" id="acc-staff-create">新增老師</button><span class="dim" id="acc-staff-msg" role="status"></span></div>`:'<p class="dim">新增共用教師帳號請至教室日誌管理；在這裡只設定既有老師的英文平台名稱與負責班級。</p>'}</div>` : ''}`);
  bind(ctx, data, allClasses, pickable, cname);
}

function bind(ctx, data, allClasses, pickable, cname) {
  const { doc,win } = ctx, $ = id => doc.getElementById(id), epoch=ctx.state.epoch, token=ctx.token.capture(), active=()=>ctx.state.epoch===epoch&&token.alive()&&win.location.hash==='#staff-accounts', again = () => active()&&ctx.route();
  function open(html){
    ctx.closeAccountModal?.();
    const leave=()=>{if(win.location.hash!=='#staff-accounts')m.close();};
    const m=modal(doc,html,{onClose:()=>{win.removeEventListener('hashchange',leave);if(ctx.closeAccountModal===m.close)ctx.closeAccountModal=null;}});
    ctx.closeAccountModal=m.close;win.addEventListener('hashchange',leave);return m;
  }
  const qi = $('acc-q');
  // 搜尋只過濾這次已載入的名單，不為每個字元重新查 Firestore。
  const searchable=new Map(data.students.map(s=>[s.id,[s.id,s.name,...s.classes.map(cname)].join(' ').toLowerCase()]));
  qi.oninput=()=>{
    ui(ctx).q=qi.value;const q=qi.value.trim().toLowerCase();let count=0;
    for(const row of $('acc-list').querySelectorAll('[data-acc]')){
      const show=searchable.get(row.dataset.acc).includes(q);
      row.style.display=show?'':'none';if(show)count++;
    }
    $('acc-empty').style.display=count?'none':'';
  };
  if(ctx.synthetic||ctx.adapter.canCreateStudents?.())$('acc-create').onclick = () => {
    if(!active())return;
    const classId=$('acc-class').value,msg=$('acc-msg');
    if(!pickable.some(c=>c.id===classId)){msg.textContent='請選班級';return;}
    const ok=openRosterReview(ctx,{text:$('acc-names').value,classId,className:cname(classId),students:data.students,complete:again});
    msg.textContent=ok?'':'請輸入至少一個姓名';
  };
  const rename = async (id, cur, save) => {
    if(!active())return;const m = open(`<h2>改姓名</h2><p class="dim">${esc(id)}</p><input id="rn-v" value="${esc(cur)}" aria-label="新的姓名"><p class="bad-text" id="rn-msg" role="alert"></p>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="rn-ok">儲存</button></div>`);
    m.el.querySelector('#rn-ok').onclick = async e => { const b=e.currentTarget;if(!active()||!m.el.isConnected||b.disabled)return;b.disabled=true;try { await save(m.el.querySelector('#rn-v').value); if(!active()||!m.el.isConnected)return;m.close(); toast(doc, '已儲存'); again(); } catch (e) { if(active()&&m.el.isConnected){m.el.querySelector('#rn-msg').textContent = refused(e);b.disabled=false;} } };
  };
  const pickClasses = (title, list, cur, save, note = '') => {
    if(!active())return;const m = open(`<h2>${esc(title)}</h2>${note ? `<p class="dim">${note}</p>` : ''}<div class="stack" id="pc-list">${list.map(c => `<label><input type="checkbox" data-pc value="${esc(c.id)}" ${cur.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>
      <p class="bad-text" id="pc-msg" role="alert"></p><div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="pc-ok">儲存</button></div>`);
    m.el.querySelector('#pc-ok').onclick = async e => {
      const b=e.currentTarget;if(!active()||!m.el.isConnected||b.disabled)return;b.disabled=true;
      const picked = [...m.el.querySelectorAll('[data-pc]')].filter(x => x.checked).map(x => x.value);
      try { await save(picked); if(!active()||!m.el.isConnected)return;m.close(); toast(doc, '已儲存'); again(); } catch (e) { if(active()&&m.el.isConnected){m.el.querySelector('#pc-msg').textContent = refused(e);b.disabled=false;} }
    };
  };
  doc.querySelectorAll('[data-reset-password]').forEach(b=>b.onclick=async()=>{
    if(!active()||b.disabled)return;b.disabled=true;
    let target;
    try{target=await ctx.adapter.prepareStudentPasswordReset(b.dataset.resetPassword);}
    catch(e){if(active()){toast(doc,refused(e));b.disabled=false;}return;}
    if(!active())return;b.disabled=false;
    const m=open(`<h2>重設學生密碼</h2><p><b>${esc(target.name)}</b>（${esc(target.id)}）</p><p class="notice warn">確認後舊登入將失去資料存取權，學號、班級、積分與學習紀錄保留。請將新密碼交給本人。</p>
      <form class="stack" id="reset-password-form"><label>新密碼（8～128 字元） <input id="reset-password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><label>再輸入一次 <input id="reset-confirm" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><label><input type="checkbox" id="reset-force" checked> 首次登入須更改密碼</label><p id="reset-message" role="alert"></p><button class="btn" id="reset-submit" type="submit">確認重設密碼</button><button class="btn ghost" type="button" data-close>取消</button></form>`);
    const form=m.el.querySelector('#reset-password-form'),msg=m.el.querySelector('#reset-message'),button=m.el.querySelector('#reset-submit');
    form.onsubmit=async e=>{
      e.preventDefault();if(!active()||!m.el.isConnected||button.disabled)return;
      const pw=m.el.querySelector('#reset-password'),confirm=m.el.querySelector('#reset-confirm'),password=pw.value,force=m.el.querySelector('#reset-force').checked;
      if(password!==confirm.value){msg.textContent='兩次新密碼不一致。';return;}
      pw.value='';confirm.value='';button.disabled=true;msg.textContent='重設中…';
      try{
        const r=await ctx.adapter.resetStudentPassword({id:target.id,expectedUid:target.expectedUid,password,force});
        if(!active()||!m.el.isConnected)return;
        if(r.status==='reset'){m.close();toast(doc,'已重設 '+target.id+' 的密碼，學習紀錄保留。');again();}
        else msg.textContent=r.status==='failed'?'重設未完成，原登入未由本次操作變更。請關閉後重新核對。':'重設結果尚未確認，請主管核對帳號，不要直接重送。';
      }catch(e){if(active()&&m.el.isConnected)msg.textContent=refused(e);}
    };
  });
  doc.querySelectorAll('[data-rename]').forEach(b => b.onclick = () => { const s = data.students.find(x => x.id === b.dataset.rename); rename(s.id, s.name, v => ctx.adapter.updateStudent(s.id, { name: v, expectedName: s.name })); });
  doc.querySelectorAll('[data-classes]').forEach(b => b.onclick = () => {
    const s = data.students.find(x => x.id === b.dataset.classes);
    // 老師只送自己班的選擇及原名冊；交易內保留最新其他班級，不把別班資料帶到畫面。
    pickClasses(`${s.name} 的班級`, pickable, s.classes, async picked => {
      return ctx.adapter.updateStudent(s.id, { ...(isAdmin(ctx.state.staff) ? { classes: picked } : { ownClasses: picked }), expectedClasses: s.classes });
    }, s.otherClasses ? '別的班照舊（只有主管能改）。' : '');
  });
  doc.querySelectorAll('[data-staff-rename]').forEach(b => b.onclick = () => { const s = data.staff.find(x => x.id === b.dataset.staffRename); rename(s.id, s.name, v => ctx.adapter.updateStaff(s.id, { name: v, expectedName: s.name })); });
  doc.querySelectorAll('[data-staff-classes]').forEach(b => b.onclick = () => { const s = data.staff.find(x => x.id === b.dataset.staffClasses); pickClasses(`${s.name} 負責的班`, allClasses, s.assignedClasses || [], picked => ctx.adapter.updateStaff(s.id, { assignedClasses: picked, expectedClasses: s.assignedClasses || [] })); });
  const sc = $('acc-staff-create');
  if (sc) sc.onclick = async () => {
    const msg = $('acc-staff-msg'), picked = [...doc.querySelectorAll('[data-new-staff-class]')].filter(x => x.checked).map(x => x.value);
    try { const s = await ctx.adapter.createStaff({ name: $('acc-staff-name').value, assignedClasses: picked }); toast(doc, `已新增老師帳號 ${s.id}`); again(); }
    catch (e) { msg.textContent = refused(e); msg.className = 'bad-text'; msg.setAttribute('role', 'alert'); }
  };
}
