// 原版未見句子只在對應課堂的獨立練習出現，不混入一般讀句子或單字字庫。
import { TRANSFER_SENTENCES } from '../data/phonics/transfer-sentences.mjs';
import { shuffle } from '../core/dom.mjs';
export function transferSentences(L){
 if(!L?.set||!L.data?.notMigrated?.some(([x])=>x==='句子新字遷移'))return [];
 return TRANSFER_SENTENCES[L.n]||[];
}
export function transferRound(L,rand=Math.random){return shuffle(transferSentences(L),rand);}
