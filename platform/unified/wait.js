/* 打開太慢、下載斷在一半時，不要一直停在同一行字。這一段放在大程式前面，下載到這裡就先跑。
   #wait：data-k=page 是網頁檔還沒下載完（大程式一跑就會換掉），data-k=link 是在等資料庫。8 秒先說明，20 秒給重新載入。
   連線斷在一半時瀏覽器不會通知網頁（12/29 在 Chromium 試過），所以靠時間；檔案收完了卻少一截，才會馬上說 */
(()=>{let el=null,at=0,step=0,end=false;
 const tick=()=>{const e=document.getElementById('wait');if(!e){el=null;return}if(e!==el){el=e;at=Date.now();step=0}
  const page=e.dataset.k==='page',s=(Date.now()-at)/1000,n=page&&end?3:s>=20?2:s>=8?1:0;if(n<=step)return;step=n;
  const w=page?'下載':'連線';e.innerHTML=`<p>${n===3?'網頁沒有下載完整，可能是網路斷了一下。':n===2?`${w}太久了，可能是網路慢或斷了。可以再等一下，或按「重新載入」。`:`網路比較慢，還在${w}，請再等一下。`}</p>${n>1?'<button type="button" class="btn go">重新載入</button>':''}`;
  const b=e.querySelector('button');if(b)b.onclick=()=>location.reload()};
 document.addEventListener('DOMContentLoaded',()=>{end=true;setTimeout(tick,300)});setInterval(tick,1000)})();
