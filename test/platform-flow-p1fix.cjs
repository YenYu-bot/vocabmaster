// P1 複驗修正（platform-9-p1fix）的回歸流程（jsdom）：
//   A：聽寫同音字——第 24 堂播 one，畫面有中文語境；打 won 算錯（有語境、只收 one），打 one 才對；這題照常計分。
//      陌生字救援有同音字：不計分；課程練習打字拼字有同音字：一定先給中文。
//   B：拼字切塊和口語音節分開：拼讀列車寫拼字切塊、不提音節；拆音節寫口語音節、不提切塊；字卡的音節那一行標「唸音節」。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-p1fix.cjs        （需要 jsdom）
const { createHarness } = require('./platform-harness.cjs');
const H = createHarness();
const { ok, tab, click, go, $, $$, txt, gameOn, login, sleep, waitFor, M } = H;
const runOf = (t, uid, cid, n, sk) => H.J(t.storage, M.store.phonicsRunKey(uid, cid, n, sk));

(async () => {
  await H.load();
  H.M.homo = await import(require('url').pathToFileURL(require('path').join(__dirname, '..', 'platform', 'features', 'homophones.mjs')).href);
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

  console.log('A：陌生字救援有同音字（第 20 堂）：沒有語境可以分，不計分；同音、一樣長的拼法也算對');
  await go(t, '#phonics-20-check', 80);
  { const L = t.app.ctx.phonicsRun.lesson(20), r = runOf(t, 'demo-s1', 'demo-A', 20, 'check'), en = L.extra.rescue[+r.keys[0].slice(1)].en;
    ok(['vain', 'wail', 'raid'].includes(en) && /同音/.test(txt(t, '#ph-unscored')) && !$(t, '#ph-context'), `第 1 題 ${en}：寫明有同音字、不計成績，畫面沒有中文（陌生字答完才給）`);
    await click($(t, '#q [data-speak]'), 5); await waitFor(() => !$(t, '#q .tile').disabled, 4000);
    const tiles = () => $$(t, '#q .tile');
    const alt = H.M.homo.homophonesOf(en).find(h => h.length === en.length && [...h].every(l => tiles().some(b => b.dataset.l === l))) || 'vane';
    if (alt !== 'vane' || [...'vane'].every(l => tiles().some(b => b.dataset.l === l))) {
      for (const l of alt) await click(tiles().find(b => b.dataset.l === l), 2);
      await click($(t, '#q [data-act=check]'));
      ok(/ok/.test($(t, '#q .feedback').className), `拼成 ${alt}（和 ${en} 同音、一樣長）：也算對`);
    } else ok(true, `（${en}：同音拼法 ${alt} 的字母不在字母盤，略過）`);
    ok(runOf(t, 'demo-s1', 'demo-A', 20, 'check').att[0].scored !== true, '這題不計分（不記進拼讀技能）'); }
  await click($(t, '#g-back'), 30);

  console.log('A：課程練習打字拼字，有同音字的字（jam／jamb）：「中文不顯示」也一定先給中文');
  t.app.ctx.courseRun.start({ key: 'p:type', course: { id: 'ph2' }, ids: ['w-ph-jam'], pool: ['w-ph-jam', 'w-ph-cat', 'w-ph-hat', 'w-ph-bag'], chip: ['第 9 堂', 'L9'], range: '同音字測試', zh: '不顯示', backHash: '#course-ph2' });
  await sleep(40);
  ok(gameOn(t) && /果醬/.test(txt(t, '#q')) && /同音/.test(txt(t, '#ty-context')), '作答前就有中文「果醬」和同音字的說明');
  await click($(t, '#q [data-speak]'), 5); await waitFor(() => !$(t, '#ty').disabled);
  $(t, '#ty').value = 'jamb'; await click($(t, '#ty-ok'));
  ok(/no/.test($(t, '#ty').className) || /答案/.test(txt(t, '#q .feedback')), '打 jamb：有中文，算錯');
  t.app.ctx.courseRun.clear('practice'); await click($(t, '#g-back'), 30);

  console.log('B：拼字切塊和口語音節分開（畫面用字）');
  await go(t, '#phonics-17-blend', 80);
  { const q = txt(t, '#q'); ok(gameOn(t) && /拼字切塊/.test(q) && !/音節/.test(q), '拼讀列車（第 17 堂）：寫「拼字切塊」，沒有「音節」'); }
  await click($(t, '#g-back'), 30);
  await go(t, '#phonics-35-syll', 80);
  { const q = txt(t, '#q'); ok(gameOn(t) && /口語音節/.test(q) && !/切塊/.test(q), '拆音節（第 35 堂）：寫「口語音節」，沒有「切塊」'); }
  await click($(t, '#g-back'), 30);
  await go(t, '#phonics-33', 80);
  ok(/唸音節/.test(txt(t, '[data-learn]')) && !/切塊/.test(txt(t, '[data-learn]')), '這一堂的字卡說明：英文、唸音節、中文');
  await click($(t, '[data-learn]'), 40);
  { const f = txt(t, '#q'); ok(gameOn(t) && /唸音節/.test(f) && !/切塊/.test(f), `先學單字的字卡：音節那一行標「唸音節」（${f.slice(0, 60)}）`); }
  await click($(t, '#g-back'), 30);

  H.summary();
})().catch(e => { console.error(e); process.exitCode = 1; });
