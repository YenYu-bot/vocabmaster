// 網路慢或斷線時打開上線的網頁：不能一直停在「下載中」，要說明、要能重新載入。
//   node test/unified-slow.e2e.cjs <--trial 的 html>　　假的網站在本機，其他網址全部擋掉，不會連到正式專案
const http = require('http'), F = require('fs'), assert = require('assert/strict'); let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const body = F.readFileSync(process.argv[2]), shots = process.env.VM_UI_SCREENSHOTS, ok = m => console.log('PASS ' + m), HALF = Math.floor(body.length / 2);
(async () => {
  const first = new Set(), srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), id = u.pathname; if (!/^\/(slow|cut|short|ok)-/.test(id)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...(id.startsWith('/short-') ? {} : { 'content-length': body.length }) });
    if (id.startsWith('/ok-') || first.has(id)) return r.end(body); first.add(id); // 第二次（重新載入）就正常
    r.write(body.subarray(0, HALF), () => { if (id.startsWith('/cut-')) setTimeout(() => r.destroy(), 300); if (id.startsWith('/short-')) r.end(); });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port, br = await pw.chromium.launch(), errs = [], out = new Set();
  const one = async width => {
    const ctx = await br.newContext({ viewport: { width, height: 800 } }); await ctx.route('**/*', r => { const h = new URL(r.request().url()); if (h.origin === base) return r.continue(); out.add(h.host); return r.abort(); });
    const open = async k => { const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', e => errs.push(`${width} ${k} ${e.message}`)); await p.goto(`${base}/${k}-${width}`, { waitUntil: 'commit' }); return p; };
    const shot = async (p, n) => { if (shots) { F.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: `${shots}/slow-${width}-${n}.png` }); } }, fits = async p => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await Promise.all([
      (async () => { const p = await open('ok'); await p.waitForSelector('#lf'); await p.waitForTimeout(9500); assert.equal(await p.locator('#lf').count(), 1); assert.equal(await p.locator('#wait').count(), 0); ok(width + ' 網路正常：直接到登入，不會跳出提示'); })(),
      (async () => { const p = await open('short'); await p.waitForSelector('#wait .btn', { timeout: 7000 }); assert.match(await p.locator('#wait').innerText(), /沒有下載完整/); await shot(p, 'cut'); await fits(p); await p.click('#wait .btn'); await p.waitForSelector('#lf'); ok(width + ' 檔案少一截：馬上說明，按重新載入就到登入'); })(),
      (async () => { const p = await open('cut'); await p.waitForSelector('#wait .btn', { timeout: 30000 }); assert.match(await p.locator('#wait').innerText(), /下載太久了/); await p.click('#wait .btn'); await p.waitForSelector('#lf'); ok(width + ' 連線斷在一半：20 秒可以重新載入，按了就到登入'); })(),
      (async () => { const p = await open('slow'); await p.waitForSelector('#wait'); assert.match(await p.locator('#wait').innerText(), /網頁下載中/); assert.equal(await p.locator('#wait .btn').count(), 0);
        await p.waitForSelector('#wait:has-text("網路比較慢")'); assert.equal(await p.locator('#wait .btn').count(), 0, '還在下載時先不要叫人重來'); await shot(p, 'wait'); await p.waitForSelector('#wait .btn', { timeout: 20000 }); assert.match(await p.locator('#wait').innerText(), /下載太久了/); await shot(p, 'retry'); await fits(p); await p.click('#wait .btn'); await p.waitForSelector('#lf'); ok(width + ' 下載卡住：8 秒說明、20 秒可以重新載入，按了就到登入'); })(),
    ]); await ctx.close();
  };
  try { await Promise.all([one(390), one(1280)]); assert.deepEqual(errs, []); console.log('ALL PASS'); } finally { await br.close(); srv.closeAllConnections(); srv.close(); }
})().catch(e => { console.error('FAIL ' + e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
