// 打包好的單一 HTML（tools/build-platform-single.cjs）在 jsdom 裡用 file:// 打開，只靠畫面操作跑 P0 的驗收案例：
//   丙兩個分頁（共用一份儲存）A 班 +70、B 班 +50 → 320；考試中工具的老師朗讀按不了、#teacher 拒絕學生、共用儲存沒有答案。
// jsdom 的 file:// 頁面沒有 localStorage，這裡塞一份兩個分頁共用的（像真的瀏覽器，寫入時通知另一個分頁）。真正的瀏覽器版在 test/platform-p0.e2e.cjs。
//   NODE_PATH=/path/to/node_modules node test/platform-single-flow.cjs [單一 HTML 路徑]   （預設 dist/platform-single.html）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const REPO = path.join(__dirname, '..');
const FILE = path.resolve(process.argv[2] || process.env.PLATFORM_SINGLE || path.join(REPO, 'dist', 'platform-single.html'));
const html = fs.readFileSync(FILE, 'utf8');
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('  ✓ ' + m); };
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function shared() {
  const m = new Map(), wins = new Set();
  return {
    get: k => (m.has(k) ? m.get(k) : null),
    forWindow(w) {
      wins.add(w);
      const note = (key, newValue) => wins.forEach(o => { if (o !== w) { const e = new o.Event('storage'); Object.assign(e, { key, newValue }); o.setTimeout(() => o.dispatchEvent(e), 0); } });
      return { getItem: k => (m.has(String(k)) ? m.get(String(k)) : null), setItem(k, v) { m.set(String(k), String(v)); note(String(k), String(v)); }, removeItem(k) { m.delete(String(k)); note(String(k), null); },
        key: i => [...m.keys()][i] ?? null, clear: () => m.clear(), get length() { return m.size; } };
    },
    all: () => [...m.values()].join('\n'),
  };
}
async function tab(S) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e.message)); vc.on('error', (...a) => errors.push(a.map(String).join(' ')));
  const t = { spoken: [] };
  const dom = new JSDOM(html, { url: pathToFileURL(FILE).href, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    const ls = S.forWindow(w);
    Object.defineProperty(w, 'localStorage', { configurable: true, get: () => ls });
    w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
    w.fetch = () => { throw Error('network used'); };
    w.SpeechSynthesisUtterance = function (x) { this.text = x; };
    w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
  } });
  Object.assign(t, { dom, w: dom.window, d: dom.window.document });
  await sleep(60);
  return t;
}
const $ = (t, s) => t.d.querySelector(s);
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const click = async (el, ms = 20) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h) => { t.w.location.hash = h; await sleep(50); };
// 畫面上的字（不算內嵌的 <script>：單一 HTML 的程式碼裡本來就有合成單字）
const pageText = t => [...t.d.body.children].filter(e => e.tagName !== 'SCRIPT').map(e => e.textContent).join(' ');
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;

