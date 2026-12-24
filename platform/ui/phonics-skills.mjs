// 拼讀技能的題目畫面（照第 5 版原型 phStation）：字母音辨識、拼讀列車、換音列車、陌生字救援；另外四站在 ui/phonics-skills-more.mjs。
// 都放在統一的遊戲外框裡，聽的部分用 audioGate（播完才解鎖 [data-answer]），換題後舊的語音回呼、計時器都作廢（qtoken）。
// 一題可以一直試到對；第一次作答才算「第一次就答對」。試兩次還不會可以看答案（這題算沒過）。
// 陌生字救援：答完以前畫面上沒有這個字的拼法、中文、圖，也不唸整個字（只播一個一個的字母音）；答案只在 env.check / env.reveal 裡。
import { esc } from '../core/dom.mjs';
import { audioGate, speakBtnHtml } from './audio-gate.mjs';
import { picSpan } from './picture.mjs';
import { CONTEXT_NOTE } from '../features/homophones.mjs';

export const SOUND_FAIL = '字母音沒有播完，這題先不能作答，也不算錯。可以再聽一次，或請老師切到「老師朗讀」示範。';

// 同音字的中文語境（P1 複驗）：作答前就顯示，只收原本的拼法（item.context，features/phonics-items.mjs）
const contextHtml = env => (env.item && env.item.context && env.item.context.zh ? `<p class="ph-context" id="ph-context"><span class="ptag">中文意思</span> <b>${esc(env.item.context.zh)}</b> <span class="dim">（${esc(CONTEXT_NOTE)}）</span></p>` : '');

export function frame(env, prompt, label, body) {
  const { box } = env;
  box.dataset.done = '';
  box.innerHTML = `<div id="ph" data-skill="${esc(env.skill)}">${env.note ? `<p class="notice warn unscored" id="ph-unscored">${esc(env.note)}</p>` : ''}
    <p class="dim">${prompt}</p>${contextHtml(env)}${speakBtnHtml(label)}${body}<div class="feedback" aria-live="polite"></div></div>`;
  env.actions.innerHTML = '';
  return box.querySelector('#ph');
}

// 作答一次：答對 → 鎖住、顯示答案、只剩「下一題」；答錯 → 再試，試兩次以後可以看答案
export function settle(env, ph, ok, given, okHtml) {
  if (env.box.dataset.done === '1') return;
  const a = env.onAttempt(ok, given), fb = ph.querySelector('.feedback');
  if (ok) return done(env, ph, `答對了！${okHtml()}`, 'ok');
  fb.className = 'feedback bad'; fb.textContent = '再聽一次，試試看';
  if (a && a.tries >= 2 && !env.actions.querySelector('#ph-reveal')) {
    env.actions.innerHTML = '<button class="gpill" id="ph-reveal" type="button">看答案（這題算沒過）</button>';
    env.actions.querySelector('#ph-reveal').onclick = () => { if (env.box.dataset.done === '1') return; env.onReveal(); done(env, ph, `答案：${okHtml()}`, 'bad'); };
  }
}
function done(env, ph, html, cls) {
  env.box.dataset.done = '1';
  ph.querySelectorAll('[data-answer]').forEach(b => { b.disabled = true; });
  const fb = ph.querySelector('.feedback'); fb.className = 'feedback ' + cls; fb.innerHTML = html;
  env.afterAnswer && env.afterAnswer();
  const my = env.token.capture();
  env.actions.innerHTML = `<button class="gpill sun" id="g-next" type="button">${env.last ? '完成這一站' : '下一題'}</button>`;
  const n = env.actions.querySelector('#g-next');
  n.onclick = () => { if (my.alive()) env.onNext(); };
  n.focus();
}

