// 課程練習的作答流程：一題一題作答 → 結果（列出每一題）→ 錯題訂正。考試考完寫一次考試紀錄。
// 接續狀態存本機（帳號＋班級，練習、考試、闖關各一格），重新整理後從中斷處接著做，答過的題不能重答。
// 這裡完全不呼叫 updateUser：不加分，不改 score、sr、daily_progress、quiz_stats、複習本。
// 錯題紀錄、待訂正透過資料層存（features/practice-log.mjs）；訂正只把字移出待訂正，不改複習排程。
// P0：考試沒有老師朗讀。考試題目用 examAudio（老師朗讀永遠關、一定用裝置語音）、不送朗讀字（postCue＝null），
//   開考、接著考時清掉之前練習留下的朗讀字並關掉老師朗讀；還沒交卷時工具裡的開關按不了（views/tools.mjs）。
//   老師朗讀會把要唸的字（＝打字題、聽音題的答案）送到老師畫面，而且合成版是放在學生讀得到的共用儲存，考試絕不能走這條路。
import { esc, shuffle, toast } from '../core/dom.mjs';
import { courseRunKey, readJSON, writeJSON, removeKey } from '../data/store.mjs';
import * as S from '../features/course-session.mjs';
import { buildExamRecord, newExamId } from '../features/exam-record.mjs';
import { addMistakes, markFixed, pendingIds } from '../features/practice-log.mjs';
import { fixAnswer } from '../features/today-task.mjs';
import { renderCourseQuestion } from '../ui/questions-course.mjs';
import { renderQuestion } from '../ui/questions.mjs';
import { postCue, clearCue } from './tools.mjs';
import { examAudio, EXAM_NO_AUDIO_NOTE } from '../ui/audio-gate.mjs';
import { createCourseGames } from './course-games.mjs';
import { PICTURE_TYPES, hasPic, listName, listenPool, typeName } from '../ui/prompt.mjs';
import { createQuest } from './course-quest.mjs';

export const SLOTS = Object.freeze(['practice', 'exam', 'quest']);
// 考試還在進行（作答中、交卷存檔中）；交卷後的錯題訂正是練習
const examLive = st => !!st && st.kind === 'exam' && (st.phase === 'q' || st.phase === 'saving');
const FROM = { exam: '課程考試', g: '課程遊戲', p: '課程練習', fix: '錯題訂正' };

