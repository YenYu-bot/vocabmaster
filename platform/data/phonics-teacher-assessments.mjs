// 合成試跑的教師原課過關結果記錄。使用既有資料層／交易、非 student skill、非正式雲端。
import { teacherPromptPlan } from '../features/phonics-teacher-prompt.mjs';
import { requireClass,requireStaff,AccessError } from '../features/access.mjs';
import { assignedTeacherStages,assessmentResult } from '../features/phonics-teacher-assessment.mjs';
import { SERVER_TIME } from '../features/contract/server-time.mjs';
const COL='vm_phonics_teacher_assessment_pilot';
const invalid=(msg,reason)=>new AccessError(msg,{code:'invalid-argument',reason});
export function phonicsTeacherAssessmentMethods({store,getActor,courses,accounts,words}){
 const actorFor=classId=>{const a=getActor();requireStaff(a);requireClass(a,classId);return a;};
 return {
  async buildPhonicsTeacherPreview(classId,stage){actorFor(classId);return teacherPromptPlan(stage,classId,courses(),words());},
  async listPhonicsTeacherAssessments(classId){actorFor(classId);const rows=await store.query(COL,[['classId','==',classId]]);return rows.sort((a,b)=>b.submittedAt-a.submittedAt||b.id.localeCompare(a.id));},
  async savePhonicsTeacherAssessment({id,classId,studentId,stage,counts}){
   const a=actorFor(classId);
   if(typeof id!=='string'||!/^pa-[a-zA-Z0-9-]{8,64}$/.test(id))throw invalid('無效評量編號','bad-id');
   if(!accounts().some(x=>x.id===studentId&&x.classes?.includes(classId)))throw new AccessError('學生不在這個班',{reason:'other-class'});
   if(!assignedTeacherStages(courses(),classId).some(s=>s.n===stage))throw new AccessError('這班未分派此段自然拼讀課程',{reason:'not-assigned'});
   const grade=assessmentResult(stage,counts);if(!grade)throw invalid('請逐項輸入正確題數，不可留空或超過題數','bad-counts');
   const data={classId,studentId,...grade,recordedBy:a.id};
   return store.tx(async t=>{
    const old=await t.get(COL,id);
    if(getActor()?.id!==a.id)throw new AccessError('登入已變更，請重新確認',{reason:'account-changed'});
    if(old){
     if(JSON.stringify(Object.fromEntries(Object.entries(old).filter(([k])=>k!=='submittedAt')))===JSON.stringify(data))return {id,duplicate:true,passed:old.passed};
     throw invalid('這個評量編號已存過不同結果，請另開新次評量','assessment-conflict');
    }
    t.set(COL,id,{...data,submittedAt:SERVER_TIME});return {id,duplicate:false,passed:data.passed};
   });
  }
 };
}
