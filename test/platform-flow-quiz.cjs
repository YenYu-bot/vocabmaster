// P2：自由測驗（#course-quiz）、文法（#course-grammar），規則照 VocabMaster（prepareQuizScore、finishGrammarQuiz）：
//   自由測驗每答一題就存：答對 +10（一天最多 100）、答錯加入複習本；這題沒存好不能下一題，重試不重複加分；重新整理接著做；兩個分頁同一題只算一次。
//   文法：答對每題 5 分，同一組一天只算第一次拿到分數的那一次；一組做完存一次，存不進去再存一次只算一次；重新整理接著做、做完還是結果。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-quiz.cjs
const path = require('path');
const { pathToFileURL } = require('url');
const { createHarness } = require('./platform-harness.cjs');
const H = createHarness();
const { ok, tab, reload, click, go, $, $$, txt, user, gameOn, title, login, answer, sleep, M, close, J } = H;

(async () => {
  await H.load();
  const G = await import(pathToFileURL(path.join(__dirname, '..', 'platform', 'data', 'synthetic-grammar.mjs')).href);
  const today = M.daily.todayStr(Date.parse('2026-12-23T04:00:00Z'));
  const qKey = uid => M.store.freeQuizKey(uid, 'demo-A');
  const setUser = (t, uid, patch) => t.storage.set(M.store.userDocKey(uid), JSON.stringify({ ...user(t, uid), ...patch }));

  console.log('自由測驗：入口、設定');
  let t = await tab();
  await login(t, 'demo-s1');
  await go(t, '#course');
  ok($(t, '#go-quiz') && $(t, '#go-grammar') && /自由測驗答對每題 10 分/.test(txt(t, '#more-practice')), '課程練習頁有自由測驗、文法入口，寫明會加正式積分的規則');
  await click($(t, '#go-quiz'), 40);
  ok($(t, '#fq-card') && /已拿 0 \/ 100 分/.test(txt(t, '#fq-points')) && /每題 10 分/.test(txt(t, '#fq-rule')), '設定頁：今天已拿 0 / 100、寫明規則');
  ok(!$$(t, '#fq-course option').some(o => o.value === 'cB1') && $$(t, '#fq-course option').some(o => o.value === 'cA1'), '只能選這班看得到的課程（沒有 B 班的課本）');
  $(t, '#fq-count').value = '5'; $(t, '#fq-count').dispatchEvent(new t.w.Event('change')); await sleep(20);
  await click($(t, '#fq-start'), 30);
  const pool = M.seed.WORDS.filter(w => w.cid === 'cS');
  ok(gameOn(t) && /自由測驗/.test(title(t)) && /5/.test(txt(t, '.g-count')), '開始：統一的遊戲畫面，5 題');

  console.log('每題存一次：答對 +10、答錯加入複習本');
  const c1 = await answer(t, true, { pool, next: false }); await sleep(20);
  ok(/\+10 分/.test(txt(t, '#fq-status')) && user(t, 'demo-s1').score === 130, '答對：+10 分，正式積分 130');
  ok(user(t, 'demo-s1').quiz_stats[c1.w.id].attempts === 1, 'quiz_stats 這個字 +1');
  await click($(t, '#g-next'));
  const c2 = await answer(t, false, { pool, next: false }); await sleep(20);
  ok(user(t, 'demo-s1').notebook.includes(c2.w.id) && /加入複習本/.test(txt(t, '#fq-status')) && user(t, 'demo-s1').score === 130, '答錯：加入複習本，不加分');
  await click($(t, '#g-next'));

  console.log('重新整理接著做、答過的題不能重答');
  t = await reload(t);
  ok($(t, '#fq-resume-card') && /第 3 \/ 5 題/.test(txt(t, '#fq-resume-card')) && $(t, '#fq-start').disabled, '重新整理：寫「上次的自由測驗還沒做完（第 3 / 5 題）」，不能開新的一輪');
  await click($(t, '#fq-resume'), 30);
  ok(/3 \/ 5/.test(txt(t, '.g-count')), '接著做第 3 題');

  console.log('存不進去：不能下一題、重試只加一次');
  t.storage.failNext = k => k === M.store.userDocKey('demo-s1');
  await answer(t, true, { pool, next: false }); await sleep(20);
  ok($(t, '#fq-save-failed') && /重試不會重複加分/.test(txt(t, '#fq-save-failed')) && user(t, 'demo-s1').score === 130, '存不進去：寫「這題還沒確認儲存，請重試」，積分沒變');
  await click($(t, '#g-next'), 30);
  ok(/3 \/ 5/.test(txt(t, '.g-count')) && $(t, '#fq-save-failed'), '沒存好按下一題：停在這一題');
  await click($(t, '#fq-retry'), 30);
  ok(user(t, 'demo-s1').score === 140 && /\+10 分/.test(txt(t, '#fq-status')), '再存一次：+10，只加一次');
  await click($(t, '#g-next'));

  console.log('答完還沒存好就重新整理：先存好才接著做');
  t.storage.failNext = k => k === M.store.userDocKey('demo-s1');
  await answer(t, true, { pool, next: false }); await sleep(20);
  t = await reload(t);
  await click($(t, '#fq-resume'), 30);
  ok($(t, '#fq-pending') && $(t, '#fq-retry'), '重新整理：寫「第 4 題的作答還沒確認儲存」＋再存一次');
  await click($(t, '#fq-retry'), 40);
  ok(user(t, 'demo-s1').score === 150 && /5 \/ 5/.test(txt(t, '.g-count')), '存好了（+10 一次）才接著第 5 題');

  console.log('兩個分頁同一題：同一個 opId，只算一次');
  const t2 = await tab({ storage: t.storage, hash: '#course-quiz' }); await sleep(40);
  await click($(t2, '#fq-resume'), 30);
  await answer(t, true, { pool, next: false }); await sleep(20);
  await answer(t2, true, { pool, next: false }); await sleep(20);
  ok(user(t, 'demo-s1').score === 160, '兩個分頁都答第 5 題：積分只 +10');
  close(t2);
  await click($(t, '#g-next'), 30);
  ok($(t, '#fq-result') && txt(t, '#fq-gain') === '+40' && /4 \/ 5/.test(txt(t, '#fq-correct')) && /每題 10 分/.test(txt(t, '#fq-rule')), '結果頁：答對 4 / 5、這次 +40、寫積分規則');
  t = await reload(t);
  ok($(t, '#fq-result') && user(t, 'demo-s1').score === 160, '重新整理：結果還在，積分不變');

  console.log('一天最多 100 分');
  await click($(t, '#fq-again'), 30);
  ok(/已拿 40 \/ 100 分/.test(txt(t, '#fq-points')), '今天已拿 40 / 100');
  setUser(t, 'demo-s1', { practice: { d: today, pts: 90 } });
  t = await reload(t);
  await click($(t, '#fq-start'), 30);
  await answer(t, true, { pool, next: false }); await sleep(20);
  ok(/\+10/.test(txt(t, '#fq-status')), '90 分時答對：+10（到 100）');
  await click($(t, '#g-next'));
  await answer(t, true, { pool, next: false }); await sleep(20);
  ok(/已經滿了/.test(txt(t, '#fq-status')) && user(t, 'demo-s1').practice.pts === 100, '100 分以後答對：寫「今天的自由測驗積分已經滿了」，不再加分');
  await click($(t, '#g-back'), 30);

  console.log('複習本測驗（照 startNotebookQuiz）');
  t.storage.set(qKey('demo-s1'), 'null');
  setUser(t, 'demo-s1', { notebook: ['w-cA1-map', 'w-cA1-cat', 'w-cB1-dog'] });
  t = await reload(t);
  $(t, '#fq-course').value = 'notebook'; $(t, '#fq-course').dispatchEvent(new t.w.Event('change')); await sleep(20);
  ok(/這個班看得到的 2 個字/.test(txt(t, '#fq-note')) && $(t, '#fq-mode').disabled, '複習本：只出這個班看得到的 2 個字（別班的 dog 不出），混合題');
  await click($(t, '#fq-start'), 30);
  const nbPool = M.seed.WORDS.filter(w => ['w-cA1-map', 'w-cA1-cat'].includes(w.id));
  await answer(t, true, { pool: nbPool }); await answer(t, true, { pool: nbPool }); await sleep(30);
  ok($(t, '#fq-removable') && /map/.test(txt(t, '#fq-removable')), '結果頁：答對的複習本單字可以移出');
  await click($(t, '#fq-nb-remove'), 30);
  ok(JSON.stringify(user(t, 'demo-s1').notebook) === JSON.stringify(['w-cB1-dog']), '全部移出複習本：只拿掉這兩個，別班的字留著');
  close(t);

  console.log('文法：題組、作答、積分');
  t = await tab();
  await login(t, 'demo-s2');
  await go(t, '#course-grammar', 60);
  ok($$(t, '#gr-sets [data-set]').length === 2 && !$(t, '[data-set="gs-demo3"]') && /每題 5 分/.test(txt(t, '#gr-rule')), '列出有題目的 2 個題組（沒有題目的不列），寫明規則');
  const answerG = async (t, right) => {
    const s = $(t, '#gr-q .pr-sentence').textContent.trim(), q = G.GRAMMAR_QUESTIONS.find(x => x.q === s);
    await click($(t, `[data-gopt="${right ? q.ans : (q.ans + 1) % q.opts.length}"]`));
    const fb = txt(t, '#gr-q .feedback');
    await click($(t, '#g-next'), 30);
    return fb;
  };
  await click($(t, '[data-gstart="gs-demo1"]'), 30);
  ok(gameOn(t) && /文法/.test(title(t)) && /1 \/ 4/.test(txt(t, '.g-count')), '開始：4 題');
  await answerG(t, true);
  const fb = await answerG(t, false);
  ok(/正確答案/.test(fb) && /解析/.test(fb), '答錯：馬上看正確答案和解析');
  t = await reload(t);
  ok(/第 3 \/ 4 題/.test(txt(t, '#gr-resume-card')), '重新整理：接著做第 3 題');
  await click($(t, '#gr-resume'), 30);
  await answerG(t, true); await answerG(t, true); await sleep(30);
  ok($(t, '#gr-result') && txt(t, '#gr-gain') === '+15' && user(t, 'demo-s2').score === 95 && $$(t, '#gr-wrong article').length === 1, '結果：答對 3 題 +15、正式積分 95、列出答錯的 1 題');
  t = await reload(t);
  ok($(t, '#gr-result') && user(t, 'demo-s2').score === 95, '重新整理：結果還在，積分不變');
  await click($(t, '#gr-back'), 40);
  ok($(t, '[data-set="gs-demo1"] [data-scored]'), '題組列表：這組今天已拿過積分');
  await click($(t, '[data-gstart="gs-demo1"]'), 30);
  for (let i = 0; i < 4; i++) await answerG(t, true);
  await sleep(30);
  ok(/今天已經拿過積分/.test(txt(t, '#gr-subtitle')) && txt(t, '#gr-gain') === '+0' && user(t, 'demo-s2').score === 95, '同一組今天再做：當練習，不再加分');

  console.log('文法存不進去：再存一次只算一次');
  await click($(t, '#gr-back'), 40);
  await click($(t, '[data-gstart="gs-demo2"]'), 30);
  t.storage.failNext = k => k === M.store.userDocKey('demo-s2');
  for (let i = 0; i < 3; i++) await answerG(t, true);
  await sleep(30);
  ok($(t, '#gr-save-failed') && user(t, 'demo-s2').score === 95, '存不進去：寫「成績還沒存起來」，積分沒變');
  await click($(t, '#gr-retry'), 40);
  ok($(t, '#gr-result') && user(t, 'demo-s2').score === 110, '再存一次：+15 一次');
  const ops = user(t, 'demo-s2').point_ops || [];
  ok(ops.filter(o => o.src === 'grammar').length === 3 && ops.filter(o => o.pts > 0).length === 2, '積分紀錄：3 次文法（2 次有分、1 次當練習）');
  await go(t, '#me-points', 60);
  ok($$(t, '#points-history [data-src="grammar"]').length === 3 && /\+15/.test(txt(t, '#points-history')), '我的學習「積分與考試」：列出文法的加分紀錄');
  ok(!/在 VocabMaster 做/.test(txt(t, '#score-sources')), '積分來源不再寫「在 VocabMaster 做」');
  close(t);
  H.summary();
})().catch(e => { console.error(e); process.exit(1); });
