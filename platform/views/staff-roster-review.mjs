import { esc, modal, toast } from '../core/dom.mjs';
import { rosterRows, rosterProblems, rosterVersion } from '../features/roster-review.mjs';
export function openRosterReview(ctx,{text,classId,className,students,complete}){
  ctx.closeRosterReview?.();
  const {doc,win}=ctx,epoch=ctx.state.epoch,owner=ctx.state.staff.id;
  const rows=rosterRows(text);
  if(!rows.length)return false;
  const initial=rosterProblems(rows,students,classId);
  rows.forEach((r,i)=>{r.selected=!initial[i].errors.length&&!initial[i].warnings.length;});
  let saving=false;
  const m=modal(doc,`<h2>新增學生名單・${esc(className)}</h2><p class="dim">合成帳號只在這台瀏覽器，不需密碼；先核對姓名再建立。已有正式學號的列不會新增。</p>
    <div id="roster-review-rows">${rows.map((r,i)=>`<div class="panel" style="margin:8px 0"><label class="print-choice"><input data-roster-check="${i}" type="checkbox" ${r.selected?'checked':''}> 第 ${r.line} 列</label>
    <label class="field"><span>姓名</span><input data-roster-name="${i}" value="${esc(r.name)}" ${r.id?'disabled':''}></label>
    <p data-roster-problem="${i}" role="status"></p></div>`).join('')}</div>
    <p id="roster-review-total" role="status"></p><div class="row"><button class="btn" type="button" id="roster-review-save">確認新增</button><button class="btn ghost" data-close type="button">返回修改</button></div>`,{onClose:()=>{ctx.closeRosterReview=null;win.removeEventListener('hashchange',leave);}});
  const leave=()=>{if(win.location.hash!=='#staff-accounts')m.close();};
  ctx.closeRosterReview=m.close;win.addEventListener('hashchange',leave);
  const active=()=>m.el.isConnected&&ctx.state.epoch===epoch&&ctx.state.staff?.id===owner&&win.location.hash==='#staff-accounts';
  const $=sel=>m.el.querySelector(sel),save=$('#roster-review-save'),total=$('#roster-review-total');
  function paint(){
    const problems=rosterProblems(rows,students,classId);
    let invalid=0,count=0;
    rows.forEach((r,i)=>{
      const check=$('[data-roster-check="'+i+'"]'),p=problems[i],msg=$('[data-roster-problem="'+i+'"]');
      check.disabled=saving||p.errors.length>0;
      if(p.errors.length){r.selected=false;check.checked=false;}
      if(r.selected){count++;if(p.errors.length)invalid++;}
      msg.className=p.errors.length?'bad-text':'dim';msg.textContent=[...p.errors,...p.warnings].join('；');
    });
    total.textContent=count>50?'一次最多 50 位，請分批。':`將新增 ${count} 位；${rows.length-count} 列未選，不會建立。`;
    save.disabled=saving||!count||count>50||invalid>0;
  }
  m.el.querySelectorAll('[data-roster-name]').forEach(el=>el.oninput=()=>{const r=rows[+el.dataset.rosterName];r.name=el.value;r.selected=false;$('[data-roster-check="'+el.dataset.rosterName+'"]').checked=false;paint();});
  m.el.querySelectorAll('[data-roster-check]').forEach(el=>el.onchange=()=>{rows[+el.dataset.rosterCheck].selected=el.checked;paint();});
  save.onclick=async()=>{
    if(!active()||save.disabled||saving)return;
    saving=true;paint();m.el.querySelectorAll('input,button').forEach(el=>el.disabled=true);
    try{const made=await ctx.adapter.createStudents({names:rows.filter(r=>r.selected).map(r=>r.name),classId,expectedRoster:rosterVersion(students,classId)});
      if(!active())return;m.close();toast(doc,`已新增 ${made.length} 位：${made.map(m=>m.id).join('、')}`,4000);complete();
    }catch(e){if(active()){saving=false;m.el.querySelectorAll('input,button').forEach(el=>el.disabled=false);rows.forEach((r,i)=>{if(r.id)$('[data-roster-name="'+i+'"]').disabled=true;});paint();total.textContent=e.message||'沒有存起來，請再按一次';}}
  };
  paint();return true;
}