export function createCourseRunner(ctx) {
  const { doc } = ctx;
  const uid = () => ctx.state.account.id, cid = () => ctx.state.classInfo.id;
  const R = {
    ctx,
    key: slot => courseRunKey(uid(), cid(), slot),
    save: st => writeJSON(ctx.storage, R.key(st.slot), st),
    clear: slot => removeKey(ctx.storage, R.key(slot)),
    word: id => ctx.state.words.find(w => w.id === id),
    // 存下來的狀態：題目都要是這個班現在看得到的字，否則丟掉
    load(slot) {
      if (!ctx.state.account) return null;
      const raw = readJSON(ctx.storage, R.key(slot));
      const ids = ctx.state.words.map(w => w.id);
      const st = slot === 'quest' ? quest.valid(raw, ids) : S.validRun(raw, ids);
      if (!st && raw) R.clear(slot);
      return st;
    },
    // 從自然拼讀那一堂、我的學習開的練習（backHash）做完回原來的頁；其他回課本
    back: st => ctx.go(/^#(phonics-\d{1,2}|me-[a-z]+)$/.test(st?.backHash || '') ? st.backHash : '#course-' + (st?.courseId || ''), true),
    env(parts, w, st, more = {}) {
      const pool = (st.pool || []).map(R.word).filter(Boolean);
      const exam = examLive(st);
      return { ...parts, doc, word: w, pool: pool.length >= 4 ? pool : ctx.state.words, batch: (st.qs || st.quiz || []).map(q => R.word(q[0])).filter(Boolean),
        audio: exam ? examAudio(ctx.audio) : ctx.audio, token: ctx.token, postCue: exam ? null : x => postCue(ctx, x), ...(exam ? { audioNote: EXAM_NO_AUDIO_NOTE } : {}),
        zhMode: st.zh, onCleanup: fn => ctx.frame.onCleanup(fn), ...more };
    },
    // 一題的名稱：看圖選字、聽音選圖這類題，這一題的字沒有圖就叫看中文選字、聽音選意思（一題一題決定）
    title(st, type, w) {
      if (st.kind !== 'p' || !PICTURE_TYPES.includes(type) || !w) return st.title;
      const picture = type === 'listen' ? listenPool(w, R.env({}, w, st).pool).picture : hasPic(w);
      return typeName(type, picture);
    },
    // 這個帳號、這個班有沒有還沒交卷的考試（工具裡的老師朗讀開關看這個）
    examOpen() { return !!ctx.state.account && examLive(R.load('exam')); },
    // 記錯題：一場只記一次（logged），存檔失敗下次顯示結果時再記
    async logMistakes(st, ids, from, pend = true) {
      if (st.logged || !ids.length) return true;
      const epoch = ctx.state.epoch;
      try {
        const log = await ctx.adapter.getPracticeLog(uid(), cid());
        await ctx.adapter.savePracticeLog(uid(), cid(), addMistakes(log, ids, { from, at: ctx.today(), courseId: st.courseId, pend }));
        if (ctx.state.epoch !== epoch) return false;
        st.logged = true; R.save(st);
        return true;
      } catch { return false; }
    },
  };
  const games = createCourseGames(R);
  const quest = createQuest(R);
  R.result = st => result(st);

  // 這一場的名稱：看圖選字這類練習照這一組字有沒有圖（全有圖、全沒圖、混在一起）
  const setTitle = (key, ids) => {
    const [k, id] = String(key).split(':');
    if (k !== 'p' || !PICTURE_TYPES.includes(id)) return S.gameName(key);
    const ws = (ids || []).map(R.word).filter(Boolean);
    return listName(id, ws.filter(hasPic).length, ws.length).name;
  };

  // ── 開始一場：info＝{key:'p:mc'|'g:hang'|'exam'|'q:quest', course, ids, pool, chip, range, zh} ──
  function start(info) {
    const [k, id] = info.key === 'exam' ? ['exam', 'exam'] : info.key.split(':');
    const base = { v: 1, courseId: info.course.id, chip: info.chip, range: info.range, pool: info.pool, zh: info.zh, title: setTitle(info.key, info.ids), ...(info.backHash ? { backHash: info.backHash } : {}) };
    if (k === 'q') return quest.start({ ...base, slot: 'quest' }, info.ids);
    if (id === 'match') return games.match({ ...base, slot: 'practice', kind: 'g', id }, info.ids);
    if (id === 'rain') return games.rain({ ...base, slot: 'practice', kind: 'g', id }, info.ids);
    const exam = k === 'exam';
    // 還沒交卷的考試不能被新的一場蓋掉（不然等於丟掉考試紀錄）：要先接著考或提前交卷
    const open = exam && R.load('exam');
    if (open && open.phase !== 'result') { toast(doc, '上一場考試還沒交卷，請先接著考或提前交卷'); return false; }
    const st = { ...base, slot: exam ? 'exam' : 'practice', kind: exam ? 'exam' : k, id, qs: S.buildQuestions(exam ? 'exam' : k, id, info.ids), ans: [], phase: 'q',
      ...(exam ? { examId: newExamId(uid()), startedAt: ctx.today() } : {}) };
    R.save(st);
    run(st);
  }

  function resume(slot) {
    const st = R.load(slot);
    if (!st) return false;
    if (slot === 'quest') quest.resume(st); else run(st);
    return true;
  }

  // 開考、接著考：關掉老師朗讀，清掉之前練習留下的朗讀字
  function examGuard() {
    clearCue(ctx);
    if (ctx.audio.teacher) { ctx.audio.teacher = false; toast(doc, '考試中不能用老師朗讀，已切回裝置語音'); }
  }

  function run(st) {
    if (examLive(st)) examGuard();
    if (st.phase === 'saving') return saveExam(st);
    if (st.phase === 'result') return result(st);
    if (st.phase === 'fix') return fixRound(st);
    if (st.id === 'card') return games.card(st);
    ask(st);
  }

  function ask(st) {
    if (S.finished(st)) return complete(st);
    const i = st.ans.length, [wid, type] = st.qs[i], w = R.word(wid);
    const parts = ctx.frame.show({ title: R.title(st, type, w), i, n: st.qs.length, chip: st.chip, info: st.kind === 'exam' ? '考試：不顯示答案' : `第 ${i + 1} 字`, back: () => R.back(st) });
    renderCourseQuestion({ ...R.env(parts, w, st), exam: st.kind === 'exam',
      onRecord: (ok, given) => { st = S.answer(st, ok, given); R.save(st); }, onNext: () => ask(st) }, type);
  }
  R.ask = ask;

  function complete(st) {
    if (st.kind === 'exam') { st.phase = 'saving'; R.save(st); return saveExam(st); }
    st.phase = 'result'; R.save(st);
    result(st);
  }

  // ── 考試：考完寫一次。失敗可以再存，用同一個考試 ID；資料層說已經有這筆（上次其實存好了）就當作存好 ──
  let savingExam = false;
  async function saveExam(st) {
    if (savingExam) return;
    savingExam = true;
    const epoch = ctx.state.epoch;
    ctx.frame.show({ title: '考試', chip: st.chip, back: () => R.back(st) }).box.innerHTML = '<p id="exam-saving">交卷中，正在存考試紀錄…</p>';
    const rec = buildExamRecord({ studentId: uid(), classId: cid(), courseId: st.courseId, range: st.range, qs: st.qs, ans: st.ans });
    let ok = false;
    try { await ctx.adapter.saveExamRecord(st.examId, rec); ok = true; }
    catch (e) { ok = e && e.code === 'already-exists'; }
    savingExam = false;
    if (ctx.state.epoch !== epoch) return;
    if (!ok) {
      const parts = ctx.frame.show({ title: '考試', chip: st.chip, back: () => R.back(st) });
      parts.box.innerHTML = '<div id="exam-save-failed"><h2>考試紀錄還沒存起來</h2><p>作答都還在這台裝置，再按一次就好（同一場考試，不會存成兩筆）。</p></div>';
      parts.actions.innerHTML = '<button class="gpill sun" id="exam-retry" type="button">再存一次</button>';
      parts.actions.querySelector('#exam-retry').onclick = () => saveExam(st);
      return;
    }
    st.phase = 'result'; st.saved = true; R.save(st);
    result(st);
  }

  // ── 結果：列出每一題；答錯的字記進錯題紀錄和待訂正 ──
  async function result(st) {
    const wrong = S.wrongIds(st), okN = S.firstTry(st), exam = st.kind === 'exam', epoch = ctx.state.epoch;
    await R.logMistakes(st, wrong, FROM[st.kind] || FROM.p);
    if (ctx.state.epoch !== epoch) return;
    const log = await ctx.adapter.getPracticeLog(uid(), cid()).catch(() => null);
    if (ctx.state.epoch !== epoch) return;
    const pend = new Set(log ? pendingIds(log) : wrong), left = wrong.filter(id => pend.has(id));
    const parts = ctx.frame.show({ title: `${st.title}結果`, chip: st.chip, back: () => done(st) });
    parts.box.innerHTML = `<div id="course-result"><div class="big-score" id="cr-score">${okN} / ${st.qs.length}</div>
      <p>${exam ? '考試紀錄已經存好，老師看得到（合成資料存在這台瀏覽器）。考試不加正式積分，也不改複習排程。' : '本次練習不計入正式積分，也不改複習排程。'}${wrong.length ? '答錯的字已記進錯題紀錄，也放進「待訂正」。' : ''}</p>
      <ul class="list" style="text-align:left" id="course-items">${st.qs.map((q, i) => { const w = R.word(q[0]), a = st.ans[i];
        return `<li data-word="${esc(w.en)}"><span class="w" lang="en">${esc(w.en)}</span><span>${esc(w.zh)}</span><span class="spacer"></span><span class="pill ${a?.ok ? 'ok' : 'bad'}">${a?.ok ? '對' : '錯'}</span></li>`; }).join('')}</ul></div>`;
    parts.actions.innerHTML = `${left.length ? `<button class="gpill sun" id="fix" type="button">錯題訂正（${left.length}）</button>` : ''}<button class="gpill" id="again" type="button">再玩一次</button><button class="gpill" id="menu" type="button">回選單</button>`;
    parts.actions.querySelector('#menu').onclick = () => done(st);
    parts.actions.querySelector('#again').onclick = () => {
      R.clear(st.slot);
      const ids = [...new Set(st.qs.map(q => q[0]))];
      start({ key: st.kind === 'exam' ? 'exam' : `${st.kind}:${st.id}`, course: { id: st.courseId }, ids, pool: st.pool, chip: st.chip, range: st.range, zh: st.zh, backHash: st.backHash });
    };
    const fx = parts.actions.querySelector('#fix');
    if (fx) fx.onclick = () => { const f = { ...st, phase: 'fix', fixQ: shuffle(left).map(id => [id, 'fill']), fixed: [], fixMiss: 0 }; R.save(f); fixRound(f); };
  }
  function done(st) { R.clear(st.slot); ctx.frame.close(); R.back(st); }

  // ── 錯題訂正：只做錯的字，答錯排到最後；答對就移出待訂正（不改複習排程）。訂正好的字重新整理後不再出現 ──
  function fixRound(st) {
    if (!st.fixQ.length) { toast(doc, '全部訂正完成'); return done(st); }
    const [wid] = st.fixQ[0], w = R.word(wid), total = st.fixed.length + new Set(st.fixQ.map(q => q[0])).size;
    const parts = ctx.frame.show({ title: '錯題訂正', i: st.fixed.length, n: total, chip: ['錯題', '訂正'], info: '訂正不加分、不改複習排程', back: () => R.back(st) });
    renderQuestion({ ...R.env(parts, w, st), onRecord: ok => {
      st = fixAnswer(st, ok); R.save(st);
      if (ok) ctx.adapter.getPracticeLog(uid(), cid()).then(l => ctx.adapter.savePracticeLog(uid(), cid(), markFixed(l, wid))).catch(() => {});
    }, onNext: ok => { if (!ok) toast(doc, '這個字等一下會再出現一次'); fixRound(st); } }, 'fill');
  }

  // 課程頁、我的學習的「待訂正」：訂正這個班還沒訂正的字（只限現在看得到的字）。backHash：做完回哪一頁
  function fixPending(ids, courseId, backHash) {
    const list = ids.filter(id => R.word(id));
    if (!list.length) return;
    const st = { v: 1, slot: 'practice', kind: 'fix', id: 'fix', courseId, title: '錯題訂正', chip: ['錯題', '訂正'], qs: list.map(id => [id, 'fill']), ans: [], phase: 'fix', fixQ: shuffle(list).map(id => [id, 'fill']), fixed: [], fixMiss: 0, logged: true, ...(backHash ? { backHash } : {}) };
    R.save(st); fixRound(st);
  }

  // 考試提前交卷：沒作答的題算錯，照樣寫一筆考試紀錄
  function submitEarly() {
    const st = R.load('exam');
    if (!st || st.phase !== 'q') return;
    const s2 = { ...S.submitEarly(st), phase: 'saving' };
    R.save(s2); saveExam(s2);
  }

  return { start, resume, load: R.load, clear: R.clear, examOpen: R.examOpen, fixPending, submitEarly, learn: games.learn, reset() { savingExam = false; } };
}
