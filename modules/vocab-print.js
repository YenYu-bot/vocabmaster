// 列印用的單字表、小考卷、答案卷：只組 HTML 字串，不碰畫面。
// 小考卷和答案卷用同一次洗牌（makeQuiz 的結果），題號和順序一定對得上。
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
const tidy = s => String(s ?? '').trim();
export const PRINT_DIRS = { zh2en:'中翻英', en2zh:'英翻中', mix:'混合' };
// 考卷只出英文和中文都有的字
export const quizzable = words => (words || []).filter(w => tidy(w?.en) && tidy(w?.zh));
// ask：題目印哪一面（zh＝看中文寫英文）。混合：洗牌後一題中翻英、一題英翻中。
export function makeQuiz(words, { dir = 'zh2en', count = 0 } = {}, rand = Math.random) {
  const a = quizzable(words).slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const n = count > 0 ? Math.min(count, a.length) : a.length;
  return a.slice(0, n).map((w, i) => ({ id:String(w.id ?? ''), n:i + 1, en:tidy(w.en), zh:tidy(w.zh), pos:tidy(w.pos),
    ask: dir === 'en2zh' || (dir === 'mix' && i % 2) ? 'en' : 'zh' }));
}
const head = (title, kind, extra = '') => `<header class="ps-head"><h1>${esc(title)}</h1><p class="ps-kind">${esc(kind)}</p>${extra}</header>`;
const pos = p => p ? ` <small>${esc(p)}</small>` : '';
const prompt = q => (q.ask === 'zh' ? esc(q.zh) : `<span lang="en">${esc(q.en)}</span>`) + pos(q.pos);
const answer = q => q.ask === 'zh' ? `<span lang="en">${esc(q.en)}</span>` : esc(q.zh);
const blank = label => `<span>${label}<span class="ps-blank"></span></span>`;
export function wordListHtml(title, words, { ex = false, sub = '' } = {}) {
  const list = (words || []).filter(w => tidy(w?.en));
  const rows = list.map((w, i) => `<tr data-item="${esc(w.id)}"><td class="ps-n">${i + 1}</td><td lang="en"><strong>${esc(tidy(w.en))}</strong>${tidy(w.phonetic) ? ` <small>[${esc(tidy(w.phonetic))}]</small>` : ''}</td><td>${esc(tidy(w.pos))}</td><td>${esc(tidy(w.zh))}</td></tr>`
    + (ex && tidy(w.ex) ? `<tr class="ps-ex"><td></td><td colspan="3" lang="en">${esc(tidy(w.ex))}</td></tr>` : '')).join('');
  return `<section class="ps-sheet" data-sheet="list">${head(title, `單字表・共 ${list.length} 個${sub ? '・' + sub : ''}`)}
    <table class="ps-table"><thead><tr><th class="ps-n">#</th><th>英文</th><th>詞性</th><th>中文</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}
const kind = (label, items, dir, sub) => `${label}・${PRINT_DIRS[dir] || PRINT_DIRS.zh2en}・共 ${items.length} 題${sub ? '・' + sub : ''}`;
export function quizHtml(title, items, { dir = 'zh2en', sub = '' } = {}) {
  const fill = `<div class="ps-fill">${['姓名', '班級', '日期', '分數'].map(blank).join('')}</div>`;
  return `<section class="ps-sheet" data-sheet="quiz">${head(title, kind('小考卷', items, dir, sub), fill)}
    <ol class="ps-items">${items.map(q => `<li data-item="${esc(q.id)}"><span class="ps-n">${q.n}.</span><span class="ps-q">${prompt(q)}</span><span class="ps-line"></span></li>`).join('')}</ol></section>`;
}
export function answerHtml(title, items, { dir = 'zh2en', sub = '' } = {}) {
  return `<section class="ps-sheet" data-sheet="answer">${head(title, kind('答案卷', items, dir, sub))}
    <ol class="ps-items">${items.map(q => `<li data-item="${esc(q.id)}"><span class="ps-n">${q.n}.</span><span class="ps-q">${prompt(q)}</span><span class="ps-a">${answer(q)}</span></li>`).join('')}</ol></section>`;
}
