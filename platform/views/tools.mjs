// 工具鈕（老師朗讀、寫入紀錄、重設合成資料）、操作說明、老師端畫面。
import { esc, modal, toast } from '../core/dom.mjs';
import { CUE_KEY, readJSON, writeJSON } from '../data/store.mjs';

export const postCue = (ctx, word) => writeJSON(ctx.storage, CUE_KEY, { word, at: Date.now() });

export function createTools(ctx) {
  const { doc } = ctx;
  const panel = () => doc.getElementById('tools-panel');
  const btn = () => doc.getElementById('tools-btn');
  const close = () => { panel().hidden = true; btn().setAttribute('aria-expanded', 'false'); };
  const render = () => {
    const uid = ctx.state.account?.id;
    const log = uid && ctx.adapter.writeLog ? ctx.adapter.writeLog(uid) : [];
    panel().innerHTML = `<h3>工具</h3>
      <div class="field"><label><input type="checkbox" id="teacher-mode" ${ctx.audio.teacher ? 'checked' : ''}> 老師朗讀模式</label><span class="dim">裝置沒有英文語音時，由老師唸，學生再作答。學生畫面不顯示要唸的字。</span></div>
      ${ctx.audio.teacher ? '<p><a class="btn ghost small" href="#teacher" target="_blank" rel="noopener" id="open-teacher">開老師端畫面（另開分頁）</a></p><p class="dim">老師端畫面請開在老師自己的手機或另一個分頁，不要投影。</p>' : ''}
      <h3 style="margin-top:8px">這個帳號寫入資料層的紀錄（合成資料）</h3>
      <div class="log" id="writes">${esc(log.map(x => new Date(x.at).toLocaleTimeString('zh-TW', { hour12: false }) + '  ' + x.fields.join(', ')).join('\n') || '（還沒有）')}</div>
      <div class="row" style="margin-top:10px"><a class="btn ghost small" href="#login" id="tools-login">切換帳號</a><button class="btn ghost small" id="tools-help" type="button">操作說明</button><button class="btn ghost small" id="reset" type="button">重設合成資料</button><button class="btn small" id="tools-close" type="button">關閉</button></div>`;
    panel().querySelector('#teacher-mode').onchange = e => { ctx.audio.teacher = e.target.checked; toast(doc, ctx.audio.teacher ? '已切到老師朗讀' : '已切回裝置語音'); render(); };
    panel().querySelector('#reset').onclick = () => { ctx.adapter.resetAll && ctx.adapter.resetAll(); ctx.audio.teacher = false; close(); toast(doc, '合成資料已重設'); ctx.restart(); };
    panel().querySelector('#tools-close').onclick = close;
    panel().querySelector('#tools-login').onclick = close;
    panel().querySelector('#tools-help').onclick = () => { close(); help(); };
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

export function viewTeacher(ctx) {
  const c = readJSON(ctx.storage, CUE_KEY);
  ctx.shell.show(`<div class="stack"><div class="card"><p class="notice warn">老師端畫面：請開在老師自己的手機或另一個分頁，不要投影給學生看。</p>
    <h1>現在要唸的字</h1><div class="cue-word" id="cue-word" lang="en">${c ? esc(c.word) : '（學生畫面還沒出題）'}</div>
    <p class="dim">學生畫面只會看到「請聽老師唸」。老師唸完，學生按「老師唸完了，開始作答」。跨裝置同步之後接正式資料層再做。</p></div></div>`, '');
}
