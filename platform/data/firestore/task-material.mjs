// Read the same actual course snapshot inside the task transaction, not the 60s UI cache.
// Only the assigned course's home and projection may be read, never the other class's source bundle.
import {courseClasses} from '../../features/access.mjs';
import {borrowedFresh} from '../../features/bundles.mjs';
import {taskMaterial} from '../../features/contract/task-material.mjs';
export async function firestoreTaskMaterial(t,scope,classId){
  const cid=scope.courseId;
  const index=await t.get('vm_bundles','_index'),courses=await t.get('vm_bundles','courses');
  const c=courses?.items?.[cid];
  if(!c||!courseClasses(c).includes(classId)||courses.ver!==index?.c)return {pool:[],stamp:null};
  const all=new Map();
  for(const key of ['w','r']){
    const version=index[key]?.[cid];if(!version)continue;
    const data=await t.get('vm_bundles',key+'_'+cid);
    if(!data||data.ver!==version||data.cid!==cid||!data.words)return {pool:[],stamp:null};
    if(key==='r'&&Object.keys(data.words).length&&!borrowedFresh(data,index.w))return {pool:[],stamp:null};
    for(const [id,w] of Object.entries(data.words)){
      if(all.has(id))return {pool:[],stamp:null};
      all.set(id,{...w,id,cid:w.cid||cid});
    }
  }
  return taskMaterial(scope,{...c,id:cid},[...all.values()]);
}
