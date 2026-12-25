// 班級選擇「每個分頁自己一份」（Playwright，真正的瀏覽器）：同一個瀏覽器（一個 context，localStorage 共用、sessionStorage 每個分頁一份）開兩個分頁。
// 390px 手機、1280px 桌機各跑一次，原始檔（https://vm.test/platform/）和打包好的單一 HTML（file://）都跑。
//   丙：分頁 1 A 班背誦 2/7，分頁 2 切 B 班；重新整理分頁 1 → A 班、2/7、同一批字；重新整理分頁 2 → B 班。
//   換帳號：分頁 2 換成甲 → 分頁 1 換成甲（關掉丙的作答，不顯示丙的東西），重新整理也是甲；換回丙 → 分頁 1 回到它自己的 B 班。
// 執行：node tools/build-platform-single.cjs && node test/platform-tab.e2e.cjs
//   PLATFORM_SINGLE＝單一 HTML 的路徑（預設 dist/platform-single.html）；VM_UI_SCREENSHOTS＝截圖資料夾
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const REPO = path.join(__dirname, '..');
const BASE = 'https://vm.test/platform/';
const SINGLE = path.resolve(process.env.PLATFORM_SINGLE || path.join(REPO, 'dist', 'platform-single.html'));
const TYPES = { '.html': 'text/html', '.mjs': 'application/javascript', '.js': 'application/javascript', '.css': 'text/css' };

