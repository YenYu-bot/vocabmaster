// Adapter contract for the original bookshelf UI. No Firebase access and no implicit
// points. The caller uses current-class catalog only, captures this snapshot at start,
// and checks the data layer again at save/resume. Cross-book exams remain local-only
// until the exam record/rules explicitly accept multiple courses.
import { librarySelection } from './library-selection.mjs';
import { buildExamRecord, EXAM_COURSE_MAX } from './exam-record.mjs';
import { EXAM_MAX } from './course-select.mjs';
 
export function prepareLibrarySession(catalog,picks,{count='全部',shuffle=false,exam=false}={},shuffler=x=>x) {
  const sel=librarySelection(catalog,picks);
  let ids=sel.ids.slice();
  if(shuffle){
    const next=shuffler(ids.slice());
    if(!Array.isArray(next)||next.length!==ids.length||new Set(next).size!==ids.length||next.some(x=>!sel.sources.has(x)))throw new Error('invalid shuffle');
    ids=next.slice();
  }
  if(count!=='全部'){
    if(!Number.isInteger(+count)||+count<1)throw new Error('invalid question count');
    ids=ids.slice(0,+count);
  }
  if(exam)ids=ids.slice(0,EXAM_MAX);
  const items=ids.map(id=>({id,...sel.sources.get(id)[0]}));
  const courseIds=[...new Set(items.map(x=>x.courseId))];
  // Do not invent a placeholder courseId or attribute a cross-book exam to a single course.
  return {items,courseIds,exam:!!exam,canSaveLegacyExam:!!exam&&courseIds.length===1,canRequestLessonReward:false};
}
 
// One atomically committed operation keeps every wrong word's actual source;
// legacy stored mistake rows remain identical, so teacher reports can still read them.
export function libraryMistakeOp(session,wrongIds,{opId,from,at,pend=true}){
  const byId=new Map(session.items.map(x=>[x.id,x]));
  const ids=[...new Set(wrongIds)];
  if(!ids.length)return null;
  if(ids.some(id=>!byId.has(id)))throw new Error('word outside session');
  return {opId, add:{ids,from,at,courseIds:ids.map(id=>byId.get(id).courseId),units:ids.map(id=>byId.get(id).unitId),pend}};
}

// Build a single record for the actual drawn questions, NOT the original selection.
// The UI may separately show that N books were selected; a one-item draw from B
// is a one-book B exam. Multi-book saves require the separately published rules.
export function libraryExamRecord(session,catalog,{studentId,classId,ans=[]}) {
  const items=session.items;
  if(!session.exam||!items.length||items.length>EXAM_MAX||new Set(items.map(x=>x.id)).size!==items.length||!Array.isArray(ans)||ans.length>items.length)throw new Error('invalid library exam');
  const courses=new Map(catalog.map(c=>[c.id,c])), source=new Map();
  for(const {id,courseId,unitId} of items){
    const book=courses.get(courseId),unit=book?.units.find(u=>u.id===unitId);
    if(!unit||!unit.printed.includes(id))throw new Error('exam source not available');
    if(!source.has(courseId))source.set(courseId,new Map());
    source.get(courseId).set(unitId,unit.name||unit.id);
  }
  const courseIds=[...source.keys()];
  if(courseIds.length>EXAM_COURSE_MAX)throw new Error('too many source books');
  const range=[...source].map(([id,us])=>`${courses.get(id).name||id}：${[...us.values()].join('、')}`).join('；');
  const rec=buildExamRecord({studentId,classId,courseId:courseIds[0],range,qs:items.map(x=>[x.id]),ans});
  return courseIds.length>1?{...rec,courseIds}:rec;
}
