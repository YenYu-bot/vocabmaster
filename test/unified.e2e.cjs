// 三站整合第一課：學生任務（圖卡＋五關）→ 存檔 → 訂正 → 老師看成果 → 老師派新任務 → 學生收到。
// node test/unified.e2e.cjs <打包好的 html> [390|1280]（給寬度就只跑那一種，可以兩個同時跑）；VM_BROWSER_CHANNEL=msedge 可以用本機的 Edge；VM_UI_SCREENSHOTS=資料夾 會存圖
const path = require('path'), fs = require('fs'), assert = require('assert');
let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const file = path.resolve(process.argv[2] || 'dist/unified-demo.html'), shots = process.env.VM_UI_SCREENSHOTS;
const ok = m => console.log('PASS ' + m);
(async () => {
  const browser = await pw.chromium.launch({ channel: process.env.VM_BROWSER_CHANNEL || undefined });
  for (const width of process.argv[3] ? [+process.argv[3]] : [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 860 }, hasTouch: width === 390 }), page = await ctx.newPage(), errs = [], net = [];
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text())); page.on('request', q => /^https?:/.test(q.url()) && net.push(q.url()));
    // 記下程式播了哪個字（從聲音內容反查），測試才能像學生一樣「聽」
    await page.addInitScript(() => { window.__played = []; const o = URL.createObjectURL; URL.createObjectURL = b => { b.arrayBuffer().then(a => window.__played.push(Array.from(new Uint8Array(a)).reduce((h, x) => (h * 31 + x) >>> 0, 7))); return o.call(URL, b); }; });
    await page.goto('file:///' + file.replace(/\\/g, '/'));
    const src = fs.readFileSync(file, 'utf8'), AUD = JSON.parse(/const AUD=\{i:\{\},d:"",f:(\{.*?\})\};/.exec(src)[1]);
    const hash = Object.fromEntries(Object.entries(AUD).map(([w, b]) => [[...Buffer.from(b, 'base64')].reduce((h, x) => (h * 31 + x) >>> 0, 7), w]));
    const heard = async () => { await page.waitForTimeout(40); return hash[await page.evaluate(() => window.__played.at(-1))]; };
    const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, `u-${width}-${n}.png`) }); } };
    const fits = async n => { const x = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(x <= 0, `${n} 左右溢出 ${x}px`); };
    const login = async id => { if (await page.locator('#bwho').count()) { await page.click('#bwho'); } await page.click(`[data-u="${id}"]:visible`); await page.waitForSelector(id[0] === 's' ? '#tasks [class*=bhp-task] b' : '#stm .stcard'); await page.waitForTimeout(150); };
    await page.waitForSelector('[data-u="s1"]'); await shot('0login'); await fits('登入');

    await login('s1'); await page.waitForSelector('[data-task]'); await shot('1shelf'); await fits('書架');
    assert.match(await page.locator('[data-task]:not([disabled])').innerText(), /今日任務/); assert.equal(await page.locator('.bhp-task').count(), 1, '王小明昨天的已完成，只剩今天的'); ok(width + ' 學生登入直接到書架，看到今天的任務');
    await page.locator('.srcbar [data-src]').nth(1).click(); const n1 = await page.locator('#side h2').innerText(); await shot('2source'); assert(!/ 0 個/.test(n1)); ok(width + ' 可以只選某一本教材：' + n1);

    await page.click('[data-task]'); await page.waitForSelector('.route'); await shot('3route'); await fits('路線圖');
    assert.equal(await page.locator('.route button:not([disabled])').count(), 1, '只有第一關能進');
    const stations = ['flash', 'hear', 'train', 'swap', 'dict', 'rescue']; let missed = null, asked = 0;
    for (const k of stations) {
      await page.click(`[data-go="${k}"]`); let first = true, guard = 0;
      while (guard++ < 40) {
        const t = await page.locator('.bar .t').innerText(); if (/完成/.test(t)) break;
        if (guard === 1) { await page.waitForTimeout(120); await shot('4' + k); await fits(k); }
        if (k === 'flash') { await page.click('#ft .go'); continue; }
        if (!(await page.locator('#bd.done').count())) {
          const w = await heard(); assert(w, k + ' 沒有播音');
          if (k !== 'flash' && k !== 'rescue' && first) asked++;
          const wrong = k === 'dict' && first && !missed;
          if (k === 'hear') await page.locator('.opt', { hasText: new RegExp(`${w}$`) }).click();
          if (k === 'train') { for (const c of w) await page.click(`[data-c="${c}"]`); await page.click('#ft .go'); }
          if (k === 'swap') { const from = await page.locator('.ask .w').innerText(), j = [...w].findIndex((c, i) => c !== from[i]); assert.equal([...w].filter((c, i) => c !== from[i]).length, 1, `${from}→${w} 只差一個字母`); await page.click(`[data-car="${j}"]`); await page.click(`[data-c="${w[j]}"]`); }
          if (k === 'dict' || k === 'rescue') {
            assert(!(await page.locator('#bd').innerText()).split(/\s+/).includes(w), k + ' 作答前不能看到答案');
            if (wrong) { missed = w; for (let i = 0; i < 2; i++) { await page.fill('#inp', 'zzz'); await page.click('#ft .go'); } } else { await page.fill('#inp', w); await page.click('#ft .go'); }
          }
          first = false; await page.waitForSelector('#bd.done'); if (guard === 1) await shot('5' + k + '-ans');
        }
        await page.click('#ft .go');
      }
      ok(`${width} 關卡 ${k} 做完`);
      if (k === 'train') { // 做到一半離開、重新整理，要能接著做
        await page.click('#quit'); await page.click('#ft button:has-text("回書架")'); await page.reload(); await page.waitForSelector('[data-task]'); assert.match(await page.locator('[data-task]').first().innerText(), /做到一半/); await page.click('[data-task]'); await page.waitForSelector('.route'); assert.equal(await page.locator('.route li.done').count(), 3); ok(width + ' 重新整理後接著做，前三關還在');
      } else if (k !== 'rescue') await page.click('#quit');
    }
    await page.waitForSelector('text=成績存好了'); await shot('6end'); await fits('完成'); ok(`${width} 成績存好（故意寫錯 ${missed}）`);
    // 訂正
    await page.click('#ft .go'); const w2 = await heard(); assert.equal(w2, missed); await page.fill('#inp', w2); await page.click('#ft .go'); await page.click('#ft .go'); await page.waitForSelector('text=任務全部完成了'); ok(width + ' 訂正完，任務才算全部完成');
    await page.click('#quit'); await page.waitForSelector('.bhp-task.done'); await shot('7shelfdone');

    // 老師看成果
    await login('t1'); await page.waitForSelector('.rtab'); await shot('8result'); await fits('看成果');
    const row = await page.locator('.rtab tr', { hasText: '王小明' }).innerText(); assert.match(row, /完成/); assert.match(row, new RegExp(missed)); assert.equal(await page.locator('.rtab tr', { hasText: '王小明' }).locator('.fx').count(), 1);
    assert.equal(await page.locator('.rtab tr', { hasText: '陳小美' }).count(), 0); assert.equal(await page.locator('[data-cls]').count(), 1); ok(width + ' 老師看到王小明的成績和錯字；看不到乙班');
    // 用常錯的字派任務給一位學生
    await page.click('#again'); await page.waitForSelector('#fm'); await page.waitForTimeout(100); await shot('9assign'); await fits('派任務');
    assert((await page.locator('#d1').boundingBox()).width > 120, '日期欄看得到'); await page.click('[name=aud][value=some]'); await page.click('[data-s="s5"]'); await page.click('#sv'); await page.waitForSelector('text=派出去了'); await page.click('[data-close]'); ok(width + ' 老師派任務給李小安');
    await login('s5'); await page.waitForSelector('[data-task]'); const a = await page.locator('.bhp-task').allInnerTexts(); assert.equal(a.length, 3, a.join('|')); assert(a.some(x => /逾期補做/.test(x))); ok(width + ' 李小安看到新任務、今天的任務和昨天的逾期補做');
    await login('s2'); await page.waitForSelector('[data-task]'); assert(!(await page.locator('.bhp-task').allInnerTexts()).some(x => /逾期/.test(x))); assert.equal(await page.locator('.bhp-task').count(), 1); ok(width + ' 沒被指定的林小華看不到');
    await login('s3'); await page.waitForTimeout(200); assert.match(await page.locator('#tasks').innerText(), /還沒有派任務/); ok(width + ' 乙班學生看不到甲班任務');
    // 修改任務
    await login('t1'); await page.click('[data-v=assign]'); await page.waitForSelector('[data-ed]'); await page.locator('.tk', { hasText: '每天' }).locator('[data-ed]').click(); await page.waitForSelector('text=修改任務'); await page.fill('#n', '5'); await page.click('#sv'); await page.waitForSelector('text=改好了'); await page.click('[data-close]'); ok(width + ' 改任務只影響明天以後');
    // 自由闖關不需要任務
    await login('s3'); await page.click('.srcbar [data-src=""]'); await page.click('#advgo'); await page.waitForSelector('.route'); ok(width + ' 沒有任務也能自己闖關');
    assert.deepEqual(errs, [], '畫面沒有程式錯誤'); assert.deepEqual(net, [], '沒有連到網路'); ok(width + ' 沒有程式錯誤、沒有對外連線'); await ctx.close();
  }
  await browser.close(); console.log('ALL PASS');
})().catch(e => { console.error('FAIL', e.message.slice(0, 900), e.stack.split('\n').find(l => /unified\.e2e/.test(l))); process.exit(1); });
