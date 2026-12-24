// 新平台學生端的瀏覽器測試（Playwright）：390px 手機、1280px 桌機各跑一次完整的今日任務，以及課程練習的一種練習、一種遊戲、一場考試（考到一半真正重新整理），
// 自然拼讀的路線、第 9 堂和換音列車（做到一半真正重新整理）、陌生字救援作答前不洩漏答案，
// 中途用真正的 page.reload() 重新整理（背誦、測驗、訂正各一次），檢查接續、不重複加分、完成後重整仍看得到結果。
// 第 4 批：我的學習（單字本搜尋、加入複習本、錯字本、積分與考試、排名、成就、拼讀技能）和老師端（T1 只看 A 班、課程指派草稿真正重新整理還在、主管看全部）。
// 換頁以後畫面是非同步重畫的（要先讀資料）：每一步都等「新內容」出現（data-tab、data-page、特定文字），不是只等元素存在。
// 檔案用 page.route 從 repo 直接供應，不連網路、不碰 Firebase；瀏覽器語音換成假的（播完就觸發 onend）。
// 執行：npm i -D playwright && npx playwright install chromium && node test/platform.e2e.cjs   （VM_UI_SCREENSHOTS＝截圖資料夾）
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const REPO = path.join(__dirname, '..');
const BASE = 'https://vm.test/platform/';
const TYPES = { '.html': 'text/html', '.mjs': 'application/javascript', '.js': 'application/javascript', '.css': 'text/css' };

