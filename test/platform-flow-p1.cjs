// P1 修正（platform-6-p1，ChatGPT 獨立驗收）的回歸流程（jsdom）：
//   A：自然拼讀四個技能做完以後，真正重新整理（同一份 localStorage、同一個網址開新頁）還是同一個結果畫面；回這一堂再點進來也是；
//      只有按「再做一次」才開新的一輪；第二輪（就算全對）也不會改掉拼讀技能「第一次」的紀錄。
//   B：圖卡與「中文意思何時出現」。有圖卡的字照設定；沒有圖的字題名改成看中文選字、聽音選意思、中文卡，設定不列不適用的選項，
//      中文卡不說成圖（沒有 role="img"、沒有「圖」字眼）；有圖、沒圖混在一起時一題一題決定題名。
//   C：百宏自然拼讀 40 堂：每一堂都打得開（先學、練習、至少一個挑戰站，沒有的站寫原因）；每一種站在一堂真的做完；
//      用到字母音的站只算練習，只用整個字的站計分；陌生字救援（長字）作答前沒有答案。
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

// ── B ──
const change = async (t, el, v) => { el.value = v; el.dispatchEvent(new t.w.Event('change', { bubbles: true })); await sleep(15); };
const practice = t => JSON.parse(t.w.localStorage.getItem(M.store.courseRunKey('demo-s1', 'demo-A', 'practice')) || 'null');
const qWord = t => { const st = practice(t); return t.app.ctx.state.words.find(w => w.id === st.qs[st.ans.length][0]); };
const PIC = new Set(['peg', 'nest', 'desk', 'belt']);
const panel = t => txt(t, '#sel-panel');
const noPicWording = el => !/圖/.test(el.textContent) && !el.querySelector('[role="img"], svg, .pic-svg') && ![...el.querySelectorAll('*')].some(e => /圖/.test(e.getAttribute('aria-label') || ''));
async function pickUnits(t, ids) { await click($(t, '#clear')); for (const u of ids) await click($(t, `.unit[data-unit="${u}"]`)); }
async function answerOpt(t) { const w = qWord(t); if ($(t, '#q [data-speak]')) await click($(t, '#q [data-speak]'), 30); await click($$(t, '#q .opt').find(b => b.dataset.v === w.id), 20); return w; }
const leaveRun = async t => { await click($(t, '#g-back'), 30); t.app.ctx.courseRun.clear('practice'); };

