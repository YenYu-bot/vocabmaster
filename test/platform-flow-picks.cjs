// platform-12（YenYu 2026-12-24 複驗）：課程練習的共用單字和來源單元，用同一份選取（jsdom）。
//   問題 1：第 38、40 堂都選了，在第 40 堂取消 cake，第 38 堂還勾著同一個字，總數不變。
//   問題 2：兩堂都選了，取消第 38 堂的一組字，連第 40 堂的同一批 6 個字也一起拿掉。
//   要求：選取只有一份（哪一課選了哪個字）；在字表取消一個字＝從這次練習整個拿掉（每一課都拿掉），畫面說兩堂都拿掉了；
//   重新勾回來＝算在勾的那一課；取消一組字或一課＝只拿掉別的選了的課沒有的字，畫面說字數怎麼變。
//   字數、已選的課、範圍、卡片打勾、練習的字、錯題紀錄的 unitId 都要一致；重新整理以後選取還在。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-picks.cjs        （需要 jsdom）
const { createHarness } = require('./platform-harness.cjs');
const H = createHarness();
const { ok, tab, click, go, $, $$, txt, gameOn, login, sleep, M } = H;
const L38 = ['cake', 'home', 'face', 'rain', 'feet', 'boat', 'black', 'stop', 'ship', 'bang', 'ball', 'car', 'moon'];
const L38G1 = L38.slice(0, 6);
const wid = en => 'w-ph-' + en;
const title = t => txt(t, '#sel-title');
const chips = t => $$(t, '#sel-panel [data-unchip]').map(c => c.dataset.unchip).join();
const whole = (t, u) => $(t, `[data-whole="${u}"]`).checked;
const note = t => txt(t, '#sel-note');

async function pickModal(t, fn) {
  await click($(t, '#pick'), 20);
  fn($(t, '.modal-back') || t.d);
  await click($(t, '#pk-ok'), 30);
}
const setBox = (root, en, u, on) => { const i = root.querySelector(`[data-w="${wid(en)}"][data-u="${u}"]`); i.checked = on; i.dispatchEvent(new i.ownerDocument.defaultView.Event('change', { bubbles: true })); };

// 開一場選意思，每題都答錯：每個字都進錯題紀錄，看它記的來源單元
async function practiceAllWrong(t) {
  await click($(t, '#sel-panel [data-game="p:mc"]'), 60);
  const pool = t.app.ctx.state.words, seen = [];
  for (let k = 0; k < 60 && gameOn(t) && $(t, '#q .opt'); k++) { const c = await H.answer(t, false, { pool }); seen.push(c.w.id); }
  await sleep(80);
  const log = H.J(t.storage, M.store.practiceLogKey('demo-s1', 'demo-A'));
  await click($(t, '#menu'), 60);
  return { seen: [...new Set(seen)], log };
}
const lastUnit = (log, id) => { const m = (log?.mistakes || []).filter(x => x.id === id); return m.length ? m[0].unitId : null; };

