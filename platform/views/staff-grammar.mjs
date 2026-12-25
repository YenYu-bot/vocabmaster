import {esc,modal,toast} from '../core/dom.mjs';
import {grammarVersion,reviewGrammarText,grammarImportPlan} from '../features/grammar-authoring.mjs';
import {staffPage,staffUI} from './staff.mjs';

const refused=e=>e?.code==='unavailable'?'沒有存起來，請再按一次':e?.message||'沒有存起來，請再按一次';
const question=(q,i)=>`<b>${i+1}. ${esc(q.q)}</b><br>${(Array.isArray(q.opts)?q.opts:[]).map((o,j)=>`<span class="${j===q.ans?'ok-text':''}">（${'ＡＢＣＤ'[j]}）${esc(o)}</span>`).join(' ')}${q.analysis||q.explain?`<br><span class="dim">解析：${esc(q.analysis||q.explain)}</span>`:''}`;
export async function viewStaffGrammar(ctx,tabs){
  const {doc,win}=ctx,ui=staffUI(ctx),epoch=ctx.state.epoch,owner=ctx.state.staff?.id,seq=ui.grammarSeq=(ui.grammarSeq||0)+1;
  const same=()=>ctx.state.epoch===epoch&&ctx.state.staff?.id===owner&&ui.grammarSeq===seq&&win.location.hash==='#staff-edit-grammar';
  const sets=await ctx.adapter.getGrammarSets();if(!same())return;
  const selected=sets.find(s=>s.id===ui.gImport);if(!selected)ui.gImport=null;
  staffPage(ctx,'staff-edit','文法題庫',`${tabs}<div class="card" id="gb-help"><p>文法題組供所有班級共用；新增及刪除會影響所有班級，學生已得積分不變。</p>
    <p class="dim">貼上解析卷：一行題目（開頭「（　）」）、一行選項（（A）…（B）…），再一行「答案：（A）」，可加解析、難易度。每批最多 100 題，題組最多 300 題。匯入前逐題核對。</p>
    <div class="row"><input id="gb-name" aria-label="題組名稱" placeholder="題組名稱" maxlength="40"><input id="gb-desc" aria-label="說明" placeholder="說明（選填）" maxlength="80"><button class="btn small" type="button" id="gb-create">新增題組</button><span class="dim" id="gb-msg" role="status"></span></div></div>
    <div class="card"><ul class="list" id="gb-sets">${sets.map(s=>`<li data-gset="${esc(s.id)}"><b>${esc(s.name)}</b><span class="dim">${esc(s.desc||'')}・${s.questions.length} 題</span><span class="spacer"></span>
      <button class="btn small" type="button" data-gimport="${esc(s.id)}">匯入題目</button><button class="btn ghost small" type="button" data-gview="${esc(s.id)}">查看題目</button><button class="btn ghost small" type="button" data-gdel="${esc(s.id)}">刪除</button></li>`).join('')||'<li class="dim">尚無題組，請新增。</li>'}</ul></div>
    ${selected?`<div class="card" id="gb-import"><h2>匯入題目 → ${esc(selected.name)}</h2>
      <label class="field"><span>選擇 Word 文件（DOC／DOCX）</span><input type="file" id="gb-file" accept=".doc,.docx"></label><p id="gb-file-status" class="dim" role="status">辨識只在本機進行，先將文字貼入預覽，不會直接上傳。</p>
      <textarea id="gb-text" rows="6" aria-label="貼上題目文字"></textarea>
      <div class="row"><button class="btn small" type="button" id="gb-parse">解析並匯入</button><button class="btn ghost small" type="button" id="gb-close">關閉</button></div><div id="gb-preview" role="status"></div></div>`:''}`);
  const $=id=>doc.getElementById(id),screen=$('gb-help');let busy=false;
  const active=()=>same()&&$('gb-help')===screen;
  const again=()=>{if(active())return ctx.route();};
  const controls=()=>[...doc.querySelectorAll('#gb-help button,#gb-sets button,#gb-import button,#gb-import input,#gb-import textarea')];
  const lock=on=>{busy=on;if(active())controls().forEach(b=>b.disabled=on);if(!on&&active()&&$('gb-file')&&typeof win.platformGrammarFileReader!=='function')$('gb-file').disabled=true;};
  const say=(e,el)=>{if(active()&&el){el.textContent=refused(e);el.className='bad-text';}};
  const open=html=>{ctx.closeEditModal?.();const leave=()=>{if(win.location.hash!=='#staff-edit-grammar')m.close();};const m=modal(doc,html,{onClose:()=>{win.removeEventListener('hashchange',leave);if(ctx.closeEditModal===m.close)ctx.closeEditModal=null;}});ctx.closeEditModal=m.close;win.addEventListener('hashchange',leave);return m;};
  $('gb-create').onclick=async()=>{if(!active()||busy)return;const name=$('gb-name').value,desc=$('gb-desc').value;lock(true);
    try{const s=await ctx.adapter.createGrammarSet({name,desc});if(active()){ui.gImport=s.id;toast(doc,'已新增題組');await again();}}
    catch(e){say(e,$('gb-msg'));}finally{lock(false);}
  };
  doc.querySelectorAll('[data-gimport]').forEach(b=>b.onclick=()=>{if(active()&&!busy){ui.gImport=b.dataset.gimport;again();}});
  if(selected){
    const target=selected.id,expected=grammarVersion(selected),pv=$('gb-preview'),input=$('gb-text'),file=$('gb-file'),status=$('gb-file-status');
    $('gb-close').onclick=()=>{if(active()&&!busy){ui.gImport=null;again();}};
    input.oninput=()=>{pv.textContent='';};
    if(typeof win.platformGrammarFileReader!=='function'){file.disabled=true;status.textContent='離線試跑請貼上文字；網頁版支援 Word 選檔。';}
    file.onchange=async()=>{if(!active()||busy||!file.files?.[0])return;const f=file.files[0];lock(true);pv.textContent='';status.textContent='辨識中…';
      try{const text=await win.platformGrammarFileReader(f);if(active()){input.value=text;status.textContent='已擷取文字，請先核對格式，再解析並匯入。';}}
      catch(e){say(e,status);}finally{if(active()){file.value='';lock(false);}}
    };
    $('gb-parse').onclick=()=>{if(!active()||busy)return;
      try{
        const parsed=reviewGrammarText(input.value),plan=grammarImportPlan(selected.questions,parsed);
        pv.innerHTML=`<p class="notice">解析到 ${parsed.length} 題；準備新增 ${plan.added.length} 題、略過重複 ${plan.duplicates} 題。請確認每題答案。</p>${parsed.map((q,i)=>`<div class="panel" style="margin-top:6px">${question(q,i)}</div>`).join('')}<button class="btn small" type="button" id="gb-confirm">確認匯入 ${parsed.length} 題</button>`;
        $('gb-confirm').onclick=async()=>{if(!active()||busy)return;lock(true);
          try{const r=await ctx.adapter.importGrammarQuestions(target,parsed,expected);if(active()){toast(doc,`成功匯入 ${r.added} 題${r.duplicates?'，略過重複 '+r.duplicates+' 題':''}`);ui.gImport=null;await again();}}
          catch(e){say(e,pv);}finally{lock(false);}
        };
      }catch(e){say(e,pv);}
    };
  }
  doc.querySelectorAll('[data-gview]').forEach(b=>b.onclick=()=>{if(!active()||busy)return;const s=sets.find(x=>x.id===b.dataset.gview);if(!s)return;
    const m=open(`<h2>${esc(s.name)}・共 ${s.questions.length} 題</h2><ul class="list" id="gb-questions">${s.questions.map((q,i)=>`<li data-gq="${esc(q.id)}"><span>${question(q,i)}</span><span class="spacer"></span><button class="btn ghost small" type="button" data-gqdel="${esc(q.id)}">刪除</button></li>`).join('')||'<li class="dim">尚無題目</li>'}</ul><div id="gq-confirm"></div><div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>關閉</button></div>`);
    m.el.querySelectorAll('[data-gqdel]').forEach(x=>x.onclick=()=>{if(!active()||busy||!m.el.isConnected)return;const id=x.dataset.gqdel,panel=m.el.querySelector('#gq-confirm');panel.innerHTML='<p class="notice">確定刪除選取的這一題？所有班級都會受影響。</p><button class="btn small" type="button" id="gq-delete-ok">確認刪除</button>';
      panel.querySelector('#gq-delete-ok').onclick=async()=>{if(!active()||busy||!m.el.isConnected)return;lock(true);m.el.querySelectorAll('button').forEach(b=>b.disabled=true);
        try{await ctx.adapter.deleteGrammarQuestion(id,{setId:s.id,expectedVersion:grammarVersion(s)});if(active()){m.close();toast(doc,'已刪除這一題');await again();}}
        catch(e){if(active()&&m.el.isConnected){say(e,panel);m.el.querySelectorAll('button').forEach(b=>b.disabled=false);}}finally{lock(false);}
      };
    });
  });
  doc.querySelectorAll('[data-gdel]').forEach(b=>b.onclick=()=>{if(!active()||busy)return;const s=sets.find(x=>x.id===b.dataset.gdel);if(!s)return;
    const m=open(`<h2>確定刪除「${esc(s.name)}」？</h2><p>共 ${s.questions.length} 題也會一併刪除，所有班級都受影響。學生已得積分不變。</p><p id="gd-msg" role="alert"></p><div class="row"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="gd-ok">刪除題組</button></div>`);
    m.el.querySelector('#gd-ok').onclick=async()=>{if(!active()||busy||!m.el.isConnected)return;lock(true);m.el.querySelectorAll('button').forEach(x=>x.disabled=true);
      try{await ctx.adapter.deleteGrammarSet(s.id,grammarVersion(s));if(active()){m.close();if(ui.gImport===s.id)ui.gImport=null;toast(doc,'已刪除題組');await again();}}
      catch(e){if(active()&&m.el.isConnected){say(e,m.el.querySelector('#gd-msg'));m.el.querySelectorAll('button').forEach(x=>x.disabled=false);}}finally{lock(false);}
    };
  });
}