export const gate = (env, ph, extra = {}) => audioGate({ root: env.root, q: env.box, audio: env.audio, token: env.token, postCue: env.postCue, ...extra });
const tilesHtml = bank => `<div class="tiles">${bank.map(l => `<button class="tile" type="button" data-answer data-l="${esc(l)}" aria-label="字母 ${esc(l)}" lang="en">${esc(l)}</button>`).join('')}</div>`;
export const wordLine = w => `<b lang="en">${esc(w.en)}</b>${picSpan(w.en, 'ph-pic')}${w.zh ? ` ${esc(w.zh)}` : ''}`;

// ── 字母音辨識：聽整個字，選出它的第一個音（子音組合那幾堂：開頭或結尾是哪一組）。下面一排可以聽每個選項的音 ──
export function renderListen(env) {
  const { item, word } = env;
  const ask = item.pos === 'e' ? '聽這個字，它最後是哪一組音？' : item.answer.length > 1 ? '聽這個字，它開頭是哪一組音？' : '聽這個字，它的第一個音是哪個字母？';
  const ph = frame(env, ask, '🔊 聽這個字',
    `<div class="opts ph-opts">${item.options.map(o => `<button class="opt" type="button" data-answer data-v="${esc(o)}" lang="en">${esc(o)}</button>`).join('')}</div>
     <div class="snd-row" aria-label="聽每個字母的音">${item.options.map((o, k) => `<button class="btn ghost small" type="button" data-snd="${k}" lang="en">🔈 ${esc(o)}</button>`).join('')}</div>`);
  ph.querySelectorAll('[data-snd]').forEach(b => b.onclick = () => env.speakSounds([item.sounds[+b.dataset.snd]]));
  ph.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    if (env.box.dataset.done === '1' || b.disabled) return;
    const ok = b.dataset.v === item.answer;
    b.classList.add(ok ? 'ok' : 'bad'); if (!ok) b.disabled = true;
    settle(env, ph, ok, b.dataset.v, () => `${wordLine(word)}，${item.pos === 'e' ? '最後' : '開頭'}是 <b lang="en">${esc(item.answer)}</b>`);
  });
  env.afterAnswer = () => env.audio.speakWord(word.en).catch(() => {});
  gate(env, ph, { word: word.en });
}

// 拼字盤：把字母一個一個放進格子（拼讀列車是車廂，陌生字救援是空格）
function spellBoard(env, ph, { len, cars, check, okHtml }) {
  const got = [];
  const cells = () => [...ph.querySelectorAll('[data-pos]')];
  const paint = () => cells().forEach((s, j) => { s.textContent = got[j] || ''; s.classList.toggle('empty', cars && !got[j]); s.classList.toggle('filled', !!got[j]); s.classList.remove('bad'); });
  ph.querySelectorAll('.tile').forEach(t => t.onclick = () => { if (env.box.dataset.done !== '1' && got.length < len) { got.push(t.dataset.l); paint(); } });
  ph.querySelector('[data-act=undo]').onclick = () => { if (env.box.dataset.done !== '1') { got.pop(); paint(); } };
  ph.querySelector('[data-act=check]').onclick = () => {
    if (env.box.dataset.done === '1') return;
    const fb = ph.querySelector('.feedback');
    if (got.length < len) { fb.className = 'feedback bad'; fb.textContent = '還有空格'; return; }
    const given = got.join(''), ok = check(given);
    if (!ok) { cells().forEach(s => s.classList.add('bad')); got.length = 0; env.token.later(env.doc.defaultView, paint, 900); }
    settle(env, ph, ok, given, okHtml);
  };
}
const boardHtml = (len, cars, bank) => `<div class="train">${cars ? '<span class="eng" aria-hidden="true">🚂</span>' : ''}${Array.from({ length: len }, (_, j) => `<span class="${cars ? 'car empty' : 'slot'}" data-pos="${j}"></span>`).join('')}</div>
  ${tilesHtml(bank)}<div class="row" style="justify-content:center;margin-top:12px"><button class="btn ghost small" type="button" data-answer data-act="undo">⌫ 退一格</button><button class="btn small" type="button" data-answer data-act="check">確定</button></div>`;

