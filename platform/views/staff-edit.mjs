// 課程編輯（#staff-edit）和文法題庫（#staff-edit-grammar）：照 VocabMaster 管理端「內容」那一組
//   （addCourse、editCourseName、renderWords、editWord／saveEditWord、deleteWord、importWords；renderAdminGrammar、addGrammarSet、openGrammarImport、
//    parseAndImportGrammar、confirmImportGrammar、previewGrammarSet、deleteGrammarQuestion、deleteGrammarSet）。
//   課程：老師只能編輯指派給自己班的課程，新增的課程放在自己這一班；主管全部都能改，新增的課程是未分派（之後到「課程指派」指派）。
//   單字：英文、中文必填；貼上匯入用照原樣搬過來的解析（features/old-parsers.mjs parsePastedWords），同一門課程已有的英文略過、不覆蓋。
//   刪一個字只是課程裡不再有這個字，學生的排程、答題統計、積分都不動。課程分派在「課程指派」頁。
//   文法題庫：題組不分班（照 VocabMaster），老師、主管都能新增題組、貼上解析卷匯入（parseGrammarText）、刪題目、刪題組。
//   還沒搬：從 PDF／Word 選檔匯入單字（modules/vocab-import*.js）、從 docx 匯入文法、單字排序、課程分類、課程回收站、列印單字卷（見盤點表）。
import { esc, modal, toast } from '../core/dom.mjs';
import { canEditCourse, isAdmin } from '../features/access.mjs';
import { parseGrammarText } from '../features/old-parsers.mjs';
import { courseCategory, filterCourses } from '../features/course-meta.mjs';
import { GRADE_LEVELS } from '../features/contract/answers.mjs';
import { openCourseMeta } from './staff-course-meta.mjs';
import { openStaffWorksheet } from './staff-worksheet.mjs';
import { bindWordReview } from './word-review.mjs';
import {unitRefIds} from '../features/course-words.mjs';
import { authoredWord,wordEditVersion } from '../features/word-authoring.mjs';
import { staffPage, staffUI, classChips, bindChips } from './staff.mjs';

const refused = e => (e && e.code !== 'unavailable' && e.message) || '沒有存起來，請再按一次';
const tabs = cur => `<div class="row" role="tablist" aria-label="課程編輯">${[['#staff-edit', '課程與單字', 'words'], ['#staff-edit-grammar', '文法題庫', 'grammar']].map(([h, t, k]) => `<a class="btn small ${k === cur ? '' : 'ghost'}" role="tab" aria-selected="${k === cur}" href="${h}">${t}</a>`).join('')}</div>`;

