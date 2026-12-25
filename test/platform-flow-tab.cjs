// 班級選擇「每個分頁自己一份」的回歸測試（jsdom）。ChatGPT 複驗 P0 後發現：
//   丙（A、B 兩班）在第 1 個分頁 A 班背誦做到 2/7，第 2 個分頁切到 B 班，重新整理第 1 個分頁卻跳到 B 班。
// 應該：重新整理還是回到這個分頁自己的班（A 班、2/7、同一批字），另一個分頁照舊是 B 班；新開的分頁沒選過就用最後用的班。
// 帳號：整個瀏覽器共用一個登入（正式版是 Firebase Auth，所有分頁同一個登入）。另一個分頁換了帳號，這個分頁馬上換成那個帳號、
//   關掉作答畫面，只顯示那個帳號自己的資料；重新整理也一樣。絕不能在別的帳號底下顯示前一個人的作答、答案或班級。
// 分頁＝jsdom 視窗：localStorage 所有分頁共用（同一個瀏覽器），sessionStorage 每個分頁自己一份、重新整理同一個分頁還在。
// jsdom 不在 repo 裡（CI 沒有），本機這樣跑：
//   NODE_PATH=/path/to/node_modules node test/platform-flow-tab.cjs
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
  M = { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'),
    daily: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'daily-task.js')).href) };
}

// 同一個瀏覽器的 localStorage：每個分頁拿到自己的介面，背後是同一份資料；一個分頁寫入時，其他分頁收到 storage 事件
function sharedStorage() {
  const m = new Map(), wins = new Set();
  const area = { dump: () => Object.fromEntries(m), getItem: k => (m.has(String(k)) ? m.get(String(k)) : null) };
  const notify = (from, key, oldValue, newValue) => wins.forEach(w => {
    if (w === from || oldValue === newValue) return;
    try { const e = new w.Event('storage'); Object.assign(e, { key, oldValue, newValue }); w.setTimeout(() => w.dispatchEvent(e), 0); } catch {}
  });
  area.forWindow = w => {
    wins.add(w);
    return {
      getItem: area.getItem,
      setItem(k, v) { k = String(k); v = String(v); const o = area.getItem(k); m.set(k, v); notify(w, k, o, v); },
      removeItem(k) { k = String(k); const o = area.getItem(k); m.delete(k); notify(w, k, o, null); },
      key: i => [...m.keys()][i] ?? null, clear: () => m.clear(), get length() { return m.size; },
    };
  };
  area.forget = w => wins.delete(w);
  return area;
}
// 一個分頁的 sessionStorage：重新整理同一個分頁還在，別的分頁看不到
function sessionArea() {
  const m = new Map();
  return { getItem: k => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: k => { m.delete(String(k)); },
    key: i => [...m.keys()][i] ?? null, clear: () => m.clear(), get length() { return m.size; }, dump: () => Object.fromEntries(m) };
}
const fakeSpeech = (w, t) => {
  w.SpeechSynthesisUtterance = function (x) { this.text = x; };
  w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
};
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
  fakeSpeech(w, t);
  t.app = M.app.createApp(w, { now: () => NOW });
  await t.app.start(); await sleep(20);
  return t;
}
const close = t => { t.storage.forget(t.w); t.app.stop(); t.w.close(); };
// 重新整理同一個分頁：同一份 localStorage、同一份 sessionStorage、同一個網址（含 #）
const reload = async t => { const h = t.w.location.hash; close(t); return tab({ storage: t.storage, session: t.session, hash: h }); };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h) => { t.w.location.hash = h; await sleep(40); };
const $ = (t, s) => t.d.querySelector(s);
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const J = (s, k, d = null) => { const v = s.getItem(k); return v == null ? d : JSON.parse(v); };
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 40); };
const loginStaff = async (t, id) => { await go(t, '#login'); await click($(t, `[data-staff="${id}"]`), 40); };
const toClass = async (t, cid) => { await go(t, '#home'); await click($(t, `#class-switch [data-class="${cid}"]`), 40); };
const cls = t => t.app.ctx.state.classInfo?.id;
const who = t => t.app.ctx.state.account?.id || t.app.ctx.state.staff?.id || null;
const today = () => M.daily.todayStr(NOW);
const taskOf = (t, uid, cid) => J(t.storage, M.store.taskKey(uid, cid, today()));
// 背誦按幾次「記住了」
async function studyN(t, n) {
  await go(t, '#today'); await click($(t, '#go'), 25);
  for (let k = 0; k < n; k++) await click($(t, '#know'));
}
const count = t => txt(t, '.g-count');

