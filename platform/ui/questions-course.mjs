// 課程練習多出來的題型（照第 5 版原型），和今日任務共用 questions.mjs 的作答規則：
//   每題只算第一次作答（onRecord），按「下一題」才換題（onNext）；聽的題目用 audioGate，聽完才解鎖；
//   換題後舊的語音回呼和鍵盤監聽都作廢（qtoken、frame.onCleanup）。
//   pic 看圖選字／看中文選字　listen 聽音選圖／聽音選意思　scramble 字母重組　type 打字拼字　hang 猜字母
// 提示卡（ui/prompt.mjs）：有自繪圖卡的字是圖卡，中文照「中文意思何時出現」；沒有圖的字是標明「中文意思」的中文卡，題名也改成看中文、選意思。
import { esc, shuffle } from '../core/dom.mjs';
import { meaningChoices, spellingOptions, spellingKey } from '../core/words.mjs';
import { audioGate, speakBtnHtml } from './audio-gate.mjs';
import { renderMC, renderSpell, renderBlocks, renderQuestion, finishCommon, zhBox, zhAns, markOk, spokenSyllableLine, SPOKEN_LABEL } from './questions.mjs';
import { picSpan } from './picture.mjs';
import { hasPic, listenPool, zhVisible } from './prompt.mjs';
import { renderContextCloze } from './context-cloze.mjs';
import { hasHomophone, homophonesOf, CONTEXT_NOTE } from '../features/homophones.mjs';

const answerLine = (env, w) => `答案：<b lang="en">${esc(w.en)}</b>${spokenSyllableLine(w.en).includes('・') ? `（${env.spellingOnly ? '拼字切塊' : SPOKEN_LABEL} ${esc(spokenSyllableLine(w.en))}）` : ''} ${zhAns(env, w)}`;

function choose(env, opts, label) {
  const { box, word } = env;
  box.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    if (box.dataset.done === '1' || b.disabled) return;
    box.dataset.done = '1';
    const ok = b.dataset.v === word.id;
    env.onRecord(ok, label(b));
    box.querySelectorAll('[data-answer]').forEach(x => { x.disabled = true; });
    markOk(env, b, ok);
    if (!ok && !env.exam) box.querySelectorAll('.opt').forEach(x => { if (x.dataset.v === word.id) x.classList.add('ok'); });
    finishCommon(env, ok, ok ? '答對了！' : answerLine(env, word));
  });
}

// 看圖選字（有圖）／看中文選字（沒有圖）：選出英文
export function renderPic(env) {
  const { box, actions, word, pool } = env;
  box.dataset.done = '';
  const opts = meaningChoices(word, pool).filter((o, i, a) => a.findIndex(x => spellingKey(x.en) === spellingKey(o.en)) === i);
  box.innerHTML = `<div class="qbox" data-qtype="${hasPic(word) ? 'pic' : 'zh'}"><p class="dim">${hasPic(word) ? '看圖，選出英文' : '看中文，選出英文'}</p>${zhBox(word, env.zhMode)}
    <div class="opts">${opts.map(o => `<button class="opt" type="button" data-answer data-v="${esc(o.id)}" lang="en">${esc(o.en)}</button>`).join('')}</div>
    <div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = '';
  choose(env, opts, b => b.textContent);
}

// 聽音選圖（四個選項都有圖）／聽音選意思（四個中文）：聽完整個單字才能選。聽的字不顯示在畫面上，考試也不能偷看。
//   選圖時中文照「中文意思何時出現」：看答案時才出現＝作答後每個選項補上中文。
export function renderListen(env) {
  const { box, actions, word, audio, token, postCue, root } = env;
  box.dataset.done = '';
  const lp = listenPool(word, env.pool), picture = lp.picture, opts = meaningChoices(word, lp.pool);
  const zhOn = !picture || zhVisible(word, env.zhMode);
  const face = o => (picture ? `${picSpan(o.en, 'opt-pic')}${zhOn ? `<b>${esc(o.zh)}</b>` : ''}` : `<b>${esc(o.zh)}</b>${o.pos ? `<small>${esc(o.pos)}</small>` : ''}`);
  box.innerHTML = `<div class="qbox" data-qtype="${picture ? 'listen-pic' : 'listen-zh'}"><p class="dim">${picture ? '聽發音，選出圖' : '聽發音，選出中文意思'}</p>${speakBtnHtml()}
    <div class="opts">${opts.map((o, k) => `<button class="opt opt-zh${picture ? ' opt-picture' : ''}" type="button" data-answer data-v="${esc(o.id)}"${picture && !zhOn ? ` aria-label="圖 ${k + 1}"` : ''}>${face(o)}</button>`).join('')}</div>
    <div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = '';
  const byId = new Map(opts.map(o => [o.id, o]));
  choose(env, opts, b => byId.get(b.dataset.v).zh);
  if (picture && !zhOn && env.zhMode !== '不顯示' && !env.exam) {
    box.querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => {
      if (box.dataset.done !== '1') return;
      box.querySelectorAll('.opt').forEach(x => { if (!x.querySelector('b')) { x.insertAdjacentHTML('beforeend', `<b>${esc(byId.get(x.dataset.v).zh)}</b>`); x.removeAttribute('aria-label'); } });
    }));
  }
  audioGate({ root, q: box, word: word.en, audio, token, postCue, note: env.audioNote });
}

