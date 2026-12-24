// 錯題紀錄、待訂正、拼讀技能不能在兩個分頁、重送、存檔失敗時遺失或重複（jsdom）。
//   以前 savePracticeLog、saveSkillProgress 是「先讀整份 → 改 → 整份寫回」：兩個分頁同時做完，後寫的蓋掉先寫的；
//   回應掉了再存一次，拼讀技能的次數算兩次；錯題訂正存不進去時空的 catch 吞掉，字還在待訂正、畫面什麼都沒說。
// 應該：資料層在提交那一刻讀最新的一份、只併進這一次的變更（每一次變更有自己的 ID，重送不會算兩次）；
//   存不進去畫面要說，作答留著，再存一次只算一次。
// 分頁＝jsdom 視窗：localStorage 共用（failNext 可以讓某個 key 的下一次寫入失敗），sessionStorage 每個分頁一份。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-log.cjs        （需要 jsdom）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'platform');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const NOW = Date.parse('2026-12-23T04:00:00Z');
let pass = 0, fail = 0;
const failures = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; failures.push(m); console.log('  ✗ ' + m); } };
let jsErrors = [];
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let M;
async function load() {
  const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
  M = { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'), ph: await imp('data/phonics-lessons.mjs') };
}
function sharedStorage() {
  const m = new Map(), wins = new Set();
  const area = { failNext: null, dump: () => Object.fromEntries(m), getItem: k => (m.has(String(k)) ? m.get(String(k)) : null) };
  const notify = (from, key, oldValue, newValue) => wins.forEach(w => {
    if (w === from || oldValue === newValue) return;
    try { const e = new w.Event('storage'); Object.assign(e, { key, oldValue, newValue }); w.setTimeout(() => w.dispatchEvent(e), 0); } catch {}
  });
  area.forWindow = w => {
    wins.add(w);
    return {
      getItem: area.getItem,
      setItem(k, v) { k = String(k); v = String(v); if (area.failNext && area.failNext(k)) { area.failNext = null; throw new Error('QuotaExceededError (simulated)'); } if (area.failAlways && area.failAlways(k)) throw new Error('QuotaExceededError (simulated)'); const o = area.getItem(k); m.set(k, v); notify(w, k, o, v); },
      removeItem(k) { k = String(k); const o = area.getItem(k); m.delete(k); notify(w, k, o, null); },
      key: i => [...m.keys()][i] ?? null, clear: () => m.clear(), get length() { return m.size; },
    };
  };
  area.forget = w => wins.delete(w);
  return area;
}
function sessionArea() {
  const m = new Map();
  return { getItem: k => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: k => { m.delete(String(k)); }, key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
async function tab({ storage = sharedStorage(), session = sessionArea(), hash = '' } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => jsErrors.push('jsdom: ' + (e.detail && e.detail.stack || e.message)));
  vc.on('error', (...a) => jsErrors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, { url: 'https://vm.test/platform/' + hash, pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, t = { dom, w, d: w.document, spoken: [], storage, session };
  const ls = storage.forWindow(w);
  Object.defineProperty(w, 'localStorage', { configurable: true, get: () => ls });
  Object.defineProperty(w, 'sessionStorage', { configurable: true, get: () => session });
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = () => { throw Error('network used'); }; w.XMLHttpRequest = function () { throw Error('network used'); };
  w.SpeechSynthesisUtterance = function (x) { this.text = x; };
  w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
  w.AudioContext = class { constructor() { this.destination = {}; } createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {} }; } createGain() { return { gain: {}, connect() {} }; } close() {} };
  t.app = M.app.createApp(w, { now: () => NOW, audioOptions: { toneMs: 5 } });
  await t.app.start(); await sleep(20);
  return t;
}
const close = t => { t.storage.forget(t.w); t.app.stop(); t.w.close(); };
const reload = async t => { const h = t.w.location.hash; close(t); return tab({ storage: t.storage, session: t.session, hash: h }); };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h, ms = 40) => { t.w.location.hash = h; await sleep(ms); };
const $ = (t, s) => t.d.querySelector(s);
const $$ = (t, s) => [...t.d.querySelectorAll(s)];
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const J = (s, k, d = null) => { const v = s.getItem(k); return v == null ? d : JSON.parse(v); };
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };
const waitFor = async (cond, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await sleep(10); } return false; };
const byEn = en => M.seed.WORDS.find(w => w.en === en), byZh = zh => M.seed.WORDS.find(w => w.zh === zh);
const logOf = (S, uid, cid) => J(S, M.store.practiceLogKey(uid, cid), { mistakes: [], pending: {} });
const progOf = (S, uid, cid) => J(S, M.store.skillKey(uid, cid), { lessons: {} });
const toasts = t => $$(t, '.toast').map(e => e.textContent).join(' | ');
const A1 = en => 'w-cA1-' + en;

