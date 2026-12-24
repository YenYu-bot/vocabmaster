// 通用課本任務的五站規格，與國小 Fast Phonics 的題型分開。
// 不以活動題數湊重複題，不用未指派的單字或不完整例句補題。
import { dailyWords, addDays, validDate } from './contract/tasks.mjs';
import { meaningChoices, spellingKey, glossKey } from '../core/words.mjs';
import { contextCloze } from './context-cloze.mjs';
export const UNIT_ACTIVITIES = Object.freeze([
  {id:'unit-meaning',type:'mc',name:'英文找意思'},
  {id:'unit-listen',type:'listen',name:'聽音選意思'},
  {id:'unit-blocks',type:'blocks',name:'拼字積木'},
  {id:'unit-dictation',type:'type',name:'聽寫挑戰'},
  {id:'unit-context',type:'context',name:'語境填詞'}
]);
export const unitActivity = id => UNIT_ACTIVITIES.find(x=>x.id===id);
const defined = w => !!w && !!spellingKey(w.en) && !!glossKey(w.zh) && !String(w.en).includes('/');
const wordList = (ids,words) => {
  const map=new Map(words.map(w=>[w.id,w]));
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)return [];
  const pool=ids.map(id=>map.get(id));
  return pool.every(defined)?pool:[];
};
// 聽辨與選意思至少要有兩個可區分的選項。其他站按教材原字；無法切塊由共用元件降級拼寫。
export function unitEligible(activityId, wordIds, words) {
  const pool=wordList(wordIds,words);
  if(!unitActivity(activityId))return [];
  if(activityId==='unit-context')return pool.filter(contextCloze).map(w=>w.id);
  if(['unit-meaning','unit-listen'].includes(activityId))return pool.filter(w=>meaningChoices(w,pool,()=>0.5).length>=2).map(w=>w.id);
  return pool.map(w=>w.id);
}
export function unitTaskQuestions(spec,words) {
  if(!spec?.activities?.length||!Array.isArray(spec.wordIds)||!wordList(spec.wordIds,words).length)return [];
  const seen=new Set(), questions=[];
  for(const a of spec.activities){
    const activity=unitActivity(a.id), ids=unitEligible(a.id,spec.wordIds,words);
    if(!activity||seen.has(a.id)||!Number.isInteger(a.count)||a.count<1||a.count>ids.length)return [];
    seen.add(a.id);
    questions.push(...ids.slice(0,a.count).map(wordId=>({activityId:a.id,wordId,type:activity.type})));
  }
  return questions;
}
// 派發前驗完整期間，而非只查首日日字表。日期界限維持現有試跑14天。
export function unitTaskProblems(task,wordIds,words) {
  if(!task?.scope||task.scope.type!=='unit'||task.scope.unitIds?.length!==1)return ['請選一本課本的一個單元'];
  if(!validDate(task.startDate)||!validDate(task.dueDate)||task.dueDate<task.startDate||!['once','daily'].includes(task.repeat)||Date.parse(task.dueDate)-Date.parse(task.startDate)>13*86400000)return ['試跑任務期間最多14日'];
  if(!Number.isInteger(task.dailyCount)||task.dailyCount<1||task.dailyCount>30)return ['每日單字數需為1～30'];
  if(!wordList(wordIds,words).length)return ['教材有缺漏、斜線不明拼法或重複單字編號，請先確認'];
  if(!task.activities?.length)return ['請至少選一種活動'];
  const days=[task.startDate];
  if(task.repeat==='daily') for(let d=addDays(task.startDate,1);d<=task.dueDate;d=addDays(d,1))days.push(d);
  for(let n=0;n<days.length;n++){
    const ids=dailyWords(wordIds,task.dailyCount,n), q=unitTaskQuestions({wordIds:ids,activities:task.activities},words);
    if(!q.length)return [`第 ${n+1} 天（${days[n]}）單字或合適題數不足；請調整活動、題數或每日字數`];
  }
  return [];
}
