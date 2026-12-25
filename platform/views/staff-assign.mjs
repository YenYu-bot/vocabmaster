// 教師任務介面：依授權班級及單元派發，正式資料層先在本機模擬器驗證。
import { esc, toast } from '../core/dom.mjs';
import { classChips, bindChips, staffPage } from './staff.mjs';
import { FAST_PHONICS_PILOT_ID, FAST_PHONICS_UNIT1_ID, FAST_PHONICS_UNIT1_WORD_IDS } from '../data/fast-phonics-pilot.mjs';
import { courseUnits, unitIds } from '../features/course-select.mjs';
import { unitLessonId } from '../features/contract/lesson-identity.mjs';
import { UNIT_ACTIVITIES, unitTaskProblems } from '../features/unit-task-activities.mjs';
import { changePairs } from '../features/assigned-activities.mjs';
import { idsFor, pilotActivities, validPilotUnit, practiceCount } from '../features/full-pilot-ui.mjs';
import { vowelPairs } from '../features/pilot-vowel-repair.mjs';
import { newTaskId, twDayEndMs, dailyWords } from '../features/contract/tasks.mjs';

const status = r => r.status==='done' ? (r.passed===false?'已作答／未達標':'已完成') : ({needsCorrection:'待訂正',overdue:'逾期未完成',inProgress:'進行中',notStarted:'尚未開始'}[r.status] || r.status);
export async function viewStaffAssign(ctx, requestedUnit='FP1') {
  const {classInfo,allCourses}=ctx.state, epoch=ctx.state.epoch, hash=ctx.win.location.hash;
  const alive=()=>ctx.state.epoch===epoch && ctx.win.location.hash===hash;
  const secondary=ctx.pilotSecondary||!ctx.synthetic;
  const allUnits=secondary?await Promise.all(allCourses.filter(c=>c.classIds.includes(classInfo.id)).flatMap(c=>courseUnits(c,ctx.state.words).map(async u=>({course:c,unit:u,key:await unitLessonId(c.id,u.id)})))):[];
  if(!alive())return;
  const selected=allUnits.find(x=>x.key===requestedUnit)||allUnits[0];
  const course=secondary?selected?.course:allCourses.find(c=>c.id===FAST_PHONICS_PILOT_ID && c.classIds.includes(classInfo.id));
  if (!course) {
    staffPage(ctx,'staff','指派學習任務',classChips(ctx)+`<div class="card"><h2>${secondary?'這班尚未指派可用課程':'這班尚未指派 Fast Phonics 試跑課程'}</h2><p>請選擇有課程的班級。</p></div>`);
    bindChips(ctx,'#staff-assign'); return;
  }
  const unit=secondary?selected.unit:course.units?.find(u=>u.id===(ctx.pilotFull?requestedUnit:FAST_PHONICS_UNIT1_ID));
  const ids=secondary?unitIds(unit):idsFor(unit), available=secondary?UNIT_ACTIVITIES:pilotActivities(unit,ctx.pilotFull);
  const unitHash=secondary?'#staff-assign-'+selected.key:ctx.pilotFull?'#staff-assign-'+requestedUnit:'#staff-assign';
  if(!unit||!ids.length||(!secondary&&(ids.length!==16||(ctx.pilotFull&&!validPilotUnit(unit,ctx.state.words))||(!ctx.pilotFull&&JSON.stringify(ids)!==JSON.stringify(FAST_PHONICS_UNIT1_WORD_IDS)))) || ids.some(id=>!ctx.state.words.some(w=>w.id===id))){
    staffPage(ctx,'staff','指派學習任務',classChips(ctx)+(secondary?'<div class="card notice warn">教材尚未完整，請先確認教材；不會用其他字替代。</div>':'<div class="card notice warn">原書16字的教材尚未完整，請先確認教材；不會用其他字替代。<a href="#staff-assign-FP1">回第一課</a></div>'));
    bindChips(ctx,'#staff-assign');return;
  }
  const maxWords=secondary?Math.min(30,ids.length):16, defaultCount=secondary?maxWords:8;
  const [students,runs]=await Promise.all([ctx.adapter.listClassStudents(classInfo.id),ctx.adapter.listClassTaskRuns(classInfo.id)]);
  if(!alive())return;
  const selectedRuns=runs.filter(r=>r.spec?.scope?.courseId===course.id && r.spec.scope.unitIds?.includes(unit.id));
  const date=ctx.today(), names=new Map(students.map(s=>[s.id,s.name]));
  staffPage(ctx,'staff','指派學習任務',`${classChips(ctx)}<div class="card pilot-callout">${secondary?`<label>課本與單元<select id="assign-unit">${allUnits.map(x=>`<option value="${esc(x.key)}" ${x.key===selected.key?'selected':''}>${esc(x.course.name)}・${esc(x.unit.name)}</option>`).join('')}</select></label>`:ctx.pilotFull?`<label>選課<select id="assign-unit">${course.units.map(u=>`<option value="${esc(u.id)}" ${u.id===unit.id?'selected':''}>${esc(u.name)}</option>`).join('')}</select></label>`:''}<h2>${esc(unit.name)}</h2><p>${secondary?esc(course.name):'目標：'+esc(unit.goal)} 本課 ${ids.length} 字，${ctx.synthetic?'試跑不計正式積分':'完成任務不自動增加積分'}。</p>${ctx.pilotFull?'<p class="dim">只列本課已可操作的活動。未完成活動、需辨義或口音確認的聽力題暫不派發；中譯待審。</p>':''}${selectedRuns.length?'<button class="btn ghost small" id="assign-jump" type="button">直接看已指派任務</button>':''}</div>
    <div class="layout pilot-layout"><form class="card stack" id="assign-form" data-lesson-key="${esc(secondary?selected.key:unit.id)}">
    <h2>新增任務</h2>
    <label>對象<select id="assign-audience"><option value="*">全班</option>${students.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
    <div class="grid g2"><label>開始日<input id="assign-start" type="date" value="${esc(date)}" required></label><label>截止日<input id="assign-due" type="date" value="${esc(date)}" required></label></div>
    <div class="grid g2"><label>每日字數（1–${maxWords}）<input id="assign-count" type="number" min="1" max="${maxWords}" value="${defaultCount}" required></label><label>首次答對率門檻 %<input id="assign-pass" type="number" min="0" max="100" value="80" required></label></div>
    <label>重複方式<select id="assign-repeat"><option value="once">單次任務</option><option value="daily">每天一份</option></select></label>
    <fieldset class="pilot-activity-set"><legend>必做活動與題數</legend>${available.map((a,i)=>`<div class="pilot-activity"><label><input type="checkbox" data-activity="${a.id}" ${i<3?'checked':''}>${esc(a.name)}</label><input aria-label="${esc(a.name)}題數" data-count-for="${a.id}" type="number" min="${a.id==='vowel-repair'?2:1}" max="${secondary?defaultCount:a.id==='vowel-repair'?practiceCount(unit,a.id):50}" step="${a.id==='vowel-repair'?2:1}" value="${secondary?defaultCount:a.id==='vowel-repair'?practiceCount(unit,a.id):8}"><p class="dim">${esc(a.description||'使用本課每日字表，題數不得大於可出題的單字數。')}</p></div>`).join('')}</fieldset>
    <label><input id="assign-correction" type="checkbox" checked> 要完成錯題訂正</label>
    <p id="assign-preview" class="dim">依原書順序派字；每天取指定字數。</p>
    <p role="status" id="assign-notice"></p><button class="btn" type="submit" id="assign-submit">確認指派</button></form>
    <section class="card stack" id="assign-existing"><h2>已指派的任務</h2><p class="dim">每一筆是原日期的實例；已開始的內容不會被覆寫。</p>
    ${selectedRuns.length ? `<label>選擇日期與任務<select id="assign-runs">${selectedRuns.map(r=>`<option value="${esc(r.id)}">${esc(r.date)}・${r.spec.wordIds.length} 字・${r.audience.includes('*')?'全班':esc(r.audience.map(x=>names.get(x)||x).join('、'))}${r.cancelled?'（取消）':''}</option>`).join('')}</select></label><button class="btn ghost" type="button" id="assign-report">查看學生結果</button><div id="assign-report-out" role="status"></div>`:'<p class="dim" id="assign-empty">尚無指派紀錄。</p>'}</section></div>`);
  bindChips(ctx,ctx.pilotIntegrated?'#staff-assign':secondary?'#staff-assign':unitHash);
  ctx.doc.getElementById('assign-unit')?.addEventListener('change',e=>ctx.go('#staff-assign-'+e.target.value));
  const viewToken=ctx.token.capture(), onscreen=()=>alive()&&viewToken.alive();
  const $=id=>ctx.doc.getElementById(id), form=$('assign-form'), notice=$('assign-notice');
  const preview=()=>{const n=Math.max(1,Math.min(maxWords,Number($('assign-count').value)||1)),total=[...form.querySelectorAll('[data-activity]:checked')].reduce((sum,a)=>sum+(Number(form.querySelector('[data-count-for="'+a.dataset.activity+'"]').value)||0),0);$('assign-preview').textContent='首日 '+ids.slice(0,n).map(id=>ctx.state.words.find(w=>w.id===id).en).join('、')+'；每份 '+total+' 題。';};
  form.addEventListener('input',preview);preview();
  $('assign-jump')?.addEventListener('click',()=>$('assign-existing').scrollIntoView({block:'start'}));
  if(ctx.pilotAssignFocus?.classId===classInfo.id && ctx.pilotAssignFocus.staffId===ctx.state.staff.id){
    const selected=ctx.pilotAssignFocus.rid;ctx.pilotAssignFocus=null;
    if($('assign-runs') && [...$('assign-runs').options].some(x=>x.value===selected)){$('assign-runs').value=selected;$('assign-existing').scrollIntoView({block:'start'});}
  }
  let saving=false, taskId=null;
  form.onsubmit=async e=>{
    e.preventDefault(); if(saving||!onscreen())return;
    const count=Number($('assign-count').value), startDate=$('assign-start').value, dueDate=$('assign-due').value, audience=[$('assign-audience').value];
    const activities=[...form.querySelectorAll('[data-activity]:checked')].map(x=>({id:x.dataset.activity,count:Number(form.querySelector('[data-count-for="'+x.dataset.activity+'"]').value)}));
    if(!activities.length){notice.textContent='請至少選一個活動。';return;}
    if(startDate<date||dueDate<startDate||(Date.parse(dueDate)-Date.parse(startDate))/86400000>13){notice.textContent='請選今天起算、最多14日的有效期間。';return;}
    if(!audience.includes('*')&&!names.has(audience[0])){notice.textContent='學生不在這個班。';return;}
    if(activities.some(a=>a.id==='change')){
      const nDays=$('assign-repeat').value==='daily'?Math.round((Date.parse(dueDate)-Date.parse(startDate))/86400000)+1:1;
      const noPair=Array.from({length:nDays},(_,i)=>i).find(i=>!changePairs(dailyWords(ids,count,i)).length);
      if(noPair!==undefined){notice.textContent='第 '+(noPair+1)+' 天的字表沒有相差一個音的字組，請增加每日字數或取消換音列車。';return;}
    }
    const repair=activities.find(a=>a.id==='vowel-repair');
    if(repair){
      const nDays=$('assign-repeat').value==='daily'?Math.round((Date.parse(dueDate)-Date.parse(startDate))/86400000)+1:1;
      const bad=Array.from({length:nDays},(_,i)=>vowelPairs(unit.id,dailyWords(ids,count,i)).length).findIndex(n=>repair.count<2||repair.count%2||repair.count>2*n);
      if(bad>=0){notice.textContent='第 '+(bad+1)+' 天的原書字表沒有足夠短長母音配對（每組2題），請增加字數或減少對照題數。';return;}
    }
    const input={id:taskId||newTaskId(),classId:classInfo.id,audience,scope:{type:'unit',courseId:course.id,unitIds:[unit.id]},...(secondary?{lessonId:selected.key}:{}),dailyCount:count,activities,pass:{minAccuracy:Number($('assign-pass').value),needAllRequired:true},startDate,dueDate,requireCorrection:$('assign-correction').checked,reward:false,repeat:$('assign-repeat').value};
    if(secondary){const problems=unitTaskProblems(input,ids,ctx.state.words);if(problems.length){notice.textContent=problems[0];return;}}
    saving=true; $('assign-submit').disabled=true; notice.textContent='正在儲存…'; taskId=input.id;
    try {
      const r=await ctx.adapter.saveTask(input);
      if(!onscreen())return; ctx.pilotAssignFocus={classId:classInfo.id,staffId:ctx.state.staff.id,rid:r.runs[0]}; toast(ctx.doc,`已指派 ${r.runs.length} 份任務。`); ctx.go(unitHash,true);
    }catch(err){if(onscreen()){notice.textContent='指派未確認成功：'+err.message+'。可再試一次。';$('assign-submit').disabled=false;saving=false;}}
  };
  $('assign-report')?.addEventListener('click',async()=>{
    const rid=$('assign-runs').value, out=$('assign-report-out'), b=$('assign-report'); b.disabled=true;out.textContent='讀取結果…';
    try {const rows=await ctx.adapter.listRunProgress(rid);if(!onscreen()||$('assign-runs').value!==rid)return;
      out.innerHTML=`<ul class="list">${rows.map(row=>`<li data-result-student="${esc(row.studentId)}"><b>${esc(names.get(row.studentId)||row.studentId)}</b><span class="pill ${row.status==='done'&&row.passed?'ok':'warn'}">${esc(status(row))}</span><span class="dim">${row.firstTryRate==null?'尚無成績':'首次答對 '+row.firstTryRate+'%'}${row.late?'・逾期補做':row.fullyDoneAt && row.fullyDoneAt>=twDayEndMs(selectedRuns.find(x=>x.id===rid).dueDate)?'・逾期訂正完成':''}・訂正 ${row.corrected.length}/${row.wrongIds.length}</span></li>`).join('')}</ul>`;
    }catch(err){if(onscreen())out.textContent='暫時無法查詢：'+err.message;}finally{if(onscreen())b.disabled=false;}
  });
}
