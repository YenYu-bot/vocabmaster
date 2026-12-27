// 三站整合第一課：主教材任務（認識→練→寫→挑戰）→ 存檔 → 訂正 → 老師看成果 → 派主教材＋額外練習 → 學生收到。
// node test/unified.e2e.cjs <打包好的 html> [390|1280]（給寬度就只跑那一種，可以兩個同時跑）；VM_BROWSER_CHANNEL=msedge 可以用本機的 Edge；VM_UI_SCREENSHOTS=資料夾 會存圖
const path = require('path'), fs = require('fs'), assert = require('assert');
let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const file = path.resolve(process.argv[2] || 'dist/unified-demo.html'), shots = process.env.VM_UI_SCREENSHOTS;
const ok = m => console.log('PASS ' + m);
(async () => {
  const browser = await pw.chromium.launch({ channel: process.env.VM_BROWSER_CHANNEL || undefined });
  for (const width of process.argv[3] ? [+process.argv[3]] : [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 860 }, hasTouch: width === 390 }), page = await ctx.newPage(); page.setDefaultTimeout(8000); const errs = [], net = [];
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text())); page.on('request', q => /^https?:/.test(q.url()) && net.push(q.url()));
    // 記下程式播了哪個字（從聲音內容反查），測試才能像學生一樣「聽」
    await page.addInitScript(() => { window.__played = []; const o = URL.createObjectURL; URL.createObjectURL = b => { window.__played.push(b.arrayBuffer().then(a => Array.from(new Uint8Array(a)).reduce((h, x) => (h * 31 + x) >>> 0, 7))); return o.call(URL, b); }; });
    await page.goto('file:///' + file.replace(/\\/g, '/'));
    const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), AUD = JSON.parse(/const AUD=\{i:\{\},d:"",f:(\{.*?\})\};/.exec(src)[1]);
    const hash = Object.fromEntries(Object.entries(AUD).map(([w, b]) => [[...Buffer.from(b, 'base64')].reduce((h, x) => (h * 31 + x) >>> 0, 7), w]));
    const heard = async () => { await page.waitForTimeout(40); return hash[await page.evaluate(() => window.__played.at(-1))]; };
    const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, `u-${width}-${n}.png`) }); } };
    const fits = async n => { const x = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(x <= 0, `${n} 左右溢出 ${x}px`); };
    const login = async id => { if (await page.locator('#bwho').count()) { await page.click('#bwho'); } await page.click(`[data-u="${id}"]:visible`); await page.waitForSelector(id[0] === 's' ? '#tasks [class*=bhp-task] b' : '#stm .stcard'); await page.waitForTimeout(150); };
    await page.waitForSelector('[data-u="s1"]'); await shot('0login'); await fits('登入');

    const DATA = JSON.parse(/const DATA=(\{.*?\});\nconst ZH/s.exec(src)[1]), TX = DATA.units[0].texts, order = t => t.groups.flatMap(g => g[1]);
    await login('s1'); await page.waitForSelector('[data-task]'); await shot('1shelf'); await fits('書架');
    const cards = await page.locator('.bhp-task').allInnerTexts(); assert.equal(cards.length, 2, cards.join('|')); assert.match(cards[0], new RegExp('主教材\\s*' + TX[0].name)); assert.match(cards[1], new RegExp('額外練習\\s*' + TX[1].name)); ok(width + ' 今天的主教材和額外練習分開標示');
    for (let i = 0; i < TX.length; i++) { await page.locator('[data-tx]').nth(i).click(); assert.deepEqual((await page.locator('.tw1 .w').allInnerTexts()).map(x => x.split(/\s/)[0]), order(TX[i])); assert.equal(await page.locator('.tw1 .w small').count(), TX[i].at ? order(TX[i]).length : 0, '其他單元的字要標出處'); if (i === 1) { await shot('2source'); await fits('教材字表'); } }
    ok(width + ' 每本教材的字都照那本的順序排'); await page.locator('.tw1').first().click(); await page.waitForSelector('.wcard .froms'); await shot('2card'); await page.click('.dlg [data-close]');

    // 做題：照畫面上的題型作答；bad(題型) 傳回 true 就故意答錯
    const answer = async (bad = () => false) => {
      if (await page.locator('.rule').count()) { await page.click('#ft .go'); const c = await page.evaluate(() => window.__played.length); if (!seen.rule) { seen.rule = 1; await page.waitForTimeout(1300); assert.equal(await page.evaluate(() => window.__played.length), c, '離開規則卡後不能再自動唸'); } return 'rule'; }
      const w = await heard(); let k = '', wrong = false;
      if (await page.locator('.chest').count()) k = 'rescue'; else if (await page.locator('#inp').count()) k = 'write'; else if (await page.locator('[data-old]').count()) k = 'swap'; else if (await page.locator('.car').count()) k = 'train'; else if (await page.locator('.opts.one').count()) k = 'hear'; else k = 'mc';
      if (seen[k] == null) { seen[k] = 1; await shot('4' + k); await fits(k); }
      if (k === 'rescue' || k === 'write') { assert(!(await page.locator('#bd').innerText()).split(/\s+/).includes(w), k + ' 作答前不能看到答案'); wrong = bad(k, w); if (wrong) for (let i = 0; i < 2; i++) { await page.fill('#inp', 'zzz'); await page.click('#ft .go'); } else { await page.fill('#inp', w); await page.click('#ft .go'); } }
      if (k === 'hear') await page.locator('.opt', { hasText: new RegExp(`${w}$`) }).click();
      if (k === 'train') { for (const c of w) await page.click(`[data-c="${c}"]`); await page.click('#ft .go'); }
      if (k === 'swap') { const from = await page.locator('.ask .w').innerText(), d = [...w].map((c, i) => i).filter(i => w[i] !== from[i]); assert.equal(d.length, 1, `${from}→${w} 只差一個字母`); await page.click(`[data-car="${d[0]}"]`); await page.click(`[data-c="${w[d[0]]}"]`); }
      if (k === 'mc') { // 看圖選字、聽音選圖、選中文：用圖或中文反查
        const U = DATA.units[0], IMG = JSON.parse(/const IMG=(\[.*?\]);\n/s.exec(src)[1]), ZH = JSON.parse(/const ZH=(\{.*?\});\n/s.exec(src)[1]), pic = page.locator('#bd > .pic img, #bd .pic.s img');
        const j = await page.evaluate(({ U, IMG, ZH, w }) => { const os = [...document.querySelectorAll('.opt')], q = document.querySelector('#bd .pic img'), big = document.querySelector('#bd .big.w'), of = s => U.w.find(x => IMG[x[1]] === s)[0], t = big ? big.textContent.trim() : q ? of(q.src) : w; return os.findIndex(o => { const im = o.querySelector('img'), e = o.querySelector('.w'); return im ? of(im.src) === t : e ? e.textContent.trim() === t : o.querySelector('span').textContent === ZH[t]; }); }, { U, IMG, ZH, w });
        assert(j >= 0, '找不到正確選項'); await page.locator('.opt').nth(j).click(); }
      await page.waitForSelector('#bd.done'); if (seen[k] === 1) { seen[k] = 2; await shot('5' + k + '-ans'); await fits(k + ' 答案'); }
      await page.click('#ft .go'); if (wrong) return w; return k;
    };
    const seen = {}, run = async bad => { let g = 0; while (!(await page.locator('.ring').count())) { assert(g++ < 90, '一直做不完'); await answer(bad); } return g; };
    let missed = null; await page.click('[data-task="0"]'); await page.waitForSelector('.rule'); await shot('3rule'); await fits('規則'); assert.equal((await page.locator('.path li').allInnerTexts()).join(), '認識單字,練一練,寫一寫,挑戰新字');
    for (let i = 0; i < 5; i++) await answer(); const at = await page.locator('#pn').innerText();
    await page.click('#quit'); await page.reload(); await page.waitForSelector('[data-task]'); assert.match(await page.locator('[data-task="0"]').innerText(), /做到一半/); await page.click('[data-task="0"]'); await page.waitForSelector('#pn'); assert.equal(await page.locator('#pn').innerText(), at); ok(width + ' 離開、重新整理後從同一題接著做：' + at);
    const n = await run((k, w) => { if (k === 'write' && !missed) { missed = w; return true; } return false; }); assert(missed); await page.waitForSelector('text=成績存好了'); await shot('6end'); await fits('完成');
    assert.match(await page.locator('.rvs').innerText(), /要加強：拼/); for (const k of ['train', 'swap', 'hear', 'mc', 'write', 'rescue']) assert(seen[k] || k === 'hear', '沒有出現 ' + k); ok(`${width} 一趟學完並存好成績（故意拼錯 ${missed}，共 ${n + 5} 步）`);
    await page.click('#ft .go'); await page.waitForSelector('#inp'); await run(); await page.waitForSelector('text=任務全部完成了'); ok(width + ' 訂正只練弱的那一項，做完任務才算完成');
    await page.click('#ft button'); await page.waitForSelector('.bhp-task.done'); await page.click('#bme'); await page.waitForSelector('.lw'); await shot('7learning'); await fits('我的學習'); await page.click('.dlg [data-close]');
    // 自己學、單項、遊戲、考試都打得開
    await page.click('#learn'); await page.waitForSelector('.rule'); await page.click('#quit'); for (const k of ['h', 'train', 'swap', 'write']) { await page.click(`[data-one="${k}"]`); await page.waitForSelector('#ft .btn'); await answer(); await page.click('#quit'); } for (const k of ['memory', 'rain', 'guess']) { await page.click(`[data-m="${k}"]`); await page.waitForSelector('.stage'); await page.click('#quit'); } await page.click('[data-t="exam"]'); await page.click('#eg'); await page.waitForSelector('.gridq'); await page.click('#quit'); await page.click('#yes'); await page.click('[data-t="practice"]'); ok(width + ' 自己學、四個單項、三個遊戲、考試都能開始');

    // 老師看成果
    await login('t1'); await page.waitForSelector('.rtab'); await shot('8result'); await fits('看成果'); const row = page.locator('.rtab tr', { hasText: '王小明' });
    assert.match(await page.locator('.rtab tr').first().innerText(), /主教材\s+額外練習/); assert.match(await row.innerText(), /完成/); assert.match(await row.innerText(), new RegExp(missed)); assert.equal(await row.locator('.fx').count(), 1);
    assert.equal(await page.locator('.rtab tr', { hasText: '陳小美' }).count(), 0); assert.equal(await page.locator('[data-cls]').count(), 1); ok(width + ' 老師看到主教材和額外練習分開的成績；看不到乙班');
    await page.click('[data-st="s4"]'); await page.waitForSelector('.dlg .k1'); await shot('8student'); await fits('學生單字狀況'); await page.click('.dlg [data-close]');
    // 派任務：主教材跨書選前兩本、額外選第三本，只派給李小安
    await page.click('[data-v=assign]'); await page.waitForSelector('#fm'); const A = order(TX[0]), B = order(TX[1]).filter(w => !A.includes(w)), both = [...A, ...B], X = order(TX[2]);
    assert(X.every(w => !both.includes(w)), '第三頁不能有重複的字'); await page.check(`[name=bm][value$="_${TX[1].id}"]`); assert.equal(await page.locator('[name=bm]:checked').count(), 2); assert.deepEqual(await page.locator('#wm .pickw label').allInnerTexts(), both); assert.equal(await page.locator('#wm .dupn').count(), 1); ok(`${width} 主教材可以同時選兩本，重複的 ${order(TX[1]).length - B.length} 個字只列一次`);
    await page.uncheck(`[name=bm][value$="_${TX[0].id}"]`); assert.deepEqual(await page.locator('#wm .pickw label').allInnerTexts(), order(TX[1])); assert.equal(await page.locator('#wm input:checked').count(), order(TX[1]).length, '取消第一本，共同的字還留在第二本'); await page.check(`[name=bm][value$="_${TX[0].id}"]`); assert.deepEqual(await page.locator('#wm .pickw label').allInnerTexts(), both);
    await page.check(`[name=bx][value$="_${TX[2].id}"]`); assert((await page.locator('#d1').boundingBox()).width > 120, '日期欄看得到'); assert.equal(await page.locator('#wx .g').count(), 1, '其他單元排在一起'); await shot('9assign'); await fits('派任務');
    await page.click('[name=aud][value=some]'); await page.click('[data-s="s5"]'); await page.locator('#pv').scrollIntoViewIfNeeded(); await shot('9preview'); assert(await page.evaluate(() => { const b = document.querySelector('#pv').getBoundingClientRect(), t = document.querySelector('#pv table').getBoundingClientRect(); return t.right <= b.right; }), '預覽表不能超出框'); await page.click('#sv'); await page.waitForSelector('text=派出去了'); await page.click('.dlg [data-close]'); ok(width + ' 老師派出跨書主教材＋額外練習');
    await login('s5'); await page.waitForSelector('[data-task]'); const mine = await page.locator('.bhp-task').allInnerTexts(), full = t => t.name + ' ' + t.loc;
    assert(mine.some(x => /主教材/.test(x) && x.includes(full(TX[0]) + '、' + full(TX[1])) && x.includes(both.slice(0, 4).join('、'))), mine.join('|')); assert(mine.some(x => /額外練習/.test(x) && x.includes(full(TX[2])) && x.includes(X.slice(0, 3).join('、'))), mine.join('|')); await shot('9student'); await fits('跨書任務'); ok(width + ' 李小安看到跨書主教材和額外練習，字照教材順序');
    await page.locator('[data-task]', { hasText: full(TX[2]) }).click(); await page.waitForSelector('.rule'); await shot('9rule'); assert.equal(await page.locator('.rw').count(), Math.max(3, Math.ceil(X.length / 3)), '其他單元的字放在同一張規則卡'); await page.click('#quit');
    await login('s2'); await page.waitForSelector('[data-task], .bhp-task.none'); assert(!(await page.locator('#tasks').innerText()).includes(TX[2].loc)); ok(width + ' 沒被指定的林小華看不到');
    await login('s3'); await page.waitForTimeout(200); assert.match(await page.locator('#tasks').innerText(), /還沒有派任務/); ok(width + ' 乙班學生看不到甲班任務');
    await login('t1'); await page.click('[data-v=assign]'); await page.waitForSelector('[data-ed]'); await page.locator('.tk', { hasText: '全班' }).locator('[data-ed]').click(); await page.waitForSelector('text=修改任務'); await page.locator('[name=bx]').first().uncheck(); await page.click('#sv'); await page.waitForSelector('text=改好了'); await page.click('.dlg [data-close]'); ok(width + ' 修改任務、拿掉額外練習');
    assert.deepEqual(errs, [], '畫面沒有程式錯誤'); assert.deepEqual(net, [], '沒有連到網路'); ok(width + ' 沒有程式錯誤、沒有對外連線'); await ctx.close();
  }
  await browser.close(); console.log('ALL PASS');
})().catch(e => { console.error('FAIL', e.message.slice(0, 900), e.stack.split('\n').find(l => /unified\.e2e/.test(l))); process.exit(1); });
