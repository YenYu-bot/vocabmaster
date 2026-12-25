// 單元闖關：選好的字照每日任務的樣子分關（每關 5 題），答錯的字最後變成魔王，打倒才通關。自由練習：
//   不加積分、不改複習排程、不改每日進度、不加複習本（不呼叫 updateUser）；答錯過的字只記進錯題紀錄（魔王關已經當場訂正，不放進待訂正）。
// 出題、訂正規則直接用今日任務那一套（features/today-task.mjs）；地圖、魔王血條用 VocabMaster 的 modules/word-games.js。
// 每答一題就存本機，重新整理後接著做；魔王關已經打倒的字不會再出現。
import { esc } from '../core/dom.mjs';
import { buildQuiz, quizAnswer, wrongList, startFix, fixAnswer, firstTryCorrect } from '../features/today-task.mjs';
import { mapHtml, bossHtml, stageCount, stageOf, allStars, starsHtml, gamesLegend, sfx, bindMute, STAGE_SIZE } from '../../modules/word-games.js';
import { renderQuestion } from '../ui/questions.mjs';

export function createQuest(R) {
  const { ctx } = R;

  function valid(st, wordIds) {
    if (!st || typeof st !== 'object' || !Array.isArray(st.quiz) || !st.quiz.length || !Array.isArray(st.ans)) return null;
    const ids = new Set(wordIds), all = list => Array.isArray(list) && list.every(q => Array.isArray(q) && ids.has(q[0]));
    if (!all(st.quiz) || st.ans.length > st.quiz.length) return null;
    if (st.fixQ && (!all(st.fixQ) || !Array.isArray(st.fixed))) return null;
    return st;
  }

  function start(base, ids) {
    const words = ids.map(R.word);
    // 和今日任務一樣：複習過（level ≥ 1）的字輪流考拼字，其他考選意思（只讀排程，不改）
    const quiz = buildQuiz(words, ctx.state.user, ctx.state.classInfo.id, { quizCount: words.length });
    const st = { ...base, kind: 'q', id: 'quest', title: '單元闖關', quiz, ans: [], phase: 'map' };
    R.save(st);
    resume(st);
  }

  function resume(st) {
    if (st.phase === 'map') return map(st);
    if (st.phase === 'q') return ask(st);
    if (st.phase === 'boss-intro') return bossIntro(st);
    if (st.phase === 'boss') return boss(st);
    return result(st);
  }

  const back = st => () => R.back(st);

  function map(st) {
    const n = st.quiz.length, cur = stageOf(st.ans.length), first = !st.ans.length;
    const parts = ctx.frame.show({ title: '單元闖關', chip: st.chip, info: `${n} 題・${stageCount(n)} 關`, back: back(st) });
    parts.box.innerHTML = `<div id="quest-map" style="text-align:left"><h2>${first ? `單元闖關：${n} 題` : `第 ${cur} 關過關！`}</h2>
      <p class="notice">自由練習：不加積分、不改複習排程，答錯的字也不會自動加進複習本。</p>
      <p class="dim">${stageCount(n) > 1 ? `分成 ${stageCount(n)} 關，每關 ${STAGE_SIZE} 題` : `一關 ${n} 題`}。每題只算第一次作答，答錯的字最後變成魔王，只要打倒那幾個字。</p>
      ${mapHtml({ total: n, stars: allStars(st.ans, n), current: cur })}<div class="gm-legend-h">這次會玩到</div>${gamesLegend(st.quiz.some(q => q[1] === 'fill') ? ['balloon', 'blocks', 'spell'] : ['balloon'])}</div>`;
    parts.actions.innerHTML = `<button class="gpill sun" id="quest-go" type="button">開始第 ${cur + 1} 關</button>`;
    parts.actions.querySelector('#quest-go').onclick = () => { st = { ...st, phase: 'q' }; R.save(st); ask(st); };
  }

  function ask(st) {
    const i = st.ans.length, n = st.quiz.length;
    if (i >= n) return afterQuiz(st);
    const [wid, type] = st.quiz[i], w = R.word(wid);
    const parts = ctx.frame.show({ title: '單元闖關', i, n, chip: st.chip, info: `第 ${stageOf(i) + 1} / ${stageCount(n)} 關`, back: back(st) });
    renderQuestion({ ...R.env(parts, w, st), onRecord: (ok, given) => { st = quizAnswer(st, ok, given); R.save(st); sfx.play(ok ? 'ok' : 'no'); },
      onNext: () => {
        const k = st.ans.length;
        if (k >= n) return afterQuiz(st);
        if (k % STAGE_SIZE === 0) { st = { ...st, phase: 'map' }; R.save(st); sfx.play('stage'); return map(st); }
        ask(st);
      } }, type);
  }

  function afterQuiz(st) {
    if (!wrongList(st).length) { st = { ...st, phase: 'result' }; R.save(st); return result(st); }
    st = { ...startFix(st), phase: 'boss-intro' }; R.save(st);
    bossIntro(st);
  }

  const bossBar = (parts, hp, max) => {
    const d = ctx.doc.createElement('div');
    d.className = 'boss-slot';
    d.innerHTML = bossHtml({ img: '', hp, max }).replace(/<img[^>]*>/, '👾');   // 新平台沒有魔王圖，不載入圖檔
    parts.box.before(d); bindMute(d);
  };

  function bossIntro(st) {
    const left = [...new Set(st.fixQ.map(q => q[0]))], max = wrongList(st).length;
    const parts = ctx.frame.show({ title: '單元闖關・魔王關', chip: st.chip, info: `還剩 ${left.length} 個錯字`, back: back(st) });
    bossBar(parts, left.length, max);
    parts.box.innerHTML = `<div id="boss-intro"><h2>答錯的 ${max} 個字變成魔王了！</h2><p>每答對一個字就打掉魔王一格血，只考這幾個字，全部答對就通關。這是自由練習，打倒魔王不會改複習時間。</p>
      <ul class="list" style="text-align:left">${left.map(id => { const w = R.word(id); return `<li><span class="w" lang="en">${esc(w.en)}</span><span>${esc(w.zh)}</span></li>`; }).join('')}</ul></div>`;
    parts.actions.innerHTML = `<button class="gpill sun" id="boss-go" type="button">⚔️ 開始訂正（${left.length} 題）</button>`;
    parts.actions.querySelector('#boss-go').onclick = () => { st = { ...st, phase: 'boss' }; R.save(st); boss(st); };
  }

  function boss(st) {
    if (!st.fixQ.length) { st = { ...st, phase: 'result' }; R.save(st); sfx.play('win'); return result(st); }
    const [wid, type] = st.fixQ[0], w = R.word(wid), max = wrongList(st).length, hp = new Set(st.fixQ.map(q => q[0])).size;
    const parts = ctx.frame.show({ title: '單元闖關・魔王關', i: max - hp, n: max, chip: st.chip, info: `打倒 ${st.fixed.length} / ${max}`, back: back(st) });
    bossBar(parts, hp, max);
    renderQuestion({ ...R.env(parts, w, st), onRecord: ok => { st = fixAnswer(st, ok); R.save(st); sfx.play(ok ? 'hit' : 'no'); },
      onNext: () => boss(st) }, type);
  }

  async function result(st) {
    const n = st.quiz.length, okN = firstTryCorrect(st), wrong = wrongList(st), stars = allStars(st.ans, n), got = stars.reduce((a, b) => a + b, 0);
    const epoch = ctx.state.epoch;
    const logged = await R.logMistakes(st, wrong.map(x => x.id), '單元闖關', false);
    if (ctx.state.epoch !== epoch) return;
    const parts = ctx.frame.show({ title: '單元闖關結果', chip: st.chip, back: () => leave(st) });
    parts.box.innerHTML = `<div id="quest-result"><div class="big" aria-hidden="true">🏆</div><h2>單元闖關完成</h2>
      <div class="gm-result-stars">${starsHtml(Math.round(got / stars.length))}<span>${okN === n ? '完美通關！' : '通關！'}・共 ${got} / ${stars.length * 3} 顆星</span></div>
      <div class="big-score" id="qr-score">${okN} / ${n}</div><p>第一次就答對 ${okN} 題，魔王關訂正後 ${n} / ${n}。本次練習不計入正式積分。</p>
      ${wrong.length && !logged ? `<p class="notice warn" id="log-unsaved" role="alert">錯題紀錄還沒存起來：答錯過的 ${wrong.length} 個字還沒記進錯題紀錄。請按「再存一次」；先離開也可以，下次打開課本會再存一次（只會記一次）。</p>` : ''}
      <ul class="list" style="text-align:left" id="quest-items">${st.quiz.map((q, i) => { const w = R.word(q[0]), a = st.ans[i];
        return `<li data-word="${esc(w.en)}"><span class="w" lang="en">${esc(w.en)}</span><span>${esc(w.zh)}</span><span class="spacer"></span><span class="pill ${a?.ok ? 'ok' : 'bad'}">${a?.ok ? '第一次就對' : '答錯・魔王關已訂正'}</span></li>`; }).join('')}</ul></div>`;
    parts.actions.innerHTML = `${wrong.length && !logged ? '<button class="gpill sun" id="log-retry" type="button">再存一次</button>' : ''}<button class="gpill" id="again" type="button">再玩一次這個單元</button><button class="gpill ${wrong.length && !logged ? '' : 'sun'}" id="menu" type="button">回選單</button>`;
    const lr = parts.actions.querySelector('#log-retry');
    if (lr) lr.onclick = () => result(st);
    parts.actions.querySelector('#menu').onclick = () => leave(st);
    parts.actions.querySelector('#again').onclick = () => { R.clear('quest'); start({ v: 1, slot: 'quest', courseId: st.courseId, chip: st.chip, range: st.range, pool: st.pool, zh: st.zh, ...(st.backHash ? { backHash: st.backHash } : {}), ...(st.units ? { units: st.units } : {}) }, [...new Set(st.quiz.map(q => q[0]))]); };
  }
  const leave = st => { R.clear('quest'); ctx.frame.close(); R.back(st); };

  return { start, resume, valid };
}
