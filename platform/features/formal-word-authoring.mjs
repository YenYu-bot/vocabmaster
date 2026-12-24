import { authoredWord } from './word-authoring.mjs';
import { meaningConflicts } from './file-review.mjs';
import { wordKey } from '../../modules/vocab-import.js?v=81dec7316b';
import { AccessError } from './access.mjs';
const bad=(msg,reason='bad-word')=>new AccessError(msg,{code:'invalid-argument',reason});
const str=x=>String(x??'').trim();
const has=(o,k)=>Object.hasOwn(o,k);
export function authorOne(course,raw,old=null){
  if(!raw||typeof raw!=='object')throw bad('沒有單字資料');
  const en=str(raw.en),zh=str(raw.zh);
  // 新字與改拼字必須使用明確答案。沒有改英文、沒有改別名的舊資料仍用原判分。
  const modern=!old||has(old,'accept')||has(raw,'accept')||en!==str(old.en);
  const input={...raw,...(modern?{accept:has(raw,'accept')?raw.accept:old?.accept??[]}: {})};
  if(modern){const v=authoredWord(input,course.units||[]);if(v.errors.length)throw bad(v.errors[0]);}
  else{
    if(!en||!zh||en.length>60||zh.length>60)throw bad('英文、中文必填且最多60字');
    if(str(raw.unit)&&!(course.units||[]).some(u=>u.id===raw.unit))throw bad('沒有這個單元');
    if(str(raw.ex).length>300)throw bad('例句最多300字');
  }
  if(str(raw.phonetic).length>120||str(raw.pos).length>60)throw bad('詞性或音標太長');
  if(old&&str(raw.unit)!==str(old.unit)&&(course.units||[]).some(u=>(u.groups||[]).some(g=>(g.wordIds||[]).includes(raw.id))))throw bad('這個字有單元引用，請用單元管理調整，不直接搬移','word-referenced');
  const out={...(old||{}),cid:course.id,en,zh,pos:str(raw.pos),ex:str(raw.ex),phonetic:str(raw.phonetic),unit:str(raw.unit)};
  if(modern)out.accept=input.accept;
  // 無 id 欄位寫入 bundle（id是map鍵），不能由客戶端改 cid/id/sortOrder等。
  delete out.id;return out;
}
export function planWordImport(course,rows,existing,ids){
  if(!Array.isArray(rows)||!rows.length||rows.length>300)throw bad('一次請匯入1～300筆','bad-batch');
  const authored=rows.map(r=>authorOne(course,r));
  const conflicts=meaningConflicts(authored,existing);
  if(conflicts.size)throw bad(conflicts.values().next().value,'meaning-conflict');
  const have=new Set(existing.map(w=>wordKey(w.en))),patches={},added=[];let duplicates=0;
  authored.forEach((word,i)=>{const k=wordKey(word.en);if(have.has(k)){duplicates++;return;}if(!ids[i])throw bad('缺少單字ID');have.add(k);patches[ids[i]]=word;added.push(ids[i]);});
  return {patches,added,duplicates};
}
