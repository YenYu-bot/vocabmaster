// 視覺辨識：先比較字形，再找配對，錯了重試；只留當輪結果，不寫正式分數或進度。
import { esc } from '../core/dom.mjs';
import { GLYPHS } from '../features/phonics-writing.mjs';
import { caseLetters, confusionLetters, letterShapeQuestions } from '../features/phonics-letter-shapes.mjs';
const glyph=c=>`<svg class="shape-svg" viewBox="0 0 48 96" aria-hidden="true" focusable="false"><path d="${GLYPHS[c]}" fill="none" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export function openLetterShapes(ctx,L,mode){
 const title=mode==='confuse'?'易混字母偵探':'大小寫配對',groups=confusionLetters(L),letters=caseLetters(L);
 const back=()=>ctx.go('#phonics-'+L.n,true),chip=['第 '+L.n+' 堂','只看字形'];
 let questions=[],i=0,first=0,missed=false;
 const frame=o=>{const p=ctx.frame.show({title,chip,info:'不計正式積分、不考發音',back,...o});p.root.querySelector('#g-tools').hidden=true;return p;};
 function study(){
  const p=frame({});
  p.box.innerHTML=`<div class="letter-shape-study"><h2>先觀察字形</h2><p class="dim">大寫與小寫是同一個字母的不同形狀。這裡只比較字形，不測字母音。</p><div class="shape-study-grid">${mode==='confuse'?groups.map(g=>`<div class="shape-pair"><div class="shape-two">${g.letters.map(c=>`<span aria-label="${c}">${glyph(c)}</span>`).join('')}</div><p>${esc(g.tip)}</p></div>`).join(''):letters.map(c=>`<div class="shape-pair"><div class="shape-two"><span aria-label="${c.toUpperCase()}">${glyph(c.toUpperCase())}</span><span aria-label="${c}">${glyph(c)}</span></div></div>`).join('')}</div></div>`;
  p.actions.innerHTML='<button class="gpill sun" type="button" id="shape-start">開始配對</button>';
  p.actions.querySelector('button').onclick=()=>{questions=letterShapeQuestions(L,mode);i=0;first=0;missed=false;if(questions.length)ask();else back();};
 }
 function ask(){
  if(i>=questions.length)return result();
  const q=questions[i],p=frame({i,n:questions.length}),token=ctx.token.capture();
  p.box.innerHTML=`<div class="shape-question"><p class="dim">看大寫，找出同一個字母的小寫</p><div class="shape-target" lang="en" aria-label="大寫 ${q.uppercase}">${glyph(q.uppercase)}<strong>${q.uppercase}</strong></div>
   <div class="shape-options" role="group" aria-label="小寫字母選項">${q.options.map((c,k)=>`<button class="shape-choice" data-letter="${c}" data-color="${k}" type="button" aria-label="小寫 ${c}">${glyph(c)}<span class="shape-mark"></span></button>`).join('')}</div><p role="status" id="shape-feedback" class="feedback">選一張字母卡。</p></div>`;
  let done=false;
  p.box.querySelectorAll('[data-letter]').forEach(b=>b.onclick=()=>{
   if(done||!token.alive()||b.disabled)return;
   const good=b.dataset.letter===q.letter,fb=p.box.querySelector('#shape-feedback');
   if(!good){missed=true;b.classList.add('bad');b.disabled=true;b.querySelector('.shape-mark').textContent='再試';fb.className='feedback bad';fb.textContent=q.tip?'先看不同處：'+q.tip:'這不是同一個字母，再選一次。';return;}
   done=true;if(!missed)first++;
   p.box.querySelectorAll('[data-letter]').forEach(x=>x.disabled=true);b.classList.add('ok');b.querySelector('.shape-mark').textContent='配對成功';
   fb.className='feedback ok';fb.textContent='配對成功！'+(q.tip?' '+q.tip:'');
   p.actions.innerHTML='<button class="gpill sun" id="shape-next" type="button">'+(i===questions.length-1?'看這輪結果':'下一個')+'</button>';
   p.actions.querySelector('button').onclick=()=>{if(!token.alive())return;i++;missed=false;ask();};
  });
 }
 function result(){
  const p=frame({i:questions.length,n:questions.length});
  p.box.innerHTML=`<div id="shape-result"><h2>全部配對完成</h2><div class="big-score" id="shape-score">${first} / ${questions.length}</div><p>這是本輪第一次選對的題數；選錯後仍要完成配對。沒有加分、沒有雲端紀錄，也不是字母音過關。</p></div>`;
  p.actions.innerHTML='<button class="gpill sun" id="shape-again" type="button">再練一輪</button><button class="gpill" id="shape-back" type="button">回這堂</button>';
  p.actions.querySelector('#shape-again').onclick=study;p.actions.querySelector('#shape-back').onclick=back;
 }
 study();
}