// 課程練習：開一場「看英文選中文」（畫面背後的同一個入口）
function startPractice(t, ens) {
  const ids = ens.map(A1), c = t.app.ctx.state.courses.find(x => x.id === 'cA1');
  t.app.ctx.courseRun.start({ key: 'p:mc', course: c, ids, pool: t.app.ctx.state.words.filter(w => w.cid === 'cA1').map(w => w.id), chip: ['A', '練習'], range: 'cA1', zh: 'after' });
}
// 選意思：right＝選對；next＝按「下一題」
async function answerMC(t, right, next = true) {
  const q = $(t, '#q'), w = byEn(q.querySelector('.prompt').textContent.trim());
  await click($$(t, '#q .opt').find(b => (b.dataset.v === w.id) === right));
  if (next) await click($(t, '#g-next'), 25);
  return w;
}
// 錯題訂正（拼字）：答對
async function answerFix(t, next = true) {
  const q = $(t, '#q');
  const sp = q.querySelector('[data-speak]');
  if ($(t, '#ty') && $(t, '#ty').disabled && sp) { await click(sp, 30); await waitFor(() => !$(t, '#ty').disabled); }
  const zh = q.querySelector('.prompt.zh, .zh-line, [data-prompt] b');
  const w = byZh(zh.textContent.trim());
  $(t, '#ty').value = w.en; await click($(t, '#ty-ok'));
  if (next) await click($(t, '#g-next'), 30);
  return w;
}

// 自然拼讀：換音列車、聽寫（第 9 堂，都只用整個字，計分）
const runOf = (t, uid, cid, n, sk) => J(t.storage, M.store.phonicsRunKey(uid, cid, n, sk));
const unlocked = t => $$(t, '#q [data-answer]').length > 0 && $$(t, '#q [data-answer]').every(b => !b.disabled);
async function answerStation(t, n, sk, next = true) {
  const run = runOf(t, 'demo-s1', 'demo-A', n, sk), i = run.att.findIndex(a => !a.done), key = run.keys[i];
  const b = $(t, '#q [data-speak]'); if (b) { await click(b, 5); assert.ok(await waitFor(() => unlocked(t)), `${sk} gate`); }
  if (sk === 'swap') {
    const ch = t.app.ctx.phonicsRun.lesson(n).extra.swap, j = +key.slice(1), from = ch[j - 1].en, to = ch[j].en, at = [...from].findIndex((c, x) => c !== to[x]);
    await click($$(t, '#q .car')[at]); await click($$(t, '#q .tile').find(x => x.dataset.l === to[at]));
  } else if (sk === 'dict') {
    const w = t.app.ctx.state.words.find(x => x.id === key.slice(2)); $(t, '#ph-dict').value = w.en; await click($(t, '#q [data-act=check]'));
  }
  assert.ok(/ok/.test($(t, '#q .feedback').className), `${n} ${sk} ok`);
  if (next) await click($(t, '#g-next'), 30);
}
// 做到最後一題答完、還沒按「下一題」
async function stationToLast(t, n, sk) {
  await go(t, `#phonics-${n}-${sk}`, 60);
  assert.ok(gameOn(t), `${n} ${sk} open`);
  const run = runOf(t, 'demo-s1', 'demo-A', n, sk), last = run.keys.length - 1;
  for (let k = run.att.findIndex(a => !a.done); k < last; k++) await answerStation(t, n, sk);
  await answerStation(t, n, sk, false);
}

