// 自然拼讀（第 3 批）的完整流程（jsdom）：40 堂路線、先學→練習→挑戰、四個拼讀技能都有答錯、技能做到一半重新整理接著做、
// 陌生字救援答完以前畫面上沒有答案、還沒確認的字母音不計分（也不用瀏覽器語音唸字母音）、同一個字在三個入口資料一樣、
// 換帳號／換班拼讀技能不混用、換站時舊的聲音回呼不會解鎖新題、整套沒有 JavaScript 錯誤。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-phonics.cjs        （需要 jsdom）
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
const jsErrors = [], ALL_SPOKEN = [];   // 每一頁（含重新整理後的新頁）用瀏覽器語音唸過的東西
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
let M;

// 重新整理：同一份 localStorage、同一個網址（含 #）開新頁，舊頁關掉——和瀏覽器的重新整理一樣停在原本的站
// 測計分用的「已確認」假錄音（只在這個測試裡；正式清單是空的）
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const FAKE_VERIFIED = [...LETTERS].map(l => ({ id: 'aeiou'.includes(l) ? `letter-${l}-short` : `letter-${l}`, kind: 'letter', src: `test://${l}.mp3`, license: '測試用', verified: true }));

async function make({ store = null, recordings = [], hash = '' } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => jsErrors.push('jsdom: ' + (e.detail && e.detail.stack || e.message)));
  vc.on('error', (...a) => jsErrors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, { url: 'https://vm.test/platform/' + hash, pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, t = { dom, w, d: w.document, spoken: [], tones: 0, files: [] };
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = () => { throw Error('network used'); }; w.XMLHttpRequest = function () { throw Error('network used'); };
  if (store) for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
  w.SpeechSynthesisUtterance = function (x) { this.text = x; };
  w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); ALL_SPOKEN.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
  // 替代音（短提示音）和錄音檔都換成假的：記下播了什麼
  w.AudioContext = class { constructor() { this.destination = {}; } createOscillator() { t.tones++; return { frequency: {}, connect() {}, start() {}, stop() {} }; } createGain() { return { gain: {}, connect() {} }; } close() {} };
  w.Audio = function (src) { const ls = {}; this.addEventListener = (k, f) => { ls[k] = f; }; this.play = () => { t.files.push(src); w.setTimeout(() => ls.ended && ls.ended(), 5); return Promise.resolve(); }; };
  t.app = M.app.createApp(w, { now: () => NOW, recordings, audioOptions: { toneMs: 5 } });
  await t.app.start(); await sleep(10);
  return t;
}
const dump = t => { const o = {}; for (let i = 0; i < t.w.localStorage.length; i++) { const k = t.w.localStorage.key(i); o[k] = t.w.localStorage.getItem(k); } return o; };
const reload = async (t, opts = {}) => { const s = dump(t), hash = t.w.location.hash; t.app.stop(); t.w.close(); return make({ ...opts, store: s, hash }); };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h, ms = 30) => { t.w.location.hash = h; await sleep(ms); };
const $ = (t, s) => t.d.querySelector(s);
const $$ = (t, s) => [...t.d.querySelectorAll(s)];
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const userDoc = (t, uid) => JSON.parse(t.w.localStorage.getItem(M.store.userDocKey(uid)));
const writes = (t, uid) => JSON.parse(t.w.localStorage.getItem(M.store.writeLogKey(uid)) || '[]');
const runOf = (t, uid, cid, n, sk) => JSON.parse(t.w.localStorage.getItem(M.store.phonicsRunKey(uid, cid, n, sk)) || 'null');
const prog = (t, uid, cid) => JSON.parse(t.w.localStorage.getItem(M.store.skillKey(uid, cid)) || 'null');
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };
const waitFor = async (cond, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await sleep(10); } return false; };
const byEn = en => M.seed.WORDS.find(w => w.en === en);
const unlocked = t => $$(t, '#q [data-answer]').length > 0 && $$(t, '#q [data-answer]').every(b => !b.disabled);
async function listen(t) { await click($(t, '#q [data-speak]'), 5); assert.ok(await waitFor(() => unlocked(t)), 'audio gate did not open'); }

