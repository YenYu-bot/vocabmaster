// P2（Playwright，真正的瀏覽器）：逾期複習、自由測驗、文法、帳號管理，390px 手機、1280px 桌機，原始檔和打包好的單一 HTML（file://）都跑。
//   逾期複習：丁背誦 → 測驗到一半重新整理接著做 → 訂正 → 結果（+第一次答對 × 10），重新整理還是結果、積分不變。
//   自由測驗：甲 5 題選擇題全對 → +50；重新整理結果還在、積分不變。文法：乙一組 4 題全對 → +20；同一組再做不加分。
//   帳號管理：主管新增學生 → 帳號選擇畫面看得到、可以登入（0 分）；T1 只看得到 A 班的學生。
// 執行：node tools/build-platform-single.cjs && node test/platform-p2.e2e.cjs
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
  const { GRAMMAR_QUESTIONS } = await import(pathToFileURL(path.join(REPO, 'platform/data/synthetic-grammar.mjs')).href);
  const { WORDS } = await import(pathToFileURL(path.join(REPO, 'platform/data/synthetic-seed.mjs')).href);
  const EN = Object.fromEntries(WORDS.map(w => [w.id, w.en]));
  const GA = Object.fromEntries(GRAMMAR_QUESTIONS.map(q => [q.q, q.ans]));
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
  const shots = process.env.VM_UI_SCREENSHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let count = 0;
  const step = async (name, fn) => { try { await fn(); count++; console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name); throw e; } };
  const today = todayStr(Date.now());

  for (const build of ['source', 'single']) for (const width of [390, 1280]) {
    const url = build === 'source' ? BASE : pathToFileURL(SINGLE).href;
    console.log(`P2 ${build === 'source' ? '原始檔' : '單一 HTML（file://）'} ${width}px`);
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
      if (u.pathname==='/modules/vocab-file-readers.js' && u.search!=='?real') {
        return route.fulfill({contentType:'application/javascript',body:`import {readVocabularyFile as real} from './vocab-file-readers.js?real';
          export async function readVocabularyFile(file){
            if(!file.name.startsWith('synthetic-'))return real(file);
            return [{title:'合成 Unit 1',rows:[{en:'orchard',zh:'果園',source:'第 1 題'},{en:'',zh:'燈籠',source:'第 2 題',note:'答案有缺漏'}],pdfCoverage:{page:1,unpaired:[{column:1,number:'3'}],numberingGap:true}},
            {title:'合成 Unit 2',rows:[{en:'harbor',zh:'港口',source:'第 1 題'}]}];
          }`});
      }
      let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (rel === 'platform/' || rel === 'platform') rel = 'platform/index.html';
      const file = path.join(REPO, rel);
      if (!file.startsWith(REPO + path.sep) || !/^(platform|modules)\//.test(rel) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    });
    const ready = p => p.locator('#view .card, #view .hero, #view .layout, #view .stack, #login').first().waitFor();
    const p = await context.newPage();
    p.on('pageerror', e => problems.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
    await p.goto(url); await ready(p);
    const reload = async () => { await p.reload(); await ready(p); };
    const tag = build === 'source' ? 'src' : 'single';
    const shot = async name => { if (shots) await p.screenshot({ path: path.join(shots, `p2-${tag}-${name}-${width}.png`), fullPage: false }); };
    const hashTo = async h => { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(120); };
    const login = async uid => { await hashTo('#login'); await p.click(`[data-login="${uid}"]`); await p.locator('#home-points').waitFor(); };
    const loginStaff = async id => { await hashTo('#login'); await p.click(`[data-staff="${id}"]`); await p.locator('#staff').waitFor(); };
    const local = k => p.evaluate(x => JSON.parse(localStorage.getItem(x) || 'null'), k);
    const score = uid => local(`bhcsPlatform.v1.synthetic.user.${uid}`).then(u => u.score);
    const inGame = () => p.locator('#game:not([hidden])').count();
    const title = () => p.locator('#game .g-title').innerText();
    const noScroll = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '畫面不能左右捲動');
    // 照這一題要考的字作答（字從本機的作答狀態讀：選意思點那個字、打字打英文、拼字積木照拼法一塊一塊點）
    const answerWord = async wid => {
      const en = EN[wid];
      if (await p.locator(`#q .opt[data-v="${wid}"]`).count()) await p.click(`#q .opt[data-v="${wid}"]`);
      else if (await p.locator('#q #ty').count()) { await p.fill('#q #ty', en); await p.click('#ty-ok'); }
      else {
        await p.click('#q [data-speak]');
        await p.locator('#q .sb-chip:not([disabled])').first().waitFor();
        for (let left = en; left.length;) {
          const k = await p.evaluate(rest => [...document.querySelectorAll('#sb-pool .sb-chip')].findIndex(b => rest.toLowerCase().startsWith(b.textContent.toLowerCase())), left);
          assert.ok(k >= 0, '找不到積木 ' + left);
          const t = await p.locator('#sb-pool .sb-chip').nth(k).innerText();
          await p.locator('#sb-pool .sb-chip').nth(k).click(); left = left.slice(t.length);
        }
        await p.click('#sb-ok');
      }
      await p.locator('#g-next').waitFor();
    };

    await step('教材匯入：逐筆預覽、未解析資料、拆斜線、補字與單元', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await loginStaff('demo-t1'); await hashTo('#staff-edit');
      await p.locator('[data-ec="cA1"]').click();
      await p.locator('#ec-import-unit').selectOption('u1');
      await p.fill('#ec-paste','cat | 貓\nwoman / women | 女人\ncolor,顏色,n.\n未解析行');
      await p.click('#ec-parse');
      assert.equal(await p.locator('[data-review-row]').count(),4);
      assert.ok(await p.locator('#ec-import').isDisabled());
      await p.locator('[data-review-row="1"] [data-review="en"]').fill('woman');
      await p.locator('[data-review-row="2"] [data-review="aliases"]').fill('hue');
      await p.locator('[data-review-remove="3"]').click();
      await p.click('#ec-review-add');
      await p.locator('[data-review-row="3"] [data-review="en"]').fill('women');
      await p.locator('[data-review-row="3"] [data-review="zh"]').fill('女人們');
      assert.ok(await p.locator('#ec-import').isEnabled());
      await p.locator('#ec-import').evaluate(el=>el.scrollIntoView({block:'center'})); await p.click('#ec-import');
      await p.locator('#ec-words li').filter({hasText:'women'}).waitFor();
      const c=await local('bhcsPlatform.v1.synthetic.content');
      const saved=Object.values(c.words).filter(w=>w&&['woman','women','color'].includes(w.en));
      assert.equal(saved.length,3); assert.ok(saved.every(w=>w.unit==='u1'&&Array.isArray(w.accept)));
      assert.deepEqual(saved.find(w=>w.en==='color').accept,[{en:'hue',inSentence:false}]);
      await noScroll();
    });

    await step('選檔：保留來源、缺漏核對、逐段匯入；離線版不載入解析器', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await loginStaff('demo-t1'); await hashTo('#staff-edit');
      await p.locator('[data-ec="cA1"]').click();
      if(build==='single'){
        assert.ok(await p.locator('#ec-file').isDisabled());
        assert.match(await p.locator('#ec-file-help').textContent(),/離線單檔/);
        return;
      }
      const file=p.locator('#ec-file');
      await file.setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a pdf')});
      await p.locator('#ec-file-status').filter({hasText:'無法辨識檔案格式'}).waitFor();
      for (const ext of ['doc','docx','pdf']){
        await file.setInputFiles({name:'synthetic-'+ext+'.'+ext,mimeType:'application/octet-stream',buffer:Buffer.from('fixture')});
        await p.locator('[data-file-group="1"]').waitFor();
        await p.locator('[data-file-group="0"]').click();
        assert.match(await p.locator('#ec-preview').innerText(),/尚未配對題號/);
        assert.match(await p.locator('#ec-preview').innerText(),/第 2 題/);
        assert.ok(await p.locator('#ec-import').isDisabled());
      }
      await p.locator('[data-review-row="1"] [data-review="en"]').fill('lantern');
      await p.locator('[data-review-confirm="1"]').check();
      assert.ok(await p.locator('#ec-import').isDisabled());
      await p.locator('#ec-file-ack').check();
      await p.selectOption('#ec-import-unit','u1');
      assert.ok(await p.locator('#ec-import').isEnabled());
      await p.locator('#ec-import').evaluate(el=>el.scrollIntoView({block:'center'})); await p.click('#ec-import');
      await p.locator('#ec-words li').filter({hasText:'lantern'}).waitFor();
      await p.locator('[data-file-group="0"]').filter({hasText:'已處理'}).waitFor();
      await p.locator('[data-file-group="1"]').click();
      await p.locator('#ec-file-ack').check();
      await p.selectOption('#ec-import-unit','u1');
      await p.locator('#ec-import').evaluate(el=>el.scrollIntoView({block:'center'})); await p.click('#ec-import');
      await p.locator('#ec-words li').filter({hasText:'harbor'}).waitFor();
      await noScroll();
    });

    await step('班級學習設定：輸入範圍、隔日生效與重新整理保留', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await loginStaff('demo-t1'); await hashTo('#staff-settings');
      await p.locator('#cs-save').waitFor();
      assert.match(await p.locator('#class-settings-active').textContent(),/新字上限 4 字/);
      assert.equal(await p.locator('[data-staff-class]').count(),1);
      await p.fill('#cs-new','31'); await p.locator('#cs-save').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('#cs-save');
      assert.match(await p.locator('#cs-msg').textContent(),/1～30/);
      await p.fill('#cs-new','20');await p.selectOption('#cs-total','40');await p.selectOption('#cs-grad','strict');
      await p.selectOption('#cs-spots','3');await p.selectOption('#cs-quiz','20');
      await p.locator('#cs-save').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('#cs-save');
      await p.locator('#class-settings-pending').filter({hasText:'已有'}).waitFor();
      await reload();await p.locator('#cs-save').waitFor();
      assert.equal(await p.locator('#cs-new').inputValue(),'20');assert.equal(await p.locator('#cs-total').inputValue(),'40');
      assert.match(await p.locator('#class-settings-active').textContent(),/新字上限 4 字/);await noScroll();
    });

    await step('列印教材：選單元、同卷答案順序、改條件重產與僅印目標', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await loginStaff('demo-t1'); await hashTo('#staff-edit');
      await p.locator('[data-ec="cA1"]').click();
      await p.locator('#ec-course[data-course="cA1"]').waitFor();await p.click('#ec-print');
      assert.ok(await p.locator('#wp-print').isDisabled());
      await p.locator('[data-print-unit][value="u2"]').uncheck();
      await p.fill('#wp-count','2'); await p.selectOption('#wp-dir','mix');
      await p.click('#wp-generate');
      const quiz=await p.locator('#wp-preview [data-sheet="quiz"] [data-item]').evaluateAll(xs=>xs.map(x=>x.dataset.item));
      const answers=await p.locator('#wp-preview [data-sheet="answer"] [data-item]').evaluateAll(xs=>xs.map(x=>x.dataset.item));
      assert.equal(quiz.length,2);assert.deepEqual(answers,quiz);
      assert.ok(!await p.locator('#wp-preview [data-sheet="quiz"]').innerText().then(s=>s.includes('答案卷')));
      await p.selectOption('#wp-dir','en2zh');
      assert.ok(await p.locator('#wp-print').isDisabled());assert.equal(await p.locator('#wp-preview [data-sheet]').count(),0);
      await p.click('#wp-generate');
      await p.evaluate(()=>{window.print=()=>{window.printCalled=true;};});
      await p.click('#wp-print');assert.ok(await p.evaluate(()=>window.printCalled));
      await p.emulateMedia({media:'print'});
      assert.ok(await p.locator('#platform-print-sheet').isVisible());
      assert.ok(!await p.locator('#view').isVisible());
      assert.deepEqual(await p.locator('#platform-print-sheet [data-sheet="quiz"] [data-item]').evaluateAll(xs=>xs.map(x=>x.dataset.item)),await p.locator('#platform-print-sheet [data-sheet="answer"] [data-item]').evaluateAll(xs=>xs.map(x=>x.dataset.item)));
      await p.emulateMedia({media:'screen'});await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
      assert.equal(await p.locator('#platform-print-sheet').count(),0);
      await p.locator('.modal-back [data-close]').click();assert.equal(await p.locator('#wp-preview').count(),0);await noScroll();
    });

    await step('教材分類：版本冊次標籤、篩選、重新整理與班級隔離', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await loginStaff('demo-t1'); await hashTo('#staff-edit');
      await p.locator('[data-ec="cA1"]').click();await p.locator('#ec-course[data-course="cA1"]').waitFor();
      await p.click('#ec-meta');
      await p.fill('#cm-category','合成測試分類');await p.selectOption('#cm-grade','國小');await p.fill('#cm-edition','自編試跑');await p.fill('#cm-volume','第 2 冊');
      await p.click('#cm-save');await p.locator('#ec-meta-text').filter({hasText:'合成測試分類'}).waitFor();
      await p.selectOption('#ec-filter-category','合成測試分類');await p.selectOption('#ec-filter-grade','國小');await p.fill('#ec-filter-query','第 2 冊');
      await p.click('#ec-filter-apply');await p.locator('#ec-courses [data-ec]').first().waitFor();
      await p.waitForFunction(()=>document.querySelectorAll('#ec-courses [data-ec]').length===1);
      assert.deepEqual(await p.locator('#ec-courses [data-ec]').evaluateAll(xs=>xs.map(x=>x.dataset.ec)),['cA1']);
      await p.locator('#ec-filter-clear').click();await p.locator('[data-ec="cA2"]').waitFor();
      await reload();await p.locator('[data-ec="cA1"]').click();await p.locator('#ec-course[data-course="cA1"]').waitFor();
      assert.match(await p.locator('#ec-meta-text').textContent(),/自編試跑・第 2 冊/);
      await login('demo-s1');await hashTo('#course-cA1');await p.locator('#book-meta').waitFor();assert.match(await p.locator('#book-meta').textContent(),/國小・自編試跑・第 2 冊/);
      await loginStaff('demo-t2');await hashTo('#staff-edit');assert.equal(await p.locator('[data-ec="cA1"]').count(),0);
      await noScroll();
    });

    await step('本班課本順序：只調本班、隔日生效及重新整理', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await loginStaff('demo-t1'); await hashTo('#staff-order');
      await p.locator('#co-list [data-co-id]').first().waitFor();
      const before=await p.locator('#co-list [data-co-id]').evaluateAll(xs=>xs.map(x=>x.dataset.coId));
      assert.equal(await p.locator('[data-staff-class]').count(),1);
      await p.locator('[data-co-down="0"]').click();
      const expected=[before[1],before[0],...before.slice(2)];
      assert.deepEqual(await p.locator('#co-list [data-co-id]').evaluateAll(xs=>xs.map(x=>x.dataset.coId)),expected);
      await p.locator('#co-save').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('#co-save');
      await p.locator('#co-pending').filter({hasText:'已有'}).waitFor();
      const current=await p.locator('#co-current').textContent();assert.match(current,/合成共用課本 → 合成 A 課本 1/);
      await reload();await p.locator('#co-list [data-co-id]').first().waitFor();
      assert.deepEqual(await p.locator('#co-list [data-co-id]').evaluateAll(xs=>xs.map(x=>x.dataset.coId)),expected);
      await noScroll();
    });

    await step('逾期複習：背誦 → 測驗中途重新整理接著做 → 訂正 → 結果，重新整理不再加分', async () => {
      await p.evaluate(() => localStorage.clear()); await reload();
      await login('demo-s4');
      await hashTo('#today'); await p.locator('#overdue-go').click();
      await p.locator('#od-words').waitFor(); await shot('overdue-intro'); await noScroll();
      await p.click('#od-go');
      const key = `bhcsPlatform.v1.overdue.demo-s4.demo-A.${today}`;
      while (/背誦/.test(await title())) await p.click('#know');
      let st = await local(key);
      // 第一題故意答錯（要訂正），第二題答對後重新整理
      const first = st.quiz[0][0];
      if (await p.locator('#q .opt').count()) await p.locator(`#q .opt:not([data-v="${first}"])`).first().click();
      else if (await p.locator('#q #ty').count()) { await p.fill('#q #ty', 'zzz'); await p.click('#ty-ok'); }
      else { await answerWord(first); }
      await p.click('#g-next');
      st = await local(key); await answerWord(st.quiz[1][0]); await p.click('#g-next');
      await reload(); await hashTo('#today-overdue');
      await p.locator('#od-resume').waitFor(); assert.match(await p.locator('#od-resume').innerText(), /測驗第 3/);
      await p.click('#od-go');
      for (;;) {
        st = await local(key);
        if (st.stage === 'quiz' && st.ans.length < st.quiz.length) { await answerWord(st.quiz[st.ans.length][0]); await p.click('#g-next'); continue; }
        // 訂正：遊戲畫面蓋在「訂正 n 個字」那張卡上面，先看遊戲畫面
        if (st.stage === 'fix' && (await inGame())) { await answerWord(st.fixQ[0][0]); await p.click('#g-next'); continue; }
        if (await p.locator('#fix-card').count()) { await p.click('#go'); continue; }
        break;
      }
      await p.locator('#overdue-result').waitFor();
      st = await local(key);
      const okN = st.ans.filter(a => a.ok).length;
      assert.equal(await p.locator('#od-gain').innerText(), '+' + okN * 10);
      assert.equal(await score('demo-s4'), 150 + okN * 10);
      await shot('overdue-result'); await noScroll();
      await reload(); await p.locator('#overdue-result').waitFor();
      assert.equal(await score('demo-s4'), 150 + okN * 10, '重新整理不再加分');
    });

    await step('自由測驗：5 題選擇題全對 +50，結果寫規則；重新整理結果還在', async () => {
      await login('demo-s1');
      await hashTo('#course'); await p.click('#go-quiz'); await p.locator('#fq-card').waitFor();
      await p.selectOption('#fq-count', '5'); await p.locator('#fq-start').waitFor();
      await shot('quiz-setup'); await noScroll();
      await p.click('#fq-start');
      const key = 'bhcsPlatform.v1.quiz.demo-s1.demo-A';
      for (let i = 0; i < 5; i++) { const st = await local(key); await answerWord(st.qs[i][0]); await p.locator('#fq-status b').waitFor(); if (i === 0) await shot('quiz-question'); await p.click('#g-next'); }
      await p.locator('#fq-result').waitFor();
      assert.equal(await p.locator('#fq-gain').innerText(), '+50');
      assert.match(await p.locator('#fq-rule').innerText(), /自由測驗最多拿 100 分/);
      assert.equal(await score('demo-s1'), 170);
      await shot('quiz-result'); await noScroll();
      await reload(); await p.locator('#fq-result').waitFor();
      assert.equal(await score('demo-s1'), 170);
    });

    await step('文法：一組 4 題全對 +20；同一組再做當練習，不加分', async () => {
      await login('demo-s2');
      await hashTo('#course-grammar'); await p.locator('#gr-sets').waitFor();
      await shot('grammar-sets'); await noScroll();
      const play = async () => {
        await p.click('[data-gstart="gs-demo1"]');
        for (let i = 0; i < 4; i++) {
          const s = (await p.locator('#gr-q .pr-sentence').innerText()).trim();
          await p.click(`[data-gopt="${GA[s]}"]`); if (i === 0) await shot('grammar-question');
          await p.click('#g-next');
        }
        await p.locator('#gr-result').waitFor();
      };
      await play();
      assert.equal(await p.locator('#gr-gain').innerText(), '+20');
      assert.equal(await score('demo-s2'), 100);
      await shot('grammar-result'); await noScroll();
      await reload(); await p.locator('#gr-result').waitFor();
      await p.click('#gr-back'); await p.locator('#gr-sets [data-scored]').waitFor();
      await play();
      assert.match(await p.locator('#gr-subtitle').innerText(), /今天已經拿過積分/);
      assert.equal(await score('demo-s2'), 100);
    });

    await step('帳號管理：主管新增學生 → 可以登入（0 分）；T1 只看得到 A 班的學生', async () => {
      await loginStaff('demo-admin');
      await hashTo('#staff-accounts'); await p.locator('#acc-list').waitFor();
      assert.equal(await p.locator('input[type=password]').count(), 0, '沒有密碼欄位');
      await p.fill('#acc-names', '座號\t姓名\n1\t合成新生一\n2\t合成同學甲\n3\t合成新生一\n4\t合成舊生 bhcs0001\n5'); await p.selectOption('#acc-class', 'demo-A');
      await p.click('#acc-create');
      assert.equal(await p.locator('[data-roster-check]:checked').count(),1);
      assert.match(await p.locator('[data-roster-problem="1"]').textContent(),/此班已有/);
      assert.match(await p.locator('[data-roster-problem="2"]').textContent(),/同名/);
      assert.ok(await p.locator('[data-roster-check="3"]').isDisabled());
      assert.ok(await p.locator('[data-roster-check="4"]').isDisabled());
      assert.equal(await p.locator('[data-acc="demo-s6"]').count(),0);
      await p.locator('.modal-back [data-close]').click();
      assert.equal(await p.locator('[data-acc="demo-s6"]').count(),0);
      await p.click('#acc-create'); await p.click('#roster-review-save'); await p.locator('[data-acc="demo-s6"]').waitFor();
      await p.locator('[data-staff-rename="demo-t1"]').click();
      await p.fill('#rn-v','合成英文老師');await p.click('#rn-ok');
      await p.locator('[data-staff-acc="demo-t1"] b').filter({hasText:'合成英文老師'}).waitFor();
      await p.locator('[data-staff-classes="demo-t1"]').click();
      await p.locator('[data-pc][value="demo-C"]').check();await p.click('#pc-ok');
      await p.locator('[data-staff-acc="demo-t1"] .pill').filter({hasText:'合成 C 班'}).waitFor();
      await p.locator('[data-staff-classes="demo-t1"]').click();
      await p.locator('[data-pc][value="demo-C"]').uncheck();await p.click('#pc-ok');
      await p.locator('[data-staff-acc="demo-t1"] .pill').nth(1).waitFor({state:'detached'});
      await shot('accounts-admin'); await noScroll();
      await hashTo('#login'); await p.locator('[data-login="demo-s6"]').click(); await p.locator('#home-points').waitFor();
      assert.equal(await p.locator('#home-points').innerText(), '0');
      await loginStaff('demo-t1');
      await hashTo('#staff-accounts'); await p.locator('#acc-list').waitFor();
      const ids = await p.locator('#acc-list [data-acc]').evaluateAll(els => els.map(e => e.dataset.acc).sort());
      assert.deepEqual(ids, ['demo-s1', 'demo-s3', 'demo-s4', 'demo-s6']);
      assert.equal(await p.locator('#acc-staff').count(), 0, '老師看不到老師帳號');
      await p.fill('#acc-q','demo-s3');
      assert.deepEqual(await p.locator('#acc-list [data-acc]:visible').evaluateAll(els=>els.map(e=>e.dataset.acc)),['demo-s3']);
      await p.fill('#acc-q','找不到的合成學生');assert.ok(await p.locator('#acc-empty').isVisible());
      await p.fill('#acc-q','');assert.equal(await p.locator('#acc-list [data-acc]:visible').count(),4);
      await p.locator('[data-classes="demo-s3"]').click();
      await p.locator('[data-pc][value="demo-A"]').uncheck();
      await p.click('#pc-ok');await p.locator('[data-acc="demo-s3"]').waitFor({state:'detached'});
      await shot('accounts-teacher'); await noScroll();
    });
    await step('沒有頁面錯誤、沒有外部網路請求', async () => { assert.deepEqual(problems, []); assert.deepEqual(external, []); });
    await context.close();
  }
  await browser.close();
  console.log(`\n全部通過：${count} 項`);
})().catch(e => { console.error(e); process.exit(1); });
