// 新平台教師試跑手動登記五段過關結果，現有原課測驗仍可用，不遷移舊正式記錄。
import { openTeacherPrompts } from './staff-phonics-prompts.mjs';
import { esc,toast } from '../core/dom.mjs';
import { classChips,bindChips,staffPage } from './staff.mjs';
import { assignedTeacherStages,assessmentResult } from '../features/phonics-teacher-assessment.mjs';
export async function viewStaffPhonicsAssessment(ctx){
 const {staff,classInfo,allCourses,epoch}=ctx.state,hash=ctx.win.location.hash,cid=classInfo.id;
 const alive=()=>ctx.state.epoch===epoch&&ctx.win.location.hash===hash&&ctx.state.staff?.id===staff.id;
 const stages=assignedTeacherStages(allCourses,cid);
 if(!stages.length){staffPage(ctx,'staff','自然拼讀教師過關登記',classChips(ctx)+'<p class="card notice warn">這班尚未指派含原課過關堂次的自然拼讀課程。</p>');bindChips(ctx,'#staff-phonics-assess');return;}
 const [students,records]=await Promise.all([ctx.adapter.listClassStudents(cid),ctx.adapter.listPhonicsTeacherAssessments(cid)]);
 if(!alive())return;
 const selection=ctx.phAssessmentSelection?.cid===cid?ctx.phAssessmentSelection:null;
 const stage=stages.find(x=>x.n===selection?.stage)||stages[0],student=students.find(x=>x.id===selection?.studentId)||students[0];
 const names=new Map(students.map(s=>[s.id,s.name]));
 const selected=records.filter(r=>r.stage===stage.n&&r.studentId===student?.id);
 staffPage(ctx,'staff','自然拼讀教師過關登記',`${classChips(ctx)}<div class="card pilot-callout"><h2>教師實際評量後登記</h2><p>依原課五段門檻，老師實際評量後填各項正確題數。</p><p class="dim">合成試跑：可開原課題卡示範，不自動評分、解鎖或發點；舊紀錄未搬遷。</p><a class="btn ghost small" href="https://yenyu-bot.github.io/bhcs-phonics/" target="_blank" rel="noopener">原課評量題目（另開頁）</a> <button class="btn ghost small" type="button" id="ph-assess-jump">查看歷次結果</button></div>
 <div class="layout pilot-layout"><form class="card stack" id="ph-assess-form"><h2>登記本次評量</h2>
 <label>學生<select id="ph-assess-student" ${student?'':'disabled'}>${students.map(s=>`<option value="${esc(s.id)}" ${s.id===student?.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>
 <label>段次<select id="ph-assess-stage">${stages.map(s=>`<option value="${s.n}" ${s.n===stage.n?'selected':''}>${esc(s.title)}（第${s.lesson}堂）</option>`).join('')}</select></label>
 <button class="btn ghost" id="ph-assess-prompts" type="button">開啟本段教師題卡（合成）</button>${stage.parts.map(p=>`<div class="assessment-part"><label>${esc(p.label)}：正確題數<input type="number" id="ph-assess-${p.id}" data-assess-part="${p.id}" min="0" max="${p.max}" step="1" required ${student?'':'disabled'} placeholder="0～${p.max}"></label><p class="dim">共 ${p.max} 題，須 ${p.min} 題；${esc(p.hint)}。</p></div>`).join('')}
 <p id="ph-assess-preview" role="status" class="notice">逐項填完才顯示本次結果。</p><p id="ph-assess-error" role="status"></p><button class="btn" type="submit" id="ph-assess-save" ${student?'':'disabled'}>儲存本次合成評量</button></form>
 <section class="card stack" id="ph-assess-history"><h2>歷次評量（${esc(student?.name||'沒有學生')}・${esc(stage.title)}）</h2><p class="dim">每次都保留，不覆蓋歷史，不等同正式過關。</p>
 ${selected.length?selected.map(r=>`<div class="card" data-assess-record="${esc(r.id)}"><div class="row"><span class="pill ${r.passed?'ok':'warn'}">${r.passed?'全部達標':'尚未達標'}</span><span class="dim">${esc(new Date(r.submittedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}))}</span></div><ul class="list">${r.parts.map(p=>`<li><b>${esc(stage.parts.find(x=>x.id===p.id)?.label||p.id)}</b><span class="spacer"></span>${p.correct}/${p.max}<span class="pill ${p.passed?'ok':'warn'}">${p.passed?'達標':'待練習'}</span></li>`).join('')}</ul></div>`).join(''):'<p class="dim" id="ph-assess-empty">尚無評量紀錄。</p>'}</section></div>`);
 bindChips(ctx,'#staff-phonics-assess');
 const token=ctx.token.capture(),active=()=>alive()&&token.alive(),$=id=>ctx.doc.getElementById(id),form=$('ph-assess-form');
 $('ph-assess-jump').onclick=()=>$('ph-assess-history').scrollIntoView({block:'start'});
 if(ctx.phAssessmentFocus?.cid===cid&&ctx.phAssessmentFocus.stage===stage.n&&ctx.phAssessmentFocus.studentId===student?.id){ctx.phAssessmentFocus=null;$('ph-assess-history').scrollIntoView({block:'start'});}
 function change(){if(!active())return;ctx.phAssessmentSelection={cid,stage:Number($('ph-assess-stage').value),studentId:$('ph-assess-student').value};ctx.go(hash,true);}
 $('ph-assess-stage').onchange=change;$('ph-assess-student').onchange=change;
 const counts=()=>Object.fromEntries([...form.querySelectorAll('[data-assess-part]')].map(e=>[e.dataset.assessPart,e.value.trim()===''?null:Number(e.value)]));
 $('ph-assess-prompts').onclick=async()=>{
  if(!active())return;const msg=$('ph-assess-error'),b=$('ph-assess-prompts');
  if([...form.querySelectorAll('[data-assess-part]')].some(e=>e.value.trim()!=='')){msg.textContent='已輸入本次題數，請先儲存或清空，再開教師題卡。';return;}
  b.disabled=true;
  try{const plan=await ctx.adapter.buildPhonicsTeacherPreview(cid,stage.n);if(active())openTeacherPrompts(ctx,plan,()=>{ctx.frame.close();ctx.phAssessmentSelection={cid,stage:stage.n,studentId:student?.id};ctx.go(hash,true);});}
  catch(err){if(active()){msg.textContent='無法開題：'+err.message;b.disabled=false;}}
 };
 function preview(){const r=assessmentResult(stage.n,counts());$('ph-assess-preview').textContent=r?`${r.parts.filter(p=>p.passed).length} / ${r.parts.length} 項達標・${r.passed?'全部達標':'尚未達標'}（合成）`:'逐項填完才顯示本次結果。';}
 form.addEventListener('input',preview);
 let id=null,saving=false;
 form.onsubmit=async e=>{e.preventDefault();if(!active()||saving||!student)return;const c=counts();if(!assessmentResult(stage.n,c))return;saving=true;const b=$('ph-assess-save'),msg=$('ph-assess-error');b.disabled=true;id||='pa-'+crypto.randomUUID();
  try{await ctx.adapter.savePhonicsTeacherAssessment({id,classId:cid,studentId:student.id,stage:stage.n,counts:c});if(!active())return;ctx.phAssessmentSelection={cid,stage:stage.n,studentId:student.id};ctx.phAssessmentFocus={...ctx.phAssessmentSelection};toast(ctx.doc,'已保存本次合成評量。');ctx.go(hash,true);}
  catch(err){if(active()){msg.textContent='尚未確認儲存：'+err.message;saving=false;b.disabled=false;}}
 };
}