(async () => {
  await load();

  console.log('兩個分頁同時做完課程練習：兩邊答錯的字都記進錯題紀錄和待訂正');
  {
    const S = sharedStorage();
    const t1 = await tab({ storage: S }); await login(t1, 'demo-s1');
    const t2 = await tab({ storage: S });
    ok(t2.app.ctx.state.account?.id === 'demo-s1' && t2.app.ctx.state.classInfo.id === 'demo-A', '（準備）兩個分頁都是甲、A 班');
    startPractice(t1, ['cat', 'hat']); await sleep(20);
    startPractice(t2, ['map', 'bag']); await sleep(20);
    const w1 = await answerMC(t1, false); const w2 = await answerMC(t2, true);
    await answerMC(t1, true, false); const w3 = await answerMC(t2, false, false);
    // 兩個分頁同時按最後一題的「下一題」→ 同時記錯題
    $(t1, '#g-next').click(); $(t2, '#g-next').click();
    await sleep(120);
    const L = logOf(S, 'demo-s1', 'demo-A'), ids = L.mistakes.map(x => x.id);
    ok($(t1, '#course-result') && $(t2, '#course-result'), '（準備）兩個分頁都到結果頁');
    ok(ids.includes(w1.id) && ids.includes(w3.id), `錯題紀錄兩邊的字都在：${w1.en}、${w3.en}（實際 ${ids.join()}）`);
    ok(L.pending[w1.id] && L.pending[w3.id], '待訂正兩邊的字都在');
    ok(ids.filter(id => id === w1.id).length === 1 && ids.filter(id => id === w3.id).length === 1 && !ids.includes(w2.id), '每個字只記一次，答對的字沒記');
    close(t1); close(t2);
  }

  console.log('結果頁記錯題存不進去：畫面說，再存一次只記一次；存進去了但回應掉了：再存一次也只記一次');
  {
    const S = sharedStorage();
    const t = await tab({ storage: S }); await login(t, 'demo-s1');
    startPractice(t, ['cat', 'hat']); await sleep(20);
    const w = await answerMC(t, false); await answerMC(t, true, false);
    S.failNext = k => k === M.store.practiceLogKey('demo-s1', 'demo-A');
    await click($(t, '#g-next'), 60);
    ok($(t, '#course-result') && $(t, '#log-unsaved') && !logOf(S, 'demo-s1', 'demo-A').mistakes.length, `存不進去：結果頁寫錯題紀錄還沒存起來（${txt(t, '#log-unsaved') || '沒有提示'}）`);
    if ($(t, '#log-retry')) await click($(t, '#log-retry'), 60);
    let L = logOf(S, 'demo-s1', 'demo-A');
    ok(L.mistakes.filter(x => x.id === w.id).length === 1 && L.pending[w.id]?.n === 1 && !$(t, '#log-unsaved'), `再存一次：${w.en} 記一次（n＝1）`);
    // 存進去了但回應掉了
    startPractice(t, ['map', 'bag']); await sleep(20);
    const w2 = await answerMC(t, false); await answerMC(t, true, false);
    const a = t.app.ctx.adapter, name = a.commitPracticeLog ? 'commitPracticeLog' : 'savePracticeLog', real = a[name].bind(a);
    a[name] = async (...args) => { await real(...args); a[name] = real; throw new Error('network lost after write'); };
    await click($(t, '#g-next'), 60);
    ok($(t, '#log-unsaved'), '回應掉了：結果頁寫還沒存起來');
    if ($(t, '#log-retry')) await click($(t, '#log-retry'), 60);
    L = logOf(S, 'demo-s1', 'demo-A');
    ok(L.mistakes.filter(x => x.id === w2.id).length === 1 && L.pending[w2.id]?.n === 1, `再存一次：${w2.en} 還是只記一次（實際 ${L.mistakes.filter(x => x.id === w2.id).length} 筆、n＝${L.pending[w2.id]?.n}）`);
    close(t);
  }

  console.log('錯題訂正存不進去：畫面說、字還標成沒存，下一次存檔一起補上，不重複');
  {
    const S = sharedStorage();
    let t = await tab({ storage: S }); await login(t, 'demo-s1');
    startPractice(t, ['cat', 'hat', 'map']); await sleep(20);
    await answerMC(t, false); await answerMC(t, false); await answerMC(t, true);
    await sleep(40);
    const before = logOf(S, 'demo-s1', 'demo-A');
    ok(Object.keys(before.pending).length === 2, '（準備）兩個字待訂正');
    await click($(t, '#fix'), 30);
    S.failAlways = k => k === M.store.practiceLogKey('demo-s1', 'demo-A');   // 一直存不進去，直到重新整理前
    const f1 = await answerFix(t, false);
    await sleep(40);
    ok(logOf(S, 'demo-s1', 'demo-A').pending[f1.id], `（準備）${f1.en} 訂正對了但存不進去：還在待訂正`);
    ok($(t, '#fix-unsaved') || /訂正還沒存起來/.test(toasts(t)), `畫面說訂正還沒存起來（${txt(t, '#fix-unsaved') || toasts(t) || '沒有提示'}）`);
    await click($(t, '#g-next'), 30);
    await sleep(40);
    ok(/1 個字的訂正還沒存起來/.test(txt(t, '#fix-unsaved')), `下一題上方還寫著有字沒存起來（${txt(t, '#fix-unsaved') || '沒有'}）`);
    // 重新整理也不會把沒存的訂正弄丟（這時候又存得進去了）
    S.failAlways = null;
    t = await reload(t);
    await go(t, '#course-cA1');
    if ($(t, '[data-resume="practice"]')) await click($(t, '[data-resume="practice"]'), 60);
    ok(gameOn(t) && /錯題訂正/.test(txt(t, '.g-title')), '重新整理後接著訂正');
    await sleep(40);
    const mid = logOf(S, 'demo-s1', 'demo-A');
    ok(!mid.pending[f1.id], `重新整理後補存：${f1.en} 移出待訂正`);
    const f2 = await answerFix(t, true);
    await sleep(60);
    const L = logOf(S, 'demo-s1', 'demo-A');
    ok(!L.pending[f1.id] && !L.pending[f2.id] && Object.keys(L.pending).length === 0, `兩個字都移出待訂正（剩 ${Object.keys(L.pending).join() || '沒有'}）`);
    ok(L.mistakes.length === before.mistakes.length, '錯題紀錄沒有多記也沒有少（訂正後保留）');
    ok(!gameOn(t), '全部訂正完成：回課本');
    close(t);
  }

  console.log('最後一個字訂正存不進去：不關掉，顯示再存一次；再存一次成功才算完成');
  {
    const S = sharedStorage();
    const t = await tab({ storage: S }); await login(t, 'demo-s1');
    startPractice(t, ['sun', 'hat']); await sleep(20);
    await answerMC(t, false); await answerMC(t, true); await sleep(40);
    await click($(t, '#fix'), 30);
    S.failAlways = k => k === M.store.practiceLogKey('demo-s1', 'demo-A');
    const f = await answerFix(t, true);
    await sleep(60);
    S.failAlways = null;
    ok(gameOn(t) && $(t, '#fix-save-failed') && logOf(S, 'demo-s1', 'demo-A').pending[f.id], `存不進去：停在「訂正還沒存起來」，${f.en} 還在待訂正（${$(t, '#fix-save-failed') ? '有' : '沒有'}畫面）`);
    if ($(t, '#fix-retry')) await click($(t, '#fix-retry'), 60);
    ok(!logOf(S, 'demo-s1', 'demo-A').pending[f.id] && !gameOn(t), '再存一次：移出待訂正、回課本');
    close(t);
  }

  console.log('兩個分頁同時做完自然拼讀的兩站（同一班同一堂）：兩站的拼讀技能都記下');
  {
    const S = sharedStorage();
    const t1 = await tab({ storage: S }); await login(t1, 'demo-s1');
    const t2 = await tab({ storage: S });
    await stationToLast(t1, 9, 'swap');
    await stationToLast(t2, 9, 'dict');
    $(t1, '#g-next').click(); $(t2, '#g-next').click();
    await sleep(150);
    const P = progOf(S, 'demo-s1', 'demo-A').lessons['9'] || {};
    ok(P.swap?.runs === 1 && P.dict?.runs === 1, `換音列車、聽寫都記下（swap ${P.swap?.runs}、dict ${P.dict?.runs}）`);
    ok($(t1, '#ph-result') && $(t2, '#ph-result') && /已記下/.test(txt(t1, '#ph-saved')) && /已記下/.test(txt(t2, '#ph-saved')), '兩個分頁都說已記下');
    close(t1); close(t2);
  }

  console.log('拼讀技能存不進去：畫面說，再存一次只記一次；存進去了但回應掉了：再存一次也只記一次');
  {
    const S = sharedStorage();
    const t = await tab({ storage: S }); await login(t, 'demo-s1');
    await stationToLast(t, 9, 'swap');
    S.failNext = k => k === M.store.skillKey('demo-s1', 'demo-A');
    await click($(t, '#g-next'), 80);
    ok($(t, '#ph-retry') && /還沒存起來/.test(txt(t, '#ph-saved')) && !progOf(S, 'demo-s1', 'demo-A').lessons['9'], `存不進去：說還沒存起來、有再存一次（${txt(t, '#ph-saved')}）`);
    if ($(t, '#ph-retry')) await click($(t, '#ph-retry'), 80);
    let s = progOf(S, 'demo-s1', 'demo-A').lessons['9']?.swap;
    ok(s?.runs === 1 && /已記下/.test(txt(t, '#ph-saved')), `再存一次：記一次（runs ${s?.runs}）`);
    // 回應掉了
    await go(t, '#phonics-9'); await sleep(40);
    t.app.ctx.phonicsRun.drop(9, 'dict');
    await stationToLast(t, 9, 'dict');
    const a = t.app.ctx.adapter, name = a.commitSkillRun ? 'commitSkillRun' : 'saveSkillProgress', real = a[name].bind(a);
    a[name] = async (...args) => { await real(...args); a[name] = real; throw new Error('network lost after write'); };
    await click($(t, '#g-next'), 80);
    ok($(t, '#ph-retry'), '回應掉了：說還沒存起來');
    if ($(t, '#ph-retry')) await click($(t, '#ph-retry'), 80);
    const d = progOf(S, 'demo-s1', 'demo-A').lessons['9']?.dict;
    ok(d?.runs === 1 && Object.values(d.retries).every(v => v === 0), `再存一次：聽寫只記一次（runs ${d?.runs}）`);
    s = progOf(S, 'demo-s1', 'demo-A').lessons['9']?.swap;
    ok(s?.runs === 1, '換音列車的紀錄沒被蓋掉');
    close(t);
  }

  console.log('本機存不了作答進度（儲存空間滿了）：畫面說一次，不默默丟掉');
  {
    const S = sharedStorage();
    const t = await tab({ storage: S }); await login(t, 'demo-s2');
    S.failAlways = k => k.startsWith('bhcsPlatform.v1.task.');
    await go(t, '#today'); await click($(t, '#go'), 25); await click($(t, '#know'), 25); await click($(t, '#know'), 25);
    ok(/存不了作答進度/.test(toasts(t)) && $$(t, '.toast').filter(e => /存不了作答進度/.test(e.textContent)).length === 1, `今日任務的接續狀態存不進去：說一次（${toasts(t)}）`);
    S.failAlways = null;
    close(t);
  }

  ok(!jsErrors.length, '沒有 JS 錯誤' + (jsErrors.length ? '：' + jsErrors.slice(0, 3).join(' | ') : ''));
  console.log(`\n${pass} 通過、${fail} 失敗`);
  if (fail) { console.log('失敗：\n  ' + failures.join('\n  ')); process.exit(1); }
  process.exit(0);
})().catch(e => { console.error(e); console.log(`\n中途出錯（通過 ${pass}、失敗 ${fail}）`); process.exit(1); });
