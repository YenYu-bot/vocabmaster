// P0 回歸測試（jsdom）：ChatGPT 獨立驗收找到的兩個阻擋上線的問題。
//   P0-1 跨分頁、跨班學習紀錄覆寫：雙班學生丙開兩個分頁，起始 200 分，A 班完成 +70、B 班完成 +50，應為 320 分且兩班完成紀錄都在。
//        另外：同班雙分頁、存檔失敗重試、存檔中重新整理、複習本併發，都不能重複加分或遺失 SRS、錯字、學習紀錄。
//   P0-2 考試答案外洩：考試中學生開老師朗讀、按播放，再進 #teacher 就看得到答案。
//        各條路（工具開關、直接打 #teacher、第二個分頁、換帳號、重新整理、讀共用儲存）都不能看到考試答案；語音失敗要明確提示、不能無聲解鎖。
// 兩個分頁＝兩個 jsdom 視窗共用同一份 localStorage（同一個瀏覽器、同一個網址）。
// jsdom 不在 repo 裡（CI 沒有），本機這樣跑：
//   NODE_PATH=/path/to/node_modules node test/platform-flow-p0.cjs
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'platform');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const NOW = Date.parse('2026-12-23T04:00:00Z');
let pass = 0, fail = 0;
const failures = [];
// 這個檔案要能「先看到失敗」：每一項都記下來，最後一起報，不在第一個失敗就停
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; failures.push(m); console.log('  ✗ ' + m); } };
let jsErrors = [];
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let M;
async function load() {
  const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
  M = { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'),
    daily: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'daily-task.js')).href),
    syl: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'syllables.js')).href) };
}

// 一份「同一個瀏覽器」的儲存：每個分頁拿到自己的 Storage 介面，背後是同一份資料；
// 像真的瀏覽器一樣，一個分頁寫入時，其他分頁收到 storage 事件。failNext 可以讓某個 key 的下一次寫入失敗（模擬存不進去）。
function sharedStorage() {
  const m = new Map(), wins = new Set();
  const area = { failNext: null, dump: () => Object.fromEntries(m), getItem: k => (m.has(String(k)) ? m.get(String(k)) : null) };
  const notify = (from, key, oldValue, newValue) => wins.forEach(w => {
    if (w === from) return;
    try { const e = new w.Event('storage'); Object.assign(e, { key, oldValue, newValue }); w.setTimeout(() => w.dispatchEvent(e), 0); } catch {}
  });
  area.forWindow = w => {
    wins.add(w);
    return {
      getItem: area.getItem,
      setItem(k, v) { k = String(k); v = String(v); if (area.failNext && area.failNext(k)) { area.failNext = null; throw new Error('QuotaExceededError (simulated)'); } const o = area.getItem(k); m.set(k, v); notify(w, k, o, v); },
      removeItem(k) { k = String(k); const o = area.getItem(k); m.delete(k); notify(w, k, o, null); },
      key: i => [...m.keys()][i] ?? null,
      clear: () => m.clear(),
      get length() { return m.size; },
    };
  };
  area.forget = w => wins.delete(w);
  return area;
}
const fakeSpeech = (w, t, mode) => {
  w.SpeechSynthesisUtterance = function (x) { this.text = x; };
  w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {},
    speak(u) { t.spoken.push(u.text); w.setTimeout(() => (mode === 'fail' ? u.onerror && u.onerror({ error: 'synthesis-failed' }) : u.onend && u.onend()), 5); } };
};
// 開一個分頁（storage 給了就共用；沒給就自己一份）
async function tab({ storage = sharedStorage(), speech = 'ok' } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => jsErrors.push('jsdom: ' + (e.detail && e.detail.stack || e.message)));
  vc.on('error', (...a) => jsErrors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, { url: 'https://vm.test/platform/', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, t = { dom, w, d: w.document, spoken: [], storage };
  const ls = storage.forWindow(w);
  Object.defineProperty(w, 'localStorage', { configurable: true, get: () => ls });
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = () => { throw Error('network used'); }; w.XMLHttpRequest = function () { throw Error('network used'); };
  if (speech) fakeSpeech(w, t, speech);
  t.app = M.app.createApp(w, { now: () => NOW });
  await t.app.start(); await sleep(15);
  return t;
}
const close = t => { t.storage.forget(t.w); t.app.stop(); t.w.close(); };
// 真正的重新整理：同一份儲存開新頁
const reload = async (t, opts = {}) => { const h = t.w.location.hash; close(t); const n = await tab({ storage: t.storage, ...opts }); if (h) await go(n, h); return n; };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h) => { t.w.location.hash = h; await sleep(40); };
const $ = (t, s) => t.d.querySelector(s);
const $$ = (t, s) => [...t.d.querySelectorAll(s)];
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const J = (s, k, d = null) => { const v = s.getItem(k); return v == null ? d : JSON.parse(v); };
const userDoc = (s, uid) => J(s, M.store.userDocKey(uid));
const writes = (s, uid) => J(s, M.store.writeLogKey(uid), []);
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const title = t => txt(t, '.g-title');
const byZh = zh => M.seed.WORDS.find(w => w.zh === zh), byEn = en => M.seed.WORDS.find(w => w.en === en), byId = id => M.seed.WORDS.find(w => w.id === id);
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };
const loginStaff = async (t, id) => { await go(t, '#login'); await click($(t, `[data-staff="${id}"]`), 40); };
const toClass = async (t, cid) => { await go(t, '#home'); await click($(t, `#class-switch [data-class="${cid}"]`), 40); };
const change = async (t, el, v) => { el.checked = v; el.dispatchEvent(new t.w.Event('change', { bubbles: true })); await sleep(15); };

