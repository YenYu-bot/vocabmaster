// 原課第1～8堂的大小寫連連看、第7堂易混字母。字形辨識，不是字母音測驗。
import { GLYPHS } from './phonics-writing.mjs';
import { shuffle } from '../core/dom.mjs';
export const CONFUSIONS=Object.freeze([
 {letters:['b','d'],tip:'b 的圓肚朝右，d 的圓肚朝左；兩個都有高高的直線。'},
 {letters:['p','q'],tip:'p 的圓肚朝右，q 的圓肚朝左；兩個都有往下的長尾巴。'},
 {letters:['m','n'],tip:'m 有兩座小山，n 只有一座。'},
 {letters:['g','j'],tip:'g 有圓圓的字身，j 有一個點；兩個都有往下的尾巴。'}
]);
export function caseLetters(L){
 if(!L?.set||L.n<1||L.n>8||L.data?.kind!=='letters')return [];
 return [...new Set([...(L.data.skills?.name?.letters||'')])].filter(c=>GLYPHS[c]&&GLYPHS[c.toUpperCase()]);
}
export function confusionLetters(L){
 return L?.set&&L.n===7&&L.data?.notMigrated?.some(([v])=>v.startsWith('易混字母'))?CONFUSIONS:[];
}
export function letterShapeQuestions(L,mode,rand=Math.random){
 const groups=mode==='confuse'?confusionLetters(L):[],letters=mode==='confuse'?groups.flatMap(g=>g.letters):mode==='case'?caseLetters(L):[];
 if(letters.length<2)return [];
 return shuffle(letters,rand).map(letter=>{
  // 易混題固定包含真正易混的夥伴；一般配對從該堂字母抽不同選項。
  const pair=groups.find(g=>g.letters.includes(letter));
  const other=pair?.letters.find(c=>c!==letter);
  return {letter,uppercase:letter.toUpperCase(),options:shuffle([letter,...(other?[other]:[]),...shuffle(letters.filter(x=>x!==letter&&x!==other),rand).slice(0,other?2:3)],rand),tip:pair?.tip||''};
 });
}
