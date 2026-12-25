// Verify the actual assigned material within the same Firestore transaction as the score.
// Reuse index and course docs for all participating courses; never read a borrowed word's other-class home.
import {firestoreCourseMaterial} from './task-material.mjs';
import {courseWordIds} from '../../features/course-words.mjs';
import {materialForClass,materialDigest,materialError} from '../../features/daily-material.mjs';
export async function verifyDailyMaterial(io,tx,d,completedNow=[]){
  const cache=new Map(),t={async get(col,id){const key=col+'/'+id;if(!cache.has(key)){const snap=await tx.get(io.ref(col,id));cache.set(key,snap.exists()?snap.data():null);}return cache.get(key);}};
  if(!Array.isArray(d.materialCourses)||d.materialCourses.length>60)throw materialError();
  const cs=[],all=new Map();
  for(const id of d.materialCourses){const m=await firestoreCourseMaterial(t,id,d.classId);if(!m)throw materialError();cs.push(m.course);for(const w of m.words){if(!all.has(w.id))all.set(w.id,w);}}
  if(await materialDigest(materialForClass(cs,[...all.values()],d))!==d.materialStamp)throw materialError();
  // A stale tab must not mark an expanded or removed course completed. Only read extra candidates that would become newly complete.
  for(const id of completedNow){const m=await firestoreCourseMaterial(t,id,d.classId);if(!m)throw materialError();const want=d.courseWords?.find(x=>x.id===id)?.wordIds||[];if(JSON.stringify(courseWordIds(m.course,m.words).sort())!==JSON.stringify([...want].sort()))throw materialError();}
}