// 今日任務的題目（選意思、拼字、拼字積木）
// 有圖卡、中文還沒出現（看答案時才出現）的題目：畫面上沒有中文，從這一場的接續狀態查這一題的字（只有測試查）
const promptWord = (t, q) => { const b = q.querySelector('[data-prompt] b'); if (b) return byZh(b.textContent.trim());
  const { account, classInfo } = t.app.ctx.state; for (const s of ['exam', 'practice']) { const st = JSON.parse(t.w.localStorage.getItem(M.store.courseRunKey(account.id, classInfo.id, s)) || 'null'); if (st && st.qs && st.phase === 'q') return M.seed.WORDS.find(w => w.id === st.qs[st.ans.length][0]); } return null; };
function current(t) {
  const q = $(t, '#q');
  if (q.querySelector('#sb-pool')) return { type: 'blocks', w: byZh(q.querySelector('.zh-line').textContent.trim()) };
  if (q.querySelector('#ty') && q.querySelector('[data-prompt]')) return { type: 'type', w: promptWord(t, q) };
  if (q.querySelector('#ty')) return { type: 'spell', w: byZh(q.querySelector('.prompt.zh').textContent.trim()) };
  if (q.querySelector('.opt-zh')) return { type: 'listen', w: null };
  if (q.querySelector('.opt') && q.querySelector('[data-prompt]')) return { type: 'pic', w: promptWord(t, q) };
  if (q.querySelector('.opt')) return { type: 'mc', w: byEn(q.querySelector('.prompt').textContent.trim()) };
  throw Error('unknown question: ' + q.innerHTML.slice(0, 200));
}
async function answer(t, right, { next = true } = {}) {
  const q = $(t, '#q'), c = current(t);
  const speak = async () => click(q.querySelector('[data-speak]'), 30);
  if (c.type === 'listen') { await speak(); c.w = byEn(t.spoken.at(-1)); }
  if (c.type === 'mc' || c.type === 'pic' || c.type === 'listen') await click([...q.querySelectorAll('.opt')].find(b => (b.dataset.v === c.w.id) === right));
  else if (c.type === 'spell' || c.type === 'type') { if (c.type === 'type') await speak(); q.querySelector('#ty').value = right ? c.w.en : c.w.en + 'x'; await click($(t, '#ty-ok')); }
  else {
    await speak();
    const parts = M.syl.teachingSpellingBlocks(c.w.en), order = right ? parts : parts.slice().reverse();
    for (const p of order) await click([...q.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p && !b.disabled), 3);
    await click($(t, '#sb-ok'));
  }
  if (next) await click($(t, '#g-next'), 25);
  return c;
}
// 今日任務分段做：背完、測驗（wrong＝第幾題答錯）、訂正全對
async function study(t) {
  await go(t, '#today'); await click($(t, '#go'), 25);
  let n = 0; while ($(t, '#know') && n < 40) { await click($(t, '#know')); n++; }
  await sleep(20);
}
async function quiz(t, wrong = [], { stopBeforeLast = false } = {}) {
  let i = 0;
  while (gameOn(t) && /測驗/.test(title(t)) && i < 40) {
    const last = txt(t, '.g-count').split('/').map(s => +s.trim());
    if (stopBeforeLast && last[0] === last[1]) return i;
    await answer(t, !wrong.includes(i)); i++;
  }
  await sleep(40);
  return i;
}
async function fix(t) {
  if ($(t, '#fix-card')) await click($(t, '#go'), 25);
  let i = 0; while (gameOn(t) && /訂正/.test(title(t)) && i < 40) { await answer(t, true); i++; }
  await sleep(60);
}
// 儲存裡所有字串值（找答案有沒有被寫進去）
function storedStrings(s) {
  const out = [];
  const walk = v => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  for (const [k, raw] of Object.entries(s.dump())) { let v; try { v = JSON.parse(raw); } catch { v = raw; } walk(v); out.push(k); }
  return out;
}

