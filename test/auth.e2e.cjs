// VocabMaster 帳號與權限的瀏覽器回歸測試。Firebase 換成記憶體版（test/fake-*.js），
// 其中 fake-firestore.js 用 JS 重寫了一份 vm_ 規則；真正的規則測試在 bhcs-system repo 的 test/vocab-rules.cjs。
// 執行：npm i -D playwright && node test/auth.e2e.cjs   （可用 CHROME_PATH 指定瀏覽器）
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), assert = require('assert');
const HTML = process.argv[2] || path.join(__dirname, '..', 'index.html');
(async () => {
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const problems = []; process.on('exit', c => { if (c && problems.length) console.log('PAGE PROBLEMS:\n' + problems.join('\n')); });
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|auth\/invalid-credential/.test(m.text())) problems.push('console: ' + m.text()); });
  let nextPrompt = null;
  page.on('dialog', d => d.type() === 'prompt' ? d.accept(nextPrompt ?? '') : d.accept());
  await page.addInitScript(() => {
    const legacy = {
      classes: { '國中-國一': { id: '國中-國一', level: '國中', grade: '國一', createdAt: 1 } },
      courses: { c1: { id: 'c1', name: 'Unit 1', classId: '國中-國一', classIds: ['國中-國一'], createdAt: 1 } },
      words: Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['w' + i, { id: 'w' + i, cid: 'c1', en: 'word' + i, zh: '字' + i, pos: 'n.', createdAt: i }])),
      class_settings: { '國中-國一': { newWordsPerDay: 5, dailyLimit: 5, startDate: '2026-01-01', reviewCap: 20 } },
    };
    window.__FAKE = { apps: {}, auths: {}, seq: 100, denied: [],
      users: { 'admin@bhcs.local': { uid: 'adminUid', pass: 'adminpw' }, 'bhcst0002@bhcs.local': { uid: 'tUid', pass: 'teachpw' } },
      stores: { '[DEFAULT]': { vm_classes: structuredClone(legacy.classes), vm_class_settings: structuredClone(legacy.class_settings), vm_bundles: { _index: { c: 5, w: { c1: 5 } }, courses: { ver: 5, items: structuredClone(legacy.courses) }, w_c1: { cid: 'c1', ver: 5, words: structuredClone(legacy.words) } }, teachers: { tUid: { userId: 'bhcst0002', name: '合成老師' } }, logins: { bhcst0002: { authEmail: 'bhcst0002@bhcs.local', uid: 'tUid' } } } } };
  });
  await page.route('**/*', route => {
    const u = route.request().url();
    const js = f => route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, f), 'utf8') });
    if (u === 'https://vm.test/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(HTML, 'utf8') });
    if (u.includes('firebase-app.js')) return js('fake-app.js');
    if (u.includes('firebase-auth.js')) return js('fake-auth.js');
    if (u.includes('firebase-firestore.js')) return js('fake-firestore.js');
    if (u.includes('mammoth')) return route.fulfill({ contentType: 'application/javascript', body: '' });
    return route.fulfill({ status: 404, body: '' });
  });
  const active = () => page.evaluate(() => document.querySelector('.screen.active')?.id);
  const S = () => page.evaluate(() => window.__FAKE.stores['[DEFAULT]']);
  const login = async (id, pw) => { await page.fill('#login-id', id); await page.fill('#login-pw', pw); await page.click('#s-login button.btn-p'); };
  const waitScreen = id => page.waitForFunction(i => document.querySelector('.screen.active')?.id === i, id, { timeout: 5000 });
  const go = tab => page.evaluate(x => window.adminTab(x), tab);
  const step = async (name, fn) => { await fn(); console.log('  ✓ ' + name); };

  await page.goto('https://vm.test/');
  await step('未登入停在登入頁', async () => assert.equal(await active(), 's-login'));
  await step('錯誤密碼顯示訊息且不進入', async () => {
    await login('admin', 'wrong');
    await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
    assert.equal(await active(), 's-login');
  });
  await step('不存在的帳號顯示同一句訊息', async () => {
    await login('bhcs09999', 'whatever');
    await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
  });
  await step('主管登入進入管理畫面', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    assert.equal(await page.textContent('#admin-role-tag'), '主管');
  });
  await step('舊專案的匯入功能與設定已移除', async () => {
    await go('accounts');
    assert.equal(await page.locator('button:has-text("開始匯入")').count(), 0);
    assert.ok(!(await page.content()).includes('english-vocabu'));
  });
  await step('建立學生帳號：太短的密碼被擋', async () => {
    await page.waitForSelector('#new-stu-name');
    await page.fill('#new-stu-name', '王 小明'); await page.selectOption('#new-stu-class', '國中-國一'); await page.fill('#new-stu-pass', '123');
    await page.click('button:has-text("建立帳號")');
    await page.waitForFunction(() => document.getElementById('create-stu-msg').textContent.includes('至少'));
    assert.ok(!(await S()).vm_accounts);
  });
  await step('建立學生帳號：資料庫不存密碼', async () => {
    await page.fill('#new-stu-pass', 'abc123'); await page.click('button:has-text("建立帳號")');
    await page.waitForFunction(() => document.getElementById('create-stu-msg')?.textContent.includes('bhcs00001'));
    const s = await S(), a = s.vm_accounts.bhcs00001;
    assert.equal(a.role, 'student'); assert.equal(a.nameKey, '王小明'); assert.deepEqual(a.classes, ['國中-國一']);
    assert.ok(!('password' in a)); assert.ok(!JSON.stringify(s).includes('abc123'));
    assert.equal(s.logins.bhcs00001.authEmail, 'bhcs00001@stu.bhcs.local'); assert.equal(s.vm_uids[a.uid].accountId, 'bhcs00001');
    assert.equal(await active(), 's-admin');   // 建帳號沒有把主管踢掉
  });
  await step('分派老師負責班級', async () => {
    await page.evaluate(() => window.manageAdminClass('bhcst0002'));
    await page.check('input[data-cid="國中-國一"]'); await page.click('button[onclick^="saveAdminClasses"]');
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].vm_accounts?.bhcst0002?.assignedClasses?.length === 1);
  });
  await step('剛建立、還沒登入過的學生不會被標成「兩週沒完成」', async () => {
    await page.waitForTimeout(900);            // 等分派班級的視窗關掉
    await go('today');
    await page.waitForFunction(() => document.getElementById('at-today').textContent.includes('王 小明'));
    const txt = await page.textContent('#at-today');
    assert.ok(txt.includes('還沒登入過'), txt); assert.ok(!txt.includes('沒完成（') || !txt.includes('兩週'), txt);
  });
  await step('登出回到登入頁', async () => { await page.evaluate(() => window.logout()); await waitScreen('s-login'); });

  await step('學生登入看到主頁與今日任務', async () => {
    await login('bhcs00001', 'abc123'); await waitScreen('s-student');
    assert.equal(await page.textContent('#stu-name'), '王 小明');
    await page.waitForFunction(() => document.getElementById('h-total').textContent === '12' && document.getElementById('h-rank').textContent === '#1');
    await page.waitForFunction(() => document.getElementById('daily-tasks-container').textContent.includes('5 個單字'));
    assert.ok((await S()).vm_rank.bhcs00001);
  });
  await step('自由考核答對一題：積分與排名摘要同步', async () => {
    await page.click('#s-student .tab:has-text("考核")'); await page.click('button:has-text("開始考核")');
    const en = await page.textContent('#q-word');
    const zh = await page.evaluate(e => Object.values(window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_c1.words).find(w => w.en === e).zh, en);
    await page.click(`.quiz-opt:text-is("${zh}")`);
    await page.waitForFunction(() => document.getElementById('q-options').textContent.includes('答對了'));   // 對錯有文字，不只靠顏色
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].vm_rank.bhcs00001.score === 10);
    const s = await S(); assert.equal(s.vm_users.bhcs00001.score, 10); assert.equal(s.vm_rank.bhcs00001.learned, 1);
  });
  await step('排名頁只用摘要資料', async () => {
    await page.click('#s-student .tab:has-text("排名")');
    await page.waitForFunction(() => document.getElementById('rank-list').textContent.includes('王 小明') && document.getElementById('rank-list').textContent.includes('10 分'));
  });
  await step('每日任務可以開始背誦', async () => {
    await page.click('#s-student .tab:has-text("主頁")');
    await page.click('#daily-tasks-container button');

    await page.waitForFunction(() => /word\d+/.test(document.getElementById('study-en')?.textContent || ''));
  });
  await step('測驗或結果畫面蓋掉背誦分頁後，切回背誦與重新登入都正常', async () => {
    // 每日測驗、打怪、結果頁都會把背誦分頁整個換掉；模擬任務結束後的結果畫面
    await page.evaluate(() => { document.getElementById('t-study').innerHTML = '<div>今日任務完成 ✓</div>'; });
    await page.click('#s-student .tab:has-text("排名")');
    await page.click('#s-student .tab:has-text("背誦")');
    await page.waitForFunction(() => !!document.getElementById('study-course') && /word\d+/.test(document.getElementById('study-en').textContent));
    // 測驗做到一半則不能被換掉
    await page.evaluate(() => { document.getElementById('t-study').innerHTML = '<div id="dq-question-card">題目</div>'; });
    await page.click('#s-student .tab:has-text("排名")'); await page.click('#s-student .tab:has-text("背誦")');
    assert.equal(await page.textContent('#t-study'), '題目');
    // 留著被蓋掉的狀態登出再登入：以前會出現「Cannot set properties of null」
    await page.evaluate(() => { document.getElementById('t-study').innerHTML = '<div>今日任務完成 ✓</div>'; });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'abc123'); await waitScreen('s-student');
    assert.ok(!(await page.textContent('#login-err')).includes('Cannot'));
  });
  await step('有人登入失敗卡住時，下一個人仍可登入', async () => {
    // 模擬：學生還登入著（沒按登出），直接換主管登入
    await page.evaluate(() => { document.querySelector('.screen.active').classList.remove('active'); document.getElementById('s-login').classList.add('active'); });
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    assert.equal(await page.textContent('#admin-role-tag'), '主管');
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'abc123'); await waitScreen('s-student');
  });
  await step('學生改密碼：舊密碼錯誤被擋，正確後生效', async () => {
    await page.click('button:has-text("改密碼")');
    await page.fill('#cp-old', 'nope'); await page.fill('#cp-new', 'newpass1'); await page.fill('#cp-new2', 'newpass1'); await page.click('#cp-save');
    await page.waitForFunction(() => document.getElementById('cp-msg').textContent.includes('目前的密碼不正確'));
    await page.fill('#cp-old', 'abc123'); await page.click('#cp-save');
    await page.waitForFunction(() => !document.getElementById('cp-save'));
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'abc123'); await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
    await login('bhcs00001', 'newpass1'); await waitScreen('s-student');
  });
  await step('教材有快取：再次登入不重抓單字與課程', async () => {
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await page.evaluate(() => { window.__FAKE.lists = []; window.__FAKE.gets = []; });
    await login('bhcs00001', 'newpass1'); await waitScreen('s-student');
    await page.waitForFunction(() => document.getElementById('h-total').textContent === '12');
    const { lists, gets } = await page.evaluate(() => ({ lists: window.__FAKE.lists, gets: window.__FAKE.gets }));
    assert.ok(!lists.includes('vm_words') && !lists.includes('vm_courses'), 'listed: ' + lists.join(','));
    assert.deepEqual(gets.filter(g => g.startsWith('vm_bundles/')), ['vm_bundles/_index']);   // 教材只讀版本索引這一份
  });
  await step('學生全程沒有被規則擋下的請求', async () => assert.deepEqual(await page.evaluate(() => window.__FAKE.denied), []));
  await page.evaluate(() => window.logout()); await waitScreen('s-login');

  await step('老師登入：看不到帳號管理，可看學生進度', async () => {
    await login('bhcst0002', 'teachpw'); await waitScreen('s-admin');
    assert.equal(await page.textContent('#admin-role-tag'), '老師');
    // 一進來就是「今日」，班級選單只有自己負責的班
    await page.waitForFunction(() => document.getElementById('at-today').textContent.includes('王 小明'));
    assert.match(await page.textContent('#at-today'), /0\s*\/ 1 人完成/);
    assert.deepEqual(await page.$$eval('#admin-class-select option', o => o.map(x => x.value)), ['國中-國一']);
    // 設定底下沒有「帳號」，硬切也進不去
    await page.click('#admin-tab-bar .tab[data-group="manage"]');
    assert.deepEqual(await page.$$eval('#admin-sub-bar .seg', s => s.map(x => x.textContent)), ['每日任務', '班級']);
    await go('accounts');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('at-accounts')).display), 'none');
    await go('classes');
    await page.waitForFunction(() => document.getElementById('class-list').textContent.includes('國一'));
    assert.ok(!(await page.textContent('#class-list')).includes('高二'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('repair-box')).display), 'none');
    // 從「今日」點學生 → 直接看到這位學生的進度，標題是姓名
    await go('today');
    await page.click('.today-row');
    await page.waitForFunction(() => document.getElementById('stu-panel-title').textContent.includes('王 小明'));
    await page.click('#stu-back-btn');
    await page.waitForFunction(() => document.getElementById('student-list-view').textContent.includes('王 小明'));
    assert.deepEqual(await page.evaluate(() => window.__FAKE.denied), []);
  });
  await page.evaluate(() => window.logout()); await waitScreen('s-login');

  await step('老師改單字後版本更新，學生下次登入拿到新內容', async () => {
    await login('bhcst0002', 'teachpw'); await waitScreen('s-admin');
    const v0 = (await S()).vm_bundles._index.w.c1;
    await go('import');
    await page.waitForSelector('#import-course option[value="c1"]', { state: 'attached' });
    await page.selectOption('#import-course', 'c1'); await page.fill('#import-text', 'zebra | 斑馬 | n.');
    await page.click('button:has-text("匯入單字")');
    await page.waitForFunction(v => window.__FAKE.stores['[DEFAULT]'].vm_bundles._index.w.c1 > v, v0, { timeout: 8000 });
    assert.equal(Object.keys((await S()).vm_bundles.w_c1.words).length, 13);
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    // 模擬學生在另一台裝置：本機那份還是舊版本（老師這台的快取不算）
    await page.evaluate(v => new Promise(res => { const rq = indexedDB.open('vocabmaster-cache', 2); rq.onsuccess = () => { const tx = rq.result.transaction('content', 'readwrite'); tx.objectStore('content').put({ ver: v, words: {} }, 'w_c1'); tx.oncomplete = res; }; }), v0);
    await page.evaluate(() => { window.__FAKE.gets = []; });
    await login('bhcs00001', 'newpass1'); await waitScreen('s-student');
    await page.waitForFunction(() => document.getElementById('h-total').textContent === '13');
    assert.deepEqual((await page.evaluate(() => window.__FAKE.gets)).filter(g => g.startsWith('vm_bundles/')).sort(), ['vm_bundles/_index', 'vm_bundles/w_c1']);   // 只重抓被改的那個課程
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('改單字、刪單字、刪課程都只動對應的那份文件', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.evaluate(async () => {
      const id = Object.entries(window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_c1.words).find(([, w]) => w.en === 'zebra')[0];
      window.__zebra = id;
    });
    await go('words');
    await page.evaluate(() => window.editWord(window.__zebra));
    await page.fill('#edit-zh', '斑馬（改）'); await page.click('button[onclick^="saveEditWord"]');
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_c1.words[window.__zebra]?.zh === '斑馬（改）');
    let s = await S(); assert.equal(s.vm_bundles.w_c1.words[await page.evaluate(() => window.__zebra)].en, 'zebra');   // 其他欄位還在
    await page.evaluate(() => window.deleteWord(window.__zebra));
    await page.waitForFunction(() => !(window.__zebra in window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_c1.words));
    s = await S(); assert.equal(Object.keys(s.vm_bundles.w_c1.words).length, 12); assert.ok(!s.vm_words || !Object.keys(s.vm_words).length);
    // 新增一個課程再刪掉：課程清單與索引都要乾淨
    await go('courses');
    await page.evaluate(() => { document.getElementById('nc2-name').value = '暫時課程'; return window.addCourse('nc2-name'); });
    await page.waitForFunction(() => Object.values(window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items).some(c => c.name === '暫時課程'));
    const tmp = await page.evaluate(() => Object.entries(window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items).find(([, c]) => c.name === '暫時課程')[0]);
    await page.evaluate(id => window.deleteCourse(id), tmp);
    await page.waitForFunction(id => !(id in window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items), tmp);
    s = await S(); assert.ok(!(tmp in s.vm_bundles._index.w)); assert.ok(!s.vm_bundles['w_' + tmp]); assert.ok(s.vm_bundles.courses.items.c1);
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('主管重設學生密碼：舊密碼失效、學習紀錄保留', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    nextPrompt = 'reset999';
    await page.evaluate(() => window.resetPassword('bhcs00001'));
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].logins.bhcs00001.authEmail !== 'bhcs00001@stu.bhcs.local');
    const s = await S(); assert.equal(Object.values(s.vm_uids).filter(x => x.accountId === 'bhcs00001').length, 1);
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'newpass1'); await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
    await login('bhcs00001', 'reset999'); await waitScreen('s-student');
    assert.equal(await page.textContent('#stu-score'), '10');
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('被重設前的舊登入對不回帳號', async () => {
    // 直接用舊 Auth 使用者登入（模擬還開著的舊分頁）
    await page.evaluate(async () => { const a = window.__FAKE.auths['[DEFAULT]']; a.currentUser = { uid: 'uid101', email: 'bhcs00001@stu.bhcs.local' }; a.listeners.forEach(l => l(a.currentUser)); });
    await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('無法使用'));
    assert.equal(await active(), 's-login');
    await page.evaluate(() => { window.__FAKE.denied.length = 0; });
  });
  await step('主管刪除學生：登入對應與資料一併清掉', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.evaluate(() => window.deleteAccount('bhcs00001'));
    await page.waitForFunction(() => !window.__FAKE.stores['[DEFAULT]'].vm_accounts.bhcs00001);
    const s = await S();
    assert.ok(!s.logins.bhcs00001 && !s.vm_users.bhcs00001 && !s.vm_rank?.bhcs00001);
    assert.equal(Object.values(s.vm_uids).filter(x => x.accountId === 'bhcs00001').length, 0);
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'reset999'); await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
  });
  await browser.close();
  if (problems.length) { console.log('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('ALL PASS');
})().catch(e => { console.error('FAIL:', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