// 現在這一題的答案（測試從合成資料查；畫面上不能有）
function target(t, uid, cid, n, sk) {
  const run = runOf(t, uid, cid, n, sk), k = run.keys[run.att.findIndex(a => !a.done)], L = M.seed.PHONICS_LESSONS[n];
  if (sk === 'swap') { const i = +k.slice(1); return { from: L.swap[i - 1].en, to: L.swap[i].en }; }
  if (sk === 'check') return { en: L.rescue[+k.slice(1)].en, zh: L.rescue[+k.slice(1)].zh };
  return { en: M.seed.WORDS.find(w => w.id === k).en };
}
async function spell(t, letters) {
  for (const l of letters) await click($$(t, '#q .tile').find(b => b.dataset.l === l), 2);
  await click($(t, '#q [data-act=check]'));
}
// 作答一題：right=false 先答錯一次再答對
async function play(t, uid, cid, n, sk, { right = true, next = true } = {}) {
  const x = target(t, uid, cid, n, sk);
  await listen(t);
  const fb = () => $(t, '#q .feedback').className;
  if (sk === 'listen') {
    const a = x.en[0];
    if (!right) { await click($$(t, '#q .opt').find(b => b.dataset.v !== a)); assert.ok(/bad/.test(fb()), 'listen miss'); }
    await click($$(t, '#q .opt').find(b => b.dataset.v === a));
  } else if (sk === 'swap') {
    const j = [...x.from].findIndex((c, i) => c !== x.to[i]);
    await click($$(t, '#q .car')[j]);
    if (!right) { await click($$(t, '#q .tile').find(b => b.dataset.l !== x.to[j] && b.dataset.l !== x.from[j])); assert.ok(/bad/.test(fb()), 'swap miss'); }
    await click($$(t, '#q .tile').find(b => b.dataset.l === x.to[j]));
  } else {
    if (!right) { await spell(t, [...x.en].reverse()); assert.ok(/bad/.test(fb()), sk + ' miss'); await sleep(20); }
    await spell(t, [...x.en]);
  }
  assert.ok(/ok/.test(fb()), `${sk} ${x.en || x.to} ok`);
  if (next) await click($(t, '#g-next'), 30);
  return x;
}

