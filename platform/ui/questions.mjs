// 今日任務用到的題目元件。每題作答當下呼叫 onRecord(ok, given)（今日任務用它存進度），按「下一題」才呼叫 onNext(ok)。
//   mc：看英文選中文　spell：看中文打出英文　blocks：聽整個單字，把拼字積木排成完整單字（一拍的字改打字）
// 每題只算第一次作答：作答後所有作答元件鎖住，只剩一顆「下一題」。
import { esc } from '../core/dom.mjs';
import { meaningChoices, spellingOptions, spellingKey, spellHint, hasDistinctSense } from '../core/words.mjs';
import { teachingSpellingBlocks, shuffleBlocks, syllableText } from '../../modules/syllables.js';
import { audioGate, speakBtnHtml } from './audio-gate.mjs';
import { picSpan } from './picture.mjs';
import { promptCard, revealZh } from './prompt.mjs';

// 口語音節（唸音節，照 VocabMaster 的唸音切法 ap・ple、fa・mi・ly）。不是拼字切塊（拼字切塊在 features/phonics-sounds.mjs spellingChunks）。
export const spokenSyllableLine = en => teachingSpellingBlocks(en)?.join('・') || syllableText(en);
export const SPOKEN_LABEL = '唸音節';
// 畫面上一律標明是唸音節：「唸音節 ap・ple」
export const spokenSyllableHtml = en => `<span class="syl-tag">${SPOKEN_LABEL}</span> <span lang="en">${esc(spokenSyllableLine(en))}</span>`;

// 原型有圖的地方：這個字有自繪圖卡就是圖卡（中文照「中文意思何時出現」），沒有就是標明「中文意思」的中文卡（ui/prompt.mjs）。
export const zhBox = (w, mode = '一直顯示', opts) => promptCard(w, mode, opts);
// 答案裡的中文：課程練習的「中文意思：不顯示」時不出現
export const zhAns = (env, w) => (env.zhMode === '不顯示' ? '' : esc(w.zh));
// 考試：作答後不顯示對錯和答案（不能偷看），只記第一次作答
export const markOk = (env, el, ok, cls = ['ok', 'bad']) => { if (!env.exam && el) el.classList.add(ok ? cls[0] : cls[1]); };

export function finishCommon(env, ok, html) {
  const { box, actions, word, audio, token } = env;
  const fb = box.querySelector('.feedback');
  if (env.exam) { fb.className = 'feedback'; fb.textContent = '已作答，按「下一題」繼續。'; }
  else { fb.className = 'feedback ' + (ok ? 'ok' : 'bad'); fb.innerHTML = html; revealZh(box, word); audio.speakWord(word.en).catch(() => {}); }
  const my = token.capture();
  actions.innerHTML = '<button class="gpill sun" id="g-next" type="button">下一題</button>';
  const next = actions.querySelector('#g-next');
  next.onclick = () => { if (my.alive()) env.onNext(ok); };
  next.focus();
}

