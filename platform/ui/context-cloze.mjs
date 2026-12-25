// 沿用課程作答框；不朗讀完整例句或英文答案，作答前也不把答案放進 DOM。
import { esc } from '../core/dom.mjs';
import { contextCloze, contextAnswer } from '../features/context-cloze.mjs';
import { finishCommon, markOk } from './questions.mjs';
export function renderContextCloze(env) {
  const { box, actions, word } = env, q = contextCloze(word);
  box.dataset.done = '';
  if (!q) {
    box.innerHTML = '<div class="qbox notice warn" id="context-unavailable">這個字的例句不適合挖空，請返回字表重新選擇。這題不會算錯。</div>';
    actions.innerHTML = '';
    return;
  }
  box.innerHTML = `<div class="qbox" data-qtype="context"><p class="dim">閱讀例句，填入本課單字。</p><p class="prompt" id="context-sentence" lang="en">${esc(q.before)}<span class="pill" aria-label="空格">＿＿＿＿</span>${esc(q.after)}</p><div class="notice" id="context-cue"><b>${esc(q.zh)}</b> <span class="dim">${esc(q.pos)}</span></div><input class="spell-in" id="context-input" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="填入單字" lang="en" data-answer><div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = '<button class="gpill sun" id="context-check" type="button">檢查答案</button>';
  const inp = box.querySelector('#context-input');
  const check = () => {
    const given=inp.value.trim();
    if (!given || box.dataset.done === '1') return;
    box.dataset.done='1';
    const ok=contextAnswer(word,given);
    env.onRecord(ok,given);
    inp.disabled=true; markOk(env,inp,ok,['ok','no']);
    finishCommon(env,ok,ok?'答對了！':`正確答案：<b lang="en">${esc(word.en)}</b>　${esc(word.zh)}`);
  };
  actions.querySelector('#context-check').onclick=check;
  inp.onkeydown=e=>{if(e.key==='Enter')check();};
}
