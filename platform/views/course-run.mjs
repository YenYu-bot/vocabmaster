// 課程練習的作答流程：一題一題作答 → 結果（列出每一題）→ 錯題訂正。考試考完寫一次考試紀錄。
// 接續狀態存本機（帳號＋班級，練習、考試、闖關各一格），重新整理後從中斷處接著做，答過的題不能重答。
// 這裡完全不呼叫 updateUser：不加分，不改 score、sr、daily_progress、quiz_stats、複習本。
// 錯題紀錄、待訂正透過資料層存（features/practice-log.mjs）；訂正只把字移出待訂正，不改複習排程。
// platform-7-tab：錯字、訂正一筆一筆先放進本機的待送清單（views/practice-outbox.mjs），再送資料層的原子提交 commitPracticeLog
//   （只併進這一筆，帶自己的 opId，重送只記一次）。存不進去畫面一定說：結果頁寫「錯題紀錄還沒存起來」＋再存一次；
//   訂正時題目上方寫「有 n 個字的訂正還沒存起來」，最後一個字也存不進去就停在「訂正還沒存起來」＋再存一次，不會假裝訂正完成。
// P0：考試沒有老師朗讀。考試題目用 examAudio（老師朗讀永遠關、一定用裝置語音）、不送朗讀字（postCue＝null），
//   開考、接著考時清掉之前練習留下的朗讀字並關掉老師朗讀；還沒交卷時工具裡的開關按不了（views/tools.mjs）。
//   老師朗讀會把要唸的字（＝打字題、聽音題的答案）送到老師畫面，而且合成版是放在學生讀得到的共用儲存，考試絕不能走這條路。
import { esc, shuffle, toast } from '../core/dom.mjs';
import { courseRunKey, readJSON, removeKey } from '../data/store.mjs';
import * as S from '../features/course-session.mjs';
import { buildExamRecord, newExamId } from '../features/exam-record.mjs';
import { newOpId, pendingIds } from '../features/practice-log.mjs';
import { createPracticeOutbox } from './practice-outbox.mjs';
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
    save: st => ctx.saveLocal(R.key(st.slot), st),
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
        zhMode: st.zh, spellingOnly: !!ctx.pilotSecondary, onCleanup: fn => ctx.frame.onCleanup(fn), ...more };
    },
    // 一題的名稱：看圖選字、聽音選圖這類題，這一題的字沒有圖就叫看中文選字、聽音選意思（一題一題決定）
    title(st, type, w) {
      if (st.kind !== 'p' || !PICTURE_TYPES.includes(type) || !w) return st.title;
      const picture = type === 'listen' ? listenPool(w, R.env({}, w, st).pool).picture : hasPic(w);
      return typeName(type, picture);
    },
    // 這個帳號、這個班有沒有還沒交卷的考試（工具裡的老師朗讀開關看這個）
    examOpen() { return !!ctx.state.account && examLive(R.load('exam')); },
    // 記錯題：一場一筆（logOp），先放進待送清單再送；回傳 true＝已經存進資料層。存不進去就留在待送清單，之後補送（只記一次）
    async logMistakes(st, ids, from, pend = true) {
      if (st.logged || !ids.length) return true;
      const epoch = ctx.state.epoch;
      if (!st.logOp) {
        st.logOp = newOpId('m');
        outbox.add({ opId: st.logOp, add: { ids: ids.slice(), units: ids.map(id => String((st.units || {})[id] || '')), from, at: ctx.today(), courseId: st.courseId || '', pend } });
        R.save(st);
      }
      await outbox.flush({ quiet: true });
      if (ctx.state.epoch !== epoch || outbox.has(st.logOp)) return false;
      st.logged = true; R.save(st);
      return true;
    },
  };
  const outbox = createPracticeOutbox(ctx);
  R.outbox = outbox;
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

  // ── 開始一場：info＝{key:'p:mc'|'g:hang'|'exam'|'q:quest', course, ids, pool, chip, range, zh, units?} ──
  //   units＝{單字ID: 來源單元ID}（學生實際從哪一課選的，features/course-picks.mjs sourceUnits：課本順序第一個選了它的課）：錯題紀錄、待訂正記這個（platform-11）
  function start(info) {
    const [k, id] = info.key === 'exam' ? ['exam', 'exam'] : info.key.split(':');
    const base = { v: 1, courseId: info.course.id, chip: info.chip, range: info.range, pool: info.pool, zh: info.zh, title: setTitle(info.key, info.ids), ...(info.backHash ? { backHash: info.backHash } : {}),
      ...(info.units ? { units: Object.fromEntries(info.ids.filter(id => info.units[id]).map(id => [id, String(info.units[id])])) } : {}) };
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
    const logged = await R.logMistakes(st, wrong, FROM[st.kind] || FROM.p);
    if (ctx.state.epoch !== epoch) return;
    const log = await ctx.adapter.getPracticeLog(uid(), cid()).catch(() => null);
    if (ctx.state.epoch !== epoch) return;
    const pend = new Set(log ? pendingIds(log) : wrong), left = wrong.filter(id => pend.has(id));
    const parts = ctx.frame.show({ title: `${st.title}結果`, chip: st.chip, back: () => done(st) });
    parts.box.innerHTML = `<div id="course-result"><div class="big-score" id="cr-score">${okN} / ${st.qs.length}</div>
      <p>${exam ? '考試紀錄已經存好，老師看得到（合成資料存在這台瀏覽器）。考試不加正式積分，也不改複習排程。' : '本次練習不計入正式積分，也不改複習排程。'}${wrong.length && logged ? '答錯的字已記進錯題紀錄，也放進「待訂正」。' : ''}</p>
      ${wrong.length && !logged ? `<p class="notice warn" id="log-unsaved" role="alert">錯題紀錄還沒存起來：答錯的 ${wrong.length} 個字還沒記進錯題紀錄和待訂正。請按「再存一次」；先離開也可以，下次打開課本或練習會再存一次（只會記一次）。</p>` : ''}
      <ul class="list" style="text-align:left" id="course-items">${st.qs.map((q, i) => { const w = R.word(q[0]), a = st.ans[i];
        return `<li data-word="${esc(w.en)}"><span class="w" lang="en">${esc(w.en)}</span><span>${esc(w.zh)}</span><span class="spacer"></span><span class="pill ${a?.ok ? 'ok' : 'bad'}">${a?.ok ? '對' : '錯'}</span></li>`; }).join('')}</ul></div>`;
    parts.actions.innerHTML = `${wrong.length && !logged ? '<button class="gpill sun" id="log-retry" type="button">再存一次</button>' : ''}${left.length ? `<button class="gpill sun" id="fix" type="button">錯題訂正（${left.length}）</button>` : ''}<button class="gpill" id="again" type="button">再玩一次</button><button class="gpill" id="menu" type="button">回選單</button>`;
    const lr = parts.actions.querySelector('#log-retry');
    if (lr) lr.onclick = () => result(st);
    parts.actions.querySelector('#menu').onclick = () => done(st);
    parts.actions.querySelector('#again').onclick = () => {
      R.clear(st.slot);
      const ids = [...new Set(st.qs.map(q => q[0]))];
      start({ key: st.kind === 'exam' ? 'exam' : `${st.kind}:${st.id}`, course: { id: st.courseId }, ids, pool: st.pool, chip: st.chip, range: st.range, zh: st.zh, backHash: st.backHash, units: st.units });
    };
    const fx = parts.actions.querySelector('#fix');
    if (fx) fx.onclick = () => { const f = { ...st, phase: 'fix', fixQ: shuffle(left).map(id => [id, 'fill']), fixed: [], fixMiss: 0 }; R.save(f); fixRound(f); };
  }
  function done(st) { R.clear(st.slot); ctx.frame.close(); R.back(st); }

  // ── 錯題訂正：只做錯的字，答錯排到最後；答對就移出待訂正（不改複習排程）。訂正好的字重新整理後不再出現 ──
  // 答對的字先放進待送清單再送（一個字一筆）；存不進去：題目上方寫有幾個字還沒存起來，下一題、重新整理、再存一次都會補送
  const unsavedFixes = () => outbox.list().filter(x => x.fixed).length;
  function fixBanner() {
    const q = doc.getElementById('q');
    if (!q || !ctx.frame.isOpen()) return;
    let b = doc.getElementById('fix-unsaved');
    const n = unsavedFixes();
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = doc.createElement('p'); b.id = 'fix-unsaved'; b.className = 'notice warn'; b.setAttribute('role', 'alert'); q.before(b); }
    b.textContent = `有 ${n} 個字的訂正還沒存起來（還在待訂正），會自動再存一次，只會記一次。`;
  }
  async function saveFixes() {
    const ok = await outbox.flush({ quiet: true });
    if (!ok) toast(doc, '這個字的訂正還沒存起來，會再存一次', 3000);
    fixBanner();
    return ok;
  }
  function fixRound(st) {
    if (!st.fixQ.length) return fixEnd(st);
    const [wid] = st.fixQ[0], w = R.word(wid), total = st.fixed.length + new Set(st.fixQ.map(q => q[0])).size, epoch = ctx.state.epoch;
    const parts = ctx.frame.show({ title: '錯題訂正', i: st.fixed.length, n: total, chip: ['錯題', '訂正'], info: '訂正不加分、不改複習排程', back: () => R.back(st) });
    renderQuestion({ ...R.env(parts, w, st), onRecord: ok => {
      st = fixAnswer(st, ok); R.save(st);
      if (ok) { outbox.add({ opId: newOpId('f'), fixed: [wid] }); saveFixes(); }
    }, onNext: ok => { if (!ok) toast(doc, '這個字等一下會再出現一次'); fixRound(st); } }, 'fill');
    fixBanner();
    if (unsavedFixes()) saveFixes().then(() => { if (ctx.state.epoch === epoch) fixBanner(); });
  }
  // 訂正完：還有沒存起來的就先補送；還是存不進去就停在這裡，不假裝完成
  async function fixEnd(st) {
    const epoch = ctx.state.epoch;
    const ok = unsavedFixes() ? await outbox.flush({ quiet: true }) : true;
    if (ctx.state.epoch !== epoch) return;
    if (ok) { toast(doc, '全部訂正完成'); return done(st); }
    const parts = ctx.frame.show({ title: '錯題訂正', chip: ['錯題', '訂正'], back: () => R.back(st) });
    parts.box.innerHTML = `<div id="fix-save-failed"><h2>訂正還沒存起來</h2><p>有 ${unsavedFixes()} 個字訂正對了，但還沒存進去，所以還在「待訂正」。再按一次就好（只會記一次）；先離開也可以，下次打開課本會再存一次。</p></div>`;
    parts.actions.innerHTML = '<button class="gpill sun" id="fix-retry" type="button">再存一次</button>';
    parts.actions.querySelector('#fix-retry').onclick = () => fixEnd(st);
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

  // 課本頁、我的學習打開時補送還沒存起來的錯字、訂正（存不進去會說）
  const flushPending = () => (ctx.state.account && outbox.list().length ? outbox.flush() : Promise.resolve(true));
  return { outbox, start, resume, load: R.load, clear: R.clear, examOpen: R.examOpen, fixPending, submitEarly, learn: games.learn, flushPending, unsaved: () => (ctx.state.account ? outbox.list().length : 0), reset() { savingExam = false; outbox.reset(); } };
}
