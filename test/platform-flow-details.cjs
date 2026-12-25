// platform-11 複驗細節的回歸流程（jsdom）：
//   A：第 37 堂 banana——拆音節（口語音節）只考聽到幾拍，答完只顯示 ba・na・na；拼讀規則的 ba｜nan｜a 另外一站「拼字切塊」。
//   B：第 40 堂跳到課程練習——只選第 40 堂（已選 1 課，不是 2 課）；練習答錯的字在錯題紀錄、待訂正記來源單元 L40（不是字的家那一堂）。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-details.cjs        （需要 jsdom）
const { createHarness } = require('./platform-harness.cjs');
const H = createHarness();
const { ok, tab, click, go, $, $$, txt, gameOn, login, sleep, waitFor, M } = H;
const runOf = (t, uid, cid, n, sk) => H.J(t.storage, M.store.phonicsRunKey(uid, cid, n, sk));
const unlocked = t => $$(t, '#q [data-answer]').length > 0 && $$(t, '#q [data-answer]').every(b => !b.disabled);

(async () => {
  await H.load();
  M.items = await import(require('url').pathToFileURL(require('path').join(__dirname, '..', 'platform', 'features', 'phonics-items.mjs')).href);
  let t = await tab();
  await login(t, 'demo-s1');

  console.log('A：第 37 堂拆音節（口語音節）只考聽到幾拍');
  await go(t, '#phonics-37', 60);
  ok($(t, '[data-st="syll"]') && $(t, '[data-st="cut"]'), '第 37 堂有「拆音節（口語音節）」和「拼字切塊（照拼讀規則切）」兩站');
  ok(/拍/.test(txt(t, '[data-st="syll"]')) && !/切塊/.test(txt(t, '[data-st="syll"]')), '拆音節的說明講拍子、不提切塊');
  ok(/拼字切塊/.test(txt(t, '[data-st="cut"]')) && !/音節/.test(txt(t, '[data-st="cut"]')), '拼字切塊那一站不叫音節');
  await go(t, '#phonics-37-syll', 80);
  ok(gameOn(t) && $(t, '#beat-opts') && !$(t, '#syl-board'), '拆音節：選拍數（沒有切字母的板子）');
  let sawBanana = false;
  for (let guard = 0; guard < 6 && gameOn(t) && $(t, '#beat-opts'); guard++) {
    const run = runOf(t, 'demo-s1', 'demo-A', 37, 'syll'), i = run.att.findIndex(a => !a.done), key = run.keys[i];
    const q = txt(t, '#q');
    ok(!/\b(fantastic|banana|tomato|potato)\b/.test(q), `第 ${i + 1} 題作答前畫面上沒有這個字（只聽）`);
    ok(!unlocked(t), '還沒聽：選項鎖住');
    await click($(t, '#q [data-speak]'), 5);
    ok(await waitFor(() => unlocked(t)), '聽完才能選');
    const L = t.app.ctx.phonicsRun.lesson(37), it = M.items.buildItems('syll', L).find(x => x.key === key);
    await click($(t, `#q [data-beats="${it.beats}"]`));
    const fb = txt(t, '#q .feedback');
    ok(/ok/.test($(t, '#q .feedback').className), `${it.wid}：選 ${it.beats} 拍答對`);
    if (it.wid === 'w-ph-banana') {
      sawBanana = true;
      ok(/ba・na・na/.test(fb) && /口語音節/.test(fb) && /3 拍/.test(fb), `banana：答完顯示口語音節 ba・na・na、3 拍（${fb}）`);
      ok(!/nan・|nan｜|nan\|/.test(fb) && !/或/.test(fb), 'banana：沒有 ba・nan・a，也沒有「或」第二種切法');
    }
    await click($(t, '#g-next'), 30);
  }
  ok(sawBanana, '這一站出到 banana');
  ok($(t, '#ph-result'), '拆音節做完：結果畫面');
  await click($(t, '#menu'), 40);

  console.log('A：第 37 堂拼字切塊（照拼讀規則切）——ba｜nan｜a 在這裡，標拼字切塊');
  await go(t, '#phonics-37-cut', 80);
  ok(gameOn(t) && $(t, '#syl-board'), '拼字切塊：點字母中間的縫切開');
  { const q = txt(t, '#q'); ok(/拼字切塊/.test(q) && !/口語音節/.test(q.replace(/不是口語音節/g, '')) && /長.*短|短.*長/.test(q), `題目寫拼字切塊、照拼讀規則判斷母音長短（${q.slice(0, 80)}）`); }
  for (let guard = 0; guard < 6 && gameOn(t) && $(t, '#syl-board'); guard++) {
    const run = runOf(t, 'demo-s1', 'demo-A', 37, 'cut'), i = run.att.findIndex(a => !a.done), key = run.keys[i];
    const L = t.app.ctx.phonicsRun.lesson(37), it = M.items.buildItems('cut', L).find(x => x.key === key);
    const parts = it.answers[0].split('|');
    let at = 0;
    for (const p of parts.slice(0, -1)) { at += p.length; await click($(t, `#q [data-gap="${at}"]`), 2); }
    await click($(t, '#q [data-act=check]'));
    const fb = txt(t, '#q .feedback');
    ok(/ok/.test($(t, '#q .feedback').className), `${it.wid}：照拼讀規則切 ${it.answers[0]} 答對`);
    if (it.wid === 'w-ph-banana') ok(/ba｜nan｜a/.test(fb) && /拼字切塊/.test(fb) && /口語音節.*ba・na・na/.test(fb), `banana：拼字切塊 ba｜nan｜a，另外寫口語音節是 ba・na・na（${fb}）`);
    await click($(t, '#g-next'), 30);
  }
  ok($(t, '#ph-result'), '拼字切塊做完：結果畫面');
  await click($(t, '#menu'), 40);

  console.log('B：第 40 堂跳到課程練習：已選 1 課；錯題紀錄記來源單元');
  await go(t, '#phonics-40', 60);
  { const L = t.app.ctx.phonicsRun.lesson(40); ok(L.words.length === 19, `第 40 堂 ${L.words.length} 個字`); }
  await click($(t, '#ph-to-course'), 80);
  ok(/已選 1 課、19 個單字/.test(txt(t, '#sel-title')), `跳到課程練習：${txt(t, '#sel-title')}`);
  ok($$(t, '#sel-panel [data-unchip]').map(c => c.dataset.unchip).join() === 'L40', '已選的課只有第 40 堂');
  // 開一場選意思，第一題答錯，其他答對
  await click($(t, '#sel-panel [data-game="p:mc"]'), 60);
  ok(gameOn(t) && /第 40 堂/.test(txt(t, '#game')), '遊戲畫面標籤是第 40 堂');
  {
    const pool = t.app.ctx.state.words;
    let first = true, wrongWord = null;
    for (let k = 0; k < 25 && gameOn(t) && $(t, '#q .opt'); k++) { const c = await H.answer(t, !first, { pool }); if (first) wrongWord = c.w; first = false; }
    await sleep(60);
    const log = H.J(t.storage, M.store.practiceLogKey('demo-s1', 'demo-A'));
    const m = log && log.mistakes.find(x => x.id === wrongWord.id);
    ok(m && m.unitId === 'L40' && m.courseId === 'ph5', `錯題紀錄：${wrongWord.en} 記來源單元 L40（${JSON.stringify(m)}）`);
    ok(log && log.pending[wrongWord.id] && log.pending[wrongWord.id].unitId === 'L40', '待訂正也記 L40');
    console.log(`    （這個字的家是 ${M.seed.WORDS.find(w => w.id === wrongWord.id).unit}；錯題紀錄 ${JSON.stringify(m)}）`);
  }
  await click($(t, '#menu'), 60);

  console.log('B：課程練習自己點第 40 堂（包住第 38 堂的字）：已選 1 課');
  await go(t, '#course-ph5', 80);
  await click($(t, '#clear'), 30);
  await click($(t, '.unit[data-unit="L40"] .body'), 30);
  ok(/已選 1 課、19 個單字/.test(txt(t, '#sel-title')), `只點第 40 堂：${txt(t, '#sel-title')}`);
  ok(!$(t, '.unit[data-unit="L38"]').classList.contains('on'), '第 38 堂的字都在第 40 堂裡，但沒點第 38 堂：卡片不打勾');
  await click($(t, '.unit[data-unit="L38"] .body'), 30);
  ok(/已選 2 課、19 個單字/.test(txt(t, '#sel-title')) && $(t, '.unit[data-unit="L38"]').classList.contains('on'), `再點第 38 堂：2 課，字還是 19 個（${txt(t, '#sel-title')}）`);
  await click($(t, '#sel-panel [data-unchip="L38"]'), 30);
  ok(/已選 1 課、19 個單字/.test(txt(t, '#sel-title')), `取消第 38 堂：共用的字還在第 40 堂裡，留著（${txt(t, '#sel-title')}）`);
  await click($(t, '#all-on'), 30);
  ok(/已選 8 課/.test(txt(t, '#sel-title')), `全選這冊：${txt(t, '#sel-title')}`);

  H.summary();
})().catch(e => { console.error(e); process.exitCode = 1; });
