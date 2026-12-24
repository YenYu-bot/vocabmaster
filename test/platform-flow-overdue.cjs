// P2：逾期複習（補複習，#today-overdue）。照 VocabMaster startOverdueReview／taskFinish（kind='overdue'）：
//   背誦 → 測驗 → 訂正；第一次答對每題 10 分、訂正不加分；只改這批字的排程；不算今日任務；答錯的字加入複習本。
//   重新整理接著做、做完重新整理還是結果（不再加分）；存檔失敗再存一次只加一次；另一個分頁先補過同一批字，這一次不加分。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-overdue.cjs
const { createHarness } = require('./platform-harness.cjs');
const H = createHarness();
const { ok, tab, reload, click, go, $, txt, user, gameOn, title, login, toasts, answer, sleep, M, close } = H;

async function finishStudy(t) { let k = 0; while (gameOn(t) && /背誦/.test(title(t)) && k++ < 40) await click($(t, '#know')); }
async function doQuiz(t, pool, wrongAt = []) {
  let i = 0, wrong = 0;
  while (gameOn(t) && /測驗/.test(title(t)) && i < 40) { const right = !wrongAt.includes(i); await answer(t, right, { pool }); if (!right) wrong++; i++; }
  return { n: i, wrong };
}
async function doFix(t, pool) {
  if ($(t, '#fix-card')) await click($(t, '#go'));
  let k = 0; while (gameOn(t) && /訂正/.test(title(t)) && k++ < 20) await answer(t, true, { pool });
  await sleep(40);
}

