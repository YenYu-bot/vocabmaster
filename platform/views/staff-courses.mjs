// 老師端：課程指派。照 VocabMaster manageCourseClasses／saveCourseClasses 和 bhcs-system 規則 vmTeacherCourseOk：
//   老師只能勾、取消自己負責的班；別班的指派原樣保留；至少留一個班；未分派或只在別班的課程只有主管能改。主管任何班都可以。
// 勾選只存在這台瀏覽器的草稿（重新整理還在），按「儲存」才寫一次資料層（一門課一次）；資料層會再檢查一次，不行就拒絕。
import { esc, toast } from '../core/dom.mjs';
import { assignDraftKey, readJSON, removeKey } from '../data/store.mjs';
import { canEditCourse, courseClasses, isAdmin } from '../features/access.mjs';
import { staffPage } from './staff.mjs';

export async function viewStaffCourses(ctx) {
  const { staff, classes } = ctx.state, epoch = ctx.state.epoch;
  const courses = await ctx.adapter.getCourses();
  const allClasses = await ctx.adapter.getClasses([...new Set([...classes.map(c => c.id), ...courses.flatMap(courseClasses)])]);
  if (ctx.state.epoch !== epoch) return;
  const mine = new Set(classes.map(c => c.id)), admin = isAdmin(staff), cname = id => allClasses.find(c => c.id === id)?.name || id;
  const draftOf = c => readJSON(ctx.storage, assignDraftKey(staff.id, c.id));
  const pickable = admin ? allClasses : classes;
  const editable = courses.filter(c => canEditCourse(staff, c)), others = courses.filter(c => !canEditCourse(staff, c) && courseClasses(c).length), loose = courses.filter(c => !canEditCourse(staff, c) && !courseClasses(c).length);
  const card = c => {
    const now = courseClasses(c), draft = draftOf(c), want = draft ? draft.classIds : now, otherIds = now.filter(id => !admin && !mine.has(id));
    return `<li class="assign" data-course="${esc(c.id)}"><div class="assign-h"><b>${esc(c.name)}</b><span class="dim">目前：${now.length ? now.map(cname).map(esc).join('、') : '未分派'}</span></div>
      <div class="row" role="group" aria-label="${esc(c.name)} 指派到">${pickable.map(k => `<label class="pill pick"><input type="checkbox" data-assign="${esc(c.id)}" value="${esc(k.id)}" ${want.includes(k.id) ? 'checked' : ''}> ${esc(k.name)}</label>`).join('')}</div>
      ${otherIds.length ? `<p class="dim">別班：${otherIds.map(cname).map(esc).join('、')}（只有主管能改，儲存時照舊保留）</p>` : ''}
      ${draft ? '<p class="notice warn" data-draft>有還沒儲存的變更（重新整理也會留著）</p>' : ''}
      <div class="row"><button class="btn small" type="button" data-save="${esc(c.id)}" ${draft ? '' : 'disabled'}>儲存</button>${draft ? `<button class="btn ghost small" type="button" data-undo="${esc(c.id)}">取消變更</button>` : ''}<span class="dim" data-msg="${esc(c.id)}" role="status"></span></div></li>`;
  };
  const lock = c => `<li data-course="${esc(c.id)}" data-locked><b>${esc(c.name)}</b><span class="spacer"></span><span class="dim">${courseClasses(c).length ? courseClasses(c).map(cname).map(esc).join('、') : '未分派'}</span><span class="pill">🔒 只有主管能改</span></li>`;
  staffPage(ctx, 'staff-courses', '課程指派', `<div class="card" id="assign-help"><p>一門課程＝一本課本，可以同時指派給好幾個班。${admin ? '主管可以指派到任何班，也可以全部取消（變成未分派）。' : '你只能勾、取消自己負責的班（' + classes.map(c => esc(c.name)).join('、') + '）；別班的指派照舊。課程至少要留一個班。未分派的課程請主管指派。'}</p>
     <p class="dim">課程分派會改學生看得到哪些課本：分派給這班的課本學生才打得開。正式版真正的班級隔離要由 Firestore 規則保證。</p></div>
    <div class="card"><h2>${admin ? '全部課程' : '可以指派的課程'}（${editable.length}）</h2><ul class="list" id="assign-list">${editable.map(card).join('') || '<li class="dim">沒有。</li>'}</ul></div>
    ${others.length ? `<div class="card"><h2>別班的課程（${others.length}）</h2><p class="dim">只指派給別班的課程，只有主管能改。</p><ul class="list" id="assign-others">${others.map(lock).join('')}</ul></div>` : ''}
    ${loose.length ? `<div class="card"><h2>未分派的課程（${loose.length}）</h2><p class="dim">還沒指派給任何班，學生看不到。請主管指派。</p><ul class="list" id="assign-loose">${loose.map(lock).join('')}</ul></div>` : ''}`);
  bind(ctx, courses);
}

function bind(ctx, courses) {
  const { doc, storage } = ctx, staff = ctx.state.staff;
  const boxes = cid => [...doc.querySelectorAll(`[data-assign="${CSS_ESC(cid)}"]`)];
  // 勾選改草稿（只存本機，不寫資料層）
  doc.querySelectorAll('[data-assign]').forEach(b => b.onchange = () => {
    const c = courses.find(x => x.id === b.dataset.assign), now = courseClasses(c);
    const pickedIds = boxes(c.id).filter(x => x.checked).map(x => x.value), shown = boxes(c.id).map(x => x.value);
    const want = [...now.filter(id => !shown.includes(id)), ...pickedIds];
    if ([...want].sort().join() === [...now].sort().join()) removeKey(storage, assignDraftKey(staff.id, c.id));
    else ctx.saveLocal(assignDraftKey(staff.id, c.id), { classIds: want });   // 存不進去會說一次（重新整理草稿就不見）
    viewStaffCourses(ctx);
  });
  doc.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { removeKey(storage, assignDraftKey(staff.id, b.dataset.undo)); viewStaffCourses(ctx); });
  doc.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
    const cid = b.dataset.save, d = readJSON(storage, assignDraftKey(staff.id, cid)), msg = doc.querySelector(`[data-msg="${CSS_ESC(cid)}"]`), epoch = ctx.state.epoch;
    if (!d) return;
    b.disabled = true; msg.textContent = '儲存中…';
    try {
      await ctx.adapter.setCourseClasses(cid, d.classIds);
      removeKey(storage, assignDraftKey(staff.id, cid));
      if (ctx.state.epoch !== epoch) return;
      toast(doc, '課程指派已儲存');
      await ctx.reloadStaff(); ctx.route();
    } catch (e) {
      if (ctx.state.epoch !== epoch) return;
      b.disabled = false; msg.textContent = (e && e.code !== 'unavailable' && e.message) || '沒有存起來，請再按一次'; msg.setAttribute('role', 'alert'); msg.className = 'bad-text';
    }
  });
}
const CSS_ESC = s => String(s).replace(/["\\]/g, '\\$&');