(async () => {
  await H.load();
  let t = await tab();
  await login(t, 'demo-s1');
  await go(t, '#course-ph5', 80);
  await click($(t, '#clear'), 30);
  await click($(t, '.unit[data-unit="L38"] .body'), 30);
  await click($(t, '.unit[data-unit="L40"] .body'), 30);
  ok(/已選 2 課、19 個單字/.test(title(t)) && chips(t) === 'L38,L40', `選第 38、40 堂：${title(t)}（${chips(t)}）`);

  console.log('問題 1：在第 40 堂的字表取消 cake（第 38 堂也有）');
  await pickModal(t, root => setBox(root, 'cake', 'L40', false));
  ok(/已選 2 課、18 個單字/.test(title(t)), `取消 cake：總數變 18（${title(t)}）`);
  ok(/cake/.test(note(t)) && /第 38 堂/.test(note(t)) && /第 40 堂/.test(note(t)), `畫面說 cake 從第 38、40 堂都拿掉了（${note(t)}）`);
  ok(!whole(t, 'L38') && !whole(t, 'L40'), '兩堂的整課勾都不打勾（少了 cake）');
  ok(!$(t, '[data-grp="L38:0"]').checked && !$(t, '[data-grp="L40:0"]').checked, '兩堂有 cake 的那一組都不打勾');
  ok($(t, '[data-grp="L38:1"]').checked, '第 38 堂另一組還是勾著');
  ok(/已選 18 字/.test(txt(t, '#sb-count')), `下方的已選字數一致（${txt(t, '#sb-count')}）`);
  {
    const r = await practiceAllWrong(t);
    ok(r.seen.length === 18 && !r.seen.includes(wid('cake')), `練習的字是 18 個、沒有 cake（${r.seen.length}）`);
    ok(lastUnit(r.log, wid('home')) === 'L38' && lastUnit(r.log, wid('moon')) === 'L38', `共用的字記第 38 堂（課本順序第一個選了它的）：home ${lastUnit(r.log, wid('home'))}`);
    ok(lastUnit(r.log, wid('muffin')) === 'L40' && lastUnit(r.log, wid('no')) === 'L40', `只有第 40 堂有的字記第 40 堂：muffin ${lastUnit(r.log, wid('muffin'))}`);
  }
  await go(t, '#course-ph5', 80);
  ok(/已選 2 課、18 個單字/.test(title(t)), `回課本頁：選取還在（${title(t)}）`);

  console.log('重新勾回 cake：算在勾的那一課（第 40 堂）');
  await pickModal(t, root => setBox(root, 'cake', 'L40', true));
  ok(/已選 2 課、19 個單字/.test(title(t)), `勾回 cake：19（${title(t)}）`);
  ok(whole(t, 'L40') && !whole(t, 'L38'), '第 40 堂整課打勾；第 38 堂沒勾回 cake，整課不打勾');
  {
    const r = await practiceAllWrong(t);
    ok(r.seen.includes(wid('cake')) && lastUnit(r.log, wid('cake')) === 'L40', `cake 記第 40 堂（${lastUnit(r.log, wid('cake'))}）`);
  }

  console.log('重新整理：選取還在');
  await go(t, '#course-ph5', 80);
  await pickModal(t, root => setBox(root, 'cake', 'L38', false));
  ok(/已選 2 課、18 個單字/.test(title(t)), `再取消 cake：18（${title(t)}）`);
  t = await H.reload(t);
  await go(t, '#course-ph5', 100);
  ok(/已選 2 課、18 個單字/.test(title(t)) && chips(t) === 'L38,L40', `重新整理後：${title(t)}（${chips(t)}）`);
  ok(!whole(t, 'L38') && $(t, '[data-grp="L38:1"]').checked, '重新整理後：第 38 堂的勾和之前一樣');

  console.log('問題 2：兩堂都選了，取消第 38 堂的第一組（6 個字，第 40 堂也有）');
  await click($(t, '#clear'), 30);
  await click($(t, '.unit[data-unit="L38"] .body'), 30);
  await click($(t, '.unit[data-unit="L40"] .body'), 30);
  { const i = $(t, '[data-grp="L38:0"]'); i.checked = false; i.dispatchEvent(new t.w.Event('change', { bubbles: true })); await sleep(30); }
  ok(/已選 2 課、19 個單字/.test(title(t)), `第 40 堂的字沒有被一起拿掉（${title(t)}）`);
  ok(whole(t, 'L40') && $(t, '[data-grp="L40:0"]').checked, '第 40 堂整課、第一組還是勾著');
  ok(!$(t, '[data-grp="L38:0"]').checked && $(t, '[data-grp="L38:1"]').checked, '第 38 堂只有第一組取消');
  ok(/6/.test(note(t)) && /第 40 堂/.test(note(t)) && /19/.test(note(t)), `畫面說 6 個字還在第 40 堂、字數不變（${note(t)}）`);
  {
    const r = await practiceAllWrong(t);
    ok(r.seen.length === 19, `練習 19 個字（${r.seen.length}）`);
    ok(L38G1.every(en => lastUnit(r.log, wid(en)) === 'L40'), `第一組的字改記第 40 堂（cake ${lastUnit(r.log, wid('cake'))}）`);
    ok(lastUnit(r.log, wid('moon')) === 'L38', `第 38 堂第二組的字還記第 38 堂（moon ${lastUnit(r.log, wid('moon'))}）`);
  }
  await go(t, '#course-ph5', 80);
  console.log('只選第 38 堂，取消一組：字數變少，畫面說');
  await click($(t, '#clear'), 30);
  await click($(t, '.unit[data-unit="L38"] .body'), 30);
  { const i = $(t, '[data-grp="L38:0"]'); i.checked = false; i.dispatchEvent(new t.w.Event('change', { bubbles: true })); await sleep(30); }
  ok(/已選 1 課、7 個單字/.test(title(t)), `13 → 7（${title(t)}）`);
  ok(/13/.test(note(t)) && /7/.test(note(t)), `畫面說 13 → 7（${note(t)}）`);

  console.log('取消一整課：只拿掉別課沒有的字');
  await click($(t, '.unit[data-unit="L40"] .body'), 30);
  ok(/已選 2 課、19 個單字/.test(title(t)), `再選第 40 堂：${title(t)}`);
  await click($(t, '#sel-panel [data-unchip="L40"]'), 30);
  ok(/已選 1 課、7 個單字/.test(title(t)) && chips(t) === 'L38', `取消第 40 堂：回到第 38 堂勾的 7 個字（${title(t)}）`);
  ok(/12/.test(note(t)), `畫面說拿掉 12 個字（${note(t)}）`);
  await click($(t, '#sel-panel [data-unchip="L38"]'), 30);
  ok(/已選 0 課、0 個單字/.test(title(t)), `再取消第 38 堂：全空（${title(t)}）`);

  console.log('從自然拼讀第 38 堂跳過來：只選第 38 堂');
  await go(t, '#phonics-38', 80);
  await click($(t, '#ph-to-course'), 80);
  ok(/已選 1 課、13 個單字/.test(title(t)) && chips(t) === 'L38', `跳轉：${title(t)}（${chips(t)}）`);
  ok(whole(t, 'L38') && !$(t, '.unit[data-unit="L40"]').classList.contains('on'), '第 38 堂整課打勾；第 40 堂（包住這些字）不打勾');
  {
    const r = await practiceAllWrong(t);
    ok(r.seen.length === 13 && L38.every(en => lastUnit(r.log, wid(en)) === 'L38'), `跳轉後練習：13 個字都記第 38 堂（cake ${lastUnit(r.log, wid('cake'))}）`);
  }

  H.summary();
})().catch(e => { console.error(e); process.exitCode = 1; });
