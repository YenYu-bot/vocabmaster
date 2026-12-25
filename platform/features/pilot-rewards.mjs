// Unit 1 自主練習的單一穩定條件；不把版本碼或每次作答 ID 當成新的獎勵資格。
import { fullPilotRewardRule } from './full-pilot-rewards.mjs';
import { FAST_PHONICS_UNIT1_WORD_IDS } from '../data/fast-phonics-pilot.mjs';
export const PILOT_REWARD_CONDITION='unit-complete';
export const PILOT_REWARD_RULE='完成 Unit 1 自主練習 16 題，首次答對率達標';
export function pilotRewardSetting({enabled,cap,points,minAccuracy},unit=null) {
  if(typeof enabled!=='boolean'||!Number.isInteger(cap)||cap<0||cap>1000||!Number.isInteger(points)||points<0||points>cap||!Number.isInteger(minAccuracy)||minAccuracy<0||minAccuracy>100)throw new Error('上限須為 0–1000 點，獎勵不得超過上限，答對率須為 0–100。');
  if(enabled && points===0)throw new Error('啟用獎勵時，請設定大於零的點數。');
  return {enabled,cap,conditions:{[PILOT_REWARD_CONDITION]:{points,minAccuracy,rule:unit?fullPilotRewardRule(unit):PILOT_REWARD_RULE}}};
}
export function pilotPracticeEvidence(a,{studentId,classId,courseId,unitId}) {
  const counts=Array.from({length:17},(_,correct)=>Math.round(correct*100/16));
  const correct=counts.indexOf(a?.firstTryRate);
  return correct>=0 && Array.isArray(a.wrongIds) && new Set(a.wrongIds).size===a.wrongIds.length && a.wrongIds.length<=16-correct && (correct===16||a.wrongIds.length>0) && a.wrongIds.every(id=>FAST_PHONICS_UNIT1_WORD_IDS.includes(id)) && !!a&&a.studentId===studentId&&a.classId===classId&&a.courseId===courseId&&a.lessonId===unitId&&Array.isArray(a.unitIds)&&a.unitIds.length===1&&a.unitIds[0]===unitId&&['meaning','listen','build','dictation','change'].includes(a.activityId)&&a.questionCount===16&&Number.isInteger(a.firstTryRate)&&a.firstTryRate>=0&&a.firstTryRate<=100;
}
