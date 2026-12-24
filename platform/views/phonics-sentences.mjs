// 單句朗讀：原課例句，先自己念再播裝置示範。不錄音、不批改、不存作答。
import { esc } from '../core/dom.mjs';
import { sentenceParts,sentencePlayback } from '../features/phonics-sentences.mjs';
export function openPhonicsSentences(ctx,L,sentences){
 if(!L?.set||!sentences.length)return;
 let i=0;
 const back=()=>ctx.go('#phonics-'+L.n,true);
 function render(){
  const sentence=sentences[i],parts=sentenceParts(sentence,L,ctx.state.words);
  const p=ctx.frame.show({title:'原課句子朗讀',i,n:sentences.length,chip:['第 '+L.n+' 堂','先自己讀'],info:'裝置示範，不評分',back});
  p.root.querySelector('#g-tools').hidden=true;
  p.box.innerHTML=`<div class="sentence-page"><p class="dim">先自己念一遍，再聽整句示範；也可以點句子中的字。這裡不會錄音或判斷發音。</p>
    <div class="sentence-text" id="sentence-text" lang="en" aria-label="${esc(sentence)}">${parts.map((part,k)=>part.word?`<button type="button" class="sentence-word ${part.target?'target':''} ${part.sight?'sight':''}" data-sentence-part="${k}" aria-label="聽 ${esc(part.text)}">${esc(part.text)}</button>`:esc(part.text)).join('')}</div>
    <div class="row sentence-legend"><span class="pill">藍色：本堂可見單字</span><span class="pill ok">綠底線：已教高頻字</span></div>
    <button class="btn wide" id="sentence-play" type="button">🔊 聽整句示範</button><p id="sentence-status" role="status" class="dim">使用裝置英文語音，並非真人錄音；讀音尚需老師確認。</p></div>`;
  p.actions.innerHTML=`<button class="gpill" id="sentence-prev" type="button" ${i===0?'disabled':''}>上一句</button><button class="gpill sun" id="sentence-next" type="button">${i+1===sentences.length?'回本堂':'下一句'}</button>`;
  const token=ctx.token.capture(),status=p.box.querySelector('#sentence-status');
  let playing=false;
  async function play(text,btn){
    if(playing||!token.alive())return;
    playing=true;btn.disabled=true;status.textContent=text===sentence?'播放整句示範中…':'播放單字示範中…';
    let ok=false;try{ok=await ctx.audio.speakReal(text,{timeoutMs:Math.max(8000,text.split(/\s+/).length*1200+3000)});}catch{}
    if(!token.alive())return;
    playing=false;btn.disabled=false;status.textContent=ok?'示範播放完畢。請跟著讀一遍。':'這台裝置沒有成功播放英文語音，請再試一次或請老師示範。';
  }
  p.box.querySelector('#sentence-play').onclick=e=>play(sentence,e.currentTarget);
  p.box.querySelectorAll('[data-sentence-part]').forEach(b=>b.onclick=()=>play(sentencePlayback(parts[Number(b.dataset.sentencePart)].text,sentence),b));
  p.actions.querySelector('#sentence-prev').onclick=()=>{if(i>0){i--;render();}};
  p.actions.querySelector('#sentence-next').onclick=()=>{if(i+1<sentences.length){i++;render();}else back();};
  ctx.frame.onCleanup(()=>ctx.audio.cancel());
 }
 render();
}
