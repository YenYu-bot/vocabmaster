// P1 複驗修正（platform-9-p1fix）的回歸流程（jsdom）：
//   A：聽寫同音字——第 24 堂播 one，畫面有中文語境；打 won 算錯（有語境、只收 one），打 one 才對；這題照常計分。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-p1fix.cjs        （需要 jsdom）
const { createHarness } = require('./platform-harness.cjs');
const H = createHarness();
const { ok, tab, click, go, $, $$, txt, gameOn, login, sleep, waitFor, M } = H;
const runOf = (t, uid, cid, n, sk) => H.J(t.storage, M.store.phonicsRunKey(uid, cid, n, sk));

(async () => {
  await H.load();
  let t = await tab();
  await login(t, 'demo-s1');

  console.log('A：聽寫同音字（第 24 堂 one／won）');
  await go(t, '#phonics-24-dict', 80);
  ok(gameOn(t), '第 24 堂聽寫打開');
  const run = runOf(t, 'demo-s1', 'demo-A', 24, 'dict');
  ok(run && run.keys[0] === 'd-w-ph-one', '第 1 題是 one');
  ok(/一/.test(txt(t, '#ph-context')) && /同音/.test(txt(t, '#ph-context')), '作答前就有中文語境「一」，寫明有同音字');
  await click($(t, '#q [data-speak]'), 5);
  ok(await waitFor(() => !$(t, '#ph-dict').disabled), '聽完才能打');
  $(t, '#ph-dict').value = 'won'; await click($(t, '#q [data-act=check]'));
  ok(/bad/.test($(t, '#q .feedback').className), '打 won：有中文語境，算錯（只收 one）');
  $(t, '#ph-dict').value = 'one'; await click($(t, '#q [data-act=check]'));
  ok(/ok/.test($(t, '#q .feedback').className) && !$(t, '#ph-unscored'), '打 one：答對，這題照常計分（沒有不計分的提示）');
  const r2 = runOf(t, 'demo-s1', 'demo-A', 24, 'dict');
  ok(r2.att[0].scored === true && r2.att[0].first === false && r2.att[0].done, '第一次（won）算錯、照常計分，再打 one 完成');
  await click($(t, '#g-back'), 30);

  H.summary();
})().catch(e => { console.error(e); process.exitCode = 1; });
