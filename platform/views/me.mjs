// 我的學習：單字本、複習本、錯字本（待訂正、複習排程、錯題紀錄）、積分與考試、排名、成就、拼讀技能。外觀和用字照第 5 版原型 viewMe。
// 每個帳號、目前這一班：只列這個班看得到的字、這個班的排程和錯題；兩個班的學生切班就看到另一班的。
// 寫入只有複習本的加入、移出（VocabMaster 原本就有的寫入，一次改一次）；搜尋打字不寫任何東西。
// P0：複習本用資料層的 commitNotebook（在最新的那一份上加入、移出那幾個字），不寫整份舊陣列——別的分頁剛加進去的錯字才不會被蓋掉。
import { esc, modal, toast } from '../core/dom.mjs';
import { searchWords, wordStatus, notebookPatch, notebookClearPatch, notebookView, accuracy, reviewBuckets, mistakeRows, pendingRows } from '../features/me-data.mjs';
import { getSR } from '../data/adapter.mjs';
import { shownCourseId } from '../features/course-words.mjs';
import { srLabel } from './today.mjs';
import { picSpan } from '../ui/picture.mjs';
import { RECORD_TABS } from './me-records.mjs';

export const ME_TABS = Object.freeze([['book', '單字本'], ['notebook', '複習本'], ['wrong', '錯字本'], ['points', '積分與考試'], ['rank', '排名'], ['badges', '成就'], ['skills', '拼讀技能']]);
const LIST_MAX = 50;
const meUI = ctx => (ctx.meUI ||= { q: '', busy: false });

