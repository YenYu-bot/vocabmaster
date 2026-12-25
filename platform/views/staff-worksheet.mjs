import { esc, modal } from '../core/dom.mjs';
import { courseUnits, unitIds } from '../features/course-select.mjs';
import { buildWorksheet } from '../features/worksheet.mjs';
import { PRINT_DIRS } from '../../modules/vocab-print.js';

// Static printable questions are not confidential server exams.
export function openStaffWorksheet(ctx,course,words){
  ctx.closeWorksheet?.();
  const {doc,win}=ctx,epoch=ctx.state.epoch;
  let preview=null, clearPrint=null;
  const leave=()=>{if(win.location.hash!=='#staff-edit')m.close();};
  const units=courseUnits(course,words);
  const m=modal(doc,`<h2>列印教材・${esc(course.name)}</h2><p class="dim">${ctx.synthetic?'合成試跑，不是正式保密考試。':'僅供老師列印教學用，非保密線上考試；教材若已修改，請關閉後重開。'}選單元後先產生預覽；小考卷與答案卷採同一次出題。</p>
    <fieldset><legend>範圍</legend>${units.map(u=>`<label class="print-choice"><input type="checkbox" data-print-unit value="${esc(u.id)}" checked> ${esc(u.name)}（${new Set(unitIds(u)).size} 字）</label>`).join('')||'<p>沒有可列印的單元。</p>'}</fieldset>
    <fieldset><legend>列印內容</legend><label class="print-choice"><input type="checkbox" id="wp-list" checked> 單字表</label>
    <label class="print-choice"><input type="checkbox" id="wp-ex"> 單字表包含例句</label><label class="print-choice"><input type="checkbox" id="wp-quiz" checked> 小考卷</label><label class="print-choice"><input type="checkbox" id="wp-answer" checked> 答案卷</label></fieldset>
    <label class="field"><span>方向</span><select id="wp-dir">${Object.entries(PRINT_DIRS).map(([key,label])=>`<option value="${key}">${esc(label)}</option>`).join('')}</select></label>
    <label class="field"><span>小考題數（0＝全部；1～50）</span><input id="wp-count" type="number" min="0" max="50" step="1" value="0"></label>
    <p id="wp-status" role="status">先產生預覽。</p><div class="row"><button class="btn ghost" type="button" id="wp-generate">產生預覽</button><button class="btn" type="button" id="wp-print" disabled>列印</button><button class="btn ghost" type="button" data-close>關閉</button></div>
    <div id="wp-preview" class="worksheet-preview"></div>`,{onClose:()=>{preview=null;clearPrint?.();win.removeEventListener('hashchange',leave);ctx.closeWorksheet=null;}});
  const $=id=>m.el.querySelector('#'+id),active=()=>m.el.isConnected&&ctx.state.epoch===epoch&&win.location.hash==='#staff-edit'&&doc.getElementById('ec-course')?.dataset.course===course.id;
  ctx.closeWorksheet=m.close;win.addEventListener('hashchange',leave);
  function invalidate(){preview=null;$('wp-preview').replaceChildren();$('wp-print').disabled=true;$('wp-status').textContent='條件已變更，請重新產生預覽。';}
  m.el.querySelectorAll('input,select').forEach(el=>{el.addEventListener('input',invalidate);el.addEventListener('change',invalidate);});
  $('wp-generate').onclick=()=>{
    if(!active())return;
    const options={formal:!ctx.synthetic,picked:[...m.el.querySelectorAll('[data-print-unit]:checked')].map(el=>el.value),list:$('wp-list').checked,ex:$('wp-ex').checked,quiz:$('wp-quiz').checked,answer:$('wp-answer').checked,dir:$('wp-dir').value,count:$('wp-count').value.trim()===''?NaN:Number($('wp-count').value)};
    const next=buildWorksheet(course,words,options);
    if(next.error){invalidate();$('wp-status').textContent=next.error;return;}
    preview=next;$('wp-preview').innerHTML=next.html;
    $('wp-status').textContent=`已產生 ${next.scope.words.length} 字；${options.quiz||options.answer?`實際 ${next.items.length} 題`:'不含測驗'}。`;
    $('wp-print').disabled=false;
  };
  $('wp-print').onclick=()=>{
    if(!active()||!preview)return;
    // Print only the captured, explicitly reviewed snapshot, never the last report.
    clearPrint?.();doc.getElementById('platform-print-sheet')?.remove();
    const box=doc.createElement('div');box.id='platform-print-sheet';box.innerHTML=preview.html;
    doc.body.append(box);doc.body.classList.add('printing-platform-sheet');
    const done=()=>{doc.body.classList.remove('printing-platform-sheet');box.remove();win.removeEventListener('afterprint',done);clearPrint=null;};clearPrint=done;
    win.addEventListener('afterprint',done);
    try{win.print();}catch(e){done();$('wp-status').textContent='瀏覽器無法列印，請再試一次。';}
  };
}
