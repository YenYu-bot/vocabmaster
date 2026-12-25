// 班級學習計畫沿用舊 VocabMaster 欄位；合成試跑的調整在下一個台灣日生效，避免重排已開始的今日任務。
import { dayShift, PLAN_LIMITS } from '../../modules/daily-task.js';
export const QUIZ_COUNTS = Object.freeze([0,10,15,20,30,40,50]);
const limits = (v,[lo,hi]) => Number.isInteger(v)&&v>=lo&&v<=hi;
export function classSettingsProblem(p) {
  if (!p || typeof p !== 'object') return '沒有設定內容';
  const keys=['newWordsPerDay','planTotal','planGrad','planSpots','quizCount','upgradeCompletion','upgradeAccuracy'];
  if(Object.keys(p).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(p,k)))return '設定欄位不完整或不受支援';
  if(!limits(p.newWordsPerDay,[1,30]))return '每日新字數請填 1～30 的整數';
  if(p.planTotal!==null&&!limits(p.planTotal,PLAN_LIMITS.total))return '每日總字數請填 10～60 的整數，或依學部';
  if(!['standard','strict'].includes(p.planGrad))return '請選畢業標準';
  if(p.planSpots!==null&&!limits(p.planSpots,PLAN_LIMITS.spots))return '每天抽查請填 0～5 的整數，或依學部';
  if(!QUIZ_COUNTS.includes(p.quizCount))return '每日測驗題數不受支援';
  if(!limits(p.upgradeCompletion,[0,100])||!limits(p.upgradeAccuracy,[0,100]))return '升級門檻請填 0～100 的整數';
  return '';
}
export function effectiveClassSettings(seed, record, date) {
  return {...seed,...(record?.current||{}),...(record?.pending?.effectiveDate<=date?record.pending.settings:{})};
}
export function classSettingsState(seed, record, date) {
  return {current:effectiveClassSettings(seed,record,date),pending:record?.pending?.effectiveDate>date?record.pending:null,revision:record?.revision||0};
}
export function nextClassSettings(seed, record, patch, date) {
  const state=classSettingsState(seed,record,date);
  const next={...state.current,...state.pending?.settings,...patch,
    planNewMax:patch.newWordsPerDay,dailyLimit:patch.newWordsPerDay};
  return {current:state.current,pending:{effectiveDate:dayShift(date,1),settings:next},revision:state.revision+1};
}
