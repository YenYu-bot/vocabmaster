// platform-11 複驗細節的回歸流程（jsdom）：
//   A：第 37 堂 banana——拆音節（口語音節）只考聽到幾拍，答完只顯示 ba・na・na；拼讀規則的 ba｜nan｜a 另外一站「拼字切塊」。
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

  H.summary();
})().catch(e => { console.error(e); process.exitCode = 1; });