(async () => {
  const seed = await import(pathToFileURL(path.join(REPO, 'platform/data/synthetic-seed.mjs')).href);
  const { teachingSpellingBlocks } = await import(pathToFileURL(path.join(REPO, 'modules/syllables.js')).href);
  const byZh = zh => seed.WORDS.find(w => w.zh === zh), byEn = en => seed.WORDS.find(w => w.en === en);
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
  const shots = process.env.VM_UI_SCREENSHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let count = 0;
  const step = async (name, fn) => { try { await fn(); count++; console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name); throw e; } };

  for (const width of [390, 1280]) {
    console.log(`今日任務 ${width}px`);
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', e => problems.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
    await page.addInitScript(() => {
      window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      const fake = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { window.__spoken = (window.__spoken || []).concat(u.text); setTimeout(() => u.onend && u.onend(), 30); } };
      Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
    });
    const external = [];
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.origin !== 'https://vm.test') { external.push(u.href); return route.fulfill({ status: 404, body: '' }); }
      let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (rel === 'platform/' || rel === 'platform') rel = 'platform/index.html';
      const file = path.join(REPO, rel);
      if (!file.startsWith(REPO + path.sep) || !/^(platform|modules)\//.test(rel) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    });
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `platform-${name}-${width}.png`), fullPage: false }); };
    const noSideScroll = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '畫面不能左右捲動');
    const score = () => page.evaluate(() => JSON.parse(localStorage.getItem('bhcsPlatform.v1.synthetic.user.demo-s1')).score);
    const writes = () => page.evaluate(() => JSON.parse(localStorage.getItem('bhcsPlatform.v1.synthetic.writes.demo-s1') || '[]').length);
    const text = sel => page.locator(sel).innerText();
    const openToday = async () => { await page.evaluate(() => { location.hash = '#today'; }); await page.locator('#today-card, #today-result').first().waitFor(); };
    const realReload = async () => { await page.reload(); await page.locator('#view .card, #view .hero, #view .layout').first().waitFor(); await openToday(); };
    async function current() {
      return page.evaluate(() => {
        const q = document.querySelector('#q');
        if (q.querySelector('#sb-pool')) return { type: 'blocks', key: q.querySelector('.zh-line').textContent.trim() };
        if (q.querySelector('#ty')) return { type: 'spell', key: q.querySelector('.prompt.zh').textContent.trim() };
        return { type: 'mc', key: q.querySelector('.prompt').textContent.trim() };
      });
    }
    async function answer(right, { next = true } = {}) {
      const c = await current(), w = c.type === 'mc' ? byEn(c.key) : byZh(c.key);
      assert.ok(w, 'unknown word ' + c.key);
      if (c.type === 'mc') {
        const other = await page.evaluate(id => [...document.querySelectorAll('#q .opt')].find(b => b.dataset.v !== id).dataset.v, w.id);
        await page.click(`#q .opt[data-v="${right ? w.id : other}"]`);
      } else if (c.type === 'spell') {
        await page.fill('#ty', right ? w.en : w.en + 'x'); await page.click('#ty-ok');
      } else {
        await page.click('#q [data-speak]');
        await page.waitForFunction(() => [...document.querySelectorAll('#sb-pool .sb-chip')].every(b => !b.disabled));
        const parts = teachingSpellingBlocks(w.en), order = right ? parts : parts.slice().reverse();
        for (const p of order) await page.evaluate(x => [...document.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === x && !b.disabled).click(), p);
        await page.click('#sb-ok');
      }
      await page.locator(`#q .feedback.${right ? 'ok' : 'bad'}`).waitFor();
      if (next) await page.click('#g-next');
      return { ...c, w };
    }

    await page.goto(BASE);
    await step('合成帳號選擇畫面', async () => { await page.locator('#login').waitFor(); assert.equal(await page.locator('[data-login]').count(), 5); assert.equal(await page.locator('[data-staff]').count(), 3); await noSideScroll(); await shot('login'); });
    await step('首頁：積分、書背入口、導覽', async () => {
      await page.click('[data-login="demo-s1"]');
      await page.locator('#home-points').waitFor();
      assert.equal(await text('#home-points'), '120');
      assert.equal(await page.locator('#spines .spine').count(), 4);
      assert.equal(await page.locator(width < 761 ? '#bottomnav a' : '#topnav a').first().isVisible(), true, width < 761 ? '手機用底部導覽' : '桌機用上方分頁');
      await noSideScroll(); await shot('home');
    });
    await step('今日任務總覽', async () => { await openToday(); assert.match(await text('#today-card'), /新字 4[\s\S]*複習 4/); await noSideScroll(); await shot('today'); });
    let forgot;
    await step('背誦：還不熟、重新整理後從第 3 張接著背', async () => {
      await page.click('#go'); await page.locator('#flash').waitFor();
      forgot = (await text('#flash .en')).trim();
      await shot('study');
      await page.click('#again'); await page.click('#know');
      assert.match(await text('.g-chip'), /第 3 張/);
      await realReload();
      assert.match(await text('#resume-note'), /背誦第 3 張/);
      await page.click('#go'); assert.match(await text('.g-chip'), /第 3 張/);
      for (let k = 0; k < 7; k++) await page.click('#know');
      await page.locator('.g-count', { hasText: '1 / 8' }).waitFor();
      assert.equal(await writes(), 1, '背完寫入 1 次');
    });
    const wrong = [];
    await step('測驗：答完還沒按下一題就重新整理，從下一題接著考', async () => {
      for (let k = 0; k < 3; k++) { const c = await answer(k !== 1); if (k === 1) wrong.push(c.w.en); if (k === 0) await shot('quiz'); }
      await answer(true, { next: false });
      await realReload();
      assert.match(await text('#resume-note'), /測驗第 5 \/ 8 題/);
      await page.click('#go'); assert.equal((await text('.g-count')).trim(), '5 / 8');
      let blocksShot = false;
      for (let k = 4; k < 8; k++) {
        if (!blocksShot && (await current()).type === 'blocks') { blocksShot = true; await shot('blocks'); }
        const c = await answer(k !== 6); if (k === 6) wrong.push(c.w.en);
      }
      assert.equal(await writes(), 1, '測驗沒有每題寫入');
    });
    await step('訂正：訂正好的字重新整理後不再出現', async () => {
      await page.locator('#fix-card').waitFor(); assert.match(await text('#fix-card'), /訂正 2 個字/);
      await page.click('#go');
      const first = await answer(true);
      await realReload();
      assert.match(await text('#resume-note'), /訂正還有 1 個字/);
      await page.click('#go');
      const c = await current(), w = c.type === 'mc' ? byEn(c.key) : byZh(c.key);
      assert.notEqual(w.en, first.w.en); assert.ok(wrong.includes(w.en));
      await answer(false); await answer(true);
    });
    await step('結果：第一次答對 6 / 8、+60，積分 180、只寫 2 次', async () => {
      await page.locator('#today-result').waitFor();
      assert.match(await text('#r-first'), /6 \/ 8/); assert.equal((await text('#r-gain')).trim(), '+60');
      assert.equal(await score(), 180); assert.equal(await writes(), 2);
      await noSideScroll(); await shot('result');
    });
    await step('完成後重新整理：結果和明細還在，不重複加分', async () => {
      await realReload();
      await page.locator('#today-result').waitFor();
      assert.equal(await page.locator('#today-items li').count(), 8);
      for (const en of wrong) assert.match(await text(`#today-items li[data-word="${en}"]`), /答錯・已訂正/);
      assert.equal(await score(), 180); assert.equal(await writes(), 2);
      const sr = await page.evaluate(id => JSON.parse(localStorage.getItem('bhcsPlatform.v1.synthetic.user.demo-s1')).sr['demo-A_' + id], byEn(forgot).id);
      assert.equal(sr.level, 0, '還不熟的新字明天再來');
    });
    await step('換帳號：乙看不到甲的結果', async () => {
      await page.evaluate(() => { location.hash = '#login'; }); await page.click('[data-login="demo-s2"]');
      await page.locator('#home-points').waitFor(); assert.equal(await text('#home-points'), '80');
      await openToday(); assert.equal(await page.locator('#today-result').count(), 0);
      assert.doesNotMatch(await text('#today-card'), /basket|apple/);
    });
    // ── 課程練習（第 2 批）：一種練習、一種遊戲、一場考試；考到一半真正重新整理 ──
    const mobile = width < 1100;
    const kv = key => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);
    const examsOf = () => kv('bhcsPlatform.v1.synthetic.exams.demo-s1').then(v => v || {});
    async function cq() {
      return page.evaluate(() => {
        const q = document.querySelector('#q'), zh = () => q.querySelector('[data-prompt] b').textContent.trim();
        if (q.querySelector('#sb-pool')) return { type: 'blocks', key: q.querySelector('.zh-line').textContent.trim(), by: 'zh' };
        if (q.querySelector('#ty') && q.querySelector('[data-prompt]')) return { type: 'type', key: zh(), by: 'zh' };
        if (q.querySelector('#ty')) return { type: 'spell', key: q.querySelector('.prompt.zh').textContent.trim(), by: 'zh' };
        if (q.querySelector('.tile.key')) return { type: 'hang', key: zh(), by: 'zh' };
        if (q.querySelector('.opt') && q.querySelector('[data-prompt]')) return { type: 'pic', key: zh(), by: 'zh' };
        return { type: 'mc', key: q.querySelector('.prompt').textContent.trim(), by: 'en' };
      });
    }
    async function courseAnswer(right, { next = true, exam = false } = {}) {
      await page.locator('#q .feedback').waitFor();
      const c = await cq(), w = c.by === 'en' ? byEn(c.key) : byZh(c.key);
      assert.ok(w, 'unknown word ' + c.key);
      if (c.type === 'mc' || c.type === 'pic') {
        const other = await page.evaluate(id => [...document.querySelectorAll('#q .opt')].find(b => b.dataset.v !== id).dataset.v, w.id);
        await page.click(`#q .opt[data-v="${right ? w.id : other}"]`);
      } else if (c.type === 'type' || c.type === 'spell') {
        if (c.type === 'type') { await page.click('#q [data-speak]'); await page.locator('#ty:not([disabled])').waitFor(); }
        await page.fill('#ty', right ? w.en : w.en + 'x'); await page.click('#ty-ok');
      } else if (c.type === 'blocks') {
        await page.click('#q [data-speak]');
        await page.waitForFunction(() => [...document.querySelectorAll('#sb-pool .sb-chip')].every(b => !b.disabled));
        const parts = teachingSpellingBlocks(w.en), order = right ? parts : parts.slice().reverse();
        for (const p of order) await page.evaluate(x => [...document.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === x && !b.disabled).click(), p);
        await page.click('#sb-ok');
      } else {
        const ls = right ? [...new Set(w.en)] : 'qjxzvykw'.split('').filter(l => !w.en.includes(l)).slice(0, 6);
        for (const l of ls) await page.click(`#q .tile.key[data-l="${l}"]`);
      }
      if (exam) { await page.locator('#q .feedback', { hasText: '已作答' }).waitFor(); assert.equal(await page.locator('#q .opt.ok, #q .opt.bad, #q .spell-in.ok, #q .spell-in.no, #q .feedback.ok, #q .feedback.bad').count(), 0, '考試不顯示對錯'); }
      else await page.locator(`#q .feedback.${right ? 'ok' : 'bad'}`).waitFor();
      if (next) await page.click('#g-next');
      return { ...c, w };
    }
    const openCourse = async () => { await page.evaluate(() => { location.hash = '#course-cA1'; }); await page.locator('#sel-title').waitFor(); };
    const chooseGame = async key => {
      if (mobile) { await page.click('#sb-pick'); await page.click(`.modal [data-game="${key}"]`); }
      else await page.click(`#sel-panel [data-game="${key}"]`);
      await page.locator('#game:not([hidden]) #q').waitFor();
    };
    let before;
    await step('課程練習：選課本、單元，鎖住別班的課本', async () => {
      await page.evaluate(() => { location.hash = '#login'; }); await page.click('[data-login="demo-s1"]'); await page.locator('#home-points').waitFor();
      before = { score: await score(), writes: await writes() };
      await openCourse();
      assert.equal(await page.locator('#spines .spine.locked').count(), 2);
      assert.match(await text('#sel-title'), /已選 1 課、5 個單字/);
      await noSideScroll(); await shot('course');
    });
    await step('課程練習：看中文選字（這組字沒有圖卡）5 題錯 1 題，結果列出每一題', async () => {
      await chooseGame('p:pic');
      await page.locator('#q [data-prompt="zh"]').waitFor(); await noSideScroll(); await shot('practice');
      assert.equal((await text('.g-title')).trim(), '看中文選字');
      for (let k = 0; k < 5; k++) await courseAnswer(k !== 2);
      await page.locator('#course-result').waitFor();
      assert.match(await text('#cr-score'), /4 \/ 5/); assert.equal(await page.locator('#course-items li').count(), 5);
      await shot('practice-result'); await page.click('#menu'); await page.locator('#sel-title').waitFor();
    });
    await step('P1-5：有圖卡的字是看圖選字，中文看答案時才出現；沒有圖的單元不列中文設定', async () => {
      await page.evaluate(() => { location.hash = '#course-cS'; }); await page.locator('#sel-title').waitFor();
      assert.equal(await page.locator('#o-zh').count(), 0); assert.match(await text('#o-zh-note'), /沒有圖卡/);
      await page.click('#clear'); await page.click('.unit[data-unit="u3"]');
      await page.locator('#o-zh').waitFor();
      await chooseGame('p:pic');
      await page.locator('#q [data-prompt="pic"] .pic-svg').waitFor();
      assert.equal((await text('.g-title')).trim(), '看圖選字');
      assert.equal(await page.locator('#q [data-prompt] b').count(), 0, '作答前沒有中文');
      await noSideScroll(); await shot('picture-question');
      await page.click('#g-back'); await page.locator('#sel-title').waitFor();
      await page.click('[data-drop="practice"]'); await page.locator('#sel-title').waitFor();
      await openCourse();
    });
    await step('課程練習：遊戲（猜字母）5 題全對', async () => {
      await chooseGame('g:hang');
      await page.locator('#q .tile.key').first().waitFor(); await noSideScroll(); await shot('game');
      for (let k = 0; k < 5; k++) await courseAnswer(true);
      await page.locator('#course-result').waitFor(); assert.match(await text('#cr-score'), /5 \/ 5/);
      await page.click('#menu'); await page.locator('#sel-title').waitFor();
    });
    await step('考試：考到第 3 題重新整理，接著考同一場（同一個考試 ID），考完只寫一筆', async () => {
      await page.click('[data-mode="考試"]');
      await page.locator(mobile ? '#sb-go' : '#p-go', { hasText: '開始考試' }).waitFor();
      await page.click(mobile ? '#sb-go' : '#p-go');
      await page.locator('#game:not([hidden]) #q').waitFor();
      const id0 = (await kv('bhcsPlatform.v1.course.demo-s1.demo-A.exam')).examId;
      assert.match(id0, /^demo-s1_[A-Za-z0-9]{16}$/);
      await shot('exam');
      await courseAnswer(true, { exam: true }); await courseAnswer(false, { exam: true }); await courseAnswer(true, { exam: true, next: false });
      await page.reload();
      await page.locator('#view .card, #view .hero, #view .layout').first().waitFor();
      await page.evaluate(() => { location.hash = '#course-cA1'; });
      await page.locator('#resume-exam').waitFor();
      assert.match(await text('#resume-exam'), /第 4 \/ 5 題/);
      await page.click('[data-resume="exam"]');
      await page.locator('.g-count', { hasText: '4 / 5' }).waitFor();
      assert.equal((await kv('bhcsPlatform.v1.course.demo-s1.demo-A.exam')).examId, id0);
      await courseAnswer(true, { exam: true }); await courseAnswer(true, { exam: true });
      await page.locator('#course-result').waitFor();
      assert.match(await text('#cr-score'), /4 \/ 5/);
      const E = await examsOf();
      assert.deepEqual(Object.keys(E), [id0]);
      assert.deepEqual(Object.keys(E[id0]).sort(), ['classId', 'completedAt', 'correct', 'courseId', 'range', 'studentId', 'total', 'wrongIds']);
      assert.equal(E[id0].correct, 4); assert.equal(E[id0].total, 5); assert.equal(E[id0].wrongIds.length, 1);
      await noSideScroll(); await shot('exam-result');
      await page.click('#menu'); await page.locator('#sel-title').waitFor();
      await page.click('[data-mode="練習"]');
    });
    await step('課程練習、遊戲、考試都不加分、不寫學生資料', async () => {
      assert.equal(await score(), before.score); assert.equal(await writes(), before.writes);
    });
    // ── 自然拼讀（第 3 批）：路線、這一堂、換音列車做到一半真正重新整理；陌生字救援作答前沒有答案 ──
    const phRun = sk => kv(`bhcsPlatform.v1.phonics.demo-s1.demo-A.L9.${sk}`);
    async function phSwap(right, { next = true } = {}) {
      const run = await phRun('swap'), k = run.keys[run.att.findIndex(a => !a.done)], i = +k.slice(1), ch = seed.PHONICS_LESSONS[9].swap;
      const from = ch[i - 1].en, to = ch[i].en, j = [...from].findIndex((c, x) => c !== to[x]);
      await page.click('#q [data-speak]');
      await page.waitForFunction(() => [...document.querySelectorAll('#q [data-answer]')].every(b => !b.disabled));
      await page.click(`#q .car[data-car="${j}"]`);
      if (!right) { const bad = 'bdfgklnprstvwz'.split('').find(l => l !== to[j] && l !== from[j]); await page.click(`#q .tile[data-l="${bad}"]`); await page.locator('#q .feedback.bad').waitFor(); }
      await page.click(`#q .tile[data-l="${to[j]}"]`);
      await page.locator('#q .feedback.ok').waitFor();
      if (next) await page.click('#g-next');
    }
    await step('自然拼讀：40 堂路線和第 9 堂（先學、練習、挑戰）', async () => {
      await page.evaluate(() => { location.hash = '#phonics'; }); await page.locator('#ph-lessons').waitFor();
      assert.equal(await page.locator('#ph-lessons .lesson').count(), 8);
      assert.equal(await page.locator('#ph-lessons .lesson:not(.locked)').count(), 8, 'A 班：第 2 段 8 堂都有字（P1-3）');
      await noSideScroll(); await shot('phonics-route');
      await page.evaluate(() => { location.hash = '#phonics-9'; }); await page.locator('#ph-lesson').waitFor();
      assert.match(await text('#ph-same'), /第 9 堂 短 a」/);
      assert.match(await text('[data-status="check"]'), /只能練習/);
      await noSideScroll(); await shot('phonics-lesson');
    });
    await step('換音列車：答錯一次，做到第 3 題真正重新整理，接著做完；拼讀技能記下、不加分', async () => {
      await page.click('[data-st="swap"]'); await page.locator('#game:not([hidden]) .train').waitFor();
      await noSideScroll(); await shot('phonics-swap');
      await phSwap(false); await phSwap(true, { next: false });
      await page.reload();
      await page.locator('#game:not([hidden]) .train').waitFor();
      assert.match(await text('.g-count'), /3 \/ 4/);
      const r = await phRun('swap'); assert.equal(r.att[0].first, false); assert.equal(r.att[0].tries, 2);
      await phSwap(true); await phSwap(true);
      await page.locator('#ph-result').waitFor();
      assert.match(await text('#ph-first'), /第一次就答對 3 \/ 4/);
      await noSideScroll(); await shot('phonics-result');
      // P1：做完以後真正重新整理，還是同一個結果畫面（以前會回到第 1 題）；只有「再做一次」才開新的一輪
      await page.reload();
      await page.locator('#game:not([hidden]) #ph-result').waitFor();
      assert.match(await text('#ph-first'), /第一次就答對 3 \/ 4/);
      assert.equal((await phRun('swap')).phase, 'result');
      const p = await kv('bhcsPlatform.v1.synthetic.skills.demo-s1.demo-A');
      assert.deepEqual(p.lessons['9'].swap.first, { s1: false, s2: true, s3: true, s4: true });
      // 站上的畫面下面原本就有這一堂的頁面（重新整理時先畫的），回這一堂會重新讀拼讀技能再畫一次：等新的畫面
      await page.click('#menu'); await page.locator('#game[hidden]').waitFor({ state: 'attached' });
      await page.waitForFunction(() => /1 \/ 5 項/.test(document.querySelector('#ph-skills')?.textContent || ''));
      assert.match(await text('#ph-skills'), /1 \/ 5 項/);
      assert.equal(await score(), before.score); assert.equal(await writes(), before.writes);
    });
    await step('陌生字救援：還沒確認的字母音不計成績；作答前畫面沒有拼法、中文、圖', async () => {
      await page.click('[data-st="check"]'); await page.locator('#game:not([hidden]) #ph').waitFor();
      assert.equal((await text('#ph-unscored')).trim(), '這個音還沒確認，不計成績');
      const leak = await page.evaluate(words => { const g = document.querySelector('#game'); const attrs = [...g.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.value)).join(' ');
        return words.filter(w => (w.zh && g.innerText.includes(w.zh)) || new RegExp('\\b' + w.en + '\\b').test(g.innerText) || attrs.includes(w.en)).map(w => w.en).concat(g.querySelector('svg, img, [data-say]') ? ['media'] : []); }, seed.PHONICS_LESSONS[9].rescue);
      assert.deepEqual(leak, []);
      await noSideScroll(); await shot('phonics-rescue');
      await page.click('#g-back'); await page.locator('#ph-lesson').waitFor();
    });
    await step('P1-3：40 堂的站照每堂目的（第 1 堂字母名還是字母音、第 20 堂拼法分類、第 35 堂拆音節（聽到幾拍）、拼字切塊（照拼讀規則切））；沒有的站寫原因', async () => {
      for (const [n, st, sel, name] of [[1, 'name', '#q .ph-opts', 'phonics-name'], [20, 'sort', '#q .ph-opts', 'phonics-sort'], [35, 'syll', '#beat-opts', 'phonics-syll'], [35, 'cut', '#syl-board', 'phonics-cut']]) {
        await page.evaluate(h => { location.hash = h; }, `#phonics-${n}`); await page.locator(`#ph-lesson [data-st="${st}"]`).waitFor();
        assert.ok(await page.locator('#ph-off li').count() >= 1, `第 ${n} 堂寫了沒有的站`);
        await page.click(`[data-st="${st}"]`); await page.locator(`#game:not([hidden]) ${sel}`).waitFor();
        await noSideScroll(); await shot(name);
        await page.click('#g-back'); await page.locator('#ph-lesson').waitFor();
      }
      assert.equal(await score(), before.score); assert.equal(await writes(), before.writes);
    });
    // ── 我的學習（第 4 批）：前面做過的今日任務、考試、換音列車都要出現在對的地方 ──
    const hashTo = h => page.evaluate(x => { location.hash = x; }, h);
    // 等這一頁真的重畫好：#me 的 data-tab 對了，而且（有給的話）某個元素的文字符合
    const meTab = async (tab, sel, re) => {
      await page.waitForFunction(([t, s, r]) => { const m = document.querySelector('#me'); if (!m || m.dataset.tab !== t) return false; if (!s) return true; const e = document.querySelector(s); return !!e && new RegExp(r).test(e.textContent); }, [tab, sel || '', re ? re.source : '']);
    };
    await step('我的學習：單字本搜尋（打字不寫入），加入複習本寫一次', async () => {
      await hashTo('#me'); await meTab('book', '#book-title', /已學 \d+ 字/);
      await noSideScroll(); await shot('me-book');
      const w0 = await writes();
      await page.fill('#book-q', 'cat');
      await page.waitForFunction(() => /搜尋「cat」/.test(document.querySelector('#book-title')?.textContent || ''));
      assert.equal(await writes(), w0, '打字不寫入');
      const inNb = await page.locator('#book-list [data-word="cat"] [data-nb="del"]').count();
      await page.click(`#book-list [data-word="cat"] [data-nb="${inNb ? 'del' : 'add'}"]`);
      await page.locator(`#book-list [data-word="cat"] [data-nb="${inNb ? 'add' : 'del'}"]`).waitFor();
      assert.equal(await writes(), w0 + 1, '加入／移出複習本寫一次');
      await shot('me-search');
      await hashTo('#me-notebook'); await meTab('notebook', '#nb-title', /複習本 \d+ 個字/);
      await noSideScroll(); await shot('me-notebook');
    });
    await step('我的學習：錯字本（待訂正、複習排程、錯題紀錄分開）', async () => {
      await hashTo('#me-wrong'); await meTab('wrong', '#mistakes', /今日任務/);
      for (const en of wrong) assert.match(await text('#mistakes'), new RegExp(en));
      assert.match(await text('#mistakes'), /課程考試/);
      assert.equal(await page.locator('#pending li').count() + await page.locator('#pending-empty').count() > 0, true);
      await page.locator('#review-buckets').waitFor();
      await noSideScroll(); await shot('me-wrong');
    });
    await step('我的學習：積分與考試（只有自己這一場）、排名（名字遮過）、成就、拼讀技能', async () => {
      await hashTo('#me-points'); await meTab('points', '#me-score', /正式積分 \d+/);
      assert.equal(await text('#me-score'), '正式積分 ' + (await score()));
      assert.match(await text('#score-sources'), /自由測驗/); assert.match(await text('#score-sources'), /文法練習/);
      assert.equal(await page.locator('#me-exams li').count(), 1, '只有甲自己的那一場考試');
      assert.match(await text('#me-exams'), /4 \/ 5/);
      await noSideScroll(); await shot('me-points');
      await hashTo('#me-rank'); await meTab('rank', '#rank-list', /（我）/);
      const rk = await text('#rank-list');
      assert.match(rk, /合成同學甲（我）/); assert.match(rk, /合○丙/); assert.doesNotMatch(rk, /合成同學丙|乙|戊/);
      await noSideScroll(); await shot('me-rank');
      await hashTo('#me-badges'); await meTab('badges', '#badges-title', /個成就已解鎖/);
      await page.locator('[data-badge="first_day"].done').waitFor();
      await noSideScroll(); await shot('me-badges');
      await hashTo('#me-skills'); await meTab('skills', '#me-skills', /第 9 堂/);
      assert.match(await text('#me-skills [data-lesson="9"] [data-skill="swap"]'), /完成・第一次就答對 3 \/ 4/);
      await noSideScroll(); await shot('me-skills');
    });
    await step('我的學習：重新整理停在同一頁；換帳號（乙）看不到甲的考試紀錄', async () => {
      await page.reload(); await meTab('skills', '#me-skills', /第 9 堂/);
      await hashTo('#login'); await page.click('[data-login="demo-s2"]'); await page.locator('#home-points').waitFor();
      await hashTo('#me-points'); await meTab('points', '#me-score', /正式積分 80/);
      assert.equal(await page.locator('#me-exams li').count(), 0); await page.locator('#me-exams-empty').waitFor();
      await hashTo('#staff'); await page.locator('#staff-refused').waitFor();
    });
    // ── 老師端（第 4 批）：T1 只看 A 班；課程指派草稿真正重新整理還在；主管看全部 ──
    const staffPage = (pg, sel, re) => page.waitForFunction(([p, s, r]) => { const m = document.querySelector('#staff'); if (!m || m.dataset.page !== p) return false; if (!s) return true; const e = document.querySelector(s); return !!e && new RegExp(r).test(e.textContent); }, [pg, sel || '', re ? re.source : '']);
    await step('老師 T1：學生進度只有 A 班（甲已完成、丁未收到紀錄）', async () => {
      await hashTo('#login'); await page.click('[data-staff="demo-t1"]');
      await staffPage('staff', '#staff-today', /今天/);
      assert.equal(await page.locator('#staff-classes [data-staff-class]').count(), 1);
      await page.click('[data-filter="all"]'); await page.waitForFunction(() => document.querySelectorAll('#staff-roster li[data-student]').length === 3);
      assert.equal(await page.locator('#staff-roster [data-student="demo-s1"][data-status="done"]').count(), 1);
      assert.doesNotMatch(await text('#view'), /合成同學乙|合成同學戊/);
      assert.equal(await page.locator('#staff-read').getAttribute('href'), '#teacher');
      await noSideScroll(); await shot('staff-today');
    });
    await step('老師 T1：易錯字（近 7 天）、考試紀錄（只有 A 班）、拼讀技能', async () => {
      await hashTo('#staff-wrong'); await staffPage('staff-wrong', '#staff-wrong', /只統計已完成的每日任務/);
      await page.click('[data-wrong-days="7"]'); await page.locator('#staff-wrong[data-days="7"]').waitFor();
      await noSideScroll(); await shot('staff-wrong');
      await hashTo('#staff-exams'); await staffPage('staff-exams', '#staff-exam-card', /一場考試一筆/);
      const cls = await page.locator('#staff-exams li').evaluateAll(ls => ls.map(l => l.dataset.class));
      assert.equal(cls.length, 2, '甲和丁各一場'); assert.ok(cls.every(c => c === 'demo-A'));
      await noSideScroll(); await shot('staff-exams');
      await hashTo('#staff-skills'); await staffPage('staff-skills', '#staff-skill-card', /拼讀/);
      assert.match(await text('#staff-skills [data-lesson="9"]'), /換音列車 1 \/ 3 人完成/);
      await noSideScroll(); await shot('staff-skills');
    });
    await step('課程指派：T1 只能勾 A 班；草稿真正重新整理還在；至少要留一個班', async () => {
      await hashTo('#staff-courses'); await staffPage('staff-courses', '#assign-list', /合成 A 課本 1/);
      assert.equal(await page.locator('#assign-others [data-course="cB1"]').count(), 1);
      assert.equal(await page.locator('[data-assign="cS"]').count(), 1, '共用課本：T1 只有 A 班的勾選');
      await page.click('[data-assign="cA1"]'); await page.locator('[data-course="cA1"] [data-draft]').waitFor();
      await page.reload(); await staffPage('staff-courses', '#assign-list', /合成 A 課本 1/);
      await page.locator('[data-course="cA1"] [data-draft]').waitFor();
      assert.equal(await page.locator('[data-assign="cA1"]').isChecked(), false);
      await page.click('[data-save="cA1"]');
      await page.waitForFunction(() => /至少要留一個班/.test(document.querySelector('[data-msg="cA1"]')?.textContent || ''));
      await noSideScroll(); await shot('staff-courses');
      await page.click('[data-undo="cA1"]'); await page.waitForFunction(() => !document.querySelector('[data-course="cA1"] [data-draft]'));
    });
    await step('主管：考試紀錄看全部班級', async () => {
      await hashTo('#login'); await page.click('[data-staff="demo-admin"]'); await staffPage('staff', '#staff-today', /今天/);
      await hashTo('#staff-exams-all'); await staffPage('staff-exams', '#staff-exam-card', /全部班級/);
      assert.equal(await page.locator('#staff-exams li').count(), 3, 'A 班 2 場、B 班戊 1 場');
      await noSideScroll(); await shot('staff-exams-all');
    });
    await step('沒有頁面錯誤、沒有外部網路請求', async () => { assert.deepEqual(problems, []); assert.deepEqual(external, []); });
    await context.close();
  }
  await browser.close();
  console.log(`\n全部通過：${count} 項`);
})().catch(e => { console.error(e); process.exit(1); });
