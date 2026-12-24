import { esc, toast } from '../core/dom.mjs';
import { authoredWord } from '../features/word-authoring.mjs';
import { parsePastedWords } from '../features/old-parsers.mjs';

// Each reviewed row remains editable. No write takes place before explicit confirmation.
export function bindWordReview(ctx, course, again) {
  const { doc } = ctx, $ = id => doc.getElementById(id), epoch = ctx.state.epoch;
  const owner = ctx.state.staff?.id, classId = ctx.state.classInfo?.id;
  const panel = $('ec-preview'), source = $('ec-paste'), unit = $('ec-import-unit');
  let rows = [], busy = false;
  const current = () => ctx.state.epoch === epoch && $('ec-preview') === panel;
  const field = (k, label, value) => `<label class="field"><span>${label}</span><input data-review="${k}" value="${esc(value || '')}"></label>`;
  function render() {
    panel.innerHTML = `<p role="status">解析到 ${rows.length} 個字；逐筆確認後才會存入「${esc(course.name)}」</p>
      <p class="dim">可接受答案用逗號分隔（例：colour）。不同單複數請分開新增；別名預設不適用例句題。</p>
      <div id="ec-review-rows">${rows.map((r,i)=>`<div class="panel" style="margin:8px 0" data-review-row="${i}">
        <div class="row"><b>第 ${i+1} 筆</b>${r.unparsed ? '<span class="pill">原文未識別，請手動補正</span>' : ''}<button class="btn ghost small" type="button" data-review-remove="${i}">移除</button></div>
        ${field('en','英文',r.en)}${field('zh','中文',r.zh)}${field('pos','詞性',r.pos)}${field('ex','例句',r.ex)}${field('phonetic','音標',r.phonetic)}${field('aliases','可接受答案',r.aliases)}
        <p class="bad-text" data-review-error role="status"></p></div>`).join('')}</div>
      <div class="row"><button class="btn ghost small" type="button" id="ec-review-add">新增一筆</button><button class="btn small" type="button" id="ec-import">確認匯入</button></div><p id="ec-review-message" role="status"></p>`;
    panel.querySelectorAll('[data-review]').forEach(input=>input.oninput=()=>{rows[Number(input.closest('[data-review-row]').dataset.reviewRow)][input.dataset.review]=input.value; validate();});
    panel.querySelectorAll('[data-review-remove]').forEach(btn=>btn.onclick=()=>{if(busy)return;rows.splice(Number(btn.dataset.reviewRemove),1);render();});
    $('ec-review-add').onclick=()=>{if(!busy&&rows.length<300){rows.push({});render();}};
    $('ec-import').onclick=async()=>{
      const checked=validate(); if(busy||!checked||!current())return;
      busy=true;
      panel.querySelectorAll('button,input').forEach(el=>el.disabled=true);
      unit.disabled=true; source.disabled=true; $('ec-parse').disabled=true;
      try {
        const r=await ctx.adapter.importWords(course.id,checked);
        if(!current())return;
        source.value='';toast(doc,`已新增 ${r.added.length} 筆，略過重複 ${r.duplicates} 筆`,4000);
        await ctx.reloadStaff();if(ctx.state.staff?.id===owner&&ctx.state.classInfo?.id===classId&&$('ec-preview')===panel)again();
      } catch(e) {
        if(!current())return;
        busy=false;unit.disabled=false;source.disabled=false;$('ec-parse').disabled=false;render();
        $('ec-review-message').textContent=e.code==='unavailable'?'沒有存起來，請再試一次':e.message;
      }
    };
    validate();
  }
  function validate() {
    if(!current())return null;
    let errors=0;
    const result=rows.map((r,i)=>{
      const checked=authoredWord({...r,unit:unit.value,accept:String(r.aliases||'').split(/[,，]/).map(a=>a.trim()).filter(Boolean).map(en=>({en,inSentence:false}))},course.units||[]);
      panel.querySelectorAll('[data-review-error]')[i].textContent=checked.errors.join('；');errors+=checked.errors.length;return checked.word;
    });
    $('ec-import').disabled=busy||!rows.length||errors>0||rows.length>300;
    $('ec-review-message').textContent=rows.length>300?'一次最多 300 筆，請分批':errors?'請修正標示的資料':'資料確認後即可匯入；已存在的英文不覆蓋。';
    return rows.length&&rows.length<=300&&!errors?result:null;
  }
  $('ec-parse').onclick=()=>{
    if(busy)return;
    const nonempty=source.value.split(/\r?\n/).filter(l=>l.trim());
    rows=nonempty.flatMap(line=>{
      const parsed=parsePastedWords(line,course.id);
      return parsed.length?parsed.map(({en,zh,pos,ex,phonetic})=>({en,zh,pos,ex,phonetic})):[{en:line.trim(),unparsed:true}];
    });
    if(!rows.length)rows.push({});
    render();
  };
  source.oninput=()=>{if(!busy&&$('ec-import')){rows=[];panel.textContent='原文已修改，請重新解析。';}};
  unit.onchange=()=>{if($('ec-import'))validate();};
}
