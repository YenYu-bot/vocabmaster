// 合成教師題卡，現有人工評量表負責登記。不得當成正式保密考試或自動評分。
import { esc } from '../core/dom.mjs';
export function openTeacherPrompts(ctx,plan,back){
 let partIndex=0,itemIndex=0;
 function draw(){
  const part=plan.parts[partIndex],q=part.questions[itemIndex],p=ctx.frame.show({title:plan.title+'・教師題卡',i:itemIndex,n:part.paper?undefined:part.questions.length,chip:['合成出題示範',part.label],info:'教師專用，揭曉時勿讓學生看',back});
  p.root.querySelector('#g-tools').hidden=true;
  p.box.innerHTML=`<div class="teacher-prompt-page"><p class="notice warn">此為合成教師題卡，不是保密或正式考試。老師實際評量後回登記頁填題數，不自動計分。</p>
    <label>評量項目 <select id="teacher-prompt-part">${plan.parts.map((x,k)=>`<option value="${k}" ${k===partIndex?'selected':''}>${esc(x.label)}（${x.max}題）</option>`).join('')}</select></label>
    <p class="dim">${esc(part.hint)}；達標 ${part.min}/${part.max}。</p>
    <div class="teacher-prompt-card" id="teacher-prompt-text" lang="en">${esc(part.paper?'請學生在紙上默寫 a～z 小寫。':q.prompt)}</div>
    ${q?.unseen?'<p class="dim">原課未教字池；不能證明個別學生從未見過。</p>':''}
    ${q?.audio?'<button class="btn ghost" id="teacher-prompt-audio" type="button">播放完整單字（教師操作）</button>':''}
    <button class="btn" id="teacher-prompt-reveal" type="button">揭曉教師參考</button>
    <div class="notice" id="teacher-prompt-answer" hidden></div><p role="status" id="teacher-prompt-status" class="dim">不會自動保存題目或成績。</p></div>`;
  p.actions.innerHTML=`<button class="gpill" id="teacher-prompt-prev" type="button" ${!itemIndex?'disabled':''}>上一題</button><button class="gpill sun" id="teacher-prompt-next" type="button" ${part.paper||itemIndex===part.questions.length-1?'disabled':''}>下一題</button><button class="gpill" id="teacher-prompt-back" type="button">回登記評量</button>`;
  const token=ctx.token.capture(),$=id=>p.box.querySelector('#'+id);
  $('teacher-prompt-part').onchange=e=>{partIndex=Number(e.target.value);itemIndex=0;draw();};
  $('teacher-prompt-reveal').onclick=()=>{const box=$('teacher-prompt-answer');box.hidden=false;box.textContent=part.paper?'老師依序核對 a 到 z 的26個小寫。':q.answer;};
  $('teacher-prompt-audio')?.addEventListener('click',async e=>{
   const b=e.currentTarget;b.disabled=true;const status=$('teacher-prompt-status');status.textContent='整字裝置語音示範中…';let ok=false;try{ok=await ctx.audio.speakReal(q.audio);}catch{}if(!token.alive())return;
   b.disabled=false;status.textContent=ok?'播放完畢；請老師實際評分。':'未能播放，請老師示範。';
  });
  p.actions.querySelector('#teacher-prompt-prev').onclick=()=>{if(itemIndex>0){itemIndex--;draw();}};
  p.actions.querySelector('#teacher-prompt-next').onclick=()=>{if(itemIndex+1<part.questions.length){itemIndex++;draw();}};
  p.actions.querySelector('#teacher-prompt-back').onclick=back;
  ctx.frame.onCleanup(()=>ctx.audio.cancel());
 }
 draw();
}
