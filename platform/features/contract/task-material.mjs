// Assigned practice fails closed when the actual teaching material changes.
// The digest is a consistency guard, not proof of correct answers or server grading.
import {scopePool} from './tasks.mjs';
import {courseUnits} from '../course-select.mjs';
import {wordsInCourses} from '../course-words.mjs';
// Bump when static question/context rules change in an incompatible way.
export const TASK_MATERIAL_ALGORITHM='assigned-material-v1';
export const isMaterialStamp=s=>typeof s==='string'&&/^m1-[0-9a-f]{64}$/.test(s);
function canonical(v){
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])]));
  return v;
}
const relevantWord=w=>Object.fromEntries(Object.entries(w).filter(([k])=>!['createdAt','updatedAt','sortOrder'].includes(k)));
export async function taskMaterial(scope,course,allWords){
  if(!course||!scope||course.id!==scope.courseId)return {pool:[],stamp:null};
  const words=wordsInCourses([course],allWords||[]),by=new Map(words.map(w=>[w.id,w]));
  if(by.size!==words.length)return {pool:[],stamp:null};
  const raw=(course.units||[]).filter(u=>!scope.unitIds||scope.unitIds.includes(u.id));
  // Missing or stale borrowed projection cannot quietly shorten a unit.
  if(raw.some(u=>(u.groups||[]).some(g=>(g.wordIds||[]).some(id=>u.roles?.[id]!=='challenge'&&!by.has(id)))))return {pool:[],stamp:null};
  const pool=scopePool(scope,course,words,courseUnits);
  if(!pool.length)return {pool:[],stamp:null};
  if(!globalThis.crypto?.subtle)throw Error('此瀏覽器無法驗證教材版本');
  // Order of object keys/map transport and prior sorting do not change existing
  // questions (the run already freezes wordIds). Unit definitions and actual
  // spelling/meaning/aliases/explanations do affect the stamp.
  const payload=canonical([TASK_MATERIAL_ALGORITHM,scope,course.id,raw,pool.slice().sort().map(id=>relevantWord(by.get(id)))]);
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const hash=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes));
  return {pool,stamp:'m1-'+[...hash].map(b=>b.toString(16).padStart(2,'0')).join('')};
}
