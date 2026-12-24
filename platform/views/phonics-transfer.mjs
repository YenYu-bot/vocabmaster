// 新句遷移：只翻當前一句、先讀再聽示範。不是可信考試，不錄音、不儲存、不加分。
import { esc } from '../core/dom.mjs';
import { transferRound } from '../features/phonics-transfer.mjs';
export function openPhonicsTransfer(ctx,L){
 let round=transferRound(L),i=0;
 if(!round.length)return;
 const back=()=>ctx.go('#phonics-'+L.n,true),chip=['第 '+L.n+' 堂','新句自主試讀'];
 function frame(o){const p=ctx.frame.show({title:'新句遷移練習',chip,info:'先讀再聽，不評分',back,...o});p.root.querySelector('#g-tools').hidden=true;return p;}
 function draw(){
  if(i>=round.length)return result();
  const p=frame({i,n:round.length}),token=ctx.token.capture();
  let revealed=false,playing=false;
  p.box.innerHTML=`<div class="transfer-page"><p class="dim">這些是原課另列的遷移句，不在一般朗讀練習中。先翻一張，試著自己讀，再聽示範。看過後請當複習，不是正式過關。</p><button type="button" id="transfer-flip" class="transfer-cover"><span aria-hidden="true">🔎</span><b>第 ${i+1} 張新句卡</b><small>準備好了，翻開再讀</small></button><div hidden id="transfer-sentence" class="sentence-text" lang="en"></div><p role="status" id="transfer-status" class="dim">翻開前不顯示句子或播放示範。</p></div>`;
  p.actions.innerHTML='<button class="gpill" id="transfer-speak" type="button" disabled>聽整句示範</button><button class="gpill sun" id="transfer-next" type="button" disabled>下一張</button>';
  const flip=p.box.querySelector('#transfer-flip'),s=p.box.querySelector('#transfer-sentence'),speak=p.actions.querySelector('#transfer-speak'),next=p.actions.querySelector('#transfer-next'),status=p.box.querySelector('#transfer-status');
  next.textContent=i===round.length-1?'看練習結果':'下一張';
  flip.onclick=()=>{if(revealed||!token.alive())return;revealed=true;s.textContent=round[i];s.hidden=false;flip.hidden=true;speak.disabled=false;next.disabled=false;status.textContent='自己先讀，再聽示範。若有疑問請問老師。';};
  speak.onclick=async()=>{if(!revealed||playing||!token.alive())return;playing=true;speak.disabled=true;status.textContent='播放裝置英文語音示範…';let ok=false;try{ok=await ctx.audio.speakReal(round[i],{timeoutMs:Math.max(8000,round[i].split(/\s+/).length*1200+3000)});}catch{}
   if(!token.alive())return;playing=false;speak.disabled=false;status.textContent=ok?'示範播放完畢。這不是朗讀評分。':'沒有成功播放英文語音，請重試或請老師示範。';};
  next.onclick=()=>{if(!revealed||!token.alive())return;i++;draw();};
  ctx.frame.onCleanup(()=>ctx.audio.cancel());
 }
 function result(){const p=frame({i:round.length,n:round.length});p.box.innerHTML=`<div id="transfer-result"><h2>已翻完 ${round.length} 張新句卡</h2><p>是否能正確朗讀，需要老師實際聽學生念。這裡沒有錄音、朗讀成績、通關或積分。已看過的卡，下一輪只算複習。</p></div>`;p.actions.innerHTML='<button class="gpill sun" id="transfer-again" type="button">再練一輪</button><button class="gpill" id="transfer-back" type="button">回本堂</button>';p.actions.querySelector('#transfer-again').onclick=()=>{round=transferRound(L);i=0;draw();};p.actions.querySelector('#transfer-back').onclick=back;}
 draw();
}
