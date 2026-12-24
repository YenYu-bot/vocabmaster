// P1 修正（platform-6-p1，ChatGPT 獨立驗收）的回歸流程（jsdom）：
//   A：自然拼讀四個技能做完以後，真正重新整理（同一份 localStorage、同一個網址開新頁）還是同一個結果畫面；回這一堂再點進來也是；
//      只有按「再做一次」才開新的一輪；第二輪（就算全對）也不會改掉拼讀技能「第一次」的紀錄。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-p1.cjs        （需要 jsdom）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'platform');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const NOW = Date.parse('2026-12-23T04:00:00Z');
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('  ✓ ' + m); };
const jsErrors = [];
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
let M;

async function make({ store = null, hash = '' } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => jsErrors.push('jsdom: ' + (e.detail && e.detail.stack || e.message)));
  vc.on('error', (...a) => jsErrors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, { url: 'https://vm.test/platform/' + hash, pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, t = { dom, w, d: w.document, spoken: [] };
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = () => { throw Error('network used'); };
  if (store) for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
  w.SpeechSynthesisUtterance = function (x) { this.text = x; };
  w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
  w.AudioContext = class { constructor() { this.destination = {}; } createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {} }; } createGain() { return { gain: {}, connect() {} }; } close() {} };
  t.app = M.app.createApp(w, { now: () => NOW, audioOptions: { toneMs: 5 } });
  await t.app.start(); await sleep(10);
  return t;
}
const dump = t => { const o = {}; for (let i = 0; i < t.w.localStorage.length; i++) { const k = t.w.localStorage.key(i); o[k] = t.w.localStorage.getItem(k); } return o; };
// 重新整理：同一份 localStorage、同一個網址（含 #）開新頁，舊頁關掉
const reload = async t => { const s = dump(t), hash = t.w.location.hash; t.app.stop(); t.w.close(); const n = await make({ store: s, hash }); await sleep(60); return n; };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h, ms = 40) => { t.w.location.hash = h; await sleep(ms); };
const $ = (t, s) => t.d.querySelector(s);
const $$ = (t, s) => [...t.d.querySelectorAll(s)];
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const runOf = (t, uid, cid, n, sk) => JSON.parse(t.w.localStorage.getItem(M.store.phonicsRunKey(uid, cid, n, sk)) || 'null');
const prog = (t, uid, cid) => JSON.parse(t.w.localStorage.getItem(M.store.skillKey(uid, cid)) || 'null');
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };
const waitFor = async (cond, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await sleep(10); } return false; };
const unlocked = t => $$(t, '#q [data-answer]').length > 0 && $$(t, '#q [data-answer]').every(b => !b.disabled);
async function listen(t) { await click($(t, '#q [data-speak]'), 5); assert.ok(await waitFor(() => unlocked(t)), 'audio gate did not open'); }

// 這一題的答案：從這一堂的資料查（只有測試查；畫面上不能有）
function target(t, uid, cid, n, sk) {
  const run = runOf(t, uid, cid, n, sk), k = run.keys[run.att.findIndex(a => !a.done)], L = t.app.ctx.phonicsRun.lesson(n);
  if (sk === 'swap') { const i = +k.slice(1); return { from: L.extra.swap[i - 1].en, to: L.extra.swap[i].en }; }
  if (sk === 'check') return { en: L.extra.rescue[+k.slice(1)].en };
  return { en: t.app.ctx.state.words.find(w => w.id === k).en };
}
async function spell(t, letters) { for (const l of letters) await click($$(t, '#q .tile').find(b => b.dataset.l === l), 2); await click($(t, '#q [data-act=check]')); }
async function play(t, uid, cid, n, sk, { right = true } = {}) {
  const x = target(t, uid, cid, n, sk);
  await listen(t);
  const fb = () => $(t, '#q .feedback').className;
  if (sk === 'listen') {
    if (!right) await click($$(t, '#q .opt').find(b => b.dataset.v !== x.en[0]));
    await click($$(t, '#q .opt').find(b => b.dataset.v === x.en[0]));
  } else if (sk === 'swap') {
    const j = [...x.from].findIndex((c, i) => c !== x.to[i]);
    await click($$(t, '#q .car')[j]);
    if (!right) await click($$(t, '#q .tile').find(b => b.dataset.l !== x.to[j] && b.dataset.l !== x.from[j]));
    await click($$(t, '#q .tile').find(b => b.dataset.l === x.to[j]));
  } else {
    if (!right) { await spell(t, [...x.en].reverse()); await sleep(20); }
    await spell(t, [...x.en]);
  }
  assert.ok(/ok/.test(fb()), `${sk} ok`);
  await click($(t, '#g-next'), 30);
}
async function finishStation(t, n, sk, firstWrong = false) {
  const run = runOf(t, 'demo-s1', 'demo-A', n, sk);
  for (let k = run.att.findIndex(a => !a.done); k < run.keys.length; k++) await play(t, 'demo-s1', 'demo-A', n, sk, { right: !(firstWrong && k === 0) });
  await sleep(40);
}

