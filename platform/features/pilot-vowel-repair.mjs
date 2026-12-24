// 短字只用真實拼法與常用義作對照，不寫入課本／獎勵字表。
// 每個原書長字兩題（短、長各一次），固定亂序；不可用重複題灌點。活動 ID 不改既有答案。
import { phonicsWordId } from '../data/phonics-lessons.mjs';
const pairs=Object.freeze({
  FP5:[['cap','帽子（有帽舌）','cape','披風'],['can','罐頭；罐子','cane','手杖'],['tap','輕敲','tape','膠帶']],
  FP6:[['bit','一小塊；一點','bite','咬'],['hid','hide 的過去式（躲藏了）','hide','躲藏'],['kit','一套工具','kite','風箏'],['rid','去除','ride','騎乘'],['pip','果核（英式用法）','pipe','管子']],
  FP7:[['con','騙局（口語名詞）','cone','圓錐體'],['hop','單腳跳；跳躍','hope','希望'],['not','不','note','筆記；便條'],['slop','把液體濺出（動詞）','slope','斜坡']]
});
export function vowelPairs(unitId, wordIds){
  const ids=new Set(wordIds||[]);
  return (pairs[unitId]||[]).map(([short,shortZh,long,longZh])=>({short,shortZh,long,longZh,wordId:phonicsWordId(long)})).filter(p=>ids.has(p.wordId));
}
const hash=s=>[...s].reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619)>>>0,2166136261);
export function vowelRepairQuestions(unitId,wordIds,count){
  const eligible=vowelPairs(unitId,wordIds);
  if(!Number.isInteger(count)||count<2||count%2||count>eligible.length*2)
    throw new Error('短長母音對照需要每組2題；本次共有 '+eligible.length+' 組，請調整字數或題數。');
  const qs=eligible.slice(0,count/2).flatMap(p=>[false,true].map(long=>{
    const {short,shortZh,long:longWord,longZh,wordId}=p;
    return {activityId:'vowel-repair',wordId,repair:{short,shortZh,long:longWord,longZh,answer:long?longWord:short,meaning:long?longZh:shortZh}};
  }));
  // 固定亂序，由題目內容固定排列。沒有可靠錄音時不計正式成績。
  return qs.sort((a,b)=>hash(unitId+'|'+wordIds.join(',')+'|'+a.repair.answer)-hash(unitId+'|'+wordIds.join(',')+'|'+b.repair.answer));
}