(async () => {
  await H.load();
  const today = M.daily.todayStr(Date.parse('2026-12-23T04:00:00Z'));
  const pool = M.seed.OVERDUE_S4.map(e => M.seed.WORDS.find(w => w.id === 'w-ph-' + e));

  console.log('丁：今日任務排不下的逾期字，可以先補');
  let t = await tab();
  await login(t, 'demo-s4');
  await go(t, '#today');
  ok($(t, '#overdue-card') && /待補複習 6/.test(txt(t, '#overdue-card')) && $(t, '#overdue-go'), '今日任務頁：待補複習 6 個字，有「補複習」入口（不再是下一批開發）');
  ok(!/下一批開發/.test(txt(t, '#view')), '沒有「下一批開發」');
  await click($(t, '#overdue-go'), 40);
  ok($(t, '#od-words') && txt(t, '#od-words').split('、').length === 6 && /每題 10 分/.test(txt(t, '#od-rule')) && /訂正不加分/.test(txt(t, '#od-rule')), '補複習頁：這批 6 個字、寫明積分規則（照 VocabMaster）');
  const before = user(t, 'demo-s4');
  ok(before.score === 150, '開始前積分 150');

  console.log('背誦、重新整理接著做');
  await click($(t, '#od-go'));
  ok(gameOn(t) && /逾期複習・背誦/.test(title(t)) && /補複習/.test(txt(t, '.g-chip')), '背誦用統一的遊戲畫面，標明逾期複習');
  ok($(t, '#back') && $(t, '#back').hidden, '複習字先不顯示中文（先想再看）');
  await click($(t, '#know')); await click($(t, '#again'));
  t = await reload(t);
  ok($(t, '#od-resume') && /背誦第 3 張/.test(txt(t, '#od-resume')), '重新整理：寫「上次做到背誦第 3 張」');
  const batch1 = H.J(t.storage, M.store.overdueKey('demo-s4', 'demo-A', today)).batch.slice();
  await click($(t, '#od-go'));
  ok(/第 3 張/.test(txt(t, '.g-chip')), '接著背第 3 張');
  await finishStudy(t);
  ok(gameOn(t) && /逾期複習・測驗/.test(title(t)), '背完接著測驗（不寫「背完」：補複習不算每日進度）');
  ok(JSON.stringify(user(t, 'demo-s4').daily_progress) === JSON.stringify(before.daily_progress), '背完時 daily_progress 沒動');

  console.log('測驗到一半重新整理：答過的題不能重答');
  await answer(t, false, { pool });
  const st1 = H.J(t.storage, M.store.overdueKey('demo-s4', 'demo-A', today));
  t = await reload(t);
  ok(/測驗第 2/.test(txt(t, '#od-resume')), '重新整理：從測驗第 2 題接著做');
  await click($(t, '#od-go'));
  const r = await doQuiz(t, pool);
  ok(r.n === st1.quiz.length - 1, '接著做剩下的題（第一題不能重答）');
  await doFix(t, pool);
  ok($(t, '#overdue-result') && !gameOn(t), '訂正完：結果頁');
  const u1 = user(t, 'demo-s4'), okN = st1.quiz.length - 1;
  ok(u1.score === 150 + okN * 10 && txt(t, '#od-gain') === '+' + okN * 10, `積分 +${okN * 10}（第一次答對 ${okN} 題 × 10，訂正不加分）`);
  ok(/每題 10 分/.test(txt(t, '#od-rule')), '結果頁寫積分規則');
  ok(JSON.stringify(u1.daily_progress) === JSON.stringify(before.daily_progress) && JSON.stringify(u1.known) === JSON.stringify(before.known), '不算今日任務的進度（daily_progress、known 不動）');
  ok(batch1.every(id => u1.sr['demo-A_' + id].nextDate > today), '這批字都重新排到之後');
  ok(u1.notebook.includes(st1.quiz[0][0]), '答錯的字加入複習本');
  ok((u1.point_ops || []).length === 1 && u1.point_ops[0].src === 'overdue', '積分紀錄記一筆逾期複習');
  ok(Object.keys(before.sr).filter(k => !batch1.some(id => k.endsWith(id))).every(k => JSON.stringify(u1.sr[k]) === JSON.stringify(before.sr[k])), '別的字排程不動');

  console.log('做完重新整理、另一個分頁：還是同一個結果，不再加分');
  t = await reload(t);
  ok($(t, '#overdue-result') && user(t, 'demo-s4').score === u1.score, '重新整理：結果頁還在，積分不變');
  ok($(t, '#od-none-left') && !$(t, '#od-again'), '沒有待補複習的字了');
  const t2 = await tab({ storage: t.storage, hash: '#today-overdue' }); await sleep(40);
  ok($(t2, '#overdue-result') && user(t2, 'demo-s4').score === u1.score, '第二個分頁：同一個結果，積分不變');
  await go(t2, '#today');
  ok(!$(t2, '#overdue-card'), '今日任務頁不再列待補複習');
  close(t2); close(t);

  console.log('存檔失敗：寫「成績還沒存起來」、再存一次只加一次');
  t = await tab();
  await login(t, 'demo-s4');
  await go(t, '#today-overdue');
  await click($(t, '#od-go'));
  await finishStudy(t);
  t.storage.failNext = k => k === M.store.userDocKey('demo-s4');
  await doQuiz(t, pool);
  await sleep(40);
  ok($(t, '#save-failed') && /重試不會重複加分/.test(txt(t, '#save-failed')) && user(t, 'demo-s4').score === 150, '存不進去：畫面寫「成績還沒存起來」，積分沒變（不假裝存好）');
  t = await reload(t);
  ok(/最後一步/.test(txt(t, '#od-resume')), '重新整理：寫「最後一步：成績還沒存好」');
  await click($(t, '#od-go'), 40);
  const n = H.J(t.storage, M.store.overdueKey('demo-s4', 'demo-A', today)).quiz.length;
  ok($(t, '#overdue-result') && user(t, 'demo-s4').score === 150 + n * 10, `再存一次：只加一次 +${n * 10}`);
  // 回應掉了（其實存好了）：同一個 opId 再存，不再加分，結果照那一次
  const stDone = H.J(t.storage, M.store.overdueKey('demo-s4', 'demo-A', today));
  t.storage.set(M.store.overdueKey('demo-s4', 'demo-A', today), JSON.stringify({ ...stDone, stage: 'saving', ans: stDone.ans, fixQ: [] }));
  t = await reload(t);
  await click($(t, '#od-go'), 40);
  ok($(t, '#overdue-result') && !$(t, '#overdue-skipped') && user(t, 'demo-s4').score === 150 + n * 10 && (user(t, 'demo-s4').point_ops || []).length === 1, '同一個 opId 重送：照那一次的結果，不再加分');

  console.log('兩個分頁各開一批同樣的字（不同 opId）：後存的那一批不加分、不改排程');
  const sr1 = JSON.stringify(user(t, 'demo-s4').sr);
  t.storage.set(M.store.overdueKey('demo-s4', 'demo-A', today), JSON.stringify({ ...stDone, stage: 'saving', fixQ: [], opId: 'od-othertab1' }));
  t = await reload(t);
  await click($(t, '#od-go'), 40);
  ok($(t, '#overdue-skipped') && user(t, 'demo-s4').score === 150 + n * 10 && JSON.stringify(user(t, 'demo-s4').sr) === sr1, '另一個分頁先補過：寫「已經補過了」，積分、排程都不變');
  ok(/另一個分頁補過了/.test(toasts(t)), '提示不重複加分');
  close(t);

  console.log('別人、別班看不到');
  t = await tab();
  await login(t, 'demo-s1');
  await go(t, '#today-overdue');
  ok($(t, '#od-empty') && !/alligator|envelope/.test(txt(t, '#view')), '甲（同班）看不到丁的逾期字，自己沒有逾期字');
  close(t);
  H.summary();
})().catch(e => { console.error(e); process.exit(1); });
