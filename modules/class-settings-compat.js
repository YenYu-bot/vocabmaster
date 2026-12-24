// 以同一份舊 vm_class_settings 文件保存新版次日計畫；不覆寫原有欄位。
export const PLATFORM_PLAN='platformPlan';
export const MANAGED_PLAN_KEYS=Object.freeze(['newWordsPerDay','planNewMax','dailyLimit','planTotal','planGrad','planSpots','quizCount','upgradeCompletion','upgradeAccuracy']);
export const LEGACY_PLAN_MESSAGE='這班已使用新版學習計畫。請由新版設定調整，舊版不會覆蓋已排定的內容。';
const has=(d,k)=>Object.prototype.hasOwnProperty.call(d||{},k);
const map=d=>!!d&&typeof d==='object'&&!Array.isArray(d);
export function pickManagedPlan(d){return Object.fromEntries(MANAGED_PLAN_KEYS.filter(k=>has(d,k)&&d[k]!==undefined).map(k=>[k,d[k]]));}
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const validMap=d=>map(d)&&Object.keys(d).every(k=>MANAGED_PLAN_KEYS.includes(k));
const integer=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
const validPending=d=>validMap(d)&&MANAGED_PLAN_KEYS.every(k=>has(d,k))&&integer(d.newWordsPerDay,1,30)&&d.planNewMax===d.newWordsPerDay&&d.dailyLimit===d.newWordsPerDay
  &&(d.planTotal===null||integer(d.planTotal,10,60))&&['standard','strict'].includes(d.planGrad)&&(d.planSpots===null||integer(d.planSpots,0,5))
  &&[0,10,15,20,30,40,50].includes(d.quizCount)&&integer(d.upgradeCompletion,0,100)&&integer(d.upgradeAccuracy,0,100);
export function splitClassPlan(raw={}){
  const {[PLATFORM_PLAN]:record,...base}=raw||{};
  if(!has(raw,PLATFORM_PLAN))return {base,record:{}};
  if(!map(record)||!Number.isSafeInteger(record.revision)||record.revision<1||!validMap(record.current)||!map(record.pending)||!validDate(record.pending.effectiveDate)||!validPending(record.pending.settings))throw Object.assign(Error('新版班級設定不完整，請主管確認。'),{code:'invalid-platform-plan'});
  return {base,record};
}
export function effectiveLegacyClassSettings(raw,date){
  const {base,record}=splitClassPlan(raw);
  return {...base,...record.current,...(record.pending?.effectiveDate<=date?record.pending.settings:{})};
}
// Old screens can still change their ordinary settings until a new plan is created.
// Recheck in a transaction to reject a draft opened before the newer plan was saved.
export async function legacyClassSettingsWrite({fs,db,ref,data,current=()=>true}){
  return fs.runTransaction(db,async t=>{
    if(!current())throw Error('帳號已切換');
    const snap=await t.get(ref),raw=snap.exists()?snap.data():{};
    if(has(raw,PLATFORM_PLAN)||has(data,PLATFORM_PLAN))throw Object.assign(Error(LEGACY_PLAN_MESSAGE),{code:'legacy-class-plan'});
    if(!current())throw Error('帳號已切換');
    t.set(ref,data,{merge:true});
  });
}