// 字母重組：把打散的字母排回去（點字母或直接用鍵盤打）
export function renderScramble(env) {
  const { box, actions, word, doc } = env;
  const target = spellingKey(word.en);
  if (!/^[a-z]{2,14}$/.test(target)) return renderSpell(env);
  box.dataset.done = '';
  const letters = target.split('');
  let tiles = shuffle(letters);
  for (let t = 0; t < 10 && tiles.join('') === target && new Set(letters).size > 1; t++) tiles = shuffle(letters);
  box.innerHTML = `<div class="qbox"><p class="dim">把打散的字母排回去</p>${zhBox(word, env.zhMode)}
    <button class="btn ghost small" type="button" data-say="${esc(word.en)}">🔊 聽</button>
    <div class="slots" aria-label="作答格">${letters.map((_, i) => `<span class="slot" data-i="${i}"></span>`).join('')}</div>
    <div class="tiles">${tiles.map((t, i) => `<button class="tile" type="button" data-answer data-tile="${i}" data-l="${esc(t)}" aria-label="字母 ${esc(t)}" lang="en">${esc(t)}</button>`).join('')}</div>
    <p class="dim" style="margin-top:6px">也可以直接用鍵盤打字</p><div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = '<button class="gpill" id="sc-undo" type="button" data-answer>⌫ 退一格</button><button class="gpill sun" id="sc-ok" type="button" data-answer>確定</button>';
  const picked = [], slots = [...box.querySelectorAll('.slot')], fb = box.querySelector('.feedback');
  const done = () => box.dataset.done === '1';
  const paint = () => slots.forEach((s, i) => { const p = picked[i]; s.textContent = p ? p.l : ''; s.classList.toggle('filled', !!p); });
  const put = (l, btn) => { if (done() || picked.length >= slots.length) return; picked.push({ l, btn }); if (btn) btn.disabled = true; paint(); };
  const undo = () => { if (done()) return; const p = picked.pop(); if (p?.btn) p.btn.disabled = false; paint(); };
  const check = () => {
    if (done()) return;
    if (picked.length < slots.length) { fb.className = 'feedback bad'; fb.textContent = '還有空格喔'; return; }
    const given = picked.map(p => p.l).join(''), ok = given === target;
    box.dataset.done = '1';
    env.onRecord(ok, given);
    box.querySelectorAll('[data-answer]').forEach(x => { x.disabled = true; });
    if (!ok && !env.exam) slots.forEach((s, i) => { if (picked[i].l !== target[i]) s.classList.add('bad'); });
    finishCommon(env, ok, ok ? '答對了！' : answerLine(env, word));
  };
  box.querySelectorAll('.tile').forEach(b => b.onclick = () => put(b.dataset.l, b));
  actions.querySelector('#sc-undo').onclick = undo;
  actions.querySelector('#sc-ok').onclick = check;
  const key = e => {
    if (done() || e.target?.tagName === 'INPUT') return;
    if (/^[a-z]$/i.test(e.key)) { const l = e.key.toLowerCase(); put(l, [...box.querySelectorAll('.tile')].find(b => !b.disabled && b.dataset.l === l) || null); }
    else if (e.key === 'Backspace') { e.preventDefault(); undo(); } else if (e.key === 'Enter') check();
  };
  doc.addEventListener('keydown', key);
  env.onCleanup && env.onCleanup(() => doc.removeEventListener('keydown', key));
}

// 打字拼字：看中文、聽音（聽完才解鎖），把字打出來。練習可以「看答案」（算錯）；考試沒有看答案。
//   有同音字的字（P1 複驗）：不管「中文意思何時出現」，作答前一定顯示中文（語境），只收原本的拼法；這個字沒有中文時，同音的拼法也算對。
export function renderType(env) {
  const { box, actions, word, batch, audio, token, postCue, root, doc } = env;
  box.dataset.done = '';
  const homo = hasHomophone(word.en), keys = spellingOptions(word, batch || []);
  if (homo && !word.zh) homophonesOf(word.en).forEach(h => keys.add(spellingKey(h)));
  box.innerHTML = `<div class="qbox">${zhBox(word, homo ? '一直顯示' : env.zhMode)}${homo && word.zh ? `<p class="dim" id="ty-context">（${esc(CONTEXT_NOTE)}）</p>` : ''}${speakBtnHtml()}
    <input class="spell-in" id="ty" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="打出單字" placeholder="在這裡打單字" data-answer lang="en">
    <div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = `${env.exam ? '' : '<button class="gpill" id="ty-ans" type="button" data-answer>看答案</button>'}<button class="gpill" id="ty-clr" type="button" data-answer>清除</button><button class="gpill sun" id="ty-ok" type="button" data-answer>檢查</button>`;
  const inp = box.querySelector('#ty');
  const fin = (ok, given) => {
    if (box.dataset.done === '1') return;
    box.dataset.done = '1';
    env.onRecord(ok, given);
    inp.disabled = true; markOk(env, inp, ok, ['ok', 'no']);
    finishCommon(env, ok, ok ? '答對了！' : answerLine(env, word));
  };
  actions.querySelector('#ty-ok').onclick = () => { const v = inp.value.trim(); if (v && !inp.disabled) fin(keys.has(spellingKey(v)), v); };
  actions.querySelector('#ty-clr').onclick = () => { if (box.dataset.done !== '1' && !inp.disabled) { inp.value = ''; inp.focus(); } };
  const peek = actions.querySelector('#ty-ans');
  if (peek) peek.onclick = () => { if (!peek.disabled) fin(false, '（看答案）'); };
  inp.onkeydown = e => { if (e.key === 'Enter') actions.querySelector('#ty-ok').click(); };
  audioGate({ root, q: box, word: word.en, audio, token, postCue, note: env.audioNote, onReady: () => { if (doc.activeElement !== inp) try { inp.focus(); } catch {} } });
}