// ── 拼讀列車：一塊一塊播拼字切塊的音（播的時候那一塊的車廂會亮，a_e 亮 a 和字尾 e），再連起來唸整個字；把字母依序裝進車廂 ──
export function renderBlend(env) {
  const { item, word, bank } = env;
  const ph = frame(env, '聽一塊一塊拼字切塊的音，連起來是什麼字？把字母依序裝進車廂。', '🔊 聽拼字切塊的音', boardHtml(item.len, true, bank));
  const lit = k => (k < 0 ? [] : item.cars && item.cars[k] ? item.cars[k] : [k]);
  const light = k => { const on = new Set(lit(k)); ph.querySelectorAll('[data-pos]').forEach((c, j) => c.classList.toggle('playing', on.has(j))); };
  spellBoard(env, ph, { len: item.len, cars: true, check: g => g === word.en.toLowerCase(), okHtml: () => wordLine(word) });
  env.afterAnswer = () => env.audio.speakWord(word.en).catch(() => {});
  gate(env, ph, { word: word.en, cue: env.cue, note: SOUND_FAIL,
    speak: async () => { const ok = await env.speakSounds(item.sounds, k => light(k)); light(-1); return ok && (await env.audio.speakWord(word.en)); } });
}

// ── 換音列車：列車上是現在的字；聽新的字，點要換的車廂，再點新的字母 ──
export function renderSwap(env) {
  const { item, bank } = env;
  const train = item.from.split('');
  const ph = frame(env, `現在的列車是 <b lang="en">${esc(item.from)}</b>。聽新的字，點要換的車廂，再點新的字母。`, '🔊 聽新的字',
    `<div class="train"><span class="eng" aria-hidden="true">🚂</span>${train.map((c, j) => `<button class="car" type="button" data-answer data-car="${j}" aria-label="第 ${j + 1} 節 ${esc(c)}" lang="en">${esc(c)}</button>`).join('')}</div>${tilesHtml(bank)}`);
  let sel = null;
  const cars = () => [...ph.querySelectorAll('.car')];
  cars().forEach(c => c.onclick = () => { if (env.box.dataset.done === '1') return; sel = +c.dataset.car; cars().forEach(x => x.classList.toggle('sel', x === c)); });
  ph.querySelectorAll('.tile').forEach(t => t.onclick = () => {
    if (env.box.dataset.done === '1') return;
    const fb = ph.querySelector('.feedback');
    if (sel === null) { fb.className = 'feedback bad'; fb.textContent = '先點要換的車廂'; return; }
    const next = train.slice(); next[sel] = t.dataset.l;
    const ok = next.join('') === item.to;
    if (ok) cars()[sel].textContent = t.dataset.l;
    else { cars()[sel].classList.add('bad'); env.token.later(env.doc.defaultView, () => cars().forEach(x => x.classList.remove('bad')), 600); }
    settle(env, ph, ok, next.join(''), () => wordLine(env.word));
  });
  env.afterAnswer = () => env.audio.speakWord(item.to).catch(() => {});
  gate(env, ph, { word: item.to });
}

// ── 陌生字救援：沒教過的字。只播一個一個的字母音（不唸整個字），自己拼出來；答完才看到拼法、中文、圖並唸整個字 ──
export function renderCheck(env) {
  const { item, bank } = env;
  const ph = frame(env, '陌生字救援：這個字沒教過。聽一塊一塊拼字切塊的音，自己拼出來。', '🔊 聽拼字切塊的音', boardHtml(item.len, false, bank));
  spellBoard(env, ph, { len: item.len, cars: false, check: g => env.check(g), okHtml: () => wordLine(env.reveal()) });
  env.afterAnswer = () => env.audio.speakWord(env.reveal().en).catch(() => {});
  gate(env, ph, { word: '', cue: env.cue, note: SOUND_FAIL, speak: () => env.speakSounds(env.sounds()) });
}
