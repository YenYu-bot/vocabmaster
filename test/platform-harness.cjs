// P2 的 jsdom 流程測試共用的工具（不是測試本身，node --test 不會跑它）：分頁＝jsdom 視窗，localStorage 共用（failNext 可以讓某個 key 的下一次寫入失敗），
// sessionStorage 每個分頁一份；作答小幫手 answer() 照題目元件（選意思、打字、拼字積木、文法）作答。需要 jsdom（NODE_PATH）。
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'platform');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function createHarness({ now = Date.parse('2026-12-23T04:00:00Z') } = {}) {
  let pass = 0, fail = 0;
  const failures = [], jsErrors = [];
  process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
  const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; failures.push(m); console.log('  ✗ ' + m); } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const M = {};
  async function load() {
    const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
    Object.assign(M, { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'), syl: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'syllables.js')).href),
      daily: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'daily-task.js')).href) });
    return M;
  }
  function sharedStorage() {
    const m = new Map(), wins = new Set();
    const area = { failNext: null, failAlways: null, dump: () => Object.fromEntries(m), getItem: k => (m.has(String(k)) ? m.get(String(k)) : null), set: (k, v) => m.set(k, v) };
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
    const w = dom.window, t = { dom, w, d: w.document, spoken: [], storage, session, downloads: [] };
    const ls = storage.forWindow(w);
    Object.defineProperty(w, 'localStorage', { configurable: true, get: () => ls });
    Object.defineProperty(w, 'sessionStorage', { configurable: true, get: () => session });
    w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
    w.fetch = () => { throw Error('network used'); }; w.XMLHttpRequest = function () { throw Error('network used'); };
    w.SpeechSynthesisUtterance = function (x) { this.text = x; };
    w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
    w.AudioContext = class { constructor() { this.destination = {}; } createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {} }; } createGain() { return { gain: {}, connect() {} }; } close() {} };
    // CSV 下載：記下內容（jsdom 不真的下載）
    w.URL.createObjectURL = b => { t.downloads.push(b); return 'blob:test/' + t.downloads.length; }; w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () { if (/^blob:/.test(this.href)) t.lastDownload = this.download; else w.location.href = this.href; };
    t.app = M.app.createApp(w, { now: () => now, audioOptions: { toneMs: 5 } });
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
  const user = (t, uid) => J(t.storage, M.store.userDocKey(uid));
  const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
  const title = t => txt(t, '.g-title');
  const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };
  const loginStaff = async (t, id) => { await go(t, '#login'); await click($(t, `[data-staff="${id}"]`), 60); };
  const waitFor = async (cond, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await sleep(10); } return false; };
  const toasts = t => $$(t, '.toast').map(e => e.textContent).join(' | ');
  // 題目考哪個字：pool＝可能的字（同一個中文可能有好幾個字，先在這一批裡找）
  function current(t, pool = M.seed.WORDS) {
    const q = $(t, '#q'), find = (k, v) => pool.find(w => w[k] === v) || M.seed.WORDS.find(w => w[k] === v);
    if (q.querySelector('#sb-pool')) return { type: 'blocks', w: find('zh', q.querySelector('.zh-line').textContent.trim()) };
    if (q.querySelector('#ty')) return { type: 'spell', w: find('zh', q.querySelector('.prompt.zh').textContent.trim()) };
    if (q.querySelector('.opt[data-v]')) { const right = [...q.querySelectorAll('.opt')].map(b => b.dataset.v); return { type: 'mc', w: pool.find(w => w.en === q.querySelector('.prompt').textContent.trim() && right.includes(w.id)) || find('en', q.querySelector('.prompt').textContent.trim()) }; }
    throw Error('unknown question: ' + q.innerHTML.slice(0, 200));
  }
  async function answer(t, right, { next = true, pool } = {}) {
    const q = $(t, '#q'), c = current(t, pool);
    if (c.type === 'mc') await click([...q.querySelectorAll('.opt')].find(b => (b.dataset.v === c.w.id) === right));
    else if (c.type === 'spell') { q.querySelector('#ty').value = right ? c.w.en : c.w.en + 'x'; await click($(t, '#ty-ok')); }
    else {
      await click(q.querySelector('[data-speak]'), 30);
      const parts = M.syl.teachingSpellingBlocks(c.w.en), order = right ? parts : parts.slice().reverse();
      for (const p of order) await click([...q.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p && !b.disabled), 3);
      await click($(t, '#sb-ok'));
    }
    if (next) await click($(t, '#g-next'));
    return c;
  }
  function summary() {
    ok(!jsErrors.length, '整套流程沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.slice(0, 3).join(' / ') : ''));
    console.log(`\n${fail ? '有失敗' : '全部通過'}：${pass} 通過、${fail} 失敗`);
    if (fail) { console.log(failures.map(f => '  ✗ ' + f).join('\n')); process.exitCode = 1; }
  }
  return { M, load, ok, sleep, sharedStorage, sessionArea, tab, close, reload, click, go, $, $$, txt, J, user, gameOn, title, login, loginStaff, waitFor, toasts, current, answer, summary, jsErrors };
}
module.exports = { createHarness };
