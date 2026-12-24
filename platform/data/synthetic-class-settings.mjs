import { PREFIX, readJSON, writeJSON } from './store.mjs';
import { requireClass, AccessError } from '../features/access.mjs';
import { classSettingsProblem, classSettingsState, nextClassSettings, effectiveClassSettings } from '../features/class-settings.mjs';
const key = id => `${PREFIX}.synthetic.classSettings.${id}`;
const clone=v=>JSON.parse(JSON.stringify(v));
export function classSettingsMethods({storage,today,seed,classes,getActor,staffList}) {
  function assertStaff(id){
    const a=getActor();
    requireClass(a&&staffList().find(s=>s.id===a.id),id);
    if(!Object.hasOwn(classes,id))throw new AccessError('不存在的班級',{code:'not-found',reason:'unknown-class'});
  }
  const record=id=>readJSON(storage,key(id),{})||{};
  return {
    async getClassSettings(id){return clone(effectiveClassSettings(seed[id]||{},record(id),today()));},
    async getManagedClassSettings(id){assertStaff(id);return clone(classSettingsState(seed[id]||{},record(id),today()));},
    async updateClassSettings(id,{patch,expectedRevision}={}){
      assertStaff(id);
      const problem=classSettingsProblem(patch);
      if(problem)throw new AccessError(problem,{code:'invalid-argument',reason:'bad-settings'});
      const prev=record(id);
      if(expectedRevision!==(prev.revision||0))throw new AccessError('班級設定已在別的分頁更新，請重新讀取',{code:'aborted',reason:'stale-settings'});
      const next=nextClassSettings(seed[id]||{},prev,patch,today());
      if(!writeJSON(storage,key(id),next))throw new AccessError('沒有存起來，請再按一次',{code:'unavailable',reason:'storage'});
      return clone(classSettingsState(seed[id]||{},next,today()));
    },
  };
}