async function partB(t) {
  console.log('B：這組字都沒有圖卡（共用課本 Unit 0：star、kite）');
  await go(t, '#course-cS', 60); await pickUnits(t, ['u0']);
  ok(!$(t, '#o-zh') && /沒有圖卡/.test(txt(t, '#o-zh-note')) && /中文一定顯示/.test(txt(t, '#o-zh-note')), '沒有圖：不列「中文何時出現」的選項，寫明為什麼');
  ok(/看中文選字/.test(panel(t)) && /聽音選意思/.test(panel(t)) && /中文卡/.test(panel(t)) && !/看圖選字|聽音選圖|看圖想/.test(panel(t)), '練習名稱：看中文選字、聽音選意思、中文卡（沒有「看圖選字」「聽音選圖」）');
  await click($(t, '#sel-panel [data-game="p:pic"]'), 30);
  ok(txt(t, '.g-title') === '看中文選字' && $(t, '#q [data-prompt="zh"]') && noPicWording($(t, '#q [data-prompt]')) && /看中文/.test(txt(t, '#q .qbox > .dim')), '題目：看中文選字，中文卡標「中文意思」，沒有圖、沒有 role="img"、沒有「圖」字眼');
  await leaveRun(t);
  await click($(t, '#sel-panel [data-game="p:listen"]'), 30);
  ok(txt(t, '.g-title') === '聽音選意思' && /選出中文意思/.test(txt(t, '#q .qbox > .dim')) && !$(t, '#q .opt svg') && $$(t, '#q .opt b').length >= 2, '聽音題：聽音選意思，選項是中文（沒有圖）');
  await leaveRun(t);
  await click($(t, '#sel-panel [data-game="p:card"]'), 30);
  ok(txt(t, '.g-title') === '中文卡' && $(t, '#flash[data-card="zh"]') && noPicWording($(t, '#flash [data-prompt]')) && /看中文想一想/.test(txt(t, '#flash')), '圖卡練習：沒有圖的字叫「中文卡」，看中文想單字');
  await leaveRun(t);

  console.log('B：都有圖卡（Unit 3：peg、nest、desk、belt）——中文何時出現照設定');
  await pickUnits(t, ['u3']);
  ok($(t, '#o-zh') && [...$(t, '#o-zh').options].map(o => o.value).join() === '看答案時才出現,一直顯示,不顯示' && /有圖卡的 4 個字/.test(txt(t, '#o-zh-note')), '有圖：列出三個選項');
  ok(/看圖選字/.test(panel(t)) && /聽音選圖/.test(panel(t)) && !/看中文選字/.test(panel(t)), '練習名稱：看圖選字、聽音選圖、圖卡');
  ok($(t, '#o-zh').value === '看答案時才出現', '預設：看答案時才出現');
  await click($(t, '#sel-panel [data-game="p:pic"]'), 30);
  { const w = qWord(t);
    ok(txt(t, '.g-title') === '看圖選字' && $(t, '#q [data-prompt="pic"] .pic-svg') && !t.d.querySelector('#q').innerHTML.includes(w.zh), '看答案時才出現：作答前只有圖，畫面（含 aria-label）沒有中文');
    await answerOpt(t);
    ok(txt(t, '#q [data-prompt]').includes(w.zh), '作答後：圖卡補上中文'); }
  await leaveRun(t);
  await change(t, $(t, '#o-zh'), '不顯示');
  await click($(t, '#sel-panel [data-game="p:pic"]'), 30);
  { const w = qWord(t); await answerOpt(t);
    ok(!t.d.querySelector('#q').innerHTML.includes(w.zh), '不顯示：作答後也沒有中文（答案只寫英文）'); }
  await leaveRun(t);
  await change(t, $(t, '#o-zh'), '一直顯示');
  await click($(t, '#sel-panel [data-game="p:listen"]'), 30);
  { const w = qWord(t);
    ok(txt(t, '.g-title') === '聽音選圖' && $$(t, '#q .opt.opt-picture').length === 4 && $$(t, '#q .opt .pic-svg').length === 4 && txt(t, '#q .opts').includes(w.zh), '一直顯示：聽音選圖，四個選項都是圖，中文也在'); }
  await leaveRun(t);
  await change(t, $(t, '#o-zh'), '看答案時才出現');
  await click($(t, '#sel-panel [data-game="p:listen"]'), 30);
  ok(!$(t, '#q .opt b') && $$(t, '#q .opt[aria-label^="圖 "]').length === 4, '看答案時才出現：聽音選圖的選項只有圖');
  await answerOpt(t);
  ok($$(t, '#q .opt b').length === 4, '作答後：每個選項補上中文');
  await leaveRun(t);
  await click($(t, '#learn'), 30);
  ok($(t, '#learn-card .pic-svg') && $(t, '#learn-zh'), '先學字卡（有圖）：看答案時才出現＝按「看中文意思」才出現');
  await click($(t, '#g-back'), 30);

  console.log('B：有圖、沒圖混在一起（Unit 0＋Unit 3）——一題一題決定');
  await pickUnits(t, ['u0', 'u3']);
  ok(/有圖卡的 4 個字照這個設定；沒有圖的 2 個字看中文作答/.test(txt(t, '#o-zh-note')) && /看圖／看中文選字/.test(panel(t)) && /聽音選圖／選意思/.test(panel(t)) && /圖卡／中文卡/.test(panel(t)), '設定只管有圖的字；列表寫兩個名稱');
  for (const key of ['p:pic', 'p:listen', 'p:card']) {
    await click($(t, `#sel-panel [data-game="${key}"]`), 30);
    const seen = new Set();
    for (let k = 0; k < 6 && gameOn(t) && !$(t, '#cr-score'); k++) {
      const w = qWord(t), pic = PIC.has(w.en), title = txt(t, '.g-title');
      const want = key === 'p:pic' ? (pic ? '看圖選字' : '看中文選字') : key === 'p:listen' ? (pic ? '聽音選圖' : '聽音選意思') : (pic ? '圖卡' : '中文卡');
      assert.equal(title, want, `${key} ${w.en}`);
      if (!pic) assert.ok(noPicWording($(t, key === 'p:listen' ? '#q .opts' : '#q [data-prompt]')), `${key} ${w.en}：中文卡沒有圖的字眼`);
      seen.add(title);
      if (key === 'p:card') { await click($(t, '#g-next')); await click($(t, '#g-next')); } else { await answerOpt(t); await click($(t, '#g-next'), 30); }
    }
    ok(seen.size === 2, `${key}：混在一起時每一題照那個字的題名（${[...seen].join('、')}）`);
    if (gameOn(t)) await click($(t, '#menu') || $(t, '#g-back'), 30);
    t.app.ctx.courseRun.clear('practice');
  }

  console.log('B：自然拼讀這一堂的練習名稱也照這一堂的字');
  await go(t, '#phonics-9', 60);
  ok(/看圖／看中文選字/.test(txt(t, '#ph-practice')) && /聽音選圖／選意思/.test(txt(t, '#ph-practice')), '第 9 堂（只有 fan 有圖）：練習寫兩個名稱');
  await go(t, '#phonics-16', 60);
  ok(/看中文選字/.test(txt(t, '#ph-practice')) && /聽音選意思/.test(txt(t, '#ph-practice')) && !/看圖|聽音選圖/.test(txt(t, '#ph-practice')), '第 16 堂（高頻字，都沒有圖）：看中文選字、聽音選意思');
}

