import { esc } from '../core/dom.mjs';
import { studyPlan, LEVEL_PLANS } from '../../modules/daily-task.js';
import { classSettingsProblem, QUIZ_COUNTS } from '../features/class-settings.mjs';
import { staffPage, classChips, bindChips } from './staff.mjs';

const err=e=>e?.message||'沒有存起來，請再試一次';
export async function viewStaffClassSettings(ctx){
  const {classInfo:c,epoch}=ctx.state;
  const front=()=>ctx.state.epoch===epoch&&ctx.win.location.hash==='#staff-settings';
  let state;
  try{state=await ctx.adapter.getManagedClassSettings(c.id);}catch(e){if(front())staffPage(ctx,'staff','班級學習設定',`<p class="notice warn">${esc(err(e))}</p><a href="#staff" class="btn ghost">返回</a>`);return;}
  if(!front())return;
  const s=state.pending?.settings||state.current, p=studyPlan(s,c.level), current=studyPlan(state.current,c.level), base=LEVEL_PLANS[c.level]||LEVEL_PLANS['國中'];
  const n=(id,label,value,min,max)=>`<label class="field"><span>${label}</span><input type="number" inputmode="numeric" step="1" required min="${min}" max="${max}" id="${id}" value="${esc(value)}"></label>`;
  const opt=(v,label,selected)=>`<option value="${v}" ${String(v)===String(selected??'')?'selected':''}>${esc(label)}</option>`;
  const select=(id,label,options)=>`<label class="field"><span>${label}</span><select id="${id}">${options.join('')}</select></label>`;
  staffPage(ctx,'staff','班級學習設定',`${classChips(ctx)}<a class="btn ghost small" href="#staff">返回學生進度</a>
    <div class="card"><h2>${esc(c.name)}</h2><p id="class-settings-active">今天：每日最多 ${current.total} 字，新字上限 ${current.newMax} 字，抽查 ${current.spots} 字。</p>
    <p class="notice" id="class-settings-pending">${state.pending?'已有 '+esc(state.pending.effectiveDate)+' 生效的設定，修改會取代那份。':'新設定從明天生效。'}</p><p class="dim">避免更動今天已開始的任務；不影響學生既有積分、排程與老師已指派的任務。</p></div>
    <div class="card"><h2>每日學習量</h2>
    ${n('cs-new','每日新字上限（1～30）',Math.max(1,s.planNewMax??p.newMax),1,30)}
    ${select('cs-total','每日總字數（複習＋新字）',[opt('',`依學部（${base.total} 字）`,s.planTotal),...Array.from({length:51},(_,i)=>i+10).map(v=>opt(v,v+' 字',s.planTotal))])}
    ${select('cs-grad','畢業標準',[opt('standard','標準：隔 30 天答對即畢業',p.graduation),opt('strict','嚴格：隔 60 天也答對才畢業',p.graduation)])}
    ${select('cs-spots','每天抽查已畢業的字',[opt('',`依學部（${base.spots} 字）`,s.planSpots),...[0,1,2,3,4,5].map(v=>opt(v,v+' 字',s.planSpots))])}
    ${select('cs-quiz','每日測驗題數（最多現有題庫的兩輪）',QUIZ_COUNTS.map(v=>opt(v,v===0?'等於當日字數':v+' 題',s.quizCount||0)))}
    <p class="dim">先安排抽查與到期複習，剩餘空間安排新字。若新字上限高於每日總字數，依總字數計算。</p>
    <details><summary>升級條件（選填）</summary>
    ${n('cs-completion','課程完成率門檻（%）',s.upgradeCompletion||0,0,100)}
    ${n('cs-accuracy','測驗平均正確率門檻（%）',s.upgradeAccuracy||0,0,100)}
    <p class="dim">0 表示不設條件。此試跑只保存設定，不會自動升班。</p></details>
    <div class="row"><button type="button" class="btn" id="cs-save">儲存明日設定</button><span id="cs-msg" role="status"></span></div></div>`);
  bindChips(ctx,'#staff-settings');
  const $=id=>ctx.doc.getElementById(id),btn=$('cs-save'),msg=$('cs-msg');
  const active=()=>front()&&$('cs-save')===btn;
  btn.onclick=async()=>{
    if(!active()||btn.disabled)return;
    const num=id=>$(id).value.trim()===''?NaN:Number($(id).value);
    const nullable=id=>$(id).value===''?null:num(id);
    const patch={newWordsPerDay:num('cs-new'),planTotal:nullable('cs-total'),planGrad:$('cs-grad').value,planSpots:nullable('cs-spots'),quizCount:num('cs-quiz'),upgradeCompletion:num('cs-completion'),upgradeAccuracy:num('cs-accuracy')};
    const problem=classSettingsProblem(patch);if(problem){msg.textContent=problem;return;}
    btn.disabled=true;msg.textContent='儲存中…';
    try{await ctx.adapter.updateClassSettings(c.id,{patch,expectedRevision:state.revision});if(active())await viewStaffClassSettings(ctx);}
    catch(e){if(active()){btn.disabled=false;msg.textContent=err(e);}}
  };
}
