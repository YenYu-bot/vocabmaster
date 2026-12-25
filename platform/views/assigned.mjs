import {taskMaterial} from '../features/contract/task-material.mjs';
// 指派任務：綁定原實例的 spec、實際單字與每站題數。試跑不寫舊積分／今日進度／正式獎勵。
import { picSpan } from '../ui/picture.mjs';
import {spinesOf} from './course.mjs';
import { esc, shuffle, toast } from '../core/dom.mjs';
import { FAST_PHONICS_PILOT_ID, FAST_PHONICS_UNIT1_ID } from '../data/fast-phonics-pilot.mjs';
import { newAttemptId } from '../features/contract/rewards.mjs';
import { fullPilotPracticeEvidence } from '../features/full-pilot-rewards.mjs';
import { PILOT_REWARD_CONDITION } from '../features/pilot-rewards.mjs';
import { idsFor, unitTitle, pilotActivities, practiceLink, letterTiles, validPilotUnit, practiceCount } from '../features/full-pilot-ui.mjs';
import { pilotContext } from '../features/pilot-context.mjs';
import { vowelPairs } from '../features/pilot-vowel-repair.mjs';
import { courseUnits, unitIds } from '../features/course-select.mjs';
import { unitLessonId, matchesTaskLesson, isUnitLessonId } from '../features/contract/lesson-identity.mjs';
import { unitPracticeActivities,unitPracticeEvidence } from '../features/unit-practice-rewards.mjs';
import { unitTaskQuestions, unitActivity } from '../features/unit-task-activities.mjs';
import { renderCourseQuestion } from '../ui/questions-course.mjs';
import { examAudio } from '../ui/audio-gate.mjs';
import { assignedQuestions, assignedResult, activityName, progressLabel } from '../features/assigned-activities.mjs';

const oldTitle = 'Fast Phonics Unit 1・短母音 a';
const linkFor = run => '#assigned-'+run.id;
const uniqueOptions = (w,pool,field) => shuffle([w[field],...shuffle([...new Set(pool.map(x=>x[field]).filter(x=>x&&x!==w[field]))]).slice(0,3)]);
const keyFor = (uid,run) => 'bhcsPlatform.assigned.'+uid+'.'+run.classId+'.'+run.id+'.v'+run.spec.taskVersion;
function taskDraft(ctx,key,questions) {
  try {
    const d=JSON.parse(ctx.taskDraftStorage.getItem(key)||'null');
    if(d && typeof d.studied==='boolean' && Array.isArray(d.answers) && d.answers.length<=questions.length && d.answers.every((a,i)=>a.wordId===questions[i].wordId&&a.activityId===questions[i].activityId&&typeof a.ok==='boolean'))return d;
  }catch{}
  return {studied:false,answers:[]};
}
const saveDraft=(ctx,key,value)=>{
  try{ctx.taskDraftStorage.setItem(key,JSON.stringify(value));return true;}
  catch{toast(ctx.doc,'本次進度無法保留，請先確認裝置儲存空間再繼續。',5000);return false;}
};
const clearDraft=(ctx,key)=>{try{ctx.taskDraftStorage.removeItem(key);}catch{}};
const normalized=s=>String(s||'').trim().toLowerCase();

