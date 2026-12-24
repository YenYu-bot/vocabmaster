// 12 課合成試跑：證據結構檢查，不等於可信伺服器批改。
// 依完整活動實際固定題目判斷題數、錯字範圍和可成真的首答率；不以版本或 attemptId 另給資格。
import { idsFor, pilotActivities, practiceCount } from './full-pilot-ui.mjs';
import { assignedQuestions } from './assigned-activities.mjs';
export const fullPilotRewardRule=unit=>'完成 '+unit.id.replace(/^FP/,'Unit ')+' 一輪自主練習（依活動題數），首次答對率達標';
export function fullPilotPracticeEvidence(a,{studentId,classId,courseId,unit}){
  if(!a||!unit||a.studentId!==studentId||a.classId!==classId||a.courseId!==courseId||a.lessonId!==unit.id||!Array.isArray(a.unitIds)||a.unitIds.length!==1||a.unitIds[0]!==unit.id)return false;
  if(!pilotActivities(unit,true).some(x=>x.id===a.activityId))return false;
  const count=practiceCount(unit,a.activityId);
  if(!count||a.questionCount!==count||!Number.isInteger(a.firstTryRate)||a.firstTryRate<0||a.firstTryRate>100||!Array.isArray(a.wrongIds)||new Set(a.wrongIds).size!==a.wrongIds.length)return false;
  const correct=Array.from({length:count+1},(_,n)=>Math.round(n/count*100)).indexOf(a.firstTryRate);
  if(correct<0)return false;
  let qs;
  try{qs=assignedQuestions({scope:{courseId,unitIds:[unit.id]},wordIds:idsFor(unit),activities:[{id:a.activityId,count}]});}catch{return false;}
  const freq=new Map();for(const q of qs)freq.set(q.wordId,(freq.get(q.wordId)||0)+1);
  const wrongCount=count-correct;
  // 單一錯字可能在換音／配對中重複出題；總錯數必須落在所列錯字的出題次數範圍，不能憑空捏造範圍。
  return a.wrongIds.every(id=>freq.has(id))&&a.wrongIds.length<=wrongCount
    &&wrongCount<=a.wrongIds.reduce((sum,id)=>sum+freq.get(id),0);
}
