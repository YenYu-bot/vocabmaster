// 今日任務的作答流程：背誦 → 測驗 → 訂正 → 完成。規則在 features/today-task.mjs。
// 進度每一步都存本機（帳號＋班級＋日期），重新整理從中斷處接著做；雲端（資料層）只在「背完」和「完成」各寫一次。
import { esc, toast } from '../core/dom.mjs';
import { taskKey, readJSON, writeJSON, removeKey, sweepOldTasks } from '../data/store.mjs';
import { getSR } from '../data/adapter.mjs';
import * as R from '../features/today-task.mjs';
import { earnAchievements } from '../features/achievements.mjs';
import { renderQuestion, syllableLine } from '../ui/questions.mjs';
import { picSpan } from '../ui/picture.mjs';
import { postCue } from './tools.mjs';
import { stepsHtml } from './home.mjs';

export function createTodayRunner(ctx) {
  const { doc } = ctx;
  let st = null, saving = false, studyWrite = Promise.resolve();
  const key = () => taskKey(ctx.state.account.id, ctx.state.classInfo.id, ctx.today());
  const save = () => writeJSON(ctx.storage, key(), st);
  const plan = () => ctx.state.todayPlan;
  const wordById = id => ctx.state.words.find(w => w.id === id);
  const back = () => ctx.go('#today', true);

  const api = {
    loadState() {
      if (!ctx.state.account) return null;
      sweepOldTasks(ctx.storage, ctx.state.account.id, ctx.today());
      const s = R.validResume(readJSON(ctx.storage, key()), plan().words);
      if (!s) removeKey(ctx.storage, key());
      return s;
    },
    reset() { st = null; saving = false; studyWrite = Promise.resolve(); },
    resume() {
      const p = plan();
      if (p.dp?.quizDone) return ctx.go('#today', true);
      st = api.loadState();
      if (!st) {
        st = p.dp?.studyDone ? R.startQuiz(p.words, ctx.state.user, ctx.state.classInfo.id, p.dp.forgotIds || [], quizOpts())
          : R.startStudy(p.words);
        save();
      }
      if (st.stage === 'study') study();
      else if (st.stage === 'quiz') quiz();
      else if (st.stage === 'fix') fixIntro();
      else if (st.stage === 'saving') finish();
      else back();
    },
  };
  const quizOpts = () => ({ quizCount: ctx.state.settings?.quizCount || 0 });

  // ── 1 背誦 ──
  function study() {
    const p = plan(), id = st.queue[st.si], w = wordById(id);
    const sr = getSR(ctx.state.user, ctx.state.classInfo.id, id);
    const second = st.si >= p.words.length, isNew = p.newIds.has(id) && !sr;
    const tag = second ? '再看一次' : sr?.grad ? '抽查' : isNew ? '新字' : '複習';
    const open = isNew && !second;
    const { box, actions } = ctx.frame.show({ title: '今日任務・背誦', i: st.si, n: st.queue.length, chip: ['今日', tag], info: `第 ${st.si + 1} 張・共 ${st.queue.length} 張`, back });
    const sub = [syllableLine(w.en), w.phonetic ? '[' + w.phonetic + ']' : '', w.pos || ''].filter(Boolean).map(esc).join('　');
    box.innerHTML = `<div class="flash" id="flash"><div>${picSpan(w.en, 'flash-pic')}<div class="en" lang="en">${esc(w.en)}</div><div class="syl">${sub}</div>
      <div id="back" ${open ? '' : 'hidden'}><div class="zh">${esc(w.zh)}</div>${w.ex ? `<div class="ex" lang="en">${esc(w.ex)}</div>` : ''}</div>
      ${open ? '' : '<button class="btn ghost small" type="button" id="reveal">先想一下意思，再點這裡看答案</button>'}
      <p><button class="btn ghost small" type="button" data-say="${esc(w.en)}">🔊 聽發音</button></p></div></div>`;
    actions.innerHTML = '<button class="gpill" id="again" type="button">還不熟，等一下再一次</button><button class="gpill sun" id="know" type="button">記住了</button><p class="g-note">「還不熟」的字會排到最後再出現一次</p>';
    const rv = box.querySelector('#reveal');
    if (rv) rv.onclick = () => { box.querySelector('#back').hidden = false; rv.remove(); };
    const my = ctx.token.capture();
    ctx.audio.speakWord(w.en).catch(() => {});
    const mark = ok => {
      if (!my.alive()) return;
      st = R.studyMark(st, ok);
      if (!R.studyFinished(st)) { save(); return study(); }
      studyDone();
    };
    actions.querySelector('#know').onclick = () => mark(true);
    actions.querySelector('#again').onclick = () => mark(false);
  }

  function studyDone() {
    const p = plan(), { user, classInfo, account } = ctx.state;
    const forgot = st.forgot.slice();
    st = R.startQuiz(p.words, user, classInfo.id, forgot, quizOpts());
    save();
    // 背完寫一次：老師看得到「背完、還沒測驗」
    const patch = R.studyDonePatch({ user, key: p.key, words: p.words, forgot });
    const epoch = ctx.state.epoch;
    studyWrite = ctx.adapter.updateUser(account.id, patch).then(() => { if (ctx.state.epoch === epoch) ctx.applyPatch(patch); }).catch(() => {});
    quiz();
  }

  const qEnv = (parts, w) => ({ ...parts, doc, word: w, pool: ctx.state.words, batch: plan().words, audio: ctx.audio, token: ctx.token, postCue: x => postCue(ctx, x) });

  // ── 2 測驗 ──
  function quiz() {
    const i = st.ans.length;
    if (i >= st.quiz.length) {
      if (!R.wrongList(st).length) return finish();
      st = R.startFix(st); save();
      return fixIntro();
    }
    const [id, type] = st.quiz[i], w = wordById(id);
    const parts = ctx.frame.show({ title: '今日任務・測驗', i, n: st.quiz.length, chip: ['今日任務', '測驗'], info: type === 'mc' ? '選意思' : '拼字', back });
    renderQuestion({ ...qEnv(parts, w), onRecord: (ok, given) => { st = R.quizAnswer(st, ok, given); save(); }, onNext: () => quiz() }, type);
  }

  // ── 3 訂正 ──
  function fixIntro() {
    if (st.started) return fixRound();
    const left = st.fixQ.map(q => wordById(q[0]));
    ctx.shell.show(`<div class="stack"><div class="card" id="fix-card">${stepsHtml(2)}
      <h1>訂正 ${left.length} 個字</h1><p>第一次答對 ${R.firstTryCorrect(st)} / ${st.quiz.length}。只重考答錯的字，答錯會排到最後再考，全部答對才完成。訂正不加分，也不改複習排程。</p>
      <p>${left.map(w => `<b lang="en">${esc(w.en)}</b> ${esc(w.zh)}`).join('、')}</p><button class="btn" id="go" type="button">開始訂正</button></div></div>`, 'today');
    doc.getElementById('go').onclick = () => { st = { ...st, started: true }; save(); fixRound(); };
  }

  function fixRound() {
    if (!st.fixQ.length) return finish();
    const [id, type] = st.fixQ[0], w = wordById(id);
    const total = new Set(R.wrongList(st).map(x => x.id)).size;
    const parts = ctx.frame.show({ title: '今日任務・訂正', i: st.fixed.length, n: total, chip: ['今日任務', '訂正'], info: `還有 ${new Set(st.fixQ.map(q => q[0])).size} 個字`, back });
    renderQuestion({ ...qEnv(parts, w), onRecord: ok => { st = R.fixAnswer(st, ok); save(); }, onNext: ok => { if (!ok) toast(doc, '這個字等一下會再出現一次'); fixRound(); } }, type);
  }

  // ── 完成：算分、排複習，一次寫入 ──
  async function finish() {
    if (saving) return;
    saving = true;
    const epoch = ctx.state.epoch, uid = ctx.state.account.id;
    st = { ...st, stage: 'saving' }; save();
    ctx.frame.close();
    ctx.shell.show('<div class="card" id="saving"><p>存檔中…</p></div>', 'today');
    try {
      await studyWrite;
      if (ctx.state.epoch !== epoch) return;
      const p = plan(), { user, classInfo, courses, words } = ctx.state;
      // 已經完成過（例如重新整理、另一個分頁先存好了）：不再寫、不再加分
      if (!user.daily_progress?.[p.key]?.quizDone) {
        const r = R.finishPatch({ st, user, classId: classInfo.id, key: p.key, words: p.words, courses, allWords: words, today: ctx.today(), intervals: p.plan.intervals });
        // 新達成的成就併在同一次寫入（VocabMaster taskFinish 之後的 checkAchievements 是另一次寫入，這裡少寫一次）
        const badges = earnAchievements({ ...user, ...r.patch }, { today: ctx.today(), courseCount: courses.length });
        if (badges) r.patch.achievements = badges.achievements;
        await ctx.adapter.updateUser(uid, r.patch);
        if (badges) toast(doc, `解鎖 ${badges.fresh.length} 個成就：${badges.fresh.join('、')}`, 4500);
        if (ctx.state.epoch !== epoch) return;
        ctx.applyPatch(r.patch);
      }
      st = { stage: 'done', quiz: st.quiz, ans: st.ans, fixed: st.fixed || [] }; save();
      saving = false;
      ctx.go('#today', true);
    } catch {
      saving = false;
      if (ctx.state.epoch !== epoch) return;
      ctx.shell.show(`<div class="card" id="save-failed"><h1>成績還沒存起來</h1><p>作答都還在，再按一次就好。</p><button class="btn" id="retry" type="button">再存一次</button></div>`, 'today');
      doc.getElementById('retry').onclick = () => finish();
    }
  }
  return api;
}
