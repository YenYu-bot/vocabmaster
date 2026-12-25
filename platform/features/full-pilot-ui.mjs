// 12 課畫面只呈現已接實際題型。已接共同核心站、合規換音列車與拼法分類站；長母音修補站已接真實短長字配對。
import { FAST_PHONICS_WORD_LISTS } from '../data/fast-phonics-catalog.mjs';
import { phonicsWordId } from '../data/phonics-lessons.mjs';
import { vowelPairs } from './pilot-vowel-repair.mjs';
import { ASSIGNED_ACTIVITIES, changePairs } from './assigned-activities.mjs';
export const idsFor = unit => unit?.groups?.flatMap(g=>g.wordIds)||[];
export function validPilotUnit(unit, words) {
  const source=FAST_PHONICS_WORD_LISTS[Number(unit?.id?.slice(2))-1];
  if(!source||JSON.stringify(source.map(phonicsWordId))!==JSON.stringify(idsFor(unit)))return false;
  return source.every(en=>{const w=words.find(w=>w.id===phonicsWordId(en));return w?.en===en&&!!w.zh?.trim()&&!!unit.pilotWordRules?.[w.id];});
}
export const unitTitle = unit => unit?.name || '教材暫不可用';
export function pilotActivities(unit, full) {
  if(!full) return ASSIGNED_ACTIVITIES.filter(a=>!['pattern-sort','vowel-repair','context-cloze','spelling-repair'].includes(a.id));
  if(!unit) return [];
  const unsafeAudio=Object.values(unit.pilotWordRules||{}).some(r=>r.sound);
  return ASSIGNED_ACTIVITIES.filter(a=>!['change','pattern-sort','vowel-repair','context-cloze','spelling-repair'].includes(a.id)||(unit.plannedActivities?.includes(a.id)&&(a.id!=='change'||changePairs(idsFor(unit)).length)&&(a.id!=='vowel-repair'||vowelPairs(unit.id,idsFor(unit)).length)))
    .filter(a=>!unsafeAudio||!['listen','dictation','change'].includes(a.id))
    .sort((a,b)=>(unit.plannedActivities||[]).indexOf(a.id)-(unit.plannedActivities||[]).indexOf(b.id))
    .map(a=>a.id==='build'?{...a,name:'拼字組裝',description:'依中文和拼法提示，排列正確字母組合。'}:a);
}
export const practiceCount=(unit,activityId)=>activityId==='vowel-repair'?vowelPairs(unit.id,idsFor(unit)).length*2:16;
export const practiceLink=(full,unit,activity='')=>'#assigned-practice'+(full&&unit?'-'+unit.id:'')+(activity?'-'+activity:'');
// 只保留連續字母組合（不是口語音節，也不宣稱所有組合是單一音）。
export function letterTiles(word) {
  return String(word).match(/ch|sh|th|wh|ph|ck|ng|qu|ee|ea|oo|ow|ou|oi|oy|ai|ay|ar|or|ir|ur|er|[a-z]/gi)||[];
}
