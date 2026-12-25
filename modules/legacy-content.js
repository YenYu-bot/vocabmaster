// 舊版只理解一個字屬於一門課。具有新版的共用字或教學規則的教材
// 不可從舊版進行編輯、匯入或刪除；這是相容防呆，不是 Firestore 權限。
export const LEGACY_CONTENT_MESSAGE = '這是新版整合教材，舊版不能完整操作。請聯絡老師或主管確認新版入口；這個教材沒有變更。';
const own = (obj,key) => Object.prototype.hasOwnProperty.call(obj||{},key);
const map = x => x && typeof x === 'object' && !Array.isArray(x);
const snapshot = s => s.exists() ? s.data() : {};
function mergePlain(before,patch){const out={...(before||{})};for(const [k,v] of Object.entries(patch||{}))out[k]=map(v)?mergePlain(map(out[k])?out[k]:{},v):v;return out;}
const verAfter = (...v) => Math.max(Date.now(), ...v.map(x => Number(x||0)+1));
export function legacyReadProtected(cid,course,idx={}) {
  // r 版本存在代表可能有借入教材；0/null 也保守視為已進入新版。
  return /^(ph[1-5]|fp-pilot)$/.test(cid) || own(idx.r,cid) || !!(course?.units||[]).some(u =>
    own(u,'groups') || own(u,'roles') || own(u,'lesson') || own(u,'pilotWordRules'));
}
export function legacyWriteProtected(cid,course,idx={}) {
  if (legacyReadProtected(cid,course,idx)) return true;
  // s 的來源若仍有引用，不能讓舊版的 w_ 寫入使 r_ 失效。
  return own(idx.s,cid) && (!Array.isArray(idx.s[cid]) || idx.s[cid].length>0);
}
export function assertLegacyEditable(cid,course,idx={}) {
  if ((own(idx,'s')&&!map(idx.s))||(own(idx,'r')&&!map(idx.r))||legacyWriteProtected(cid,course,idx)) {
    throw Object.assign(Error(LEGACY_CONTENT_MESSAGE),{code:'legacy-content'});
  }
}
export function assertLegacyReadable(cid,course,idx={}) {
  if ((own(idx,'r')&&!map(idx.r))||legacyReadProtected(cid,course,idx)) throw Object.assign(Error(LEGACY_CONTENT_MESSAGE),{code:'legacy-content'});
}
// 若反向索引尚未建立或不完整，仍以實際單元引用核對來源字。
export function assertNoGroupReferences(cid,items,wordIds){
  const ids=new Set(wordIds);
  for(const [other,c] of Object.entries(items||{})){
    if(other===cid)continue;
    if((c.units||[]).some(u=>(u.groups||[]).some(g=>(g.wordIds||[]).some(id=>ids.has(id)))))throw Object.assign(Error(LEGACY_CONTENT_MESSAGE),{code:'legacy-content'});
  }
}
function checkCurrent(current) { if (!current()) throw Error('帳號已切換，未儲存。'); }
export async function legacyWordsTransaction({fs,db,ref,cid,ops,current=()=>true,returnSnapshot=false}) {
  return fs.runTransaction(db,async tx=>{
    checkCurrent(current);
    const cs=snapshot(await tx.get(ref('courses'))),idx=snapshot(await tx.get(ref('_index')));
    const course=cs.items?.[cid];
    if (!course) throw Error('找不到課程，請重新整理。');
    assertLegacyEditable(cid,course,idx);
    const ws=snapshot(await tx.get(ref('w_'+cid))),ver=verAfter(ws.ver,idx.w?.[cid]);
    assertNoGroupReferences(cid,cs.items,[...Object.keys(ws.words||{}),...Object.keys(ops)]);
    const words={};
    for (const [id,d] of Object.entries(ops)) {
      if (d!==null&&own(d,'cid')&&d.cid!==cid) throw Error('不能變更單字所屬課程。');
      words[id]=d===null?fs.deleteField():d;
    }
    checkCurrent(current);
    tx.set(ref('w_'+cid),{cid,ver,words},{merge:true});
    tx.set(ref('_index'),{w:{[cid]:ver}},{merge:true});
    if(!returnSnapshot)return ver;
    const committed={...(ws.words||{})};for(const [id,d] of Object.entries(ops)){if(d===null)delete committed[id];else committed[id]=mergePlain(committed[id],d);}
    return {ver,index:{...idx,w:{...(idx.w||{}),[cid]:ver}},courses:cs,words:{cid,ver,words:committed}};
  });
}
// 仍保留舊規則的老師 touched <=10、不能移除 w 索引等契約。
// 新課程與其 w_ 分兩個交易（舊規則看的是寫入前的課程，而非 getAfter）。
export async function legacyCoursesTransaction({fs,db,ref,ids,patches,dropped,teacher,current=()=>true,returnSnapshot=false}) {
  if (!ids.length) return;
  return fs.runTransaction(db,async tx=>{
    checkCurrent(current);
    const cs=snapshot(await tx.get(ref('courses'))),idx=snapshot(await tx.get(ref('_index')));
    const ver=verAfter(cs.ver,idx.c),items={},w={};
    for(const cid of ids){
      assertLegacyEditable(cid,cs.items?.[cid],idx);
      if(cs.items?.[cid]){const ws=snapshot(await tx.get(ref('w_'+cid)));assertNoGroupReferences(cid,cs.items,Object.keys(ws.words||{}));}
      if(dropped.has(cid)){items[cid]=fs.deleteField();if(!teacher)w[cid]=fs.deleteField();}
      else {assertLegacyEditable(cid,{...(cs.items?.[cid]||{}),...patches[cid]},idx);items[cid]=patches[cid];}
    }
    checkCurrent(current);
    tx.set(ref('courses'),{ver,items,...(teacher?{touched:ids}:{})},{merge:true});
    for(const cid of ids)if(dropped.has(cid))tx.delete(ref('w_'+cid));
    tx.set(ref('_index'),{c:ver,...(Object.keys(w).length?{w}:{})},{merge:true});
    if(!returnSnapshot)return ver;
    const committed={...(cs.items||{})},wordIndex={...(idx.w||{})};
    for(const cid of ids){if(dropped.has(cid)){delete committed[cid];if(!teacher)delete wordIndex[cid];}else committed[cid]=mergePlain(committed[cid],patches[cid]);}
    return {ver,index:{...idx,c:ver,w:wordIndex},courses:{ver,items:committed},dropped:ids.filter(cid=>dropped.has(cid))};
  });
}
// 刪課程的確認、備份、刪課程與字包不再拆成可能中途失敗的多次寫入。
export async function legacyTrashTransaction({fs,db,ref,cid,expected,teacher,by,current=()=>true}) {
  return fs.runTransaction(db,async tx=>{
    checkCurrent(current);
    const cs=snapshot(await tx.get(ref('courses'))),idx=snapshot(await tx.get(ref('_index')));
    const course=cs.items?.[cid];assertLegacyEditable(cid,course,idx);
    if(!course)throw Error('課程已不存在。');
    const ws=snapshot(await tx.get(ref('w_'+cid))),prior=snapshot(await tx.get(ref('trash')));
    assertNoGroupReferences(cid,cs.items,Object.keys(ws.words||{}));
    if(cs.ver!==expected.cver||ws.ver!==expected.wver||own(prior.items,cid))throw Error('教材或備份已變更，請重新確認。');
    const classIds=Array.isArray(course.classIds)?course.classIds:course.classId?[course.classId]:[];
    const words=ws.words||{},meta={name:course.name||'',n:Object.keys(words).length,classIds,deletedAt:Date.now(),by};
    const ver=verAfter(cs.ver,idx.c);
    checkCurrent(current);
    tx.set(ref('trash_'+cid),{course,words,...meta});
    tx.set(ref('trash'),{items:{[cid]:meta},touched:[cid]},{merge:true});
    tx.set(ref('courses'),{ver,items:{[cid]:fs.deleteField()},...(teacher?{touched:[cid]}:{})},{merge:true});
    tx.delete(ref('w_'+cid));
    tx.set(ref('_index'),{c:ver,...(!teacher?{w:{[cid]:fs.deleteField()}}:{})},{merge:true});
    return meta;
  });
}
