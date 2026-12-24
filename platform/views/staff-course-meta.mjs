import { esc, modal, toast } from '../core/dom.mjs';
import { GRADE_LEVELS } from '../features/contract/answers.mjs';
import { courseCategory, courseMetaVersion, cleanCourseMeta } from '../features/course-meta.mjs';
export function openCourseMeta(ctx,course,done){
  ctx.closeCourseMeta?.();
  const {doc,win}=ctx,epoch=ctx.state.epoch;
  const leave=()=>{if(win.location.hash!=='#staff-edit')m.close();};
  const m=modal(doc,`<h2>教材資料・${esc(course.name)}</h2><p class="dim">只調整分類與標籤，不改課程 ID、單元、字表、班級指派或學習紀錄。</p>
    <label class="field"><span>教材分類（留空自動推斷）</span><input id="cm-category" maxlength="40" value="${esc(course.category||'')}" placeholder="${esc(courseCategory({...course,category:''}))}"></label>
    <label class="field"><span>學部</span><select id="cm-grade"><option value="">未標示</option>${GRADE_LEVELS.map(g=>`<option value="${g}" ${course.gradeLevel===g?'selected':''}>${g}</option>`).join('')}</select></label>
    <label class="field"><span>版本（例如康軒）</span><input id="cm-edition" maxlength="30" value="${esc(course.edition||'')}"></label>
    <label class="field"><span>冊次（例如第 2 冊）</span><input id="cm-volume" maxlength="30" value="${esc(course.volume||'')}"></label>
    <p id="cm-msg" role="status" class="bad-text"></p><div class="row"><button class="btn" id="cm-save" type="button">儲存</button><button class="btn ghost" data-close type="button">取消</button></div>`,{onClose:()=>{ctx.closeCourseMeta=null;win.removeEventListener('hashchange',leave);}});
  ctx.closeCourseMeta=m.close;win.addEventListener('hashchange',leave);
  const $=id=>m.el.querySelector('#cm-'+id),active=()=>m.el.isConnected&&ctx.state.epoch===epoch&&win.location.hash==='#staff-edit'&&doc.getElementById('ec-course')?.dataset.course===course.id;
  $('save').onclick=async()=>{
    if(!active()||$('save').disabled)return;
    const meta={category:$('category').value,gradeLevel:$('grade').value,edition:$('edition').value,volume:$('volume').value};
    const {errors}=cleanCourseMeta(meta);if(errors.length){$('msg').textContent=errors[0];return;}
    $('save').disabled=true;
    try{await ctx.adapter.updateCourse(course.id,{meta,expectedMeta:courseMetaVersion(course)});if(!active())return;m.close();toast(doc,'教材資料已儲存');done();}
    catch(e){if(active()){$('save').disabled=false;$('msg').textContent=e.message||'沒有存起來，請再試一次';}}
  };
}