(async () => {
  M = { ph: await imp('data/phonics-lessons.mjs'), app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'), pics: await imp('data/pictures.mjs'), sel: await imp('features/course-select.mjs') };
  let t = await make();
  await login(t, 'demo-s1');
  const u0 = JSON.stringify(userDoc(t, 'demo-s1')), w0 = writes(t, 'demo-s1').length;

  console.log('40 堂路線');
  await go(t, '#phonics');
  ok($$(t, '#spines .spine').length === 5 && /第 2 段 短母音 CVC/.test(txt(t, '#ph-seg-title')) && $$(t, '#ph-lessons .lesson').length === 8, '書背 5 段，預設第 2 段（第 9～16 堂）8 堂');
  const loaded = $$(t, '#ph-lessons .lesson:not(.locked)').map(a => +a.dataset.lesson);
  ok(loaded.join() === '9,10,11,12,13,14,15,16', 'A 班：第 2 段 8 堂都有字（百宏自然拼讀的字表，P1-3）');
  await go(t, '#phonics-seg1');
  ok(/第 1 段 字母大小寫與常見發音/.test(txt(t, '#ph-seg-title')) && /A B C D/.test(txt(t, '#ph-lessons')) && !$(t, '#ph-lessons .lesson.locked'), '第 1 段：第 1～8 堂（堂名照百宏自然拼讀），都有字');
  await go(t, '#phonics-seg5');
  ok($$(t, '#ph-lessons .lesson:not(.locked)').length === 8, '甲在 A 班：第 5 段也有（只分派給 A 班）');

  console.log('第 9 堂：同一批單字 ID');
  await go(t, '#phonics-9');
  const L9 = t.app.ctx.phonicsRun.lesson(9), DECK9 = M.ph.phonicsLesson(9).deck;
  ok(L9.set.course.id === 'ph2' && L9.set.unit.id === 'L9' && L9.words.every(w => t.app.ctx.state.words.includes(w)) && L9.set.ids.join() === DECK9.map(M.ph.phonicsWordId).join(), '第 9 堂的字＝百宏自然拼讀 第 2 段「第 9 堂」的同一批單字 ID、同一筆資料');
  ok(L9.words.map(w => w.en).join() === DECK9.join() && txt(t, '#ph-words').trim() === DECK9.join(' '), `字卡是這一堂的必教字（${DECK9.join(' ')}）`);
  ok(/第 9 堂 短 a」/.test(txt(t, '#ph-same')) && /額外練習/.test(txt(t, '#ph-same')) && txt(t, '#ph-goal').length > 10, '這一堂寫明目標、和課程練習哪個單元是同一批字、還有額外練習的字');
  ok(/只能練習/.test(txt(t, '[data-status="listen"]')) && /只能練習/.test(txt(t, '[data-status="blend"]')) && /只能練習/.test(txt(t, '[data-status="check"]')) && !/只能練習/.test(txt(t, '[data-status="swap"]')) && !/只能練習/.test(txt(t, '[data-status="dict"]')), '字母音還沒確認：字母音辨識、拼讀列車、陌生字救援標「只能練習」；換音列車、聽寫只用整個字，可以計分');
  ok(!$(t, '[data-st="name"]') && /拼法分類/.test(txt(t, '#ph-off')) && /拆音節/.test(txt(t, '#ph-off')), '這一堂沒有的站寫原因（拼法分類、拆音節）');

  console.log('① 先學單字、② 練習（課程練習同一套）');
  await click($(t, '[data-learn]'));
  ok(gameOn(t) && /cat/.test(txt(t, '#learn-card')) && /先學單字/.test(txt(t, '.g-title')), '先學：用課程練習的字卡');
  for (let k = 0; k < DECK9.length; k++) await click($(t, '#learn-next'));
  ok(!gameOn(t) && t.w.location.hash === '#phonics-9', '字卡看完回這一堂');
  await click($(t, '#ph-practice [data-game="p:mc"]'));
  ok(gameOn(t) && /看英文選中文/.test(txt(t, '.g-title')) && /第 9 堂/.test(txt(t, '.g-chip')), '練習：課程練習的「看英文選中文」，用這一堂的字');
  { const q = $(t, '#q'), st = JSON.parse(t.w.localStorage.getItem(M.store.courseRunKey('demo-s1', 'demo-A', 'practice'))); await click([...q.querySelectorAll('.opt')].find(b => b.dataset.v === st.qs[0][0])); }
  await click($(t, '#g-back'));
  ok(t.w.location.hash === '#phonics-9' && $(t, '#ph-resume-practice'), '練習到一半回選單：回這一堂，顯示「接著做」');
  await click($(t, '#ph-resume-go'));
  ok(gameOn(t) && new RegExp(`2 / ${DECK9.length}`).test(txt(t, '.g-count')), '接著做第 2 題');
  t.app.ctx.courseRun.clear('practice'); await click($(t, '#g-back'));
  await click($(t, '#ph-to-course'), 40);
  ok(t.w.location.hash === '#course-ph2' && new RegExp(`已選 1 課、${DECK9.length} 個單字`).test(txt(t, '#sel-title')), '「到課程練習」：開百宏自然拼讀 第 2 段，第 9 堂的字已選好');
  await click($$(t, '.unit')[1]);
  ok(/已選 2 課/.test(txt(t, '#sel-title')), '（再加選第 10 堂）');
  await click($(t, '[data-lesson-link="9"]'), 40);
  ok(t.w.location.hash === '#phonics-9' && $(t, '#ph-lesson'), '課程單元的「＝自然拼讀第 9 堂」可以跳到那一堂');
  await go(t, '#course-ph2');
  ok(/已選 2 課/.test(txt(t, '#sel-title')), '點「＝自然拼讀第 9 堂」不會改到單元勾選');

  console.log('③ 換音列車（可以計分）：答錯、做到一半重新整理接著做');
  await go(t, '#phonics-9-swap');
  ok(gameOn(t) && /換音列車/.test(txt(t, '.g-title')) && !$(t, '#ph-unscored') && $$(t, '#q [data-answer]').every(b => b.disabled), '換音列車：沒有「不計成績」提示；聽完新的字才可以點');
  const sp0 = t.spoken.length;
  await play(t, 'demo-s1', 'demo-A', 9, 'swap', { right: false });
  ok(t.spoken.slice(sp0).includes('hat'), '聽新的字用瀏覽器語音唸整個字（hat）');
  ok((() => { const a = runOf(t, 'demo-s1', 'demo-A', 9, 'swap').att[0]; return a.first === false && a.tries === 2 && a.scored === true && a.done; })(), '第 1 題先錯再對：第一次算錯、試了 2 次、計分');
  await play(t, 'demo-s1', 'demo-A', 9, 'swap', { next: false });
  t = await reload(t); await sleep(40);
  ok(gameOn(t) && /換音列車/.test(txt(t, '.g-title')) && /3 \/ 4/.test(txt(t, '.g-count')), '重新整理：直接回到換音列車第 3 題（答過的題不能重答）');
  ok(/had/.test(txt(t, '#q .dim')) && runOf(t, 'demo-s1', 'demo-A', 9, 'swap').att[0].first === false, '列車接著是 had（百宏課程第 9 堂換字梯）；第 1 題「第一次算錯」沒有被改掉');
  await play(t, 'demo-s1', 'demo-A', 9, 'swap'); await play(t, 'demo-s1', 'demo-A', 9, 'swap'); await sleep(30);
  ok($(t, '#ph-result') && /第一次就答對 3 \/ 4/.test(txt(t, '#ph-first')) && /拼讀技能已記下/.test(txt(t, '#ph-saved')), '換音列車完成：第一次就答對 3 / 4，拼讀技能已記下');
  { const s = prog(t, 'demo-s1', 'demo-A').lessons['9'].swap;
    ok(JSON.stringify(s.first) === JSON.stringify({ s1: false, s2: true, s3: true, s4: true }) && s.retries.s1 === 1 && s.done && s.runs === 1, '拼讀技能：每題第一次的結果、再試次數分開記'); }
  await click($(t, '#menu'), 40);
  ok(/完成・第一次就答對 3 \/ 4/.test(txt(t, '[data-status="swap"]')) && /1 \/ 5 項/.test(txt(t, '#ph-skills')) && runOf(t, 'demo-s1', 'demo-A', 9, 'swap').phase === 'result', '回這一堂：換音列車完成 ✓，技能 1 / 4，做完的結果留著（P1：只有「再做一次」才清掉）');
  await go(t, '#phonics-9-swap'); ok($(t, '#ph-result'), '再點換音列車：還是結果畫面'); await click($(t, '#ph-again'), 40);
  await play(t, 'demo-s1', 'demo-A', 9, 'swap', { right: false });
  for (let k = 0; k < 3; k++) await play(t, 'demo-s1', 'demo-A', 9, 'swap');
  await sleep(30); await click($(t, '#menu'), 40);
  { const s = prog(t, 'demo-s1', 'demo-A').lessons['9'].swap;
    ok(s.first.s1 === false && s.runs === 2 && s.retries.s1 === 2, '再做一次：第一次的結果不變，再試次數累加'); }

  console.log('③ 字母音辨識（字母音還沒確認，不計分）');
  await go(t, '#phonics-9-listen');
  ok(txt(t, '#ph-unscored') === '這個音還沒確認，不計成績', '字母音辨識：顯示「這個音還沒確認，不計成績」');
  { const sp = t.spoken.length, tn = t.tones; await click($(t, '#q [data-snd="0"]'), 30);
    ok(t.tones === tn + 1 && t.spoken.length === sp, '聽選項的字母音：播替代音（提示音），不用瀏覽器語音唸字母'); }
  await play(t, 'demo-s1', 'demo-A', 9, 'listen', { right: false });
  for (let k = 0; k < 3; k++) await play(t, 'demo-s1', 'demo-A', 9, 'listen');
  await sleep(30);
  ok($(t, '#ph-result') && /4 題用到還沒確認的字母音/.test(txt(t, '#ph-unscored-sum')) && /拼讀技能沒有記錄/.test(txt(t, '#ph-saved')) && !$(t, '#ph-first'), '做完：4 題都只算練習，拼讀技能沒有記錄');
  ok(!prog(t, 'demo-s1', 'demo-A').lessons['9'].listen && runOf(t, 'demo-s1', 'demo-A', 9, 'listen').att.every(a => a.scored === false), '不計分的題目沒有寫進拼讀技能');
  await click($(t, '#menu'), 40);

  console.log('③ 拼讀列車：換站時舊的聲音不會解鎖新題');
  await go(t, '#phonics-9-blend');
  ok(/只能練習|不計成績/.test(txt(t, '#ph-unscored')) && $$(t, '#q .car.empty').length === 3, '拼讀列車：3 節空車廂，不計成績');
  await click($(t, '#q [data-speak]'), 5);
  await go(t, '#phonics-9-swap', 5);
  ok(gameOn(t) && /換音列車/.test(txt(t, '.g-title')), '播字母音途中換到換音列車');
  await sleep(500);
  ok($$(t, '#q [data-answer]').every(b => b.disabled) && !$(t, '#q .audio-note'), '舊的字母音播完也不會解鎖換音列車的題目、不出錯');
  await go(t, '#phonics-9-blend');
  { const sp = t.spoken.length, tn = t.tones; await listen(t);
    ok(t.tones >= tn + 3 && t.spoken.slice(sp).join() === 'cat', '拼讀列車：先一節一節播字母音（替代音 3 個），再用語音唸整個字'); }
  await click($(t, '#g-back')); await go(t, '#phonics-9-blend');
  await play(t, 'demo-s1', 'demo-A', 9, 'blend', { right: false });
  ok(runOf(t, 'demo-s1', 'demo-A', 9, 'blend').att[0].scored === false, '拼讀列車答錯再對：記在接續裡，但不計分');
  t = await reload(t); await sleep(40);
  ok(/拼讀列車/.test(txt(t, '.g-title')) && /2 \/ 4/.test(txt(t, '.g-count')), '拼讀列車做到一半重新整理：接著第 2 題');
  for (let k = 0; k < 3; k++) await play(t, 'demo-s1', 'demo-A', 9, 'blend');
  await sleep(30);
  ok($(t, '#ph-result') && !prog(t, 'demo-s1', 'demo-A').lessons['9'].blend, '拼讀列車做完：不計分，不記技能');
  await click($(t, '#menu'), 40);

  console.log('③ 陌生字救援：答完以前沒有答案');
  await go(t, '#phonics-9-check');
  const L = M.seed.PHONICS_LESSONS[9];
  for (let k = 0; k < 4; k++) {
    const x = target(t, 'demo-s1', 'demo-A', 9, 'check'), g = $(t, '#game');
    const attrs = [...g.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.value)).join(' ');
    const leak = [x.en, x.zh].filter(Boolean).some(s => g.innerHTML.includes(s) || attrs.includes(s)) || g.querySelector('svg, img, [data-say]') || L.rescue.some(r => t.d.body.innerHTML.includes('>' + r.en + '<'));
    ok(!leak && !$(t, '#view').innerHTML.includes(x.en) && !JSON.stringify(runOf(t, 'demo-s1', 'demo-A', 9, 'check')).includes(x.en), `救援第 ${k + 1} 題作答前：畫面、aria-label、接續狀態都沒有拼法、中文、圖、唸字按鈕`);
    const sp = t.spoken.length;
    await listen(t);
    ok(t.spoken.length === sp && $$(t, '#q .slot').length === x.en.length, `救援第 ${k + 1} 題：只播一個一個的字母音，沒有唸整個字`);
    if (k === 0) {
      await spell(t, [...x.en].reverse()); await sleep(20);
      ok(!$(t, '#ph-reveal') && !$(t, '#game').innerHTML.includes(x.zh), '答錯一次：還沒有「看答案」，也沒有洩漏答案');
      await spell(t, [...x.en].reverse()); await sleep(20);
      ok($(t, '#ph-reveal'), '答錯兩次：出現「看答案（這題算沒過）」');
      await click($(t, '#ph-reveal'));
      ok(new RegExp(x.en).test(txt(t, '#q .feedback')) && txt(t, '#q .feedback').includes(x.zh) && $(t, '#q .feedback svg, #q .feedback .pic-svg') === null && t.spoken.includes(x.en), '看答案：這時才顯示拼法、中文、唸整個字');
      await click($(t, '#g-next'), 30);
    } else {
      await spell(t, [...x.en]);
      ok(txt(t, '#q .feedback').includes(x.en) && txt(t, '#q .feedback').includes(x.zh), `救援第 ${k + 1} 題答對：才顯示 ${x.en} ${x.zh}`);
      await click($(t, '#g-next'), 30);
    }
  }
  ok($(t, '#ph-result') && !prog(t, 'demo-s1', 'demo-A').lessons['9'].check, '救援做完：字母音還沒確認，不計分、不記技能');
  await click($(t, '#menu'), 40);
  ok(JSON.stringify(userDoc(t, 'demo-s1')) === u0 && writes(t, 'demo-s1').length === w0, '自然拼讀沒有改到學生資料：積分、複習排程、每日任務、quiz_stats、複習本都一樣，沒有寫入');

  console.log('有「已確認」的錄音才計分（測試用假錄音）');
  { let v = await make({ recordings: FAKE_VERIFIED });
    ok(v.app.ctx.audio.canScore('letter-d') && !t.app.ctx.audio.canScore('letter-d') && !t.app.ctx.audio.canScore('letter-a-short'), 'canScore：只有 verified 的真人錄音可以；替代音、沒錄的音都不行');
    await login(v, 'demo-s1'); await go(v, '#phonics-9');
    ok(!/只能練習/.test(txt(v, '[data-status="check"]')), '錄音都確認了：陌生字救援可以計分');
    await go(v, '#phonics-9-check');
    ok(!$(v, '#ph-unscored'), '沒有「不計成績」提示');
    const f0 = v.files.length; await play(v, 'demo-s1', 'demo-A', 9, 'check', { right: false });
    ok(v.files.length >= f0 + 3 && v.files.every(f => /^test:\/\/[a-z]\.mp3$/.test(f)), '播的是錄音清單裡的檔案，一個音一個檔');
    v = await reload(v, { recordings: FAKE_VERIFIED }); await sleep(40);
    ok(/陌生字救援/.test(txt(v, '.g-title')) && /2 \/ 4/.test(txt(v, '.g-count')), '救援做到一半重新整理：接著第 2 題');
    for (let k = 0; k < 3; k++) await play(v, 'demo-s1', 'demo-A', 9, 'check');
    await sleep(30);
    const c = prog(v, 'demo-s1', 'demo-A').lessons['9'].check;
    ok(/第一次就答對 3 \/ 4/.test(txt(v, '#ph-first')) && JSON.stringify(c.first) === JSON.stringify({ r0: false, r1: true, r2: true, r3: true }), '救援計分：第一次就答對 3 / 4，另外記在陌生字救援');
    await click($(v, '#menu'), 40);
    ok(/陌生字救援第一次就答對 3 \/ 4/.test(txt(v, '#ph-rescue-first')), '這一堂顯示陌生字救援第一次的結果（練習觀察）');
    v.app.stop(); v.w.close(); }

  console.log('同一個字在今日任務、課程練習、自然拼讀資料一樣（有圖卡的 fan，第 9 堂的字）');
  await login(t, 'demo-s2');
  const fan = t.app.ctx.state.words.find(w => w.id === M.ph.phonicsWordId('fan')), FAN = (() => { const r = t.d.createElement('span'); r.innerHTML = M.pics.pictureOf('fan'); return r.innerHTML; })();
  ok(fan && fan.cid === 'ph2' && fan.unit === 'L9', 'fan 是百宏自然拼讀 第 2 段第 9 堂的字（一個 ID）');
  await go(t, '#today'); await click($(t, '#go'), 30);
  { let seen = null;
    for (let k = 0; k < 12 && gameOn(t); k++) { if (/fan/.test(txt(t, '#flash .en'))) { seen = $(t, '#flash'); break; } await click($(t, '#know'), 10); }
    ok(seen && seen.querySelector('.pic-svg').innerHTML === FAN && seen.textContent.includes(fan.zh), `今日任務背誦卡：fan 的自繪圖、中文 ${fan.zh}`); }
  await click($(t, '#g-back'));
  await go(t, '#course-ph2');
  ok($(t, '[data-lesson-link="9"]') && $$(t, '.unit .pics .pic-svg').length >= 1, '課程練習：百宏自然拼讀 第 2 段的「第 9 堂」單元（＝自然拼讀第 9 堂），單元卡片放圖');
  await click($(t, '#clear'));
  { const g = $$(t, '.unit[data-unit="L9"] [data-grp]').find(i => /fan/.test(i.closest('label').textContent)); g.checked = true; g.dispatchEvent(new t.w.Event('change', { bubbles: true })); await sleep(20); }
  await click($(t, '#sel-panel [data-game="p:card"]'));
  { let card = null;
    // 預設「看答案時才出現」：有圖的字先只看圖，翻面才出現中文
    for (let k = 0; k < 8 && gameOn(t); k++) { if ($(t, '#flash .pic-svg')?.innerHTML === FAN) { card = $(t, '#flash'); break; } await click($(t, '#g-next')); await click($(t, '#g-next')); }
    ok(card && !txt(t, '#flash').includes(fan.zh) && txt(t, '.g-title') === '圖卡', '課程練習圖卡：同一張圖，中文還沒出現（看答案時才出現）');
    await click($(t, '#g-next'));
    ok($(t, '#flash .pic-svg').innerHTML === FAN && txt(t, '#flash').includes(fan.zh) && /fan/.test(txt(t, '#flash .en')), '翻面：同一個中文、英文 fan'); }
  t.app.ctx.courseRun.clear('practice'); await click($(t, '#g-back'));
  await go(t, '#phonics-9'); await click($(t, '[data-learn]'));
  for (let k = 0; k < 10 && !/fan/.test(txt(t, '#learn-card .en')); k++) await click($(t, '#learn-next'));
  ok($(t, '#learn-card .pic-svg').innerHTML === FAN && t.app.ctx.phonicsRun.lesson(9).words.includes(fan), '自然拼讀第 9 堂字卡：同一個單字 ID、同一筆資料、同一張圖');
  await click($(t, '#g-back'));

  console.log('換帳號、換班：拼讀技能不混用');
  await go(t, '#phonics-seg5');
  ok($$(t, '#ph-lessons .lesson.locked').length === 8 && $$(t, '#ph-lessons .lesson.locked').every(a => /第 5 段.*還沒分派給這班/.test(a.textContent)) && !/技能 [1-9]/.test(txt(t, '#ph-lessons')), '乙（B 班）：第 5 段（只分派給 A 班）8 堂都打不開，寫明還沒分派');
  await go(t, '#phonics-33');
  ok($(t, '#ph-not-loaded') && /還沒分派/.test(txt(t, '#ph-not-loaded')) && onlyClassWords(t, ['cS', 'cB1', 'ph1', 'ph2', 'ph3', 'ph4']) && !t.app.ctx.state.words.some(w => w.cid === 'cA1'), '乙開第 33 堂：寫明還沒分派給這班（看不到第 5 段、A 班課本的字；家在第 5 段、被第 1～4 段單元引用的字除外）');
  await go(t, '#phonics-33-dict');
  ok(!gameOn(t) && !runOf(t, 'demo-s2', 'demo-B', 33, 'dict'), '乙直接開第 33 堂聽寫的網址：打不開');
  await assert.rejects(t.app.ctx.adapter.getSkillProgress('demo-s2', 'demo-A'), /not in this class/); pass++; console.log('  ✓ 資料層：B 班學生讀 A 班的拼讀技能被拒絕');
  ok(!prog(t, 'demo-s2', 'demo-B'), '乙沒有拼讀技能紀錄（看不到甲的）');
  await login(t, 'demo-s3');
  await go(t, '#phonics-9');
  ok(/0 \/ 5 項/.test(txt(t, '#ph-skills')) && !/完成/.test(txt(t, '[data-status="swap"]')), '丙在 A 班：第 9 堂技能 0 / 5（甲的紀錄不會出現在丙身上）');
  await go(t, '#phonics-10-swap');
  await play(t, 'demo-s3', 'demo-A', 10, 'swap'); await play(t, 'demo-s3', 'demo-A', 10, 'swap', { next: false });
  await click($(t, '#g-back'));
  await go(t, '#phonics-10-swap');
  ok(/3 \/ 4/.test(txt(t, '.g-count')), '丙回到 A 班第 10 堂換音列車：接著第 3 題');
  for (let k = 0; k < 2; k++) await play(t, 'demo-s3', 'demo-A', 10, 'swap');
  await sleep(30); await click($(t, '#menu'), 40);
  ok(prog(t, 'demo-s3', 'demo-A').lessons['10'].swap.done && /1 \/ 5 項/.test(txt(t, '#ph-skills')), '丙在 A 班做完第 10 堂換音列車');
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-B"]'), 40);
  await go(t, '#phonics-10');
  ok(/0 \/ 5 項/.test(txt(t, '#ph-skills')) && !prog(t, 'demo-s3', 'demo-B'), '丙切到 B 班：同一堂（同一本拼讀課本）技能是 B 班自己的，0 / 5');
  await go(t, '#phonics-10-swap');
  ok(/1 \/ 4/.test(txt(t, '.g-count')) && runOf(t, 'demo-s3', 'demo-B', 10, 'swap').att.every(a => a.tries === 0), 'B 班的換音列車從第 1 題開始（不接 A 班的接續）');
  await click($(t, '#g-back'));
  ok(JSON.stringify(prog(t, 'demo-s1', 'demo-A').lessons['9'].swap.first) === JSON.stringify({ s1: false, s2: true, s3: true, s4: true }), '甲的拼讀技能沒被動到');

  console.log('老師朗讀模式：字母音由老師唸，不計分；救援的拼法只到老師端');
  await login(t, 'demo-s1');
  t.app.ctx.audio.teacher = true;
  await go(t, '#phonics-10-check');
  ok(/老師朗讀的字母音只能練習/.test(txt(t, '#ph-unscored')) && !$(t, '#game').innerHTML.includes(target(t, 'demo-s1', 'demo-A', 10, 'check').en), '老師朗讀：救援顯示「不計成績」，學生畫面沒有拼法');
  await click($(t, '#q [data-speak]'));
  ok(unlocked(t) && JSON.parse(t.w.localStorage.getItem(M.store.CUE_KEY)).word.includes('不要唸整個字'), '老師唸完開始作答；老師端看到「一個音一個音唸」');
  t.app.ctx.audio.teacher = false; await click($(t, '#g-back'));

  console.log('沒有 JavaScript 錯誤');
  ok(ALL_SPOKEN.length > 10 && ALL_SPOKEN.every(x => /^[a-z]{2,}$/i.test(x) || /\s/.test(x)), '瀏覽器語音只唸過整個字，從來沒有唸單獨的字母（字母音只走錄音清單）');
  ok(jsErrors.length === 0, '整套流程沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`);
  t.app.stop(); t.w.close();
  process.exit(0);
})().catch(e => { console.error(e); console.error(jsErrors); process.exit(1); });
