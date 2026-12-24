// 句子屬於原課本堂，不把句子中的功能字或其他字額外加入單字庫。
// 例句朗讀只做示範，不聲稱判定學生朗讀。
import { SENTENCES,SIGHT_FROM } from '../data/phonics/sentences.mjs';
const AMBIGUOUS=new Set(['a','the','read','wind','bow','record','lead','row','close','minute','live','present','use','desert','tear','wound','bass','does','object','project','refuse','dove','content','address','learned','sow','sewer']);
const key=value=>String(value||'').toLowerCase().replace(/’/g,"'");
export function lessonSentences(L){
 if(!L?.set||!L.data?.notMigrated?.some(([x])=>x==='讀句子'))return [];
 return SENTENCES[L.n]||[];
}
export function sentenceParts(sentence,L,words){
 const visible=new Set(L?.set?.all||[]);
 const targets=new Set(words.filter(w=>visible.has(w.id)).map(w=>key(w.en)));
 const pieces=String(sentence).split(/([A-Za-z]+(?:['’][A-Za-z]+)*)/g);
 return pieces.filter(Boolean).map(text=>{
  const word=/^[A-Za-z]+(?:['’][A-Za-z]+)*$/.test(text),en=key(text);
  return {text,word,target:word&&targets.has(en),sight:word&&Object.hasOwn(SIGHT_FROM,en)&&SIGHT_FROM[en]<=L.n};
 });
}
export const sentencePlayback=(word,sentence)=>AMBIGUOUS.has(key(word))||String(word).length===1?sentence:word;