(async () => {
  M = { app: await imp('app.mjs'), store: await imp('data/store.mjs') };
  let t = await make();
  await login(t, 'demo-s1');

  console.log('A：換音列車做完 4/4，重新整理還是結果畫面（驗收找到的問題）');
  await go(t, '#phonics-9-swap');
  await finishStation(t, 9, 'swap', true);
  ok($(t, '#ph-result') && /第一次就答對 3 \/ 4/.test(txt(t, '#ph-first')), '第 9 堂換音列車做完（第 1 題先錯）：結果畫面');
  t = await reload(t);
  ok(gameOn(t) && $(t, '#ph-result') && /第一次就答對 3 \/ 4/.test(txt(t, '#ph-first')) && !$(t, '#q #ph'), '真正重新整理：還是同一個結果畫面，沒有回到第 1 題');
  ok(runOf(t, 'demo-s1', 'demo-A', 9, 'swap')?.phase === 'result', '做完的那一輪還在本機');
  t = await reload(t);
  ok($(t, '#ph-result'), '再重新整理一次：還是結果畫面');
  await click($(t, '#menu'), 50);
  ok(!gameOn(t) && /完成・第一次就答對 3 \/ 4/.test(txt(t, '[data-status="swap"]')) && /再做一次/.test(txt(t, '[data-status="swap"]')), '回這一堂：換音列車「完成」，寫明點一下看結果或再做一次');
  t = await reload(t);
  await click($(t, '[data-st="swap"]'), 60);
  ok($(t, '#ph-result') && /第一次就答對 3 \/ 4/.test(txt(t, '#ph-first')), '這一堂重新整理後再點換音列車：還是結果畫面（不會開新的一輪）');

  console.log('A：只有「再做一次」開新的一輪；第一次的紀錄不會被更好的第二輪蓋掉');
  const first0 = JSON.stringify(prog(t, 'demo-s1', 'demo-A').lessons['9'].swap.first);
  await click($(t, '#ph-again'), 60);
  ok(gameOn(t) && /1 \/ 4/.test(txt(t, '.g-count')) && runOf(t, 'demo-s1', 'demo-A', 9, 'swap').att.every(a => a.tries === 0), '按「再做一次」：從第 1 題開始的新一輪');
  await finishStation(t, 9, 'swap');
  ok(/這一輪第一次就答對 4 \/ 4/.test(txt(t, '#ph-first')) && /第一次做這一站.*3 \/ 4.*不會改/.test(txt(t, '#ph-record')), '第二輪全對：畫面寫這一輪 4 / 4，拼讀技能紀錄仍是第一次的 3 / 4');
  { const s = prog(t, 'demo-s1', 'demo-A').lessons['9'].swap; ok(JSON.stringify(s.first) === first0 && s.runs === 2, '拼讀技能 first 一個字都沒變，runs＝2'); }
  t = await reload(t);
  ok($(t, '#ph-result') && /這一輪第一次就答對 4 \/ 4/.test(txt(t, '#ph-first')), '第二輪做完重新整理：第二輪的結果畫面');

  console.log('A：另外三個技能也一樣（做完 → 重新整理 → 還是結果）');
  for (const sk of ['listen', 'blend', 'check']) {
    await go(t, `#phonics-9-${sk}`, 60);
    await finishStation(t, 9, sk);
    ok($(t, '#ph-result'), `${sk}：做完是結果畫面`);
    t = await reload(t);
    ok($(t, '#ph-result') && !$(t, '#q #ph'), `${sk}：重新整理還是結果畫面`);
    await click($(t, '#menu'), 50);
    ok(/再做一次/.test(txt(t, `[data-status="${sk}"]`)), `${sk}：回這一堂寫明「點一下看結果或再做一次」`);
  }

  ok(jsErrors.length === 0, '沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`);
  t.app.stop(); t.w.close();
  process.exit(0);
})().catch(e => { console.error(e); console.error(jsErrors); process.exit(1); });
