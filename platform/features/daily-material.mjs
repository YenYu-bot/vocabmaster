// Consistency of a student's in-flight material, not proof of truthful answers.
// Local draft retains an exact canonical snapshot; cloud stores only a digest and settings.
import {courseWordIds,memberIds} from './course-words.mjs';
import {courseClasses,AccessError} from './access.mjs';
export const MATERIAL_CHANGED='教材已更新或不完整，原作答仍保留。請老師確認教材後，再重新整理接著做。';
export const materialError=()=>new AccessError(MATERIAL_CHANGED,{code:'failed-precondition',reason:'daily-material-changed'});
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
const fields=['id','cid','unit','en','zh','pos','ex','phonetic','accept'];
const validIds=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=60&&new Set(ids).size===ids.length&&ids.every(x=>typeof x==='string'&&x.length>0);
export function materialPayload(words,ids,intervals,quizCount){
  if(!validIds(ids)||!Array.isArray(intervals)||!intervals.length||!intervals.every(x=>Number.isInteger(x)&&x>0)||!Number.isInteger(quizCount)||quizCount<0||quizCount>60)return null;
  const by=new Map(words.map(w=>[w.id,w]));
  if(ids.some(id=>!by.has(id)))return null;
  return JSON.stringify(canonical(['daily-material-v1',intervals,quizCount,ids.map(id=>Object.fromEntries(fields.map(k=>[k,by.get(id)[k]??null])))]));
}
export async function materialDigest(payload){
  if(!payload||!globalThis.crypto?.subtle)throw materialError();
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload)));
  return 'd1-'+[...hash].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export const validDailyStamp=s=>typeof s==='string'&&/^d1-[0-9a-f]{64}$/.test(s);
export function materialCourseIds(courses,words,ids){
  const missing=new Set(ids),out=[];
  for(const c of courses){const hit=courseWordIds(c,words).filter(id=>missing.has(id));if(hit.length){out.push(c.id);hit.forEach(id=>missing.delete(id));}}
  return missing.size?null:out;
}
export function materialForClass(courses,words,d){
  if(!validDailyStamp(d.materialStamp)||!validIds(d.materialCourses)||!validIds(d.wordIds))throw materialError();
  const selected=d.materialCourses.map(id=>courses.find(c=>c.id===id&&courseClasses(c).includes(d.classId)));
  if(selected.some(c=>!c))throw materialError();
  const member=memberIds(selected,words);
  if(d.wordIds.some(id=>!member.has(id)))throw materialError();
  const payload=materialPayload(words,d.wordIds,d.intervals,d.quizCount);
  if(!payload)throw materialError();
  return payload;
}
export function assertFrozenDaily(entry,d){
  if(!entry?.studyDone||!entry.materialStamp)return;
  if(entry.materialStamp!==d.materialStamp||JSON.stringify(entry.doneIds)!==JSON.stringify(d.wordIds)||JSON.stringify(entry.materialCourses)!==JSON.stringify(d.materialCourses)||JSON.stringify(entry.materialIntervals)!==JSON.stringify(d.intervals)||entry.materialQuizCount!==d.quizCount)throw materialError();
}
export const frozenFields=d=>d.materialStamp?{materialStamp:d.materialStamp,materialIntervals:d.intervals.slice(),materialQuizCount:d.quizCount,materialCourses:d.materialCourses.slice()}: {};
