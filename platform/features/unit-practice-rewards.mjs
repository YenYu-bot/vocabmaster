// 國高中每課自主獎勵，只認完整一輪本課活動，非正式可信批改。
// 超過錯字明細契約上限（50字）時，保留一般練習，暫不開整課獎勵。
import { unitEligible, unitActivity, UNIT_ACTIVITIES, unitTaskQuestions } from './unit-task-activities.mjs';
import { unitLessonId } from './contract/lesson-identity.mjs';
import { unitIds } from './course-select.mjs';
export const unitRewardRule = '完成本課完整一輪自主練習，首次答對率達標';
export function unitPracticeActivities(unit, words){
  const ids=unit?unitIds(unit):[];
  if(!ids.length||ids.length>50)return [];
  return UNIT_ACTIVITIES.filter(a=>unitEligible(a.id,ids,words).length===ids.length).map(a=>({...a,count:ids.length}));
}
export async function unitPracticeEvidence(a,{studentId,classId,courseId,unit,words}){
  if(!a||!unit||a.studentId!==studentId||a.classId!==classId||a.courseId!==courseId||
    !Array.isArray(a.unitIds)||a.unitIds.length!==1||a.unitIds[0]!==unit.id||a.lessonId!==await unitLessonId(courseId,unit.id))return false;
  const ids=unitIds(unit), activity=unitPracticeActivities(unit,words).find(x=>x.id===a.activityId);
  if(!activity||!unitActivity(a.activityId)||a.questionCount!==activity.count||
    !Number.isInteger(a.firstTryRate)||a.firstTryRate<0||a.firstTryRate>100||
    !Array.isArray(a.wrongIds)||new Set(a.wrongIds).size!==a.wrongIds.length)return false;
  const qs=unitTaskQuestions({wordIds:ids,activities:[{id:activity.id,count:activity.count}]},words);
  if(qs.length!==activity.count)return false;
  const possible=new Set(qs.map(q=>q.wordId));
  return a.wrongIds.every(id=>possible.has(id))&&Math.round((qs.length-a.wrongIds.length)/qs.length*100)===a.firstTryRate;
}
