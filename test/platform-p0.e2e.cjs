// P0 回歸測試（Playwright，真正的瀏覽器）：同一個瀏覽器（一個 context）開兩個分頁。390px 手機、1280px 桌機各跑一次，
// 而且跑兩種版本：repo 裡的原始檔（https://vm.test/platform/，page.route 供應）和打包好的單一 HTML（file://，tools/build-platform-single.cjs 先建好）。
//   P0-1：雙班學生丙兩個分頁，起始 200 分，A 班 +70、B 班 +50 → 320，兩班完成紀錄都在；同班兩個分頁只加一次分。
//   P0-2：考試中老師朗讀的開關按不了、按播放後共用儲存沒有答案；學生打 #teacher 被拒絕，別班老師、本班老師也看不到考試的字。
// 執行：node tools/build-platform-single.cjs && node test/platform-p0.e2e.cjs
//   PLATFORM_SINGLE＝單一 HTML 的路徑（預設 dist/platform-single.html）；VM_UI_SCREENSHOTS＝截圖資料夾
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const REPO = path.join(__dirname, '..');
const BASE = 'https://vm.test/platform/';
const SINGLE = path.resolve(process.env.PLATFORM_SINGLE || path.join(REPO, 'dist', 'platform-single.html'));
const TYPES = { '.html': 'text/html', '.mjs': 'application/javascript', '.js': 'application/javascript', '.css': 'text/css' };
const USER = uid => 'bhcsPlatform.v1.synthetic.user.' + uid;
const CUE = 'bhcsPlatform.v1.cue';

