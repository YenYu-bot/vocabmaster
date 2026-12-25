// 目前仍只在 demo Firebase emulator 測試；平台尚未切換正式入口。
import {AccessError, requireClass} from '../../features/access.mjs';
import {classSettingsProblem,classSettingsState,nextClassSettings} from '../../features/class-settings.mjs';
import {PLATFORM_PLAN,pickManagedPlan,splitClassPlan,effectiveLegacyClassSettings} from '../../../modules/class-settings-compat.js';
import {rethrow,clone} from './base.mjs';
export function formalClassSettingsMethods(c){
  const {io,today}=c,ref=id=>io.ref('vm_class_settings',id);
  const data=s=>s.exists()?s.data():{};
  const staff=id=>{requireClass(c.actor,id);return c.actor;};
  const state=raw=>{const {base,record}=splitClassPlan(raw);return classSettingsState(base,record,today());};
  return {
    async getClassSettings(id){
      if(!c.actor)throw new AccessError('還沒登入',{code:'unauthenticated',reason:'signed-out'});
      // Rule independently checks membership; client-side refuses known out-of-class reads.
      if(c.actor.role==='student'&&!(c.actor.classes||[]).includes(id))throw new AccessError('不在這一班',{reason:'other-class'});
      if(c.actor.role!=='student')staff(id);
      const actor=c.actor;
      const s=await io.get(ref(id)).catch(e=>rethrow(e,'class settings'));
      const date=today(), settings=effectiveLegacyClassSettings(data(s),date);
      if(c.actor!==actor)throw new AccessError('帳號已切換',{code:'aborted',reason:'session-changed'});
      if(actor.role==='student'){
        // Only the current student’s class and Taiwan date; do not read all daily plans.
        // Fail closed on unavailable data rather than silently assigning automatic words.
        try {
          const manual=await io.getServer(io.ref('vm_daily_plan',id+'_'+date));
          settings.todayPlan=manual.exists()?manual.data():null;
          if(settings.todayPlan && settings.todayPlan.date!==date) settings.todayPlanProblem='指定任務日期不一致，請老師核對。';
        } catch { settings.todayPlan=null; settings.todayPlanProblem='暫時無法讀取老師指定的今日任務，請重新整理再試。'; }
      }
      if(c.actor!==actor)throw new AccessError('帳號已切換',{code:'aborted',reason:'session-changed'});
      return clone(settings);
    },
    async getManagedClassSettings(id){staff(id);const s=await io.get(ref(id)).catch(e=>rethrow(e,'class settings'));return clone(state(data(s)));},
    async updateClassSettings(id,{patch,expectedRevision}={}){
      const a=staff(id),problem=classSettingsProblem(patch);
      if(problem)throw new AccessError(problem,{code:'invalid-argument',reason:'bad-settings'});
      return io.tx(async t=>{
        const cls=await t.get(io.ref('vm_classes',id));if(!cls.exists())throw new AccessError('不存在的班級',{code:'not-found',reason:'unknown-class'});
        const s=await t.get(ref(id)),raw=data(s),{base,record}=splitClassPlan(raw);
        if(expectedRevision!==(record.revision||0))throw new AccessError('班級設定已更新，請重新讀取',{code:'aborted',reason:'stale-settings'});
        const date=today(),next=nextClassSettings(base,record,patch,date);
        const plan={revision:next.revision,current:pickManagedPlan(next.current),pending:{effectiveDate:next.pending.effectiveDate,settings:pickManagedPlan(next.pending.settings)}};
        if(c.actor!==a)throw new AccessError('帳號已切換',{code:'aborted',reason:'session-changed'});
        const write={[PLATFORM_PLAN]:plan,...(!base.startDate?{startDate:date}:{})};
        if(s.exists())t.update(ref(id),write);else t.set(ref(id),write);
        return clone(state({...raw,...write}));
      }).catch(e=>rethrow(e,'class settings'));
    },
  };
}
