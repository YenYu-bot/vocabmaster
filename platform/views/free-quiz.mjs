// 自由測驗（#course-quiz）：照 VocabMaster「練習 → 自由測驗」和「複習本 → 測驗」。出題在 features/free-quiz.mjs，積分在 features/points.mjs。
//   每答一題就存一次（資料層 commitQuizAnswer，帶 opId＝這一輪的 ID＋第幾題）：答對 +10（同一天自由測驗最多 100 分）、答錯加入複習本、quiz_stats 那個字 +1。
//   這一題還沒確認存好就不能按下一題：存不進去寫「這題還沒確認儲存，請重試。重試不會重複加分。」＋再存一次（照 sendQuizAnswer）。
//   新平台多的：作答狀態存本機（帳號＋班級一格），重新整理接著做、答過的題不能重答；兩個分頁同一題同一個 opId，只算一次。
import { esc, toast } from '../core/dom.mjs';
import { freeQuizKey, readJSON, removeKey } from '../data/store.mjs';
import { newOpId } from '../features/practice-log.mjs';
import { courseWordIds } from '../features/course-words.mjs';
// 這門課程的字（單元引用的字也算，一個字一次）
const courseWords = (c, words) => { const ids = new Set(courseWordIds(c, words)); return words.filter(w => ids.has(w.id)); };
import { QUIZ_COUNTS, QUIZ_MODES, modeName, minWords, buildFreeQuiz, setupNote, validQuizRun, quizOpId } from '../features/free-quiz.mjs';
import { FREE_QUIZ_DAILY_CAP, POINTS, quizPointsLeft } from '../features/points.mjs';
import { renderMC, renderSpell, renderBlocks } from '../ui/questions.mjs';
import { postCue } from './tools.mjs';

export const QUIZ_RULE = `答對每題 ${POINTS.quiz} 分，同一天自由測驗最多拿 ${FREE_QUIZ_DAILY_CAP} 分；答錯的字自動加入複習本（照 VocabMaster 自由測驗）。不改複習排程。`;
const ui = ctx => (ctx.quizUI ||= { course: '', count: 10, mode: 'mc' });