(async () => {
  await load();

  console.log('分頁 1 A 班背誦 2/7、分頁 2 切到 B 班 → 重新整理分頁 1 回到 A 班 2/7');
  {
    const S = sharedStorage();
    let t1 = await tab({ storage: S }); await login(t1, 'demo-s3');
    ok(cls(t1) === 'demo-A', '（準備）丙登入，分頁 1 在 A 班');
    await studyN(t1, 2);
    const q1 = taskOf(t1, 'demo-s3', 'demo-A');
    ok(gameOn(t1) && count(t1) === '3 / 7' && q1 && q1.si === 2, `（準備）分頁 1 A 班背誦做到 2/7（畫面 ${count(t1)}）`);
    let t2 = await tab({ storage: S });
    ok(who(t2) === 'demo-s3' && cls(t2) === 'demo-A', '新開的分頁 2 沒選過班：用最後用的班（A 班）');
    await toClass(t2, 'demo-B');
    ok(cls(t2) === 'demo-B', '分頁 2 切到 B 班');
    await studyN(t2, 1);
    ok(count(t2) === '2 / 5', `（準備）分頁 2 B 班背誦做到 1/5（畫面 ${count(t2)}）`);
    ok(cls(t1) === 'demo-A', '分頁 2 切班時，分頁 1 還沒重新整理也還是 A 班');

    t1 = await reload(t1);
    ok(who(t1) === 'demo-s3' && cls(t1) === 'demo-A', `重新整理分頁 1：還是丙、A 班（實際 ${cls(t1)}）`);
    await go(t1, '#today');
    ok(/合成 A 班/.test(txt(t1, '#today-card')) && /背誦第 3 張/.test(txt(t1, '#resume-note')), `今日任務寫 A 班、上次做到背誦第 3 張（${txt(t1, '#resume-note')}）`);
    await click($(t1, '#go'), 25);
    const q1b = taskOf(t1, 'demo-s3', 'demo-A');
    ok(gameOn(t1) && count(t1) === '3 / 7', `接著做：停在 3 / 7（實際 ${count(t1)}）`);
    ok(q1b && JSON.stringify(q1b.queue) === JSON.stringify(q1.queue) && q1b.si === 2, '同一批字、同一個順序（A 班的接續狀態沒被換掉）');

    t2 = await reload(t2);
    ok(who(t2) === 'demo-s3' && cls(t2) === 'demo-B', `重新整理分頁 2：還是 B 班（實際 ${cls(t2)}）`);
    await go(t2, '#today'); await click($(t2, '#go'), 25);
    ok(count(t2) === '2 / 5' && taskOf(t2, 'demo-s3', 'demo-B')?.si === 1, `分頁 2 接著做 B 班：2 / 5（實際 ${count(t2)}）`);

    const t3 = await tab({ storage: S });
    ok(who(t3) === 'demo-s3' && cls(t3) === 'demo-B', `再開分頁 3（沒選過）：用最後用的班 B 班（實際 ${cls(t3)}）`);
    close(t3);
    close(t1); close(t2);
  }

  console.log('課程練習、自然拼讀、我的學習：重新整理都回這個分頁的班');
  {
    const S = sharedStorage();
    let t1 = await tab({ storage: S }); await login(t1, 'demo-s3');
    // 課程練習：A 班的課本開一場練習（用畫面背後的同一個入口），答一題
    const c = t1.app.ctx.state.courses.find(x => x.id === 'cA1');
    const ids = t1.app.ctx.state.words.filter(w => w.cid === 'cA1').map(w => w.id);
    t1.app.ctx.courseRun.start({ key: 'p:mc', course: c, ids, pool: ids, chip: ['A', 'x'], range: 'cA1', zh: 'after' });
    await sleep(20);
    await click([...t1.d.querySelectorAll('#q .opt')][0], 20);
    const prA = J(S, M.store.courseRunKey('demo-s3', 'demo-A', 'practice'));
    ok(prA && prA.ans.length === 1, '（準備）A 班課程練習答了 1 題');
    const t2 = await tab({ storage: S }); await toClass(t2, 'demo-B');
    t1 = await reload(t1);
    await go(t1, '#course-cA1');
    ok(cls(t1) === 'demo-A' && $(t1, '#resume-practice'), '重新整理分頁 1：A 班、課本頁看得到上次沒做完的練習');
    await go(t1, '#me-book');
    ok(/合成 A 班/.test(txt(t1, '#me')), '我的學習：A 班');
    await go(t1, '#phonics');
    ok(cls(t1) === 'demo-A' && !$(t1, '#app-error'), '自然拼讀：A 班');
    ok(cls(t2) === 'demo-B', '分頁 2 還是 B 班');
    close(t1); close(t2);
  }

  console.log('主管（全部的班）兩個分頁：分頁 1 A 班、分頁 2 切 B 班 → 重新整理分頁 1 還是 A 班');
  {
    const S = sharedStorage();
    let t1 = await tab({ storage: S }); await loginStaff(t1, 'demo-admin');
    await go(t1, '#staff');
    ok(who(t1) === 'demo-admin' && cls(t1) === 'demo-A', '（準備）主管分頁 1 在 A 班');
    let t2 = await tab({ storage: S });
    await go(t2, '#staff'); await click($(t2, '[data-staff-class="demo-B"]'), 40);
    ok(cls(t2) === 'demo-B', '主管分頁 2 切到 B 班');
    t1 = await reload(t1);
    ok(who(t1) === 'demo-admin' && cls(t1) === 'demo-A', `重新整理主管分頁 1：還是 A 班（實際 ${cls(t1)}）`);
    t2 = await reload(t2);
    ok(cls(t2) === 'demo-B', '重新整理主管分頁 2：還是 B 班');
    close(t1); close(t2);
  }

  console.log('換帳號：分頁 2 換成甲 → 分頁 1 馬上換成甲（關掉丙的作答），重新整理也是甲；換回丙 → 回到這個分頁的班');
  {
    const S = sharedStorage();
    let t1 = await tab({ storage: S }); await login(t1, 'demo-s3'); await toClass(t1, 'demo-B');
    await studyN(t1, 2);
    ok(gameOn(t1) && count(t1) === '3 / 5', '（準備）分頁 1 丙 B 班背誦做到 2/5');
    const t2 = await tab({ storage: S });
    await login(t2, 'demo-s1');
    await sleep(60);
    ok(who(t2) === 'demo-s1', '分頁 2 換成甲');
    ok(who(t1) === 'demo-s1', `分頁 1 沒重新整理也換成甲（整個瀏覽器同一個登入；實際 ${who(t1)}）`);
    ok(!gameOn(t1) && !/合成同學丙/.test(t1.d.body.textContent), '分頁 1 關掉丙的作答畫面，畫面上沒有丙的名字');
    ok($(t1, '#account-changed') || /已換成/.test(t1.d.body.textContent), '分頁 1 說明帳號已在別的分頁換掉');
    t1 = await reload(t1);
    ok(who(t1) === 'demo-s1' && cls(t1) === 'demo-A', `重新整理分頁 1：甲、甲自己的 A 班（實際 ${who(t1)}、${cls(t1)}）`);
    ok(t1.app.ctx.state.user.score === J(S, M.store.userDocKey('demo-s1')).score, '分數是甲自己的');
    await go(t1, '#today');
    ok(!$(t1, '#resume-note') && !/合成同學丙/.test(t1.d.body.textContent), '今日任務沒有接著丙的進度');
    // 換回丙：分頁 1 回到它自己用過的 B 班，接著 2/5
    await login(t2, 'demo-s3'); await sleep(60);
    ok(who(t1) === 'demo-s3' && cls(t1) === 'demo-B', `分頁 2 換回丙：分頁 1 回到這個分頁的 B 班（實際 ${who(t1)}、${cls(t1)}）`);
    t1 = await reload(t1);
    await go(t1, '#today'); await click($(t1, '#go'), 25);
    ok(cls(t1) === 'demo-B' && count(t1) === '3 / 5', `重新整理後接著做丙 B 班：3 / 5（實際 ${cls(t1)}、${count(t1)}）`);
    close(t1); close(t2);
  }

  console.log('別的分頁登出（重設）→ 這個分頁也回到選帳號');
  {
    const S = sharedStorage();
    const t1 = await tab({ storage: S }); await login(t1, 'demo-s2');
    const t2 = await tab({ storage: S });
    t2.app.ctx.restart(); await sleep(60);
    ok(!who(t1) && $(t1, '#login'), `分頁 2 登出：分頁 1 也沒有登入的人，回到選帳號（實際 ${who(t1)}）`);
    close(t1); close(t2);
  }

  ok(!jsErrors.length, '沒有 JS 錯誤' + (jsErrors.length ? '：' + jsErrors.slice(0, 3).join(' | ') : ''));
  console.log(`\n${pass} 通過、${fail} 失敗`);
  if (fail) { console.log('失敗：\n  ' + failures.join('\n  ')); process.exit(1); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
