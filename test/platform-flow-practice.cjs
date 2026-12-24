// 新平台「課程練習」完整流程（jsdom）：選課本、單元、規則組、挑單字、先學單字；7 種練習、3 種遊戲、單元闖關（含魔王關）、考試；
// 練習中、闖關魔王關中、考試中重新整理接著做；考試存檔失敗再存（同一個考試 ID、只有一筆）；不加分、不改複習排程；
// 錯題紀錄／待訂正分開；換帳號、換班不混資料；鎖住的課本打不開；換遊戲後舊語音不解鎖新題；整套沒有 JavaScript 錯誤。
// jsdom 不在 repo 裡（CI 沒有），本機這樣跑：
//   NODE_PATH=/path/to/node_modules node test/platform-flow-practice.cjs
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
const jsErrors = [];
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let M;
const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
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
  t.app = M.app.createApp(w, { now: () => NOW });
  await t.app.start(); await sleep(10);
  return t;
}
const dump = t => { const o = {}; for (let i = 0; i < t.w.localStorage.length; i++) { const k = t.w.localStorage.key(i); o[k] = t.w.localStorage.getItem(k); } return o; };
const reload = async (t, opts = {}) => { const s = dump(t), h = t.w.location.hash; t.app.stop(); t.w.close(); const n = await make({ ...opts, store: s }); await go(n, h); return n; };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h) => { t.w.location.hash = h; await sleep(30); };
const $ = (t, s) => t.d.querySelector(s);
const $$ = (t, s) => [...t.d.querySelectorAll(s)];
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const J = (t, k, d = null) => { const v = t.w.localStorage.getItem(k); return v == null ? d : JSON.parse(v); };
const userDoc = (t, uid) => J(t, M.store.userDocKey(uid));
const writes = (t, uid) => J(t, M.store.writeLogKey(uid), []);
const plog = (t, uid, cid) => J(t, M.store.practiceLogKey(uid, cid), { mistakes: [], pending: {} });
const exams = (t, uid) => J(t, M.store.examsKey(uid), {});
const runSt = (t, uid, cid, slot) => J(t, M.store.courseRunKey(uid, cid, slot));
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const title = t => txt(t, '#sel-title');
const byZh = zh => M.seed.WORDS.find(w => w.zh === zh), byEn = en => M.seed.WORDS.find(w => w.en === en);
const change = async (t, el, v) => { if (typeof v === 'boolean') el.checked = v; else el.value = v; el.dispatchEvent(new t.w.Event('change', { bubbles: true })); await sleep(15); };
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };

// 有圖卡、中文還沒出現（看答案時才出現）的題目：畫面上沒有中文，從這一場的接續狀態查這一題的字（只有測試查）
const promptWord = (t, q) => { const b = q.querySelector('[data-prompt] b'); if (b) return byZh(b.textContent.trim());
  const { account, classInfo } = t.app.ctx.state; for (const s of ['exam', 'practice']) { const st = JSON.parse(t.w.localStorage.getItem(M.store.courseRunKey(account.id, classInfo.id, s)) || 'null'); if (st && st.qs && st.phase === 'q') return M.seed.WORDS.find(w => w.id === st.qs[st.ans.length][0]); } return null; };
