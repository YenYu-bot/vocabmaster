// 課程練習：書背（課本）→ 單元卡片（依發音規則分組）→ 右側「已選」面板 → 先學單字 → 練習、遊戲、單元闖關或考試。
// 外觀和用字照第 5 版原型（viewCourse、pickWords、換練習、練習設定面板）。
// 書背：這個班分派到的課本可以點；沒分派的課本顯示成灰色鎖住（主管未分派），點了也打不開、不載入單字。
// 注意：這只是畫面上的鎖。真正的班級教材隔離必須由 Firestore 規則保證（正式版教材讀取權限目前比班級分派寬）。
import { esc, toast, modal, shuffle } from '../core/dom.mjs';
import { courseUnits, unitIds, toggleIds, toggleSource, dropUnit, cleanSelection, selectedIds, chosenUnits, sourceUnits, sessionIds, rangeLabel, rangeChip, EXAM_MAX } from '../features/course-select.mjs';
import { PRACTICE, GAMES, QUEST, gameName, runWhere } from '../features/course-session.mjs';
import { pendingIds } from '../features/practice-log.mjs';
import { SLOTS } from './course-run.mjs';
import { picSpan } from '../ui/picture.mjs';
import { PICTURE_TYPES, ZH_MODES, hasPic, listName } from '../ui/prompt.mjs';
import { viewFreeQuiz } from './free-quiz.mjs';
import { viewGrammar } from './grammar.mjs';

const COLORS = ['c-blue', 'c-red', 'c-green', 'c-orange', 'c-purple', 'c-teal', 'c-ocean'], IMGS = ['🐸', '🦁', '🦒', '🦉', '🐳', '🐼', '🦊'];
export const RATES = Object.freeze({ '慢': 0.65, '中': 0.85, '快': 1 });
const SLOT_NAME = { practice: '練習', exam: '考試', quest: '單元闖關' };

