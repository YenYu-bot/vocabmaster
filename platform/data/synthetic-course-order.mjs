import { PREFIX, readJSON, writeJSON } from './store.mjs';
import { requireClass, AccessError } from '../features/access.mjs';
import { dayShift } from '../../modules/daily-task.js';
import { classCourseIds, orderedSubset, sameIdSet } from '../features/course-order.mjs';
const key=cid=>`${PREFIX}.synthetic.courseOrder.${cid}`;
export function createClassCourseOrder({storage,today,classes,baseCourses,getActor,staffList}){
  const rec=cid=>readJSON(storage,key(cid),{})||{};
  const state=(cid,courses=baseCourses())=>{
    const r=rec(cid),live=classCourseIds(courses,cid);
    const pending=r.pending?.effectiveDate>today()?r.pending:null;
    const effective=r.pending&&r.pending.effectiveDate<=today()?r.pending.ids:r.currentIds;
    return {current:orderedSubset(effective,live),pending:pending?{effectiveDate:pending.effectiveDate,ids:orderedSubset(pending.ids,live)}:null,revision:r.revision||0,live};
  };
  function check(cid){
    const a=getActor();requireClass(a&&staffList().find(x=>x.id===a.id),cid);
    if(!Object.hasOwn(classes,cid))throw new AccessError('不存在的班級',{code:'not-found',reason:'unknown-class'});
  }
  return {
    record(cid){const r=rec(cid);return r.revision?JSON.parse(JSON.stringify(r)):null;},
    courses(){
      const all=baseCourses();
      // Only apply explicitly stored orders for their own class; preserve source classOrder elsewhere.
      const byId=new Map(all.map(c=>[c.id,{...c,classOrder:{...c.classOrder}}]));
      for(const cid of Object.keys(classes)){
        const r=rec(cid);if(!r.revision)continue;
        state(cid,all).current.forEach((id,i)=>{const c=byId.get(id);if(c)c.classOrder[cid]=i;});
      }
      return [...byId.values()];
    },
    methods:{
      async getManagedCourseOrder(cid){check(cid);return state(cid);},
      async scheduleCourseOrder(cid,{ids,expectedRevision,expectedIds}={}){
        check(cid);const s=state(cid);
        if(expectedRevision!==s.revision||!sameIdSet(expectedIds,s.live))throw new AccessError('課程指派或順序已變更，請重新整理',{code:'aborted',reason:'stale-course-order'});
        if(!sameIdSet(ids,s.live))throw new AccessError('請包含本班每一門課程且不重複',{code:'invalid-argument',reason:'bad-course-order'});
        const r=rec(cid);const next={currentIds:r.pending?.effectiveDate<=today()?r.pending.ids:(r.currentIds??null),pending:{ids:ids.slice(),effectiveDate:dayShift(today(),1)},revision:s.revision+1};
        if(!writeJSON(storage,key(cid),next))throw new AccessError('沒有存起來，請再試一次',{code:'unavailable',reason:'storage'});
        return state(cid);
      }
    }
  };
}