// 書背：百宏自然拼讀第 1～n 段（P1-3）
const PH = n => Array.from({ length: n }, (_, i) => `課本 百宏自然拼讀 第 ${i + 1} 段`).join();
// 目前題目：哪一種題型、考哪個字
function current(t) {
  const q = $(t, '#q');
  if (q.querySelector('#sb-pool')) return { type: 'blocks', w: byZh(q.querySelector('.zh-line').textContent.trim()) };
  if (q.querySelector('#ty') && q.querySelector('[data-prompt]')) return { type: 'type', w: promptWord(t, q) };
  if (q.querySelector('#ty')) return { type: 'spell', w: byZh(q.querySelector('.prompt.zh').textContent.trim()) };
  if (q.querySelector('.tile.key')) return { type: 'hang', w: promptWord(t, q) };
  if (q.querySelector('.tile')) return { type: 'scramble', w: promptWord(t, q) };
  if (q.querySelector('.opt-zh')) return { type: 'listen', w: null };
  if (q.querySelector('.opt') && q.querySelector('[data-prompt]')) return { type: 'pic', w: promptWord(t, q) };
  if (q.querySelector('.opt')) return { type: 'mc', w: byEn(q.querySelector('.prompt').textContent.trim()) };
  throw Error('unknown question: ' + q.innerHTML.slice(0, 300));
}
async function answer(t, right, { next = true, exam = false } = {}) {
  const q = $(t, '#q'), c = current(t);
  const speak = async () => { const b = q.querySelector('[data-speak]'); await click(b, 40); };
  if (c.type === 'listen') { await speak(); c.w = byEn(t.spoken.at(-1)); }
  const pickOpt = async () => click([...q.querySelectorAll('.opt')].find(b => (b.dataset.v === c.w.id) === right));
  if (c.type === 'mc' || c.type === 'pic' || c.type === 'listen') await pickOpt();
  else if (c.type === 'spell' || c.type === 'type') { if (c.type === 'type') await speak(); q.querySelector('#ty').value = right ? c.w.en : c.w.en + 'x'; await click($(t, '#ty-ok')); }
  else if (c.type === 'blocks') {
    await speak();
    const parts = M.syl.teachingSpellingBlocks(c.w.en), order = right ? parts : parts.slice().reverse();
    for (const p of order) await click([...q.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p && !b.disabled), 3);
    await click($(t, '#sb-ok'));
  } else if (c.type === 'scramble') {
    const letters = right ? c.w.en.split('') : c.w.en.split('').reverse();
    for (const l of letters) await click([...q.querySelectorAll('.tile')].find(b => b.dataset.l === l && !b.disabled), 2);
    await click($(t, '#sc-ok'));
  } else if (c.type === 'hang') {
    const ls = right ? [...new Set(c.w.en)] : 'qjxzvykw'.split('').filter(l => !c.w.en.includes(l)).slice(0, 6);
    for (const l of ls) await click([...q.querySelectorAll('.tile.key')].find(b => b.dataset.l === l), 2);
  }
  const fb = q.querySelector('.feedback');
  if (exam) assert.ok(!/\bok\b|\bbad\b/.test(fb.className) && /已作答/.test(fb.textContent) && !q.querySelector('.opt.ok, .opt.bad, .spell-in.ok, .spell-in.no'), 'exam shows no answer ' + c.w.en);
  else assert.ok(fb.className.includes(right ? 'ok' : 'bad'), `feedback ${c.type} ${c.w.en}`);
  if (next) await click($(t, '#g-next'));
  return c;
}
async function playAll(t, key, n, wrongAt = -1) {
  await click($(t, `#sel-panel [data-game="${key}"]`));
  let k = 0;
  while (gameOn(t) && !$(t, '#course-result') && k < n + 2) { await answer(t, k !== wrongAt); k++; }
  return k;
}
// 選這本課本的哪些單字組（只留這些）
async function selectOnly(t, groups) {
  await click($(t, '#clear'));
  for (const g of groups) await change(t, $(t, `[data-grp="${g}"]`), true);
}

