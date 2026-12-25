// 輔助書寫：沿用原自然拼讀 40 堂中實際有寫字板的課，使用該班可見的原課字。
// 全部為不計分的描寫或記憶練習；沒有筆順辨識、語音驗證或雲端紀錄。
import { phonicsWordId } from '../data/phonics-lessons.mjs';

// 自編四線格手寫字形：大寫 14–62，小寫字身 38–62，下伸 86。
// 不使用系統字型（避免 a/g 變成印刷雙層字形），亦非筆順動畫。
export const GLYPHS=Object.freeze({
 A:'M5 62 L22 14 L39 62 M11 46 H33',B:'M8 62 V14 H23 Q38 14 38 26 Q38 38 22 38 H8 M22 38 Q40 38 40 50 Q40 62 22 62 H8',C:'M39 21 Q29 13 21 14 Q5 14 5 38 Q5 62 21 62 Q31 62 39 55',
 D:'M8 62 V14 H19 Q40 14 40 38 Q40 62 19 62 Z',E:'M38 14 H8 V62 H38 M8 38 H32',F:'M38 14 H8 V62 M8 38 H31',G:'M39 21 Q29 14 21 14 Q5 14 5 38 Q5 62 21 62 Q34 62 39 55 V39 H25',
 H:'M8 14 V62 M38 14 V62 M8 38 H38',I:'M10 14 H36 M23 14 V62 M10 62 H36',J:'M9 14 H38 V47 Q38 62 23 62 Q8 62 8 48',K:'M8 14 V62 M38 14 L8 40 L39 62',L:'M8 14 V62 H38',
 M:'M5 62 V14 L22 39 L39 14 V62',N:'M8 62 V14 L38 62 V14',O:'M22 14 C0 14 0 62 22 62 C44 62 44 14 22 14 Z',P:'M8 62 V14 H22 Q40 14 40 29 Q40 43 22 43 H8',
 Q:'M22 14 C0 14 0 62 22 62 C44 62 44 14 22 14 Z M27 48 L42 67',R:'M8 62 V14 H22 Q40 14 40 29 Q40 41 22 41 H8 M22 41 L41 62',
 S:'M38 21 Q30 14 22 14 Q6 14 6 26 Q6 35 22 38 Q39 41 39 50 Q39 62 22 62 Q11 62 5 54',T:'M4 14 H42 M23 14 V62',U:'M7 14 V45 Q7 62 23 62 Q39 62 39 45 V14',V:'M4 14 L23 62 L42 14',
 W:'M3 14 L12 62 L23 33 L34 62 L43 14',X:'M5 14 L40 62 M40 14 L5 62',Y:'M5 14 L23 39 L41 14 M23 39 V62',Z:'M5 14 H40 L5 62 H40',
 a:'M35 38 V62 M35 50 Q35 38 21 38 Q7 38 7 50 Q7 62 21 62 Q35 62 35 50',b:'M9 14 V62 M9 50 Q9 38 23 38 Q37 38 37 50 Q37 62 23 62 Q9 62 9 50',
 c:'M34 42 Q28 38 21 38 Q7 38 7 50 Q7 62 21 62 Q28 62 34 58',d:'M35 14 V62 M35 50 Q35 38 21 38 Q7 38 7 50 Q7 62 21 62 Q35 62 35 50',e:'M8 49 H35 Q35 38 21 38 Q7 38 7 50 Q7 62 22 62 Q30 62 35 57',
 f:'M34 18 Q29 14 23 14 Q15 14 15 27 V62 M7 38 H33',g:'M35 38 V73 Q35 86 22 86 Q13 86 8 80 M35 50 Q35 38 21 38 Q7 38 7 50 Q7 62 21 62 Q35 62 35 50',
 h:'M9 14 V62 M9 48 Q9 38 23 38 Q35 38 35 49 V62',i:'M23 38 V62 M23 27 h.1',j:'M27 38 V73 Q27 86 16 86 Q10 86 6 81 M27 27 h.1',
 k:'M9 14 V62 M35 38 L9 52 L37 62',l:'M22 14 V62',m:'M5 38 V62 M5 47 Q5 38 15 38 Q24 38 24 47 V62 M24 47 Q24 38 34 38 Q43 38 43 47 V62',
 n:'M9 38 V62 M9 48 Q9 38 23 38 Q35 38 35 49 V62',o:'M22 38 C3 38 3 62 22 62 C41 62 41 38 22 38 Z',
 p:'M9 38 V86 M9 50 Q9 38 23 38 Q37 38 37 50 Q37 62 23 62 Q9 62 9 50',q:'M35 38 V86 M35 50 Q35 38 21 38 Q7 38 7 50 Q7 62 21 62 Q35 62 35 50',
 r:'M9 38 V62 M9 48 Q9 38 23 38 Q29 38 33 42',s:'M34 42 Q28 38 21 38 Q8 38 8 45 Q8 50 22 50 Q35 50 35 56 Q35 62 21 62 Q12 62 7 58',
 t:'M19 26 V54 Q19 62 27 62 Q33 62 37 59 M8 38 H34',u:'M9 38 V52 Q9 62 23 62 Q35 62 35 51 M35 38 V62',v:'M7 38 L22 62 L37 38',
 w:'M4 38 L13 62 L23 46 L33 62 L42 38',x:'M8 38 L36 62 M36 38 L8 62',y:'M8 38 L22 62 M37 38 L13 86',z:'M8 38 H36 L8 62 H36'
});
export function writingTargets(L, words) {
  if(!L?.set||!L.data?.notMigrated?.some(([name])=>name.startsWith('寫字板')))return [];
  const letterSet=L.data.skills?.name?.letters||'';
  const result=L.n<=8?[...letterSet].filter(c=>GLYPHS[c]&&GLYPHS[c.toUpperCase()]).map(c=>({text:c.toUpperCase()+c,kind:'letter'})):[];
  const allowed=new Set(L.set.all||[]), byId=new Map(words.map(w=>[w.id,w]));
  if(L.n===8)return result;
  const limit=L.n<=16?6:10;
  for(const [en] of L.data.unitWords||[]){
    const id=phonicsWordId(en),w=byId.get(id);
    if(!allowed.has(id)||!w||w.en!==en||!new RegExp('^[A-Za-z]{1,'+limit+'}$').test(w.en))continue;
    if(!result.some(t=>t.text===w.en))result.push({text:w.en,kind:'word',id,zh:w.zh||''});
  }
  return result;
}