// 練習按鈕：看圖選字、聽音選圖、圖卡照這一組字有沒有圖改名（全沒圖＝看中文選字、聽音選意思、中文卡；混在一起寫兩個名稱）
export function gameBtn([id, t, d, ic], kind, ws, dis = '') {
  const pic = ws.filter(hasPic).length, ln = kind === 'p' && PICTURE_TYPES.includes(id) ? listName(id, pic, ws.length) : null;
  return `<button class="gbtn" type="button" data-game="${kind}:${id}" ${dis}><span class="gic" aria-hidden="true">${ic}</span><span><b>${ln ? ln.name : t}</b><small>${ln ? ln.desc : d}</small></span></button>`;
}
export const gameLabel = (key, ws) => { const [k, id] = String(key).split(':'); return k === 'p' && PICTURE_TYPES.includes(id) ? listName(id, ws.filter(hasPic).length, ws.length).name : gameName(key); };
// 「中文意思何時出現」：只對有圖卡的字有意義（沒有圖的字中文就是題目，一定顯示）。這組字都沒有圖就不列這個設定，寫清楚為什麼。
function zhField(opt, ws) {
  const pic = ws.filter(hasPic).length, no = ws.length - pic;
  if (!pic) return `<p class="dim" id="o-zh-note">這些字沒有圖卡：題目是看中文作答（看中文選字、聽音選意思、中文卡），中文一定顯示，所以沒有「中文何時出現」可以選。</p>`;
  return `<div class="field"><label for="o-zh">有圖卡時，中文意思</label><select id="o-zh">${ZH_MODES.map(v => `<option ${opt.zh === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <p class="dim" id="o-zh-note">有圖卡的 ${pic} 個字照這個設定${no ? `；沒有圖的 ${no} 個字看中文作答，中文一定顯示` : ''}。</p>`;
}

// 會加正式積分的兩種練習（照 VocabMaster 原本的規則）
const MORE = `<div class="row"><a class="btn small" href="#course-quiz" id="go-quiz">📝 自由測驗</a><a class="btn small" href="#course-grammar" id="go-grammar">✏️ 文法</a>
  <span class="dim">這兩種照 VocabMaster 原本的規則加正式積分：自由測驗答對每題 10 分（一天最多 100），文法答對每題 5 分（同一組一天只算第一次）。下面的課本練習、遊戲、考試不加分。</span></div>`;

// sel＝選到的字；src＝來源單元（學生實際從哪幾課選的，照點的順序；platform-11），每本課本一份
export const courseUI = ctx => (ctx.courseUI ||= { opt: { mode: '練習', count: '全部', shuffle: false, rate: '中', zh: '看答案時才出現', game: 'p:card' }, sel: {}, src: {} });

const spinesOf = (ctx, book, selCount) => [...ctx.state.courses, ...ctx.state.lockedCourses].map((c, k) => ({
  s1: c.locked ? '未分派' : '課本', s2: c.name, img: IMGS[k % IMGS.length], color: COLORS[k % COLORS.length], data: c.id,
  href: c.locked ? '' : '#course-' + c.id, locked: !!c.locked, lockText: '（主管未分派給這班）', active: book && c.id === book.id, badge: book && c.id === book.id && selCount ? String(selCount) : '' }));

export async function viewCourse(ctx, rest = []) {
  const { courses, lockedCourses, words, account, classInfo } = ctx.state, doc = ctx.doc, epoch = ctx.state.epoch;
  // P2：自由測驗、文法（照 VocabMaster「練習」底下的兩頁；會加正式積分）
  if (rest[0] === 'quiz') return viewFreeQuiz(ctx);
  if (rest[0] === 'grammar') return viewGrammar(ctx);
  const ui = courseUI(ctx), opt = ui.opt;
  const want = rest[0];
  if (want && !courses.some(c => c.id === want)) {
    // 沒分派給這班（或不存在）的課本：不顯示內容，也不去讀單字
    return ctx.shell.show(`<div class="card notice warn" id="course-locked"><h1>這本主管還沒分派給這班</h1><p>${esc(classInfo.name)}看不到這本課本的單字。</p><a class="btn" href="#course">回課程練習</a></div>`, 'course', spinesOf(ctx, null, 0));
  }
  if (!courses.length) return ctx.shell.show(`<div class="card" id="course-none"><h1>課程練習</h1><p>這個班還沒有分派課本。</p>${MORE}</div>`, 'course', spinesOf(ctx, null, 0));
  const book = courses.find(c => c.id === want) || courses[0];
  const units = courseUnits(book, words);
  await ctx.courseRun.flushPending();   // 之前沒存起來的錯字、訂正先補送（存不進去會說）
  if (ctx.state.epoch !== epoch) return;
  const [log, exams] = await Promise.all([ctx.adapter.getPracticeLog(account.id, classInfo.id), ctx.adapter.listExamRecords(account.id, classInfo.id)]);
  if (ctx.state.epoch !== epoch) return;
  if (!ui.sel[book.id]) { ui.sel[book.id] = units.length ? unitIds(units[0]) : []; ui.src[book.id] = units.length ? [units[0].id] : []; }
  const byId = new Map(words.map(w => [w.id, w]));
  const saved = SLOTS.map(s => [s, ctx.courseRun.load(s)]).filter(x => x[1]);

  const render = () => {
    let sel = cleanSelection(new Set(ui.sel[book.id]), units);
    const src = ui.src[book.id];
    // 改選取：字和來源單元一起改（src 不給就不動）
    const setSel = (s, nextSrc) => { ui.sel[book.id] = [...s]; if (nextSrc) ui.src[book.id] = nextSrc; render(); };
    const chosen = chosenUnits(units, sel, src), chosenIds = new Set(chosen.map(u => u.id)), n = sel.size, exam = opt.mode === '考試';
    const dis = n ? '' : 'disabled';
    const selWords = [...sel].map(id => byId.get(id)).filter(Boolean);
    const goLabel = exam ? '開始考試' : `開始：${gameLabel(opt.game, selWords)}`;
    const total = new Set(units.flatMap(unitIds)).size;   // 一個字在好幾個單元只算一次
    const btn = (g, kind) => gameBtn(g, kind, selWords, dis);
    const gameLists = () => `<h3>練習</h3><div class="glist">${PRACTICE.map(g => btn(g, 'p')).join('')}</div><h3>遊戲</h3><div class="glist">${GAMES.map(g => btn(g, 'g')).join('')}</div>
      <h3>單元闖關</h3><div class="glist">${btn(QUEST, 'q')}</div>`;
    const card = u => {
      // 卡片打勾＝這一課是選的課（來源單元）。字被別課選到、這一課沒點過的，卡片不打勾（共用的字算在選的那一課）
      const ids = unitIds(u), mine = chosenIds.has(u.id), all = mine && ids.every(id => sel.has(id)), some = mine && ids.some(id => sel.has(id));
      return `<div class="unit ${some ? 'on' : ''}" data-unit="${esc(u.id)}"><div class="pics" aria-hidden="true">${ids.slice(0, 3).map(id => { const w = byId.get(id), p = picSpan(w.en); return p ? `<span>${p}</span>` : `<span class="pz">${esc(w.zh)}</span>`; }).join('')}</div>
        <div class="body"><div class="uh"><b>${esc(u.name)}</b><small>${ids.length} 字${u.lesson ? `・<a class="lesson-link" href="#phonics-${+u.lesson}" data-lesson-link="${+u.lesson}">＝自然拼讀第 ${+u.lesson} 堂</a>` : ''}</small><input type="checkbox" data-whole="${esc(u.id)}" ${all ? 'checked' : ''} aria-label="${esc(u.name)} 整課"></div>
        <div class="groups">${u.groups.map((g, k) => { const on = mine && g.ids.every(id => sel.has(id)); return `<label class="grp ${on ? 'on' : ''}"><input type="checkbox" data-grp="${esc(u.id)}:${k}" ${on ? 'checked' : ''}><b>${esc(g.rule)}</b><span lang="en">${g.ids.map(id => esc(byId.get(id).en)).join('、')}</span></label>`; }).join('')}</div></div></div>`;
    };
    const pend = pendingIds(log).filter(id => byId.has(id));
    const resumeHtml = saved.map(([slot, st]) => `<div class="notice" id="resume-${slot}"><b>上次的${SLOT_NAME[slot]}「${esc(st.title)}」還沒做完</b>（${esc(runWhere(st))}）
      <div class="row" style="margin-top:6px"><button class="btn small" type="button" data-resume="${slot}">${slot === 'exam' ? '接著考' : '接著做'}</button>
      ${slot === 'exam' ? (st.phase === 'q' ? '<button class="btn ghost small" type="button" id="exam-submit">提前交卷（沒答的題算錯）</button>' : '') : `<button class="btn ghost small" type="button" data-drop="${slot}">不做了</button>`}</div></div>`).join('');
    ctx.shell.show(`<div class="layout"><section>
      ${resumeHtml ? `<div class="stack" style="margin-bottom:14px">${resumeHtml}</div>` : ''}
      <div class="card" id="more-practice" style="margin-bottom:14px">${MORE}</div>
      <div class="head-row"><h1>${esc(book.name)}</h1><span class="dim">共 ${units.length} 課、${total} 字（合成資料）</span><span class="spacer"></span>
       <button class="btn ghost small" id="all-on" type="button">全選這冊</button><button class="btn ghost small" id="all-off" type="button">取消這冊</button></div>
      <div class="ugrid" id="units">${units.map(card).join('')}</div>
      <div class="card" id="pending-card" style="margin-top:18px"><h2>待訂正 ${pend.length} 個字</h2>
       <p class="dim">錯題紀錄 ${log.mistakes.length} 筆（訂正後也保留）。訂正只把字移出待訂正，不改複習排程，也不加分。</p>
       ${pend.length ? `<p lang="en" id="pending-words">${pend.map(id => esc(byId.get(id).en)).join('、')}</p><button class="btn small" type="button" id="pending-fix">訂正這些字</button>` : ''}</div>
     </section>
     <aside class="panel" id="sel-panel" aria-label="已選">
      <h2 id="sel-title">已選 ${chosen.length} 課、${n} 個單字</h2>
      <div>${chosen.map(u => `<button class="chip" type="button" data-unchip="${esc(u.id)}" aria-label="取消 ${esc(u.name)}"><b>${esc(book.name)}</b><span>${esc(u.name.replace('Unit ', 'U'))}</span></button>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn ghost small" id="pick" type="button">看字表／挑單字</button><button class="btn ghost small" id="clear" type="button">全部取消</button></div>
      <div class="row" style="margin-top:12px"><button class="btn ghost wide" id="learn" type="button" ${dis}>先學單字（字卡）</button></div>
      <div class="row" style="margin-top:12px"><button class="btn wide" id="p-go" type="button" ${dis}>${esc(goLabel)}</button></div>
      <div class="seg" role="tablist" aria-label="模式"><button type="button" role="tab" data-mode="練習" aria-selected="${!exam}" aria-pressed="${!exam}">練習</button><button type="button" role="tab" data-mode="考試" aria-selected="${exam}" aria-pressed="${exam}">考試</button></div>
      <div class="field"><label for="o-count">題數</label><select id="o-count">${['全部', '10', '20', '30'].map(v => `<option ${opt.count === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
       <label><input type="checkbox" id="o-shuffle" ${opt.shuffle ? 'checked' : ''}> 打亂順序</label></div>
      <div class="field"><label for="o-rate">發音</label><select id="o-rate">${Object.keys(RATES).map(v => `<option ${opt.rate === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      ${zhField(opt, selWords)}
      ${!exam ? `${gameLists()}<p class="dim">練習、遊戲和單元闖關的分數只算這次，不加正式積分，也不改複習排程。</p>`
        : `<h3>考試</h3><p class="dim">選意思加打字拼字，作答時不顯示答案，只算第一次作答，考試中沒有訂正。考完寫一次考試紀錄，老師看得到；不加正式積分。最多 ${EXAM_MAX} 題。</p>
       <button class="btn wide" id="exam" type="button" ${dis}>開始考試</button>
       ${exams.length ? `<h3 style="margin-top:12px">最近的考試</h3><ul class="list" id="exam-list">${exams.slice(0, 3).map(r => `<li><span>${esc(r.range)}</span><span class="spacer"></span><b>${r.correct} / ${r.total}</b></li>`).join('')}</ul>` : ''}`}
     </aside></div>
     <div class="startbar"><b id="sb-count">已選 ${n} 字</b><span class="spacer"></span>${exam ? '' : `<button class="btn ghost small" id="sb-pick" type="button" ${dis}>換練習</button>`}<button class="btn small" id="sb-go" type="button" ${dis}>${esc(goLabel)}</button></div>`,
    'course', spinesOf(ctx, book, chosen.length));
    doc.body.classList.add('has-startbar');
    const $ = id => doc.getElementById(id);
    doc.querySelectorAll('[data-spine]').forEach(s => { if (s.getAttribute('aria-disabled') === 'true') s.onclick = () => toast(doc, '這本主管還沒分派給這班'); });
    // 整課：這一課已經是選的課、而且字都選了 → 取消；不然 → 選這一課（字全選，記成來源單元）
    const wholeOn = u => !(chosenIds.has(u.id) && unitIds(u).every(id => sel.has(id)));
    doc.querySelectorAll('.unit').forEach(c => c.onclick = e => { if (e.target.closest('label.grp') || e.target.closest('[data-lesson-link]')) return; const u = units.find(x => x.id === c.dataset.unit); if (wholeOn(u)) setSel(toggleIds(sel, unitIds(u), true), toggleSource(chosen.map(x => x.id), u.id, true)); else drop(u.id); });
    doc.querySelectorAll('[data-grp]').forEach(i => i.onchange = () => { const [uid, k] = i.dataset.grp.split(':'); const cur = chosen.map(x => x.id); setSel(toggleIds(sel, units.find(x => x.id === uid).groups[+k].ids, i.checked), i.checked && !cur.includes(uid) ? [...cur, uid] : cur); });
    const drop = uid => { const r = dropUnit(units, sel, src, uid); setSel(r.sel, r.src); };
    doc.querySelectorAll('[data-unchip]').forEach(c => c.onclick = () => drop(c.dataset.unchip));
    $('all-on').onclick = () => setSel(new Set(units.flatMap(unitIds)), units.map(u => u.id));
    $('all-off').onclick = $('clear').onclick = () => setSel(new Set(), []);
    doc.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { opt.mode = b.dataset.mode; render(); });
    $('o-count').onchange = e => { opt.count = e.target.value; };
    $('o-shuffle').onchange = e => { opt.shuffle = e.target.checked; };
    $('o-rate').onchange = e => { opt.rate = e.target.value; ctx.audio.rate = RATES[opt.rate]; };
    if ($('o-zh')) $('o-zh').onchange = e => { opt.zh = e.target.value; };
    $('pick').onclick = () => pickWords(ctx, units, byId, sel, chosen.map(x => x.id), setSel);
    $('learn').onclick = () => ctx.courseRun.learn(selectedIds(units, sel), opt.zh, () => render());
    const go = key => {
      if (!sel.size) return toast(doc, '先勾單元或單字組');
      if (key !== 'exam') opt.game = key;
      const ids = sessionIds(units, sel, { count: opt.count, shuffle: opt.shuffle, exam: key === 'exam' }, shuffle);
      const all = selectedIds(units, sel), pool = all.length >= 4 ? all : [...new Set(units.flatMap(unitIds))];
      ctx.courseRun.start({ key, course: book, ids, pool, chip: rangeChip(book, units, sel, src), range: rangeLabel(book, units, sel, src), zh: opt.zh, units: sourceUnits(units, sel, src) });
    };
    const bindGames = root => root.querySelectorAll('[data-game]').forEach(b => b.onclick = () => { b.closest('.modal-back')?.remove(); go(b.dataset.game); });
    bindGames(doc);
    const startNow = () => go(exam ? 'exam' : opt.game);
    $('p-go').onclick = startNow; $('sb-go').onclick = startNow;
    if ($('exam')) $('exam').onclick = () => go('exam');
    if ($('sb-pick')) $('sb-pick').onclick = () => {
      const m = modal(doc, `<h2 id="gp-t">換練習</h2><p class="dim">點一下就開始，用已選的 ${n} 個字。</p>${gameLists()}
        <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" id="gp-close" type="button" data-close>關閉</button></div>`);
      bindGames(m.el);
    };
    doc.querySelectorAll('[data-resume]').forEach(b => b.onclick = () => { if (!ctx.courseRun.resume(b.dataset.resume)) viewCourse(ctx, rest); });
    doc.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => { ctx.courseRun.clear(b.dataset.drop); viewCourse(ctx, rest); });
    if ($('exam-submit')) $('exam-submit').onclick = () => ctx.courseRun.submitEarly();
    if ($('pending-fix')) $('pending-fix').onclick = () => ctx.courseRun.fixPending(pend, book.id);
  };
  render();
}

// 看字表／挑單字：照原型，按單元、規則組列出每個字
// 在某一課打勾一個字：那一課也記成來源單元（共用的字算在你勾的那一課）
function pickWords(ctx, units, byId, sel, src, setSel) {
  const m = modal(ctx.doc, `<h2 id="pk-t">看字表／挑單字</h2>
    ${units.map(u => `<h3 style="margin-top:12px">${esc(u.name)}</h3>${u.groups.map(g => `<div class="row" style="margin:4px 0"><b style="color:var(--blue);min-width:48px">${esc(g.rule)}</b>${g.ids.map(id => `<label class="pill pick"><input type="checkbox" data-w="${esc(id)}" data-u="${esc(u.id)}" ${sel.has(id) ? 'checked' : ''}> <span lang="en">${esc(byId.get(id).en)}</span> ${esc(byId.get(id).zh)}</label>`).join('')}</div>`).join('')}`).join('')}
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn" id="pk-ok" type="button">完成</button></div>`);
  const ok = m.el.querySelector('#pk-ok');
  ok.onclick = () => {
    let s = new Set(sel), next = src.slice();
    // 同一個字出現在好幾課：有一格打勾就算選了（打勾的那幾課記成來源單元），每一格都沒勾才算取消
    const want = new Map();
    m.el.querySelectorAll('[data-w]').forEach(i => { want.set(i.dataset.w, want.get(i.dataset.w) || i.checked); if (i.checked && !sel.has(i.dataset.w) && !next.includes(i.dataset.u)) next.push(i.dataset.u); });
    want.forEach((on, id) => { s = toggleIds(s, [id], on); });
    m.close(); setSel(s, next);
  };
  ok.focus();
}
