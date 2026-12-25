// 原版單字練習的課程選擇契約：與畫面無關，也不讀寫雲端。
// 傳入的 courses/words 必須來自目前登入班別的資料層；再按班級做 fail-closed 過濾。
// 每個選取保留課程、單元、字的 canonical ID，不能只存英文拼法或單元名。
// 字族呈現、教材印刷順序是兩件事：字族自原始畫面核對，不能改寫教師派發/每日任務的印刷順序。
import { courseClasses } from './access.mjs';
import { courseUnits } from './course-select.mjs';
import { FAST_PHONICS_WORD_LISTS } from '../data/fast-phonics-catalog.mjs';

// 12/25 使用者提供手機原版截圖。這是顯示／選字組，不是全部字音相同的宣告。
// 特別是 ure、th、er 等拼法，音素仍需按具體字和語意核對。
const fpGroups = [
  ['-ag:bag rag','-at:bat cat hat','-an:can man fan','-ap:cap map lap','-ad:dad sad bad','-am:ham jam'],
  ['-ig:big pig','-ix:fix six','-ip:hip lip','-it:hit sit','-id:kid lid','-in:pin win chin in','-ib:bib rib'],
  ['-ed:bed red','-op:cop top','-og:dog log','-en:hen pen','-ot:hot not','-et:pet wet','-ox:box fox','-eg:leg peg'],
  ['-ug:bug jug','-un:bun run fun sun','-ub:cub tub','-up:cup pup','-ut:cut hut','-um:gum hum','-ud:bud mud'],
  ['-ake:cake lake make take','-ape:cape tape','-ase:case vase','-ate:date gate','-ame:name same','-ave:save wave','-ane:cane lane'],
  ['-ike:bike like','-ite:bite kite','-ive:dive five','-ide:hide ride side wide','-ime:lime time','-ine:line nine','-ipe:pipe wipe'],
  ['-one:bone cone phone','-ome:dome home','-ole:hole pole role','-ope:hope slope rope','-ose:nose rose hose','-ote:note vote'],
  ['-ube:cube tube','-ure:cure pure sure','-ute:cute mute','-une:dune June tune','-use:fuse use','-ule:mule rule','其他:huge duke'],
  ['bl:black blue','pl:plant plate','cl:clap clock','fl:flag flute','br:brush brown','pr:prince princess','cr:crab crown','fr:friend frog'],
  ['ch:chicken lunch','sh:ship wash','th:thank three','wh:whale white','ng:ring sing','nk:drink pink','sn:snake snow','sw:swim swan'],
  ['ee:bee tree','ea:leaf seal','長音 oo:moon spoon','短音 oo:book cook','ow:cow now','ou:house mouse','oi:boil coin','oy:boy toy'],
  ['air:hair pair','ar:car star hard farm','or:corn horse','er:afternoon desert under ruler','ir:bird girl','ur:nurse hurt']
];
const wordsOf = unit => unit.groups.flatMap(g=>g.ids);
const key = (...s) => JSON.stringify(s);
const unique = ids => [...new Set(ids)];
 
// 在原書單元真的和已核教材字表完全相符、沒有同形歧義時，才套用原版字族呈現。
// 任一字不足、變義（不同 ID 同形）、教師新增字等，不硬套預設模板，也不丟掉任一個字。
function displayFP(unit, words, index) {
  const source = FAST_PHONICS_WORD_LISTS[index];
  const rows = fpGroups[index];
  if (!source || !rows || words.length !== source.length) return unit.groups;
  const map = new Map(words.map(w=>[w.en,w.id]));
  if (map.size !== words.length || source.some(en=>!map.has(en))) return unit.groups;
  return rows.map(row=>{const [rule, list] = row.split(':'); return {rule,ids:list.split(' ').map(en=>map.get(en))};});
}
 
export function libraryCatalog({classId,courses=[],words=[]}={}) {
  if(typeof classId!=='string'||!classId) return [];
  const found=new Map(words.map(w=>[w.id,w]));
  return courses.filter(c=>c && !c.locked && courseClasses(c).includes(classId)).map(c=>{
    const units=courseUnits(c,words).map((u,i)=>{
      // courseUnits respects challenge hiding and canonical IDs. Retain course's existing printed order.
      const printed=unique(wordsOf(u));
      const groups=c.id==='fp-pilot'?displayFP(u,printed.map(id=>found.get(id)),i):u.groups;
      const goal=(c.units||[]).find(x=>x.id===u.id)?.goal||'';
      return {...u,goal,printed,groups};
    });
    return {id:c.id,name:c.name,units};
  });
}
 
const indexOf = catalog => {
  const m = new Map();
  for(const c of catalog) for(const u of c.units) for(const w of u.printed)
    m.set(key(c.id,u.id,w),[c.id,u.id,w]);
  return m;
};
export function cleanLibraryPicks(catalog,picks) {
  const valid=indexOf(catalog), seen=new Set(), out=[];
  for(const p of Array.isArray(picks)?picks:[]){
    if(!Array.isArray(p)||p.length!==3||!p.every(x=>typeof x==='string'))continue;
    const k=key(...p);
    if(valid.has(k)&&!seen.has(k)){seen.add(k);out.push(valid.get(k));}
  }
  return out;
}
 
// Select/deselect just the specified book/unit/group. An undefined unit means the entire book.
// Re-check against the authorized catalog every time, including restored local picks after class changes.
export function setLibraryScope(catalog,picks,{courseId,unitId,ids,on}){
  const current=cleanLibraryPicks(catalog,picks);
  const all=[...indexOf(catalog).values()].filter(([c,u,w])=>c===courseId&&(unitId===undefined||u===unitId)&&(ids===undefined||ids.includes(w)));
  const scope=new Set(all.map(p=>key(...p)));
  const selected=new Set(current.map(p=>key(...p)));
  const choose=on??!(all.length&&all.every(p=>selected.has(key(...p))));
  return choose?cleanLibraryPicks(catalog,[...current,...all]):current.filter(p=>!scope.has(key(...p)));
}
 
// Explicitly remove a single word from this entire practice, even if picked in multiple textbooks.
export const removeLibraryWord=(catalog,picks,wordId)=>cleanLibraryPicks(catalog,picks).filter(p=>p[2]!==wordId);
 
// One canonical word once; first selected source in catalog order. Also keep all selected sources
// for explaining why removing a group doesn't remove a shared word.
export function librarySelection(catalog,picks){
  const selected=new Set(cleanLibraryPicks(catalog,picks).map(p=>key(...p)));
  const ids=[], sources=new Map(), units=[], books=[];
  for(const c of catalog){
    let hasBook=false;
    for(const u of c.units){
      let n=0;
      for(const w of u.printed){
        if(!selected.has(key(c.id,u.id,w)))continue;
        n++;hasBook=true;
        if(!sources.has(w)){sources.set(w,[]);ids.push(w);}
        sources.get(w).push({courseId:c.id,unitId:u.id});
      }
      if(n)units.push({courseId:c.id,unitId:u.id,count:n,total:u.printed.length});
    }
    if(hasBook)books.push(c.id);
  }
  return {ids,units,books,sources};
}