(async () => {
  const seed = await import(pathToFileURL(path.join(REPO, 'platform/data/synthetic-seed.mjs')).href);
  const syl = await import(pathToFileURL(path.join(REPO, 'modules/syllables.js')).href);
  const { todayStr } = await import(pathToFileURL(path.join(REPO, 'modules/daily-task.js')).href);
  const byZh = zh => seed.WORDS.find(w => w.zh === zh), byEn = en => seed.WORDS.find(w => w.en === en), byId = id => seed.WORDS.find(w => w.id === id);
  async function answer(t) {
    const q = $(t, '#q');
    if (q.querySelector('#sb-pool')) {
      const w = byZh(q.querySelector('.zh-line').textContent.trim());
      await click(q.querySelector('[data-speak]'), 30);
      for (const p of syl.teachingSpellingBlocks(w.en)) await click([...q.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p && !b.disabled), 3);
      await click($(t, '#sb-ok'));
    } else if (q.querySelector('#ty')) {
      const zh = (q.querySelector('[data-prompt] b') || q.querySelector('.prompt.zh')).textContent.trim();
      if (q.querySelector('[data-speak]')) await click(q.querySelector('[data-speak]'), 30);
      q.querySelector('#ty').value = byZh(zh).en; await click($(t, '#ty-ok'));
    } else {
      const w = byEn(q.querySelector('.prompt').textContent.trim());
      await click([...q.querySelectorAll('.opt')].find(b => b.dataset.v === w.id));
    }
    await click($(t, '#g-next'), 30);
  }
  async function today(t) {
    await go(t, '#today'); await click($(t, '#go'), 30);
    while ($(t, '#know')) await click($(t, '#know'));
    let n = 0; while (gameOn(t) && /測驗/.test(txt(t, '.g-title')) && n < 20) { await answer(t); n++; }
    await sleep(60);
    return n;
  }
  const day = todayStr(Date.now());
  console.log('單一 HTML（file://）：' + FILE);
  {
    const S = shared();
    const a = await tab(S);
    ok($(a, '#login') && a.d.querySelectorAll('[data-login]').length === 5, '打得開：合成帳號選擇畫面（沒有讀任何旁邊的檔案）');
    await click($(a, '[data-login="demo-s3"]'), 60);
    const b = await tab(S);
    await click($(b, '#class-switch [data-class="demo-B"]'), 60);
    ok(/合成 A 班/.test(txt(a, '#who')) && /合成 B 班/.test(txt(b, '#who')), '丙：一個分頁 A 班、一個分頁 B 班');
    await go(a, '#today'); await click($(a, '#go'), 30); while ($(a, '#know')) await click($(a, '#know'));
    await go(b, '#today'); await click($(b, '#go'), 30); while ($(b, '#know')) await click($(b, '#know'));
    let nA = 0; while (gameOn(a) && /測驗/.test(txt(a, '.g-title')) && nA < 20) { await answer(a); nA++; }
    let nB = 0; while (gameOn(b) && /測驗/.test(txt(b, '.g-title')) && nB < 20) { await answer(b); nB++; }
    await sleep(80);
    const U = JSON.parse(S.get('bhcsPlatform.v1.synthetic.user.demo-s3'));
    ok(nA === 7 && nB === 5 && U.score === 320, `A 班 ${nA} 題、B 班 ${nB} 題全對：積分 320（實際 ${U.score}）`);
    ok(U.daily_progress['demo-A_' + day]?.quizDone && U.daily_progress['demo-B_' + day]?.quizDone, '兩班的完成紀錄都在');
    await go(a, '#home');
    ok(txt(a, '#home-points') === '320', 'A 分頁首頁顯示最新的 320 分');
    a.w.close(); b.w.close();
  }
  {
    const S = shared();
    const s = await tab(S); await click($(s, '[data-login="demo-s1"]'), 60);
    await go(s, '#course-cA1'); await click($(s, '#all-on')); await click($(s, '[data-mode="考試"]')); await click($(s, '#sb-go'), 40);
    const ex = JSON.parse(S.get('bhcsPlatform.v1.course.demo-s1.demo-A.exam'));
    const ans = byId(ex.qs[1][0]).en;
    await answer(s);
    await click($(s, '#tools-btn'));
    ok($(s, '#teacher-mode').disabled && /考試中不能用老師朗讀/.test(txt(s, '#tools-panel')), '考試中：工具的老師朗讀按不了');
    await click($(s, '#tools-close'));
    await click($(s, '#q [data-speak]'), 30);
    ok(s.spoken.at(-1) === ans && !$(s, '#ty').disabled, '考試題目用裝置語音唸，播完才解鎖');
    ok(!S.all().includes('"' + ans + '"'), '共用儲存裡沒有考試答案');
    const s2 = await tab(S); await go(s2, '#teacher'); await sleep(40);
    ok($(s2, '#teacher-refused') && !pageText(s2).includes(ans), '第二個分頁（學生）打 #teacher：拒絕，沒有答案');
    s.w.close(); s2.w.close();
  }
  ok(errors.length === 0, '沒有 JavaScript 錯誤' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
