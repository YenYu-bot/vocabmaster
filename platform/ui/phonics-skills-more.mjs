// 另外四站的題目畫面（P1-3，照每一堂的教學目的開）：字母名還是字母音、拼法分類、拆音節、聽寫。共用 ui/phonics-skills.mjs 的外框和作答規則。
//   字母名還是字母音：字母名用瀏覽器語音唸大寫字母（百宏課程原本的做法），字母音只走授權錄音；沒確認的字母音這一題只能練習。
//   拼法分類、拆音節、聽寫只用整個字（瀏覽器語音），可以計分。
import { esc } from '../core/dom.mjs';
import { spellingKey, spellingVariants } from '../core/words.mjs';
import { homophonesOf } from '../features/homophones.mjs';
import { frame, settle, gate, wordLine, SOUND_FAIL } from './phonics-skills.mjs';

// ── 字母名還是字母音：聽 ①② 兩個聲音，哪一個是這個字母的字母音 ──
export function renderName(env) {
  const { item } = env, L = item.letter, up = L.toUpperCase();
  const ph = frame(env, `聽 ① ② 兩個聲音：哪一個是 <b lang="en">${esc(up)} ${esc(L)}</b> 的<b>字母音</b>？（另一個是字母名）`, '🔊 聽 ① ②',
    `<div class="opts ph-opts">${item.options.map((o, k) => `<button class="opt" type="button" data-answer data-k="${k}">${k ? '②' : '①'} 是字母音</button>`).join('')}</div>`);
  const playOne = o => (o === 'name' ? env.audio.speakWord(up) : env.speakSounds(item.sounds));
  ph.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    if (env.box.dataset.done === '1' || b.disabled) return;
    const ok = item.options[+b.dataset.k] === 'sound';
    b.classList.add(ok ? 'ok' : 'bad'); if (!ok) b.disabled = true;
    settle(env, ph, ok, b.dataset.k, () => `字母音是 ${item.options.indexOf('sound') ? '②' : '①'}，字母名是 ${item.options.indexOf('name') ? '②' : '①'}（<b lang="en">${esc(up)}</b>）`);
  });
  gate(env, ph, { word: up, cue: `先唸 ①、再唸 ②：${item.options.map(o => (o === 'name' ? `字母名 ${up}` : `字母音 ${L}`)).join('，')}`, note: SOUND_FAIL,
    speak: async () => { for (const o of item.options) { if (!(await playOne(o))) return false; } return true; } });
}

// ── 拼法分類 ──
//   spell：聽整個字（看中文），選它用哪一種拼法——畫面上沒有這個字的拼法；read：看字，選它唸哪一種音——作答後才唸
export function renderSort(env) {
  const { item, word } = env, spell = item.mode === 'spell';
  const prompt = spell ? `${esc(item.title)} 聽這個字（${esc(word.zh)}），它用哪一種拼法？` : `${esc(item.title)} 看這個字，它是哪一種？`;
  const ph = frame(env, prompt, spell ? '🔊 聽這個字' : '',
    `${spell ? '' : `<div class="prompt" lang="en" id="sort-word">${esc(word.en)}</div>`}<div class="opts ph-opts">${item.options.map((o, k) => `<button class="opt" type="button" data-answer data-k="${k}" lang="en">${esc(o)}</button>`).join('')}</div>`);
  if (!spell) ph.querySelector('[data-speak]')?.remove();
  ph.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    if (env.box.dataset.done === '1' || b.disabled) return;
    const ok = +b.dataset.k === item.answer;
    b.classList.add(ok ? 'ok' : 'bad'); if (!ok) b.disabled = true;
    settle(env, ph, ok, item.options[+b.dataset.k], () => `${wordLine(word)}：<b lang="en">${esc(item.options[item.answer])}</b>`);
  });
  env.afterAnswer = () => env.audio.speakWord(word.en).catch(() => {});
  if (spell) gate(env, ph, { word: word.en });
}

