import {AccessError,requireClass,courseClasses} from '../../features/access.mjs';
import {classCourseIds,orderedSubset,sameIdSet} from '../../features/course-order.mjs';
import {PLATFORM_ORDER,orderRecord,effectiveOrderIds} from '../../../modules/class-order-compat.js';
import {dayShift} from '../../../modules/daily-task.js';
import {clone,rethrow} from './base.mjs';
export function formalCourseOrderMethods(c){
  const {io,today}=c,ref=id=>io.ref('vm_class_settings',id),coursesRef=()=>io.ref('vm_bundles','courses');
  const raw=s=>s.exists()?s.data():{};
  const liveFrom=s=>Object.entries(raw(s).items||{}).map(([id,x])=>({...x,id,classIds:courseClasses(x)}));
  const state=(doc,courses,id,date)=>{
    const r=orderRecord(doc),live=classCourseIds(courses,id);
    return {current:orderedSubset(effectiveOrderIds(doc,date),live),pending:r.pending?.effectiveDate>date?{effectiveDate:r.pending.effectiveDate,ids:orderedSubset(r.pending.ids,live)}:null,revision:r.revision,live};
  };
  const check=id=>{requireClass(c.actor,id);return c.actor;};
  const alive=a=>{if(c.actor!==a||c.auth.currentUser?.uid!==a.uid)throw new AccessError('帳號已切換',{code:'aborted',reason:'session-changed'});};
  return {
    async getManagedCourseOrder(id){
      const a=check(id);const [s,cs]=await Promise.all([io.get(ref(id)),io.get(coursesRef())]).catch(e=>rethrow(e,'course order'));alive(a);
      return clone(state(raw(s),liveFrom(cs),id,today()));
    },
    async scheduleCourseOrder(id,{ids,expectedRevision,expectedIds}={}){
      const a=check(id);
      return io.tx(async t=>{
        const [s,cs,cls]=await Promise.all([t.get(ref(id)),t.get(coursesRef()),t.get(io.ref('vm_classes',id))]);
        if(!cls.exists())throw new AccessError('不存在的班級',{code:'not-found',reason:'unknown-class'});
        const d=raw(s),courses=liveFrom(cs),date=today(),current=state(d,courses,id,date);
        if(expectedRevision!==current.revision||!sameIdSet(expectedIds,current.live))throw new AccessError('課程指派或順序已變更，請重新整理',{code:'aborted',reason:'stale-course-order'});
        if(!Array.isArray(ids)||!ids.length||ids.length>1000||!sameIdSet(ids,current.live))throw new AccessError('請包含本班每一門課程且不重複',{code:'invalid-argument',reason:'bad-course-order'});
        const next={revision:current.revision+1,currentIds:effectiveOrderIds(d,date),pending:{ids:ids.slice(),effectiveDate:dayShift(date,1)}};
        alive(a);if(s.exists())t.update(ref(id),{[PLATFORM_ORDER]:next});else t.set(ref(id),{[PLATFORM_ORDER]:next});
        return clone(state({...d,[PLATFORM_ORDER]:next},courses,id,date));
      }).catch(e=>rethrow(e,'course order'));
    }
  };
}
