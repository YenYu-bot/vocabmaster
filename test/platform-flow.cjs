// 新平台學生端的完整流程（jsdom）：今日任務含答錯、每一關重新整理、不重複加分、訂正接續、完成後重整仍看得到結果、
// 換帳號／換班不混資料、播放途中換題不會解鎖新題、沒有語音時的處理、整套沒有 JavaScript 錯誤。
// jsdom 不在 repo 裡（CI 沒有），本機這樣跑：
//   NODE_PATH=/path/to/node_modules node test/platform-flow.cjs        （需要 jsdom）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'platform');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const NOW = Date.parse('2026-12-23T04:00:00Z');
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('  ✓ ' + m); };

// platform-9：單元引用單字 ID（多對多）。載入的字＝這班課程的字：家在這班的課程，或被這班課程的單元引用；家在別班課程、又沒被引用的字不能有
const onlyClassWords = (t, cids) => { const st = t.app.ctx.state, ref = new Set(st.courses.flatMap(c => (c.units || []).flatMap(u => (u.groups || []).flatMap(g => g.wordIds))));
  return st.words.length > 0 && st.words.every(w => cids.includes(w.cid) || ref.has(w.id)) && st.courses.every(c => cids.includes(c.id)); };
let jsErrors = [];
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let mods;
async function load() {
  const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
  mods = { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'), daily: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'daily-task.js')).href), syl: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'syllables.js')).href) };
}
async function make({ speech = true, store = null, delay = 5 } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => jsErrors.push('jsdom: ' + (e.detail && e.detail.stack || e.message)));
  vc.on('error', (...a) => jsErrors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, { url: 'https://vm.test/platform/', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, t = { dom, w, d: w.document, spoken: [] };
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = () => { throw Error('network used'); }; w.XMLHttpRequest = function () { throw Error('network used'); };
  if (store) for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
  if (speech) {
    w.SpeechSynthesisUtterance = function (x) { this.text = x; };
    w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), delay); } };
  }
  t.app = mods.app.createApp(w, { now: () => NOW });
  await t.app.start(); await sleep(10);
  return t;
}
const dump = t => { const o = {}; for (let i = 0; i < t.w.localStorage.length; i++) { const k = t.w.localStorage.key(i); o[k] = t.w.localStorage.getItem(k); } return o; };
// 重新整理：同一份 localStorage 開新頁，舊頁的計時器一起關掉
const reload = async (t, opts = {}) => { const s = dump(t); t.app.stop(); t.w.close(); return make({ ...opts, store: s }); };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h) => { t.w.location.hash = h; await sleep(20); };
const $ = (t, s) => t.d.querySelector(s);
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const userDoc = (t, uid) => JSON.parse(t.w.localStorage.getItem(mods.store.userDocKey(uid)));
const writes = (t, uid) => JSON.parse(t.w.localStorage.getItem(mods.store.writeLogKey(uid)) || '[]');
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const title = t => txt(t, '.g-title');
const byZh = zh => mods.seed.WORDS.find(w => w.zh === zh);
const byEn = en => mods.seed.WORDS.find(w => w.en === en);

// 目前題目考哪個字、哪一種題型
function current(t) {
  const q = $(t, '#q');
  if (q.querySelector('#sb-pool')) return { type: 'blocks', w: byZh(q.querySelector('.zh-line').textContent.trim()) };
  if (q.querySelector('#ty')) return { type: 'spell', w: byZh(q.querySelector('.prompt.zh').textContent.trim()) };
  if (q.querySelector('.opt')) return { type: 'mc', w: byEn(q.querySelector('.prompt').textContent.trim()) };
  throw Error('unknown question: ' + q.innerHTML.slice(0, 200));
}
async function answer(t, right, { next = true } = {}) {
  const q = $(t, '#q'), c = current(t);
  if (c.type === 'mc') await click([...q.querySelectorAll('.opt')].find(b => (b.dataset.v === c.w.id) === right));
  else if (c.type === 'spell') { q.querySelector('#ty').value = right ? c.w.en : c.w.en + 'x'; await click($(t, '#ty-ok')); }
  else {
    await click(q.querySelector('[data-speak]'), 30);
    const parts = mods.syl.teachingSpellingBlocks(c.w.en), order = right ? parts : parts.slice().reverse();
    for (const p of order) await click([...q.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p && !b.disabled), 3);
    await click($(t, '#sb-ok'));
  }
  assert.ok(q.querySelector('.feedback').className.includes(right ? 'ok' : 'bad'), 'feedback ' + c.w.en);
  if (next) await click($(t, '#g-next'));
  return c;
}