// 猜字母：氣球飛走（猜錯 6 次）前猜出單字。字母以外的字元（空格、連字號）直接顯示。
export function renderHang(env) {
  const { box, actions, word } = env;
  box.dataset.done = '';
  const target = spellingKey(word.en), got = new Set();
  let miss = 0;
  const isL = c => /[a-z]/.test(c);
  const draw = () => {
    const solved = [...target].every(c => !isL(c) || got.has(c)), over = solved || miss >= 6;
    box.innerHTML = `<div class="qbox"><div class="balloons" aria-label="剩 ${6 - miss} 顆氣球">${Array.from({ length: 6 }, (_, k) => `<span class="${k < miss ? 'gone' : ''}">🎈</span>`).join('')}</div>
      ${zhBox(word, env.zhMode, { answered: over && !env.exam })}<div class="slots" lang="en">${[...target].map(c => `<span class="slot ${!isL(c) || got.has(c) ? 'filled' : ''}">${!isL(c) || got.has(c) || over ? esc(c) : ''}</span>`).join('')}</div>
      <div class="tiles">${'abcdefghijklmnopqrstuvwxyz'.split('').map(c => `<button class="tile key" type="button" data-answer data-l="${c}" ${got.has(c) || over ? 'disabled' : ''}>${c}</button>`).join('')}</div>
      <div class="feedback" aria-live="polite"></div></div>`;
    box.querySelectorAll('.tile').forEach(t => t.onclick = () => { if (box.dataset.done === '1') return; const c = t.dataset.l; if (target.includes(c)) got.add(c); else miss++; draw(); });
    if (over && box.dataset.done !== '1') {
      box.dataset.done = '1';
      env.onRecord(solved, [...got].join(''));
      finishCommon(env, solved, solved ? '猜到了！' : `氣球飛走了，答案是 <b lang="en">${esc(word.en)}</b> ${zhAns(env, word)}`);
    }
  };
  actions.innerHTML = '';
  draw();
}

// 題型 → 元件（今日任務的 mc / fill 也走這裡）
export function renderCourseQuestion(env, type) {
  if (type === 'context') return renderContextCloze(env);
  if (type === 'mc') return renderMC(env);
  if (type === 'pic') return renderPic(env);
  if (type === 'listen') return renderListen(env);
  if (type === 'scramble') return renderScramble(env);
  if (type === 'type') return renderType(env);
  if (type === 'hang') return renderHang(env);
  if (type === 'blocks') return renderBlocks(env);
  return renderQuestion(env, 'fill');
}