export function createFreeQuiz(ctx) {
  const { doc } = ctx;
  let st = null, saving = null;
  const key = () => freeQuizKey(ctx.state.account.id, ctx.state.classInfo.id);
  const save = () => ctx.saveLocal(key(), st);
  const word = id => ctx.state.words.find(w => w.id === id);
  const back = () => ctx.go('#course-quiz', true);
  const unsaved = () => !!st && st.ans.some(a => !a.saved);
  const nbWords = () => { const nb = new Set(ctx.state.user.notebook || []); return ctx.state.words.filter(w => nb.has(w.id)); };

  const api = {
    load() {
      if (!ctx.state.account) return null;
      const raw = readJSON(ctx.storage, key()), s = validQuizRun(raw, ctx.state.words.map(w => w.id));
      if (!s && raw) removeKey(ctx.storage, key());
      return s;
    },
    reset() { st = null; saving = null; },
    clear() { removeKey(ctx.storage, key()); st = null; },
    nbWords,
    start({ source, courseId, mode, count }) {
      const pool = source === 'notebook' ? nbWords() : courseWords(ctx.state.courses.find(c => c.id === courseId), ctx.state.words);
      const m = source === 'notebook' ? 'mixed' : mode;
      if (pool.length < (source === 'notebook' ? 2 : minWords(m))) { toast(doc, source === 'notebook' ? '複習本至少需要 2 個單字才能開始測驗' : setupNote(pool, m, count)); return; }
      st = { runId: newOpId('fq'), source, courseId: source === 'notebook' ? '' : courseId, mode: m, qs: buildFreeQuiz(pool, { mode: m, count: source === 'notebook' ? 0 : count }), ans: [], gain: 0, day: ctx.today() };
      save(); api.run();
    },
    resume() { st = api.load(); if (!st) return back(); api.run(); },
    run() {
      const i = st.ans.length;
      if (unsaved()) return pendingScreen();
      if (i >= st.qs.length) { st.finished = true; save(); ctx.frame.close(); return back(); }
      const [id, type] = st.qs[i], w = word(id);
      const parts = ctx.frame.show({ title: '自由測驗', i, n: st.qs.length, chip: ['自由測驗', st.source === 'notebook' ? '複習本' : modeName(st.mode)], info: `今天還能拿 ${quizPointsLeft(ctx.state.user, ctx.today())} 分`, back: () => back() });
      const env = { ...parts, doc, word: w, pool: ctx.state.words, batch: st.qs.map(q => word(q[0])).filter(Boolean), audio: ctx.audio, token: ctx.token, postCue: x => postCue(ctx, x),
        onRecord: (ok, given) => { st.ans.push({ ok: !!ok, given: String(given ?? '').slice(0, 60), saved: false }); save(); commit(i, parts.box); },
        onNext: () => next(i, parts) };
      if (type === 'mc') renderMC(env); else if (type === 'blocks') renderBlocks(env); else renderSpell(env);
    },
  };

  // 存這一題（同一個 opId 重送只算一次）
  function commit(i, box) {
    const my = ctx.token.capture(), epoch = ctx.state.epoch, run = st, a = run.ans[i];
    const op = { opId: quizOpId(run, i), wid: run.qs[i][0], ok: a.ok, today: ctx.today(), classId: ctx.state.classInfo.id, courseId: run.courseId };
    const status = t => { if (!box || !my.alive()) return; let el = box.querySelector('#fq-status'); if (!el) { el = doc.createElement('p'); el.id = 'fq-status'; el.setAttribute('role', 'status'); box.append(el); } el.className = 'dim'; el.innerHTML = t; };
    status('正在儲存這題，請稍候…');
    saving = ctx.adapter.commitQuizAnswer(ctx.state.account.id, op).then(r => {
      if (ctx.state.epoch !== epoch || st !== run) return false;
      a.saved = true; a.gain = r.gain || 0; run.gain = run.ans.reduce((k, x) => k + (x.gain || 0), 0); save();
      ctx.setUser(r.user);
      status(a.ok ? (a.gain ? `<b>+${a.gain} 分</b>` : `今天的自由測驗積分已經滿了（一天最多 ${FREE_QUIZ_DAILY_CAP} 分），這題不加分`) : (r.toNotebook ? '這個字加入複習本了' : '這個字已經在複習本裡'));
      return true;
    }).catch(() => {
      if (ctx.state.epoch !== epoch || st !== run) return false;
      status('');
      if (box && my.alive()) failNote(box, () => commit(i, box));
      return false;
    }).finally(() => { saving = null; });
    return saving;
  }
  function failNote(box, retry) {
    let el = box.querySelector('#fq-save-failed');
    if (!el) { el = doc.createElement('div'); el.id = 'fq-save-failed'; el.className = 'notice warn'; el.setAttribute('role', 'alert'); box.append(el); }
    el.innerHTML = '這題還沒確認儲存，請重試。重試不會重複加分。<div class="row" style="margin-top:6px"><button class="btn small" type="button" id="fq-retry">再存一次</button></div>';
    el.querySelector('#fq-retry').onclick = () => { el.remove(); retry(); };
  }
  async function next(i, parts) {
    if (saving) await saving;
    if (!st || !st.ans[i]) return;
    if (st.ans[i].saved) return api.run();
    failNote(parts.box, () => commit(i, parts.box));
  }
  // 重新整理時上一題還沒存好：先存好才接著做
  function pendingScreen() {
    const i = st.ans.findIndex(a => !a.saved), w = word(st.qs[i][0]);
    const parts = ctx.frame.show({ title: '自由測驗', i, n: st.qs.length, chip: ['自由測驗', '還沒存好'], back: () => back() });
    parts.box.innerHTML = `<div class="qbox" id="fq-pending"><p>第 ${i + 1} 題（<b lang="en">${esc(w?.en || '')}</b>）的作答還沒確認儲存。</p></div>`;
    failNote(parts.box, async () => { if (await commit(i, parts.box)) api.run(); });
  }
  return api;
}

