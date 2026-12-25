// 今日任務的作答流程：背誦 → 測驗 → 訂正 → 完成。規則在 features/today-task.mjs。
// 進度每一步都存本機（帳號＋班級＋日期），重新整理從中斷處接著做；雲端（資料層）只在「背完」和「完成」各寫一次。
// P0：兩次寫入都走資料層的原子提交（commitStudyDone、commitDailyTask），在提交那一刻讀最新的學習紀錄再合併，
//   不用這個分頁記憶體裡的舊快照算整份 score、sr、daily_progress（兩個分頁、兩個班不會互相蓋掉）；
//   「這一天這一班已經完成」也由資料層判斷，重送、重新整理、同班另一個分頁先存好，都不會再加分。
// P2：逾期複習（補複習）用同一套流程（照 VocabMaster：startOverdueReview → taskStart kind='overdue'），只換 mode（views/overdue.mjs overdueMode）：
//   這批字開始時就固定（batch）、帶自己的 opId；不寫「背完」；完成走 commitOverdueReview（第一次答對每題 10 分、只改這批字的排程）。
import { esc, toast } from '../core/dom.mjs';
import { hasDistinctSense } from '../core/words.mjs';
import { taskKey, readJSON, removeKey, sweepOldTasks } from '../data/store.mjs';
import { getSR } from '../data/adapter.mjs';
import {progressKey} from '../../modules/daily-task.js';
import * as R from '../features/today-task.mjs';
import { courseWordIds } from '../features/course-words.mjs';
import { materialPayload,materialDigest,materialCourseIds,materialError,MATERIAL_CHANGED } from '../features/daily-material.mjs';
import { renderQuestion, spokenSyllableHtml } from '../ui/questions.mjs';
import { picSpan } from '../ui/picture.mjs';
import { postCue } from './tools.mjs';
import { stepsHtml } from './home.mjs';

// 今日任務的 mode：哪一批字、存在哪一格、背完和完成怎麼寫
export function todayMode(ctx) {
  const plan = () => ctx.state.todayPlan;
  return {
    name: '今日任務', hash: '#today', nav: 'today',
    key: () => taskKey(ctx.state.account.id, ctx.state.classInfo.id, ctx.today()),
    sweep: () => sweepOldTasks(ctx.storage, ctx.state.account.id, ctx.today()),
    words: () => plan().words,
    cloud: () => plan().dp,
    isNew: id => plan().newIds.has(id),
    done: () => !!plan().dp?.quizDone || !!plan().problem,
    // 背完還沒測驗就離開（或另一個分頁背完了）：直接接著測驗，用當時存下的「還不熟」
    fresh(quizOpts) {
      const p = plan();
      return p.dp?.studyDone ? { ...R.startQuiz(p.words, ctx.state.user, ctx.state.classInfo.id, p.dp.forgotIds || [], quizOpts), batch: p.words.map(w => w.id) } : R.startStudy(p.words);
    },
    // 背完寫一次：老師看得到「背完、還沒測驗」（只動這一天這一班的 daily_progress；已經完成就不動）
    studyDone(st) {
      const forgot=st.forgot;
      const p = plan(), { classInfo, account } = ctx.state, epoch = ctx.state.epoch;
      return ctx.adapter.commitStudyDone(account.id, { classId: classInfo.id, key: progressKey(classInfo.id,st.runDay), wordIds: st.batch, forgot, ...materialDelta(st) })
        .then(r => { if (ctx.state.epoch === epoch) ctx.setUser(r.user); })
        // 「背完」這一筆只是讓老師先看到進度；存不進去要說，完成時那一次寫入會把 daily_progress 整筆補上（commitDailyTask），不會少記
        .catch(e => { if(e?.reason==='daily-material-changed')throw e; if (ctx.state.epoch === epoch) toast(ctx.doc, '「背完」的紀錄還沒存起來，老師暫時看不到；做完測驗存成績時會一起補上', 4000); });
    },
    async commit(st) {
      const p = plan(), { classInfo, courses, words, account } = ctx.state;
      // 只送這一次作答的資料；資料層讀最新的紀錄算分、排複習（新達成的成就也併在同一次寫入）
      const delta = { key: progressKey(classInfo.id,st.runDay), classId: classInfo.id, today: st.runDay, ...materialDelta(st),
        st: { quiz: st.quiz, ans: st.ans, forgot: st.forgot || [] }, wordIds: Array.isArray(st.batch) && st.batch.length ? st.batch : p.words.map(w => w.id),
        courseWords: courses.map(c => ({ id: c.id, wordIds: courseWordIds(c, words) })), courseCount: courses.length };
      const r = await ctx.adapter.commitDailyTask(account.id, delta);
      // 已經完成過（另一個分頁先存好了、上次其實存好了）：不再加分；結果頁照資料層那一次的紀錄顯示，不用這個分頁的作答明細
      const dp = r.user?.daily_progress?.[delta.key], mine = r.applied || (dp && dp.quizTotal === st.quiz.length && dp.quizCorrect === R.firstTryCorrect(st)
        && (dp.wrongWords || []).join() === R.wrongList(st).map(x => x.id).join());
      return { r, mine, already: '這一班今天的任務已經完成過了（可能在另一個分頁），這次不重複加分' };
    },
    fixNote: '訂正不加分，也不改複習排程。',
  };
}

