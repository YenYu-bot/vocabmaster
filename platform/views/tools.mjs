// 工具鈕（老師朗讀、寫入紀錄、重設合成資料）、操作說明、老師端畫面。
import { esc, modal, toast } from '../core/dom.mjs';

// 老師朗讀的字一律透過資料層送、讀：送的人要是這班的學生，讀的人要是這班的老師或主管（features/access.mjs）。
// 考試不送（views/course-run.mjs 的考試題目 postCue＝null），開考時還會清掉之前練習留下的字。
// 合成版存在這台瀏覽器的共用儲存，學生讀得到——所以只能放練習的字；正式版還沒有安全的跨裝置做法。
// 送不出去要說（老師畫面會停在上一題的字）；學生畫面照舊不顯示要唸的字
export const postCue = (ctx, word) => {
  const c = ctx.state.account && ctx.state.classInfo?.id; if (!c || !ctx.adapter.postReadAloudCue) return;
  const failed = () => toast(ctx.doc, '這一題沒有送到老師朗讀畫面，請再按一次播放，或改用裝置語音', 4000);
  try { Promise.resolve(ctx.adapter.postReadAloudCue(c, word)).catch(failed); } catch { failed(); }
};
export const clearCue = ctx => { try { ctx.adapter.clearReadAloudCue && ctx.adapter.clearReadAloudCue(); } catch {} };
const examOpen = ctx => !!(ctx.state.account && ctx.courseRun?.examOpen?.());

export function createTools(ctx) {
  const { doc } = ctx;
  const panel = () => doc.getElementById('tools-panel');
  const btn = () => doc.getElementById('tools-btn');
  const close = () => { panel().hidden = true; btn().setAttribute('aria-expanded', 'false'); };
  function voiceSettings(exam=false){
    const busy=exam||ctx.frame.isOpen();
    const list=ctx.audio.voices(),pref=ctx.audio.voicePreference;
    return `<section class="voice-settings"><h3>英文發音</h3><label for="voice-choice">裝置英文語音</label><select id="voice-choice" ${busy?'disabled':''}><option value="" ${!list.some(v=>v.key===pref)?'selected':''}>自動選擇（優先美式）</option>${list.map(v=>`<option value="${esc(v.key)}" ${v.key===pref?'selected':''}>${esc(v.name)} · ${esc(v.lang)}</option>`).join('')}</select><p class="dim" id="voice-current">${list.find(v=>v.selected)?'目前使用：'+esc(list.find(v=>v.selected).name):'這台裝置尚未提供可選英文語音，請確認系統語音設定。'}</p><div class="row"><button class="btn ghost small" type="button" id="voice-test" ${busy?'disabled':''}>試聽 cat / ship / cake</button><button class="btn ghost small" id="voice-refresh" type="button" ${busy?'disabled':''}>更新語音清單</button></div><p class="dim" id="voice-result" role="status">完整單字使用裝置語音。字母音等獨立音素只使用已授權且核對過的錄音。</p></section>`;
  }
  function bindVoice(){
    panel().querySelector('#voice-choice')?.addEventListener('change',e=>{ctx.audio.setVoicePreference(e.target.value);render();});
    panel().querySelector('#voice-refresh')?.addEventListener('click',render);
    panel().querySelector('#voice-test')?.addEventListener('click',async e=>{if(examOpen(ctx)||ctx.frame.isOpen())return;const b=e.currentTarget,out=panel().querySelector('#voice-result');b.disabled=true;out.textContent='正在試聽…';try{const ok=await ctx.audio.speakReal('cat. ship. cake.',{timeoutMs:12000});if(!out.isConnected)return;out.textContent=ok?'播放完成。請比較聲音的清晰度，若不理想請換另一個英文語音。':'未能完成播放，請更新清單或更換語音。';}finally{if(b.isConnected)b.disabled=false;}});
  }
  const render = () => {
    if(!ctx.synthetic){
      panel().innerHTML='<h3>工具</h3>'+voiceSettings(examOpen(ctx))+'<p class="dim">跨裝置老師朗讀尚未開放。</p><div class="row"><a class="btn ghost small" href="#login" id="tools-login">帳號／登出</a><button class="btn small" id="tools-close" type="button">關閉</button></div>';
      panel().querySelector('#tools-close').onclick=close;panel().querySelector('#tools-login').onclick=close;bindVoice();return;
    }
    const uid = ctx.state.account?.id;
    const log = uid && ctx.adapter.writeLog ? ctx.adapter.writeLog(uid) : [];
    const exam = examOpen(ctx);
    if (exam && ctx.audio.teacher) ctx.audio.teacher = false;
    panel().innerHTML = `<h3>工具</h3>${voiceSettings(exam)}
      <div class="field"><label><input type="checkbox" id="teacher-mode" ${ctx.audio.teacher ? 'checked' : ''} ${exam ? 'disabled aria-describedby="teacher-exam-note"' : ''}> 老師朗讀模式</label><span class="dim">裝置沒有英文語音時，由老師唸，學生再作答。學生畫面不顯示要唸的字。</span>
        ${exam ? '<span class="notice warn" id="teacher-exam-note">考試中不能用老師朗讀：要唸的字就是答案。請用裝置語音；沒有聲音請告訴老師換一台裝置。交卷以後才能再打開。</span>' : ''}</div>
      ${ctx.audio.teacher ? '<p class="dim" id="teacher-where">要唸的字只在老師端的「老師朗讀」畫面：老師用自己的老師帳號登入，在學生進度頁打開。學生帳號打不開。</p>' : ''}
      <h3 style="margin-top:8px">這個帳號寫入資料層的紀錄（合成資料）</h3>
      <div class="log" id="writes">${esc(log.map(x => new Date(x.at).toLocaleTimeString('zh-TW', { hour12: false }) + '  ' + x.fields.join(', ')).join('\n') || '（還沒有）')}</div>
      <div class="row" style="margin-top:10px"><a class="btn ghost small" href="#login" id="tools-login">切換帳號</a><button class="btn ghost small" id="tools-help" type="button">操作說明</button><button class="btn ghost small" id="reset" type="button">重設合成資料</button><button class="btn small" id="tools-close" type="button">關閉</button></div>`;
    panel().querySelector('#teacher-mode').onchange = e => {
      // 考試中：就算開關被硬打開也不理（畫面上本來就按不了）
      if (examOpen(ctx)) { ctx.audio.teacher = false; toast(doc, '考試中不能用老師朗讀'); return render(); }
      ctx.audio.teacher = e.target.checked; toast(doc, ctx.audio.teacher ? '已切到老師朗讀' : '已切回裝置語音'); render();
    };
    panel().querySelector('#reset').onclick = () => { ctx.adapter.resetAll && ctx.adapter.resetAll(); ctx.audio.teacher = false; close(); toast(doc, '合成資料已重設'); ctx.restart(); };
    panel().querySelector('#tools-close').onclick = close;
    panel().querySelector('#tools-login').onclick = close;
    panel().querySelector('#tools-help').onclick = () => { close(); help(); };bindVoice();
  };
  const open = () => { if (panel().hidden) { render(); panel().hidden = false; btn().setAttribute('aria-expanded', 'true'); } else close(); };
  btn().onclick = open;
  const help = () => modal(doc, `<h2>操作說明</h2><ul class="list">
     <li><b>今日任務</b>背誦 → 測驗 → 訂正 → 結果。測驗第一次答對每題 10 分，訂正不加分。中途離開或重新整理，會從中斷處接著做。</li>
     <li><b>聽完才作答</b>要聽的題目，聲音播完才能作答；沒播完不算錯，可以再聽一次或請老師朗讀。</li>
     <li><b>課程練習</b>點書背選課本，勾單元或發音規則組，先學單字，再選練習、遊戲、單元闖關或考試。都不加正式積分、不改複習排程；考試考完寫一次考試紀錄。中途重新整理可以接著做。</li>
     <li><b>自然拼讀</b>點書背選段，點一堂，照①先學單字 ②練習 ③挑戰走。字母音只用授權真人錄音，還沒確認的音只能練習、不計成績。中途重新整理會接著做。</li>
     <li><b>我的學習</b>單字本（搜尋這班的字、加入複習本）、複習本、錯字本（待訂正、複習排程、錯題紀錄）、積分與考試紀錄、排名、成就、拼讀技能。都只列這一班的。</li>
     <li><b>老師端</b>用合成老師或主管帳號登入（切換帳號）：學生進度、易錯字、考試紀錄、課程指派、拼讀技能。老師只看得到自己負責的班。</li>
     <li><b>工具</b>右上角（遊戲中在上方列）：老師朗讀模式、寫入紀錄、切換合成帳號、重設合成資料。</li></ul>
     <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" type="button" id="hp-ok" data-close>知道了</button></div>`);
  doc.getElementById('help-btn').onclick = help;
  return { open, close, help };
}

