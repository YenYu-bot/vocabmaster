// 指派任務活動。
import { contextQuestion } from "./pilot-context.mjs";
import { vowelRepairQuestions } from "./pilot-vowel-repair.mjs";
import { patternSortQuestion } from "./pilot-pattern-sort.mjs";
//只有整字語音，不模擬未授權的孤立字母音。
export const ASSIGNED_ACTIVITIES = Object.freeze([
  {id:'meaning',name:'英文找意思',description:'看英文，選對中文意思。'},
  {id:'listen',name:'聽音找單字',description:'聽完整單字，再選正確拼法。'},
  {id:'build',name:'三音拼字積木',description:'依中文意思與發音，排列三個字母。'},
  {id:'dictation',name:'聽寫挑戰',description:'聽完整單字，自己輸入拼法。'},
  {id:'change',name:'換音列車',description:'從既有單字出發，聽目標字，找出改變的一個音。'},
  {id:'pattern-sort',name:'拼法分類站',description:'觀察字母組合，把單字送到正確的拼法區，不把拼法當成音素。'},
  {id:'vowel-repair',name:'長母音修補站',description:'比較真實短字與長字，聽整字並依意思辨認正確拼法。每組2題。'},
  {id:'context-cloze',name:'情境填字站',description:'看完整英文語境與中文提示，填進符合意思的原書單字。'},
  {id:'spelling-repair',name:'拼字修復站',description:'依語境將草稿改為正確單字；不是只猜一個字母。'}
]);
export const activityName = id => ASSIGNED_ACTIVITIES.find(a=>a.id===id)?.name || id;
// 只從該日必學 CVC 字中找相差一個字母的配對，不引入尚未學過的目標字。
export function changePairs(wordIds) {
  const words=wordIds.map(id=>({id,en:id.replace(/^w-ph-/,'')}));
  return words.flatMap(from=>words.filter(to=>from.id!==to.id && from.en[1]===to.en[1] && /^[bcdfghjklmnprstvwyz][aiu][bcdfghjklmnprstvwyz]$/.test(from.en)&&/^[bcdfghjklmnprstvwyz][aiu][bcdfghjklmnprstvwyz]$/.test(to.en)&&[...from.en].filter((c,i)=>c!==to.en[i]).length===1).map(to=>({fromId:from.id,wordId:to.id})));
}
// 依凍結活動及每日字表生成固定順序，數量較多時循環，從不加入課外新字。
export function assignedQuestions(spec) {
  if (!spec?.wordIds?.length || !spec.activities?.length) return [];
  return spec.activities.flatMap((a,j)=>{
    if (!ASSIGNED_ACTIVITIES.some(x=>x.id===a.id)) throw new Error('這個活動還未支援，請老師調整未開始的任務。');
    if(a.id==='vowel-repair')return vowelRepairQuestions(spec.scope?.unitIds?.[0],spec.wordIds,a.count);
    if(a.id==='change'){
      const pairs=changePairs(spec.wordIds);
      if(!pairs.length)throw new Error('這日沒有適合換音的字組，請老師確認原任務。');
      return Array.from({length:a.count},(_,i)=>({activityId:a.id,...pairs[i%pairs.length]}));
    }
    return Array.from({length:a.count},(_,i)=>{
      const wordId=spec.wordIds[(i+j)%spec.wordIds.length];
      if(['context-cloze','spelling-repair'].includes(a.id)){
        const context=contextQuestion(spec.scope?.unitIds?.[0],wordId,spec.wordIds,i);
        if(!context)throw new Error('這個字沒有核定的文字語境，請老師確認原任務。');
        return {activityId:a.id,wordId,context};
      }
      if(a.id==='pattern-sort'){
        const pattern=patternSortQuestion(spec.scope?.unitIds?.[0],wordId,i);
        if(!pattern)throw new Error('這個字沒有核定的拼法分類，請老師確認原任務。');
        return {activityId:a.id,wordId,pattern};
      }
      return {activityId:a.id,wordId};
    });
  });
}
export const progressLabel = row => row.status==='done' ? (row.progress?.passed===false ? '已作答／未達標' : '已完成') : row.status==='needsCorrection' ? '待訂正' : row.status==='overdue' ? '逾期未完成' : row.status==='inProgress' ? '進行中' : '尚未開始';
export function assignedResult(questions,answers,activities) {
  if (!questions.length || answers.length!==questions.length || !answers.every((a,i)=>a.wordId===questions[i].wordId&&a.activityId===questions[i].activityId&&typeof a.ok==='boolean')) throw new Error('作答還沒完成。');
  const correct=answers.filter(a=>a.ok).length;
  return {type:'complete',firstTryRate:Math.round(correct/questions.length*100),wrongIds:[...new Set(answers.filter(a=>!a.ok).map(a=>a.wordId))],completedActivities:activities.map(a=>({id:a.id,count:a.count}))};
}