// ── C：自然拼讀 40 堂（百宏課程的字表），每一種站至少在一堂真的做完 ──
const lessonData = n => M.ph.phonicsLesson(n);
const userDoc = (t, uid) => JSON.parse(t.w.localStorage.getItem(M.store.userDocKey(uid)));
const wordOf = (t, id) => t.app.ctx.state.words.find(w => w.id === id);
async function answerStation(t, n, sk) {
  const run = runOf(t, 'demo-s1', 'demo-A', n, sk), i = run.att.findIndex(a => !a.done), key = run.keys[i], D = lessonData(n).skills;
  const fb = () => $(t, '#q .feedback').className;
  const speak = async () => { const b = $(t, '#q [data-speak]'); if (b && sk !== 'cut') { await click(b, 5); assert.ok(await waitFor(() => unlocked(t)), `${sk} gate`); } };
  if (sk === 'name') { await speak(); await click($(t, `#q .opt[data-k="${run.opts[key].indexOf('sound')}"]`)); }
  else if (sk === 'listen') { await speak(); const g = D.listen.items.find(x => M.ph.phonicsWordId(x[0]) === key)[1]; await click($$(t, '#q .opt').find(b => b.dataset.v === g)); }
  else if (sk === 'sort') { await speak(); const en = wordOf(t, key.slice(2)).en, c = D.sort.cats.findIndex(([, ws]) => ws.includes(en)); await click($(t, `#q .opt[data-k="${c}"]`)); }
  else if (sk === 'syll') { if (!$$(t, '#q [data-beats]').some(x => !x.disabled)) await speak(); const w = wordOf(t, key.slice(2)); await click($(t, `#q [data-beats="${D.syll.find(x => x.en === w.en).spokenSyllables.length}"]`)); }
  else if (sk === 'cut') { const w = wordOf(t, key.slice(2)), parts = D.cut.find(x => x.en === w.en).ruleChunks; let at = 0; for (const p of parts.slice(0, -1)) { at += p.length; await click($(t, `#q [data-gap="${at}"]`), 2); } await click($(t, '#q [data-act=check]')); }
  else if (sk === 'dict') { await speak(); const w = wordOf(t, key.slice(2)); $(t, '#ph-dict').value = w.en; await click($(t, '#q [data-act=check]')); }
  else if (sk === 'swap') {
    await speak(); const ch = t.app.ctx.phonicsRun.lesson(n).extra.swap, j = +key.slice(1), from = ch[j - 1].en, to = ch[j].en, at = [...from].findIndex((c, x) => c !== to[x]);
    await click($$(t, '#q .car')[at]); await click($$(t, '#q .tile').find(b => b.dataset.l === to[at]));
  } else if (sk === 'blend' || sk === 'check') {
    await speak();
    const en = sk === 'blend' ? wordOf(t, key).en : t.app.ctx.phonicsRun.lesson(n).extra.rescue[+key.slice(1)].en;
    for (const l of en) await click($$(t, '#q .tile').find(b => b.dataset.l === l), 2);
    await click($(t, '#q [data-act=check]'));
  }
  assert.ok(/ok/.test(fb()), `${n} ${sk} ok`);
  await click($(t, '#g-next'), 30);
}
async function doStation(t, n, sk) {
  await go(t, `#phonics-${n}-${sk}`, 60);
  assert.ok(gameOn(t), `${n} ${sk} open`);
  const run = runOf(t, 'demo-s1', 'demo-A', n, sk);
  for (let k = run.att.findIndex(a => !a.done); k >= 0 && k < run.keys.length; k++) await answerStation(t, n, sk);
  await sleep(40);
}