(async () => {
  M = { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'), syl: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'syllables.js')).href) };
  const today = '2026-12-23';
  let t = await make();
  await login(t, 'demo-s1');
  const u0 = JSON.stringify(userDoc(t, 'demo-s1'));

  console.log('選課本：書背、鎖住的課本');
  await go(t, '#course');
  ok($$(t, '#spines .spine').length === 10 && $$(t, '#spines .spine.locked').length === 2, 'A 班書背 10 本：分派的 3 本合成課本＋百宏自然拼讀 5 本，沒分派的 2 本鎖住');
  ok($$(t, '#spines .spine.locked').every(s => /主管未分派/.test(s.getAttribute('aria-label')) && s.tagName === 'BUTTON'), '鎖住的書背標「主管未分派給這班」，不是連結');
  await click($(t, '#spines .spine.locked'));
  ok(/主管還沒分派/.test(txt(t, '.toast')) && t.w.location.hash === '#course', '點鎖住的書背：只提示，不會打開');
  await go(t, '#course-cB1');
  ok($(t, '#course-locked') && !$(t, '#units') && t.app.ctx.state.words.every(w => ['cS', 'cA1', 'cA2', 'ph1', 'ph2', 'ph3', 'ph4', 'ph5'].includes(w.cid)), '直接開別班課本的網址：顯示沒分派，沒有載入別班的單字');

  console.log('選單元及發音規則組、挑單字');
  await go(t, '#course-cA1');
  ok($$(t, '.unit').length === 2 && /已選 1 課、5 個單字/.test(title(t)) && !$(t, '[data-lesson-link]'), 'A 課本 1：2 個單元，預設選 Unit 1 的 5 字（合成課本不接自然拼讀的堂次）');
  ok($$(t, '.unit .pics .pz').length >= 3 && !$$(t, '.unit .pics').some(p => /[🐱🎩]/u.test(p.textContent)), '單元卡片原本放圖的地方改放中文');
  await change(t, $(t, '[data-grp="u1:0"]'), false);
  ok(/3 個單字/.test(title(t)), '取消 -at 組（cat、hat），剩 3 字');
  await click($$(t, '.unit')[1]); ok(/已選 2 課、6 個單字/.test(title(t)), '點 Unit 2 卡片，加 3 字');
  await click($(t, '[data-unchip="u2"]')); ok(/已選 1 課、3 個單字/.test(title(t)), '點已選標籤取消 Unit 2');
  await change(t, $(t, '[data-grp="u1:0"]'), true);
  await click($(t, '#pick')); { const pk = $(t, '.modal'); pk.querySelector(`[data-w="${byEn('sun').id}"]`).checked = false; await click(pk.querySelector('#pk-ok')); }
  ok(/已選 1 課、4 個單字/.test(title(t)), '挑單字：取消 sun，剩 cat、hat、map、bag 4 字');
  ok($$(t, '#sel-panel [data-game^="p:"]').length === 7 && $$(t, '#sel-panel [data-game^="g:"]').length === 3 && $$(t, '#sel-panel [data-game="q:quest"]').length === 1, '練習 7 種、遊戲 3 種、單元闖關');
  ok(t.d.body.classList.contains('has-startbar') && /開始：中文卡/.test(txt(t, '#sb-go')), '底部開始列：開始：中文卡（cat、hat、map、bag 都沒有圖卡，圖卡練習改名中文卡）');
  await click($(t, '#sb-pick')); ok($$(t, '.modal [data-game]').length === 11, '換練習：直接列出 11 種'); await click($(t, '.modal [data-game="p:mc"]'));
  ok(gameOn(t) && txt(t, '.g-title') === '看英文選中文' && !$(t, '.modal'), '從換練習點「看英文選中文」直接開始');
  await click($(t, '#g-back')); ok(/開始：看英文選中文/.test(txt(t, '#sb-go')), '底部開始鈕記得上次選的練習');

  console.log('先學單字');
  await click($(t, '#learn'));
  // P1-5：「中文何時出現」只管有圖卡的字；cat 沒有圖，中文、例句直接顯示（有圖的字見 test/platform-flow-p1.cjs）
  ok(gameOn(t) && $(t, '#learn-card') && /cat/.test(txt(t, '#learn-card')) && !$(t, '#learn-zh') && /貓/.test(txt(t, '#learn-card')) && /The cat/.test(txt(t, '#learn-card')), '先學單字：字卡有英文、音節；沒有圖的字中文、例句直接顯示');
  for (let k = 0; k < 4; k++) await click($(t, '#learn-next'));
  ok(!gameOn(t) && $(t, '#sel-title'), '4 張看完回到課程頁');

  console.log('每種練習（cat、hat、map、bag）');
  let k = await playAll(t, 'p:pic', 4, 0);
  ok(k === 4 && /3 \/ 4/.test(txt(t, '#cr-score')) && $$(t, '#course-items li').length === 4, '看圖選字（看中文選英文）4 題，結果 3 / 4，列出每一題');
  const picWrong = $$(t, '#course-items li').find(li => /錯/.test(li.textContent)).dataset.word;
  let L = plog(t, 'demo-s1', 'demo-A');
  ok(L.mistakes.some(m => m.id === byEn(picWrong).id && m.from === '課程練習') && L.pending[byEn(picWrong).id], '答錯的字：記進錯題紀錄，也放進待訂正');
  await click($(t, '#fix'));
  ok(/錯題訂正/.test(txt(t, '.g-title')), '結果頁可以馬上錯題訂正');
  await answer(t, true); await sleep(30);
  L = plog(t, 'demo-s1', 'demo-A');
  ok(!gameOn(t) && !L.pending[byEn(picWrong).id] && L.mistakes.some(m => m.id === byEn(picWrong).id), '訂正對了：移出待訂正，錯題紀錄保留，回到課程頁');
  ok(JSON.stringify(userDoc(t, 'demo-s1')) === u0 && writes(t, 'demo-s1').length === 0, '練習和訂正：學生資料（積分、複習排程、每日進度、複習本）完全沒動');
  await click($(t, '#sel-panel [data-game="p:listen"]'));
  { const q = $(t, '#q'), sp = q.querySelector('[data-speak]');
    ok([...q.querySelectorAll('.opt')].every(b => b.disabled) && q.querySelector('.opt small'), '聽音選圖：選項是中文＋詞性卡，聽完才能選');
    await click(sp, 30); const w = byEn(t.spoken.at(-1));
    ok(!txt(t, '#q').includes(w.en), '聽音選圖：畫面上看不到要聽的字');
    await click([...q.querySelectorAll('.opt')].find(b => b.dataset.v === w.id)); await click(sp, 30);
    ok([...q.querySelectorAll('.opt')].every(b => b.disabled) && $$(t, '#g-next').length === 1, '答完再按播放：選項保持鎖住，只有一個「下一題」');
    await click($(t, '#g-back')); }
  for (const [key, name] of [['p:listen', '聽音選圖'], ['p:mc', '看英文選中文'], ['p:scramble', '字母重組'], ['p:type', '打字拼字'], ['p:blocks', '拼字積木（一拍的字改打字）'], ['g:hang', '猜字母']]) {
    k = await playAll(t, key, 4);
    ok(k === 4 && /4 \/ 4/.test(txt(t, '#cr-score')), `${name} 4 題全對`); await click($(t, '#menu'));
  }
  await click($(t, '#sel-panel [data-game="p:type"]'));
  ok(!!$(t, '#ty-ans') && $(t, '#ty').disabled, '打字拼字（練習）：有「看答案」，聽完才能打');
  await click($(t, '[data-speak]'), 30); await click($(t, '#ty-ans'));
  ok(/bad/.test($(t, '#q .feedback').className) && /答案/.test(txt(t, '#q .feedback')), '按看答案：這題算錯，顯示答案');
  await click($(t, '#g-back')); await click($(t, '[data-drop="practice"]'));
  await click($(t, '#sel-panel [data-game="p:card"]')); let c = 0;
  ok($(t, '#flash [data-prompt]') && /想一想/.test(txt(t, '#flash')), '圖卡：正面是中文＋詞性');
  while ($(t, '#g-next') && c < 20) { await click($(t, '#g-next')); c++; }
  ok(c === 8 && !gameOn(t) && $(t, '#sel-title'), '圖卡 4 張（看答案＋下一張），看完回課程頁');
  await click($(t, '#sel-panel [data-game="g:match"]'));
  for (let guard = 0; guard < 80 && !$(t, '.g-done'); guard++) {
    const free = $$(t, '.mcard').filter(x => !x.disabled); if (free.length < 2) break;
    await click(free[0], 5); await click(free[1 + (guard % (free.length - 1))], 5); await sleep(720);
  }
  ok(/全部配對完成/.test(txt(t, '.g-done')) && $$(t, '.mcard .mz').length === 4, '翻牌配對：中文卡和英文卡 4 對全部配完');
  await click($(t, '#g-next'));
  await click($(t, '#sel-panel [data-game="g:rain"]')); await click($(t, '#r-start'));
  for (let s = 0; s < 30 && !$(t, '#course-result'); s++) {
    for (const d of $$(t, '.rdrop')) { const inp = $(t, '#rin'); if (!inp) break; inp.value = byZh(d.textContent).en; inp.dispatchEvent(new t.w.Event('input')); await sleep(5); }
    await sleep(400);
  }
  ok(/4 \/ 4/.test(txt(t, '#cr-score')), '單字雨：中文卡落地前打出英文，4 / 4');
  await click($(t, '#menu'));
  ok(JSON.stringify(userDoc(t, 'demo-s1')) === u0 && writes(t, 'demo-s1').length === 0, '7 種練習、3 種遊戲都不加分、不改學生資料');

  console.log('兩拍的字用拼字積木');
  await selectOnly(t, ['u2:0']);
  await click($(t, '#sel-panel [data-game="p:blocks"]'));
  { const q = $(t, '#q'), w = byZh(q.querySelector('.zh-line').textContent.trim());
    ok([...q.querySelectorAll('#sb-pool .sb-chip')].every(b => b.disabled), '拼字積木：先聽整個單字，積木才能點');
    await click(q.querySelector('[data-speak]'), 30);
    ok([...q.querySelectorAll('#sb-pool .sb-chip')].map(b => b.textContent).sort().join() === M.syl.teachingSpellingBlocks(w.en).slice().sort().join(), `積木是唸音切法（${M.syl.teachingSpellingBlocks(w.en).join('-')}），和字卡一樣`);
    await click($(t, '#g-back')); }
  await click($(t, '[data-drop="practice"]'));
  k = await playAll(t, 'p:blocks', 3, 1); ok(k === 3 && /2 \/ 3/.test(txt(t, '#cr-score')), '拼字積木 3 個兩拍字，排錯 1 個');
  await click($(t, '#menu'));

  console.log('練習中重新整理');
  await selectOnly(t, ['u1:0', 'u1:1', 'u1:2']);
  await click($(t, '#sel-panel [data-game="p:type"]'));
  const seenType = [];
  seenType.push((await answer(t, true)).w.en, (await answer(t, false)).w.en, (await answer(t, true, { next: false })).w.en);
  t = await reload(t);
  ok(/第 4 \/ 4 題/.test(txt(t, '#resume-practice')) && /打字拼字/.test(txt(t, '#resume-practice')), '重新整理後：課程頁顯示「打字拼字」第 4 / 4 題接著做');
  await click($(t, '[data-resume="practice"]'));
  ok(txt(t, '.g-count') === '4 / 4' && !seenType.includes(current(t).w.en), '接著做：從第 4 題開始，答過的題不能重答');
  await answer(t, true);
  ok(/3 \/ 4/.test(txt(t, '#cr-score')) && $$(t, '#course-items li').length === 4, '結果 3 / 4（重新整理前答錯的那題還算錯）');
  t = await reload(t);
  ok(/已經做完/.test(txt(t, '#resume-practice')), '結果頁重新整理：還看得到結果');
  await click($(t, '[data-resume="practice"]')); ok(/3 \/ 4/.test(txt(t, '#cr-score')), '再打開結果還在');
  await click($(t, '#fix')); await answer(t, true, { next: false });
  t = await reload(t);
  ok(/錯題訂正中/.test(txt(t, '#resume-practice')), '訂正中重新整理：顯示錯題訂正中');
  await click($(t, '[data-resume="practice"]')); await sleep(20);
  ok(!gameOn(t) && !plog(t, 'demo-s1', 'demo-A').pending[byEn(seenType[1]).id], '訂正好的字重新整理後不再出現，待訂正已清掉');

  console.log('單元闖關（含魔王關、魔王關中重新整理）');
  await click($(t, '#all-on')); ok(/已選 2 課、8 個單字/.test(title(t)), '全選這冊 8 字');
  const pendBeforeQuest = JSON.stringify(plog(t, 'demo-s1', 'demo-A').pending);
  await click($(t, '#sel-panel [data-game="q:quest"]'));
  ok($(t, '#quest-map .gm-map') && $$(t, '#quest-map .gm-node').length === 3 && /不加積分/.test(txt(t, '#quest-map')), '闖關地圖：2 關＋終點，寫明不加積分、不改排程');
  await click($(t, '#quest-go'));
  const qWrong = [];
  for (let i = 0; i < 5; i++) { const r = await answer(t, ![1, 3].includes(i)); if ([1, 3].includes(i)) qWrong.push(r.w.en); }
  ok($(t, '#quest-map') && /第 1 關過關/.test(txt(t, '#quest-map')) && $(t, '.gm-node.done .gm-stars'), '第 1 關打完：回地圖，第 1 關有星星');
  await click($(t, '#quest-go'));
  for (let i = 0; i < 3; i++) { const r = await answer(t, i !== 0); if (i === 0) qWrong.push(r.w.en); }
  ok($(t, '#boss-intro') && /3 個字變成魔王/.test(txt(t, '#boss-intro')) && $(t, '.gm-boss'), '答錯 3 個字：變成魔王（血條）');
  await click($(t, '#boss-go'));
  const beaten = (await answer(t, true)).w.en;
  t = await reload(t);
  ok(/魔王關還剩 2 個字/.test(txt(t, '#resume-quest')), '魔王關中重新整理：顯示還剩 2 個字');
  await click($(t, '[data-resume="quest"]'));
  ok($(t, '.gm-boss') && /還剩 2 個錯字/.test(txt(t, '.gm-boss')), '接著打魔王：血條還剩 2');
  const bossSeen = [];
  const r1 = await answer(t, false); bossSeen.push(r1.w.en);
  for (let i = 0; i < 4 && !$(t, '#quest-result'); i++) bossSeen.push((await answer(t, true)).w.en);
  ok(!bossSeen.includes(beaten) && qWrong.filter(x => x !== beaten).every(x => bossSeen.includes(x)), '已經打倒的字不會再出現；答錯的字排到最後再考');
  ok($(t, '#quest-result') && /5 \/ 8/.test(txt(t, '#qr-score')) && $$(t, '#quest-items li').length === 8 && /不計入正式積分/.test(txt(t, '#quest-result')), '闖關結果：第一次答對 5 / 8，列出 8 題，不計入正式積分');
  L = plog(t, 'demo-s1', 'demo-A');
  ok(qWrong.every(en => L.mistakes.some(m => m.id === byEn(en).id && m.from === '單元闖關')) && JSON.stringify(L.pending) === pendBeforeQuest, '闖關答錯的字記進錯題紀錄；魔王關已訂正，不另外放進待訂正');
  await click($(t, '#menu'));
  ok(JSON.stringify(userDoc(t, 'demo-s1')) === u0 && writes(t, 'demo-s1').length === 0, '單元闖關不加分、不改複習排程和每日進度');

  console.log('考試（考到一半重新整理、存檔失敗再存）');
  await click($(t, '#all-on')); await click($(t, '[data-mode="考試"]'));
  ok(!$(t, '#sel-panel [data-game]') && txt(t, '#sb-go') === '開始考試' && !$(t, '#sb-pick'), '考試模式：不顯示練習清單，底部直接是「開始考試」');
  await click($(t, '#sb-go'));
  const ex0 = runSt(t, 'demo-s1', 'demo-A', 'exam');
  ok(/^demo-s1_[A-Za-z0-9]{16}$/.test(ex0.examId) && ex0.qs.length === 8, `開考就產生考試 ID（${ex0.examId}），8 題`);
  ok(/不顯示答案/.test(txt(t, '.g-chip')), '考試畫面標示不顯示答案');
  const exWrong = [];
  for (let i = 0; i < 4; i++) {
    ok(!$(t, '#ty-ans') && !$(t, '.gm-peek'), `考試第 ${i + 1} 題沒有看答案、沒有顯示單字`);
    const r = await answer(t, i !== 1, { exam: true, next: i < 3 }); if (i === 1) exWrong.push(r.w.id);
  }
  t = await reload(t);
  ok(/第 5 \/ 8 題/.test(txt(t, '#resume-exam')) && $(t, '#exam-submit') && !$(t, '[data-drop="exam"]'), '考到一半重新整理：顯示第 5 / 8 題，可以接著考或提前交卷，不能直接丟掉');
  await click($(t, '[data-resume="exam"]'));
  ok(txt(t, '.g-count') === '5 / 8' && runSt(t, 'demo-s1', 'demo-A', 'exam').examId === ex0.examId, '接著考：從第 5 題開始，同一個考試 ID');
  for (let i = 4; i < 7; i++) { const r = await answer(t, i !== 5, { exam: true }); if (i === 5) exWrong.push(r.w.id); }
  const realSave = t.app.ctx.adapter.saveExamRecord;
  t.app.ctx.adapter.saveExamRecord = () => Promise.reject(new Error('offline'));
  await answer(t, true, { exam: true }); await sleep(30);
  ok($(t, '#exam-save-failed') && Object.keys(exams(t, 'demo-s1')).length === 0, '交卷時存檔失敗：顯示還沒存起來，沒有紀錄');
  await click($(t, '#exam-retry'), 30);
  ok($(t, '#exam-save-failed'), '還是失敗：仍可再存');
  t = await reload(t);
  ok(/成績還沒存好/.test(txt(t, '#resume-exam')), '失敗後重新整理：顯示成績還沒存好');
  // 模擬「其實存好了，但回應沒回來」：先真的存進去，再丟錯
  { const real = t.app.ctx.adapter.saveExamRecord.bind(t.app.ctx.adapter); let n = 0;
    t.app.ctx.adapter.saveExamRecord = async (id, rec) => { n++; await real(id, rec); throw new Error('lost response'); };
    await click($(t, '[data-resume="exam"]'), 40);
    ok($(t, '#exam-save-failed') && Object.keys(exams(t, 'demo-s1')).length === 1 && n === 1, '存進去了但回應掉了：畫面說還沒存好');
    t.app.ctx.adapter.saveExamRecord = real;
    await click($(t, '#exam-retry'), 40); }
  const E = exams(t, 'demo-s1'), ids = Object.keys(E);
  ok(ids.length === 1 && ids[0] === ex0.examId, '再存一次：資料層說這個 ID 已經有了，就當作存好；全部只有一筆，ID 和開考時一樣');
  const rec = E[ids[0]];
  ok(Object.keys(rec).sort().join() === 'classId,completedAt,correct,courseId,range,studentId,total,wrongIds' && rec.studentId === 'demo-s1' && rec.classId === 'demo-A' && rec.courseId === 'cA1', '考試紀錄欄位剛好是 studentId、classId、courseId、range、total、correct、wrongIds、completedAt');
  ok(rec.total === 8 && rec.correct === 6 && rec.wrongIds.length === 2 && exWrong.every(id => rec.wrongIds.includes(id)) && typeof rec.completedAt === 'number' && rec.range.length <= 120 && /合成 A 課本 1/.test(rec.range), `第一次作答 6 / 8、答錯的 2 個字 ID、範圍「${rec.range}」、完成時間`);
  await assert.rejects(t.app.ctx.adapter.saveExamRecord(ex0.examId, { studentId: 'demo-s1', classId: 'demo-A', courseId: 'cA1', range: 'x', total: 8, correct: 8, wrongIds: [] }), e => e.code === 'already-exists'); pass++; console.log('  ✓ 同一個考試 ID 再寫一次：資料層拒絕（只能新增，不能改）');
  ok($(t, '#course-result') && /6 \/ 8/.test(txt(t, '#cr-score')) && $$(t, '#course-items li').length === 8 && /考試紀錄已經存好/.test(txt(t, '#course-result')), '考試結果頁：6 / 8，列出每一題');
  ok(JSON.stringify(userDoc(t, 'demo-s1')) === u0 && writes(t, 'demo-s1').length === 0, '考試不加分，不改積分、複習排程、每日進度、quiz_stats、複習本');
  await click($(t, '#fix')); await answer(t, true); await answer(t, true); await sleep(30);
  ok(Object.values(exams(t, 'demo-s1'))[0].correct === 6 && !exWrong.some(id => plog(t, 'demo-s1', 'demo-A').pending[id]), '考完訂正：移出待訂正，考試紀錄還是 6 / 8');
  await click($(t, '[data-mode="考試"]'));
  ok(/6 \/ 8/.test(txt(t, '#exam-list')), '考試模式看得到最近的考試');
  // 提前交卷：沒答的題算錯，一樣寫一筆
  await selectOnly(t, ['u1:0']); await click($(t, '#sb-go')); await answer(t, true, { exam: true }); await click($(t, '#g-back'));
  ok(/第 2 \/ 2 題/.test(txt(t, '#resume-exam')), '回選單：考試還沒交卷');
  await click($(t, '#sb-go'));
  ok(!gameOn(t) && $$(t, '.toast').some(x => /還沒交卷/.test(x.textContent)) && runSt(t, 'demo-s1', 'demo-A', 'exam').ans.length === 1, '還沒交卷不能再開一場新考試（不會把這場丟掉）');
  await click($(t, '#exam-submit'), 40);
  { const E2 = Object.values(exams(t, 'demo-s1')).find(r => r.total === 2);
    ok(Object.keys(exams(t, 'demo-s1')).length === 2 && /1 \/ 2/.test(txt(t, '#cr-score')) && E2 && E2.correct === 1 && E2.wrongIds.length === 1, '提前交卷：沒答的題算錯，寫第二筆考試紀錄（1 / 2）'); }
  await click($(t, '#menu')); await click($(t, '[data-mode="練習"]'));

  console.log('換帳號、換班：資料不混用');
  const aLog = plog(t, 'demo-s1', 'demo-A');
  await login(t, 'demo-s2'); await go(t, '#course');
  ok($$(t, '#spines .spine:not(.locked)').length === 6 && $$(t, '#spines .spine.locked').length === 4, '乙（B 班）：可以開 2 本合成課本＋拼讀第 1～4 段，A 班的 2 本、C 班的、拼讀第 5 段鎖住');
  ok(!$(t, '[id^="resume-"]') && /待訂正 0 個字/.test(txt(t, '#pending-card')) && /錯題紀錄 0 筆/.test(txt(t, '#pending-card')), '乙看不到甲的接續、錯題紀錄、待訂正');
  await go(t, '#course-cA1');
  ok($(t, '#course-locked') && onlyClassWords(t, ['cS', 'cB1', 'ph1', 'ph2', 'ph3', 'ph4']), '乙開 A 班課本的網址：打不開，也沒載入 A 班的字');
  await go(t, '#course-cB1'); await click($(t, '[data-mode="考試"]'));
  ok(!$(t, '#exam-list'), '乙看不到甲的考試紀錄');
  await click($(t, '[data-mode="練習"]'));
  await login(t, 'demo-s3'); await go(t, '#course');
  ok($$(t, '#spines .spine:not(.locked)').map(s => s.getAttribute('aria-label')).join() === '課本 合成共用課本,課本 合成 A 課本 1,課本 合成 A 課本 2,' + PH(5) && /合成 B 課本 1（主管未分派給這班）/.test($$(t, '#spines .spine.locked').map(s => s.getAttribute('aria-label')).join()), '丙在 A 班：A 班的課本可以開，B 班課本鎖住');
  await go(t, '#course-cA1'); await selectOnly(t, ['u1:1']);
  await playAll(t, 'p:mc', 1, 0); await click($(t, '#menu'));
  ok(/待訂正 1 個字/.test(txt(t, '#pending-card')), '丙在 A 班答錯 1 個字：A 班待訂正 1');
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-B"]'), 40); await go(t, '#course');
  ok($$(t, '#spines .spine:not(.locked)').map(s => s.getAttribute('aria-label')).join() === '課本 合成共用課本,課本 合成 B 課本 1,' + PH(4) && /待訂正 0 個字/.test(txt(t, '#pending-card')), '丙切到 B 班：B 班的課本，B 班的待訂正是 0（不混 A 班的）');
  await go(t, '#course-cA1'); ok($(t, '#course-locked'), '丙在 B 班開 A 班課本：打不開');
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-A"]'), 40); await go(t, '#course-cA1');
  ok(/待訂正 1 個字/.test(txt(t, '#pending-card')), '丙切回 A 班：A 班的待訂正還在');
  ok(JSON.stringify(plog(t, 'demo-s1', 'demo-A')) === JSON.stringify(aLog) && !t.w.localStorage.getItem(M.store.practiceLogKey('demo-s2', 'demo-B')), '甲的錯題紀錄沒被動到；乙沒有錯題紀錄');
  ok(Object.keys(exams(t, 'demo-s3')).length === 0 && Object.keys(exams(t, 'demo-s2')).length === 0, '考試紀錄只在甲身上');
  t.app.stop(); t.w.close();

  console.log('播放中換遊戲：舊語音不解鎖新題');
  { const v = await make({ delay: 400 }); await login(v, 'demo-s1'); await go(v, '#course-cA1');
    await click($(v, '#sel-panel [data-game="p:listen"]'));
    await click($(v, '#q [data-speak]'), 10);
    await click($(v, '#g-back')); await click($(v, '[data-drop="practice"]')); await click($(v, '#sel-panel [data-game="p:type"]'));
    await sleep(600);
    ok($(v, '#ty').disabled && $(v, '#ty-ok').disabled && !$(v, '.audio-note'), '聽音選圖的語音播完時已經換成打字拼字：新題保持鎖住、畫面沒被改');
    await click($(v, '#q [data-speak]'), 500);
    ok(!$(v, '#ty').disabled, '新題自己的語音播完才解鎖');
    await click($(v, '#q [data-speak]'), 10); v.app.ctx.frame.close(); await sleep(500);
    ok(jsErrors.length === 0, '播放中關掉遊戲畫面：舊回呼不出錯');
    v.app.stop(); v.w.close(); }

  ok(jsErrors.length === 0, '整套流程沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`); process.exit(0);
})().catch(e => { console.error('✗ ' + (e && e.stack || e)); if (jsErrors.length) console.error(jsErrors.join('\n')); process.exit(1); });