export async function viewMe(ctx, rest = []) {
  const tab = ME_TABS.some(([id]) => id === rest[0]) ? rest[0] : 'book', epoch = ctx.state.epoch;
  const body = TABS[tab] || RECORD_TABS[tab];
  const html = await body.html(ctx, rest.slice(1));
  if (ctx.state.epoch !== epoch || html == null) return;   // 讀資料途中換了帳號或班級
  const { classInfo, account } = ctx.state, multi = (account.classes || []).length > 1;
  ctx.shell.show(`<div class="stack" id="me" data-tab="${tab}"><div class="head-row"><h1>我的學習</h1><span class="dim">${esc(classInfo.name)}${multi ? '（只列這一班的；切班看另一班）' : ''}</span></div>
    <div class="row me-tabs" role="tablist" aria-label="我的學習">${ME_TABS.map(([id, t]) => `<a class="btn small ${id === tab ? '' : 'ghost'}" role="tab" aria-selected="${id === tab}" href="#me-${id}" data-me-tab="${id}">${t}</a>`).join('')}</div>
    <div class="card" id="me-body">${html}</div></div>`, 'me');
  body.bind && body.bind(ctx, rest.slice(1));
}
const rerender = ctx => viewMe(ctx, ctx.win.location.hash.replace(/^#me-?/, '').split('-').filter(Boolean));

// ── 複習本的加入、移出：一次改一次寫；寫的時候按鈕鎖住，連按不會寫兩次 ──
// op＝{add:[單字ID]} 或 {remove:[單字ID…]}；寫完用資料層回傳的最新整份更新畫面
async function writeNotebook(ctx, op, done) {
  const ui = meUI(ctx), epoch = ctx.state.epoch;
  if (!op || ui.busy) return;
  ui.busy = true;
  ctx.doc.querySelectorAll('[data-nb], #nb-clear').forEach(b => { b.disabled = true; });
  try {
    const r = await ctx.adapter.commitNotebook(ctx.state.account.id, op);
    if (ctx.state.epoch !== epoch) return;
    ctx.setUser(r.user); done && toast(ctx.doc, done);
  } catch { if (ctx.state.epoch === epoch) toast(ctx.doc, '複習本沒有存起來，請再按一次'); }
  finally { ui.busy = false; }
  if (ctx.state.epoch === epoch) rerender(ctx);
}
function bindNotebook(ctx) {
  ctx.doc.querySelectorAll('[data-nb]').forEach(b => b.onclick = () => {
    const add = b.dataset.nb === 'add';
    const wid = b.dataset.wid;
    writeNotebook(ctx, notebookPatch(ctx.state.user, wid, add) ? (add ? { add: [wid] } : { remove: [wid] }) : null, add ? '已加入複習本' : '已移出複習本');
  });
}
const nbBtn = (user, w) => (user.notebook || []).includes(w.id)
  ? `<button class="btn ghost small" type="button" data-nb="del" data-wid="${esc(w.id)}" aria-label="把 ${esc(w.en)} 移出複習本">移出複習本</button>`
  : `<button class="btn ghost small" type="button" data-nb="add" data-wid="${esc(w.id)}" aria-label="把 ${esc(w.en)} 加入複習本">📌 加入複習本</button>`;
const sayBtn = w => `<button class="btn ghost small" type="button" data-say="${esc(w.en)}" aria-label="聽 ${esc(w.en)}">🔊</button>`;
// 一個字可以在好幾門課程（單元引用單字 ID）：顯示這個班看得到的那一門（家看得到就是家）
const courseOf = (ctx, w) => shownCourseId(ctx.state.courses, ctx.state.words, w);
const courseName = (ctx, w) => ctx.state.courses.find(c => c.id === courseOf(ctx, w))?.name || '';

// ── 單字本：搜尋這個班看得到的字；沒輸入時列已學的字 ──
function wordRow(ctx, w) {
  const { user, classInfo } = ctx.state, st = wordStatus(user, classInfo.id, w.id), sr = getSR(user, classInfo.id, w.id);
  return `<li data-word="${esc(w.en)}"><span class="w" lang="en">${esc(w.en)}</span>${picSpan(w.en, 'me-pic')}<span>${esc(w.zh)}${w.pos ? ` <small class="dim">${esc(w.pos)}</small>` : ''}</span>
    <span class="spacer"></span><span class="pill ${st.cls}">${st.text}</span>${user.known?.[w.id] ? `<span class="pill">${esc(srLabel(sr, ctx.today()))}</span>` : ''}${sayBtn(w)}${nbBtn(user, w)}</li>`;
}
function bookResults(ctx) {
  const q = meUI(ctx).q, { words, user } = ctx.state;
  if (!q.trim()) {
    const learned = words.filter(w => user.known?.[w.id]);
    return `<h2 id="book-title">已學 ${learned.length} 字</h2>${learned.length ? `<ul class="list" id="book-list">${learned.slice(0, LIST_MAX).map(w => wordRow(ctx, w)).join('')}</ul>${learned.length > LIST_MAX ? `<p class="dim">還有 ${learned.length - LIST_MAX} 個字，請用上面的搜尋。</p>` : ''}` : '<p class="dim">還沒有學過的字。先做今日任務。</p>'}`;
  }
  const r = searchWords(words, q);
  return `<h2 id="book-title">搜尋「${esc(q.trim())}」：${r.list.length + r.more} 個字</h2>${r.list.length ? `<ul class="list" id="book-list">${r.list.map(w => wordRow(ctx, w)).join('')}</ul>` : '<p id="book-none">找不到符合的單字</p>'}
    ${r.more ? `<p class="dim">還有 ${r.more} 個結果，請輸入更精確的關鍵字</p>` : ''}`;
}
const book = {
  html: ctx => `<label class="me-search"><span>搜尋這個班的單字（英文、中文、例句）</span><input type="search" id="book-q" value="${esc(meUI(ctx).q)}" autocomplete="off" lang="en" placeholder="例如 cat 或 貓"></label>
    <div id="book-results">${bookResults(ctx)}</div>`,
  bind(ctx) {
    const input = ctx.doc.getElementById('book-q'), out = ctx.doc.getElementById('book-results');
    let t = null;
    // 打字只重畫結果（150ms 後），不寫任何資料
    input.oninput = () => { ctx.win.clearTimeout(t); t = ctx.win.setTimeout(() => { meUI(ctx).q = input.value; out.innerHTML = bookResults(ctx); bindNotebook(ctx); }, 150); };
    bindNotebook(ctx);
  },
};

// ── 複習本：這個班看得到的字；移出一個字寫一次，全部移出也只寫一次 ──
const notebook = {
  html(ctx) {
    const { user, words } = ctx.state, v = notebookView(user, words);
    return `<h2 id="nb-title">複習本 ${v.here.length} 個字</h2><p class="dim">今日任務測驗答錯的字會自動加入；也可以在單字本按 📌 加入。移出只是拿掉這個字，不改複習排程和成績。</p>
      ${v.elsewhere ? `<p class="notice" id="nb-elsewhere">另有 ${v.elsewhere} 個字在別班的課程，切到那個班才看得到。</p>` : ''}
      ${v.here.length ? `<ul class="list" id="nb-list">${v.here.map(w => { const acc = accuracy(user, w.id), c = courseName(ctx, w);
        return `<li data-word="${esc(w.en)}"><span class="w" lang="en">${esc(w.en)}</span>${w.phonetic ? `<span class="dim">[${esc(w.phonetic)}]</span>` : ''}<span>${esc(w.zh)}</span>
          <span class="dim">${c ? '📚 ' + esc(c) : ''}${acc !== null ? `・答題正確率 ${acc}%` : ''}</span><span class="spacer"></span>${sayBtn(w)}${nbBtn(user, w)}</li>`; }).join('')}</ul>
        <div class="row" style="margin-top:12px">${v.here.length >= 2 ? '<button class="btn small" type="button" id="nb-practice">練習這些字（不加分）</button>' : ''}<button class="btn ghost small" type="button" id="nb-clear">全部移出（${v.here.length} 個）</button></div>`
        : '<p id="nb-empty">複習本是空的。今日任務測驗答錯的字會自動加入，也可以在單字本按 📌 加入。</p>'}`;
  },
  bind(ctx) {
    bindNotebook(ctx);
    const { doc } = ctx, v = notebookView(ctx.state.user, ctx.state.words);
    const clr = doc.getElementById('nb-clear');
    if (clr) clr.onclick = () => {
      const m = modal(doc, `<h2>全部移出複習本？</h2><p>這個班看得到的 ${v.here.length} 個字會移出複習本（別班的字不動）。複習排程和成績不會改。</p>
        <div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-close>取消</button><button class="btn" type="button" id="nb-clear-ok">全部移出</button></div>`);
      m.el.querySelector('#nb-clear-ok').onclick = () => { m.close(); const here = new Set(ctx.state.words.map(w => w.id)), ids = (ctx.state.user.notebook || []).filter(id => here.has(id));
        writeNotebook(ctx, notebookClearPatch(ctx.state.user, ctx.state.words) ? { remove: ids } : null, '已全部移出'); };
    };
    const pr = doc.getElementById('nb-practice');
    if (pr) pr.onclick = () => ctx.courseRun.start({ key: 'p:mc', course: { id: courseOf(ctx, v.here[0]) }, ids: v.here.map(w => w.id), pool: ctx.state.words.map(w => w.id),
      chip: ['複習本', `${v.here.length} 字`], range: '複習本', zh: '看答案時才出現', backHash: '#me-notebook' });
  },
};

// ── 錯字本：待訂正、複習排程、錯題紀錄分開（照原型）──
const wrong = {
  async html(ctx) {
    const { account, classInfo, words, user, settings } = ctx.state;
    await ctx.courseRun.flushPending();   // 之前沒存起來的錯字、訂正先補送（存不進去會說）
    const log = await ctx.adapter.getPracticeLog(account.id, classInfo.id).catch(() => null);
    const unsaved = ctx.courseRun.unsaved();
    const pend = pendingRows(log, words), mis = mistakeRows(log, user, classInfo.id, words, ctx.today()), b = reviewBuckets(user, classInfo, settings, words, ctx.today());
    const byId = new Map(words.map(w => [w.id, w])), misWords = [...new Set(mis.map(m => m.id))].map(id => byId.get(id));
    meUI(ctx).pend = pend;
    const cell = (label, n, id) => `<div class="stat"><div class="k">${label}</div><div class="v" data-bucket="${id}">${n}</div></div>`;
    return `<h2 id="pend-title">待訂正 ${pend.length} 字</h2><p class="dim">課程練習、考試答錯還沒訂正對的字。訂正答對就移出這裡；訂正不加分、不改複習排程。</p>
      ${unsaved ? `<p class="notice warn" id="me-unsaved" role="alert">有 ${unsaved} 筆錯題紀錄或訂正還沒存起來，所以這裡還沒更新。會再存一次（只會記一次）。</p>` : ''}
      ${pend.length ? `<ul class="list" id="pending">${pend.map(p => `<li data-word="${esc(p.w.en)}"><span class="w" lang="en">${esc(p.w.en)}</span><span>${esc(p.w.zh)}</span><span class="spacer"></span><span class="pill bad">${esc(p.from)}・錯 ${p.n} 次</span></li>`).join('')}</ul>
        <button class="btn" type="button" id="fix-all" style="margin-top:12px">訂正全部</button>` : '<p id="pending-empty">目前沒有待訂正的字 👍</p>'}
      <h2 style="margin-top:18px">複習排程</h2><p class="dim">照 VocabMaster 原本的排程：由今日任務第一次作答決定（答對升一格；新字答錯明天再來；複習字答錯回到 1～2 天），訂正不改排程。課程練習、考試、自然拼讀只記錯題，不動排程。</p>
      ${b.total ? `<p class="notice ${b.due ? 'warn' : ''}" id="review-today">${b.due ? `今天要複習 ${b.today} 個字${b.deferred ? `，另有 ${b.deferred} 個順延到後面幾天（避免一次太多）` : '，已排進今日任務'}` : '今天沒有待複習的字 ✓'}</p>
        <div class="grid g4" id="review-buckets">${cell('⏰ 待複習', b.due, 'due')}${cell('📅 明天', b.tomorrow, 'tomorrow')}${cell('📆 本週', b.week, 'week')}${cell('🗓️ 之後', b.later, 'later')}${cell('🎓 畢業', b.graduated, 'graduated')}</div>
        <p class="dim" style="margin-top:8px">答對的字依 ${b.intervals.join('、')} 天間隔複習，${b.intervals.at(-1)} 天那次也答對就畢業，之後偶爾抽查。</p>` : '<p class="dim" id="review-none">這個班還沒有複習排程。</p>'}
      ${misWords.length ? `<h3 style="margin-top:12px">錯過的字現在的排程</h3><ul class="list" id="review">${misWords.map(w => `<li data-word="${esc(w.en)}"><span class="w" lang="en">${esc(w.en)}</span><span>${esc(w.zh)}</span><span class="spacer"></span><span class="pill">${esc(user.known?.[w.id] ? srLabel(getSR(user, classInfo.id, w.id), ctx.today()) : '不在今日任務排程')}</span></li>`).join('')}</ul>` : ''}
      <h2 style="margin-top:18px">錯題紀錄 ${mis.length} 筆</h2><p class="dim">第一次答錯就記一筆，訂正後也保留，老師看易錯字用。今日任務的錯字列近 14 天；考試的原始成績在「積分與考試」。</p>
      ${mis.length ? `<ul class="list" id="mistakes">${mis.slice(0, 20).map(m => `<li data-word="${esc(byId.get(m.id).en)}"><span class="w" lang="en">${esc(byId.get(m.id).en)}</span><span>${esc(byId.get(m.id).zh)}</span><span class="dim">${esc(m.from)}</span><span class="spacer"></span><span class="dim">${esc(m.at)}</span></li>`).join('')}</ul>` : '<p class="dim" id="mistakes-empty">還沒有。</p>'}`;
  },
  bind(ctx) {
    const f = ctx.doc.getElementById('fix-all'), pend = meUI(ctx).pend || [];
    if (f) f.onclick = () => ctx.courseRun.fixPending(pend.map(p => p.id), courseOf(ctx, pend[0].w), '#me-wrong');
  },
};

const TABS = { book, notebook, wrong };
