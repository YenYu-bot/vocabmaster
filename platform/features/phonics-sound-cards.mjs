// 聲音提示卡只有原教案文字與本堂已分派例字。未核定的獨立字母音不能播放或計分。
import { SOUND_CARDS } from '../data/phonics/sound-cards.mjs';
import { phonicsWordId } from '../data/phonics-lessons.mjs';
const AMBIGUOUS=new Set(['a','i','the','use','desert','wind','read','live','lead','bow','row','close','minute','present','record','tear','wound','bass','does','house','dove','object','project','refuse','content','address','learned','sow','sewer','contract','conduct','produce','polish','entrance','invalid','resume','moped']);
export const canDemonstrateWord=word=>typeof word==='string'&&/^[A-Za-z]{2,}$/.test(word)&&!AMBIGUOUS.has(word.toLowerCase());
export function soundCardsOf(L,words){
 if(!L?.set||!L.data?.notMigrated?.some(([x])=>x.startsWith('聲音卡')))return [];
 const visible=new Set(L.set.all||[]),byId=new Map(words.map(w=>[w.id,w]));
 return (SOUND_CARDS[L.n]||[]).map(card=>({...card,examples:card.examples.map(en=>{
   const id=phonicsWordId(en),w=byId.get(id);
   return visible.has(id)&&w&&w.en===en?{id,en,zh:w.zh,canSpeak:canDemonstrateWord(en)}:null;
 }).filter(Boolean)}));
}