async function partC(t) {
  console.log('C：40 堂每一堂都打得開，有先學、練習，挑戰的站照這一堂的目的（沒有的站寫原因）');
  const bad = [];
  for (let n = 1; n <= 40; n++) {
    await go(t, `#phonics-${n}`, 30);
    const D = lessonData(n), on = Object.keys(D.skills), shown = $$(t, '[data-st]').map(a => a.dataset.st);
    const offOk = Object.keys(D.off).filter(k => !(n > 8 && k === 'name')).every(k => $(t, `#ph-off [data-off="${k}"]`) && txt(t, `#ph-off [data-off="${k}"]`).length > 6);
    if (!$(t, '#ph-lesson') || $(t, '#ph-not-loaded') || !$(t, '[data-learn]') || $$(t, '#ph-practice [data-game]').length < 10 || shown.join() !== on.join() || !on.length || !offOk || !txt(t, '#ph-goal')) bad.push(n);
  }
  ok(!bad.length, '第 1～40 堂：都有字卡（先學）、練習 10 種、至少一個挑戰站；有的站和課程資料一樣，沒有的站都寫原因' + (bad.length ? '（壞的：' + bad.join() + '）' : ''));
  const kinds = new Set(M.ph.PHONICS_DATA.map(L => Object.keys(L.skills).sort().join()));
  ok(kinds.size >= 8, `不是每堂都一樣：${kinds.size} 種不同的站組合`);
  await go(t, '#phonics-1', 30);
  ok(!$(t, '[data-st="blend"]') && /第 1 段先認字母/.test(txt(t, '#ph-off [data-off="blend"]')), '第 1 堂沒有拼讀列車，寫原因：第 1 段先認字母和字母音');
  await go(t, '#phonics-35', 30);
  ok(!$(t, '[data-st="blend"]') && /拆音節/.test(txt(t, '#ph-off [data-off="blend"]')) && $(t, '[data-st="syll"]'), '第 35 堂（雙音節長字）沒有拼讀列車，寫原因；有拆音節');

  console.log('C：每一種站都在一堂真的做完');
  const cases = [[1, 'name'], [1, 'listen'], [25, 'listen'], [26, 'listen'], [17, 'blend'], [20, 'sort'], [18, 'sort'], [35, 'syll'], [35, 'cut'], [39, 'dict'], [33, 'check'], [22, 'swap']];
  for (const [n, sk] of cases) {
    const w0 = JSON.stringify(userDoc(t, 'demo-s1'));
    await doStation(t, n, sk);
    const scoredSkill = ['swap', 'sort', 'syll', 'cut', 'dict'].includes(sk), p = prog(t, 'demo-s1', 'demo-A')?.lessons?.[String(n)]?.[sk];
    ok($(t, '#ph-result') && (scoredSkill ? !!$(t, '#ph-first') && p && p.done && Object.values(p.first).every(Boolean) : !!$(t, '#ph-unscored-sum') && !p) && JSON.stringify(userDoc(t, 'demo-s1')) === w0,
      `第 ${n} 堂 ${sk}：做完${scoredSkill ? '，只用整個字，計分（拼讀技能記下）' : '，用到還沒確認的字母音／子音組合／母音拼法，只算練習、不記技能'}；不改學生資料`);
    await click($(t, '#menu'), 40);
  }
  await go(t, '#phonics-25-listen', 60); await click($(t, '#ph-again'), 40);
  ok(/開頭是哪一組音/.test(txt(t, '#q')) && $$(t, '#q .opt').every(b => b.textContent.length === 2), '第 25 堂字母音辨識：選開頭的子音組合（bl、cl…）');
  await go(t, '#phonics-26-listen', 60);
  ok($(t, '#ph-result'), '（第 26 堂做完的結果還在）');
  await go(t, '#phonics-18-sort', 60);
  await click($(t, '#ph-again'), 40);
  ok($(t, '#sort-word') && !$(t, '#q [data-speak]') && $$(t, '#q .opt').every(b => !b.disabled), '第 18 堂拼法分類（看字選唸法）：畫面有這個字，不用先聽');
  await go(t, '#phonics-20-sort', 60); await click($(t, '#ph-again'), 40);
  { const w = wordOf(t, runOf(t, 'demo-s1', 'demo-A', 20, 'sort').keys[0].slice(2));
    ok(!$(t, '#sort-word') && !$(t, '#q').textContent.includes(w.en) && $(t, '#q').textContent.includes(w.zh) && $$(t, '#q .opt').every(b => b.disabled), '第 20 堂拼法分類（聽字選拼法）：畫面沒有這個字的拼法、只有中文；聽完才可以選'); }
  await go(t, '#phonics-33-check', 60); await click($(t, '#ph-again'), 40);
  { const L = t.app.ctx.phonicsRun.lesson(33), run = runOf(t, 'demo-s1', 'demo-A', 33, 'check'), x = L.extra.rescue[+run.keys[0].slice(1)], g = $(t, '#game');
    const attrs = [...g.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.value)).join(' ');
    ok(x.en.length >= 6 && !g.innerHTML.includes(x.en) && !attrs.includes(x.en) && !JSON.stringify(run).includes(x.en) && $$(t, '#q .slot').length === x.en.length, `第 33 堂陌生字救援（長字 ${x.en.length} 個字母）：作答前畫面、aria-label、接續狀態都沒有拼法`); }
  await go(t, '#phonics-1-name', 60); await click($(t, '#ph-again'), 40);
  { const sp = t.spoken.length; await click($(t, '#q [data-speak]'), 5); await waitFor(() => unlocked(t));
    ok(t.spoken.slice(sp).every(x => /^[A-Z]$/.test(x)) && t.spoken.length === sp + 1 && /不計成績/.test(txt(t, '#ph-unscored')), '字母名還是字母音：瀏覽器語音只唸大寫的字母名，字母音走錄音清單（替代音），這一題不計成績'); }
  await click($(t, '#g-back'), 30);
  await go(t, '#phonics-35-syll', 60); await click($(t, '#ph-again'), 40);
  await click($(t, '#q [data-speak]'), 5); await waitFor(() => unlocked(t));
  await click($(t, '#q [data-beats="1"]'));
  ok(/bad/.test($(t, '#q .feedback').className) && runOf(t, 'demo-s1', 'demo-A', 35, 'syll').att[0].first === false, '拆音節（聽到幾拍）選錯：再試，第一次算錯');
  await answerStation(t, 35, 'syll');
  ok(runOf(t, 'demo-s1', 'demo-A', 35, 'syll').att[0].done && JSON.stringify(prog(t, 'demo-s1', 'demo-A').lessons['35'].syll.first).includes('true'), '再選對：這題完成；拼讀技能第一次的紀錄（上一輪全對）不變');
  await go(t, '#phonics-35-cut', 60); await click($(t, '#ph-again'), 40);
  await click($(t, '#q [data-gap="1"]'), 2); await click($(t, '#q [data-act=check]'));
  ok(/bad/.test($(t, '#q .feedback').className) && runOf(t, 'demo-s1', 'demo-A', 35, 'cut').att[0].first === false, '拼字切塊切錯：再試，第一次算錯');
  await sleep(700); await answerStation(t, 35, 'cut');
  ok(runOf(t, 'demo-s1', 'demo-A', 35, 'cut').att[0].done && JSON.stringify(prog(t, 'demo-s1', 'demo-A').lessons['35'].cut.first).includes('true'), '再切對：這題完成；拼讀技能第一次的紀錄（上一輪全對）不變');
  await go(t, '#phonics-39-dict', 60); await click($(t, '#ph-again'), 40);
  await click($(t, '#q [data-speak]'), 5); await waitFor(() => unlocked(t));
  $(t, '#ph-dict').value = 'zzz'; await click($(t, '#q [data-act=check]'));
  ok(/bad/.test($(t, '#q .feedback').className) && $(t, '#ph-dict').value === '' && !$(t, '#q').textContent.includes(wordOf(t, runOf(t, 'demo-s1', 'demo-A', 39, 'dict').keys[0].slice(2)).en), '聽寫打錯：清掉重打，不顯示答案');
  await click($(t, '#g-back'), 30);
}

(async () => {
  M = { app: await imp('app.mjs'), store: await imp('data/store.mjs'), ph: await imp('data/phonics-lessons.mjs') };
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

  await partB(t);
  await partC(t);

  ok(jsErrors.length === 0, '沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`);
  t.app.stop(); t.w.close();
  process.exit(0);
})().catch(e => { console.error(e); console.error(jsErrors); process.exit(1); });
