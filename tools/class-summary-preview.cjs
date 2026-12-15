// Pure local dry run. This file does not import Firebase or perform network operations.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const padDate=d=>d.toISOString().slice(0,10);
const isDate=s=>typeof s==='string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)
  && Number.isFinite(Date.parse(s+'T00:00:00Z')) && padDate(new Date(s+'T00:00:00Z'))===s;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const classIdOK=s=>typeof s==='string' && s.length>0 && s.length<=240 && !/[\/\x00-\x1f]/.test(s) && s!=='.' && s!=='..';
function currentTaipeiDay(now=new Date()){
  return padDate(new Date(now.getTime()+8*3600*1000));
}
function normalizeRecord(r){
  if(!plain(r)) return null;
  if(r.quizDone===true) return {
    status:'completed',
    ...(Number.isInteger(r.finalPct)&&r.finalPct>=0&&r.finalPct<=100?{accuracy:r.finalPct}:{}),
  };
  if(r.studyDone===true) return {status:'studied'};
  if(r.quizStarted===true || (Array.isArray(r.doneIds)&&r.doneIds.length>0)) return {status:'study'};
  return null;
}
function prepareClassSummaryPreview(input,through){
  if(!isDate(through)) throw Error('指定台灣日期 YYYY-MM-DD，且必須是有效的日期。');
  if(!plain(input) || !plain(input.accounts) || !plain(input.users) || !plain(input.existingSummaries)) {
    throw Error('需要 accounts、users 和 existingSummaries 三個物件；沒有既有摘要時要明確提供空物件。');
  }
  const end=Date.parse(through+'T00:00:00Z');
  const from=padDate(new Date(end-13*86400000));
  const days=Object.fromEntries(Array.from({length:14},(_,i)=>[padDate(new Date(end-(13-i)*86400000)),0]));
  const skipped={unrecognizedStudent:0,ambiguousClass:0,invalidKey:0,outsideWindow:0,notCurrentClass:0,noProgress:0,alreadyExists:0,existingDiffers:0};
  const plan=[];
  for(const id of Object.keys(input.users).sort()){
    const u=input.users[id], a=Object.hasOwn(input.accounts,id)?input.accounts[id]:null;
    if(!plain(u?.daily_progress)) continue;
    for(const [key,progress] of Object.entries(u.daily_progress).sort(([a],[b])=>a<b?-1:a>b?1:0)){
      if(!/^bhcs[0-9]{4,5}$/.test(id)||a?.role!=='student'){skipped.unrecognizedStudent++;continue;}
      if(isDate(key)){skipped.ambiguousClass++;continue;}
      const suffix=key.match(/^(.+)_([0-9]{4}-[0-9]{2}-[0-9]{2})$/);
      if(!suffix || !isDate(suffix[2]) || !classIdOK(suffix[1])){skipped.invalidKey++;continue;}
      const [,cid,day]=suffix;
      if(day<from||day>through){skipped.outsideWindow++;continue;}
      if(!Array.isArray(a.classes)||!a.classes.includes(cid)){skipped.notCurrentClass++;continue;}
      const summary=normalizeRecord(progress);
      if(!summary){skipped.noProgress++;continue;}
      const path='vm_class_progress/'+cid+'/days/'+day+'/students/'+id;
      if(Object.hasOwn(input.existingSummaries,path)){
        const before=input.existingSummaries[path];
        skipped.alreadyExists++;
        if(before?.status!==summary.status||before?.accuracy!==summary.accuracy) skipped.existingDiffers++;
        continue;
      }
      days[day]++;
      plan.push({path,summary});
    }
  }
  return {window:{from,through},counts:{newSummaries:plan.length,completedWithoutAccuracy:plan.filter(r=>r.summary.status==='completed'&&!Object.hasOwn(r.summary,'accuracy')).length,days,skipped},plan};
}
if(require.main===module){
  try{
    const [file,through=currentTaipeiDay(),...rest]=process.argv.slice(2);
    if(!file || file.startsWith('-') || rest.length) throw Error('用法：node tools/class-summary-preview.cjs <本機核准匯出的檔案> [台灣日期 YYYY-MM-DD]');
    const bytes=fs.readFileSync(file), result=prepareClassSummaryPreview(JSON.parse(bytes),through);
    // Only output counts and an input fingerprint. Never print names, IDs, document paths or source records.
    console.log(JSON.stringify({mode:'read-only-preview',inputSha256:createHash('sha256').update(bytes).digest('hex'),window:result.window,counts:result.counts},null,2));
  }catch(e){
    console.error(e instanceof SyntaxError?'輸入不是有效 JSON。':e.code?'無法讀取選定的本機檔案。':e.message);
    process.exitCode=1;
  }
}
module.exports={prepareClassSummaryPreview,currentTaipeiDay};