// 老師朗讀畫面（#teacher）：要用老師或主管帳號登入，而且只看得到自己負責的班的字（資料層 readAloudCue 檢查，不是只藏入口）。
// 學生帳號、沒登入、別班老師一律拒絕。考試不提供老師朗讀，這裡永遠不會出現考試的字。
const refuse = (ctx, why) => ctx.shell.show(`<div class="card notice warn" id="teacher-refused"><h1>看不到老師朗讀畫面</h1><p>${esc(why)}</p>
  <p class="dim">老師朗讀畫面要用老師或主管帳號登入，只看得到自己負責的班。考試不提供老師朗讀。</p><a class="btn" href="#home">回首頁</a></div>`, '');
export async function viewTeacher(ctx) {
  const epoch = ctx.state.epoch, staff = ctx.state.staff;
  if (!staff) return refuse(ctx, ctx.state.account ? '你現在是學生帳號。' : '還沒登入老師帳號。');
  let c = null;
  try { c = await ctx.adapter.readAloudCue(); }
  catch (e) { if (ctx.state.epoch === epoch) refuse(ctx, e && e.reason === 'other-class' ? '這一題是別班的，不是你負責的班。' : '這個帳號不能看老師朗讀畫面。'); return; }
  if (ctx.state.epoch !== epoch) return;
  ctx.shell.show(`<div class="stack" id="teacher-page"><div class="card"><p class="notice warn">老師朗讀畫面：請開在老師自己的手機或另一個分頁，不要投影給學生看。</p>
    <h1>現在要唸的字</h1><div class="cue-word" id="cue-word" lang="en">${c ? esc(c.word) : '（學生畫面還沒出題）'}</div>
    <p class="dim">學生畫面只會看到「請聽老師唸」。老師唸完，學生按「老師唸完了，開始作答」。</p>
    <p class="notice" id="teacher-no-exam">考試不提供老師朗讀：學生考試時用裝置語音，考試的字不會出現在這裡。跨裝置的老師朗讀之後接正式資料層、確認安全後再做。</p></div></div>`, '');
}