export function viewFreeQuiz(ctx) {
  const { classInfo, courses, user, words } = ctx.state, q = ctx.freeQuiz, o = ui(ctx), st = q.load(), today = ctx.today();
  const left = quizPointsLeft(user, today), got = FREE_QUIZ_DAILY_CAP - left;
  if (st && st.finished) return result(ctx, st);
  if (o.course !== 'notebook' && !courses.some(c => c.id === o.course)) o.course = courses[0]?.id || '';
  const nb = q.nbWords();
  const pool = o.course === 'notebook' ? nb : courseWords(courses.find(c => c.id === o.course), words);
  const note = o.course === 'notebook' ? (nb.length >= 2 ? `複習本裡這個班看得到的 ${nb.length} 個字全部出，混合題。` : '複習本至少需要 2 個單字才能開始測驗。') : setupNote(pool, o.mode, o.count);
  const can = o.course === 'notebook' ? nb.length >= 2 : courses.length && pool.length >= minWords(o.mode);
  ctx.shell.show(`<div class="stack"><div class="card" id="fq-card"><p class="dim">${esc(classInfo.name)}・練習</p><h1>自由測驗</h1>
    <p class="notice ${left ? '' : 'warn'}" id="fq-points">今天自由測驗已拿 ${got} / ${FREE_QUIZ_DAILY_CAP} 分${left ? `，還能拿 ${left} 分` : '：今天答對不再加分，一樣可以練習'}。</p>
    ${st ? `<div class="notice" id="fq-resume-card"><b>上次的自由測驗還沒做完</b>（第 ${Math.min(st.ans.length + 1, st.qs.length)} / ${st.qs.length} 題）
      <div class="row" style="margin-top:6px"><button class="btn small" type="button" id="fq-resume">接著做</button>${st.ans.some(a => !a.saved) ? '' : '<button class="btn ghost small" type="button" id="fq-drop">不做了（已拿到的積分會保留）</button>'}</div></div>` : ''}
    <div class="grid g3" style="margin-top:12px"><div class="field"><label for="fq-course">練習課程</label><select id="fq-course">${courses.map(c => `<option value="${esc(c.id)}" ${c.id === o.course ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      <option value="notebook" ${o.course === 'notebook' ? 'selected' : ''}>複習本（${nb.length} 個字）</option></select></div>
     <div class="field"><label for="fq-count">題數</label><select id="fq-count" ${o.course === 'notebook' ? 'disabled' : ''}>${QUIZ_COUNTS.map(n => `<option value="${n}" ${n === o.count ? 'selected' : ''}>${n} 題</option>`).join('')}</select></div>
     <div class="field"><label for="fq-mode">題型</label><select id="fq-mode" ${o.course === 'notebook' ? 'disabled' : ''}>${QUIZ_MODES.map(([m, t]) => `<option value="${m}" ${m === o.mode ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <p class="dim" id="fq-note">${esc(note)}</p><p class="dim" id="fq-rule">${QUIZ_RULE}</p>
    <div class="row"><button class="btn" type="button" id="fq-start" ${can && !st ? '' : 'disabled'}>開始測驗</button><a class="btn ghost" href="#course">回課程練習</a></div>
    ${st ? '<p class="dim">還有一輪沒做完，先接著做或按「不做了」。</p>' : ''}</div></div>`, 'course');
  const $ = id => ctx.doc.getElementById(id);
  $('fq-course').onchange = e => { o.course = e.target.value; viewFreeQuiz(ctx); };
  $('fq-count').onchange = e => { o.count = +e.target.value; viewFreeQuiz(ctx); };
  $('fq-mode').onchange = e => { o.mode = e.target.value; viewFreeQuiz(ctx); };
  $('fq-start').onclick = () => q.start({ source: o.course === 'notebook' ? 'notebook' : 'course', courseId: o.course, mode: o.mode, count: o.count });
  if ($('fq-resume')) $('fq-resume').onclick = () => q.resume();
  if ($('fq-drop')) $('fq-drop').onclick = () => { q.clear(); viewFreeQuiz(ctx); };
}

function result(ctx, st) {
  const { user, words } = ctx.state, byId = new Map(words.map(w => [w.id, w])), okN = st.ans.filter(a => a.ok).length, n = st.qs.length;
  const nb = new Set(user.notebook || []), removable = st.source === 'notebook' ? [...new Set(st.qs.filter((q, i) => st.ans[i]?.ok && nb.has(q[0])).map(q => q[0]))] : [];
  ctx.shell.show(`<section class="hero" id="fq-result"><div class="big" aria-hidden="true">📝</div><h1>測驗完成</h1>
    <div class="grid g3" style="margin-top:10px"><div class="stat"><div class="k">答對</div><div class="v" id="fq-correct">${okN} / ${n}</div></div>
     <div class="stat"><div class="k">正確率</div><div class="v" id="fq-pct">${n ? Math.round(okN / n * 100) : 0}%</div></div><div class="stat"><div class="k">這次積分</div><div class="v" id="fq-gain">+${st.gain || 0}</div></div></div>
    <p class="dim" id="fq-rule" style="margin-top:8px">${QUIZ_RULE}</p>
    <ul class="list" style="text-align:left;margin-top:12px" id="fq-items">${st.qs.map((q, i) => { const w = byId.get(q[0]), a = st.ans[i]; return `<li data-word="${esc(w?.en || q[0])}"><span class="w" lang="en">${esc(w?.en || q[0])}</span><span>${esc(w?.zh || '')}</span><span class="spacer"></span><span class="pill ${a?.ok ? 'ok' : 'bad'}">${a?.ok ? '答對' + (a.gain ? ` +${a.gain}` : '') : '答錯・加入複習本'}</span></li>`; }).join('')}</ul>
    ${removable.length ? `<div class="panel" id="fq-removable" style="margin-top:12px"><p>這些複習本單字你答對了：<span lang="en">${removable.map(id => esc(byId.get(id)?.en || id)).join('、')}</span></p><button class="btn small" type="button" id="fq-nb-remove">全部移出複習本</button></div>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn" type="button" id="fq-again">再做一次</button><a class="btn ghost" href="#course">回課程練習</a></div></section>`, 'course');
  ctx.doc.getElementById('fq-again').onclick = () => { ctx.freeQuiz.clear(); viewFreeQuiz(ctx); };
  const rm = ctx.doc.getElementById('fq-nb-remove');
  if (rm) rm.onclick = async () => {
    rm.disabled = true;
    try { const r = await ctx.adapter.commitNotebook(ctx.state.account.id, { remove: removable }); ctx.setUser(r.user); toast(ctx.doc, '已移出複習本'); result(ctx, st); }
    catch { rm.disabled = false; toast(ctx.doc, '複習本沒有存起來，請再按一次'); }
  };
}