export const materialDelta=st=>({materialStamp:st.materialStamp,materialCourses:st.materialCourses,intervals:st.intervals,quizCount:st.quizCount});
export const createTodayRunner = ctx => createTaskRunner(ctx, todayMode(ctx));

export function createTaskRunner(ctx, mode) {
  const { doc } = ctx;
  let st = null, saving = false, starting=false, generation=0, studyWrite = Promise.resolve();
  const key = () => mode.key();
  const save = () => ctx.saveLocal(st?.draftKey||key(), st);
  const wordById = id => ctx.state.words.find(w => w.id === id);
  const back = () => ctx.go(mode.hash, true);
  const batchWords = () => (Array.isArray(st?.batch) && st.batch.length ? st.batch.map(wordById).filter(Boolean) : mode.words());

  const blocked=()=>{ctx.frame.close();ctx.shell.show('<div class="card" id="material-blocked"><h1>'+mode.name+'暫停</h1><p>'+esc(MATERIAL_CHANGED)+'</p><a class="btn ghost" href="#home">回首頁</a></div>',mode.nav);};
  const currentPayload=x=>materialPayload(ctx.state.words,x.batch,x.intervals,x.quizCount);
  const api = {
    loadState() {
      if (!ctx.state.account) return null;
      mode.sweep();
      const raw = readJSON(ctx.storage, key());
      if(!raw)return null;
      if(raw.stage==='done')return raw;
      const batch=Array.isArray(raw.batch)&&raw.batch.length?raw.batch:(raw.stage==='study'?[...new Set(raw.queue||[])]:mode.words().map(w=>w.id));
      const ids=batch.map(wordById);
      const valid=ids.length&&ids.every(Boolean)?R.validResume(raw,ids):null;
      if(!valid||(raw.materialPayload&&currentPayload({...raw,batch})!==raw.materialPayload))return {stage:'blocked',batch};
      return {...valid,batch};
    },
    clear() { removeKey(ctx.storage, key()); st = null; },
    reset() { generation++;st = null; saving = false; starting=false; studyWrite = Promise.resolve(); },
    busy: () => saving||starting,
    async resume() {
      if (saving||starting)return;
      if (mode.done()) return back();
      const epoch=ctx.state.epoch, route=ctx.win.location.hash, gen=++generation;
      starting=true;
      try{
        let next=api.loadState();
        if(next?.stage==='blocked')return blocked();
        const cloud=mode.cloud?.();
        if(!next||next.stage==='done'){
          if(next?.stage==='done'&&!mode.again)return back();
          next=mode.fresh({quizCount:cloud?.materialQuizCount??quizOpts().quizCount});
          if(!next)return back();
        }
        const batch=next.batch||[...new Set(next.queue||mode.words().map(w=>w.id))];
        const intervals=next.intervals||cloud?.materialIntervals||ctx.state.todayPlan.plan.intervals;
        const quizCount=next.quizCount??cloud?.materialQuizCount??quizOpts().quizCount;
        const materialCourses=next.materialCourses||cloud?.materialCourses||materialCourseIds(ctx.state.courses,ctx.state.words,batch);
        if(!materialCourses?.length)throw materialError();
        const materialPayloadText=materialPayload(ctx.state.words,batch,intervals,quizCount);
        const stamp=await materialDigest(materialPayloadText);
        if(gen!==generation||epoch!==ctx.state.epoch||route!==ctx.win.location.hash)return;
        if((next.materialStamp&&next.materialStamp!==stamp)||(cloud?.materialStamp&&cloud.materialStamp!==stamp))throw materialError();
        if(cloud?.studyDone&&cloud.doneIds?.length&&JSON.stringify(cloud.doneIds)!==JSON.stringify(batch))throw materialError();
        st={...next,batch,intervals,quizCount,materialCourses,materialStamp:stamp,materialPayload:materialPayloadText,runDay:next.runDay||ctx.today(),draftKey:key()};
        save();
        if(st.stage==='study')study();
        else if(st.stage==='quiz')quiz();
        else if(st.stage==='fix')fixIntro();
        else if(st.stage==='saving')finish();
        else back();
      }catch{if(gen===generation&&epoch===ctx.state.epoch&&route===ctx.win.location.hash)blocked();}
      finally{if(gen===generation)starting=false;}
    },
  };
  const quizOpts = () => ({ quizCount: ctx.state.settings?.quizCount || 0 });

  // ── 1 背誦 ──
  function study() {
    const id = st.queue[st.si], w = wordById(id);
    const sr = getSR(ctx.state.user, ctx.state.classInfo.id, id);
    const second = st.si >= batchWords().length, isNew = mode.isNew(id) && !sr;
    const tag = second ? '再看一次' : sr?.grad ? '抽查' : isNew ? '新字' : '複習';
    const open = isNew && !second;
    const { box, actions } = ctx.frame.show({ title: mode.name + '・背誦', i: st.si, n: st.queue.length, chip: [mode.chip || '今日', tag], info: `第 ${st.si + 1} 張・共 ${st.queue.length} 張`, back });
    const sub = [spokenSyllableHtml(w.en), ...[w.phonetic ? '[' + w.phonetic + ']' : '', w.pos || ''].filter(Boolean).map(esc)].join('　');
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
    const { user, classInfo } = ctx.state, words = batchWords(), extra = {...st};
    const forgot = st.forgot.slice();
    // batch：這一批字（完成時照這批排複習；不受之後別的分頁改了紀錄、重算出另一批字影響）
    st = { ...extra, ...R.startQuiz(words, user, classInfo.id, forgot, {quizCount:st.quizCount}), batch: words.map(w => w.id) };
    save();
    const epoch=ctx.state.epoch,gen=generation;
    studyWrite = mode.studyDone ? mode.studyDone(st).then(()=>true).catch(()=>{if(ctx.state.epoch===epoch&&gen===generation&&ctx.win.location.hash===mode.hash)blocked();return false;}) : Promise.resolve(true);
    quiz();
  }

  const qEnv = (parts, w) => ({ ...parts, doc, word: w, pool: ctx.state.words, batch: batchWords(), audio: ctx.audio, token: ctx.token, postCue: x => postCue(ctx, x) });

  // ── 2 測驗 ──
  function quiz() {
    const i = st.ans.length;
    if (i >= st.quiz.length) {
      if (!R.wrongList(st).length) return finish();
      st = R.startFix(st); save();
      return fixIntro();
    }
    const [id, type] = st.quiz[i], w = wordById(id);
    const parts = ctx.frame.show({ title: mode.name + '・測驗', i, n: st.quiz.length, chip: [mode.name, '測驗'], info: type === 'mc' && !hasDistinctSense(w,ctx.state.words) ? '選意思' : '拼字', back });
    renderQuestion({ ...qEnv(parts, w), onRecord: (ok, given) => { st = R.quizAnswer(st, ok, given); save(); }, onNext: () => quiz() }, type);
  }

  // ── 3 訂正 ──
  function fixIntro() {
    if (st.started) return fixRound();
    const left = st.fixQ.map(q => wordById(q[0]));
    ctx.shell.show(`<div class="stack"><div class="card" id="fix-card">${stepsHtml(2)}
      <h1>訂正 ${left.length} 個字</h1><p>第一次答對 ${R.firstTryCorrect(st)} / ${st.quiz.length}。只重考答錯的字，答錯會排到最後再考，全部答對才完成。${mode.fixNote}</p>
      <p>${left.map(w => `<b lang="en">${esc(w.en)}</b> ${esc(w.zh)}`).join('、')}</p><button class="btn" id="go" type="button">開始訂正</button></div></div>`, mode.nav);
    doc.getElementById('go').onclick = () => { st = { ...st, started: true }; save(); fixRound(); };
  }

  function fixRound() {
    if (!st.fixQ.length) return finish();
    const [id, type] = st.fixQ[0], w = wordById(id);
    const total = new Set(R.wrongList(st).map(x => x.id)).size;
    const parts = ctx.frame.show({ title: mode.name + '・訂正', i: st.fixed.length, n: total, chip: [mode.name, '訂正'], info: `還有 ${new Set(st.fixQ.map(q => q[0])).size} 個字`, back });
    renderQuestion({ ...qEnv(parts, w), onRecord: ok => { st = R.fixAnswer(st, ok); save(); }, onNext: ok => { if (!ok) toast(doc, '這個字等一下會再出現一次'); fixRound(); } }, type);
  }

  // ── 完成：算分、排複習，一次寫入 ──
  async function finish() {
    if (saving) return;
    saving = true;
    const epoch = ctx.state.epoch;
    st = { ...st, stage: 'saving' }; save();
    ctx.frame.close();
    ctx.shell.show('<div class="card" id="saving"><p>存檔中…</p></div>', mode.nav);
    try {
      const studied=await studyWrite;
      if (ctx.state.epoch !== epoch) return;
      if(studied===false)throw materialError();
      const { r, mine, already } = await mode.commit(st);
      if (ctx.state.epoch !== epoch) return;
      ctx.setUser(r.user);
      if (r.applied && r.fresh?.length) toast(doc, `解鎖 ${r.fresh.length} 個成就：${r.fresh.join('、')}`, 4500);
      if (!mine) toast(doc, already, 4500);
      const draftKey=st.draftKey;
      st = mine ? { draftKey, stage: 'done', quiz: st.quiz, ans: st.ans, fixed: st.fixed || [], batch: st.batch, opId: st.opId, gain: r.gain ?? null }
        : { draftKey, stage: 'done', quiz: [], ans: [], fixed: [], batch: st.batch, opId: st.opId, gain: 0, skipped: true }; save();
      saving = false;
      ctx.go(mode.hash, true);
    } catch (e) {
      saving = false;
      if (ctx.state.epoch !== epoch) return;
      if(e?.reason==='daily-material-changed'){blocked();return;}
      ctx.shell.show(`<div class="card" id="save-failed"><h1>成績還沒存起來</h1><p>作答都還在，再按一次就好（重試不會重複加分）。</p><button class="btn" id="retry" type="button">再存一次</button></div>`, mode.nav);
      doc.getElementById('retry').onclick = () => finish();
    }
  }
  return api;
}