(async () => {
  if (!fs.existsSync(SINGLE)) throw new Error('找不到單一 HTML，請先跑 node tools/build-platform-single.cjs：' + SINGLE);
  const seed = await import(pathToFileURL(path.join(REPO, 'platform/data/synthetic-seed.mjs')).href);
  const { teachingSpellingBlocks } = await import(pathToFileURL(path.join(REPO, 'modules/syllables.js')).href);
  const { todayStr } = await import(pathToFileURL(path.join(REPO, 'modules/daily-task.js')).href);
  const byZh = zh => seed.WORDS.find(w => w.zh === zh), byEn = en => seed.WORDS.find(w => w.en === en), byId = id => seed.WORDS.find(w => w.id === id);
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
  const shots = process.env.VM_UI_SCREENSHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let count = 0;
  const step = async (name, fn) => { try { await fn(); count++; console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name); throw e; } };

  for (const build of ['source', 'single']) for (const width of [390, 1280]) {
    const url = build === 'source' ? BASE : pathToFileURL(SINGLE).href;
    console.log(`P0 ${build === 'source' ? '原始檔' : '單一 HTML（file://）'} ${width}px`);
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => {
      window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      const fake = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { window.__spoken = (window.__spoken || []).concat(u.text); setTimeout(() => u.onend && u.onend(), 30); } };
      Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
    });
    const external = [], problems = [];
    await context.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.protocol === 'file:') return route.continue();
      if (u.origin !== 'https://vm.test') { external.push(u.href); return route.fulfill({ status: 404, body: '' }); }
      let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (rel === 'platform/' || rel === 'platform') rel = 'platform/index.html';
      const file = path.join(REPO, rel);
      if (!file.startsWith(REPO + path.sep) || !/^(platform|modules)\//.test(rel) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    });
    const open = async () => {
      const p = await context.newPage();
      p.on('pageerror', e => problems.push('pageerror: ' + e.message));
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
      await p.goto(url); await p.locator('#view .card, #view .hero, #view .layout, #login').first().waitFor();
      return p;
    };
    const tag = build === 'source' ? 'src' : 'single';
    const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, `p0-${tag}-${name}-${width}.png`), fullPage: false }); };
    const hashTo = async (p, h) => { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(80); };
    const doc = (p, uid) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), USER(uid));
    const noSideScroll = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '畫面不能左右捲動');
    async function current(p) {
      return p.evaluate(() => {
        const q = document.querySelector('#q');
        if (q.querySelector('#sb-pool')) return { type: 'blocks', key: q.querySelector('.zh-line').textContent.trim() };
        if (q.querySelector('#ty') && q.querySelector('[data-prompt]')) return { type: 'type', key: q.querySelector('[data-prompt] b').textContent.trim() };
        if (q.querySelector('#ty')) return { type: 'spell', key: q.querySelector('.prompt.zh').textContent.trim() };
        return { type: 'mc', key: q.querySelector('.prompt').textContent.trim() };
      });
    }
    async function answer(p, right = true) {
      const c = await current(p), w = c.type === 'mc' ? byEn(c.key) : byZh(c.key);
      assert.ok(w, 'unknown word ' + c.key);
      if (c.type === 'mc') {
        const other = await p.evaluate(id => [...document.querySelectorAll('#q .opt')].find(b => b.dataset.v !== id).dataset.v, w.id);
        await p.click(`#q .opt[data-v="${right ? w.id : other}"]`);
      } else if (c.type === 'spell' || c.type === 'type') {
        if (c.type === 'type') { await p.click('#q [data-speak]'); await p.waitForFunction(() => !document.querySelector('#ty').disabled); }
        await p.fill('#ty', right ? w.en : w.en + 'x'); await p.click('#ty-ok');
      } else {
        await p.click('#q [data-speak]');
        await p.waitForFunction(() => [...document.querySelectorAll('#sb-pool .sb-chip')].every(b => !b.disabled));
        const parts = teachingSpellingBlocks(w.en), order = right ? parts : parts.slice().reverse();
        for (const x of order) await p.evaluate(s => [...document.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === s && !b.disabled).click(), x);
        await p.click('#sb-ok');
      }
      await p.locator('#g-next').waitFor();
      await p.click('#g-next');
      return { ...c, w };
    }
    const study = async p => {
      await hashTo(p, '#today'); await p.locator('#today-card').waitFor(); await p.click('#go');
      // 同班的另一個分頁已經背完時，這裡直接接著測驗（今日任務的接續狀態是帳號＋班級＋日期一格）
      await p.locator('#flash, #q').first().waitFor();
      while (await p.locator('#know').count()) await p.click('#know');
      await p.locator('.g-title', { hasText: '測驗' }).waitFor();
    };
    const quizAll = async p => {
      let n = 0;
      while (n < 20 && await p.locator('#game:not([hidden]) .g-title', { hasText: '測驗' }).count()) { await answer(p, true); n++; await p.waitForTimeout(20); }
      await p.locator('#today-result').waitFor();
      return n;
    };
    const today = todayStr(Date.now());

    await step('P0-1 丙兩個分頁：A 班 +70、B 班 +50 → 320，兩班完成紀錄都在', async () => {
      const pA = await open();
      await pA.click('[data-login="demo-s3"]'); await pA.locator('#home-points').waitFor();
      const pB = await open();
      await pB.locator('#class-switch [data-class="demo-B"]').click();
      await pB.waitForFunction(() => /合成 B 班/.test(document.querySelector('#who')?.textContent || ''));
      assert.equal((await doc(pA, 'demo-s3')).score, 200);
      await study(pA); await study(pB);
      const nA = await quizAll(pA), nB = await quizAll(pB);
      assert.equal(nA, 7); assert.equal(nB, 5);
      const U = await doc(pA, 'demo-s3');
      assert.equal(U.score, 320, '積分要是 320');
      assert.equal(U.daily_progress['demo-A_' + today]?.quizDone, true, 'A 班完成紀錄還在');
      assert.equal(U.daily_progress['demo-B_' + today]?.quizDone, true, 'B 班完成紀錄還在');
      assert.equal((await pA.locator('#r-gain').innerText()).trim(), '+70'); assert.equal((await pB.locator('#r-gain').innerText()).trim(), '+50');
      await noSideScroll(pA); await shot(pA, 'two-tabs-A'); await shot(pB, 'two-tabs-B');
      // 真正的重新整理：兩個分頁都還看得到結果，分數沒變
      await pA.reload(); await hashTo(pA, '#today'); await pA.locator('#today-result').waitFor();
      assert.equal((await doc(pA, 'demo-s3')).score, 320);
      await pA.close(); await pB.close();
    });

    await step('P0-1 甲同班兩個分頁都做完：只加一次分', async () => {
      const p1 = await open(); await hashTo(p1, '#login'); await p1.click('[data-login="demo-s1"]'); await p1.locator('#home-points').waitFor();
      const p2 = await open();
      await study(p1); await study(p2);
      const n = await quizAll(p1);
      const s1 = (await doc(p1, 'demo-s1')).score;
      assert.equal(s1, 120 + n * 10);
      await quizAll(p2);
      assert.equal((await doc(p2, 'demo-s1')).score, s1, '第二個分頁不再加分');
      await p1.close(); await p2.close();
    });

    await step('P0-2 考試中：老師朗讀按不了、共用儲存沒有答案、#teacher 都看不到', async () => {
      const p = await open(); await hashTo(p, '#login'); await p.click('[data-login="demo-s1"]'); await p.locator('#home-points').waitFor();
      await hashTo(p, '#course-cA1'); await p.locator('#all-on').click(); await p.locator('[data-mode="考試"]').click();
      const go = width < 1100 ? '#sb-go' : '#p-go';   // 手機用底部的開始列，桌機用右邊面板的按鈕
      await p.locator(go, { hasText: '開始考試' }).waitFor(); await p.click(go);
      await p.locator('#game:not([hidden]) #q').waitFor();
      const ex = await p.evaluate(() => JSON.parse(localStorage.getItem('bhcsPlatform.v1.course.demo-s1.demo-A.exam')));
      const ans = byId(ex.qs[1][0]).en;
      await answer(p, true);
      await p.locator('#q #ty').waitFor();
      await p.click('#g-tools');   // 遊戲中用上方列的「工具」
      assert.equal(await p.locator('#teacher-mode').isDisabled(), true, '考試中老師朗讀的開關按不了');
      assert.match(await p.locator('#tools-panel').innerText(), /考試中不能用老師朗讀/);
      await shot(p, 'exam-tools');
      await p.click('#tools-close');
      await p.click('#q [data-speak]'); await p.waitForFunction(() => !document.querySelector('#ty').disabled);
      const cue = await p.evaluate(k => localStorage.getItem(k), CUE);
      assert.ok(!cue || !cue.includes(ans), '共用儲存沒有考試答案');
      const p2 = await open(); await hashTo(p2, '#teacher');
      assert.ok(!(await p2.locator('body').innerText()).includes(ans), '第二個分頁（學生）看不到答案');
      await p2.locator('#teacher-refused').waitFor();
      await hashTo(p2, '#login'); await p2.click('[data-staff="demo-t2"]'); await hashTo(p2, '#teacher'); await p2.locator('#teacher-page, #teacher-refused').first().waitFor();
      assert.ok(!(await p2.locator('body').innerText()).includes(ans), '別班老師看不到答案');
      await hashTo(p2, '#login'); await p2.click('[data-staff="demo-t1"]'); await hashTo(p2, '#teacher'); await p2.locator('#teacher-page').waitFor();
      assert.ok(!(await p2.locator('body').innerText()).includes(ans), '本班老師也看不到考試的字');
      await shot(p2, 'teacher-during-exam');
      await p.close(); await p2.close();
    });
    await step('沒有頁面錯誤、沒有外部網路請求', async () => { assert.deepEqual(problems, []); assert.deepEqual(external, []); });
    await context.close();
  }
  await browser.close();
  console.log(`\n全部通過：${count} 項`);
})().catch(e => { console.error(e); process.exit(1); });
