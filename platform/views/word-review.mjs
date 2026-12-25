import { esc, toast } from '../core/dom.mjs';
import { authoredWord } from '../features/word-authoring.mjs';
import { fileReviewRows, fileGroupWarnings, fileRowProblem, meaningConflicts } from '../features/file-review.mjs';
import { parsePastedWords } from '../features/old-parsers.mjs';

// Each reviewed row remains editable. No write takes place before explicit confirmation.
export function bindWordReview(ctx, course, again, existing=[]) {
  const { doc } = ctx, $ = id => doc.getElementById(id), epoch = ctx.state.epoch;
  const owner = ctx.state.staff?.id, classId = ctx.state.classInfo?.id;
  const panel = $('ec-preview'), source = $('ec-paste'), unit = $('ec-import-unit');
  let rows = [], busy = false, reading=false, fileSeq=0, groupIndex=-1, acknowledged=false;
  const fileInput=$('ec-file'), fileStatus=$('ec-file-status'), groupPanel=$('ec-file-groups');
  const ui=ctx.staffUI,editSeq=ui.editSeq;
  let batch=ui.wordFileBatch?.courseId===course.id?ui.wordFileBatch:null;
  const fileReader=ctx.win.platformVocabularyFileReader;
  if(typeof fileReader!=='function'){fileInput.disabled=true;$('ec-file-help').textContent='離線單檔不載入 PDF／Word 解析元件，請貼上文字；網頁版可直接選檔。';}

  const current = () => ui.editSeq===editSeq && ctx.state.epoch === epoch && ctx.win.location.hash==='#staff-edit' && ctx.state.staff?.id===owner && $('ec-preview') === panel;
  const field = (k, label, value) => `<label class="field"><span>${label}</span><input data-review="${k}" value="${esc(value || '')}"></label>`;
  function renderGroups() {
    groupPanel.innerHTML=(batch?.groups||[]).map((g,i)=>`<button class="btn ghost small" type="button" data-file-group="${i}" ${busy||reading?'disabled':''}>${esc(g.title||'第 '+(i+1)+' 段')} ・ ${g.rows?.length||0} 筆${batch.done.includes(i)?'（已處理）':''}</button>`).join('');
    groupPanel.querySelectorAll('[data-file-group]').forEach(b=>b.onclick=()=>{
      if(busy||reading||!current())return;
      groupIndex=Number(b.dataset.fileGroup);rows=fileReviewRows(batch.groups[groupIndex]);acknowledged=false;
      if(!rows.length)rows.push({});
      render();
    });
  }
  fileInput.onchange=async()=>{
    if(!current()||busy||typeof fileReader!=='function')return;
    const file=fileInput.files?.[0];if(!file)return;
    const seq=++fileSeq;reading=true;fileStatus.textContent='辨識中，請稍候…';fileInput.disabled=true;source.disabled=true;$('ec-parse').disabled=true;panel.querySelectorAll('button,input').forEach(el=>el.disabled=true);renderGroups();
    try {
      const groups=await fileReader(file);
      if(!current()||seq!==fileSeq)return;
      batch={courseId:course.id,groups,done:[]};ui.wordFileBatch=batch;
      groupIndex=-1;rows=[];panel.textContent='請選擇辨識段落，再確認匯入單元。';
      fileStatus.textContent='辨識完成：'+groups.length+' 段，請逐段核對。';renderGroups();
    }catch(e){if(current()&&seq===fileSeq)fileStatus.textContent=e.message||'辨識失敗，請重試或貼上文字。';}
    finally{if(current()&&seq===fileSeq){reading=false;fileInput.value='';fileInput.disabled=false;source.disabled=false;$('ec-parse').disabled=false;renderGroups();if(rows.length)render();}}
  };
  renderGroups();
  if(batch)fileStatus.textContent='已辨識教材，請選擇下一段。';
  function render() {
    panel.innerHTML = `<p role="status">解析到 ${rows.length} 個字；逐筆確認後才會存入「${esc(course.name)}」</p>
      ${groupIndex>=0?`<div class="notice">${esc(batch.groups[groupIndex].title||'選定段落')}${fileGroupWarnings(batch.groups[groupIndex]).map(w=>`<p>${esc(w)}</p>`).join('')}<label><input type="checkbox" id="ec-file-ack" ${acknowledged?'checked':''}> 已核對原檔、頁碼與缺漏資料</label></div>`:''}
      <p class="dim">可接受答案用逗號分隔（例：colour）。不同單複數請分開新增；別名預設不適用例句題。</p>
      <div id="ec-review-rows">${rows.map((r,i)=>`<div class="panel" style="margin:8px 0" data-review-row="${i}">
        <div class="row"><b>第 ${i+1} 筆</b>${r.unparsed ? '<span class="pill">原文未識別，請手動補正</span>' : ''}${r.source?`<span class="dim">${esc(r.source)}</span>`:''}<button class="btn ghost small" type="button" data-review-remove="${i}">移除</button></div>
        ${field('en','英文',r.en)}${field('zh','中文',r.zh)}${field('pos','詞性',r.pos)}${field('ex','例句',r.ex)}${field('phonetic','音標',r.phonetic)}${field('aliases','可接受答案',r.aliases)}
        ${r.note?`<label><input type="checkbox" data-review-confirm="${i}" ${r.reviewed?'checked':''}> 已核對原文：${esc(r.note)}</label>`:''}
        <p class="bad-text" data-review-error role="status"></p></div>`).join('')}</div>
      <div class="row"><button class="btn ghost small" type="button" id="ec-review-add">新增一筆</button><button class="btn small" type="button" id="ec-import">確認匯入</button></div><p id="ec-review-message" role="status"></p>`;
    panel.querySelectorAll('[data-review]').forEach(input=>input.oninput=()=>{rows[Number(input.closest('[data-review-row]').dataset.reviewRow)][input.dataset.review]=input.value; validate();});
    if($('ec-file-ack'))$('ec-file-ack').onchange=e=>{acknowledged=e.target.checked;validate();};
    panel.querySelectorAll('[data-review-confirm]').forEach(el=>el.onchange=()=>{rows[Number(el.dataset.reviewConfirm)].reviewed=el.checked;validate();});
    panel.querySelectorAll('[data-review-remove]').forEach(btn=>btn.onclick=()=>{if(busy)return;rows.splice(Number(btn.dataset.reviewRemove),1);render();});
    $('ec-review-add').onclick=()=>{if(!busy&&rows.length<300){rows.push({});render();}};
    $('ec-import').onclick=async()=>{
      const checked=validate(); if(busy||reading||!checked||!current())return;
      busy=true;
      panel.querySelectorAll('button,input').forEach(el=>el.disabled=true);
      unit.disabled=true; source.disabled=true;fileInput.disabled=true;renderGroups(); $('ec-parse').disabled=true;
      try {
        const r=await ctx.adapter.importWords(course.id,checked);
        if(!current())return;
        if(groupIndex>=0&&!batch.done.includes(groupIndex))batch.done.push(groupIndex);
        source.value='';toast(doc,`已新增 ${r.added.length} 筆，略過重複 ${r.duplicates} 筆`,4000);
        await ctx.reloadStaff();if(ctx.state.staff?.id===owner&&ctx.state.classInfo?.id===classId&&ui.editSeq===editSeq&&ctx.win.location.hash==='#staff-edit'&&$('ec-preview')===panel)again();
      } catch(e) {
        if(!current())return;
        busy=false;fileInput.disabled=typeof fileReader!=='function';renderGroups();unit.disabled=false;source.disabled=false;$('ec-parse').disabled=false;render();
        $('ec-review-message').textContent=e.code==='unavailable'?'沒有存起來，請再試一次':e.message;
      }
    };
    validate();
  }
  function validate() {
    if(!current())return null;
    let errors=0;const conflicts=meaningConflicts(rows,existing);
    const result=rows.map((r,i)=>{
      const checked=authoredWord({...r,unit:unit.value,accept:String(r.aliases||'').split(/[,，]/).map(a=>a.trim()).filter(Boolean).map(en=>({en,inSentence:false}))},course.units||[]);
      const problem=fileRowProblem(r);if(problem)checked.errors.push(problem);
      if(conflicts.has(i))checked.errors.push(conflicts.get(i));
      panel.querySelectorAll('[data-review-error]')[i].textContent=checked.errors.join('；');errors+=checked.errors.length;return checked.word;
    });
    $('ec-import').disabled=busy||reading||!rows.length||errors>0||rows.length>300||(groupIndex>=0&&!acknowledged);
    $('ec-review-message').textContent=rows.length>300?'一次最多 300 筆，請分批':errors?'請修正標示的資料':'資料確認後即可匯入；已存在的英文不覆蓋。';
    return !reading&&rows.length&&rows.length<=300&&!errors&&(groupIndex<0||acknowledged)?result:null;
  }
  $('ec-parse').onclick=()=>{
    if(busy||reading)return;
    groupIndex=-1;acknowledged=false;
    const nonempty=source.value.split(/\r?\n/).filter(l=>l.trim());
    rows=nonempty.flatMap(line=>{
      const parsed=parsePastedWords(line,course.id);
      return parsed.length?parsed.map(({en,zh,pos,ex,phonetic})=>({en,zh,pos,ex,phonetic})):[{en:line.trim(),unparsed:true}];
    });
    if(!rows.length)rows.push({});
    render();
  };
  source.oninput=()=>{if(!busy&&groupIndex<0&&$('ec-import')){rows=[];panel.textContent='原文已修改，請重新解析。';}};
  unit.onchange=()=>{if($('ec-import'))validate();};
}
