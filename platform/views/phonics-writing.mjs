// 只存當下記憶體：手指、滑鼠、筆皆可；離開、換帳號或重新整理不保存手寫。
import { esc } from '../core/dom.mjs';
import { GLYPHS } from '../features/phonics-writing.mjs';
export function openPhonicsWriting(ctx,L,targets){
  if(!L?.set||!targets.length)return;
  let index=0,showGuide=true,pen=3;
  const back=()=>ctx.go('#phonics-'+L.n,true);
  function render(){
    const target=targets[index],width=Math.max(220,target.text.length*48+24);
    const parts=ctx.frame.show({title:'四線格寫字板',i:index,n:targets.length,chip:['第 '+L.n+' 堂',target.kind==='letter'?'大小寫':'本課單字'],info:'只練習，不計分',back});
    const start=(width-target.text.length*48)/2;
    parts.root.querySelector('#g-tools').hidden=true;
    parts.box.innerHTML=`<div class="write-pad"><p class="dim">先看字形，再沿四線格書寫。用手指、滑鼠或觸控筆；不會辨識筆順或評分。</p>
      <div id="writing-target" class="write-target" lang="en">${esc(target.text)}</div><p id="writing-meaning">${esc(target.zh||'')}</p>
      <div class="row write-controls"><button class="btn ghost small" id="write-guide" aria-pressed="${showGuide}" type="button">${showGuide?'隱藏提示':'顯示提示'}</button><label>筆粗 <select id="write-pen"><option value="2">細</option><option value="3">中</option><option value="5">粗</option></select></label><button class="btn ghost small" id="write-undo" disabled type="button">上一步</button><button class="btn ghost small" id="write-clear" type="button">清空重寫</button></div>
      <p class="dim">長字可在書寫區下方左右滑動；紅線是基線。</p><div class="write-scroll" id="write-scroll"><svg id="writing-board" viewBox="0 0 ${width} 100" style="--board-min:${Math.round(width*1.25)}px" role="img" aria-label="四線格書寫區">
      <rect width="${width}" height="100" fill="#fff"/>${[14,38,62,86].map((y,i)=>`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="${i===2?'#d34953':'#a5b3c8'}" stroke-width=".7" ${i===1?'stroke-dasharray="4 3"':''}/>`).join('')}
      <g id="writing-guide" fill="none" stroke="#b8c8e3" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${[...target.text].map((c,i)=>`<path d="${GLYPHS[c]}" transform="translate(${start+i*48} 0)"/>`).join('')}</g><g id="writing-ink" fill="none" stroke="#234c88" stroke-linecap="round" stroke-linejoin="round"></g></svg></div>
      <p class="dim" role="status" id="write-status">沒有自動評分，離開不保存筆跡。</p></div>`;
    parts.actions.innerHTML=`<button class="gpill" id="write-prev" type="button" ${index?'':'disabled'}>上一個</button><button class="gpill sun" id="write-next" type="button">${index===targets.length-1?'回本堂':'下一個'}</button>`;
    const $=id=>parts.box.querySelector('#'+id),svg=$('writing-board'),guide=$('writing-guide'),ink=$('writing-ink'),undo=$('write-undo'),status=$('write-status');
    const updateGuide=()=>{guide.style.display=showGuide?'':'none';$('writing-target').textContent=showGuide?target.text:'想一想，試著自己寫';$('write-guide').textContent=showGuide?'隱藏提示':'顯示提示';$('write-guide').setAttribute('aria-pressed',String(showGuide));};
    updateGuide();$('write-pen').value=String(pen);
    $('write-guide').onclick=()=>{showGuide=!showGuide;updateGuide();};
    $('write-pen').onchange=e=>{pen=Number(e.target.value);};
    let active=null,stroke=null,points=0;
    const finish=()=>{active=null;stroke=null;points=0;undo.disabled=!ink.children.length;};
    const point=e=>{const m=svg.getScreenCTM();if(!m)return null;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return [Math.max(0,Math.min(width,p.x)).toFixed(1),Math.max(0,Math.min(100,p.y)).toFixed(1)];};
    svg.addEventListener('pointerdown',e=>{
      if(active!==null||e.button!==0&&!['touch','pen'].includes(e.pointerType)||ink.children.length>=160)return;
      const p=point(e);if(!p)return;e.preventDefault();active=e.pointerId;points=1;
      stroke=ctx.doc.createElementNS('http://www.w3.org/2000/svg','path');
      stroke.setAttribute('stroke-width',String(pen));stroke.setAttribute('d',`M ${p.join(' ')} l .1 0`);
      ink.append(stroke);svg.setPointerCapture?.(active);undo.disabled=false;status.textContent='正在書寫，不計分。';
    });
    svg.addEventListener('pointermove',e=>{if(e.pointerId!==active||!stroke||points>=1400)return;const p=point(e);if(!p)return;e.preventDefault();stroke.setAttribute('d',stroke.getAttribute('d')+' L '+p.join(' '));points++;});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(event,e=>{if(e.pointerId===active)finish();});
    undo.onclick=()=>{finish();ink.lastElementChild?.remove();undo.disabled=!ink.children.length;status.textContent='已退一步。';};
    $('write-clear').onclick=()=>{finish();ink.replaceChildren();undo.disabled=true;status.textContent='已清空，可以重寫。';};
    parts.actions.querySelector('#write-prev').onclick=()=>{if(index>0){index--;showGuide=true;render();}};
    parts.actions.querySelector('#write-next').onclick=()=>{if(index+1<targets.length){index++;showGuide=true;render();}else back();};
    ctx.frame.onCleanup(finish);
  }
  render();
}