(async () => {
  if (!fs.existsSync(SINGLE)) throw new Error('找不到單一 HTML，請先跑 node tools/build-platform-single.cjs：' + SINGLE);
  const { todayStr } = await import(pathToFileURL(path.join(REPO, 'modules/daily-task.js')).href);
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
  const shots = process.env.VM_UI_SCREENSHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let count = 0;
  const step = async (name, fn) => { try { await fn(); count++; console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name); throw e; } };

  for (const build of ['source', 'single']) for (const width of [390, 1280]) {
    const url = build === 'source' ? BASE : pathToFileURL(SINGLE).href;
    console.log(`分頁班級 ${build === 'source' ? '原始檔' : '單一 HTML（file://）'} ${width}px`);
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => {
      window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      const fake = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { setTimeout(() => u.onend && u.onend(), 30); } };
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
    const ready = p => p.locator('#view .card, #view .hero, #view .layout, #login').first().waitFor();
    const open = async () => {
      const p = await context.newPage();
      p.on('pageerror', e => problems.push('pageerror: ' + e.message));
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
      await p.goto(url); await ready(p);
      return p;
    };
    const reload = async p => { await p.reload(); await ready(p); };
    const tag = build === 'source' ? 'src' : 'single';
    const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, `tab-${tag}-${name}-${width}.png`), fullPage: false }); };
    const hashTo = async (p, h) => { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(80); };
    const who = p => p.evaluate(() => document.querySelector('#who')?.textContent || '');
    const today = todayStr(Date.now());
    const task = (p, uid, cid) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), `bhcsPlatform.v1.task.${uid}.${cid}.${today}`);
    const gcount = p => p.locator('#game:not([hidden]) .g-count').innerText();
    const studyN = async (p, n) => {
      await hashTo(p, '#today'); await p.locator('#today-card').waitFor(); await p.click('#go');
      await p.locator('#flash').waitFor();
      for (let k = 0; k < n; k++) await p.click('#know');
    };
    const login = async (p, uid) => { await hashTo(p, '#login'); await p.click(`[data-login="${uid}"]`); await p.locator('#home-points').waitFor(); };

    await step('丙：分頁 1 A 班背誦 2/7、分頁 2 切 B 班 → 重新整理分頁 1 回到 A 班 2/7，分頁 2 還是 B 班', async () => {
      const p1 = await open(); await login(p1, 'demo-s3');
      assert.match(await who(p1), /合成 A 班/);
      await studyN(p1, 2);
      assert.equal((await gcount(p1)).trim(), '3 / 7');
      const q1 = await task(p1, 'demo-s3', 'demo-A');
      assert.equal(q1.si, 2);
      const p2 = await open();
      assert.match(await who(p2), /合成同學丙.*合成 A 班/, '新分頁沒選過班：用最後用的班');
      await p2.locator('#class-switch [data-class="demo-B"]').click();
      await p2.waitForFunction(() => /合成 B 班/.test(document.querySelector('#who')?.textContent || ''));
      await studyN(p2, 1);
      assert.equal((await gcount(p2)).trim(), '2 / 5');
      await shot(p2, 'tab2-B');
      await reload(p1);
      assert.match(await who(p1), /合成同學丙.*合成 A 班/, '重新整理分頁 1 還是 A 班');
      await hashTo(p1, '#today'); await p1.locator('#today-card').waitFor();
      assert.match(await p1.locator('#resume-note').innerText(), /背誦第 3 張/);
      await p1.click('#go'); await p1.locator('#flash').waitFor();
      assert.equal((await gcount(p1)).trim(), '3 / 7');
      const q1b = await task(p1, 'demo-s3', 'demo-A');
      assert.deepEqual(q1b.queue, q1.queue, '同一批字、同一個順序');
      await shot(p1, 'tab1-A-resumed');
      await reload(p2);
      assert.match(await who(p2), /合成 B 班/, '重新整理分頁 2 還是 B 班');
      await hashTo(p2, '#today'); await p2.click('#go'); await p2.locator('#flash').waitFor();
      assert.equal((await gcount(p2)).trim(), '2 / 5');
      assert.ok(await p1.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '畫面不能左右捲動');
      await p1.close(); await p2.close();
    });

    await step('換帳號：分頁 2 換成甲 → 分頁 1 換成甲、不顯示丙；換回丙 → 分頁 1 回到它的 B 班', async () => {
      // 上一步留下的合成資料（丙 B 班背誦 1/5）先清掉，從頭開始
      const p1 = await open(); await p1.evaluate(() => localStorage.clear()); await reload(p1); await login(p1, 'demo-s3');
      await p1.locator('#class-switch [data-class="demo-B"]').click();
      await p1.waitForFunction(() => /合成 B 班/.test(document.querySelector('#who')?.textContent || ''));
      await studyN(p1, 2);
      assert.equal((await gcount(p1)).trim(), '3 / 5');
      const p2 = await open(); await login(p2, 'demo-s1');
      await p1.waitForFunction(() => /合成同學甲/.test(document.querySelector('#who')?.textContent || ''));
      assert.equal(await p1.locator('#game:not([hidden])').count(), 0, '分頁 1 的作答畫面關掉了');
      assert.ok(!(await p1.locator('body').innerText()).includes('合成同學丙'), '分頁 1 畫面上沒有丙');
      await p1.locator('#account-changed').waitFor();
      await shot(p1, 'account-changed');
      await reload(p1);
      assert.match(await who(p1), /合成同學甲.*合成 A 班/, '重新整理分頁 1：甲自己的 A 班');
      await hashTo(p1, '#today'); await p1.locator('#today-card').waitFor();
      assert.equal(await p1.locator('#resume-note').count(), 0, '沒有接著丙的進度');
      await login(p2, 'demo-s3');
      await p1.waitForFunction(() => /合成同學丙.*合成 B 班/.test(document.querySelector('#who')?.textContent || ''));
      await reload(p1);
      await hashTo(p1, '#today'); await p1.click('#go'); await p1.locator('#flash').waitFor();
      assert.equal((await gcount(p1)).trim(), '3 / 5', '丙 B 班接著 2/5');
      await p1.close(); await p2.close();
    });
    await step('沒有頁面錯誤、沒有外部網路請求', async () => { assert.deepEqual(problems, []); assert.deepEqual(external, []); });
    await context.close();
  }
  await browser.close();
  console.log(`\n全部通過：${count} 項`);
})().catch(e => { console.error(e); process.exit(1); });