export function renderMC(env) {
  const { box, actions, word, pool } = env;
  box.dataset.done = '';
  const opts = meaningChoices(word, pool);
  box.innerHTML = `<div class="qbox"><p class="dim">選出意思</p><div class="prompt" lang="en">${esc(word.en)}</div>
    <button class="btn ghost small" type="button" data-say="${esc(word.en)}">🔊 聽</button>
    <div class="opts">${opts.map(o => `<button class="opt" type="button" data-answer data-v="${esc(o.id)}">${esc(o.zh)}</button>`).join('')}</div>
    <div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = '';
  box.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    if (box.dataset.done === '1') return;
    box.dataset.done = '1';
    const ok = b.dataset.v === word.id;
    env.onRecord(ok, b.textContent);
    box.querySelectorAll('[data-answer]').forEach(x => { x.disabled = true; });
    markOk(env, b, ok);
    if (!ok && !env.exam) box.querySelectorAll('.opt').forEach(x => { if (x.dataset.v === word.id) x.classList.add('ok'); });
    finishCommon(env, ok, ok ? '答對了！' : `正確答案：<b>${esc(word.zh)}</b>（${esc(word.en)}）`);
  });
}

// 看中文打出英文（照 VocabMaster 的拼字題：顯示中文、詞性，長字有頭尾提示）
export function renderSpell(env) {
  const { box, actions, word, batch, doc } = env;
  box.dataset.done = '';
  const keys = spellingOptions(word, batch || []);
  const hint = keys.size === 1 ? spellHint(word.en) : '';
  box.innerHTML = `<div class="qbox"><p class="dim">看中文，拼出英文</p>${picSpan(word.en, 'q-pic')}<div class="prompt zh">${esc(word.zh)}</div>
    ${word.pos ? `<p class="dim">${esc(word.pos)}</p>` : ''}${hint ? `<p class="hint-line" lang="en">${esc(hint)}</p>` : ''}
    <input class="spell-in" id="ty" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="打出單字" placeholder="在這裡打單字" data-answer lang="en">
    <div class="feedback" aria-live="polite"></div></div>`;
  actions.innerHTML = '<button class="gpill" id="ty-clr" type="button" data-answer>清除</button><button class="gpill sun" id="ty-ok" type="button" data-answer>檢查</button>';
  const inp = box.querySelector('#ty');
  const check = () => {
    if (box.dataset.done === '1') return;
    const v = inp.value.trim();
    if (!v) return;
    box.dataset.done = '1';
    const ok = keys.has(spellingKey(v));
    env.onRecord(ok, v);
    inp.disabled = true; markOk(env, inp, ok, ['ok', 'no']);
    finishCommon(env, ok, ok ? '答對了！' : `答案：<b lang="en">${esc(word.en)}</b>（${env.spellingOnly ? '拼字切塊' : SPOKEN_LABEL} ${esc(spokenSyllableLine(word.en))}）${zhAns(env, word)}`);
  };
  actions.querySelector('#ty-ok').onclick = check;
  actions.querySelector('#ty-clr').onclick = () => { if (box.dataset.done !== '1') { inp.value = ''; inp.focus(); } };
  inp.onkeydown = e => { if (e.key === 'Enter') check(); };
  if (doc.activeElement !== inp) try { inp.focus(); } catch {}
}

// 拼字積木：先聽整個單字（播完才解鎖），把打散的積木排成完整單字。積木照唸音節切（ap・ple，和字卡的唸音節一樣）。
export function renderBlocks(env) {
  const { box, actions, word, audio, token, postCue, root } = env;
  const parts = teachingSpellingBlocks(word.en), pool = parts && shuffleBlocks(parts);
  if (!pool) return renderSpell(env);
  box.dataset.done = '';
  const picked = []; let open = false;
  box.innerHTML = `${picSpan(word.en, 'q-pic')}<div class="zh-line">${esc(word.zh)}</div><p class="dim">${env.spellingOnly ? '聽整個單字，把拼字切塊排成完整單字（不代表口語音節）。' : '聽整個單字，把積木（照唸音節切開）排成完整單字。'}</p>${speakBtnHtml()}
    <div class="sb-answer" id="sb-answer" aria-label="你排的順序"></div><div class="sb-pool" id="sb-pool" aria-label="拼字積木"></div><div class="feedback" aria-live="polite"></div>`;
  actions.innerHTML = '<button class="gpill" id="sb-reset" type="button" data-answer>重來</button><button class="gpill sun" id="sb-ok" type="button" data-answer>送出答案</button>';
  const locked = () => !open || box.dataset.done === '1';
  const chip = (text, label, k) => `<button type="button" class="sb-chip" data-answer ${k != null ? `data-k="${k}"` : ''} aria-label="${esc(label)}" ${locked() ? 'disabled' : ''} lang="en">${esc(text)}</button>`;
  const render = () => {
    const ans = box.querySelector('#sb-answer'), pl = box.querySelector('#sb-pool');
    ans.innerHTML = picked.length ? picked.map(k => chip(pool[k], `拿掉 ${pool[k]}`)).join('') : '<span class="sb-empty">點下面的積木，排成完整單字</span>';
    pl.innerHTML = pool.map((t, k) => (picked.includes(k) ? '' : chip(t, `放入 ${t}`, k))).join('');
    ans.querySelectorAll('.sb-chip').forEach((b, j) => b.onclick = () => { if (locked()) return; picked.splice(j, 1); render(); });
    pl.querySelectorAll('.sb-chip').forEach(b => b.onclick = () => { if (locked()) return; picked.push(+b.dataset.k); render(); });
    const ok = actions.querySelector('#sb-ok'), rs = actions.querySelector('#sb-reset');
    if (ok) ok.disabled = locked() || picked.length !== pool.length;
    if (rs) rs.disabled = locked();
  };
  render();
  audioGate({ root, q: box, word: word.en, audio, token, postCue, note: env.audioNote, onReady: () => { open = true; render(); } });
  actions.querySelector('#sb-reset').onclick = () => { if (locked()) return; picked.length = 0; render(); };
  actions.querySelector('#sb-ok').onclick = () => {
    if (locked() || picked.length !== pool.length) return;
    const given = picked.map(k => pool[k]).join('');
    const ok = spellingKey(given) === spellingKey(word.en);
    box.dataset.done = '1';
    env.onRecord(ok, given);
    render();
    markOk(env, box.querySelector('#sb-answer'), ok, ['correct', 'wrong']);
    finishCommon(env, ok, ok ? `答對了！${SPOKEN_LABEL} <b lang="en">${parts.map(esc).join('・')}</b>` : `正確順序（${SPOKEN_LABEL}）：<b lang="en">${parts.map(esc).join('・')}</b>　${zhAns(env, word)}`);
  };
}

// 測驗題型 → 元件：mc 選意思；fill 兩拍以上用積木，其他打字
export function renderQuestion(env, type) {
  if (type === 'mc') return hasDistinctSense(env.word, env.pool || []) ? renderSpell(env) : renderMC(env);
  if (teachingSpellingBlocks(env.word.en)) return renderBlocks(env);
  return renderSpell(env);
}

