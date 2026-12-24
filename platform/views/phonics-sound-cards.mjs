// 老師可念／學生口型觀察：不播未授權獨立音，只提供完整例字裝置示範。
import { esc } from '../core/dom.mjs';
import { picSpan } from '../ui/picture.mjs';
export function openSoundCards(ctx,L,cards){
 if(!L?.set||!cards.length)return;
 let i=0;
 const back=()=>ctx.go('#phonics-'+L.n,true);
 function render(){
  const c=cards[i],p=ctx.frame.show({title:'拼法與口型提示卡',i,n:cards.length,chip:['第 '+L.n+' 堂','老師示範'],info:'不播放未核定的獨立音、不評分',back});p.root.querySelector('#g-tools').hidden=true;
  const example=(w,k)=>`<div class="sound-example">${picSpan(w.en,'sound-pic')}<b lang="en">${esc(w.en)}</b><span class="dim">${esc(w.zh||'中文待確認')}</span>${w.canSpeak?`<button class="btn ghost small" type="button" data-sound-word="${k}">🔊 聽整字</button>`:'<span class="dim">多音或需語境，請老師示範</span>'}</div>`;
  p.box.innerHTML=`<div class="sound-card"><div class="sound-rule"><span class="pill">拼法</span><h2 lang="en" id="sound-label">${esc(c.label)}</h2><span class="pill">音標（教案）</span><strong lang="en" id="sound-ipa">/${esc(c.ipa)}/</strong></div>
   <div class="grid g2 sound-details"><div><h3>口型提示</h3><p>${esc(c.mouth)}</p></div><div><h3>拼法規則</h3><p>${esc(c.note)}</p></div></div>
   <div class="notice">注音類比只是口型提示，不代表英語音完全相同；口音與例外請老師示範。獨立字母音、子音組合尚未核定錄音，這裡不播放替代音。</div>
   <h3>本課可見例字</h3><div class="sound-examples">${c.examples.slice(0,2).map((w,k)=>example(w,k)).join('')||'<p class="dim">這班沒有可見的原教案例字，請老師用口型示範。</p>'}</div>
   ${c.examples.length>2?`<details><summary>其他 ${c.examples.length-2} 個例字</summary><div class="sound-examples">${c.examples.slice(2).map((w,k)=>example(w,k+2)).join('')}</div></details>`:''}
   <p id="sound-card-status" role="status" class="dim">整字為裝置英文語音示範，並非授權真人錄音。</p></div>`;
  p.actions.innerHTML=`<button class="gpill" id="sound-prev" type="button" ${i===0?'disabled':''}>上一個</button><button class="gpill sun" id="sound-next" type="button">${i===cards.length-1?'回本堂':'下一個'}</button>`;
  const token=ctx.token.capture(),status=p.box.querySelector('#sound-card-status');let playing=false;
  p.box.querySelectorAll('[data-sound-word]').forEach(b=>b.onclick=async()=>{
   const w=c.examples[Number(b.dataset.soundWord)];if(playing||!token.alive()||!w?.canSpeak)return;
   playing=true;b.disabled=true;status.textContent='播放整字示範中…';let ok=false;try{ok=await ctx.audio.speakReal(w.en);}catch{}
   if(!token.alive())return;playing=false;b.disabled=false;status.textContent=ok?'整字示範播放完畢。':'未能播放英文語音，請重試或請老師示範。';
  });
  p.actions.querySelector('#sound-prev').onclick=()=>{if(i>0){i--;render();}};
  p.actions.querySelector('#sound-next').onclick=()=>{if(i+1<cards.length){i++;render();}else back();};
  ctx.frame.onCleanup(()=>ctx.audio.cancel());
 }
 render();
}