(async () => {
  await load();
  const { nextSR, GRAD_INTERVALS } = mods.daily;
  const today = mods.daily.todayStr(NOW);

  console.log('登入與首頁');
  let t = await make();
  ok($(t, '#login') && t.d.querySelectorAll('[data-login]').length === 5 && t.d.querySelectorAll('[data-staff]').length === 3, '沒登入：先選合成學生（5 個，沒有密碼；第 4 批另有 3 個老師端帳號）');
  await click($(t, '[data-login="demo-s1"]'), 30);
  ok(txt(t, '#home-points') === '120' && /合成同學甲/.test(txt(t, '#view')) && /合成 A 班/.test(txt(t, '#who')), '甲的首頁：積分 120、顯示 A 班');
  ok(t.d.querySelectorAll('#spines .spine').length === 4 && t.d.querySelectorAll('#topnav a').length === 5 && t.d.querySelectorAll('#bottomnav a').length === 5, '書背 4 個入口、上方和底部導覽各 5 項');
  ok(!/唯一會加正式積分|只有「今日任務」/.test(t.d.body.textContent), '沒有宣稱只有今日任務加分（舊的自由測驗、文法、逾期複習仍有積分）');
  // 我的學習第 4 批做好了（test/platform-flow-me-teacher.cjs），已經沒有「下一批開發」的入口
  await go(t, '#me', 60); ok($(t, '#me') && !$(t, '#placeholder') && !/下一批開發/.test(txt(t, '#view')) && $(t, '#topnav [aria-current=page]').getAttribute('href') === '#me', '我的學習已經做好（第 4 批），不再是下一批開發');

  await go(t, '#course'); ok($(t, '#sel-panel') && !$(t, '#placeholder'), '課程練習已經做好（第 2 批），不再是下一批開發');
  await go(t, '#phonics'); ok($(t, '#ph-lessons') && !$(t, '#placeholder'), '自然拼讀已經做好（第 3 批），不再是下一批開發');

  console.log('今日任務：背誦，中途離開、重新整理');
  await go(t, '#today');
  ok(/新字 4/.test(txt(t, '#today-card')) && /複習 4/.test(txt(t, '#today-card')) && !/zebra|dog/.test(txt(t, '#today-card')), '今天 4 新字 4 複習，沒有別班的字');
  await click($(t, '#go'));
  ok(gameOn(t) && /背誦/.test(title(t)), '背誦用統一的遊戲畫面');
  const forgotWord = txt(t, '#flash .en').trim();
  await click($(t, '#again')); await click($(t, '#know'));
  ok(/第 3 張/.test(txt(t, '.g-chip')), '背到第 3 張');
  await click($(t, '#g-back'));
  ok(!gameOn(t) && /背誦第 3 張/.test(txt(t, '#resume-note')) && txt(t, '#go') === '接著做', '回選單：顯示從背誦第 3 張接著做');
  t = await reload(t); await go(t, '#today'); await click($(t, '#go'));
  ok(/第 3 張/.test(txt(t, '.g-chip')), '重新整理後從第 3 張接著背');
  ok(writes(t, 'demo-s1').length === 0, '背誦途中沒有寫入資料層');
  let cards = 0; while ($(t, '#know')) { await click($(t, '#know')); cards++; if (cards > 20) break; }
  ok(cards === 7, '接著背完剩下 7 張（8 張加 1 張還不熟重出，共 9 次）');
  ok(writes(t, 'demo-s1').length === 1 && userDoc(t, 'demo-s1').daily_progress['demo-A_' + today].studyDone === true, '背完寫入 1 次（daily_progress.studyDone）');
  ok(/測驗/.test(title(t)) && txt(t, '.g-count') === '1 / 8', '背完直接進測驗 1 / 8');

  console.log('今日任務：測驗，答完還沒按下一題就重新整理');
  const seen = []; const wrongWords = [];
  for (let k = 0; k < 3; k++) { const right = k !== 2; const c = await answer(t, right); seen.push(c); if (!right) wrongWords.push(c.w.en); }
  seen.push(await answer(t, true, { next: false }));
  t = await reload(t); await go(t, '#today');
  ok(/測驗第 5 \/ 8 題/.test(txt(t, '#resume-note')), '第 4 題答完還沒按下一題就重新整理：從第 5 題接著考');
  await click($(t, '#go'));
  ok(txt(t, '.g-count') === '5 / 8' && current(t).w.en !== seen[3].w.en, '測驗畫面從 5 / 8 開始，答過的題不能重答');
  for (let k = 4; k < 8; k++) { const right = k !== 5; const c = await answer(t, right); seen.push(c); if (!right) wrongWords.push(c.w.en); }
  const P = t.app.ctx.state.todayPlan, isNew = c => P.newIds.has(c.w.id);
  ok(seen.filter(isNew).every(c => c.type === 'mc'), '新字只考選意思');
  const fills = seen.filter(c => c.type !== 'mc');
  ok(fills.length === 2 && fills.every(c => !isNew(c)), '複習字輪流考拼字（4 個複習字有 2 個拼字）');
  ok(fills.every(c => (c.type === 'blocks') === !!mods.syl.teachingSpellingBlocks(c.w.en)), '拼字題：兩拍的字用拼字積木，一拍的字打字');
  ok(writes(t, 'demo-s1').length === 1, '測驗作答沒有每題寫入');

  console.log('今日任務：訂正，訂正好的字重新整理後不再出現');
  ok(/訂正 2 個字/.test(txt(t, '#fix-card')), '只訂正答錯的 2 個字');
  await click($(t, '#go'));
  const firstFix = await answer(t, true);
  t = await reload(t); await go(t, '#today');
  ok(/訂正還有 1 個字/.test(txt(t, '#resume-note')), '訂正中重新整理：顯示訂正還有 1 個字');
  await click($(t, '#go'));
  const c2 = current(t);
  ok(c2.w.en !== firstFix.w.en && wrongWords.includes(c2.w.en), '接著訂正剩下的字，已經訂正好的字不會再出現');
  await answer(t, false);
  ok(current(t).w.en === c2.w.en, '訂正答錯：這個字再考一次');
  const preFinish = dump(t);
  await answer(t, true); await sleep(20);
  ok($(t, '#today-result') && /6 \/ 8/.test(txt(t, '#r-first')) && txt(t, '#r-gain') === '+60', '訂正全對才完成：第一次答對 6 / 8、+60');
  ok(userDoc(t, 'demo-s1').score === 180, '積分只算第一次答對 6 題 × 10，訂正不加分，重新整理沒有多算');
  ok(writes(t, 'demo-s1').length === 2, '整個任務只寫 2 次（背完、完成）');

  console.log('今日任務：排程照 VocabMaster nextSR');
  const seedS1 = mods.seed.seedUser('demo-s1', today), U = userDoc(t, 'demo-s1');
  const srOf = en => U.sr['demo-A_' + byEn(en).id], seedOf = en => seedS1.sr['demo-A_' + byEn(en).id] || null;
  ok(JSON.stringify(srOf(forgotWord)) === JSON.stringify(nextSR(seedOf(forgotWord), 'miss', today, GRAD_INTERVALS.standard)) && srOf(forgotWord).level === 0, `背誦按還不熟的新字（${forgotWord}）算 miss：明天再來`);
  for (const en of wrongWords) ok(JSON.stringify(srOf(en)) === JSON.stringify(nextSR(seedOf(en), 'miss', today)), `答錯的 ${en}：照 nextSR 算 miss，訂正不改排程`);
  const okRev = P.words.filter(w => !P.newIds.has(w.id) && !wrongWords.includes(w.en));
  ok(okRev.every(w => JSON.stringify(srOf(w.en)) === JSON.stringify(nextSR(seedOf(w.en), 'ok', today))), '答對的複習字照 nextSR 升一格');
  ok(wrongWords.every(en => U.notebook.includes(byEn(en).id)) && U.daily_progress['demo-A_' + today].quizDone === true, '答錯的字進複習本；daily_progress 記完成');
  ok(!U.completed_courses.length || U.score === 180, '沒有完成課程獎勵');

  console.log('完成後重新整理、重開');
  t = await reload(t); await go(t, '#today');
  ok($(t, '#today-result') && t.d.querySelectorAll('#today-items li').length === 8 && wrongWords.every(en => /答錯・已訂正/.test(txt(t, `#today-items li[data-word="${en}"]`))), '完成後重新整理：仍看得到 8 題明細和已訂正的字');
  t.app.ctx.runner.resume(); await sleep(20);
  ok(userDoc(t, 'demo-s1').score === 180 && writes(t, 'demo-s1').length === 2, '完成後再叫一次接續：不再寫、不再加分');
  const doneStore = { ...preFinish, [mods.store.userDocKey('demo-s1')]: JSON.stringify(U), [mods.store.writeLogKey('demo-s1')]: JSON.stringify(writes(t, 'demo-s1')) };
  t.app.stop(); t.w.close();
  t = await make({ store: doneStore });     // 本機暫存還停在最後一題訂正前，但資料層已記完成
  ok(JSON.parse(t.w.localStorage.getItem(mods.store.taskKey('demo-s1', 'demo-A', today))).stage === 'fix', '（準備）本機暫存停在訂正中');
  await go(t, '#today');
  ok($(t, '#today-result') && userDoc(t, 'demo-s1').score === 180 && writes(t, 'demo-s1').length === 2, '舊分頁留著訂正中的暫存再打開：資料層已完成，直接看結果，不重複加分');

  { // 存檔途中關掉分頁：本機停在「存檔中」、資料層還沒完成 → 再打開接著存，只加一次分
    const tk = mods.store.taskKey('demo-s1', 'demo-A', today);
    const pre = JSON.parse(preFinish[tk]);
    const saving = { ...pre, stage: 'saving', fixQ: [], fixed: [...pre.fixed, pre.fixQ[0][0]] };
    t.app.stop(); t.w.close();
    t = await make({ store: { ...preFinish, [tk]: JSON.stringify(saving) } });
    await go(t, '#today');
    ok(/成績還沒存好/.test(txt(t, '#resume-note')) && txt(t, '#go') === '接著做', '存檔中斷後再打開：提示成績還沒存好');
    await click($(t, '#go'), 30);
    ok($(t, '#today-result') && userDoc(t, 'demo-s1').score === 180 && writes(t, 'demo-s1').length === 2, '接著存完：積分 180、共寫 2 次');
    t.app.ctx.runner.resume(); await sleep(20); t = await reload(t); await go(t, '#today');
    ok($(t, '#today-result') && userDoc(t, 'demo-s1').score === 180 && writes(t, 'demo-s1').length === 2, '存完再重新整理、再叫接續：不重複加分');
  }

  console.log('換帳號、換班：資料不混用');
  await go(t, '#login'); await click($(t, '[data-login="demo-s2"]'), 30);
  ok(txt(t, '#home-points') === '80' && /合成同學乙/.test(txt(t, '#view')) && /合成 B 班/.test(txt(t, '#who')), '換成乙：積分 80、B 班');
  await go(t, '#today');
  ok(!$(t, '#today-result') && !$(t, '#resume-note') && /dog|frog/.test(txt(t, '#today-card')) && !/basket|apple|zebra/.test(txt(t, '#today-card')), '乙的今日任務：B 班的字，沒有甲的進度或 A 班的字');
  ok(onlyClassWords(t, ['cS', 'cB1', 'ph1', 'ph2', 'ph3', 'ph4']), '乙只載入 B 班課程的字（C 班專用課程、只分派給 A 班的拼讀第 5 段看不到；家在第 5 段、被第 1～4 段單元引用的字除外）');
  await click($(t, '#go')); await click($(t, '#again'));
  await go(t, '#login'); await click($(t, '[data-login="demo-s3"]'), 30);
  ok(!gameOn(t) && /合成同學丙/.test(txt(t, '#view')) && t.d.querySelectorAll('#class-switch [data-class]').length === 2, '換成丙：遊戲畫面關掉，首頁可以切換兩個班');
  await go(t, '#today'); const aWords = txt(t, '#today-card');
  ok(!$(t, '#resume-note') && /star/.test(aWords), '丙在 A 班：沒有乙的背誦進度');
  await click($(t, '#go')); await click($(t, '#know')); await click($(t, '#g-back'));
  ok(/背誦第 2 張/.test(txt(t, '#resume-note')), '丙在 A 班背到第 2 張');
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-B"]'), 30);
  ok(/合成 B 班/.test(txt(t, '#who')), '丙切到 B 班');
  await go(t, '#today');
  ok(!$(t, '#resume-note') && /dog/.test(txt(t, '#today-card')) && !/basket|cat/.test(txt(t, '#today-card')), '丙在 B 班：另一份任務，不接 A 班的進度');
  ok(t.app.ctx.state.todayPlan.key === 'demo-B_' + today, '丙在 B 班的任務 key 是 B 班');
  const s3 = userDoc(t, 'demo-s3');
  ok(s3.sr['demo-A_w-cS-star'].level === 1 && s3.sr['demo-B_w-cS-star'].level === 3, '同一個字在兩班各有自己的複習排程');
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-A"]'), 30); await go(t, '#today');
  ok(/背誦第 2 張/.test(txt(t, '#resume-note')), '丙切回 A 班：A 班進度還在');
  ok(userDoc(t, 'demo-s2').score === 80 && writes(t, 'demo-s2').length === 0 && writes(t, 'demo-s3').length === 0, '乙、丙沒有被寫入；甲的完成紀錄沒有跑到別人身上');
  await go(t, '#login'); await click($(t, '[data-login="demo-s1"]'), 30); await go(t, '#today');
  ok($(t, '#today-result') && userDoc(t, 'demo-s1').score === 180, '換回甲：仍是完成結果、積分不變');
  ok(jsErrors.length === 0, '到這裡沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));

  console.log('完成時存檔失敗');
  { await go(t, '#login'); await click($(t, '[data-login="demo-s2"]'), 30); await go(t, '#today'); await click($(t, '#go'));
    while ($(t, '#know')) await click($(t, '#know'));
    // P0 之後完成那一次寫入走 commitDailyTask（原子提交），模擬失敗改在這裡
    const n = t.app.ctx.state.todayPlan.words.length, real = t.app.ctx.adapter.commitDailyTask;
    let k = 0; while (/測驗/.test(title(t)) && k < n - 1) { await answer(t, true); k++; }
    t.app.ctx.adapter.commitDailyTask = () => Promise.reject(new Error('offline'));
    await answer(t, true); await sleep(20);
    ok($(t, '#save-failed') && userDoc(t, 'demo-s2').score === 80, '存檔失敗：顯示「成績還沒存起來」，積分沒變');
    t.app.ctx.adapter.commitDailyTask = real;
    await click($(t, '#retry'), 30);
    ok($(t, '#today-result') && userDoc(t, 'demo-s2').score === 80 + n * 10, `再存一次：完成，+${n * 10}（每題 10 分）`);
    ok(writes(t, 'demo-s2').length === 2, '乙也只寫 2 次（背完、完成）'); }

  console.log('語音播放途中換題');
  const appleW = byEn('apple'), basketW = byEn('basket');
  const { renderQuestion } = await import(pathToFileURL(path.join(ROOT, 'ui/questions.mjs')).href);
  const { postCue } = await import(pathToFileURL(path.join(ROOT, 'views/tools.mjs')).href);
  const ask = (v, w) => { const parts = v.app.ctx.frame.show({ title: '測試', i: 0, n: 2 }); renderQuestion({ ...parts, doc: v.d, word: w, pool: mods.seed.WORDS, batch: [], audio: v.app.ctx.audio, token: v.app.ctx.token, postCue: x => postCue(v.app.ctx, x), onRecord: () => {}, onNext: () => {} }, 'fill'); };
  { const v = await make({ delay: 400 });
    ask(v, appleW); await click($(v, '#game [data-speak]'), 10);
    ask(v, basketW); await sleep(600);
    ok([...v.d.querySelectorAll('#q .sb-chip')].every(b => b.disabled) && $(v, '#sb-ok').disabled && !$(v, '.audio-note') && /聽發音/.test(txt(v, '[data-speak]')), '上一題的語音播完：不會解鎖新題、不改新題畫面');
    await click($(v, '#game [data-speak]'), 500);
    ok([...v.d.querySelectorAll('#q #sb-pool .sb-chip')].every(b => !b.disabled), '新題自己的語音播完才解鎖');
    await click($(v, '#game [data-speak]'), 10); v.app.ctx.frame.close(); await sleep(500);
    ok(jsErrors.length === 0, '播放中關掉遊戲畫面：舊回呼不出錯');
    ask(v, appleW); await click($(v, '#game [data-speak]'), 450);
    for (const p of mods.syl.teachingSpellingBlocks('apple')) await click([...v.d.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p), 3);
    await click($(v, '#sb-ok')); await click($(v, '#game [data-speak]'), 450);
    ok([...v.d.querySelectorAll('#q .sb-chip')].every(b => b.disabled) && $(v, '#sb-ok') === null && $(v, '#g-next'), '答完再按重聽：積木保持鎖住，只有「下一題」');
    v.app.stop(); v.w.close(); }

  console.log('沒有英文語音');
  { const u = await make({ speech: false });
    await click($(u, '[data-login="demo-s1"]'), 30);   // P0：朗讀字要有登入的學生和班級才送得出去
    ask(u, appleW); await click($(u, '#game [data-speak]'), 30);
    ok([...u.d.querySelectorAll('#q .sb-chip')].every(b => b.disabled) && /不算錯/.test(txt(u, '#q')), '播放失敗：仍鎖住，提示不算錯、請老師朗讀');
    u.app.ctx.frame.close(); await go(u, '#home');
    await click($(u, '#tools-btn')); const tm = $(u, '#teacher-mode'); tm.checked = true; tm.dispatchEvent(new u.w.Event('change')); await sleep(10);
    // P0：學生的工具裡不再有「開老師端畫面」（學生帳號打不開），改說明老師要用自己的帳號開
    ok(!$(u, '#open-teacher') && /老師用自己的老師帳號登入/.test(txt(u, '#teacher-where')), '老師朗讀模式：工具說明要唸的字只在老師帳號的老師朗讀畫面');
    ask(u, appleW);
    ok(!/apple/.test(txt(u, '#game')) && /請聽老師唸/.test(txt(u, '#game')), '學生畫面看不到要唸的字');
    ok(JSON.parse(u.w.localStorage.getItem(mods.store.CUE_KEY)).word === 'apple', '要唸的字只送到老師端');
    await click($(u, '#game [data-speak]'), 20);
    ok([...u.d.querySelectorAll('#sb-pool .sb-chip')].every(b => !b.disabled), '老師唸完、學生按下後解鎖');
    u.app.ctx.frame.close(); await go(u, '#teacher');
    ok($(u, '#teacher-refused') && !/apple/.test(txt(u, '#view')), '學生自己打開 #teacher：拒絕，看不到要唸的字（P0）');
    await go(u, '#login'); await click($(u, '[data-staff="demo-t1"]'), 40); await go(u, '#teacher');
    ok(txt(u, '#cue-word') === 'apple' && /不要投影/.test(txt(u, '#view')), 'A 班老師 T1 的老師朗讀畫面顯示要唸的字，提醒不要投影');
    await click($(u, '#help-btn')); ok(/操作說明/.test(txt(u, '.modal')), '操作說明打得開'); await click($(u, '#hp-ok'));
    ok(!$(u, '.modal'), '操作說明關得掉');
    u.app.stop(); u.w.close(); }

  ok(jsErrors.length === 0, '整套流程沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`); process.exit(0);
})().catch(e => { console.error('✗ ' + (e && e.stack || e)); if (jsErrors.length) console.error(jsErrors.join('\n')); process.exit(1); });
