// 課程練習的圖卡、翻牌配對、單字雨，和選單元後的「先學單字」字卡。都用統一的遊戲外框（ui/frame.mjs）。
// 原型的圖：有自繪圖卡就放圖，沒有就是中文＋詞性。計時器都綁題目號碼（token.later）或 frame.onCleanup，換畫面就停，不會回頭改到新畫面。
// 都不加分、不寫學習紀錄；單字雨答錯的字和其他練習一樣記進錯題紀錄（在結果頁）。
import { esc, shuffle, toast } from '../core/dom.mjs';
import { spellingKey } from '../core/words.mjs';
import { zhBox, spokenSyllableHtml, spokenSyllableLine } from '../ui/questions.mjs';
import { picSpan } from '../ui/picture.mjs';
import { hasPic, typeName, zhVisible } from '../ui/prompt.mjs';
import * as S from '../features/course-session.mjs';

export function createCourseGames(R) {
  const { ctx } = R, { doc } = ctx;

  // 圖卡（有圖的字：看圖想單字）／中文卡（沒有圖的字：看中文想單字），下一步才出現答案（不計分）。看到第幾張存本機，重新整理接著看。
  //   有圖的字照「中文意思何時出現」：看答案時才出現＝翻面時才出現中文。
  function card(st) {
    if (S.finished(st)) { R.clear(st.slot); ctx.frame.close(); toast(doc, `${st.title} 看完 ${st.qs.length} 張`); return R.back(st); }
    const i = st.ans.length, w = R.word(st.qs[i][0]);
    let open = false;
    const parts = ctx.frame.show({ title: typeName('card', hasPic(w)), i, n: st.qs.length, chip: st.chip, info: `第 ${i + 1} 字`, back: () => R.back(st) });
    const draw = () => {
      parts.box.innerHTML = `<div class="flash" id="flash" data-card="${hasPic(w) ? 'pic' : 'zh'}"><div>${zhBox(w, st.zh, { answered: open })}${open ? `<div class="en" lang="en">${esc(w.en)}</div><div class="syl">${spokenSyllableHtml(w.en)}</div>` : `<p class="dim">${hasPic(w) ? '看圖' : '看中文'}想一想，這是什麼單字？</p>`}</div></div>`;
      parts.actions.innerHTML = `<button class="gpill" type="button" data-say="${esc(w.en)}">🔊 聽發音</button><button class="gpill sun" id="g-next" type="button">${open ? (i === st.qs.length - 1 ? '看完了' : '下一張') : '看答案'}</button>`;
      parts.actions.querySelector('#g-next').onclick = () => {
        if (!open) { open = true; ctx.audio.speakWord(w.en).catch(() => {}); return draw(); }
        st = S.answer(st, true, ''); R.save(st); card(st);
      };
    };
    draw();
  }

  // 翻牌配對：中文卡和英文卡配成一對（最多 6 對）。只是遊戲，不存檔、不記錯題。
  function match(st, ids) {
    const set = ids.slice(0, 6).map(R.word);
    const cards = shuffle(set.flatMap(w => [{ w, k: 'zh' }, { w, k: 'en' }]));
    let up = [], moves = 0;
    const done = new Set();
    const parts = ctx.frame.show({ title: '翻牌配對', chip: st.chip, info: `${set.length} 對`, back: () => R.back(st) });
    const face = c => (c.k === 'zh' ? `<span class="mz">${esc(c.w.zh)}</span>` : `<span lang="en">${esc(c.w.en)}</span>`);
    const draw = () => {
      parts.box.innerHTML = `<p class="dim">翻兩張，中文和英文一樣就配成一對。已翻 ${moves} 次。</p><div class="mgrid">${cards.map((c, k) => {
        const open = up.includes(k) || done.has(c.w.id);
        return `<button class="mcard ${open ? 'open' : ''} ${done.has(c.w.id) ? 'done' : ''}" type="button" data-k="${k}" ${done.has(c.w.id) ? 'disabled' : ''} aria-label="${open ? esc(c.k === 'zh' ? c.w.zh : c.w.en) : '蓋著的牌'}">${open ? face(c) : '❓'}</button>`; }).join('')}</div>`;
      parts.box.querySelectorAll('.mcard').forEach(b => b.onclick = () => flip(+b.dataset.k));
    };
    const flip = k => {
      if (up.length === 2 || up.includes(k) || done.has(cards[k].w.id)) return;
      up.push(k);
      if (cards[k].k === 'en') ctx.audio.speakWord(cards[k].w.en).catch(() => {});
      if (up.length < 2) return draw();
      moves++;
      const [a, b] = up.map(x => cards[x]);
      if (a.w.id === b.w.id && a.k !== b.k) { done.add(a.w.id); up = []; draw(); if (done.size === set.length) finish(); return; }
      draw();
      ctx.token.later(ctx.win, () => { up = []; draw(); }, 700);
    };
    const finish = () => {
      parts.actions.innerHTML = `<span class="g-done">全部配對完成，翻了 ${moves} 次</span><button class="gpill sun" id="g-next" type="button">回選單</button>`;
      parts.actions.querySelector('#g-next').onclick = () => { ctx.frame.close(); R.back(st); };
    };
    parts.actions.innerHTML = '';
    draw();
  }

  // 單字雨：中文卡往下掉，落地前打出英文；漏接 5 張就結束。結果頁和其他練習一樣（列出每個字、可以訂正）。
  function rain(st, ids) {
    const ws = ids.map(R.word), speed = { 0.65: 14, 0.85: 10, 1: 7 }[ctx.audio.rate] || 10;
    let lives = 5, okN = 0, idx = 0, timer = null, over = false;
    const live = new Map(), res = new Map();
    const parts = ctx.frame.show({ title: '單字雨', chip: st.chip, info: `${ws.length} 字`, back: () => R.back(st) });
    parts.box.innerHTML = `<div class="rain-hud"><span id="lives" aria-label="剩 ${lives} 條命">${'❤️'.repeat(lives)}</span><span class="spacer"></span><b>答對 <span id="okn">0</span></b></div>
      <div class="rain" id="rain"><div class="rain-msg" id="rmsg"><b>單字雨</b><p>看中文想單字，在卡片落地前打出英文。</p><p>漏接 5 張就結束。</p></div></div>
      <input class="spell-in" id="rin" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="打出單字" placeholder="在這裡打單字" disabled lang="en">`;
    parts.actions.innerHTML = '<button class="gpill sun" id="r-start" type="button">開始</button>';
    const my = ctx.token.capture();
    const $ = id => parts.box.querySelector('#' + id);
    const end = () => {
      if (over || !my.alive()) return;
      over = true; ctx.win.clearInterval(timer);
      const qs = ws.map(w => [w.id, 'rain']), ans = ws.map(w => ({ ok: res.get(w.id) === true, given: res.get(w.id) ? w.en : '' }));
      const r = { ...st, qs, ans, phase: 'result' };
      R.save(r); R.result(r);
    };
    const drop = () => {
      if (!my.alive()) return;
      if (idx >= ws.length) { ctx.win.clearInterval(timer); if (!live.size) end(); return; }
      const w = ws[idx++], el = doc.createElement('div');
      el.className = 'rdrop zhd'; el.textContent = w.zh; el.style.left = (6 + Math.random() * 70) + '%'; el.style.animationDuration = speed + 's';
      el.addEventListener('animationend', () => {
        if (!my.alive() || !live.has(w.id)) return;
        live.delete(w.id); el.remove(); res.set(w.id, false); lives--;
        $('lives').textContent = '❤️'.repeat(Math.max(lives, 0));
        if (lives <= 0 || (idx >= ws.length && !live.size)) end();
      });
      $('rain').append(el); live.set(w.id, { w, el });
    };
    parts.actions.querySelector('#r-start').onclick = () => {
      $('rmsg').remove(); $('rin').disabled = false; $('rin').focus(); parts.actions.innerHTML = '';
      drop(); timer = ctx.win.setInterval(drop, 2600);
    };
    ctx.frame.onCleanup(() => ctx.win.clearInterval(timer));
    $('rin').oninput = e => {
      const v = spellingKey(e.target.value);
      const hit = [...live.values()].find(x => spellingKey(x.w.en) === v);
      if (!hit) return;
      hit.el.remove(); live.delete(hit.w.id); res.set(hit.w.id, true); okN++;
      $('okn').textContent = okN; e.target.value = '';
      ctx.audio.speakWord(hit.w.en).catch(() => {});
      if (idx >= ws.length && !live.size) end();
    };
  }

  // 先學單字：選好單元以後，先一張一張看字卡（英文、唸音節、詞性、中文、例句），不計分、不存檔。
  function learn(ids, zhMode, back) {
    const ws = ids.map(R.word).filter(Boolean);
    let i = 0;
    const one = () => {
      const w = ws[i];
      // 沒有圖的字中文一定顯示；有圖的字照設定（看答案時才出現＝按「看中文意思」才出現）
      let open = zhVisible(w, zhMode);
      const parts = ctx.frame.show({ title: '先學單字', i, n: ws.length, chip: ['先學', '字卡'], info: `第 ${i + 1} 張・共 ${ws.length} 張`, back });
      const draw = () => {
        const sub = [ctx.pilotSecondary ? `<span class="syl-tag">拼字切塊</span> <span lang="en">${esc(spokenSyllableLine(w.en))}</span>` : spokenSyllableHtml(w.en), ...[w.phonetic ? '[' + w.phonetic + ']' : '', w.pos || ''].filter(Boolean).map(esc)].join('　');
        parts.box.innerHTML = `<div class="flash" id="learn-card"><div>${picSpan(w.en, 'flash-pic')}<div class="en" lang="en">${esc(w.en)}</div><div class="syl">${sub}</div>
          ${!open && zhMode === '不顯示' ? '' : open ? `<div class="zh">${esc(w.zh)}</div>${w.ex ? `<div class="ex" lang="en">${esc(w.ex)}</div>` : ''}` : '<button class="btn ghost small" type="button" id="learn-zh">看中文意思</button>'}
          <p><button class="btn ghost small" type="button" data-say="${esc(w.en)}">🔊 聽發音</button></p></div></div>`;
        const z = parts.box.querySelector('#learn-zh');
        if (z) z.onclick = () => { open = true; draw(); };
      };
      draw();
      ctx.audio.speakWord(w.en).catch(() => {});
      parts.actions.innerHTML = `<button class="gpill" id="learn-prev" type="button" ${i ? '' : 'disabled'}>上一張</button><button class="gpill sun" id="learn-next" type="button">${i === ws.length - 1 ? '學完了，去練習' : '下一張'}</button>`;
      parts.actions.querySelector('#learn-prev').onclick = () => { if (i) { i--; one(); } };
      parts.actions.querySelector('#learn-next').onclick = () => { if (i < ws.length - 1) { i++; one(); } else { ctx.frame.close(); back(); } };
    };
    if (ws.length) one();
  }

  return { card, match, rain, learn };
}
