// 自主獎勵設定與帳本審核：老師手動核對，確認仍由資料庫開關控制。
import {esc,toast} from '../core/dom.mjs';
import {classChips,bindChips,staffPage} from './staff.mjs';
import {FAST_PHONICS_PILOT_ID,FAST_PHONICS_UNIT1_ID} from '../data/fast-phonics-pilot.mjs';
import {fullPilotRewardRule,fullPilotPracticeEvidence} from '../features/full-pilot-rewards.mjs';
import {validPilotUnit,unitTitle,pilotActivities} from '../features/full-pilot-ui.mjs';
import {courseUnits} from '../features/course-select.mjs';
import {unitLessonId} from '../features/contract/lesson-identity.mjs';
import {unitActivity} from '../features/unit-task-activities.mjs';
import {unitPracticeEvidence,unitPracticeActivities,unitRewardRule} from '../features/unit-practice-rewards.mjs';
import {activityName} from '../features/assigned-activities.mjs';
import {PILOT_REWARD_CONDITION,PILOT_REWARD_RULE,pilotRewardSetting,pilotPracticeEvidence} from '../features/pilot-rewards.mjs';

export async function viewStaffRewards(ctx,requestedUnit=FAST_PHONICS_UNIT1_ID) {
  const {classInfo,allCourses,epoch,words}=ctx.state,hash=ctx.win.location.hash,cid=classInfo.id,secondary=ctx.pilotSecondary||!ctx.synthetic;
  const alive=()=>ctx.state.epoch===epoch&&ctx.win.location.hash===hash;
  const allUnits=secondary?await Promise.all(allCourses.filter(c=>c.classIds.includes(cid)).flatMap(c=>courseUnits(c,words).map(async u=>({course:c,unit:u,key:await unitLessonId(c.id,u.id)})))):[];
  if(!alive())return;
  const selected=allUnits.find(x=>x.key===requestedUnit)||allUnits[0],lesson=secondary?selected?.key:ctx.pilotFull?requestedUnit:FAST_PHONICS_UNIT1_ID,unitHash=secondary||ctx.pilotFull?'#staff-rewards-'+lesson:'#staff-rewards';
  const course=secondary?selected?.course:allCourses.find(c=>c.id===FAST_PHONICS_PILOT_ID&&c.classIds.includes(cid));
  if(!course){
    staffPage(ctx,'staff','自主練習獎勵',classChips(ctx)+'<div class="card"><p>這班尚未指派 '+(secondary?'可用課程':ctx.pilotFull?'Fast Phonics':'Unit 1')+' 試跑課程。</p></div>');bindChips(ctx,'#staff-rewards');return;
  }
  const unit=secondary?selected.unit:course.units?.find(u=>u.id===lesson);
  if(ctx.pilotFull&&!validPilotUnit(unit,words)){staffPage(ctx,'staff','自主練習獎勵',classChips(ctx)+'<div class="card notice warn">本課教材尚未完整，不能確認獎勵。<a href="#staff-rewards-FP1">回第一課</a></div>');bindChips(ctx,'#staff-rewards');return;}
  const validEvidence=(attempt,studentId)=>secondary?unitPracticeEvidence(attempt,{studentId,classId:cid,courseId:course.id,unit,words}):ctx.pilotFull?fullPilotPracticeEvidence(attempt,{studentId,classId:cid,courseId:course.id,unit}):pilotPracticeEvidence(attempt,{studentId,classId:cid,courseId:course.id,unitId:lesson});
  const available=secondary?unitPracticeActivities(unit,words):null;
  const [setting,ledger,attempts,students,rollout]=await Promise.all([ctx.adapter.getRewardSetting(cid,lesson),ctx.adapter.listRewardLedger(cid,{lessonId:lesson}),ctx.adapter.listPracticeAttempts(cid,{lessonId:lesson}),ctx.adapter.listClassStudents(cid),ctx.adapter.rewardConfirmationStatus()]);
  const validByLedger=new Map(await Promise.all(ledger.map(async e=>[e.id,await validEvidence(attempts.find(a=>a.id===e.sourceRef),e.studentId)])));
  if(!alive())return;
  const cond=setting?.conditions?.[PILOT_REWARD_CONDITION],unsupported=setting&&Object.keys(setting.conditions||{}).some(id=>id!==PILOT_REWARD_CONDITION);
  const byAttempt=new Map(attempts.map(a=>[a.id,a])),names=new Map(students.map(s=>[s.id,s.name])),wordNames=new Map(ctx.state.words.map(w=>[w.id,w.en]));
  const pending=ledger.filter(e=>e.status==='pending').length;
  const labels={pending:'待確認',confirmed:'已確認',rejected:'已駁回'};
  staffPage(ctx,'staff','自主練習獎勵',`${classChips(ctx)}<div class="card pilot-callout">${secondary?`<label>課本與單元<select id="reward-unit">${allUnits.map(x=>`<option value="${esc(x.key)}" ${x.key===lesson?'selected':''}>${esc(x.course.name)}・${esc(x.unit.name)}</option>`).join('')}</select></label>`:ctx.pilotFull?`<label>選課<select id="reward-unit">${course.units.map(u=>`<option value="${esc(u.id)}" ${u.id===lesson?'selected':''}>${esc(u.name)}</option>`).join('')}</select></label>`:''}<h2>${esc(classInfo.name)}・${secondary?esc(course.name+'・'+unit.name):ctx.pilotFull?esc(unitTitle(unit)):'Fast Phonics Unit 1'}</h2><p>只有學生自主練習，符合一次資格才可申領。老師指派任務與自主練習分開。已領點數不因設定修改而補發或扣回。</p><button class="btn ghost small" id="reward-jump" type="button">直接看待確認（${pending}）</button><p id="reward-confirm-status" class="notice ${rollout.enabled?'':'warn'}">${rollout.enabled?(ctx.synthetic?'合成資料模擬確認可用（不連正式資料）。':'確認已啟用，請先人工核對學生作答再確認。'):'確認開關未啟用：只能建立待確認，不能發放點數。'}</p></div>
    <div class="layout pilot-layout"><form class="card stack" id="reward-setting-form" data-lesson-key="${esc(lesson)}"><h2>每課獎勵設定</h2><p class="dim" id="reward-version">${setting?'設定版本 '+setting.version:'尚未設定'}</p>
      <label><input type="checkbox" id="reward-enabled" ${setting?.enabled?'checked':''}> 啟用本課自主練習獎勵</label>
      <label>本課累計上限（0–1000 點）<input type="number" min="0" max="1000" id="reward-cap" value="${setting?.cap??30}" required></label>
      <label>達成時獎勵點數<input type="number" min="0" max="1000" id="reward-points" value="${cond?.points??30}" required></label>
      <label>首次答對率門檻（%）<input type="number" min="0" max="100" id="reward-rate" value="${cond?.minAccuracy??80}" required></label>
      <p class="notice">${esc(secondary?unitRewardRule:ctx.pilotFull?fullPilotRewardRule(unit):PILOT_REWARD_RULE)}。每位學生、每班、每課只認定一筆此資格。</p>
      ${secondary&&!available.length?'<p class="notice warn">沒有可完整出題的活動，或本課超過50字；目前不能啟用獎勵，仍可一般練習。</p>':''}<p id="reward-setting-notice" role="status">${unsupported?'存在其他獎勵條件，試跑表單不會覆蓋。':''}</p><button class="btn" id="reward-save" type="submit" ${unsupported?'disabled':''}>儲存獎勵設定</button></form>
      <div class="card stack" id="reward-review"><h2>審核申請（待確認 ${pending} 筆）</h2><p class="dim">核對不可改寫的作答證據。資料仍由學生端提交，未經可信批改，老師確認不代表伺服器已驗證。</p>
      ${ledger.length?ledger.map(e=>{
        const a=e.source==='practice'?byAttempt.get(e.sourceRef):null, valid=validByLedger.get(e.id);
        return `<div class="reward-entry" data-ledger-id="${esc(e.id)}"><div class="row"><b>${esc(names.get(e.studentId)||e.studentId)}</b><span class="pill ${e.status==='confirmed'?'ok':'warn'}">${labels[e.status]||'未知'}</span><span class="spacer"></span><b>${e.amount} 點</b></div>
        <p>設定 v${e.settingsVersion}・${e.source==='practice'?'自主練習':'老師任務'}</p>
        ${a?`<p class="dim">${esc(secondary?(unitActivity(a.activityId)?.name||a.activityId):ctx.pilotFull?(pilotActivities(unit,true).find(x=>x.id===a.activityId)?.name||activityName(a.activityId)):activityName(a.activityId))}・${a.questionCount} 題・首次答對 ${a.firstTryRate}%・${esc(new Date(a.submittedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}))}</p><p class="dim">錯字：${esc(a.wrongIds?.map(id=>wordNames.get(id)||'（教材已不可讀）').join('、')||'無')}</p>`:'<p class="notice warn">沒有本課自主練習證據，不能在此確認。</p>'}
        ${!valid&&a?'<p class="notice warn">證據的課程、範圍、題數或首答率不符合本課。</p>':''}
        ${e.status==='rejected'?`<p class="dim">駁回理由：${esc(e.rejectReason)}</p>`:''}
        ${e.status==='pending'?`<button class="btn small" data-confirm-reward="${esc(e.id)}" type="button" ${rollout.enabled&&valid?'':'disabled'}>${ctx.synthetic?'模擬確認':'確認獎勵'}</button><form class="reward-reject"><label>駁回理由<textarea maxlength="200" required rows="2" aria-label="駁回理由"></textarea></label><button class="btn ghost small" data-reject-reward="${esc(e.id)}" type="submit">駁回</button></form>`:''}<p role="status" class="reward-row-status"></p></div>`;
      }).join(''):'<p id="reward-ledger-empty" class="dim">目前還沒有學生申請。</p>'}</div></div>`);
  bindChips(ctx,ctx.pilotIntegrated?'#staff-rewards':secondary?'#staff-rewards':unitHash);
  ctx.doc.getElementById('reward-unit')?.addEventListener('change',e=>ctx.go('#staff-rewards-'+e.target.value));
  const token=ctx.token.capture(),active=()=>alive()&&token.alive(),$=id=>ctx.doc.getElementById(id);
  $('reward-jump')?.addEventListener('click',()=>$('reward-review').scrollIntoView({block:'start'}));
  const form=$('reward-setting-form');form.onsubmit=async e=>{e.preventDefault();if(!active()||unsupported)return;const b=$('reward-save'),msg=$('reward-setting-notice');b.disabled=true;
    try{const next=pilotRewardSetting({enabled:$('reward-enabled').checked,cap:Number($('reward-cap').value),points:Number($('reward-points').value),minAccuracy:Number($('reward-rate').value)},ctx.pilotFull?unit:null);if(secondary){if(next.enabled&&!available.length)throw Error('本課沒有可完整出題的活動，不能啟用獎勵');next.conditions[PILOT_REWARD_CONDITION].rule=unitRewardRule;}const r=await ctx.adapter.saveRewardSetting(cid,lesson,next);
      if(active()){toast(ctx.doc,r.changed===false?'設定未變更。':'已儲存獎勵版本 '+r.version);ctx.go(unitHash,true);}}
    catch(err){if(active()){msg.textContent='未儲存：'+err.message;b.disabled=false;}}
  };
  ctx.doc.querySelectorAll('.reward-reject').forEach(f=>f.onsubmit=async e=>{e.preventDefault();if(!active())return;const b=f.querySelector('button'),reason=f.querySelector('textarea').value.trim(),msg=f.closest('.reward-entry').querySelector('.reward-row-status');if(!reason){msg.textContent='請填寫駁回理由。';return;}b.disabled=true;
    try{const result=await ctx.adapter.rejectReward(b.dataset.rejectReward,reason);if(!active())return;if(!result.ok)throw Error(result.reason);toast(ctx.doc,'已駁回，保留原證據。');ctx.go(unitHash,true);}catch(err){if(active()){msg.textContent='未完成駁回：'+err.message;b.disabled=false;}}});
  ctx.doc.querySelectorAll('[data-confirm-reward]').forEach(b=>b.onclick=async()=>{if(!active()||!rollout.enabled||b.disabled)return;const e=ledger.find(x=>x.id===b.dataset.confirmReward),a=byAttempt.get(e?.sourceRef),msg=b.closest('.reward-entry').querySelector('.reward-row-status');if(!e||e.source!=='practice'||!validByLedger.get(e.id))return;b.disabled=true;try{const r=await ctx.adapter.confirmReward(e.id);if(!active())return;if(!r.ok)throw Error(r.reason);toast(ctx.doc,ctx.synthetic?'合成點數確認成功。':'獎勵確認成功。');ctx.go(unitHash,true);}catch(err){if(active()){msg.textContent='未確認：'+err.message;b.disabled=false;}}});
}