// ── 拆音節（口語音節，不是拼字切塊）：點字母中間的縫切開（再點一下取消），照唸的拍子切成一拍一拍（VocabMaster、百宏課程的唸音切法都算對）──
export function renderSyll(env) {
  const { item, word } = env, letters = [...word.en], cut = new Set();
  const ph = frame(env, '看這個字，點字母中間的縫，照唸的拍子切成口語音節（一拍一拍，可以先聽整個字數拍子）。', '🔊 聽這個字',
    `<div class="syl-board" lang="en" id="syl-board">${letters.map((c, j) => `${j ? `<button class="syl-gap" type="button" data-answer data-gap="${j}" aria-label="在第 ${j} 個字母後面切開">｜</button>` : ''}<span class="syl-l">${esc(c)}</span>`).join('')}</div>
     <div class="row" style="justify-content:center;margin-top:12px"><button class="btn small" type="button" data-answer data-act="check">確定</button></div>`);
  const paint = () => ph.querySelectorAll('.syl-gap').forEach(g => g.classList.toggle('on', cut.has(+g.dataset.gap)));
  ph.querySelectorAll('.syl-gap').forEach(g => g.onclick = () => { if (env.box.dataset.done === '1') return; const j = +g.dataset.gap; cut.has(j) ? cut.delete(j) : cut.add(j); paint(); });
  const parts = () => { const out = []; let a = 0; [...cut].sort((x, y) => x - y).forEach(j => { out.push(word.en.slice(a, j)); a = j; }); out.push(word.en.slice(a)); return out; };
  ph.querySelector('[data-act=check]').onclick = () => {
    if (env.box.dataset.done === '1') return;
    const fb = ph.querySelector('.feedback');
    if (!cut.size) { fb.className = 'feedback bad'; fb.textContent = '還沒有切，點字母中間的縫'; return; }
    const given = parts().join('|').toLowerCase(), ok = item.spokenSplits.includes(given);
    if (!ok) { cut.clear(); env.token.later(env.doc.defaultView, paint, 600); }
    settle(env, ph, ok, given, () => `${wordLine(word)}：<b lang="en">${item.spokenSplits.map(a => esc(a.split('|').join('・'))).join('　或　')}</b>（口語音節）`);
  };
  // 聽整個字只是幫忙數拍子，不鎖作答
  ph.querySelector('[data-speak]').onclick = () => env.audio.speakWord(word.en).catch(() => {});
}

// ── 聽寫：聽整個字（聽完才可以打），自己拼出來 ──
export function renderDict(env) {
  const { word } = env;
  const ph = frame(env, '聽整個字，把它拼出來。', '🔊 聽這個字',
    `<input class="spell-in" id="ph-dict" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="打出聽到的字" placeholder="在這裡打單字" data-answer lang="en">
     <div class="row" style="justify-content:center;margin-top:12px"><button class="btn small" type="button" data-answer data-act="check">確定</button></div>`);
  const inp = ph.querySelector('#ph-dict');
  const check = () => {
    if (env.box.dataset.done === '1' || inp.disabled) return;
    const v = inp.value.trim();
    if (!v) return;
    // 有語境（中文）：只收原本的拼法（美式、英式拼法都算）；有同音字又沒有語境（不計分）：同音的拼法也算對
    const keys = new Set([...spellingVariants(word.en), ...(env.item.unscored === 'homophone' ? homophonesOf(word.en) : [])]);
    const ok = keys.has(spellingKey(v));
    if (!ok) inp.value = '';
    settle(env, ph, ok, v, () => wordLine(word));
  };
  ph.querySelector('[data-act=check]').onclick = check;
  inp.onkeydown = e => { if (e.key === 'Enter') check(); };
  env.afterAnswer = () => { inp.disabled = true; env.audio.speakWord(word.en).catch(() => {}); };
  gate(env, ph, { word: word.en, onReady: () => { try { inp.focus(); } catch {} } });
}