export async function viewAssigned(ctx,rid='') {
  const {account,classInfo,words,epoch}=ctx.state, hash=ctx.win.location.hash;
  const alive=()=>ctx.state.epoch===epoch && ctx.win.location.hash===hash && ctx.state.account?.id===account.id;
  const secondary=ctx.pilotSecondary||!ctx.synthetic;
  const courseFor=run=>ctx.state.courses.find(c=>c.id===run.spec.scope?.courseId);
  const unitFor=run=>{const c=courseFor(run);return c?courseUnits(c,words).find(u=>u.id===run.spec.scope?.unitIds?.[0]):null;};
  const secondaryUnits=secondary?await Promise.all(ctx.state.courses.flatMap(c=>courseUnits(c,words).map(async u=>({course:c,unit:u,key:await unitLessonId(c.id,u.id)})))):[];
  if(!alive())return;
  const secondaryMatch=secondary?rid.match(/^practice-(unit-[a-z2-7]{52})(?:-(unit-[a-z-]+))?$/):null;
  const secondarySelected=secondaryUnits.find(x=>x.key===secondaryMatch?.[1]);
  const pilotCourse=secondary?secondarySelected?.course:ctx.state.courses.find(c=>c.id===FAST_PHONICS_PILOT_ID);
  const unitMatch=ctx.pilotFull?rid.match(/^practice-(FP(?:[1-9]|1[0-2]))(?:-(.+))?$/):null;
  const practiceUnit=secondary?secondarySelected?.unit:pilotCourse?.units?.find(u=>u.id===(ctx.pilotFull?unitMatch?.[1]:FAST_PHONICS_UNIT1_ID));
  const practiceLesson=secondary?secondarySelected?.key:practiceUnit?.id;
  const activities=secondary?unitPracticeActivities(practiceUnit,words):ctx.pilotFull&&!validPilotUnit(practiceUnit,words)?[]:pilotActivities(practiceUnit,ctx.pilotFull);
  const practiceActivity=activities.find(a=>a.id===(secondary?secondaryMatch?.[2]:ctx.pilotFull?unitMatch?.[2]:(rid.startsWith('practice-')?rid.slice(9):'')));
  const practice=!!practiceActivity&&!!practiceUnit;
  const titleFor=run=>secondary?(courseFor(run)?.name||'課本')+'・'+(unitFor(run)?.name||'單元'):ctx.pilotFull?unitTitle(pilotCourse?.units?.find(u=>u.id===run.spec.scope?.unitIds?.[0])):oldTitle;
  const lessonTitle=secondary?(pilotCourse?.name||'課本')+'・'+(practiceUnit?.name||'單元'):ctx.pilotFull?unitTitle(practiceUnit):'Unit 1';
  const lessonLink=(activityId)=>secondary?'#assigned-practice-'+practiceLesson+(activityId?'-'+activityId:''):practiceLink(ctx.pilotFull,practiceUnit,activityId);
  if(secondary&&rid==='practice'){
    ctx.shell.show(`<div class="stack"><div class="card pilot-callout"><h1>${ctx.synthetic?'國高中自主闖關':'課本自主闖關'}</h1><p>選自己的課本及單元，先看字卡，再完整練習一站。符合教師門檻後才可申請獎勵。</p></div><div class="pilot-unit-grid">${secondaryUnits.map((x,i)=>`<a class="card pilot-unit" href="#assigned-practice-${esc(x.key)}" data-pilot-unit="${esc(x.key)}" data-color="${i%4}"><b>${esc(x.course.name+'・'+x.unit.name)}</b><span class="pilot-unit-meta">${unitIds(x.unit).length} 字・${unitPracticeActivities(x.unit,words).length} 個可完整練習活動</span></a>`).join('')}</div><a class="btn ghost" href="#assigned">回任務列表</a></div>`,'home');return;
  }
  if(ctx.pilotIntegrated&&ctx.pilotFull&&rid==='practice'&&pilotCourse){
    const by=new Map(words.map(w=>[w.id,w]));
    ctx.shell.show(`<div class="learning-course"><div class="head-row"><div><small class="learning-label blue">FAST PHONICS · 國小拼讀</small><h1>選擇今天的單元</h1><span class="dim">12 課 · 192 字 · 依課本學習順序</span></div></div><div class="learning-unit-grid">${pilotCourse.units.map((u,i)=>{const ws=idsFor(u).map(id=>by.get(id)).filter(Boolean);const images=ws.filter(w=>picSpan(w.en)).slice(0,3);return `<a class="learning-unit" href="${practiceLink(true,u)}" data-pilot-unit="${esc(u.id)}" data-color="${i%4}"><div class="learning-unit-cover"><span class="unit-num">${String(i+1).padStart(2,'0')}</span><div class="unit-preview">${images.length?images.map(w=>picSpan(w.en)).join(''):`<b lang="en">${esc(ws.slice(0,2).map(w=>w.en).join(' · '))}</b>`}</div></div><div class="learning-unit-copy"><b>${esc(u.name)}</b><p>${esc(u.goal)}</p><small>16 字 · ${pilotActivities(u,true).length} 個活動</small></div></a>`;}).join('')}</div><a class="btn ghost" href="#assigned">查看老師指派任務</a></div>`,'course',spinesOf(ctx,pilotCourse,0));
    return;
  }
  if(ctx.pilotFull&&rid==='practice'&&pilotCourse){
    ctx.shell.show(`<div class="stack"><div class="card pilot-callout"><h1>Fast Phonics 自主闖關</h1><p>按課本順序選課，先學，再闖關。合成資料，不增加正式積分。</p></div><div class="pilot-unit-grid">${pilotCourse.units.map((u,i)=>`<a class="card pilot-unit" href="${practiceLink(true,u)}" data-pilot-unit="${esc(u.id)}" data-color="${i%4}"><b>${esc(u.name)}</b><span class="pilot-unit-meta">16 字・${pilotActivities(u,true).length} 個活動</span><span class="pilot-unit-goal">${esc(u.goal)}</span></a>`).join('')}</div><a class="btn ghost" href="#assigned">回任務列表</a></div>`,'home');return;
  }
  if(pilotCourse&&((secondary&&secondaryMatch&&!secondaryMatch[2])||(!ctx.pilotFull&&rid==='practice')||(ctx.pilotFull&&unitMatch&&!unitMatch[2]&&practiceUnit))){
    let summaryHtml='';
    if(ctx.pilotFull||secondary){
      try{const r=await ctx.adapter.lessonRewards(account.id,classInfo.id,practiceLesson);
        summaryHtml=`<div class="card" id="pilot-reward-summary"><h2>本課自主練習獎勵</h2><p class="dim">${r.enabled?'老師已設定本課獎勵，達標可送交確認。':'老師尚未啟用本課獎勵。'} 待確認不計積分。</p><div class="grid g4"><div class="stat"><div class="k">上限</div><div class="v" id="pilot-reward-cap">${r.cap}</div></div><div class="stat"><div class="k">已得</div><div class="v" id="pilot-reward-earned">${r.earned}</div></div><div class="stat"><div class="k">待確認</div><div class="v" id="pilot-reward-pending">${r.pending}</div></div><div class="stat"><div class="k">剩餘上限</div><div class="v" id="pilot-reward-remaining">${r.remaining}</div></div></div></div>`;
      }catch{summaryHtml='<p class="notice warn">本課獎勵暫時無法讀取，仍可練習。</p>';}
      if(!alive())return;
    }
    const menu=activities.map((a,i)=>`<a class="station ${ctx.pilotIntegrated?'learning-activity':''}" href="${lessonLink(a.id)}">${ctx.pilotIntegrated?`<span class="n" aria-hidden="true">${i+1}</span>`:''}<b>${esc(a.name)}</b><span class="dim">${esc(a.description||'完整本課 '+a.count+' 題')}</span></a>`).join('');
    ctx.shell.show(`<div class="stack"><div class="card pilot-callout"><h1>${esc(lessonTitle)} 自主闖關</h1><p>${secondary?'完整本課自主練習一站，依第一次答對率申請，待審不加分。':ctx.pilotFull?esc(practiceUnit.goal)+' 原書16字，中譯及自編例句待審；未支援或需確認的活動不開放。完成一輪活動達標可送交老師確認。':'依原書 16 字完成一種活動，每輪 16 題。首次作答才計入本輪結果；符合老師設定後可送交確認，不會自動增加正式積分。'}</p></div>${ctx.pilotIntegrated?'':summaryHtml}<div class="card stack"><h2>選擇想練的活動</h2>${menu||'<p class="notice warn">教材缺漏、超過50字或沒有可完整練習的活動，請先由老師確認；仍可一般練習。</p>'}</div>${ctx.pilotIntegrated?summaryHtml:''}<a class="btn ghost" href="${ctx.pilotFull||secondary?'#assigned-practice':'#assigned'}">返回</a></div>`,'home');return;
  }
  const data=practice?{runs:[],overdue:[],history:[]}:await ctx.adapter.myTaskRuns(account.id,classInfo.id);
  if(!alive())return;
  const rows=[...data.overdue,...data.runs,...(data.history||[])];
  const row=practice?{run:{id:rid,classId:classInfo.id,date:ctx.today(),spec:{taskVersion:1,scope:{type:'unit',courseId:pilotCourse.id,unitIds:[practiceUnit.id]},wordIds:secondary?unitIds(practiceUnit):idsFor(practiceUnit),...(secondary?{lessonId:practiceLesson}:{}),activities:[{id:practiceActivity.id,count:secondary?practiceActivity.count:practiceCount(practiceUnit,practiceActivity.id)}],pass:{minAccuracy:0},requireCorrection:false}},progress:null}:rows.find(r=>r.run.id===rid);
  if(!rid||!row){
    let rewardPanel='';
    if(ctx.synthetic&&!ctx.pilotFull&&ctx.state.courses.some(c=>c.id===FAST_PHONICS_PILOT_ID)){
      try {
        const [summary,entries]=await Promise.all([ctx.adapter.lessonRewards(account.id,classInfo.id,FAST_PHONICS_UNIT1_ID),ctx.adapter.listRewardLedger(classInfo.id,{lessonId:FAST_PHONICS_UNIT1_ID,studentId:account.id})]);
        rewardPanel=`<div class="card" id="pilot-reward-summary"><h2>Unit 1 自主練習獎勵</h2><p class="dim">${summary.enabled?'老師已設定本課獎勵。':'本課尚未啟用獎勵。'} 待確認不計積分。</p><div class="grid g4"><div class="stat"><div class="k">每課上限</div><div class="v" id="pilot-reward-cap">${summary.cap}</div></div><div class="stat"><div class="k">已得</div><div class="v" id="pilot-reward-earned">${summary.earned}</div></div><div class="stat"><div class="k">待確認</div><div class="v" id="pilot-reward-pending">${summary.pending}</div></div><div class="stat"><div class="k">剩餘上限</div><div class="v" id="pilot-reward-remaining">${summary.remaining}</div></div></div>${entries.some(e=>e.status==='rejected')?`<ul class="list">${entries.filter(e=>e.status==='rejected').map(e=>`<li><span class="pill warn">已駁回</span> ${esc(e.rejectReason)}</li>`).join('')}</ul>`:''}<p class="dim">此處顯示獎勵狀態與剩餘上限；同一資格已申領時不可再領。老師任務不自動發自主練習獎勵。</p><a class="btn" id="practice-open" href="#assigned-practice">開始自主練習</a></div>`;
      }catch{rewardPanel='<p class="notice warn">本課獎勵暫時無法讀取。</p>';}
      if(!alive())return;
    }
    ctx.shell.show(`<div class="stack"><div class="card pilot-callout"><h1>老師指派任務</h1><p>${esc(classInfo.name)}・先學、闖關、訂正。本區為 ${!ctx.synthetic?'本班指派':secondary?'國高中課本':ctx.pilotFull?'12 課':'Unit 1'}${ctx.synthetic?' 試跑':''}，不增加正式積分。</p>${rid?'<p class="notice warn">這個任務不在目前班級或已無法存取。</p>':''}</div>
      <div class="card"><h2>目前與待補任務</h2>${[...data.overdue,...data.runs].length?list([...data.overdue,...data.runs]):'<p class="dim">目前沒有老師指派的任務。</p>'}</div>
      <div class="card"><h2>最近完成的任務</h2>${data.history?.length?list(data.history):'<p class="dim">尚無歷史完成紀錄。</p>'}</div>${rewardPanel}${(secondary||ctx.pilotFull&&pilotCourse)?'<a class="btn" href="#assigned-practice">選課自主闖關</a>':''}<a class="btn ghost" href="#home">回首頁</a></div>`,'home');
    return;
  }
  function list(rs){return `<ul class="list">${rs.map(r=>`<li><div><b>${esc(titleFor(r.run))}</b><p class="dim">${esc(r.run.date)}・${r.run.spec.wordIds.length} 字</p></div><span class="spacer"></span><span class="pill ${r.status==='done'?'ok':'warn'}">${esc(progressLabel(r))}</span><a class="btn small" href="${esc(linkFor(r.run))}">${r.status==='done'?'看結果':r.status==='needsCorrection'?'訂正':'開始'}</a></li>`).join('')}</ul>`;}

  const {run,progress}=row, unit=secondary?unitFor(run):pilotCourse?.units?.find(u=>u.id===run.spec.scope?.unitIds?.[0])||(!ctx.pilotFull?practiceUnit:null), pool=run.spec.wordIds.map(id=>words.find(w=>w.id===id)), key=keyFor(account.id,run);
  // Historical fully completed results remain read-only. Any work still to be
  // submitted or corrected must use the exact assigned material.
  if(!practice){
    try{
      const stamp=await ctx.adapter.checkTaskMaterial(run.id,account.id);
      const material=await taskMaterial(run.spec.scope,courseFor(run),words);
      if(!stamp||material.stamp!==stamp)throw Error('教材已變更，請重新整理或請老師重新派發。');
    }catch(e){if(alive()){
      if(progress?.status==='done'&&progress.fullyDone===true)ctx.shell.show(`<div class="card" id="assigned-result"><h1>原任務完成紀錄</h1><p>${esc(run.date)}・首次答對 ${progress.firstTryRate}%（目標 ${run.spec.pass.minAccuracy}%）</p><p>原教材版本無法確認，保留歷史成績，不顯示目前版本的單字或提供訂正。</p><a class="btn" href="#assigned">回任務列表</a></div>`,'home');
      else ctx.shell.show(`<div class="card notice warn"><h1>教材版本無法確認</h1><p>${esc(e.message)}</p><p>不會變更原作答、重算分數或發放獎勵。</p><a class="btn" href="#assigned">回任務列表</a></div>`,'home');
    }return;}
    if(!alive())return;
  }
  const unitOk=secondary?!!unit&&run.spec.wordIds.every(id=>unitIds(unit).includes(id))&&isUnitLessonId(run.spec.lessonId)&&await matchesTaskLesson(run.spec):true;
  if(!alive())return;
  if(!unitOk||pool.some(w=>!w)||(ctx.pilotFull&&(!unit||!validPilotUnit(unit,words)||run.spec.activities.some(a=>!pilotActivities(unit,true).some(x=>x.id===a.id))))){
    ctx.shell.show('<div class="card notice warn"><h1>教材暫不可用</h1><p>老師指派的部分單字已無法讀取。不會偷偷換題、也不會把任務標成完成，請老師確認教材。</p><a class="btn" href="#assigned">回任務列表</a></div>','home');return;
  }
  const reload=()=>{if(alive())ctx.go(linkFor(run),true);};
  const studyContext=ctx.pilotFull&&run.spec.activities.some(a=>['context-cloze','spelling-repair'].includes(a.id));
  const byId=new Map(pool.map(w=>[w.id,w])), chip=secondary?[courseFor(run)?.name||'課本',unit.name]:ctx.pilotFull?[unit?.id||'教材',unitTitle(unit)]:['Unit 1','CVC 短 a'];
  const name=id=>secondary?unitActivity(id)?.name||id:pilotActivities(unit,ctx.pilotFull).find(a=>a.id===id)?.name||activityName(id);
  if(progress?.status==='done'){clearDraft(ctx,key);return renderResult();}
  const questions=secondary?unitTaskQuestions(run.spec,words):assignedQuestions(run.spec);
  if(!questions.length){ctx.shell.show('<div class="card notice warn">任務沒有題目，請老師確認。<a href="#assigned">回列表</a></div>','home');return;}
  let draft=taskDraft(ctx,key,questions), submitting=false;
  if(practice && draft.submitted===true&&draft.answers.length===questions.length&&draft.attemptId)return await renderPracticeResult();
  const save=(next)=>{if(!saveDraft(ctx,key,next))return false;draft=next;return true;};
  ctx.shell.show(`<div class="stack"><div class="card pilot-callout"><h1>${esc(titleFor(run))}${practice?'｜自主練習':''}</h1><p>${esc(run.date)}・${pool.length} 字・${practice?esc(name(practiceActivity.id))+' '+run.spec.activities[0].count+' 題':'首次答對率目標 '+run.spec.pass.minAccuracy+'%'}</p><p>${secondary?'先學本課單字、詞性及例句，再完成老師指定的活動。不增加正式積分。':ctx.pilotFull?esc(unit.goal)+' 先學再闖關。單字中譯及自編例句待審；不計正式分。':'看短母音 a 搭配前後子音；先認識單字，再完成每一站。錯題依老師要求訂正。'}</p></div>
    <div class="card"><h2>1 先學單字</h2><div class="pilot-study-grid">${pool.map(w=>`<div class="pilot-word">${picSpan(w.en,'pilot-pic')}<strong lang="en">${esc(w.en)}</strong><span>${esc(studyContext?pilotContext(unit.id,w.id)?.zh||w.zh:w.zh)}</span>${secondary?`<p class="dim">${esc(w.pos||'')}</p><p lang="en">${esc(w.ex||'')}</p>`:studyContext?`<p class="dim" lang="en">${esc(pilotContext(unit.id,w.id)?.sentence.replace("____",w.en)||"")}</p>`: ''}<p class="dim" lang="en">${secondary?'':esc(ctx.pilotFull?(unit.pilotWordRules?.[w.id]?.label||'拼法').toString():w.en.split('').join(' | '))}</p><button class="btn ghost small" type="button" data-say="${esc(w.en)}">聽發音</button></div>`).join('')}</div></div>
    ${run.spec.activities.some(a=>a.id==='vowel-repair')?`<div class="card stack"><h2>短字與長字對照（複習）</h2><p class="dim">短字只是對照用，不加入原書長母音字表。字尾 e 不另算一拍；先聽完整兩字再練習。</p><div class="pilot-compare-grid">${vowelPairs(unit.id,run.spec.wordIds).map(p=>`<div class="pilot-compare-row"><div><b lang="en">${esc(p.short)}</b><span>${esc(p.shortZh)}</span><button class="btn ghost small" data-say="${esc(p.short)}">聽短字</button></div><div><b lang="en">${esc(p.long)}</b><span>${esc(p.longZh)}</span><button class="btn ghost small" data-say="${esc(p.long)}">聽長字</button></div></div>`).join('')}</div></div>`:''}
    <div class="card"><h2>2 ${practice?'完成自主練習':'完成老師指定活動'}</h2><ul class="list">${run.spec.activities.map(a=>`<li><b>${esc(name(a.id))}</b><span class="spacer"></span>${a.count} 題</li>`).join('')}</ul>
    <p id="assigned-resume">${draft.answers.length?'這次已作答 '+draft.answers.length+' / '+questions.length+' 題，可接續。':'還沒開始作答。'}</p><button class="btn" id="assigned-start" type="button">${draft.answers.length===questions.length?'重新送出結果':draft.studied?'接續闖關':'我已認識單字，開始闖關'}</button><p id="assigned-error" role="status">${ctx.taskDraftStorage.volatile?'此裝置無法保存分頁進度，重新整理可能重頭開始。':''}</p></div><a class="btn ghost" href="#assigned">回任務列表</a></div>`,'home');
  const startView=ctx.token.capture();
  ctx.doc.getElementById('assigned-start').onclick=async()=>{
    const b=ctx.doc.getElementById('assigned-start'),err=ctx.doc.getElementById('assigned-error');b.disabled=true;
    try {
      if(practice){
        if(!save({...draft,studied:true,attemptId:draft.attemptId||newAttemptId()})){b.disabled=false;return;}
        drawQuestion();return;
      }
      const r=await ctx.adapter.commitTaskProgress(run.id,account.id,{type:'start'});
      if(!alive()||!startView.alive())return;
      if(r.reason==='done'){clearDraft(ctx,key);reload();return;}
      if(!r.applied&&r.reason!=='started')throw new Error('任務尚不能開始：'+r.reason);
      if(!save({...draft,studied:true})){b.disabled=false;return;}
      drawQuestion();
    }catch(e){if(alive()&&startView.alive()){err.textContent='未能開始，請重試：'+e.message;b.disabled=false;}}
  };
  function drawQuestion(){
    if(!alive())return;
    if(draft.answers.length===questions.length){return submit();}
    const i=draft.answers.length,q=questions[i],w=byId.get(q.wordId);
    const part=ctx.frame.show({title:name(q.activityId),i,n:questions.length,chip,info:'第一次作答計入老師的成果',back:reload});
    part.root.querySelector('#g-tools').hidden=true;
    const call=ctx.token.capture(), active=()=>alive()&&call.alive();
    if(secondary){
      const audio=examAudio(ctx.audio); // 實際播放完才開放，不能用老師模式假報。
      renderCourseQuestion({...part,word:w,pool,batch:pool,doc:ctx.doc,audio,token:ctx.token,spellingOnly:true,zhMode:'一直顯示',postCue:null,onCleanup:fn=>ctx.frame.onCleanup(fn),
        onRecord:(ok)=>{if(active()&&draft.answers.length===i)save({...draft,answers:[...draft.answers,{wordId:w.id,activityId:q.activityId,ok}]});},
        onNext:()=>{if(active())drawQuestion();}},q.type);
      return;
    }
    let locked=false, ready=!['listen','dictation','change','vowel-repair'].includes(q.activityId), playing=false;
    const action=msg=>{part.actions.innerHTML=msg;};
    const feedback=ok=>`<div class="pilot-feedback"><b>${ok?'答對了！':'再練習這個字'}</b><p lang="en" class="pilot-prompt">${esc(q.repair?.answer||w.en)}</p><p>${esc(q.repair?.meaning||q.context?.zh||w.zh)}</p><p class="dim">${ok?'第一次作答已記錄。':'第一次答錯已記錄，完成測驗後可以訂正。'}</p>${q.pattern?`<p class="notice">${esc(q.pattern.explain)}</p>`:''}${q.context?`<div class="notice"><p lang="en">${esc(q.context.sentence.replace("____",q.context.en))}</p><p>${esc(q.context.zh)}${q.context.capital?"。月份名稱首字母大寫。":""}</p></div>`: ''}${q.repair?`<p class="notice">本題目標：<b lang="en">${esc(q.repair.answer)}</b>・${esc(q.repair.meaning)}。比較 ${esc(q.repair.short)}（${esc(q.repair.shortZh)}）和 ${esc(q.repair.long)}（${esc(q.repair.longZh)}），字尾 e 改變母音的讀法。</p>`:''}</div>`;
    function finish(given,correct){
      if(!active()||locked||!ready)return;
      const ok=q.context?.capital?String(given).trim()===correct:normalized(given)===normalized(correct),next={...draft,answers:[...draft.answers,{wordId:w.id,activityId:q.activityId,ok}]};
      if(!save(next))return;
      locked=true;part.box.innerHTML=feedback(ok);action(`<button class="gpill sun" id="assigned-next" type="button">${next.answers.length===questions.length?'送出測驗成果':'下一題'}</button>`);part.actions.querySelector('#assigned-next').onclick=drawQuestion;
    }
    function form(prompt){
      part.box.innerHTML=`<div class="pilot-prompt">${esc(prompt)}</div><form id="assigned-answer-form"><label for="assigned-answer">輸入英文單字</label><input class="spell-in" id="assigned-answer" autocomplete="off" autocapitalize="none" spellcheck="false" lang="en" required><button class="btn" type="submit" id="assigned-ok">確認</button></form>`;
      part.box.querySelector('form').onsubmit=e=>{e.preventDefault();finish(part.box.querySelector('input').value,w.en);};
    }
    function options(prompt,field){
      const opts=uniqueOptions(w,pool,field);
      if(opts.length<2){form(field==='en'?'聽英文，輸入單字':'單字不足以產生選擇題，請依意思拼字：'+w.zh);return;}
      part.box.innerHTML=`<div class="pilot-prompt">${esc(prompt)}</div><div class="pilot-options">${opts.map(o=>`<button class="btn ghost assigned-opt" type="button" data-answer="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
      part.box.querySelectorAll('.assigned-opt').forEach(b=>b.onclick=()=>finish(b.dataset.answer,w[field]));
    }
    function renderAudio(){
      // 禁止老師朗讀模式假報播放成功；whole-word audio 真正結束才解鎖。
      const b=part.actions.querySelector('#assigned-hear'), msg=part.actions.querySelector('#assigned-audio-msg');
      if(!b||playing||!active())return;
      if(ctx.audio.teacher){ctx.audio.teacher=false;}
      b.disabled=true;playing=true;msg.textContent='播放中…';ctx.audio.speakWord(q.repair?.answer||w.en).then(ok=>{
        if(!active()||locked)return;
        playing=false;b.disabled=false;
        if(!ok||ctx.audio.teacher){msg.textContent='沒有成功播放。請重播或請老師檢查裝置。';return;}
        ready=true;msg.textContent='已播放，可以作答。';
        part.box.querySelectorAll('button,input').forEach(x=>x.disabled=false);
      }).catch(()=>{if(active()){playing=false;b.disabled=false;msg.textContent='播放失敗，請再試一次。';}});
    }
    if(q.activityId==='meaning'){options(w.en,'zh');}
    else if(q.activityId==='listen'){options('聽英文，找出正確拼法','en');}
    else if(q.activityId==='dictation'){form('聽英文，輸入單字');}
    else if(q.activityId==='change'){form('從 '+byId.get(q.fromId).en+' 出發！聽目標字，只改一個字母。');}
    else if(['context-cloze','spelling-repair'].includes(q.activityId)){
      const p=q.context,editing=q.activityId==='spelling-repair',typed=editing||p.options.length===0;
      const story=`<div class="pilot-context"><span>情境提示</span><p lang="en">${esc(p.sentence)}</p><b>${esc(p.zh)}</b></div>`;
      part.box.innerHTML=story+(typed?`<form class="pilot-repair-form" id="context-form"><label for="context-answer">${editing?'修改下面的拼字草稿':'寫出符合本句的單字'}</label><input id="context-answer" class="spell-in" value="${editing?esc(p.typo):''}" autocomplete="off" autocapitalize="none" spellcheck="false" lang="en" required><p class="dim">${p.capital?'提示：英文月份名稱的第一個字母要大寫。':editing?'這份草稿可能是另一個真字，請依本句意思修正。':'本題字表不足四選一，改成自己輸入。'}</p><button class="btn" type="submit" id="context-submit">確認答案</button></form>`:`<div class="pilot-context-options">${p.options.map(word=>`<button type="button" data-context="${esc(word)}" lang="en" class="btn ghost">${esc(word)}</button>`).join('')}</div>`);
      if(typed)part.box.querySelector('#context-form').onsubmit=e=>{e.preventDefault();finish(part.box.querySelector('#context-answer').value,p.en);};
      else part.box.querySelectorAll('[data-context]').forEach(b=>b.onclick=()=>finish(b.dataset.context,p.en));
    }
    else if(q.activityId==='vowel-repair'){
      const p=q.repair, order=shuffle([p.short,p.long]);
      part.box.innerHTML=`<p class="dim">先聽整字，再依意思找出正確字卡。</p><div class="pilot-repair-target"><span>本題意思</span><b>${esc(p.meaning)}</b></div><div class="pilot-repair-options" role="group" aria-label="短長母音字卡">${order.map(word=>`<button type="button" class="pilot-repair-card" data-repair="${esc(word)}"><span aria-hidden="true">▱</span><b lang="en">${esc(word)}</b><span>選這張字卡</span></button>`).join('')}</div><p class="dim">兩個拼法都是真實英文單字，不一定選有 e 的字。</p>`;
      part.box.querySelectorAll('[data-repair]').forEach(b=>b.onclick=()=>finish(b.dataset.repair,p.answer));
    }
    else if(q.activityId==='pattern-sort'){
      const p=q.pattern;
      part.box.innerHTML=`<p class="dim">${esc(p.prompt)}</p><div class="pilot-sort-word"><b lang="en">${esc(w.en)}</b><span>${esc(w.zh)}</span></div><div class="pilot-sort-bins" role="group" aria-label="拼法分類區">${p.options.map((label,n)=>`<button type="button" class="pilot-sort-bin" data-sort="${esc(label)}" data-color="${n}"><span class="pilot-sort-icon" aria-hidden="true">▱</span><b>${esc(label)}</b><span>放入這區</span></button>`).join('')}</div>`;
      part.box.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>finish(b.dataset.sort,p.answer));
    }
    else if(q.activityId==='build'){
      const blocks=ctx.pilotFull?letterTiles(w.en):[...w.en],letters=shuffle([...blocks,...['s','t','n','m','p','r'].filter(x=>!w.en.includes(x)).slice(0,1)]),used=[];
      part.box.innerHTML=`<div class="pilot-prompt">${esc(w.zh)}</div><p class="dim">${ctx.pilotFull?'拼字組合（不是口語音節）：'+esc(unit.pilotWordRules?.[w.id]?.label||''):'排列子音・短母音 a・子音。'}</p><div class="pilot-slots" aria-label="拼字槽"></div>${ctx.pilotFull?'':'<div class="pilot-slot-labels" aria-hidden="true"><span>首音</span><span>短母音</span><span>尾音</span></div>'}<div class="pilot-tiles">${letters.map((c,k)=>`<button class="pilot-tile" data-tile="${k}" type="button">${esc(c)}</button>`).join('')}</div><div class="row"><button class="btn ghost" id="assigned-reset" type="button">重排</button><button class="btn" id="assigned-build-ok" type="button" disabled>確認</button></div>`;
      const buttons=[...part.box.querySelectorAll('[data-tile]')],ok=part.box.querySelector('#assigned-build-ok');
      const draw=()=>{part.box.querySelector('.pilot-slots').innerHTML=Array.from({length:blocks.length},(_,n)=>`<span>${esc(used[n]===undefined?'':letters[used[n]])}</span>`).join('');buttons.forEach((b,n)=>b.disabled=used.includes(n)||used.length===blocks.length);ok.disabled=used.length!==blocks.length;};
      buttons.forEach((b,n)=>b.onclick=()=>{if(used.length<blocks.length&&!used.includes(n)){used.push(n);draw();}});
      part.box.querySelector('#assigned-reset').onclick=()=>{used.length=0;draw();};
      ok.onclick=()=>finish(used.map(n=>letters[n]).join(''),w.en);draw();
    }
    if(!ready){
      part.box.querySelectorAll('button,input').forEach(x=>x.disabled=true);
      action('<button class="gpill" id="assigned-hear" type="button">播放英文</button><span role="status" id="assigned-audio-msg">先播放完整單字才能作答。</span>');
      part.actions.querySelector('#assigned-hear').onclick=renderAudio;
    }else{
      action(q.activityId==='build'?'<button class="gpill" type="button" id="assigned-build-hear">聽完整單字</button>':'');
      part.actions.querySelector('#assigned-build-hear')?.addEventListener('click',()=>{if(!ctx.audio.teacher)ctx.audio.speakWord(w.en);});
    }
  }
  async function submit(){
    if(submitting||!alive())return;
    const part=ctx.frame.show({title:'送出成果',chip,info:'不增加正式積分',back:reload});
    part.box.innerHTML='<p class="pilot-prompt">正在儲存第一次作答…</p>';submitting=true;
    const call=ctx.token.capture(),active=()=>alive()&&call.alive();
    try{
      const event=assignedResult(questions,draft.answers,run.spec.activities);
      if(practice){
        const attempt={studentId:account.id,classId:classInfo.id,courseId:pilotCourse.id,unitIds:[practiceUnit.id],lessonId:practiceLesson,activityId:practiceActivity.id,questionCount:questions.length,firstTryRate:event.firstTryRate,wrongIds:event.wrongIds};
        await ctx.adapter.recordPracticeAttempt(attempt,{attemptId:draft.attemptId});
        if(!active())return;
        if(!save({...draft,submitted:true}))throw Error('證據已送出但本機結果未確認，使用同一輪重試即可。');
        ctx.frame.close();reload();return;
      }
      const r=await ctx.adapter.commitTaskProgress(run.id,account.id,event);
      if(!active())return;
      if(!r.applied&&!(r.reason==='done'&&r.progress?.status==='done'))throw new Error('尚未確認儲存：'+r.reason);
      clearDraft(ctx,key);ctx.frame.close();reload();
    }catch(e){if(active()&&ctx.frame.isOpen()){part.box.textContent='結果還沒存好，原作答仍保留。'+e.message;part.actions.innerHTML='<button class="gpill sun" id="assigned-retry-submit" type="button">再送一次</button>';part.actions.querySelector('button').onclick=submit;if(practice&&e.reason==='attempt-conflict'){part.actions.innerHTML='<button class="gpill sun" id="practice-conflict-restart" type="button">另開一輪</button>';part.actions.querySelector('button').onclick=()=>{clearDraft(ctx,key);ctx.frame.close();reload();};}}}
    finally{submitting=false;}
  }
  async function renderPracticeResult(){
    const event=assignedResult(questions,draft.answers,run.spec.activities),aid=account.id+'_'+draft.attemptId,lesson=practiceLesson;
    let setting=null, entries=[], available=true;
    try{[setting,entries]=await Promise.all([ctx.adapter.getRewardSetting(classInfo.id,lesson),ctx.adapter.listRewardLedger(classInfo.id,{lessonId:lesson,studentId:account.id})]);}
    catch{available=false;}
    if(!alive())return;
    const cond=setting?.conditions?.[PILOT_REWARD_CONDITION],entry=entries.find(x=>x.conditionId===PILOT_REWARD_CONDITION),previous=entry&&entry.status!=='rejected',used=entry?.usedRefs?.includes(aid);
    const evidenceOk=secondary?await unitPracticeEvidence({studentId:account.id,classId:classInfo.id,courseId:pilotCourse.id,lessonId:lesson,unitIds:[practiceUnit.id],activityId:practiceActivity.id,questionCount:questions.length,firstTryRate:event.firstTryRate,wrongIds:event.wrongIds},{studentId:account.id,classId:classInfo.id,courseId:pilotCourse.id,unit:practiceUnit,words}):!ctx.pilotFull||fullPilotPracticeEvidence({studentId:account.id,classId:classInfo.id,courseId:pilotCourse.id,lessonId:lesson,unitIds:[lesson],activityId:practiceActivity.id,questionCount:questions.length,firstTryRate:event.firstTryRate,wrongIds:event.wrongIds},{studentId:account.id,classId:classInfo.id,courseId:pilotCourse.id,unit:practiceUnit});
    if(!alive())return;
    const eligible=evidenceOk&&available&&setting?.enabled&&cond&&event.firstTryRate>=cond.minAccuracy&&!previous&&!used;
    const rewardMsg=!evidenceOk?'本輪證據與這課題庫不符，不可申請。':!available?'暫時讀不到獎勵設定，請重新整理再確認。':previous?(entry.status==='confirmed'?'此課資格已確認，不會再重複發放。':'已有申請等待老師確認，不會重複申請。'):used?'這一輪證據已被駁回，請重新練習一輪。':!setting?.enabled||!cond?'老師尚未啟用本課獎勵。':event.firstTryRate<cond.minAccuracy?'首次答對率未達 '+cond.minAccuracy+'%，可以重新練習。':'已符合申請門檻，請送交老師確認。';
    ctx.shell.show(`<div class="stack"><div class="card pilot-callout" id="practice-result"><h1>自主練習完成</h1><p>${secondary||ctx.pilotFull?esc(lessonTitle)+'・':''}${esc(name(practiceActivity.id))}・${questions.length} 題・首次答對 ${event.firstTryRate}%</p><p>作答證據已保留。待確認的獎勵不計入正式積分。</p></div>
      <div class="card"><h2>本輪需要再練的字</h2><p lang="en">${event.wrongIds.map(id=>esc(byId.get(id)?.en||'')).join('、')||'全部一次答對！'}</p></div>
      <div class="card"><h2>自主練習獎勵</h2><p id="practice-reward-status" role="status">${esc(rewardMsg)}</p>${eligible?`<button class="btn" id="practice-claim" type="button">送交老師確認 ${cond.points} 點</button>`:''}</div>
      <div class="row"><button class="btn ghost" id="practice-again" type="button">同活動再練一輪</button><a class="btn ghost" href="${lessonLink()}">選另一個活動</a><a class="btn ghost" href="#assigned">回任務與獎勵</a></div></div>`,'home');
    const token=ctx.token.capture(),active=()=>alive()&&token.alive();
    ctx.doc.getElementById('practice-again').onclick=()=>{clearDraft(ctx,key);reload();};
    ctx.doc.getElementById('practice-claim')?.addEventListener('click',async e=>{
      if(!active()||e.currentTarget.disabled)return;
      const b=e.currentTarget,msg=ctx.doc.getElementById('practice-reward-status');b.disabled=true;
      try{
        const r=await ctx.adapter.claimReward({studentId:account.id,classId:classInfo.id,lessonId:lesson,conditionId:PILOT_REWARD_CONDITION,source:'practice',attemptId:aid});
        if(!active())return;
        if(r.ok||r.reason==='duplicate'||r.reason==='evidence-used'){reload();return;}
        msg.textContent='未能申領：'+({cap:'已達本課上限',disabled:'獎勵已停用','no-setting':'設定未啟用','not-met':'未達最新門檻'}[r.reason]||r.reason);b.disabled=false;
      }catch(err){if(active()){msg.textContent='申請尚未確認成功，可重試同一輪：'+err.message;b.disabled=false;}}
    });
  }
  function renderResult(){
    const remaining=(progress.wrongIds||[]).filter(id=>!(progress.corrected||[]).includes(id)),need=run.spec.requireCorrection&&remaining.length>0;
    ctx.shell.show(`<div class="stack"><div class="card pilot-callout" id="assigned-result"><h1>${need?'測驗已完成・待訂正':progress.passed?'任務完成':'已作答・首次答對率未達標'}</h1><p>${esc(run.date)}${progress.late?'・逾期補做':''}・首次答對 ${progress.firstTryRate}%（目標 ${run.spec.pass.minAccuracy}%）</p><p>正式積分不變。訂正不覆蓋第一次成績。</p></div>
      <div class="card"><h2>錯題訂正</h2>${remaining.length?`<ul class="list">${remaining.map(id=>`<li><span lang="en">${esc(byId.get(id)?.en||id)}</span><span>${esc(byId.get(id)?.zh||'')}</span></li>`).join('')}</ul><button class="btn" id="assigned-correct" type="button">開始訂正</button>`:'<p class="dim">沒有尚待訂正的單字。</p>'}</div>
      <a class="btn ghost" href="#assigned">回任務列表</a></div>`,'home');
    ctx.doc.getElementById('assigned-correct')?.addEventListener('click',()=>correct(remaining[0]));
  }
  function correct(id){
    const w=byId.get(id),capital=run.spec.activities.some(a=>['context-cloze','spelling-repair'].includes(a.id))&&pilotContext(unit.id,id)?.capital,repairPair=run.spec.activities.some(a=>a.id==='vowel-repair')?vowelPairs(unit.id,[id])[0]:null,part=ctx.frame.show({title:'錯題訂正',chip,info:'練習後輸入正確單字',back:reload});
    part.root.querySelector('#g-tools').hidden=true;
    const call=ctx.token.capture(),active=()=>alive()&&call.alive();
    part.box.innerHTML=`<p class="pilot-prompt">${esc(w.zh)}</p>${repairPair?`<p class="dim">比較短字 ${esc(repairPair.short)}（${esc(repairPair.shortZh)}）；現在重拼原書長母音字（${esc(repairPair.longZh)}）。</p>`: ''}<p class="dim" id="assigned-correct-hint">想想正確拼法。</p><form><label for="assigned-correct-input">輸入英文單字</label><input class="spell-in" id="assigned-correct-input" autocomplete="off" autocapitalize="none" spellcheck="false" required><button type="submit" class="btn" id="assigned-correct-submit">確認訂正</button></form><p role="status" id="assigned-correct-status"></p>`;
    part.actions.innerHTML='<button class="gpill" type="button" id="assigned-correct-say">聽發音</button><button class="gpill" type="button" id="assigned-show-hint">看拼法</button>';
    part.actions.querySelector('#assigned-correct-say').onclick=()=>{if(!ctx.audio.teacher)ctx.audio.speakWord(w.en);};
    part.actions.querySelector('#assigned-show-hint').onclick=()=>{part.box.querySelector('#assigned-correct-hint').textContent=w.en;};
    let saving=false;
    part.box.querySelector('form').onsubmit=async e=>{
      e.preventDefault();if(saving||!active())return;const msg=part.box.querySelector('#assigned-correct-status'),b=part.box.querySelector('#assigned-correct-submit');
      if(capital?part.box.querySelector('input').value.trim()!==w.en:normalized(part.box.querySelector('input').value)!==normalized(w.en)){msg.textContent=capital?'月份名稱首字母要大寫，請再試。':'還沒拼對，再試試。';return;}
      saving=true;b.disabled=true;
      try{const r=await ctx.adapter.commitTaskProgress(run.id,account.id,{type:'correct',ids:[w.id]});if(!active())return;if(!r.applied&&r.reason!=='nothing')throw new Error(r.reason);ctx.frame.close();reload();}
      catch(err){if(active()){msg.textContent='訂正尚未存好：'+err.message; b.disabled=false; saving=false;}}
    };
  }
}
