// 統一的遊戲畫面（照英文單字練習）：藍底全螢幕、上方「回選單」和進度、白色大卡片、下方按鈕列。
// 今日任務、課程練習、自然拼讀都用這一個外框。每次 show / close 都換題目號碼（token），舊題的回呼自動作廢。
import { esc } from '../core/dom.mjs';

export function createGameFrame({ doc, token, onTools }) {
  let cleanup = null;
  const runCleanup = () => { if (cleanup) { const c = cleanup; cleanup = null; try { c(); } catch {} } };
  const el = () => doc.getElementById('game');
  const api = {
    // o：{title, i, n, chip:[左, 右], info, back}
    show(o) {
      token.bump();
      runCleanup();
      let g = el();
      if (!g) {
        g = doc.createElement('div'); g.id = 'game'; g.className = 'game';
        g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); g.setAttribute('aria-label', '練習畫面');
        doc.body.append(g);
      }
      g.hidden = false; doc.body.classList.add('in-game');
      const pct = o.n ? Math.round(Math.min(o.i, o.n) / o.n * 100) : 0;
      g.innerHTML = `<div class="g-top"><button class="g-back" id="g-back" type="button">回選單</button><b class="g-title">${esc(o.title)}</b><span class="spacer"></span>${o.n ? `<span class="g-count">${Math.min(o.i + 1, o.n)} / ${o.n}</span>` : ''}<button class="g-tools" id="g-tools" type="button" aria-controls="tools-panel">工具</button></div>
        <div class="g-bar"><div style="width:${pct}%"></div></div>
        ${o.chip ? `<div class="g-chip"><span class="chip"><b>${esc(o.chip[0])}</b><span>${esc(o.chip[1])}</span></span>${o.info ? `<span>${esc(o.info)}</span>` : ''}</div>` : ''}
        <div class="g-card" id="q"></div><div class="g-actions" id="g-actions"></div>`;
      doc.getElementById('g-back').onclick = () => { api.close(); o.back && o.back(); };
      doc.getElementById('g-tools').onclick = () => onTools && onTools();
      g.scrollTop = 0;
      return { box: doc.getElementById('q'), actions: doc.getElementById('g-actions'), root: g };
    },
    close() {
      token.bump();
      runCleanup();
      const g = el();
      if (g) { g.hidden = true; g.innerHTML = ''; }
      doc.body.classList.remove('in-game');
    },
    isOpen: () => !!el() && !el().hidden,
    // 這一題離開時要拆掉的東西（例如鍵盤監聽）
    onCleanup(fn) { const prev = cleanup; cleanup = () => { fn(); prev && prev(); }; },
  };
  return api;
}
