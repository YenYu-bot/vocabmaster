import { esc } from '../core/dom.mjs';
import { staffPage, classChips, bindChips } from './staff.mjs';
export async function viewStaffCourseOrder(ctx){
  const {classInfo:c,epoch}=ctx.state,alive=()=>ctx.state.epoch===epoch&&ctx.win.location.hash==='#staff-order';
  let data,all;
  try{[data,all]=await Promise.all([ctx.adapter.getManagedCourseOrder(c.id),ctx.adapter.getCourses()]);}
  catch(e){if(alive())staffPage(ctx,'staff','本班課本順序',`<p class="notice warn">${esc(e.message)}</p><a class="btn ghost" href="#staff">返回</a>`);return;}
  if(!alive())return;
  const names=new Map(all.map(x=>[x.id,x.name])), draft=(data.pending?.ids||data.current).slice();
  let busy=false;
  staffPage(ctx,'staff','本班課本順序',`${classChips(ctx)}<a href="#staff" class="btn ghost small">返回學生進度</a>
    <div class="card"><h2>${esc(c.name)}</h2><p class="notice">新順序明日生效，不重排今天已開始的任務。只影響這班，不動課本資料或其他班。</p>
    <p class="dim" id="co-current">今天：${esc(data.current.map(id=>names.get(id)||id).join(' → '))||'尚未分派課程'}</p>
    <p id="co-pending" class="dim">${data.pending?'已有 '+esc(data.pending.effectiveDate)+' 生效的順序，儲存會取代該份。':'還沒有明日順序設定。'}</p>
    <ol id="co-list" class="list"></ol><div class="row"><button class="btn small" id="co-save" type="button">儲存明日順序</button><button class="btn ghost small" id="co-reset" type="button">回到今日順序</button></div><div id="co-msg" role="status"></div></div>`);
  bindChips(ctx,'#staff-order');
  const $=id=>ctx.doc.getElementById(id),root=$('co-list'),btn=$('co-save'),active=()=>alive()&&$('co-list')===root;
  function paint(){
    root.innerHTML=draft.map((id,i)=>`<li data-co-id="${esc(id)}"><b>${i+1}. ${esc(names.get(id)||id)}</b><span class="spacer"></span><button class="btn ghost small" data-co-up="${i}" type="button" aria-label="向上移動 ${esc(names.get(id)||id)}" ${i===0||busy?'disabled':''}>↑</button><button class="btn ghost small" data-co-down="${i}" type="button" aria-label="向下移動 ${esc(names.get(id)||id)}" ${i===draft.length-1||busy?'disabled':''}>↓</button></li>`).join('')||'<li>這班沒有課本。</li>';
    btn.disabled=busy||!draft.length;
    for(const b of root.querySelectorAll('[data-co-up],[data-co-down]'))b.onclick=()=>{if(!active()||busy)return;const up=b.dataset.coUp!==undefined,i=Number(up?b.dataset.coUp:b.dataset.coDown),j=i+(up?-1:1);if(j>=0&&j<draft.length){[draft[i],draft[j]]=[draft[j],draft[i]];paint();}};
  }
  $('co-reset').onclick=()=>{if(!busy){draft.splice(0,draft.length,...data.current);paint();}};
  btn.onclick=async()=>{if(!active()||busy)return;busy=true;paint();$('co-reset').disabled=true;$('co-msg').textContent='儲存中…';
    try{await ctx.adapter.scheduleCourseOrder(c.id,{ids:draft,expectedRevision:data.revision,expectedIds:data.live});if(active())await viewStaffCourseOrder(ctx);}
    catch(e){if(active()){busy=false;paint();$('co-reset').disabled=false;$('co-msg').textContent=e.message||'未儲存，請再試一次';}}
  };
  paint();
}
