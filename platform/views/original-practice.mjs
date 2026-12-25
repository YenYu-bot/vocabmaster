import { UNIT1_ART_CSS } from '../original-practice/unit1-art.mjs';
import { ORIGINAL_STYLE } from '../original-practice/original-style.mjs';
import { ORIGINAL_SCRIPT } from '../original-practice/original-script.mjs';
import { originalPreviewData,originalStorageKey } from '../original-practice/adapter.mjs';
import { librarySelection,cleanLibraryPicks } from '../features/library-selection.mjs';
import { libraryMistakeOp } from '../features/library-session.mjs';
import { newOpId } from '../features/practice-log.mjs';
import { readJSON } from '../data/store.mjs';
const encode = v => JSON.stringify(v).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const safeScript = s=>s.replace(/<\/script/gi,'<\\/script');
const MODES=new Set(['flash','spell','tiles','choose','mean','guess']);
export function originalPracticeHtml(data,images,config){
 return '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'"><title>百宏英文單字練習｜原版介面試玩</title><style>'+ORIGINAL_STYLE+UNIT1_ART_CSS+'</style></head><body><div id="app"></div><script>const DATA='+encode(data)+';const IMG='+encode(images)+';const CONFIG='+encode(config)+';'+safeScript(ORIGINAL_SCRIPT)+'</script></body></html>';
}
 
export async function viewOriginalPractice(ctx){
 if(!ctx.synthetic||!ctx.pilotIntegrated||!ctx.state.account)return ctx.go('#course',true);
 const {doc,win,storage}=ctx,{epoch,account,classInfo,courses,words,classes,user,todayPlan}=ctx.state;
 const openHash=win.location.hash;
 const key=originalStorageKey(account.id,classInfo.id);
 const saved=readJSON(storage,key,{});
 const model=originalPreviewData({classId:classInfo.id,courses,words,saved});
 if(!model.catalog.length)return ctx.shell.show('<div class="card"><h1>原版介面試玩</h1><p>此班暫無已指派的 Fast Phonics 教材。</p><a href="#home" class="btn">返回</a></div>','course');
  const [overview,tasks]=await Promise.all([ctx.adapter.pointsOverview(account.id).catch(()=>null),ctx.adapter.myTaskRuns(account.id,classInfo.id).catch(()=>null)]);
 if(ctx.state.epoch!==epoch||win.location.hash!==openHash)return;
 const pending=tasks?tasks.runs.filter(x=>x.status!=='done').length+tasks.overdue.length:null;
 const token=newOpId('original'), runs=new Map();
 let picks=model.picks;
 ctx.shell.show('<iframe id="original-preview" title="原版英文單字練習" sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100dvh;z-index:10000;border:0;background:white"></iframe>','course');
 const frame=doc.getElementById('original-preview');
 const live=()=>frame.isConnected&&ctx.state.epoch===epoch&&ctx.state.account?.id===account.id&&ctx.state.classInfo?.id===classInfo.id;
 const reply=(ok,runId,noRecord=false)=>{if(live())frame.contentWindow.postMessage({token,kind:'saved',ok,runId,noRecord},'*')};
 const cleanup=()=>{win.removeEventListener('message',handle);ob.disconnect()};
 const ob=new win.MutationObserver(()=>{if(!live())cleanup()});
 async function handle(e){
  if(!live()||e.source!==frame.contentWindow)return;
  const d=e.data;
  if(!d||d.channel!=='bhcs-original-preview'||d.token!==token)return;
    if(d.kind==='nav'){
   const dest={today:'#today',assigned:'#assigned',practice:'#assigned-practice',phonics:'#phonics',me:'#me',history:'#me-points',quiz:'#course-quiz',grammar:'#course-grammar'}[d.page];
   if(dest){cleanup();ctx.go(dest);}return;
  }
  if(d.kind==='switch-class'&&classes.some(c=>c.id===d.classId)&&d.classId!==classInfo.id){cleanup();await ctx.switchClass(d.classId);return}
  if(d.kind==='account'){cleanup();ctx.go('#login');return}
  if(d.kind==='logout'){cleanup();ctx.restart();return}
  if(d.kind==='exit'){cleanup();ctx.go('#today');return}
  if(d.kind==='history'){cleanup();ctx.go('#me-points');return}
  if(d.kind==='selection'){
   picks=cleanLibraryPicks(model.catalog,d.picks);
   ctx.saveLocal(key,{picks,book:'fp-pilot',opt:d.opt||{}});return;
  }
  if(d.kind==='start'){
   if(typeof d.runId!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(d.runId)||runs.has(d.runId)||!MODES.has(d.mode)||!Array.isArray(d.items)||!d.items.length||d.items.length>16)return;
   const chosen=librarySelection(model.catalog,picks), allowed=new Set(chosen.ids);
   const fp1=model.catalog.find(c=>c.id==='fp-pilot')?.units[0]?.id;
   const seen=new Set();
   for(const x of d.items){
    if(!x||!allowed.has(x.id)||seen.has(x.id)||!chosen.sources.get(x.id)?.some(s=>s.courseId===x.courseId&&s.unitId===x.unitId)||x.courseId!=='fp-pilot'||x.unitId!==fp1)return;
    seen.add(x.id);
   }
   if(runs.size>=32)runs.delete(runs.keys().next().value);
   runs.set(d.runId,{items:d.items,mode:d.mode,opId:newOpId('ow'),done:false,saving:false});return;
  }
  if(d.kind==='finish'||d.kind==='retry'){
   const run=runs.get(d.runId);if(!run||run.saving)return;
   if(run.done){reply(true,d.runId,run.mode==='flash'||!run.wrongIds?.length);return}
   if(d.kind==='finish'){
    if(!Array.isArray(d.wrongIds)||d.wrongIds.some(id=>!run.items.some(x=>x.id===id)))return;
    run.wrongIds=d.wrongIds.slice();
   }
   if(!run.wrongIds)return;
   if(run.mode==='flash'||!run.wrongIds.length){run.done=true;reply(true,d.runId,true);return}
   const op=libraryMistakeOp(run,run.wrongIds,{opId:run.opId,from:'原版試玩文字練習',at:ctx.today()});
   run.saving=true;
   try{
    // The same existing VocabMaster per-account/class practice outbox. One op ID
    // survives retries; no duplicate points, no new database or anonymous history.
    if(!ctx.courseRun.outbox.has(op.opId))ctx.courseRun.outbox.add(op);
    await ctx.courseRun.outbox.flush({quiet:true});
    run.done=!ctx.courseRun.outbox.has(op.opId);
    reply(run.done,d.runId);
   }catch{reply(false,d.runId)}finally{run.saving=false}
  }
 }
 win.addEventListener('message',handle);ob.observe(doc.body,{childList:true,subtree:true});
  frame.srcdoc=originalPracticeHtml(model.data,model.images,{token,saved:model.saved,meta:{
  account:account.name,className:classInfo.name,classId:classInfo.id,classes:classes.map(c=>({id:c.id,name:c.name})),
  points:overview?.total??user.score??0,pending,todayDone:todayPlan?.dp?.quizDone===true,
  newCount:todayPlan?.due?.length??null
 }});
}