export async function viewStaffEdit(ctx, rest = []) {
  if (rest[0] === 'grammar') return grammarPage(ctx);
  const { staff, classInfo } = ctx.state, epoch = ctx.state.epoch, admin = isAdmin(staff), ui = staffUI(ctx);
  const seq=ui.editSeq=(ui.editSeq||0)+1;
  const allCourses=(await ctx.adapter.getCourses()).filter(c=>canEditCourse(staff,c));
  if(ctx.state.epoch!==epoch||ui.editSeq!==seq||ctx.win.location.hash!=='#staff-edit')return;
  const f=ui.editFilter||{}, courses=filterCourses(allCourses,f);
  const cur = courses.find(c => c.id === ui.editCourse) || courses[0] || null;
  const words = cur ? await ctx.adapter.getWords([cur.id]) : [];
  if (ctx.state.epoch !== epoch||ui.editSeq!==seq||ctx.win.location.hash!=='#staff-edit') return;
  const unitName = id => (cur?.units || []).find(u => u.id === id)?.name || '';
  // 單元引用的字（家在別門課程，一個字一筆）：列出來但不能在這裡改、刪——要到它的家那門課程改，改了每個單元都一樣
  const own = words.filter(w => w.cid === cur?.id), refs = words.filter(w => w.cid !== cur?.id);
  const homeName = cid => (allCourses.find(c => c.id === cid)?.name) || cid;
  staffPage(ctx, 'staff-edit', '課程編輯', `${tabs('words')}${admin ? '' : classChips(ctx)}
    <div class="card" id="edit-help"><p>${admin ? '主管：所有課程都能改；新增的課程是「未分派」，到「課程指派」再指派給班級。' : `老師：只能編輯指派給自己班的課程；新增的課程放在${esc(classInfo.name)}。`}</p>
     <p class="dim">刪一個字只是課程裡不再有這個字，學生已經有的排程、答題統計、積分都不動。單字排序、回收站還沒搬（見盤點表）。</p>
     <div class="row"><input id="ec-new" aria-label="新課程名稱" placeholder="新課程名稱"><button class="btn small" type="button" id="ec-create">新增課程</button><span class="dim" id="ec-msg" role="status"></span></div></div>
    ${allCourses.length?`<div class="card"><h2>尋找教材（${courses.length}/${allCourses.length}）</h2><div class="row">
      <label class="field"><span>教材分類</span><select id="ec-filter-category"><option value="">全部</option>${[...new Set(allCourses.map(courseCategory))].sort().map(x=>`<option value="${esc(x)}" ${f.category===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="field"><span>學部</span><select id="ec-filter-grade"><option value="">全部</option>${GRADE_LEVELS.map(x=>`<option value="${x}" ${f.grade===x?'selected':''}>${x}</option>`).join('')}</select></label>
      <label class="field"><span>名稱／版本／冊次</span><input id="ec-filter-query" value="${esc(f.query||'')}" placeholder="搜尋教材"></label><button class="btn small" id="ec-filter-apply" type="button">搜尋</button><button class="btn ghost small" id="ec-filter-clear" type="button">清除</button></div></div>`:''}
    ${courses.length ? `<div class="card"><div class="row" id="ec-courses" role="group" aria-label="選課程">${courses.map(c => `<button class="btn small ${c.id === cur.id ? '' : 'ghost'}" type="button" data-ec="${esc(c.id)}" aria-pressed="${c.id === cur.id}">${esc(c.name)}</button>`).join('')}</div></div>
    <div class="card" id="ec-course" data-course="${esc(cur.id)}"><div class="head-row"><h2 id="ec-name">${esc(cur.name)}</h2><button class="btn ghost small" type="button" id="ec-rename">改名稱</button><button class="btn ghost small" type="button" id="ec-meta">教材資料</button><button class="btn ghost small" type="button" id="ec-print">列印字表／小考卷</button><span class="dim">${own.length} 個字${refs.length ? `（單元另外引用 ${refs.length} 個別門課程的字）` : ''}・${(cur.units || []).length} 個單元</span></div>
      <p class="dim" id="ec-meta-text">${esc([courseCategory(cur),cur.gradeLevel,cur.edition,cur.volume].filter(Boolean).join("・"))}</p><div class="row"><input id="ec-unit" aria-label="新單元名稱" placeholder="新單元名稱（例：Unit 4）"><button class="btn ghost small" type="button" id="ec-unit-add">新增單元</button></div>
      <h3 style="margin-top:12px">新增一個字</h3><div class="row" id="ec-add"><input id="ew-en" aria-label="英文" placeholder="英文" lang="en"><input id="ew-zh" aria-label="中文" placeholder="中文"><input id="ew-pos" aria-label="詞性" placeholder="詞性（n.）" size="6">
       <select id="ew-unit" aria-label="單元"><option value="">（不分單元）</option>${(cur.units || []).map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select><button class="btn small" type="button" id="ew-save">新增</button><span class="dim" id="ew-msg" role="status"></span></div>
      <h3 style="margin-top:12px">匯入教材</h3>
      <div class="panel" id="ec-file-panel"><label class="field"><span>選擇 PDF、DOC 或 DOCX（教用版）</span><input id="ec-file" type="file" accept=".pdf,.doc,.docx"></label>
      <p class="dim" id="ec-file-help">檔案只在本機辨識。初次需要網路載入固定驗證的解析元件；掃描圖片與缺少答案的檔案需手動補正。</p>
      <div id="ec-file-status" role="status"></div><div class="row" id="ec-file-groups"></div></div>
      <h3 style="margin-top:12px">貼上匯入</h3><p class="dim">一行一個字：<code>英文 | 中文 | 詞性 | 例句 | 音標</code>、<code>英文,中文,詞性,例句</code>，或整段「1apple n. 蘋果2run v. 跑」（照 VocabMaster）。同一門課程已有的英文會略過、不覆蓋。</p>
      <label class="field"><span>匯入單元</span><select id="ec-import-unit"><option value="">（不分單元）</option>${(cur.units || []).map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></label><textarea id="ec-paste" rows="3" aria-label="貼上單字"></textarea><div class="row"><button class="btn ghost small" type="button" id="ec-parse">解析</button></div><div id="ec-preview"></div>
      <ul class="list" id="ec-words" style="margin-top:12px">${own.map(w => `<li data-wid="${esc(w.id)}"><b lang="en">${esc(w.en)}</b><span>${esc(w.zh)}</span><span class="dim">${esc(w.pos || '')}</span>${w.unit ? `<span class="pill">${esc(unitName(w.unit) || w.unit)}</span>` : ''}<span class="spacer"></span>
        <button class="btn ghost small" type="button" data-ew="${esc(w.id)}">編輯</button><button class="btn ghost small" type="button" data-ewdel="${esc(w.id)}">刪除</button></li>`).join('') || '<li class="dim">這門課程還沒有單字。</li>'}</ul>
      ${refs.length ? `<details id="ec-refs" style="margin-top:8px"><summary>單元引用的字 ${refs.length} 個（家在別門課程，要到那門課程改）</summary><ul class="list">${refs.map(w => `<li data-ref="${esc(w.id)}"><b lang="en">${esc(w.en)}</b><span>${esc(w.zh)}</span><span class="spacer"></span><span class="pill">家：${esc(homeName(w.cid))}</span></li>`).join('')}</ul></details>` : ''}</div>`
      : '<div class="card" id="ec-none"><p>沒有符合條件、可編輯的課程。</p></div>'}`);
  bindCourse(ctx, cur, words);
  if (!admin) bindChips(ctx, '#staff-edit');
}

function bindCourse(ctx, cur, words) {
  const { doc,win } = ctx, $ = id => doc.getElementById(id),ui=staffUI(ctx);
  const epoch=ctx.state.epoch,seq=ui.editSeq,owner=ctx.state.staff?.id,cid=ctx.state.classInfo?.id,screen=$('edit-help');
  const same=()=>ui.editSeq===seq&&ctx.state.staff?.id===owner&&ctx.state.classInfo?.id===cid&&win.location.hash==='#staff-edit'&&$('edit-help')===screen;
  const active=()=>same()&&ctx.state.epoch===epoch;
  const again=()=>{if(same())return ctx.route();};
  const refresh=async()=>{if(!active())return;await ctx.reloadStaff();if(same())await again();};
  const open=html=>{ctx.closeEditModal?.();const leave=()=>{if(win.location.hash!=='#staff-edit')m.close();};
    const m=modal(doc,html,{onClose:()=>{win.removeEventListener('hashchange',leave);if(ctx.closeEditModal===m.close)ctx.closeEditModal=null;}});ctx.closeEditModal=m.close;win.addEventListener('hashchange',leave);return m;};
  const run=async(btn,job,onSuccess,onError)=>{if(!active()||!btn?.isConnected||btn.disabled)return;btn.disabled=true;try{const r=await job();if(active()&&btn.isConnected)await onSuccess(r);}catch(e){if(active()&&btn.isConnected)onError(e);}finally{if(active()&&btn.isConnected)btn.disabled=false;}};
  const fail = (el, e) => { if(!el)return;el.textContent = refused(e); el.className = 'bad-text'; el.setAttribute('role', 'alert'); };
  $('ec-create').onclick = ()=>run($('ec-create'),()=>ctx.adapter.createCourse({name:$('ec-new').value,classId:cid}),async c=>{ui.editCourse=c.id;ui.editFilter={};toast(doc,'已新增課程');await refresh();},e=>fail($('ec-msg'),e));
  if($('ec-filter-apply')){
    $('ec-filter-apply').onclick=()=>{if(!active())return;ui.editFilter={category:$('ec-filter-category').value,grade:$('ec-filter-grade').value,query:$('ec-filter-query').value};ctx.closeCourseMeta?.();ctx.closeWorksheet?.();ctx.closeEditModal?.();again();};
    $('ec-filter-clear').onclick=()=>{if(!active())return;ui.editFilter={};ctx.closeCourseMeta?.();ctx.closeWorksheet?.();ctx.closeEditModal?.();again();};
  }
  if (!cur) return;
  if($('ec-meta'))$('ec-meta').onclick=()=>{if(active())openCourseMeta(ctx,cur,()=>{ui.editFilter={};again();});};
  if ($('ec-print')) $('ec-print').onclick = ()=>run($('ec-print'),async()=>{
    if(ctx.synthetic)return {course:cur,words};
    ctx.adapter.clearCache?.();const course=(await ctx.adapter.getCourses()).find(c=>c.id===cur.id);
    if(!course||!canEditCourse(ctx.state.staff,course)||!active())throw Error('課程權限已變更，請重新讀取');
    const latest=await ctx.adapter.getWords([course.id]),have=new Set(latest.map(w=>w.id));
    if(ctx.adapter.staleBorrowed?.().includes(course.id)||(course.units||[]).some(u=>unitRefIds(u).some(id=>!have.has(id))))throw Error('教材有尚未同步的共用單字，請先同步再列印');
    return {course,words:latest};
  },data=>openStaffWorksheet(ctx,data.course,data.words),e=>toast(doc,refused(e)));
  doc.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => { if(!active())return;ctx.closeWorksheet?.();ctx.closeCourseMeta?.();ctx.closeEditModal?.(); if ($('ec-print')) $('ec-print').disabled = true; ui.editCourse = b.dataset.ec; again(); });
  $('ec-rename').onclick = () => {
    if(!active())return;const m = open(`<h2>改課程名稱</h2><input id="cr-v" value="${esc(cur.name)}" aria-label="課程名稱"><p class="bad-text" id="cr-msg" role="alert"></p><div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="cr-ok">儲存</button></div>`);
    m.el.querySelector('#cr-ok').onclick=()=>run(m.el.querySelector('#cr-ok'),()=>ctx.adapter.updateCourse(cur.id,{name:m.el.querySelector('#cr-v').value}),async()=>{m.close();toast(doc,'已儲存');await refresh();},e=>fail(m.el.querySelector('#cr-msg'),e));
  };
  $('ec-unit-add').onclick=()=>run($('ec-unit-add'),()=>ctx.adapter.updateCourse(cur.id,{addUnit:$('ec-unit').value}),()=>{toast(doc,'已新增單元');return again();},e=>toast(doc,refused(e)));
  $('ew-save').onclick=()=>run($('ew-save'),()=>{const {word,errors}=authoredWord({en:$('ew-en').value,zh:$('ew-zh').value,pos:$('ew-pos').value,unit:$('ew-unit').value,accept:[]},cur.units||[]);if(errors.length)throw Error(errors[0]);return ctx.adapter.saveWord(cur.id,word);},async()=>{toast(doc,'已新增');await refresh();},e=>fail($('ew-msg'),e));
  bindWordReview(ctx, cur, again, words.filter(w=>w.cid===cur.id));
  doc.querySelectorAll('[data-ew]').forEach(b => b.onclick = () => {
    if(!active())return;const w = words.find(x => x.id === b.dataset.ew);
    const f = (id, label, v, lang = '') => `<label class="field"><span>${label}</span><input id="${id}" value="${esc(v || '')}" ${lang ? `lang="${lang}"` : ''}></label>`;
    const aliases = (w.accept || []).filter(a => typeof a === 'string' || !a.inSentence).map(a => typeof a === 'string' ? a : a.en).join(', ');
    const sentenceAliases = (w.accept || []).filter(a => a?.inSentence === true).map(a => a.en).join(', ');
    const m = open(`<h2>編輯單字</h2>${f('ee-en', '英文', w.en, 'en')}${f('ee-zh', '中文', w.zh)}${f('ee-pos', '詞性', w.pos)}${f('ee-ex', '例句', w.ex, 'en')}${f('ee-ph', '音標（選填）', w.phonetic)}
      ${f('ee-alias', '其他可接受拼法（逗號分隔，不適用例句）', aliases, 'en')}
      ${f('ee-alias-sentence', '也接受於例句的拼法（逗號分隔）', sentenceAliases, 'en')}
      ${w.accept === undefined ? '<p class="dim">舊字維持原判分方式；修改英文或設定別名後改用明確答案。</p>' : ''}
      <label class="field"><span>單元</span><select id="ee-unit"><option value="">（不分單元）</option>${(cur.units || []).map(u => `<option value="${esc(u.id)}" ${u.id === w.unit ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <p class="bad-text" id="ee-msg" role="alert"></p><div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="ee-ok">儲存</button></div>`);
    const v = id => m.el.querySelector('#' + id).value;
    m.el.querySelector('#ee-ok').onclick = ()=>run(m.el.querySelector('#ee-ok'),()=>{const next = { id: w.id, en: v('ee-en'), zh: v('ee-zh'), pos: v('ee-pos'), ex: v('ee-ex'), phonetic: v('ee-ph'), unit: v('ee-unit') };
      if (w.accept !== undefined || next.en.trim() !== w.en || v('ee-alias').trim() || v('ee-alias-sentence').trim()) {
        const list = (val, inSentence) => val.split(/[,，]/).map(x=>x.trim()).filter(Boolean).map(en=>({en,inSentence}));
        next.accept = [...list(v('ee-alias'),false), ...list(v('ee-alias-sentence'),true)];
        const { errors } = authoredWord(next,cur.units || []); if(errors.length) throw new Error(errors[0]);
      }
      return ctx.adapter.saveWord(cur.id,next,wordEditVersion(w));},async()=>{m.close();toast(doc,'已儲存');await refresh();},e=>fail(m.el.querySelector('#ee-msg'),e));
  });
  doc.querySelectorAll('[data-ewdel]').forEach(b => b.onclick = () => {
    if(!active())return;const w = words.find(x => x.id === b.dataset.ewdel);
    const m = open(`<h2>刪除「${esc(w.en)}」？</h2><p>這門課程不再有這個字。學生已經有的排程、答題統計、積分都不動。</p><p class="bad-text" id="wd-msg" role="alert"></p>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="wd-ok">刪除</button></div>`);
    m.el.querySelector('#wd-ok').onclick=()=>run(m.el.querySelector('#wd-ok'),()=>ctx.adapter.deleteWord(w.id,cur.id,wordEditVersion(w)),async()=>{m.close();toast(doc,'已刪除');await refresh();},e=>fail(m.el.querySelector('#wd-msg'),e));
  });
}

async function grammarPage(ctx) {
  const epoch = ctx.state.epoch, sets = await ctx.adapter.getGrammarSets(), ui = staffUI(ctx);
  if (ctx.state.epoch !== epoch) return;
  staffPage(ctx, 'staff-edit', '文法題庫', `${tabs('grammar')}<div class="card" id="gb-help"><p>文法題組不分班（照 VocabMaster），學生在「課程練習 → 文法」看得到有題目的題組。答對每題 5 分，同一組一天只算第一次。</p>
    <p class="dim">貼上解析卷格式：一行題目（開頭「（　）」）、一行選項（（A）…（B）…），再一行「答案：（A）」，可以加「解析：」「難易度：易／中／難」。從 docx 匯入還沒搬（見盤點表）。</p>
    <div class="row"><input id="gb-name" aria-label="題組名稱" placeholder="題組名稱"><input id="gb-desc" aria-label="說明" placeholder="說明（選填）"><button class="btn small" type="button" id="gb-create">新增題組</button><span class="dim" id="gb-msg" role="status"></span></div></div>
    <div class="card"><ul class="list" id="gb-sets">${sets.map(s => `<li data-gset="${esc(s.id)}"><b>${esc(s.name)}</b><span class="dim">${esc(s.desc || '')}・${s.questions.length} 題</span><span class="spacer"></span>
      <button class="btn small" type="button" data-gimport="${esc(s.id)}">匯入題目</button><button class="btn ghost small" type="button" data-gview="${esc(s.id)}">查看題目</button><button class="btn ghost small" type="button" data-gdel="${esc(s.id)}">刪除</button></li>`).join('') || '<li class="dim">尚無題組，請新增。</li>'}</ul></div>
    ${ui.gImport ? `<div class="card" id="gb-import"><h2>匯入題目 → ${esc(sets.find(s => s.id === ui.gImport)?.name || '')}</h2><textarea id="gb-text" rows="6" aria-label="貼上題目文字"></textarea>
      <div class="row"><button class="btn small" type="button" id="gb-parse">解析並匯入</button><button class="btn ghost small" type="button" id="gb-close">關閉</button></div><div id="gb-preview" role="status"></div></div>` : ''}`);
  const { doc } = ctx, $ = id => doc.getElementById(id), again = () => grammarPage(ctx);
  $('gb-create').onclick = async () => { try { const s = await ctx.adapter.createGrammarSet({ name: $('gb-name').value, desc: $('gb-desc').value }); ui.gImport = s.id; toast(doc, '已新增題組'); again(); } catch (e) { const m = $('gb-msg'); m.textContent = refused(e); m.className = 'bad-text'; } };
  doc.querySelectorAll('[data-gimport]').forEach(b => b.onclick = () => { ui.gImport = b.dataset.gimport; again(); });
  if ($('gb-close')) $('gb-close').onclick = () => { ui.gImport = null; again(); };
  if ($('gb-parse')) $('gb-parse').onclick = () => {
    const parsed = parseGrammarText($('gb-text').value), pv = $('gb-preview');
    if (!parsed.length) { pv.innerHTML = '<p class="bad-text">未解析到任何題目，請確認格式</p>'; return; }
    pv.innerHTML = `<p class="notice">解析到 ${parsed.length} 題，確認後點「確認匯入」</p>${parsed.slice(0, 3).map((q, i) => `<div class="panel" style="margin-top:6px"><b>${i + 1}. ${esc(q.q)}</b><br>${q.opts.map((o, j) => `<span class="${j === q.ans ? 'ok-text' : ''}">（${'ＡＢＣＤ'[j]}）${esc(o)}</span>`).join(' ')}${q.analysis ? `<br><span class="dim">解析：${esc(q.analysis)}</span>` : ''}</div>`).join('')}
      ${parsed.length > 3 ? `<p class="dim">...還有 ${parsed.length - 3} 題</p>` : ''}<button class="btn small" type="button" id="gb-confirm">✓ 確認匯入 ${parsed.length} 題</button>`;
    $('gb-confirm').onclick = async () => { try { const n = await ctx.adapter.importGrammarQuestions(ui.gImport, parsed); toast(doc, `成功匯入 ${n} 題`); ui.gImport = null; again(); } catch (e) { pv.innerHTML = `<p class="bad-text" role="alert">匯入失敗：${esc(refused(e))}</p>`; } };
  };
  doc.querySelectorAll('[data-gview]').forEach(b => b.onclick = () => {
    const s = sets.find(x => x.id === b.dataset.gview);
    const m = modal(doc, `<h2>${esc(s.name)}・共 ${s.questions.length} 題</h2><ul class="list" id="gb-questions">${s.questions.map((q, i) => `<li data-gq="${esc(q.id)}"><span><b>${i + 1}. ${esc(q.q)}</b><br>${q.opts.map((o, j) => `<span class="${j === q.ans ? 'ok-text' : ''}">（${'ＡＢＣＤ'[j]}）${esc(o)}</span>`).join(' ')}</span><span class="spacer"></span><button class="btn ghost small" type="button" data-gqdel="${esc(q.id)}">刪除</button></li>`).join('') || '<li class="dim">此題組尚無題目</li>'}</ul>
      <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>關閉</button></div>`);
    m.el.querySelectorAll('[data-gqdel]').forEach(x => x.onclick = async () => { try { await ctx.adapter.deleteGrammarQuestion(x.dataset.gqdel); x.closest('li').remove(); toast(doc, '已刪除這一題'); } catch (e) { toast(doc, refused(e)); } });
    m.el.querySelector('[data-close]').addEventListener('click', () => again());
  });
  doc.querySelectorAll('[data-gdel]').forEach(b => b.onclick = () => {
    const m = modal(doc, `<h2>確定刪除此題組？</h2><p>題目也會一併刪除。學生已經拿到的積分不變。</p><div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="gd-ok">刪除</button></div>`);
    m.el.querySelector('#gd-ok').onclick = async () => { try { await ctx.adapter.deleteGrammarSet(b.dataset.gdel); m.close(); toast(doc, '已刪除題組'); again(); } catch (e) { m.close(); toast(doc, refused(e)); } };
  });
}
