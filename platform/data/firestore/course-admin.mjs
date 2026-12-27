// 正式資料層的課程 metadata/create/新增單元，只在明確建立 adapter 後呼叫；測試只連 demo emulator。
// 不跨寫班級指派、字表、借字、帳號、任務或正式開關；courses 與 _index.c 同一交易。
import { AccessError, isAdmin, requireStaff, requireEditCourse, newCourseClasses, courseClasses } from '../../features/access.mjs';
import { cleanCourseMeta, courseMetaVersion, removeClearedMeta } from '../../features/course-meta.mjs';
import { clone, rethrow } from './base.mjs';
const bad=(msg,reason='invalid')=>new AccessError(msg,{code:'invalid-argument',reason});
function nameOf(v,label){const s=String(v??'').trim();if(!s||s.length>40)throw bad(label+'請填 1～40 字','bad-name');return s;}
const makeId=prefix=>prefix+globalThis.crypto.randomUUID().replace(/-/g,'').slice(0,20);
export function courseVersion(now,courseDoc,indexDoc){
 const versions=[now(),courseDoc?.ver??0,indexDoc?.c??0];
 if(versions.some(v=>!Number.isSafeInteger(v)||v<0||v>=Number.MAX_SAFE_INTEGER))throw bad('課程版本不一致或不合法，請先核對','bad-version');
 return Math.max(versions[0],versions[1]+1,versions[2]+1);
}
export function courseAdminMethods(c){
 const {io,fs,now}=c;
 const staff=()=>{requireStaff(c.actor);return c.actor;};
 const coursesRef=()=>io.ref('vm_bundles','courses'),indexRef=()=>io.ref('vm_bundles','_index');
 const changed=()=>{c.cache.idx=null;c.cache.courses=null;};
 const entry=(id,x)=>({...clone(x),id,classIds:courseClasses(x).slice()});
 async function writeCourse(id,form,create=false){
   const a=staff();
   const result=await io.tx(async tx=>{
     const cs=await tx.get(coursesRef()),ix=await tx.get(indexRef());
     const cd=cs.exists()?cs.data():{},idx=ix.exists()?ix.data():{},items=cd.items||{};
     const old=items[id],ver=courseVersion(now,cd,idx);
     let next,patch;
     if(create){
       if(old)throw new AccessError('課程ID重複，請重試',{code:'already-exists',reason:'course-exists'});
       const classIds=newCourseClasses(a,form.classId);
       for(const cid of classIds){const snap=await tx.get(io.ref('vm_classes',cid));if(!snap.exists())throw bad('不存在的班級','unknown-class');}
       patch={name:nameOf(form.name,'課程名稱'),classIds,units:[],sortOrder:50,createdAt:now(),...(form.uni?{uni:true}:{})};next=patch;
     }else{
       const course=old?entry(id,old):null;requireEditCourse(a,course);
       patch={};next={...old};
       if(form.uni!==undefined&&(old.uni===true)!==form.uni)next.uni=patch.uni=form.uni;
       if(form.name!==undefined)next.name=patch.name=nameOf(form.name,'課程名稱');
       if(form.addUnit!==undefined){const unit={id:form.unitId,name:nameOf(form.addUnit,'單元名稱')};next.units=patch.units=[...(old.units||[]),unit];}
       if(form.meta!==undefined){
         if(form.expectedMeta!==undefined&&form.expectedMeta!==courseMetaVersion(course))throw new AccessError('教材資料已更新，請關閉並重新讀取',{code:'aborted',reason:'stale-meta'});
         const {next:meta,errors}=cleanCourseMeta(form.meta);if(errors.length)throw bad(errors[0],'bad-meta');
         for(const [k,v] of Object.entries(meta)){if(v===null){delete next[k];if(Object.hasOwn(old,k))patch[k]=fs.deleteField();}else next[k]=patch[k]=v;}
       }
       if(!Object.keys(patch).length)return entry(id,next);
     }
     // Map merge changes only the selected course/fields; touched list matches teacher rules.
     if(c.actor!==a||c.auth.currentUser?.uid!==a.uid)throw new AccessError('帳號已切換',{code:'aborted',reason:'session-changed'});
     tx.set(coursesRef(),{ver,items:{[id]:patch},...(isAdmin(a)?{}:{touched:[id]})},{merge:true});
     tx.set(indexRef(),{c:ver},{merge:true});
     return entry(id,removeClearedMeta(next));
   }).catch(e=>rethrow(e,'course metadata'));
   changed();return result;
 }
 return {
   // uni:true＝在三站整合的新書架上。舊版 VocabMaster 的課程沒有這個欄位，新版預設不列
   async createCourse({name,classId,uni=false}={}){return writeCourse(makeId('c-'),{name,classId,uni:uni===true},true);},
   async setCourseShown(id,on){return writeCourse(id,{uni:on===true});},
   async updateCourse(id,{name,addUnit,meta,expectedMeta}={}){
     return writeCourse(id,{name,addUnit,meta,expectedMeta,unitId:addUnit!==undefined?makeId('u-'):null});
   }
 };
}
