// Original UI consumes ONLY the VocabMaster class-scoped catalog. This module
// deliberately does not import the handoff's publisher data.js, zhd.js, images or audio.
import { libraryCatalog, cleanLibraryPicks } from '../features/library-selection.mjs';
import { unit1Picture } from './unit1-art.mjs';
import { pictureOf } from '../data/pictures.mjs';
const META=[
 ['FP','Fast Phonics','','FP','#2563c9'],
 ['HS','Hand in Hand','Starter','HiH S','#c93a3a'],
 ['H1','Hand in Hand','Book 1','HiH 1','#1f66ad'],
 ['H2','Hand in Hand','Book 2','HiH 2','#23843c'],
 ['H3','Hand in Hand','Book 3','HiH 3','#c05f0c'],
 ['H4','Hand in Hand','Book 4','HiH 4','#0b7a75'],
 ['H5','Hand in Hand','Book 5','HiH 5','#8a3fa0'],
 ['H6','Hand in Hand','Book 6','HiH 6','#147d6b'],
 ['KA','Skyline','Book A','SKY A','#0878a8'],
 ['KB','Skyline','Book B','SKY B','#b8541a']
];
export const originalStorageKey=(account,classId)=>'original-ui-v1:'+JSON.stringify([account,classId]);
const key=(...args)=>JSON.stringify(args);
export function originalPreviewData({classId,courses,words,saved={}}){
 const catalog=libraryCatalog({classId,courses,words}), byWord=new Map(words.map(w=>[w.id,w]));
 const books=META.map(([id,series,vol,code,color])=>({id:id==='FP'?'fp-pilot':id,series,vol,code,color,locked:true}));
 const units=[], images=[], seen=new Map();
 const imageOf=(word,pilot)=>{
   const s=(pilot&&unit1Picture(word.en))||pictureOf(word.en);
   if(!s)return -1;
   if(!seen.has(s)){seen.set(s,images.length);images.push(s);}
   return seen.get(s);
 };
 // Only the original Fast Phonics course is mapped to one original book for this
 // pilot. Other existing synthetic courses remain usable in old course practice.
 // Do not pretend to have imported all 10 publisher textbooks.
 for(const c of catalog.filter(c=>c.id==='fp-pilot')){
  const book=books[0];book.locked=false;
  for(const [index,u] of c.units.entries()){
    const groups=u.groups.map(g=>[g.rule,g.ids.length]);
    const ordered=u.groups.flatMap(g=>g.ids);
    const w=ordered.map(id=>{const v=byWord.get(id);return [String(v.en),imageOf(v,index===0),u.printed.indexOf(id)+1,0,null,id,String(v.zh||'')];});
    units.push({b:c.id,u:index+1,l:0,title:u.name,sourceUnitId:u.id,goal:u.goal,w,g:groups});
  }
 }
 const accessible=catalog.filter(c=>books.some(b=>!b.locked&&b.id===c.id));
 const clean=cleanLibraryPicks(accessible,saved.picks), picks=new Set(clean.map(p=>key(...p))), sel=[], off=[];
 for(const u of units){
   const uk=[u.b,u.u,u.l].join('-'), selected=u.w.filter(w=>picks.has(key(u.b,u.sourceUnitId,w[5])));
   if(selected.length){sel.push(uk);for(const w of u.w)if(!selected.includes(w))off.push(uk+'-'+w[2]);}
 }
 const opt={shuffle:saved.opt?.shuffle===true,n:[0,10,20,30].includes(saved.opt?.n)?saved.opt.n:0,first:saved.opt?.first==='word'?'word':'pic',zh:['after','always','no'].includes(saved.opt?.zh)?saved.opt.zh:'after',tab:'practice'};
 return {catalog:accessible, data:{books,units,syl:{}}, images,saved:{sel,off,book:'fp-pilot',opt},picks:clean};
}
