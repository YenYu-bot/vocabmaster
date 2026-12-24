// 帳號管理（#staff-accounts）：照 VocabMaster 管理端「帳號」（renderAccountList、openAddStudents、editAccountName、manageStudentClass、manageAdminClass）
// 和「學生 → 班級名單」（openRoster、rosterRemove、canTransferStudent）。
//   主管：所有學生、老師帳號；新增學生（貼姓名、選班，學號照順序編）、改姓名、改班級；新增老師、改老師負責的班。
//   老師：只看得到自己負責班的學生；可以在自己的班新增學生、把學生移到自己的另一班或移出自己的班（別班照舊，只有主管能改）。
//   合成版沒有密碼欄位：正式版的帳號和密碼由 Firebase Auth 建立、重設，畫面不顯示、也不存明文密碼。
//   改班級、改姓名都不動學習紀錄和積分（換回原來的班，排程、紀錄都還在）。
import { esc, modal, toast } from '../core/dom.mjs';
import { isAdmin } from '../features/access.mjs';
import { staffPage } from './staff.mjs';

const ui = ctx => (ctx.accUI ||= { q: '' });
const refused = e => (e && e.code !== 'unavailable' && e.message) || '沒有存起來，請再按一次';

export async function viewStaffAccounts(ctx) {
  const { staff, classes } = ctx.state, epoch = ctx.state.epoch, admin = isAdmin(staff);
  let data;
  try { data = await ctx.adapter.listManagedAccounts(); } catch (e) {
    if (ctx.state.epoch !== epoch) return;
    return staffPage(ctx, 'staff-accounts', '帳號', `<div class="notice warn" id="acc-denied" role="alert">${esc(refused(e))}</div>`);
  }
  if (ctx.state.epoch !== epoch) return;
  const allClasses = await ctx.adapter.getClasses([...new Set([...classes.map(c => c.id), ...data.students.flatMap(s => s.classes), ...data.staff.flatMap(s => s.assignedClasses || [])])]);
  const cname = id => allClasses.find(c => c.id === id)?.name || id, q = ui(ctx).q.trim().toLowerCase();
  const shown = data.students.filter(s => !q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.classes.some(c => cname(c).toLowerCase().includes(q)));
  const row = s => `<li data-acc="${esc(s.id)}"><b>${esc(s.name)}</b><span class="dim">${esc(s.id)}</span>${s.classes.map(c => `<span class="pill">${esc(cname(c))}</span>`).join('') || '<span class="pill warn">沒有班級</span>'}
    ${s.otherClasses ? `<span class="dim">另外在 ${s.otherClasses} 個別的班</span>` : ''}<span class="spacer"></span>${admin ? `<button class="btn ghost small" type="button" data-rename="${esc(s.id)}">改姓名</button>` : ''}<button class="btn ghost small" type="button" data-classes="${esc(s.id)}">班級</button></li>`;
  const staffRow = s => `<li data-staff-acc="${esc(s.id)}"><b>${esc(s.name)}</b><span class="dim">${esc(s.id)}</span>${s.isSuper ? '<span class="pill ok">主管（全部的班）</span>' : (s.assignedClasses || []).map(c => `<span class="pill">${esc(cname(c))}</span>`).join('') || '<span class="pill warn">沒有負責的班</span>'}
    <span class="spacer"></span>${s.isSuper ? '' : `<button class="btn ghost small" type="button" data-staff-rename="${esc(s.id)}">改姓名</button><button class="btn ghost small" type="button" data-staff-classes="${esc(s.id)}">負責的班</button>`}</li>`;
  const pickable = admin ? allClasses : classes;
  staffPage(ctx, 'staff-accounts', '帳號', `<div class="card" id="acc-help"><p>${admin ? '主管：所有學生和老師帳號。' : `老師：只看得到自己負責班（${classes.map(c => esc(c.name)).join('、')}）的學生。可以在自己的班新增學生、把學生移到自己的另一班或移出自己的班；別班的名單只有主管能改。`}</p>
     <p class="dim" id="acc-password-note">合成版沒有密碼欄位。正式版的帳號和密碼由 Firebase Auth 建立、重設，畫面不顯示密碼，也不存明文。改班級、改姓名都不會動學習紀錄和積分。重設密碼、列印登入單、刪除帳號、學期升班還沒搬（見盤點表）。</p></div>
    <div class="grid g3"><div class="stat"><div class="k">學生帳號</div><div class="v" id="acc-n">${data.students.length}</div></div>${admin ? `<div class="stat"><div class="k">老師帳號</div><div class="v" id="acc-staff-n">${data.staff.length}</div></div>` : ''}</div>
    <div class="card" id="acc-add"><h2>新增學生</h2><p class="dim">一位或一整班都一樣：一行一個姓名，選班級，學號依序編號。</p>
      <textarea id="acc-names" rows="3" aria-label="學生姓名，一行一個" placeholder="王小明&#10;李小華"></textarea>
      <div class="row" style="margin-top:8px"><label>班級 <select id="acc-class">${pickable.map(c => `<option value="${esc(c.id)}" ${c.id === ctx.state.classInfo?.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
       <button class="btn small" type="button" id="acc-create">新增學生</button><span class="dim" id="acc-msg" role="status"></span></div></div>
    <div class="card"><h2>學生</h2><label class="me-search"><span>搜尋姓名、學號或班級</span><input type="search" id="acc-q" value="${esc(ui(ctx).q)}" autocomplete="off"></label>
      <ul class="list" id="acc-list">${shown.map(row).join('') || '<li class="dim">沒有符合的學生。</li>'}</ul></div>
    ${admin ? `<div class="card" id="acc-staff"><h2>老師帳號</h2><ul class="list" id="acc-staff-list">${data.staff.map(staffRow).join('')}</ul>
      <h3 style="margin-top:12px">新增老師</h3><div class="row"><input id="acc-staff-name" aria-label="老師姓名" placeholder="老師姓名">
       ${allClasses.map(c => `<label class="pill pick"><input type="checkbox" data-new-staff-class value="${esc(c.id)}"> ${esc(c.name)}</label>`).join('')}<button class="btn small" type="button" id="acc-staff-create">新增老師</button><span class="dim" id="acc-staff-msg" role="status"></span></div></div>` : ''}`);
  bind(ctx, data, allClasses, pickable, cname);
}

function bind(ctx, data, allClasses, pickable, cname) {
  const { doc } = ctx, $ = id => doc.getElementById(id), again = () => viewStaffAccounts(ctx);
  const qi = $('acc-q'); let t = null;
  qi.oninput = () => { ctx.win.clearTimeout(t); t = ctx.win.setTimeout(() => { ui(ctx).q = qi.value; again().then(() => { const n = doc.getElementById('acc-q'); n.focus(); }); }, 200); };
  $('acc-create').onclick = async () => {
    const names = $('acc-names').value.split('\n').map(s => s.trim()).filter(Boolean), msg = $('acc-msg');
    if (!names.length) { msg.textContent = '請輸入至少一個姓名'; return; }
    $('acc-create').disabled = true; msg.textContent = '新增中…';
    try { const made = await ctx.adapter.createStudents({ names, classId: $('acc-class').value }); toast(doc, `已新增 ${made.length} 位：${made.map(m => m.id).join('、')}`, 4000); again(); }
    catch (e) { $('acc-create').disabled = false; msg.textContent = refused(e); msg.className = 'bad-text'; msg.setAttribute('role', 'alert'); }
  };
  const rename = async (id, cur, save) => {
    const m = modal(doc, `<h2>改姓名</h2><p class="dim">${esc(id)}</p><input id="rn-v" value="${esc(cur)}" aria-label="新的姓名"><p class="bad-text" id="rn-msg" role="alert"></p>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="rn-ok">儲存</button></div>`);
    m.el.querySelector('#rn-ok').onclick = async () => { try { await save(m.el.querySelector('#rn-v').value); m.close(); toast(doc, '已儲存'); again(); } catch (e) { m.el.querySelector('#rn-msg').textContent = refused(e); } };
  };
  const pickClasses = (title, list, cur, save, note = '') => {
    const m = modal(doc, `<h2>${esc(title)}</h2>${note ? `<p class="dim">${note}</p>` : ''}<div class="stack" id="pc-list">${list.map(c => `<label><input type="checkbox" data-pc value="${esc(c.id)}" ${cur.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>
      <p class="bad-text" id="pc-msg" role="alert"></p><div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="pc-ok">儲存</button></div>`);
    m.el.querySelector('#pc-ok').onclick = async () => {
      const picked = [...m.el.querySelectorAll('[data-pc]')].filter(x => x.checked).map(x => x.value);
      try { await save(picked); m.close(); toast(doc, '已儲存'); again(); } catch (e) { m.el.querySelector('#pc-msg').textContent = refused(e); }
    };
  };
  doc.querySelectorAll('[data-rename]').forEach(b => b.onclick = () => { const s = data.students.find(x => x.id === b.dataset.rename); rename(s.id, s.name, v => ctx.adapter.updateStudent(s.id, { name: v })); });
  doc.querySelectorAll('[data-classes]').forEach(b => b.onclick = () => {
    const s = data.students.find(x => x.id === b.dataset.classes), shownIds = pickable.map(c => c.id);
    // 老師只看到自己的班：畫面上沒列的班（別班）原樣補回去再送；資料層也會再檢查一次（別班的變更一律拒絕）
    pickClasses(`${s.name} 的班級`, pickable, s.classes, async picked => {
      const full = await ctx.adapter.getAccount(s.id), keep = (full?.classes || []).filter(c => !shownIds.includes(c));
      return ctx.adapter.updateStudent(s.id, { classes: [...keep, ...picked] });
    }, s.otherClasses ? '別的班照舊（只有主管能改）。' : '');
  });
  doc.querySelectorAll('[data-staff-rename]').forEach(b => b.onclick = () => { const s = data.staff.find(x => x.id === b.dataset.staffRename); rename(s.id, s.name, v => ctx.adapter.updateStaff(s.id, { name: v })); });
  doc.querySelectorAll('[data-staff-classes]').forEach(b => b.onclick = () => { const s = data.staff.find(x => x.id === b.dataset.staffClasses); pickClasses(`${s.name} 負責的班`, allClasses, s.assignedClasses || [], picked => ctx.adapter.updateStaff(s.id, { assignedClasses: picked })); });
  const sc = $('acc-staff-create');
  if (sc) sc.onclick = async () => {
    const msg = $('acc-staff-msg'), picked = [...doc.querySelectorAll('[data-new-staff-class]')].filter(x => x.checked).map(x => x.value);
    try { const s = await ctx.adapter.createStaff({ name: $('acc-staff-name').value, assignedClasses: picked }); toast(doc, `已新增老師帳號 ${s.id}`); again(); }
    catch (e) { msg.textContent = refused(e); msg.className = 'bad-text'; msg.setAttribute('role', 'alert'); }
  };
}
