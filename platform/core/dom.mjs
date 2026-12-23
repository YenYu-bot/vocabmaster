// 共用的小工具：跳脫、洗牌、提示訊息。不碰資料、不存檔。
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function shuffle(list, rand = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function pick(list, n, not = [], rand = Math.random) {
  return shuffle(list.filter(x => !not.includes(x)), rand).slice(0, n);
}

export function toast(doc, text, ms = 2200) {
  const d = doc.createElement('div');
  d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = text;
  doc.body.append(d);
  doc.defaultView.setTimeout(() => d.remove(), ms);
}

// 簡單的跳窗（操作說明、確認）。回傳關閉函式。
export function modal(doc, html, { onClose } = {}) {
  const back = doc.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  doc.body.append(back);
  const close = () => { back.remove(); onClose && onClose(); };
  back.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  back.querySelector('[data-close]')?.focus();
  return { el: back, close };
}
