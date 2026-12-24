// 用原書字表辨認「拼法」，不把相同字母組合宣稱為同一個音素。
// 題目只涵蓋標定詞，選項以同課分組為主；U10 以字首／字尾提示消除重疊。
import { phonicsWordId } from '../data/phonics-lessons.mjs';
const groups=(pairs)=>pairs.map(([label,words])=>({label,ids:words.split(' ').map(phonicsWordId)}));
const tables=Object.freeze({
  FP3:groups([['短 e','bed hen pen pet red wet leg peg'],['短 o','cop dog hot log not top box fox']]),
  FP8:groups([['u_e（不含 -ure）','cube cute dune fuse June mule mute rule tube use duke huge tune'],['-ure 結尾','cure pure sure']]),
  FP9:groups([['bl','black blue'],['br','brown brush'],['cl','clap clock'],['cr','crab crown'],['pl','plant plate'],['pr','prince princess'],['fl','flag flute'],['fr','friend frog']]),
  FP11:groups([['ee／ea','bee leaf seal tree'],['oo','book cook moon spoon'],['ow／ou','cow house mouse now'],['oi／oy','boil boy coin toy']]),
  FP12:groups([['ar','farm hard car star'],['or','corn horse'],['ir／ur','bird girl hurt nurse'],['air','hair pair'],['er','afternoon desert ruler under']])
});
const opening=groups([['ch','chicken'],['dr','drink'],['sh','ship'],['sn','snake snow'],['sw','swan swim'],['th','thank'],['wh','whale white']]);
const ending=groups([['ch','lunch'],['nk','pink'],['ng','ring sing'],['sh','wash']]);
const labelOrder=(options,answer,index)=>{
  const others=options.filter(x=>x!==answer), first=index%Math.max(1,others.length);
  const shortlist=[answer,...others.slice(first).concat(others.slice(0,first)).slice(0,3)];
  const n=index%shortlist.length;return shortlist.slice(n).concat(shortlist.slice(0,n));
};
const lookup=(bins,id)=>bins.find(b=>b.ids.includes(id))?.label;
export function patternSortQuestion(unitId,wordId,index=0){
  let bins=tables[unitId],answer,prompt='把這張單字卡送進正確的拼法區。',explain='';
  if(unitId==='FP10'){
    if(wordId==='w-ph-three'){
      answer='thr';bins=[{label:'thr'},{label:'shr'},{label:'str'},{label:'scr'}];prompt='找出單字開頭完整的三字母組合。';
    }else if(lookup(opening,wordId)){bins=opening;answer=lookup(bins,wordId);prompt='找出單字開頭的兩字母組合。';}
    else if(lookup(ending,wordId)){bins=ending;answer=lookup(bins,wordId);prompt='找出單字結尾的兩字母組合。';}
    else return null;
  }else{
    if(!bins)return null;
    answer=lookup(bins,wordId);
    if(unitId==='FP8')prompt='依字尾拼法分類：-ure 另外放，不比較不同口音。';
    if(unitId==='FP9')prompt='觀察單字開頭的兩個子音，送到相同組合的區域。';
    if(unitId==='FP11'){prompt='依字母組合分類，不是依聽到的音分類。';if(answer==='oo')explain='book、cook 的 oo 常讀 /ʊ/；moon、spoon 的 oo 常讀 /uː/。拼法相同，聲音可能不同。';}
    if(unitId==='FP12')prompt='找含 r 的母音拼字組合；air 是完整一組，不拆成 ir。本題不比較讀音。';
  }
  if(!answer)return null;
  const options=labelOrder(bins.map(b=>b.label),answer,index);
  return {prompt,answer,options,explain:explain||'這張字卡的拼法是：'+answer+'。'};
}