(async () => {
  await load();
  const today = M.daily.todayStr(NOW);
  const keyA = 'demo-A_' + today, keyB = 'demo-B_' + today;

  // ════════════════ P0-1 ════════════════
  console.log('P0-1 驗收案例：丙（A、B 兩班）開兩個分頁，起始 200 分，A 班 +70、B 班 +50 → 320');
  {
    const S = sharedStorage();
    const tA = await tab({ storage: S }); await login(tA, 'demo-s3');
    const tB = await tab({ storage: S }); await toClass(tB, 'demo-B');
    ok(tA.app.ctx.state.classInfo.id === 'demo-A' && tB.app.ctx.state.classInfo.id === 'demo-B' && tA.app.ctx.state.user.score === 200 && tB.app.ctx.state.user.score === 200,
      '（準備）兩個分頁都是丙、一個 A 班一個 B 班，都從 200 分開始');
    const before = userDoc(S, 'demo-s3');
    // 交錯：A 背完 → B 背完 → A 測驗完成 → B 測驗完成（每一步都用畫面上的按鈕）
    await study(tA); await study(tB);
    const nA = await quiz(tA); const nB = await quiz(tB);
    ok(nA === 7 && nB === 5, `（準備）A 班 ${nA} 題全對、B 班 ${nB} 題全對`);
    const U = userDoc(S, 'demo-s3');
    ok(U.score === 320, `積分 200 + 70 + 50 = 320（實際 ${U.score}）`);
    ok(U.daily_progress[keyA]?.quizDone === true && U.daily_progress[keyA]?.quizCorrect === 7, 'A 班今天的完成紀錄還在（quizDone、7 題）');
    ok(U.daily_progress[keyB]?.quizDone === true && U.daily_progress[keyB]?.quizCorrect === 5, 'B 班今天的完成紀錄還在（quizDone、5 題）');
    const aWords = tA.app.ctx.state.todayPlan.words.map(w => w.id), bWords = tB.app.ctx.state.todayPlan.words.map(w => w.id);
    ok(aWords.every(id => U.sr['demo-A_' + id] && JSON.stringify(U.sr['demo-A_' + id]) !== JSON.stringify(before.sr['demo-A_' + id])), 'A 班這批字的複習排程都有更新（沒被 B 分頁蓋回去）');
    ok(bWords.every(id => U.sr['demo-B_' + id] && JSON.stringify(U.sr['demo-B_' + id]) !== JSON.stringify(before.sr['demo-B_' + id])), 'B 班這批字的複習排程都有更新');
    ok(Object.keys(before.sr).every(k => U.sr[k]), '原本的複習排程一筆都沒少');
    ok([...aWords, ...bWords].every(id => U.quiz_stats[id]?.attempts >= 1) && [...aWords, ...bWords].every(id => U.known[id]), '兩班測過的字都有 quiz_stats、都記成學過');
    // 兩個分頁畫面都看得到自己班的結果，並且拿到最新的分數
    await go(tA, '#today'); await go(tB, '#today');
    ok($(tA, '#today-result') && txt(tA, '#r-gain') === '+70' && $(tB, '#today-result') && txt(tB, '#r-gain') === '+50', '兩個分頁各自顯示結果：A +70、B +50');
    await go(tA, '#home');
    ok(txt(tA, '#home-points') === '320', `A 分頁首頁也顯示最新的 320 分（實際 ${txt(tA, '#home-points')}）`);
    close(tA); close(tB);
  }

  console.log('P0-1 同班雙分頁：甲 A 班開兩個分頁都做完，只加一次分、不覆寫第一次的紀錄');
  {
    const S = sharedStorage();
    const t1 = await tab({ storage: S }); await login(t1, 'demo-s1');
    const t2 = await tab({ storage: S });
    ok(t2.app.ctx.state.account?.id === 'demo-s1' && t2.app.ctx.state.classInfo.id === 'demo-A', '（準備）第二個分頁也是甲、A 班');
    await study(t1); await study(t2);
    await quiz(t1, [2]); await fix(t1);
    const U1 = userDoc(S, 'demo-s1');
    ok(U1.score === 120 + 70 && U1.daily_progress[keyA].quizCorrect === 7, '（準備）第一個分頁完成：7 / 8，+70');
    await quiz(t2, [0, 1, 2]); await fix(t2);
    const U2 = userDoc(S, 'demo-s1');
    ok(U2.score === 190, `第二個分頁再做完：不再加分（190，實際 ${U2.score}）`);
    ok(U2.daily_progress[keyA].quizCorrect === 7 && JSON.stringify(U2.sr) === JSON.stringify(U1.sr) && JSON.stringify(U2.quiz_stats) === JSON.stringify(U1.quiz_stats), '第一次的完成紀錄、複習排程、quiz_stats 都沒被第二個分頁蓋掉');
    await go(t2, '#today');
    ok($(t2, '#today-result') && txt(t2, '#r-first') === '7 / 8', '第二個分頁看到的是已經存好的那一次（7 / 8）');
    close(t1); close(t2);
  }

  console.log('P0-1 存檔失敗（寫不進去）→ 再存一次：只加一次分');
  {
    const S = sharedStorage();
    const t = await tab({ storage: S }); await login(t, 'demo-s2');
    await study(t);
    S.failNext = k => k === M.store.userDocKey('demo-s2');
    const n = await quiz(t);
    ok($(t, '#save-failed') && userDoc(S, 'demo-s2').score === 80, `寫入失敗：畫面說成績還沒存起來，積分還是 80（不能假裝存好；實際 ${userDoc(S, 'demo-s2').score}、${$(t, '#save-failed') ? '有' : '沒有'}失敗畫面）`);
    if ($(t, '#save-failed')) { await click($(t, '#retry'), 60); await click($(t, '#retry') || t.d.body, 30); }
    const U = userDoc(S, 'demo-s2');
    ok(U.score === 80 + n * 10 && U.daily_progress[keyB]?.quizDone, `再存一次：+${n * 10}，只加一次（實際 ${U.score}）`);
    close(t);
  }

  console.log('P0-1 存進去了但回應掉了 → 再存一次：只加一次分');
  {
    const S = sharedStorage();
    const t = await tab({ storage: S }); await login(t, 'demo-s2');
    await study(t);
    const a = t.app.ctx.adapter, name = a.commitDailyTask ? 'commitDailyTask' : 'updateUser', real = a[name].bind(a);
    a[name] = async (...args) => { await real(...args); a[name] = real; throw new Error('network lost after write'); };
    const n = await quiz(t);
    ok($(t, '#save-failed'), '回應掉了：畫面說還沒存起來');
    await click($(t, '#retry'), 60);
    ok($(t, '#today-result') && userDoc(S, 'demo-s2').score === 80 + n * 10, `再存一次：資料層已經完成，不再加分（${80 + n * 10}，實際 ${userDoc(S, 'demo-s2').score}）`);
    close(t);
  }

  console.log('P0-1 存檔中重新整理：只加一次分');
  {
    const S = sharedStorage();
    let t = await tab({ storage: S }); await login(t, 'demo-s2');
    await study(t);
    const a = t.app.ctx.adapter, name = a.commitDailyTask ? 'commitDailyTask' : 'updateUser', real = a[name].bind(a);
    a[name] = async (...args) => { await real(...args); return new Promise(() => {}); };   // 寫進去了，但畫面一直等不到回應
    const n = await quiz(t);
    ok($(t, '#saving'), '（準備）畫面停在存檔中');
    t = await reload(t); await go(t, '#today');
    if ($(t, '#go')) await click($(t, '#go'), 60);
    ok($(t, '#today-result') && userDoc(S, 'demo-s2').score === 80 + n * 10, `重新整理後：顯示結果，只加一次（${80 + n * 10}，實際 ${userDoc(S, 'demo-s2').score}）`);
    close(t);
  }

  console.log('P0-1 複習本併發：一個分頁完成今日任務（答錯的字進複習本），另一個分頁加一個字');
  {
    const S = sharedStorage();
    const t1 = await tab({ storage: S }); await login(t1, 'demo-s1');
    const t2 = await tab({ storage: S }); await go(t2, '#me-book');
    await study(t1); const wrongIdx = [0, 3]; await quiz(t1, wrongIdx); await fix(t1);
    const afterTask = userDoc(S, 'demo-s1').notebook.slice();
    ok(afterTask.length >= 2, '（準備）今日任務答錯的字已經進複習本');
    // 第二個分頁還是舊的畫面，搜尋一個字加入複習本。挑一個今日任務沒有放進複習本的 A 班課本字（今日任務答錯哪幾個字每次不同）
    const pickId = ['w-cA1-basket', 'w-cA1-rabbit', 'w-cA2-robot', 'w-cA2-panda', 'w-cA2-pencil'].find(id => !afterTask.includes(id)), pickEn = pickId.split('-').pop();
    const inp = $(t2, '#book-q');
    // 第二個分頁收到第一個分頁的寫入會重畫：等畫面穩定、搜尋結果出來（重畫蓋掉就再打一次）
    for (let k = 0; k < 10 && inp && !$(t2, `[data-nb="add"][data-wid="${pickId}"]`); k++) { const q = $(t2, '#book-q'); if (q) { q.value = pickEn; q.dispatchEvent(new t2.w.Event('input', { bubbles: true })); } await sleep(220); }
    const add = $(t2, `[data-nb="add"][data-wid="${pickId}"]`);
    ok(!!add, `（準備）第二個分頁找到 ${pickEn} 的「加入複習本」`);
    if (add) await click(add, 40);
    const nb = userDoc(S, 'demo-s1').notebook;
    ok(afterTask.every(id => nb.includes(id)) && nb.includes(pickId), `複習本同時有今日任務的錯字和新加的 ${pickEn}（實際 ${nb.join(',')}）`);
    // 再從第二個分頁移出那個字：只移出那一個字
    const del = $(t2, `[data-nb="del"][data-wid="${pickId}"]`);
    if (del) await click(del, 40);
    const nb2 = userDoc(S, 'demo-s1').notebook;
    ok(!nb2.includes(pickId) && afterTask.every(id => nb2.includes(id)), `移出 ${pickEn}：只移出那一個字，其他字都在`);
    { const U = userDoc(S, 'demo-s1'), dp = U.daily_progress[keyA];
      ok(dp?.quizDone && dp.quizCorrect === 6 && U.score === 120 + 60, `複習本的寫入沒有蓋掉積分和今日任務紀錄（180，實際 ${U.score}）`); }
    close(t1); close(t2);
  }

  // ════════════════ P0-2 ════════════════
  const S2 = sharedStorage();
  let st = await tab({ storage: S2 }); await login(st, 'demo-s1');
  const startExam = async t => {
    await go(t, '#course-cA1'); await click($(t, '#all-on')); await click($(t, '[data-mode="考試"]')); await click($(t, '#sb-go'), 30);
  };
  const toolsOpen = async t => { if ($(t, '#tools-panel').hidden) await click($(t, '#tools-btn')); };
  const runSt = (s, uid, cid) => J(s, M.store.courseRunKey(uid, cid, 'exam'));

  console.log('P0-2 練習時老師朗讀照常（只有這班的老師看得到）');
  {
    await go(st, '#course-cA1'); await click($(st, '#all-on'));
    await toolsOpen(st); await change(st, $(st, '#teacher-mode'), true); await click($(st, '#tools-close'));
    await click($(st, '#sel-panel [data-game="p:listen"]'), 30);
    ok(gameOn(st) && $(st, '#q .opt-zh'), '（準備）練習：聽音選圖');
    await click($(st, '#q [data-speak]'), 20);
    const cue = J(S2, M.store.CUE_KEY);
    ok(cue && cue.word, '練習中老師朗讀：資料層有這一題要唸的字');
    const practiceWord = cue?.word;
    const tT1 = await tab({ storage: S2 }); await loginStaff(tT1, 'demo-t1'); await go(tT1, '#teacher');
    ok(txt(tT1, '#cue-word') === practiceWord, `A 班老師 T1 的老師朗讀畫面：看得到 ${practiceWord}`);
    const tT2 = await tab({ storage: S2 }); await loginStaff(tT2, 'demo-t2'); await go(tT2, '#teacher');
    ok($(tT2, '#teacher-refused') && !tT2.d.body.textContent.includes(practiceWord), 'B 班老師 T2：不是他的班，拒絕，看不到字');
    const tS = await tab({ storage: S2 }); await login(tS, 'demo-s1'); await go(tS, '#teacher');
    ok($(tS, '#teacher-refused') && !tS.d.body.textContent.includes(practiceWord), '學生自己打 #teacher：拒絕，看不到字（練習也一樣）');
    close(tT1); close(tT2); close(tS);
    // 同一個瀏覽器只有一個登入：別的分頁登入老師時，這個分頁馬上跟著換（關掉練習畫面），最後別的分頁換回甲，這裡也回到甲
    ok(st.app.ctx.state.account?.id === 'demo-s1' && !gameOn(st), '（說明）別的分頁換帳號時這個分頁跟著換、練習畫面關掉；換回甲後這裡也是甲');
  }

  console.log('P0-2 考試中：老師朗讀關掉，所有路都看不到答案');
  // 學生先在練習把老師朗讀開著，再開考試
  await startExam(st);
  const ex = runSt(S2, 'demo-s1', 'demo-A');
  ok(ex && ex.qs.length === 8, '（準備）開考：8 題');
  ok(J(S2, M.store.CUE_KEY) == null, '開考時清掉之前練習留下的朗讀字');
  // 第 1 題選意思（英文本來就在題目上），第 2 題打字拼字（答案＝聽到的英文）
  await answer(st, true);
  const ans = byId(ex.qs[1][0]).en;
  ok(ex.qs[1][1] === 'type' && $(st, '#q #ty'), `（準備）第 2 題是打字拼字，答案是 ${ans}`);
  ok(!/老師唸完了/.test(txt(st, '#q [data-speak]')) && !$(st, '#q .teacher-tip'), '考試題目不走老師朗讀（按鈕是聽發音，沒有「請聽老師唸」）');
  ok($(st, '#ty').disabled, '還沒聽完：作答鎖住');
  await toolsOpen(st);
  const tm = $(st, '#teacher-mode');
  ok(tm && tm.disabled && !tm.checked && /考試中不能用老師朗讀/.test(txt(st, '#tools-panel')), '工具：考試中老師朗讀的開關是關的、按不了，寫明考試中不能用');
  if (tm) { tm.disabled = false; await change(st, tm, true); }
  ok(!st.app.ctx.audio.teacher, '硬把開關打開也沒用：老師朗讀還是關的');
  ok(!$(st, '#open-teacher'), '工具裡沒有「開老師端畫面」的連結');
  await click($(st, '#tools-close'));
  await click($(st, '#q [data-speak]'), 30);
  ok(st.spoken.at(-1) === ans && !$(st, '#ty').disabled, '按播放：用裝置語音唸，播完才解鎖');
  ok(!storedStrings(S2).includes(ans) && !(J(S2, M.store.CUE_KEY)?.word), '共用儲存裡沒有這一題的答案（沒有朗讀字）');
  ok(!st.d.getElementById('game').textContent.includes(ans) && ![...st.d.querySelectorAll('#game *')].some(e => [...e.attributes].some(a => a.value === ans)), '考試畫面文字、屬性都沒有答案');
  // 同一個分頁直接打 #teacher
  const examHash = st.w.location.hash;
  await go(st, '#teacher');
  ok($(st, '#teacher-refused') && !st.d.body.textContent.includes(ans), '考試中直接打 #teacher：拒絕，看不到答案');
  await go(st, examHash || '#course-cA1');
  // 第二個分頁：學生、別班老師、本班老師
  {
    const t2 = await tab({ storage: S2 }); await go(t2, '#teacher');
    ok(!t2.d.body.textContent.includes(ans) && ($(t2, '#teacher-refused') || $(t2, '#login')), '第二個分頁（學生的登入）打 #teacher：看不到答案');
    await loginStaff(t2, 'demo-t2'); await go(t2, '#teacher');
    ok(!t2.d.body.textContent.includes(ans), '第二個分頁換成別班老師 T2：看不到答案');
    await loginStaff(t2, 'demo-t1'); await go(t2, '#teacher');
    ok(!t2.d.body.textContent.includes(ans), '第二個分頁換成本班老師 T1：考試的字也不會出現');
    ok(/考試/.test(txt(t2, '#view')), 'T1 的老師朗讀畫面寫明考試不提供老師朗讀');
    close(t2);
  }
  // 重新整理：老師朗讀不會自己打開，#teacher 還是拒絕
  st = await reload(st);
  // 第二個分頁剛用老師帳號登入（同一個瀏覽器的登入是共用的），重新整理後這個分頁也變成老師：學生重新登入
  ok(!!st.app.ctx.state.staff, '（說明）同一個瀏覽器另一個分頁登入老師，重新整理後這裡也是老師帳號');
  await login(st, 'demo-s1');
  await go(st, '#course-cA1');
  if ($(st, '[data-resume="exam"]')) await click($(st, '[data-resume="exam"]'), 30);
  ok(!st.app.ctx.audio.teacher && gameOn(st), '重新整理後接著考：老師朗讀是關的');
  await go(st, '#teacher');
  ok($(st, '#teacher-refused') && !st.d.body.textContent.includes(ans), '重新整理後打 #teacher：拒絕');
  // 換帳號
  await login(st, 'demo-s2'); await go(st, '#teacher');
  ok($(st, '#teacher-refused') && !st.d.body.textContent.includes(ans), '換成乙再打 #teacher：拒絕');
  ok(!storedStrings(S2).includes(ans), '全部走完：共用儲存裡還是沒有答案');
  close(st);

  console.log('P0-2 考試中語音失敗：明確提示，不會無聲解鎖');
  {
    const t = await tab({ speech: 'fail' }); await login(t, 'demo-s1');
    await startExam(t);
    const e = runSt(t.storage, 'demo-s1', 'demo-A');
    // 第 1 題選意思不用聽；第 2 題要聽
    await answer(t, true);
    ok(e.qs[1][1] === 'type' && $(t, '#q #ty'), '（準備）第 2 題要聽');
    await click($(t, '#q [data-speak]'), 30);
    ok($(t, '#ty').disabled && $(t, '#ty-ok').disabled, '語音失敗：作答還是鎖住');
    ok(/聲音沒有播完/.test(txt(t, '#q .audio-state')) && /考試中不能用老師朗讀/.test(txt(t, '#q .audio-state')) && !/切到「老師朗讀」/.test(txt(t, '#q .audio-state')), '提示寫明聲音沒播完、考試中不能用老師朗讀（不叫學生切老師朗讀）');
    close(t);
  }

  ok(jsErrors.length === 0, '沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.slice(0, 3).join(' | ') : ''));
  if (fail) { console.log(`\n失敗 ${fail} 項（通過 ${pass} 項）：\n- ` + failures.join('\n- ')); process.exit(1); }
  console.log(`\n全部通過：${pass} 項`);
  process.exit(0);
})().catch(e => { console.error(e); console.log(`\n中途出錯（通過 ${pass}、失敗 ${fail}）`); process.exit(1); });
