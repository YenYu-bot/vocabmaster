// VocabMaster 帳號與權限的瀏覽器回歸測試。Firebase 換成記憶體版（test/fake-*.js），
// 其中 fake-firestore.js 用 JS 重寫了一份 vm_ 規則；真正的規則測試在 bhcs-system repo 的 test/vocab-rules.cjs。
// 執行：npm i -D playwright && node test/auth.e2e.cjs   （可用 CHROME_PATH 指定瀏覽器）
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), assert = require('assert');
const HTML = process.argv[2] || path.join(__dirname, '..', 'index.html');
(async () => {
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, reducedMotion: 'reduce' });   // 闖關畫面的氣球會一直飄，關掉動畫按鈕才會停穩給 Playwright 點
  const problems = []; process.on('exit', c => { if (c && problems.length) console.log('PAGE PROBLEMS:\n' + problems.join('\n')); });
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|auth\/invalid-credential/.test(m.text())) problems.push('console: ' + m.text()); });
  let nextPrompt = null, dismissNextPrompt=false;
  page.on('dialog', d => { problems.push('native dialog: '+d.type()+' '+d.message()); return d.accept(); });   // 應該都改成 uiDialog 了
  // App 的跳窗（<dialog class="ui-dialog">）自動回答：confirm 按確定、prompt 填 nextPrompt；dismissNextPrompt 時按取消
  const uiDialogs = [];   // 每個自動回答過的跳窗：{type, message, value}（value＝prompt 一開始填好的字）
  const nextUiDialog = async (type, from) => { for (let t = 0; t < 300; t++) { const d = uiDialogs.slice(from).find(x => x.type === type); if (d) return d; await new Promise(r => setTimeout(r, 100)); } throw new Error('等不到 ' + type + ' 跳窗'); };
  await page.exposeFunction('__e2eDialog', (type, message, value) => {
    uiDialogs.push({ type, message, value });
    if(type==='prompt'&&dismissNextPrompt){dismissNextPrompt=false;return {ok:false};}
    return {ok:true,value:type==='prompt'?(nextPrompt??''):null};
  });
  await page.addInitScript(() => { try { localStorage.setItem('vmRankNamesMasked','1'); } catch {} });   // 遮名字的一次性整理另外測
  await page.addInitScript(() => { try { localStorage.setItem('vm_force_games','balloon,spell-type'); } catch {} });   // 每日任務固定用氣球和打字，闖關小遊戲另外測
  await page.addInitScript(() => {
    const seen=new WeakSet();
    const answer=()=>{
      if(window.__e2eManualDialogs) return;
      document.querySelectorAll('dialog.ui-dialog[open]').forEach(async d=>{
        if(seen.has(d)) return; seen.add(d);
        const a=await window.__e2eDialog(d.dataset.type,d.querySelector('.ui-msg')?.textContent||'',d.querySelector('.ui-input')?.value??null);
        if(!d.isConnected||!d.open) return;
        if(!a.ok){ d.querySelector('[data-cancel]').click(); return; }
        const box=d.querySelector('.ui-input'); if(box&&!box.readOnly) box.value=a.value;
        d.querySelector('[data-ok]').click();
      });
    };
    // 初始化腳本執行時 <html> 可能還沒建立，所以直接觀察 document
    new MutationObserver(answer).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
  });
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
  // 真正的網頁重新整理：假的 Firebase 資料和登入狀態放在 sessionStorage 帶過去（像 Firebase 會記住登入），頁面上的程式與記憶體全部重來
  await page.addInitScript(() => {
    const raw=sessionStorage.getItem('__e2eReload'); if(!raw) return;
    sessionStorage.removeItem('__e2eReload');
    const k=JSON.parse(raw), F=window.__FAKE;
    F.stores=k.stores; F.users=k.users; F.seq=k.seq; F.denied=k.denied;
    for(const [name,currentUser] of Object.entries(k.auths)) F.auths[name]={name,currentUser,listeners:[]};
  });
  const {masked:coverageTokens,gap:gapTokens,rulers:coverageRulers}=require('./fixtures/pdf-coverage.cjs');
  let mammothRequests = 0;   // docx 解析器只在主管匯入文法時載入
  await page.route('**/*', route => {
    const u = route.request().url();
    const js = f => route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, f), 'utf8') });
    if (u === 'https://vm.test/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(HTML, 'utf8') });
    if (u.startsWith('https://vm.test/app.js')) return js('../app.js');
    if (u.startsWith('https://vm.test/modules/daily-task.js?v=')) return js('../modules/daily-task.js');
    if (u.startsWith('https://vm.test/modules/syllables.js?v=')) return js('../modules/syllables.js');
    if (u.startsWith('https://vm.test/modules/word-games.js?v=')) return js('../modules/word-games.js');
    if (u.startsWith('https://vm.test/modules/vocab-file-readers.js') && !process.env.VM_PRIVATE_IMPORT_FILES) return route.fulfill({
      contentType:'application/javascript',body:`import {pdfGroup} from './vocab-import.js?v=1';
      export async function readVocabularyFile(file) {
        if(file.name==='coverage.pdf')return [
          pdfGroup(${JSON.stringify(coverageTokens)},2,${JSON.stringify(coverageRulers)}),
          pdfGroup(${JSON.stringify(gapTokens)},3,${JSON.stringify(coverageRulers)})
        ];
        if(file.name==='no-answers.doc')return [{title:'合成學用版',rows:[{zh:'測試',en:'',source:'第 1 題'}]}];
        if(file.name==='follow-up.pdf')return [
          {title:'第一段',rows:[{en:'meadow',zh:'草地',source:'第 1 題'}]},
          {title:'第二段',rows:[{en:'lantern',zh:'燈籠',source:'第 2 題'}]}
        ];
        if(file.name==='conflicts.pdf')return [{title:'Unit 5',rows:[
          {en:'spring',zh:'春天',source:'題 A'},{en:'spring',zh:'彈簧',source:'題 B'},{en:'word0',zh:'別的意思',source:'題 C'},
          {en:'woman / women',zh:'女人',source:'題 D'},{en:'color/colour',zh:'顏色',source:'題 E'},{en:'river',zh:'河流',source:'題 F'}]}];
        if(file.name==='held-save.pdf')return [{title:'先前的課次',rows:[{en:'harbor',zh:'港口',source:'第 1 題'}]}];
        return [{title:'Unit 1',rows:[{en:'orchard',zh:'果園',source:'第 1 題'},{en:'orchard',zh:'果園',source:'第 2 題'},{en:'kid / child',zh:'小孩',source:'第 3 題'}]}];
      }`});
    if (/^https:\/\/vm.test\/modules\/vocab-[a-z-]+\.js\?v=[0-9a-f]+$/.test(u)) return js('..'+new URL(u).pathname);
    if (process.env.VM_PRIVATE_IMPORT_FILES&&u.startsWith('https://cdn.jsdelivr.net/npm/')){
      const relative=u.replace('https://cdn.jsdelivr.net/npm/','').replace(/@(?:5\.4\.530|0\.1\.3)(?=\/)/,'');
      const file=path.join(process.env.VM_PARSER_DEPS,relative);
      if(fs.existsSync(file))return route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},path:file});
    }
    if (u.startsWith('https://vm.test/styles.css')) return route.fulfill({ contentType: 'text/css', body: fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8') });
    if (u.startsWith('https://vm.test/monsters/') && !u.endsWith('/slime.webp')) {
      const file=path.join(__dirname,'..','monsters',new URL(u).pathname.split('/').pop());
      if(fs.existsSync(file)) return route.fulfill({contentType:'image/webp',path:file});
    }
    if(u==='https://vm.test/assets/atlas-cover.svg') return route.fulfill({contentType:'image/svg+xml',path:path.join(__dirname,'..','assets','atlas-cover.svg')});
    if (u.includes('firebase-app.js')) return js('fake-app.js');
    if (u.includes('firebase-auth.js')) return js('fake-auth.js');
    if (u.includes('firebase-firestore.js')) return js('fake-firestore.js');
    if (u.includes('mammoth')) { mammothRequests++; return route.fulfill({ contentType: 'application/javascript', body: '' }); }
    return route.fulfill({ status: 404, body: '' });
  });
  const active = () => page.evaluate(() => document.querySelector('.screen.active')?.id);
  const S = () => page.evaluate(() => window.__FAKE.stores['[DEFAULT]']);
  const login = async (id, pw) => { await page.fill('#login-id', id); await page.fill('#login-pw', pw); await page.click('#s-login button.btn-p'); };
  const waitScreen = id => page.waitForFunction(i => document.querySelector('.screen.active')?.id === i, id, { timeout: 5000 });
  const reloadPage = async () => {
    await page.evaluate(() => { const F=window.__FAKE;
      sessionStorage.setItem('__e2eReload',JSON.stringify({stores:F.stores,users:F.users,seq:F.seq,denied:F.denied,
        auths:Object.fromEntries(Object.entries(F.auths).map(([n,a])=>[n,a.currentUser]))})); });
    await page.reload();
  };
  const waitTodayCounts = async (done, progress, missing, none) => {
    const expected=[done, progress, missing, none];
    await page.waitForFunction(nums=>JSON.stringify([...document.querySelectorAll('#at-today .tw-stats strong')].map(el=>Number(el.textContent)))===JSON.stringify(nums),expected);
    assert.deepEqual(await page.locator('#at-today .tw-stats span').allTextContents(),['已收到完成紀錄','已有部分進度','未收到紀錄','今日無任務']);
    assert.doesNotMatch(await page.locator('#at-today .tw-cover').innerText(),/完成率|\d+ \/ \d+ 人完成/);
  };
  const go = tab => page.evaluate(x => window.adminTab(x), tab);
  const step = async (name, fn) => {
    try { await fn(); console.log('  ✓ ' + name); }
    catch (e) { console.log('  ✗ ' + name + '\n    任務畫面：' + (await page.evaluate(() => document.getElementById('s-task')?.innerText.replace(/\s+/g, ' ').slice(0, 300)).catch(() => ''))); throw e; }
  };

  const checkViewport = async () => {
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  };
  const captureUI = async (name,opts={}) => {
    const dir=process.env.VM_UI_SCREENSHOTS;
    if(dir){fs.mkdirSync(dir,{recursive:true});await page.screenshot({path:path.join(dir,name+'.png'),...opts});}
  };

  await page.goto('https://vm.test/');
  await step('共同登入頁：手機和桌機可見圖鑑風格，輸入和 Enter 登入保留', async () => {
    assert.equal(await active(),'s-login');
    assert.match(await page.locator('#s-login .atlas-brand').innerText(),/百宏單字圖鑑/);
    assert.equal(await page.getByLabel('帳號',{exact:true}).getAttribute('autocomplete'),'username');
    assert.equal(await page.getByLabel('密碼',{exact:true}).getAttribute('autocomplete'),'current-password');
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      await page.waitForFunction(()=>document.querySelector('.atlas-welcome img').naturalWidth>0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
      const submit=await page.getByRole('button',{name:'登入',exact:true}).boundingBox();
      assert.ok(submit.y >= 0 && submit.height>=44 && submit.y+submit.height<844);
      await captureUI('login-'+width);
    }
    await page.getByLabel('帳號',{exact:true}).fill('admin');await page.getByLabel('密碼',{exact:true}).fill('wrong');
    await page.getByRole('button',{name:'顯示密碼',exact:true}).press('Enter');
    assert.equal(await page.locator('#login-pw').getAttribute('type'),'text');
    await page.getByRole('button',{name:'隱藏密碼',exact:true}).click();
    assert.equal(await page.locator('#login-pw').getAttribute('type'),'password');
    assert.equal(await page.locator('#login-pw').inputValue(),'wrong');
    await page.getByLabel('密碼',{exact:true}).press('Enter');
    await page.getByRole('status').filter({hasText:'帳號或密碼錯誤'}).first().waitFor();
    await page.setViewportSize({width:420,height:900});
  });
  const testPdfCoverage = ()=> step('PDF 匯入：依原題號核對，不因多抓一列、拆分或手動補字而消失',async()=>{
    await login('admin','adminpw');await waitScreen('s-admin');
    await go('import');
    const before=structuredClone((await S()).vm_bundles);
    const file=page.locator('#vm-file-input');
    const unpaired=page.locator('[data-pdf-unpaired]');
    const gap=page.locator('[data-pdf-numbering-gap]');
    const lesson=page.locator('#vm-file-lesson');
    const list=page.locator('#vm-file-rows');
    const verifyUnpaired=async()=>{
      assert.match(await unpaired.innerText(),/原檔第 2 頁/);
      assert.deepEqual(await unpaired.locator('li').allTextContents(),['第 2 欄 · 第 3 題']);
    };
    await page.setViewportSize({width:390,height:844});
    await file.setInputFiles({name:'coverage.pdf',mimeType:'application/pdf',buffer:Buffer.from('synthetic')});
    await unpaired.waitFor();
    assert.equal(await list.locator('fieldset').count(),3);
    await verifyUnpaired();
    assert.equal(await gap.count(),0);
    await checkViewport();
    await page.locator('#vm-file-add-word').click();
    const manual=list.locator('[data-manual-row]');
    assert.equal(await list.locator('fieldset').count(),4);
    await verifyUnpaired();
    await manual.getByLabel('英文').fill('backpack');
    await manual.getByLabel('中文').fill('背包');
    await verifyUnpaired();
    await list.getByRole('button',{name:'拆成 2 筆（例如單數、複數）',exact:true}).click();
    assert.equal(await list.locator('fieldset').count(),5);
    await verifyUnpaired();
    await manual.getByRole('button',{name:'移除此筆預覽'}).click();
    assert.equal(await list.locator('fieldset').count(),4);
    await page.getByRole('button',{name:/只看待核對/}).click();
    await verifyUnpaired();
    await lesson.selectOption('1');
    assert.equal(await unpaired.count(),0);
    assert.match(await gap.innerText(),/可能是原檔的編號方式/);
    await lesson.selectOption('0');
    await verifyUnpaired();
    await page.setViewportSize({width:1280,height:844});
    await checkViewport();
    assert.deepEqual((await S()).vm_bundles,before,'核對和補列預覽都不寫入教材');
    assert.ok(await page.locator('#vm-file-commit').isDisabled());
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
  });
  const testVocabularyFile = ()=> step('教材檔匯入：先預覽不寫入、待核對不送、重複略過', async()=>{
    await page.evaluate(()=>{
      const classes=window.__FAKE.stores['[DEFAULT]'].vm_classes;
      classes['高中-高三']??={id:'高中-高三',level:'高中',grade:'高三'};
    });
    await login('admin','adminpw');await waitScreen('s-admin');
    await go('import');
    const original=(await S()).vm_bundles;
    const file=page.locator('#vm-file-input'), commit=page.locator('#vm-file-commit');
    if(process.env.VM_PRIVATE_IMPORT_FILES){
      const copies=JSON.parse(process.env.VM_PRIVATE_IMPORT_FILES);
      for(const sample of copies){
        await file.setInputFiles(sample.path);
        try{await page.locator('#vm-file-preview').waitFor({timeout:10000});}
        catch(e){throw new Error(await page.locator('#vm-file-status').innerText()+' '+problems.join(' | '));}
        assert.equal(await page.locator('#vm-file-lesson option').count(),sample.groups);
        assert.equal(await page.locator('#vm-file-rows fieldset').count(),sample.first);
        console.log(await page.locator('#vm-file-count').innerText());
        assert.deepEqual((await S()).vm_bundles,original);
      }
    }else{
      await page.setViewportSize({width:390,height:844});
      await file.setInputFiles({name:'no-answers.doc',mimeType:'application/msword',buffer:Buffer.from('synthetic')});
      await page.getByText(/本段沒有英文答案/).waitFor();
      assert.ok(await commit.isDisabled());
      await file.setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('synthetic')});
      await page.locator('#vm-file-preview').waitFor();
      assert.ok(await commit.isDisabled());
      assert.match(await page.locator('#vm-file-next').innerText(),/先選擇要匯入的課程/);
      assert.deepEqual((await S()).vm_bundles,original);
      const issues=page.getByRole('button',{name:'只看待核對（1）'});
      const all=page.getByRole('button',{name:'全部單字',exact:true});
      const rows=page.locator('#vm-file-rows fieldset:visible');
      await issues.click();
      assert.equal(await issues.getAttribute('aria-pressed'),'true');
      assert.equal(await rows.count(),1);
      assert.match(await rows.first().innerText(),/待核對：/);
      assert.ok(await rows.first().getByRole('checkbox').isDisabled());
      await checkViewport();
      await captureUI('import-review-390');
      await page.setViewportSize({width:1280,height:844});
      await checkViewport();
      await all.click();
      assert.equal(await all.getAttribute('aria-pressed'),'true');
      assert.equal(await rows.count(),3);
      await page.selectOption('#vm-file-course','c1');
      assert.match(await page.locator('#vm-file-next').innerText(),/勾選下方確認欄/);
      await page.check('#vm-file-ack');
      assert.match(await page.locator('#vm-file-next').innerText(),/將新增 1 筆到「Unit 1」/);
      await issues.click();
      assert.ok(await commit.isEnabled(),'篩選只改顯示，不改勾選、筆數或送出資格');
      await captureUI('import-review-1280');
      await commit.click();
      await page.getByText('已新增 1 筆，略過重複 1 筆、意思衝突 0 筆。',{exact:true}).waitFor();
      const after=(await S()).vm_bundles;
      assert.deepEqual(Object.values(after.w_c1.words).filter(w=>w.en==='orchard').map(w=>w.zh),['果園']);
      assert.ok(!Object.values(after.w_c1.words).some(w=>w.en.includes('kid')));
      assert.equal(after.w_c1.ver,after._index.w.c1);
      const flaggedEnglish=rows.first().getByLabel('英文');
      await flaggedEnglish.fill('kid');
      assert.equal(await rows.count(),1,'編輯時不隱藏目前這筆');
      await flaggedEnglish.press('Tab');
      assert.equal(await rows.count(),1,'鍵盤在同一筆內移動時保留焦點');
      await page.locator('#vm-file-ack').focus();
      await page.locator('#vm-file-empty').waitFor();
      await all.click();
      assert.equal(await rows.count(),3);
      assert.ok(!await rows.last().getByRole('checkbox').isChecked(),'修正後仍須明確勾選');

      await page.check('#vm-file-ack');
      assert.ok(await commit.isDisabled());
      await go('courses');await go('import');
      assert.ok(!await page.locator('#vm-file-preview').isVisible());

      // Simulate a committed write whose acknowledgement has not reached the UI.
      await page.setViewportSize({width:390,height:844});
      const chooseFile = name => file.setInputFiles({name,mimeType:'application/pdf',buffer:Buffer.from('synthetic')});
      const lesson=page.locator('#vm-file-lesson'), course=page.locator('#vm-file-course');
      await chooseFile('held-save.pdf');
      await course.selectOption('c1');
      await page.check('#vm-file-ack');
      await page.evaluate(()=>{window.__FAKE.pauseVocabularyImportAck=true;});
      await commit.click();
      await page.waitForFunction(()=>typeof window.__FAKE.releaseVocabularyImportAck==='function');
      assert.ok(await lesson.isDisabled() && await course.isDisabled());
      await page.locator('#admin-sub-bar').getByRole('button',{name:'課程',exact:true}).click();
      await page.locator('#admin-sub-bar').getByRole('button',{name:'匯入單字',exact:true}).click();
      await chooseFile('follow-up.pdf');
      await page.getByText(/follow-up\.pdf：已辨識 2 段/).waitFor();
      assert.ok(await lesson.isEnabled() && await course.isEnabled(),'切頁後，新預覽的課次和課程必須可選');
      assert.ok(await commit.isDisabled(),'新預覽不能沿用上次確認');
      await lesson.selectOption('1');
      await page.getByRole('button',{name:'只看待核對（0）'}).click();
      assert.equal(await rows.count(),0);
      assert.ok(await page.locator('#vm-file-empty').isVisible());
      await all.click();
      assert.equal(await rows.count(),1);
      await course.selectOption('c1');
      await page.evaluate(async()=>{
        window.__FAKE.releaseVocabularyImportAck();
        await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
      });
      assert.equal(await lesson.inputValue(),'1');
      assert.equal(await course.inputValue(),'c1');
      assert.match(await page.locator('#vm-file-status').innerText(),/請核對所選課次/);
      await page.check('#vm-file-ack');
      await commit.click();
      await page.getByText('已新增 1 筆，略過重複 0 筆、意思衝突 0 筆。',{exact:true}).waitFor();
      const imported=Object.values((await S()).vm_bundles.w_c1.words).map(w=>w.en);
      for(const word of ['harbor','lantern']) assert.equal(imported.filter(en=>en===word).length,1);
      assert.ok(!imported.includes('meadow'));

      // 意思衝突要逐筆列出並說明；斜線多答案由老師選拆分或接受兩種拼法；都不覆蓋原資料。
      await chooseFile('conflicts.pdf');
      await page.getByText(/conflicts\.pdf：已辨識 1 段/).waitFor();
      await course.selectOption('c1');
      const row=name=>page.locator('#vm-file-rows fieldset').filter({has:page.locator('legend',{hasText:name})});
      await page.getByRole('button',{name:'只看待核對（5）'}).click();
      assert.equal(await rows.count(),5);
      assert.match(await row('題 A').innerText(),/意思不同（春天／彈簧）/);
      assert.match(await row('題 C').innerText(),/課程裡已有「word0＝字0」/);
      assert.ok(await row('題 C').getByRole('checkbox').isEnabled(),'衝突的字可以取消勾選');
      assert.ok(await row('題 D').getByRole('checkbox').isDisabled(),'多答案要先選處理方式');
      await checkViewport();
      await captureUI('import-conflicts-390');
      await row('題 D').getByRole('button',{name:'拆成 2 筆（例如單數、複數）'}).click();
      await page.getByText(/已拆成多筆/).waitFor();
      for(const part of ['題 D · 拆分 1/2','題 D · 拆分 2/2']){
        const r=row(part);
        assert.ok(!await r.getByRole('checkbox').isChecked(),'拆開後仍須明確勾選');
        await r.getByRole('checkbox').check();
      }
      assert.equal(await row('題 D · 拆分 2/2').getByLabel('英文').inputValue(),'women');
      await row('題 E').getByRole('button',{name:'同一題接受這 2 種拼法'}).click();
      assert.equal(await row('題 E').getByLabel('英文').inputValue(),'color / colour');
      await row('題 E').getByRole('checkbox').check();
      await row('題 A').getByLabel('中文').fill('春天；彈簧');
      await row('題 B').getByRole('checkbox').uncheck();
      await row('題 A').getByRole('checkbox').check();
      await row('題 C').getByRole('checkbox').uncheck();
      await page.locator('#vm-file-ack').focus();
      await page.getByRole('button',{name:'只看待核對（0）'}).waitFor();
      await page.check('#vm-file-ack');
      await commit.click();
      await page.getByText('已新增 5 筆，略過重複 0 筆、意思衝突 0 筆。',{exact:true}).waitFor();
      const words=Object.values((await S()).vm_bundles.w_c1.words);
      const zhOf=en=>words.filter(w=>w.en===en).map(w=>w.zh);
      assert.deepEqual(zhOf('word0'),['字0']);
      assert.deepEqual(zhOf('spring'),['春天；彈簧']);
      assert.deepEqual(zhOf('color / colour'),['顏色']);
      assert.deepEqual([zhOf('woman'),zhOf('women'),zhOf('river')],[['女人'],['女人'],['河流']]);
      // A recognized PDF remains usable when the selected class has no courses.
      const cls=page.locator('#admin-class-select');
      const beforeCourses=(await S()).vm_bundles.courses.items;
      const initialClass=await cls.inputValue();
      await chooseFile('follow-up.pdf');
      await lesson.selectOption('1');
      await course.selectOption('c1');
      await page.check('#vm-file-ack');
      const cn=page.locator('#vm-file-course-name');
      const launchCreate=page.locator('#vm-file-create-toggle');
      const create=page.getByRole('button',{name:'建立未指派課程'});
      for(const width of [390,1280]){
        await page.setViewportSize({width,height:844});
        await cls.selectOption('高中-高三');
        await page.getByText(/高中 高三.*沒有可匯入的課程/).waitFor();
        assert.ok(await course.isDisabled() && await commit.isDisabled());
        assert.equal(await course.locator('option').count(),1);
        assert.ok(await launchCreate.isVisible());
        assert.equal(await lesson.inputValue(),'1');
        assert.equal(await rows.first().getByLabel('英文').inputValue(),'lantern');
        assert.equal(await page.locator('#vm-file-ack').isChecked(),false);
        assert.deepEqual((await S()).vm_bundles.courses.items,beforeCourses);
        await checkViewport();
        await captureUI('import-no-destination-'+width);
        if(width===390){
          await cls.selectOption(initialClass);
          await page.waitForFunction(()=>!document.getElementById('vm-file-course').disabled);
          assert.equal(await course.inputValue(),'','切班後不可沿用先前選的課程');
          assert.equal(await lesson.inputValue(),'1');
          await course.selectOption('c1');
          await page.check('#vm-file-ack');
        }
      }
      await launchCreate.click();
      await cn.fill('合成匯入課程');
      await create.click();
      await page.getByText(/已新增並選取「合成匯入課程」。單字尚未匯入/).waitFor();
      const created=await course.inputValue(), b=(await S()).vm_bundles;
      assert.ok(created&&created!=='c1');
      assert.deepEqual(b.courses.items[created].classIds,[]);
      assert.equal(b.courses.items[created].classId,null);
      assert.ok(!b['w_'+created],'新增課程不能順便匯入單字');
      assert.equal(await lesson.inputValue(),'1');
      assert.ok(await commit.isDisabled());
      assert.match(await course.locator('option:checked').evaluate(el=>el.parentElement.label),/未指派課程/);
      const addWord=page.getByRole('button',{name:'補一筆單字',exact:true});
      const manual=page.locator('#vm-file-rows [data-manual-row]').first();
      const fillManual=async(en,zh)=>{
        await addWord.click();
        assert.equal(await manual.getByLabel('英文').evaluate(el=>el===document.activeElement),true);
        assert.ok(await manual.getByRole('checkbox').isDisabled());
        await manual.getByLabel('英文').fill(en);
        assert.ok(await manual.getByRole('checkbox').isDisabled());
        await manual.getByLabel('中文').fill(zh);
        assert.equal(await manual.getByRole('checkbox').isChecked(),false,'手動補字必須由使用者明確勾選');
        await manual.getByRole('checkbox').check();
      };
      await page.setViewportSize({width:390,height:844});
      await fillManual('notebook','筆記本');
      await checkViewport();
      await captureUI('import-add-missing-word-390');
      await lesson.selectOption('0');
      assert.equal(await manual.count(),0,'手動補字只屬於補入時的那一段');
      await lesson.selectOption('1');
      assert.equal(await manual.getByLabel('英文').inputValue(),'notebook');
      assert.ok(await manual.getByRole('checkbox').isChecked());
      await page.setViewportSize({width:1280,height:844});
      await fillManual('lantern','燈籠');  // Same word as a parsed row; still saved only once.
      await addWord.click();
      await manual.getByRole('button',{name:'移除此筆預覽'}).click();
      assert.equal(await lesson.locator('option:checked').innerText(),'第二段（3 筆）');
      await checkViewport();
      assert.ok(!(await S()).vm_bundles['w_'+created],'補字與移除都只影響預覽');
      assert.equal(await course.inputValue(),created);
      assert.ok(await commit.isDisabled());
      await page.check('#vm-file-ack');
      assert.match(await page.locator('#vm-file-next').innerText(),/將新增 2 筆.*本次只匯入，不會指派班級/);
      await commit.click();
      await page.getByText('已新增 2 筆，略過重複 1 筆、意思衝突 0 筆。',{exact:true}).waitFor();
      assert.deepEqual(Object.values((await S()).vm_bundles['w_'+created].words).map(w=>w.en).sort(),['lantern','notebook']);
      assert.deepEqual((await S()).vm_bundles.courses.items[created].classIds,[]);
      const paste=page.locator('#import-course');
      await paste.selectOption(created);
      await page.fill('#import-text','lantern | 燈籠 | n.\ncompass | 指南針 | n. | The compass points north. | kʌmpəs');
      await page.locator('#vm-paste-commit').click();
      await page.locator('#import-msg').getByText('已新增 1 筆，略過重複 1 筆。').waitFor();
      const added=Object.values((await S()).vm_bundles['w_'+created].words);
      assert.equal(added.length,3);
      assert.deepEqual(added.filter(w=>w.en==='compass').map(w=>[w.pos,w.ex,w.phonetic]),[['n.','The compass points north.','kʌmpəs']]);
      await go('words');
      await page.locator('#filter-course').selectOption(created);
      const edit=page.locator('#word-list').getByText('lantern',{exact:true});
      await edit.waitFor();
      await page.locator('#word-list').getByRole('button',{name:'編輯',exact:true}).first().click();
      await page.fill('#edit-zh','提燈');
      await page.locator('button[onclick^="saveEditWord"]').click();
      await page.waitForFunction(id=>Object.values(window.__FAKE.stores['[DEFAULT]'].vm_bundles['w_'+id].words).some(w=>w.zh==='提燈'),created);
      await page.waitForSelector('#edit-zh',{state:'detached'});
      assert.deepEqual((await S()).vm_bundles.courses.items[created].classIds,[]);
      // Before assigning, neither a student nor a regular teacher sees the unassigned target.
      await page.evaluate(()=>{
        const f=window.__FAKE, db=f.stores['[DEFAULT]'];
        db.vm_accounts??={};db.vm_uids??={};
        db.vm_accounts.bhcs00999={name:'合成備課驗收學生',role:'student',classes:['高中-高三']};
        db.vm_uids.prepPupil={accountId:'bhcs00999',role:'student'};
        db.logins.bhcs00999={authEmail:'bhcs00999@stu.bhcs.local',uid:'prepPupil'};
        f.users['bhcs00999@stu.bhcs.local']={uid:'prepPupil',pass:'test-prep-pw'};
        db.vm_accounts.bhcst0002={...(db.vm_accounts.bhcst0002||{}),role:'teacher',assignedClasses:['國中-國一']};
      });
      const leave=async()=>{await page.evaluate(()=>window.logout());await waitScreen('s-login');};
      await leave();await login('bhcst0002','teachpw');await waitScreen('s-admin');await go('import');
      await page.waitForSelector('#import-course option[value="c1"]',{state:'attached'});
      assert.equal(await paste.locator('option').evaluateAll(xs=>xs.some(o=>o.textContent==='合成匯入課程')),false);
      await chooseFile('follow-up.pdf');
      await page.locator('#vm-file-preview').waitFor();
      assert.ok(await launchCreate.isHidden());
      assert.equal(await course.locator('option').evaluateAll(xs=>xs.some(o=>o.textContent==='合成匯入課程')),false);
      await leave();await login('bhcs00999','test-prep-pw');await waitScreen('s-student');
      await page.waitForFunction(()=>document.getElementById('h-total').textContent==='0');
      await leave();await login('admin','adminpw');await waitScreen('s-admin');
      await cls.selectOption('高中-高三');await go('courses');
      const loose=page.locator('#loose-courses');
      await loose.waitFor();
      const reveal=loose.getByRole('button',{name:/顯示/});
      if(await reveal.count())await reveal.click();
      await loose.getByRole('button',{name:'加到高中 高三'}).click();
      await page.waitForFunction(id=>window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items[id].classIds.includes('高中-高三'),created);
      await leave();await login('bhcs00999','test-prep-pw');await waitScreen('s-student');
      await page.waitForFunction(()=>document.getElementById('h-total').textContent==='3');

    }
    await page.setViewportSize({width:420,height:900});
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
  });
  if(process.env.VM_PRIVATE_IMPORT_FILES){await testVocabularyFile();await browser.close();return;}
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
  await step('主管通知：學生寫入的內容只當文字顯示，不會執行', async () => {
    await page.evaluate(() => {
      const s = window.__FAKE.stores['[DEFAULT]'];
      s.vm_notifications = { 'bhcs09999_國中-國一_coursedone': { type:'course_completed', studentId:'bhcs09999',
        studentName:'<img src=x data-xss="1" onerror="window.__xss=1">', className:'<b data-xss="2">國中</b>',
        classId:'國中-國一', learnedCount:'<i data-xss="3">9</i>', createdAt:Date.now(), read:false },
        legacy_other: { type:'custom', studentId:'bhcs09999', message:'<img src=x data-xss="4" onerror="window.__xss=4">', createdAt:1, read:false } };
    });
    await go('today'); await go('accounts');
    const box = page.locator('#admin-notifications');
    await box.getByText('通知（2）').waitFor();
    assert.equal(await box.locator('[data-xss]').count(), 0);
    assert.match(await box.innerText(), /<img src=x data-xss="1"/);
    assert.match(await box.innerText(), /共 0 字/);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    await box.getByRole('button', { name: '標為已讀', exact: true }).first().click();
    await box.getByText('通知（1）').waitFor();
    await box.getByRole('button', { name: '標為已讀', exact: true }).first().click();
    await page.waitForFunction(() => !document.getElementById('admin-notifications').textContent.trim());
    assert.ok(Object.values((await S()).vm_notifications).every(n => n.read === true));
  });
  await step('帳號頁新增學生：一位也走同一個流程，太短的密碼被擋', async () => {
    await page.locator('#account-list').getByRole('button', { name: '新增學生', exact: true }).click();
    const modal = page.locator('.vm-roster-enroll');
    await modal.locator('#roster-class').selectOption('國中-國一');
    await modal.locator('#roster-names').fill('王 小明');
    await modal.getByRole('radio', { name: '全部用同一組密碼' }).check();
    await modal.locator('#roster-pass').fill('123');
    await modal.getByRole('button', { name: '建立帳號' }).click();
    await modal.getByRole('status').getByText('共用密碼至少 6 碼').waitFor();
    assert.ok(!(await S()).vm_accounts);
  });
  await step('建立學生帳號：資料庫不存密碼；帳號列表可搜尋', async () => {
    const modal = page.locator('.vm-roster-enroll');
    await modal.locator('#roster-pass').fill('abc123'); await modal.getByRole('button', { name: '建立帳號' }).click();
    await modal.getByText(/已建立 1 個帳號（國中 國一）/).waitFor();
    assert.ok((await modal.textContent()).includes('bhcs00001'));
    const s = await S(), a = s.vm_accounts.bhcs00001;
    assert.equal(a.role, 'student'); assert.equal(a.nameKey, '王小明'); assert.deepEqual(a.classes, ['國中-國一']);
    assert.ok(!('password' in a)); assert.ok(!JSON.stringify(s).includes('abc123'));
    assert.equal(s.logins.bhcs00001.authEmail, 'bhcs00001@stu.bhcs.local'); assert.equal(s.vm_uids[a.uid].accountId, 'bhcs00001');
    assert.ok(!('mustChangePassword' in a), '還沒打開「第一次登入要換密碼」時不加標記');
    // 名冊不存成檔案：沒有下載 CSV；登入單只在列印時出現，印完就拿掉
    assert.equal(await modal.getByRole('button', { name: /下載/ }).count(), 0);
    await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    await modal.getByRole('button', { name: '列印登入單' }).click();
    assert.equal(await page.evaluate(() => window.__printed), 1);
    const slip = await page.evaluate(() => ({ text: document.getElementById('print-slips')?.textContent || '', cls: document.body.classList.contains('printing-slips'), shown: getComputedStyle(document.getElementById('print-slips')).display }));
    assert.ok(slip.text.includes('bhcs00001') && slip.text.includes('王 小明') && slip.text.includes('abc123') && slip.cls, JSON.stringify(slip));
    assert.equal(slip.shown, 'none', '螢幕上不顯示登入單');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.evaluate(() => !!document.getElementById('print-slips') || document.body.classList.contains('printing-slips')), false);
    await modal.getByRole('button', { name: '完成', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.vm-modal') && document.getElementById('acct-search'));
    await page.fill('#acct-search', '小明');
    assert.equal(await page.textContent('#acct-search-count'), '符合 1 / 1 位');
    await page.fill('#acct-search', '國一');
    assert.equal(await page.textContent('#acct-search-count'), '符合 1 / 1 位');
    await page.fill('#acct-search', 'zzz');
    assert.equal(await page.isVisible('#acct-search-empty'), true);
    await page.fill('#acct-search', '');
    assert.equal(await page.textContent('#acct-search-count'), '共 1 位');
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
  await step('主管桌機與手機：教材和帳號從同一個主選單進入',async()=>{
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      const nav=page.locator('#admin-tab-bar');
      await nav.getByRole('button',{name:'教材',exact:true}).press('Enter');
      await page.locator('#admin-sub-bar').getByRole('button',{name:'課程',exact:true}).waitFor();
      await checkViewport(); await captureUI('admin-materials-'+width);
      await nav.getByRole('button',{name:'設定',exact:true}).click();
      await page.locator('#admin-sub-bar').getByRole('button',{name:'帳號',exact:true}).press('Enter');
      await page.locator('#account-list').waitFor();await checkViewport();await captureUI('admin-accounts-'+width);
    }
    await page.setViewportSize({width:420,height:900});
  });
  await step('登出回到登入頁', async () => { await page.evaluate(() => window.logout()); await waitScreen('s-login'); });

  await step('老師登入只讀本班單字包，切班才讀新班，切回用快取', async () => {
    const state = await page.evaluate(() => {
      const db=window.__FAKE.stores['[DEFAULT]'], books=db.vm_bundles, first='國中-國一', second='國中-國二';
      const old={index:structuredClone(books._index),courses:structuredClone(books.courses),assigned:db.vm_accounts.bhcst0002.assignedClasses,secondClass:db.vm_classes[second]||null,last:localStorage.getItem('vm_admin_class')};
      localStorage.setItem('vm_admin_class',first);
      db.vm_accounts.bhcst0002.assignedClasses=[first,second];
      db.vm_classes[second]={level:'國中',grade:'國二'};
      const ids=Array.from({length:9},(_,i)=>'readScope'+i);
      const ver=books._index.c+10000;
      books._index.c=books.courses.ver=ver;
      ids.forEach((id,i)=>{
        const classIds=i===0?[first]:i===1?[first,second]:i<6?[second]:[];
        books.courses.items[id]={name:'Read Scope '+i,classId:first,classIds};
        books._index.w[id]=ver;
        books['w_'+id]={cid:id,ver,words:{['word'+i]:{cid:id,en:'scopeword'+i,zh:'合成'}}};
      });
      window.__FAKE.gets.length=0;
      return {old,ids,first,second};
    });
    const read=()=>page.evaluate(()=>window.__FAKE.gets.filter(x=>x.startsWith('vm_bundles/w_readScope')).map(x=>x.split('_').at(-1)).sort());
    const reset=()=>page.evaluate(()=>{window.__FAKE.gets.length=0;});
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await page.waitForFunction(()=>document.getElementById('at-class-label').textContent.trim()==='國中 國一');
    const cold=await read();
    console.log('    teacher scope cold fixture: '+cold.length+' word bundles');
    assert.deepEqual(cold,state.ids.slice(0,2));
    await reset();
    await page.evaluate(cid=>window.setAdminClass(cid),state.second);
    assert.deepEqual(await read(),state.ids.slice(2,6),'跨班共用教材不重讀');
    await reset();
    await page.evaluate(cid=>window.setAdminClass(cid),state.first);
    assert.deepEqual(await read(),[]);
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(({old,ids,second})=>{
      const db=window.__FAKE.stores['[DEFAULT]'], books=db.vm_bundles;
      db.vm_accounts.bhcst0002.assignedClasses=old.assigned;
      if(old.secondClass)db.vm_classes[second]=old.secondClass;else delete db.vm_classes[second];
      books._index=old.index;books.courses=old.courses;
      ids.forEach(id=>delete books['w_'+id]);
      if(old.last==null)localStorage.removeItem('vm_admin_class');else localStorage.setItem('vm_admin_class',old.last);
    },state);
  });

  const W = () => page.evaluate(() => window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_c1.words);
  const tk = sel => page.locator('#s-task ' + sel);
  // 回答目前這一題。right=false 時故意答錯
  const answer = async (right) => {
    const words = Object.values(await W());
    if (await tk('.tk-opt').count()) {
      const en = await tk('.tk-qw h1').textContent(); const zh = words.find(w => w.en === en).zh;
      if (right) await tk(`.tk-opt span:text-is("${zh}")`).click();      // 完全相同才算（「字1」不能點到「字11」）
      else await tk('.tk-opt').filter({ hasNotText: zh }).first().click();
    } else {
      const zh = await tk('.tk-qw h1').textContent(); const en = words.find(w => w.zh === zh).en;
      await tk('#tk-fill').fill(right ? en.toUpperCase() : 'zzz'); await tk('#tk-fill').press('Enter');
    }
    if (right) { await page.waitForFunction(() => document.querySelector('#tk-sheet.ok')?.textContent.includes('答對了')); await page.waitForFunction(() => !document.querySelector('#tk-sheet.ok')); }   // 答對會自動跳下一題
    else { await page.waitForFunction(() => document.querySelector('#tk-sheet.no')?.textContent.includes('答錯了')); await tk('#tk-next').click(); }
  };
  const rankReads = () => page.evaluate(() => (window.__FAKE.measure || []).filter(x=>x.col==='vm_rank'&&x.kind==='list'));   // 排名查詢（不含讀自己那一份）
  const ownRankGets = () => page.evaluate(() => (window.__FAKE.measure || []).filter(x=>x.col==='vm_rank'&&x.kind==='get').length);
  await page.evaluate(() => {
    const f=window.__FAKE, db=f.stores['[DEFAULT]']; f.measure=[]; db.vm_rank={};
    for(let k=2;k<=200;k++) db.vm_rank['bhcs'+String(k).padStart(5,'0')]={
      name:'測試 '+k,score:k===25?115:k,classes:[k<=25?'國中-國一':'國中-國二']
    };
  });
  await step('學生登入看到今日分頁與今日任務', async () => {
    await login('bhcs00001', 'abc123'); await waitScreen('s-student');
    assert.equal(await page.textContent('#stu-name'), '王 小明');
    assert.equal(await page.textContent('#home-hello'), '王 小明，今天學點新單字');
    assert.equal(mammothRequests, 0, '學生開頁不該載入 docx 解析器');
    await page.waitForFunction(() => document.getElementById('h-total').textContent === '12' && document.getElementById('h-rank').textContent === '25');
    const hero = await page.textContent('#daily-tasks-container');
    assert.ok(hero.includes('5') && hero.includes('個單字') && hero.includes('新字 5・複習 0・大約 2 分鐘') && hero.includes('開始今天的任務'), hero);
    assert.equal(await page.locator('#stu-nav button').count(), 4);
    assert.ok((await S()).vm_rank.bhcs00001);
    assert.deepEqual((await rankReads()).map(x=>[x.n,x.constraints]), [[25,[{type:'where',field:'classes',op:'array-contains',val:'國中-國一'}]]]);
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
      const action=await page.locator('#daily-tasks-container .go').boundingBox();
      const nav=await page.locator('#stu-nav').boundingBox();
      assert.ok(action.height>=44 && action.y+action.height<nav.y);
      assert.equal(await page.locator('.atlas-steps [aria-current="step"]').innerText(),'背誦');
    }
    const beforeStudy=structuredClone((await S()).vm_users.bhcs00001);
    await page.getByRole('button',{name:'翻字卡',exact:true}).click();
    await page.locator('#study-course').waitFor();
    assert.deepEqual((await S()).vm_users.bhcs00001,beforeStudy);
    await page.click('#stu-nav button:has-text("今日")');
    await page.getByRole('button',{name:/班級排名/}).click();
    await page.setViewportSize({width:420,height:900});
    await page.waitForFunction(() => document.querySelectorAll('#rank-list .rank-row').length===25);
    assert.equal((await rankReads()).length,1); // 回首頁和班級榜共用短快取
    await page.click('[data-rank-mode="school"]');
    await page.waitForFunction(() => document.querySelectorAll('#rank-list .rank-row').length===30);
    assert.deepEqual((await rankReads()).at(-1).constraints,[{type:'orderBy',field:'score',dir:'desc'},{type:'limit',val:30}]);
    assert.equal((await rankReads()).at(-1).n,30);
    assert.match(await page.locator('#rank-list .rank-row').first().innerText(),/200 分/);
    await page.waitForFunction(()=>document.getElementById('rank-scope').textContent.includes('班級排名：第 25 名'));
    assert.ok(!(await page.textContent('#rank-list')).includes('王 小明'));
    await page.click('[data-rank-mode="class"]');
    await page.waitForFunction(() => document.querySelectorAll('#rank-list .rank-row').length===25);
    assert.equal((await rankReads()).length,2);
    await page.click('#stu-nav button:has-text("今日")');
  });
  await step('學生桌機、手機一致：底部導覽標出目前位置',async()=>{
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      await page.locator('#stu-nav button[data-g=practice]').press('Enter');
      assert.equal(await page.locator('#stu-nav button[data-g=practice]').getAttribute('aria-current'),'page');
      await checkViewport(); await captureUI('student-practice-'+width);
      await page.locator('#stu-nav button[data-g=home]').click();
      await page.locator('#daily-tasks-container .go').waitFor();await checkViewport();
      await captureUI('student-today-'+width);
    }
    await page.setViewportSize({width:420,height:900});
  });
  await step('自由測驗答對一題：加分、排名同步，但不會把字標成已學會', async () => {
    await page.click('#stu-nav button:has-text("練習")'); await page.click('#t-practice .rowcard:has-text("自由測驗")');
    assert.equal(await page.textContent('#stu-sub-title'), '自由測驗');
    await page.click('#quiz-start');
    await page.evaluate(()=>{window.__FAKE.rejectRankSet=true;});
    const en = await page.textContent('#q-word');
    const zh = Object.values(await W()).find(w => w.en === en).zh;
    await page.click(`.quiz-opt:text-is("${zh}")`);
    await page.waitForFunction(() => document.getElementById('q-options').textContent.includes('答對了'));   // 對錯有文字，不只靠顏色
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].vm_users.bhcs00001.score === 10);
    const s = await S(); assert.equal(s.vm_rank.bhcs00001.score, 0,'摘要寫入失敗不顯示未確認排名積分');
    const beforeRank=(await rankReads()).length;
    await page.click('#stu-nav button:has-text("今日")');
    await page.waitForFunction(()=>document.getElementById('h-rank').textContent==='25');
    assert.equal((await rankReads()).length,beforeRank+1,'摘要寫入失敗，下一次查排名走正常讀取');
    await page.evaluate(()=>{delete window.__FAKE.rejectRankSet;});

    assert.equal(Object.keys(s.vm_users.bhcs00001.known || {}).length, 0);      // 以前會標成已學會，讓每日新字往後跳
    assert.equal(s.vm_users.bhcs00001.practice.pts, 10);
  });
  await step('自由測驗一天最多 100 分', async () => {
    await page.evaluate(async () => {
      window.__FAKE.pauseRankAck=true;
      for (let i = 0; i < 12; i++) await window.__vmTest.updateScore('w0', true);
    });
    assert.equal((await S()).vm_users.bhcs00001.score, 100);
    await page.evaluate(()=>{window.__FAKE.releaseRankAck();delete window.__FAKE.releaseRankAck;}); // 較舊的確認不得蓋回較新的分數

  });
  await step('排名頁只用摘要資料', async () => {
    await page.click('#stu-nav button:has-text("我的")'); await page.click('#t-me .rowcard:has-text("排名")');
    await page.waitForFunction(() => document.getElementById('rank-list').textContent.includes('王 小明') && document.getElementById('rank-list').textContent.includes('100 分'));
    await page.click('#stu-sub button'); await page.waitForFunction(() => document.getElementById('t-me').style.display === 'block');
  });
  await step('每日任務：背誦（還不熟的字會再出現一次）', async () => {
    await page.evaluate(()=>{window.__FAKE.stores['[DEFAULT]'].vm_settings.class_progress_rollout={teacherSummariesOnly:true,writeClassWrongIds:true};});
    await page.click('#stu-nav button:has-text("今日")');
    await page.click('#daily-tasks-container .go');
    await page.waitForFunction(() => /word\d+/.test(document.querySelector('#s-task .tk-en')?.textContent || ''));
    assert.ok((await tk('.tk-card').textContent()).includes('新單字'));
    const first = await tk('.tk-en').textContent();
    await tk('button:has-text("還不熟")').click();
    for (let i = 0; i < 2; i++) await tk('button:has-text("記住了")').click();
    const fourth = await tk('.tk-en').textContent();
    const beforeExit = structuredClone((await S()).vm_users.bhcs00001);
    await tk('.tk-x').click();                                                    // 背到一半離開：位置和「還不熟」都留著
    await page.waitForFunction(() => document.getElementById('s-task').style.display === 'none');
    const mid = await page.textContent('#daily-tasks-container');
    assert.ok(mid.includes('接著背單字') && mid.includes('字卡背到 3 / 6') && mid.includes('大約 1 分鐘') && mid.includes('接著背第 4 張'), mid);
    assert.deepEqual((await S()).vm_users.bhcs00001, beforeExit, '背到一半只存在這台裝置，不寫資料庫');
    await page.click('#daily-tasks-container .go');
    await page.waitForFunction(() => document.querySelector('#s-task .tk-cnt')?.textContent.trim() === '4 / 6');
    assert.equal(await tk('.tk-en').textContent(), fourth);
    for (let i = 0; i < 2; i++) await tk('button:has-text("記住了")').click();
    assert.equal(await tk('.tk-en').textContent(), first);                        // 排到最後再出現
    assert.ok((await tk('.tk-card').textContent()).includes('再看一次'));
    assert.equal(await tk('.tk-zh').count(), 0);                                  // 第二次先遮住意思
    await tk('.tk-reveal').click(); assert.equal(await tk('.tk-zh').count(), 1);
    await tk('button:has-text("記住了")').click();
    await page.waitForFunction(() => document.querySelector('#s-task .tk-h1')?.textContent.includes('接著測驗 5 題'));
    const d = (await S()).vm_users.bhcs00001.daily_progress; const k = Object.keys(d)[0];
    assert.ok(d[k].studyDone && !d[k].quizDone && d[k].doneIds.length === 5 && d[k].forgotIds.length === 1, JSON.stringify(d));
    globalThis.__studyForgot = d[k].forgotIds[0];
    const summaryCol='vm_class_progress/國中-國一/days/'+k.slice(-10)+'/students';
    assert.equal((await S())[summaryCol].bhcs00001.status,'studied');
    assert.ok(!('wrongIds' in (await S())[summaryCol].bhcs00001),'背完但還沒測驗不存錯字摘要');

  });
  await step('背完離開再回來：直接接測驗，不用重背', async () => {
    await tk('.tk-x').click();
    await page.waitForFunction(() => document.getElementById('s-task').style.display === 'none');
    assert.ok((await page.textContent('#daily-tasks-container')).includes('接著完成測驗'));
    await page.click('#daily-tasks-container .go');
    await page.waitForFunction(() => document.querySelector('#s-task .tk-h1')?.textContent.includes('字卡已經背完了'));
    await tk('button:has-text("開始測驗")').click();
  });
  await step('每日任務：續答、只訂正錯題，跨午夜重試存檔仍只加一次分', async () => {
    const wrongWords = [];
    for (let i = 0; i < 5; i++) {
      if (i < 2) { const h = await tk('.tk-qw h1').textContent(); const w = Object.values(await W()).find(x => x.en === h || x.zh === h); wrongWords.push(w.id); }
      await answer(i >= 2);
      if (i === 2) {   // 作答到一半重新整理：已答的題目要留著
        await page.waitForFunction(() => document.querySelector('#s-task .tk-cnt')?.textContent.trim() === '4 / 5');
        await page.evaluate(() => window.taskExit());
        assert.ok((await page.textContent('#daily-tasks-container')).includes('繼續第 4 題'));
        await page.click('#daily-tasks-container .go');
        await page.waitForFunction(() => document.querySelector('#s-task .tk-cnt')?.textContent.trim() === '4 / 5');
      }
    }
    await page.waitForFunction(() => document.querySelector('#s-task .tk-h1')?.textContent.includes('5 題答對 3 題'));
    const fix = await tk('.tk').textContent();
    assert.ok(fix.includes('剩 2 個字要訂正') && fix.includes('開始訂正（2 題）') && (fix.includes('選成「') || fix.includes('拼成 zzz')), fix);
    assert.equal((await S()).vm_users.bhcs00001.score, 100);                     // 還沒完成：不加分
    await page.evaluate(() => window.taskExit());                            // 考完離開：今日頁要說還剩幾個字要訂正
    const card = await page.textContent('#daily-tasks-container');
    assert.ok(card.includes('繼續訂正 2 個字') && (await page.textContent('.atlas-steps [aria-current=step]'))==='訂正', card);
    await page.click('#daily-tasks-container .go');
    await page.waitForFunction(() => document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 2 個字要訂正'));
    await tk('button:has-text("開始訂正")').click();
    await answer(false);                                                          // 訂正又錯：同一題再來一次，不加分
    await answer(true);
    await page.evaluate(()=>{window.__FAKE.summaryWriteFailure=true;});
    await answer(true);
    await tk('.tk-h1').filter({hasText:'成績還沒存起來'}).waitFor();
    assert.equal((await S()).vm_users.bhcs00001.score,100,'批次被拒時不加分');
    assert.equal((await S()).vm_rank.bhcs00001.score,100,'連動存檔被拒時不更新排名');
    const beforeRank=(await rankReads()).length;
    const retryDay=await page.evaluate(()=>{
      delete window.__FAKE.summaryWriteFailure; window.__FAKE.pauseRankAck=true;
      // Let the queued result cross Taiwan midnight without disturbing real browser timers.
      window.__preRetryNow=Date.now;
      Date.now=()=>window.__preRetryNow()+86400000;
      return window.__vmTest.todayStr();
    });
    await tk('button:has-text("再存一次")').click();
    await page.waitForFunction(() => document.querySelector('#s-task .tk-h1')?.textContent.includes('今天的任務完成了'));
    const res = await tk('.tk').textContent();
    assert.ok(res.includes('3 / 5') && res.includes('5 / 5') && res.includes('+30') && res.includes('很快會再複習的字'), res);
    const u = (await S()).vm_users.bhcs00001; const k = Object.keys(u.daily_progress)[0]; const d = u.daily_progress[k];
    const summaryCol='vm_class_progress/國中-國一/days/'+k.slice(-10)+'/students';
    const savedSummary=(await S())[summaryCol].bhcs00001;
    assert.deepEqual(Object.keys(savedSummary).sort(),['accuracy','status','updatedAt','wrongIds']);
    assert.deepEqual([...savedSummary.wrongIds].sort(),[...wrongWords].sort(),'只記第一次答錯的字，不重計訂正，也不含讀卡片時按的不熟');
    assert.deepEqual(savedSummary.wrongIds,d.wrongWords);
    assert.equal(savedSummary.status,'completed');
    assert.equal(savedSummary.accuracy,60);
    assert.deepEqual((await S()).vm_users.bhcs00001.classProgressReceipt,{classId:'國中-國一',day:k.slice(-10)});
    assert.notEqual(retryDay,k.slice(-10),'cross-day retry is saved to the original task date');
    assert.equal(u.daily_progress['國中-國一_'+retryDay],undefined);
    await page.evaluate(()=>{
      Date.now=window.__preRetryNow; delete window.__preRetryNow;
      delete window.__FAKE.stores['[DEFAULT]'].vm_settings.class_progress_rollout;
    });

    await page.setViewportSize({width:390,height:844});
    const toast=page.locator('#achievement-toast');
    await toast.filter({hasText:'解鎖 2 個成就：第一步、百分達人'}).waitFor();
    assert.deepEqual(u.achievements, ['first_day','score_100']);
    await page.waitForFunction(()=>!!document.getElementById('achievement-toast').getBoundingClientRect().width);
    const bounds=await toast.boundingBox();
    assert.ok(bounds.x>=0 && bounds.x+bounds.width<=390);
    assert.equal(await page.locator('body > div').filter({hasText:/解鎖.*(第一步|百分達人)/}).count(),1);
    await page.setViewportSize({width:420,height:900});
    assert.equal(u.score, 130);                                                   // 只算第一次作答：3 題 × 10
    assert.ok(d.quizDone && d.finalPct === 60 && d.retries === 2 && d.quizCorrect === 3, JSON.stringify(d));
    assert.equal(Object.keys(u.known).length, 5);
    const [d1, d2] = await page.evaluate(day => [1, 2].map(n => window.__vmTest.dayShift(day,n)),retryDay);
    const again = new Set([...wrongWords, globalThis.__studyForgot]);
    assert.equal(Object.keys(u.sr).length, 5);
    for (const [key, v] of Object.entries(u.sr)) {                               // 答錯或「還不熟」的字明天複習，其餘隔兩天
      const weak = again.has(key.split('_').pop());
      assert.equal(v.level, weak ? 0 : 1, key); assert.equal(v.nextDate, weak ? d1 : d2, key);
    }
    for (const id of wrongWords) assert.ok(u.notebook.includes(id));              // 答錯的字進複習本
    const rk = (await S()).vm_rank.bhcs00001; assert.equal(rk.score, 130); assert.equal(rk.learned, 5);
    await tk('button:has-text("回到今日")').click();
    await page.waitForFunction(() => document.getElementById('daily-tasks-container').textContent.includes('今天的任務完成了'));
    assert.ok((await page.textContent('#home-streak')).includes('連續 1 天'));
    assert.equal(await page.textContent('#h-learned'), '5');
    await page.waitForFunction(()=>document.getElementById('h-rank').textContent==='2');
    assert.equal((await rankReads()).length,beforeRank,'摘要未確認前沿用已確認的班級排名');
    await page.evaluate(()=>{window.__FAKE.releaseRankAck();delete window.__FAKE.releaseRankAck;});
    await page.waitForFunction(()=>document.getElementById('h-rank').textContent==='1');
    await page.getByRole('button',{name:/班級排名/}).click();
    await page.waitForFunction(()=>document.querySelector('#rank-list .rank-row')?.textContent.includes('130 分'));
    assert.equal((await rankReads()).length,beforeRank,'摘要確認後重排既有 25 人快取，回首頁及開班級榜皆不讀');
    await page.click('[data-rank-mode="school"]');
    await page.waitForFunction(()=>document.querySelectorAll('#rank-list .rank-row').length===30);
    assert.equal((await rankReads()).length,beforeRank+1,'全校榜點開才重新查詢');
    assert.equal((await rankReads()).at(-1).n,30);
    await page.click('#stu-nav button:has-text("今日")');

  });
  await step('打怪：手機與桌機可直接作答；掉體力、重試、魔王與通關都不改積分或每日紀錄', async () => {
    const before=(await S()).vm_users.bhcs00001;
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    const start=async()=>{
      await page.click('#stu-nav button:has-text("練習")');
      await page.click('#t-practice button:has-text("開始打怪")');
      await page.waitForSelector('#bt-arena');
    };
    const compact=async selector=>{
      const result=await page.evaluate(selector=>{
        const bar=document.getElementById('stu-nav').getBoundingClientRect();
        const art=document.querySelector('.bt-enemy-spot').getBoundingClientRect();
        const back=document.querySelector('#stu-sub button').getBoundingClientRect();
        return Array.from(document.querySelectorAll(selector)).every(el=>{
          const r=el.getBoundingClientRect();
          return r.height>=44 && r.top>=0 && r.bottom<=bar.top && r.left>=0 && r.right<=innerWidth;
        }) && back.bottom<=art.top && scrollY===0 && document.documentElement.scrollWidth===innerWidth;
      },selector);
      assert.ok(result,'打怪操作超出畫面：'+selector);
    };
    const answer=async correct=>{
      const prompt=await page.textContent('#dq-word');
      const input=page.locator('#dq-fill');
      if(await input.count()){
        await input.fill(correct ? prompt.replace('字','word') : 'wrong');
        await input.press('Enter');
      } else {
        const zh=prompt.replace('word','字');
        const buttons=page.locator('#dq-options .quiz-opt');
        await (correct ? buttons.filter({hasText:new RegExp('^'+zh+'$')}) : buttons.filter({hasNotText:new RegExp('^'+zh+'$')}).first()).click();
      }
      await page.waitForSelector('#dq-next');
      await page.waitForFunction(ok=>document.getElementById('bt-feedback').textContent.startsWith(ok?'答對':'答錯'),correct);
    };
    await start(); assert.equal(await page.textContent('#stu-sub-title'),'打怪');
    await page.waitForFunction(()=>document.getElementById('bt-monster-main')?.hidden);
    assert.equal(await page.locator('.bt-fallback').isVisible(),true);
    assert.equal(await page.locator('.bt-vital label').first().evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
    await compact('#dq-options button');
    const firstPrompt=await page.textContent('#dq-word');
    await answer(false);
    // 選中文的題目答錯，要告訴學生正確的中文，不是英文
    assert.ok((await page.textContent('#bt-feedback')).includes('正確答案：'+firstPrompt.replace('word','字')),await page.textContent('#bt-feedback'));
    assert.deepStrictEqual((await S()).vm_users.bhcs00001.notebook,before.notebook,'打怪答錯不逐題寫入複習本');
    assert.equal(await page.textContent('#bt-hp'),'2 / 3');
    assert.equal(await page.textContent('#bt-mhp-text'),'5 / 5');
    await page.click('#dq-next');
    assert.equal(await page.locator('#dq-fill').count(),1);
    assert.notEqual(await page.evaluate(()=>document.activeElement.id),'dq-fill');
    await compact('#dq-fill, #dq-options button');
    await answer(false); await page.click('#dq-next');
    await answer(false); assert.equal(await page.textContent('#bt-hp'),'0 / 3');
    await page.click('#dq-next');
    assert.equal(await page.locator('.bt-result h2').textContent(),'這關再試一次');
    // 體力用完時一次存下答錯紀錄和複習本
    const missed=await page.waitForFunction(old=>{
      const qs=window.__FAKE.stores['[DEFAULT]'].vm_users.bhcs00001.quiz_stats||{};
      const ids=Object.keys(qs).filter(id=>qs[id].attempts===(old[id]?.attempts||0)+1&&qs[id].correct===(old[id]?.correct||0));
      return ids.length===3&&ids;
    },before.quiz_stats||{}).then(h=>h.jsonValue());
    const nbAfterLoss=(await S()).vm_users.bhcs00001.notebook||[];
    assert.ok(missed.every(id=>nbAfterLoss.includes(id)),'答錯的字要進複習本');
    assert.equal(await page.getByRole('button',{name:'回到練習',exact:true}).isVisible(),true);
    await page.getByRole('button',{name:'再打一場',exact:true}).click();
    assert.equal(await page.textContent('#bt-hp'),'3 / 3');
    assert.ok((await page.textContent('#bt-arena')).includes('第 1 / 3 關'));

    await page.setViewportSize({width:1280,height:900});
    await compact('#dq-options button');
    for(let q=0;q<12;q++){
      if(q===10){
        await page.waitForFunction(()=>document.getElementById('bt-monster-main')?.naturalWidth>0);
        assert.ok((await page.textContent('#bt-arena')).includes('最終關'));
        // 魔王關改出複習本裡的字（包含剛剛答錯的）
        assert.ok((await page.textContent('#bt-arena')).includes('魔王用你常錯的 2 個字出題'));
      }
      if(q>=10) assert.ok(nbAfterLoss.includes('w'+(await page.textContent('#dq-word')).replace(/^(字|word)/,'')),'魔王關要出複習本的字');
      await answer(true);
      if(q===0) assert.equal(await page.textContent('#bt-mhp-text'),'4 / 5');
      await page.click('#dq-next');
    }
    assert.equal(await page.locator('.bt-result h2').textContent(),'全部打倒了');
    assert.match(await page.locator('.bt-result').textContent(),/魔王倒下了！全 3 關通關，12 個字全部答對/);
    assert.equal(await page.getByRole('button',{name:'再打一場',exact:true}).isVisible(),true);
    await page.waitForFunction(()=>Object.keys(window.__FAKE.stores['[DEFAULT]'].vm_users.bhcs00001.quiz_stats||{}).length===12);
    const after=(await S()).vm_users.bhcs00001;
    assert.equal(after.score,before.score); assert.deepStrictEqual(after.daily_progress,before.daily_progress);
    assert.deepStrictEqual(after.known,before.known);
    await page.getByRole('button',{name:'回到練習',exact:true}).click();
    assert.equal(await page.locator('#study-course').count(),1);
    await start(); await page.click('#stu-sub button');
    await page.waitForSelector('#t-practice');
    assert.equal(await page.locator('#bt-arena').count(),0);
    assert.equal(await page.locator('#study-course').count(),1);
    await page.emulateMedia({reducedMotion:'reduce'});   // 回到整份測試的預設（關動畫）
    await page.setViewportSize({width:420,height:900});
  });
  await step('打怪或結果畫面蓋掉字卡分頁後，切回字卡與重新登入都正常', async () => {
    await page.evaluate(() => { window.stuTab('rank'); window.stuTab('study'); });
    await page.waitForFunction(() => !!document.getElementById('study-course') && /word\d+/.test(document.getElementById('study-en').textContent));
    // 打怪打到一半則不能被換掉
    await page.evaluate(() => { document.getElementById('t-study').innerHTML = '<div id="bt-arena">打怪中</div>'; window.stuTab('rank'); window.stuTab('study'); });
    assert.equal(await page.textContent('#t-study'), '打怪中');
    // 留著被蓋掉的狀態登出再登入：以前會出現「Cannot set properties of null」
    await page.evaluate(() => { document.getElementById('t-study').innerHTML = '<div>全部打倒了</div>'; });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'abc123'); await waitScreen('s-student');
    assert.ok(!(await page.textContent('#login-err')).includes('Cannot'));
  });
  await step('新版練習：手機和桌機字卡可用鍵盤翻面，不查外部照片也不改學習紀錄', async () => {
    const before=structuredClone((await S()).vm_users.bhcs00001);
    const stockRequests=[];
    const onRequest=req=>{if(/(^|[.])unsplash[.]com$/i.test(new URL(req.url()).hostname)) stockRequests.push(req.url());};
    page.on('request',onRequest);
    await page.setViewportSize({width:390,height:844});
    await page.click('#stu-nav button:has-text("練習")');
    await page.click('#t-practice button:has-text("字卡")');
    const flip=page.getByRole('button',{name:'顯示中文'});
    assert.match(await page.textContent('#study-progress'),/^1 \/ 12$/);
    assert.equal(await page.locator('#study-prev').isDisabled(),true);
    await flip.focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#study-front').isVisible(),false);
    assert.match(await page.locator('#study-zh').innerText(),/^字\d+$/);
    assert.equal(await page.getByRole('button',{name:'回到英文'}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'下一張'}).click();
    assert.match(await page.textContent('#study-progress'),/^2 \/ 12$/);
    assert.equal(await page.locator('#study-back').isVisible(),false);
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
      const b=await page.locator('#study-flip').boundingBox();
      const nav=await page.locator('#stu-nav').boundingBox();
      assert.ok(b.height>=44 && b.y+b.height<nav.y);
    }
    await page.getByRole('button',{name:'上一張'}).click();
    assert.match(await page.textContent('#study-progress'),/^1 \/ 12$/);
    await page.getByRole('button',{name:'顯示中文'}).click();
    assert.match(await page.locator('#study-zh').innerText(),/^字\d+$/);
    await page.evaluate(()=>{
      window.__studySpeech=[];
      window.__studySpeakOriginal=window.speakWord;
      window.speakWord=word=>window.__studySpeech.push(word);
    });
    try{
      await page.getByRole('button',{name:'回到英文'}).click();
      const firstWord=await page.textContent('#study-en');
      await page.getByRole('button',{name:'播放單字'}).click();
      assert.deepStrictEqual(await page.evaluate(()=>window.__studySpeech),[firstWord]);
      await page.locator('#auto-speak-toggle').check();
      await page.getByRole('button',{name:'下一張'}).click();
      const nextWord=await page.textContent('#study-en');
      await page.waitForFunction(word=>window.__studySpeech.length===2&&window.__studySpeech[1]===word,nextWord);
    }finally{
      await page.locator('#auto-speak-toggle').uncheck();
      await page.evaluate(()=>{
        window.speakWord=window.__studySpeakOriginal;
        delete window.__studySpeakOriginal;
        delete window.__studySpeech;
      });
      page.off('request',onRequest);
    }
    assert.deepStrictEqual(stockRequests,[]);
    assert.equal(await page.locator('#flip-card img').count(),0);
    assert.deepStrictEqual((await S()).vm_users.bhcs00001,before);
    await page.click('#stu-sub button');
  });
  await step('新版自由測驗：拼字和選擇可完成；達上限後仍可練習，不動每日任務', async () => {
    const before=structuredClone((await S()).vm_users.bhcs00001);
    await page.setViewportSize({width:390,height:844});
    await page.click('#t-practice button:has-text("自由測驗")');
    if(await page.locator('#quiz-change').isVisible()) await page.locator('#quiz-change').click();
    await page.selectOption('#quiz-count','5'); await page.selectOption('#quiz-mode','fill');
    assert.match(await page.innerText('#quiz-setup-note'),/拼出英文單字/);
    await page.click('#quiz-start');
    assert.notEqual(await page.evaluate(()=>document.activeElement.id),'fill-input');
    const input=page.getByRole('textbox',{name:'英文拼字'});
    let b=await input.boundingBox(), nav=await page.locator('#stu-nav').boundingBox();
    assert.ok(b.height>=44 && b.y+b.height<nav.y);
    for(let i=0;i<5;i++){
      const answer=(await page.textContent('#q-word')).replace('字','word');
      await input.fill(i===0?'wrong':answer);
      await input.press('Enter');
      await page.waitForSelector('#q-next-btn');
      assert.match(await page.innerText('#fill-result'),i===0?/答錯了.*word/:/答對了/);
      if(i===4) assert.equal(await page.textContent('#q-next-btn'),'看結果');
      await page.click('#q-next-btn');
    }
    assert.equal(await page.textContent('#r-correct'),'4/5');
    assert.equal(await page.textContent('#r-pts'),'+0');
    const after=(await S()).vm_users.bhcs00001;
    assert.equal(after.score,before.score);
    assert.deepStrictEqual(after.known,before.known);
    assert.deepStrictEqual(after.daily_progress,before.daily_progress);
    await page.getByRole('button',{name:'回到練習',exact:true}).click();
    await page.setViewportSize({width:1280,height:900});
    await page.click('#t-practice button:has-text("自由測驗")'); await page.selectOption('#quiz-mode','mc'); await page.click('#quiz-start');
    assert.equal(await page.locator('#q-options .quiz-opt').count(),4);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await page.click('#stu-sub button');
  });
  await step('自由測驗分數與答題：延遲或回應中斷時不能開新輪；重試不重複記錄', async () => {
    await page.click('#stu-nav button:has-text("練習")');
    await page.click('#t-practice button:has-text("自由測驗")');
    await page.getByRole('button',{name:'重新選題',exact:true}).click();
    await page.selectOption('#quiz-mode','mc');
    await page.click('#quiz-start');
    const words=Object.values(await W());
    const question=async()=>{const prompt=await page.textContent('#q-word');return words.find(w=>w.en===prompt);};
    const a=await question();
    const original=structuredClone((await S()).vm_users.bhcs00001);
    await page.evaluate(()=>{window.__FAKE.quizWriteTrap={};});
    await page.locator('#q-options .quiz-opt').filter({hasNotText:new RegExp('^'+a.zh+'$')}).first().click();
    await page.waitForFunction(()=>typeof window.__FAKE.releaseQuizWrite==='function');
    assert.equal(await page.locator('#quiz-change').isDisabled(),true);
    assert.match(await page.innerText('#quiz-save-status'),/正在儲存/);
    await page.click('#stu-nav button:has-text("練習")');
    await page.click('#stu-sub button');
    assert.equal(await page.locator('#quiz-game').isVisible(),true);
    assert.equal(await page.locator('#q-next-btn').isVisible(),false);
    assert.deepStrictEqual((await S()).vm_users.bhcs00001.quiz_stats,original.quiz_stats);
    await page.evaluate(()=>{const f=window.__FAKE;f.releaseQuizWrite();delete f.releaseQuizWrite;});
    await page.waitForSelector('#q-next-btn');
    const saved=(await S()).vm_users.bhcs00001;
    assert.equal(saved.quiz_stats[a.id].attempts,(original.quiz_stats[a.id]?.attempts||0)+1);
    assert.ok(saved.notebook.includes(a.id));

    await page.getByRole('button',{name:'重新選題',exact:true}).click();
    await page.click('#quiz-start');
    const b=await question();
    // On a new Taipei date the first answer is eligible for points again.
    await page.clock.setFixedTime(new Date(Date.now()+86400000));
    await page.evaluate(()=>{window.__FAKE.quizWriteTrap={dropAck:true};});
    await page.locator('#q-options .quiz-opt').filter({hasText:new RegExp('^'+b.zh+'$')}).click();
    await page.waitForFunction(()=>typeof window.__FAKE.releaseQuizWrite==='function');
    await page.evaluate(()=>{const f=window.__FAKE;f.releaseQuizWrite();delete f.releaseQuizWrite;});
    await page.waitForSelector('#quiz-save-retry');
    assert.equal(await page.locator('#quiz-change').isDisabled(),true);
    await page.getByRole('button',{name:'重試儲存'}).click();
    await page.waitForSelector('#q-next-btn');
    const after=(await S()).vm_users.bhcs00001;
    assert.equal(after.quiz_stats[b.id].attempts,(saved.quiz_stats[b.id]?.attempts||0)+1);
    assert.equal(after.quiz_stats[b.id].correct,(saved.quiz_stats[b.id]?.correct||0)+1);
    assert.equal(after.quiz_stats[a.id].attempts,saved.quiz_stats[a.id].attempts+(a.id===b.id?1:0));
    assert.equal(after.score,saved.score+10);
    assert.equal(after.practice.pts,10);
    assert.deepStrictEqual(after.daily_progress,saved.daily_progress);
    await page.clock.setFixedTime(new Date());
    await page.click('#stu-sub button');
  });
  await step('新版文法：鍵盤選題組、答題看解析，結果保留原計分', async () => {
    const before=(await S()).vm_users.bhcs00001.score;
    await page.evaluate(()=>{
      const store=window.__FAKE.stores['[DEFAULT]'];
      store.vm_grammar_sets={quarter:{name:'動詞練習',desc:'選適合的動詞'},extra:{name:'句型練習'}};
      store.vm_grammar_questions={
        a:{setId:'quarter',q:'I　　　happy.',opts:['am','is','are','be'],ans:0,analysis:'I 要配 am。'},
        b:{setId:'quarter',q:'We　　　ready.',opts:['are','am','is','be'],ans:0,analysis:'We 要配 are。'},
        c:{setId:'extra',q:'How are you?',opts:['Fine','is','am','be'],ans:0,analysis:'問候用語。'}
      };
    });
    await page.setViewportSize({width:390,height:844});
    await page.click('#t-practice button:has-text("文法")');
    const set=page.getByRole('button',{name:/動詞練習.*2 題/});
    await set.focus(); await page.keyboard.press('Enter');
    await page.locator('#grammar-opts button').nth(1).click();
    assert.match(await page.locator('#grammar-quiz-card [role=status]').innerText(),/答錯了.*正確答案[：:].*[\s\S]*解析/);
    await page.getByRole('button',{name:'下一題',exact:true}).click();
    await page.locator('#grammar-opts button').first().click();
    await page.getByRole('button',{name:'看結果',exact:true}).click();
    assert.equal(await page.textContent('#gr-pct'),'50%'); assert.equal(await page.textContent('#gr-pts'),'+5');
    assert.match(await page.locator('#grammar-wrong-list').innerText(),/你的答案[\s\S]*正確答案[\s\S]*解析/);
    await page.waitForFunction(score=>window.__FAKE.stores['[DEFAULT]'].vm_users.bhcs00001.score===score,before+5);
    await page.setViewportSize({width:1280,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await page.getByRole('button',{name:'回到題組列表',exact:true}).click();
    await set.waitFor({state:"visible"});
    // 同一組當天再做一次只是練習，不再加分。
    await set.focus(); await page.keyboard.press('Enter');
    await page.locator('#grammar-opts button').first().click();
    await page.getByRole('button',{name:'下一題',exact:true}).click();
    await page.locator('#grammar-opts button').first().click();
    await page.getByRole('button',{name:'看結果',exact:true}).click();
    assert.equal(await page.textContent('#gr-pct'),'100%'); assert.equal(await page.textContent('#gr-pts'),'+0');
    assert.match(await page.textContent('#grammar-result-subtitle'),/今天已經拿過積分/);
    const again=(await S()).vm_users.bhcs00001;
    assert.equal(again.score,before+5); assert.deepStrictEqual(again.practice.g,['quarter']);
    await page.getByRole('button',{name:'回到題組列表',exact:true}).click();
    await set.waitFor({state:"visible"});
    await page.setViewportSize({width:420,height:900});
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
    await page.evaluate(() => window.stuTab('me')); await page.click('#t-me .rowcard:has-text("修改密碼")');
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
  await step('打怪通關收進怪物圖鑑（存在 achievements 裡）；成就頁有長期成就和進度', async () => {
    const before=structuredClone((await S()).vm_users.bhcs00001);
    const dexOf=u=>(u.achievements||[]).filter(a=>a.startsWith('dex:'));
    // 前面打怪通關一場：史萊姆、哥布林、魔王。還沒打倒過的怪會先出場
    assert.deepEqual(dexOf(before).map(a=>a.split(':')[1]).sort(),['demon_lord','goblin','slime']);
    await page.setViewportSize({width:390,height:844});
    await page.click('#stu-nav button:has-text("練習")');
    await page.click('#t-practice button:has-text("開始打怪")');
    await page.waitForSelector('#bt-arena');
    assert.equal(await page.textContent('#bt-arena h2'),'骷髏兵');
    await page.evaluate(()=>window.__vmTest.finishBattle());
    await page.waitForFunction(()=>document.querySelector('.bt-result h2')?.textContent==='全部打倒了');
    assert.match(await page.locator('.bt-result').textContent(),/圖鑑新收集：骷髏兵、蝙蝠。/);
    await page.waitForFunction(()=>(window.__FAKE.stores['[DEFAULT]'].vm_users.bhcs00001.achievements||[]).filter(a=>a.startsWith('dex:')).length===5);
    const after=(await S()).vm_users.bhcs00001;
    assert.ok(dexOf(after).some(a=>/^dex:demon_lord:\d{4}-\d{2}-\d{2}:2$/.test(a)),dexOf(after).join());
    assert.ok(dexOf(after).some(a=>/^dex:skeleton:\d{4}-\d{2}-\d{2}:1$/.test(a)),dexOf(after).join());
    assert.deepEqual(after.achievements.filter(a=>!a.startsWith('dex:')),before.achievements.filter(a=>!a.startsWith('dex:')));
    assert.equal(after.score,before.score); assert.deepStrictEqual(after.daily_progress,before.daily_progress);
    await page.getByRole('button',{name:'回到練習',exact:true}).click();

    await page.click('#stu-nav button:has-text("我的")'); await page.click('#t-me .rowcard:has-text("怪物圖鑑")');
    assert.equal(await page.textContent('#stu-sub-title'),'怪物圖鑑');
    assert.ok((await page.textContent('#dex-list')).includes('已收集 5 / 15 種怪物'));
    assert.equal(await page.locator('#dex-list .dex-card:not(.dex-locked)').count(),5);
    assert.equal(await page.locator('#dex-list .dex-locked').count(),10);
    assert.equal(await page.locator('#dex-list .dex-locked img').count(),0,'沒打倒的怪不露出圖');
    assert.equal(await page.locator('#dex-list .dex-locked').first().locator('b').textContent(),'？？？');
    assert.match(await page.locator('#dex-list .dex-card:has-text("魔王")').textContent(),/打倒 2 次/);
    await page.waitForFunction(()=>[...document.querySelectorAll('#dex-list .dex-card')].find(c=>c.textContent.includes('史萊姆'))?.querySelector('img').hidden);
    assert.equal(await page.locator('#dex-list .dex-card:has-text("史萊姆") .bt-fallback').isVisible(),true,'圖載不到時用剪影');
    await page.waitForFunction(()=>[...document.querySelectorAll('#dex-list .dex-card')].find(c=>c.textContent.includes('哥布林'))?.querySelector('img').naturalWidth>0);
    await checkViewport(); await captureUI('student-dex-390');

    await page.click('#stu-sub button'); await page.click('#t-me .rowcard:has-text("成就")');
    assert.equal(await page.textContent('#stu-sub-title'),'成就');
    const badges=await page.textContent('#badges-list');
    assert.ok(badges.includes('長期成就') && badges.includes('百日修行') && badges.includes('圖鑑全收集'),badges);
    assert.equal(await page.locator('#badges-list .bdg-h ~ .bdg-row').count(),10);
    const doneRows=Object.entries(after.daily_progress||{}).filter(([,d])=>d?.quizDone);
    const days=new Set(doneRows.map(([k])=>k.slice(-10))).size, perfect=new Set(doneRows.filter(([,d])=>d.finalPct===100).map(([k])=>k.slice(-10))).size;
    assert.ok(days>=1 && perfect<5);
    assert.ok(badges.includes(`已完成 ${days} / 100 天`),badges);
    assert.match(badges,/已收集 5 \/ 15 種/);
    assert.match(badges,/已打倒 6 \/ 50 隻/);
    assert.ok(badges.includes(`已完成 ${perfect} / 5 天`),'完美測驗要累積 5 天全對，和一次過關不同');
    assert.equal(await page.locator('#badges-list .bdg-row:has-text("一次過關")').getAttribute('class'),perfect?'bdg-row':'bdg-row locked');
    await checkViewport(); await captureUI('student-badges-390');
    await page.click('#stu-sub button'); await page.waitForFunction(() => document.getElementById('t-me').style.display === 'block');
    await page.setViewportSize({width:420,height:900});
  });
  await step('學生全程沒有被規則擋下的請求', async () => assert.deepEqual(await page.evaluate(() => window.__FAKE.denied), []));
  await page.evaluate(() => window.logout()); await waitScreen('s-login');

  await step('換帳號後不沿用排名，同一班也不接收前一個帳號的延遲確認', async () => {
    // 用既有的合成同學當第二個登入者，不改動老師或主管的名冊。
    await page.evaluate(()=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'], id='bhcs00025', uid='rankSecondUid', authEmail=id+'@stu.bhcs.local';
      f.users[authEmail]={uid,pass:'synthetic25'};
      db.logins[id]={uid,authEmail};
      db.vm_uids[uid]={accountId:id,role:'student'};
      db.vm_accounts[id]={role:'student',name:'測試 25',classes:['國中-國一'],uid,authEmail};
      db.vm_users[id]={...structuredClone(db.vm_users.bhcs00001),score:115};
      f.pauseRankAck=true;
    });
    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await page.waitForFunction(()=>typeof window.__FAKE.releaseRankAck==='function');
    await page.evaluate(()=>window.logout()); await waitScreen('s-login');
    const beforeRank=(await rankReads()).length;
    await login('bhcs00025','synthetic25'); await waitScreen('s-student');
    await page.waitForFunction(()=>document.getElementById('h-rank-of').textContent==='共 25 人');
    assert.equal(await page.textContent('#stu-score'),'115');
    await page.getByRole('button',{name:/班級排名/}).click();
    await page.waitForFunction(()=>document.querySelectorAll('#rank-list .rank-row').length===25);
    await page.evaluate(async ()=>{
      const f=window.__FAKE, release=f.releaseRankAck;
      delete f.releaseRankAck;
      release();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    assert.match(await page.locator('#rank-list .rank-row').filter({hasText:'(我)'}).innerText(),/測試 25.*\(我\)[\s\S]*115 分/);
    assert.equal((await rankReads()).length,beforeRank+1,'新工作階段只查一次；舊確認不重新查詢也不重畫');
    await page.evaluate(()=>window.logout()); await waitScreen('s-login');
    await page.evaluate(()=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'], id='bhcs00025';
      delete f.users[id+'@stu.bhcs.local']; delete db.logins[id]; delete db.vm_uids.rankSecondUid;
      delete db.vm_accounts[id]; delete db.vm_users[id];
    });
  });

  await step('同中文與例句：同輪拼法可接受、例句不露答案、選擇題只有一個相同意思', async () => {
    const original=await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'], bundle=db.vm_bundles.w_c1;
      const old={user:structuredClone(db.vm_users.bhcs00001),bundle:structuredClone(bundle)};
      Object.assign(bundle.words.w0,{en:'cap',zh:'帽子',pos:'n.',ex:'I wore a cap.'});
      Object.assign(bundle.words.w1,{en:'hat',zh:'　帽子 ',pos:'n.'});
      Object.assign(bundle.words.w2,{en:'library',zh:'圖書館',ex:'Library is a quiet place; meet me outside the LIBRARY.'});
      Object.assign(bundle.words.w3,{en:'apple',zh:'蘋果',ex:'An apple is smaller than two apples.'});
      Object.assign(bundle.words.w4,{en:'look up',zh:'查找',ex:'Look   UP the word in a dictionary.'});
      Object.assign(bundle.words.w5,{en:'hood',zh:'帽子'}); // not in this daily round
      bundle.ver++;db.vm_bundles._index.w.c1=bundle.ver;
      const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10), key='國中-國一_'+day;
      db.vm_users.bhcs00001.daily_progress[key]={studyDone:true,quizDone:false,doneIds:['w0','w1','w2','w3','w4']};
      const cache='vm_task_bhcs00001_'+key;
      localStorage.setItem(cache,JSON.stringify({quiz:[['w0','fill'],['w2','fill'],['w3','fill'],['w4','fill'],['w1','mc']],ans:[]}));
      return {...old,cache};
    });
    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await page.locator('#daily-tasks-container .go').click();
    await tk('#tk-fill').waitFor();
    assert.match(await tk('.quiz-cloze').innerText(),/意思相同/);
    assert.ok(!(await tk('.quiz-cloze').innerText()).includes('cap'));
    // Same Chinese but another word outside today's quiz is not accepted.
    await tk('#tk-fill').fill('hood');
    await tk('#tk-fill-btn').click();
    await tk('#tk-next').click();
    const libraryHint=await tk('.quiz-cloze [lang=en]').innerText();
    assert.doesNotMatch(libraryHint,/library/i);
    assert.equal(libraryHint.split('＿＿＿').length-1,2);
    await tk('#tk-fill').fill('LIBRARY'); await tk('#tk-fill-btn').click();
    await tk('.tk-qw h1:text-is("蘋果")').waitFor();
    assert.equal(await tk('.quiz-cloze').count(),0); // "apples" would leave part of the answer readable
    await tk('#tk-fill').fill('apple'); await tk('#tk-fill-btn').click();
    await tk('.quiz-cloze [lang=en]').waitFor();
    assert.match(await tk('.quiz-cloze [lang=en]').innerText(),/^＿＿＿ the word/);
    await tk('#tk-fill').fill('LOOK   UP');await tk('#tk-fill-btn').click();
    await tk('.tk-opt').first().waitFor();
    const normalized=(await tk('.tk-opt').allTextContents()).map(s=>s.normalize('NFKC').replace(/\s+/g,''));
    assert.equal(normalized.filter(x=>x==='帽子').length,1);
    await page.evaluate(async({cache})=>{
      await window.taskExit();
      const out=JSON.parse(localStorage.getItem(cache));out.ans=[];
      localStorage.setItem(cache,JSON.stringify(out));
    },original);
    await page.locator('#daily-tasks-container .go').click();
    await tk('#tk-fill').fill(' HAT ');await tk('#tk-fill-btn').click();
    await tk('#tk-sheet:has-text("答對了")').waitFor();
    await page.evaluate(()=>window.taskExit());
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(({user,bundle,cache})=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      bundle.ver=db.vm_bundles.w_c1.ver+1;
      db.vm_bundles.w_c1=bundle;db.vm_bundles._index.w.c1=bundle.ver;
      db.vm_users.bhcs00001=user;localStorage.removeItem(cache);
    },original);
  });
  await step('闖關：五種小遊戲、過關地圖、魔王訂正；計分、錯字和存檔照舊，窄手機不超出畫面', async () => {
    const original=await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'], bundle=db.vm_bundles.w_c1;
      const old={user:structuredClone(db.vm_users.bhcs00001),bundle:structuredClone(bundle)};
      Object.assign(bundle.words.w0,{en:'banana',zh:'香蕉'});
      Object.assign(bundle.words.w1,{en:'pencil',zh:'鉛筆'});
      Object.assign(bundle.words.w2,{en:'tiger',zh:'老虎'});
      Object.assign(bundle.words.w3,{en:'look up',zh:'查找',pos:'v.'});
      Object.assign(bundle.words.w4,{en:'apple',zh:'蘋果'});
      Object.assign(bundle.words.w5,{en:'robot',zh:'機器人'});
      bundle.ver++;db.vm_bundles._index.w.c1=bundle.ver;
      const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10), key='國中-國一_'+day;
      db.vm_users.bhcs00001.daily_progress[key]={studyDone:true,quizDone:false,doneIds:['w0','w1','w2','w3','w4','w5']};
      const cache='vm_task_bhcs00001_'+key;
      localStorage.setItem(cache,JSON.stringify({quiz:[['w2','mc'],['w0','fill'],['w4','mc'],['w3','fill'],['w5','mc'],['w1','mc']],ans:[]}));
      return {...old,cache,key,score:db.vm_users.bhcs00001.score||0};
    });
    const force=v=>page.evaluate(v=>localStorage.setItem('vm_force_games',v),v);
    const game=()=>page.getAttribute('#s-task .gm-q','data-game');
    const fits=async (name,{small=true}={})=>{
      const r=await page.evaluate(()=>{
        const box=document.getElementById('s-task');
        const small=[...box.querySelectorAll('button')].filter(b=>b.offsetParent&&!b.closest('.tk-sheet')&&b.getBoundingClientRect().height<44&&!b.classList.contains('gm-cell'));
        return {over:box.scrollWidth-box.clientWidth,page:document.documentElement.scrollWidth-innerWidth,small:small.map(b=>b.className+':'+b.textContent.trim())};
      });
      assert.ok(r.over<=0&&r.page<=0,name+' 超出畫面寬度 '+JSON.stringify(r));
      if(small) assert.deepEqual(r.small,[],name+' 有太小的按鈕');
      await captureUI('quest-'+name);
    };
    const okNext=async()=>{
      await page.waitForFunction(()=>document.querySelector('#tk-sheet.ok')?.textContent.includes('答對了'));
      await page.waitForFunction(()=>!document.querySelector('#tk-sheet.ok'));
    };
    await force('chest,blocks');
    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await page.setViewportSize({width:360,height:740});
    await page.locator('#daily-tasks-container .go').click();
    // 1 寶箱挑字：看中文選英文
    await tk('.gm-q').waitFor();
    assert.equal(await game(),'chest');
    assert.equal(await tk('.tk-qw h1').textContent(),'老虎');
    assert.match(await tk('.gm-hud').innerText(),/第 1 \/ 2 關[\s\S]*寶箱挑字/);
    assert.equal(await tk('.gm-chest').count(),4);
    await fits('chest-360');
    await tk('.gm-chest span:text-is("tiger")').click();
    assert.match(await tk('#tk-sheet.ok').innerText(),/答對了[\s\S]*\+10/);
    await okNext();
    // 2 音節積木：照念的順序點
    assert.equal(await game(),'blocks');
    let rest='banana';
    while(rest){
      const pieces=tk('.gm-pool .gm-piece:not(.used)'), texts=(await pieces.allTextContents()).map(t=>t.toLowerCase());
      const k=texts.map((t,j)=>[t,j]).filter(([t])=>rest.startsWith(t)).sort((a,b)=>b[0].length-a[0].length)[0];
      assert.ok(k,'排不出 banana：'+texts);
      await pieces.nth(k[1]).click(); rest=rest.slice(k[0].length);
    }
    await fits('blocks-360');
    await tk('.gm-check').click();
    assert.match(await tk('#tk-sheet.ok').innerText(),/連對 2/);
    await okNext();
    await page.evaluate(()=>window.taskExit());
    // 3 聽音雷達：單字先藏起來，可以按「顯示單字」
    await force('listen,spell-tiles');
    await page.locator('#daily-tasks-container .go').click();
    await tk('.gm-q').waitFor();
    assert.equal(await game(),'listen');
    assert.equal(await tk('[data-word]').isVisible(),false);
    await tk('.gm-peek').click();
    assert.equal(await tk('[data-word]').textContent(),'apple');
    await fits('listen-360');
    await tk('.tk-opt span:text-is("蘋果")').click();
    await okNext();
    // 4 拼字魔法（字母寶石）：先放一個不在答案裡的字母，一定錯
    assert.equal(await game(),'spell');
    assert.equal(await tk('.gm-gem').count(),8,'look up 6 個字母加 2 個干擾字母');
    assert.equal(await tk('.gm-gap').count(),1,'空格固定顯示');
    const gems=await tk('.gm-gem').allTextContents();
    const decoy=gems.findIndex(ch=>!'lookup'.includes(ch));
    await tk('.gm-gem').nth(decoy).click();
    for(let n=0;n<5;n++) await tk('.gm-pool .gm-gem:not(.used)').first().click();
    assert.equal(await tk('.gm-gem:not(.used)').count(),2);
    await fits('tiles-360');
    await tk('.gm-check').click();
    await page.waitForFunction(()=>document.querySelector('#tk-sheet.no')?.textContent.includes('答錯了'));
    assert.match(await tk('#tk-sheet.no').innerText(),/可用的答案：look up/);
    await tk('#tk-next').click();
    await page.evaluate(()=>window.taskExit());
    // 5 氣球泡泡，第一關打完出現地圖和星星
    await force('balloon,spell-type');
    await page.locator('#daily-tasks-container .go').click();
    await tk('.gm-q').waitFor();
    assert.equal(await game(),'balloon');
    await fits('balloon-360');
    await tk('.gm-balloon span:text-is("機器人")').click();
    await tk('.gm-clear').waitFor();
    assert.equal(await tk('.gm-clear .tk-h1').textContent(),'第 1 關過關！');
    assert.equal(await tk('.gm-clear-badge .gm-stars i.on').count(),2,'錯 1 題拿 2 顆星');
    assert.equal(await tk('.tk-cnt').textContent(),'5 / 6','過關畫面顯示已經答完的題數');
    assert.equal(await tk('.gm-node.done').count(),1);
    await fits('stage-clear-360');
    await tk('button:has-text("前往第 2 關")').click();
    assert.match(await tk('.gm-hud').innerText(),/第 2 \/ 2 關/);
    await tk('.gm-balloon span:text-is("鉛筆")').click();
    // 答錯的字變魔王：只訂正那一個字
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('6 題答對 5 題'));
    assert.ok((await tk('.tk').textContent()).includes('剩 1 個字要訂正'));
    assert.equal(await tk('.gm-boss-intro').count(),1);
    await fits('boss-intro-360');
    await tk('button:has-text("開始訂正")').click();
    assert.match(await tk('.gm-boss').innerText(),/還剩 1 個錯字/);
    await tk('#tk-fill').fill('look up'); await tk('#tk-fill-btn').click();
    assert.match(await tk('#tk-sheet.ok').innerText(),/命中魔王/);
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('今天的任務完成了'));
    const res=await tk('.tk').innerText();
    const u0=(await S()).vm_users.bhcs00001, bonus=((u0.completed_courses||[]).length-(original.user.completed_courses||[]).length)*50;
    assert.ok(res.includes('5 / 6')&&res.includes('+'+(50+bonus))&&res.includes('通關！')&&!res.includes('完美通關'),res);
    await fits('result-360',{small:false});   // 結果頁下面「移出複習本」是原本就有的小按鈕
    const u=(await S()).vm_users.bhcs00001, d=u.daily_progress[original.key];
    assert.ok(d.quizDone&&d.finalPct===83&&d.quizCorrect===5&&d.quizTotal===6&&d.retries===1,JSON.stringify(d));
    assert.deepEqual(d.wrongWords,['w3']);
    assert.equal(u.score,original.score+50+bonus,'只算第一次作答 5 題 × 10，訂正不加分');
    assert.ok(u.notebook.includes('w3'));
    await page.setViewportSize({width:420,height:900});
    await page.evaluate(()=>{window.taskHome();localStorage.setItem('vm_force_games','balloon,spell-type');});
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(({user,bundle,cache})=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      bundle.ver=db.vm_bundles.w_c1.ver+1;
      db.vm_bundles.w_c1=bundle;db.vm_bundles._index.w.c1=bundle.ver;
      db.vm_users.bhcs00001=user;localStorage.removeItem(cache);
    },original);
  });
  await step('拼字積木：10 題保留（3 積木＋7 整字），重複積木與片語照常評分', async () => {
    const original=await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'], bundle=db.vm_bundles.w_c1;
      const old={user:structuredClone(db.vm_users.bhcs00001),bundle:structuredClone(bundle)};
      const entries=[['hamburger','漢堡'],['banana','香蕉'],['cabin','木屋'],['the','定冠詞'],['cake','蛋糕'],
        ['rain','下雨'],['ship','船'],['ice cream','冰淇淋'],['T-shirt','短袖上衣'],['region','地區']];
      for(const id of Object.keys(bundle.words)) if(!/^w[0-9]$/.test(id)) delete bundle.words[id];
      entries.forEach(([en,zh],i)=>Object.assign(bundle.words['w'+i],{en,zh,ex:''}));
      bundle.ver++;db.vm_bundles._index.w.c1=bundle.ver;
      return old;
    });
    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await page.setViewportSize({width:390,height:844});
    await page.click('#stu-nav button:has-text("練習")');
    await page.click('#t-practice button:has-text("自由測驗")');
    if(await page.locator('#quiz-change').isVisible()) await page.locator('#quiz-change').click();
    await page.selectOption('#quiz-course','c1');
    await page.selectOption('#quiz-mode','blocks');
    await page.selectOption('#quiz-count','5');
    assert.match(await page.innerText('#quiz-setup-note'),/共 5 題：拼字積木 3 題、整字拼寫 2 題/);
    await page.selectOption('#quiz-count','10');
    assert.match(await page.innerText('#quiz-setup-note'),/共 10 題：拼字積木 3 題、整字拼寫 7 題/);
    await page.click('#quiz-start');
    const words=Object.values(await W());
    let blocks=0, fills=0, wrong=0;
    for(let i=0;i<10;i++){
      assert.match(await page.textContent('#q-progress'),/\/ 10 題/);
      const zh=await page.textContent('#q-word'), w=words.find(x=>x.zh===zh);
      assert.ok(w,'找不到題目：'+zh);
      if(await page.locator('.sb-pool').count()){
        blocks++;
        const chips=page.locator('.sb-pool .sb-chip');
        const sizes=await page.$$eval('.sb-chip',els=>els.map(e=>e.getBoundingClientRect().height));
        assert.ok(sizes.every(h=>h>=44),'積木太小：'+sizes);
        if(w.en==='banana')assert.deepEqual((await chips.allTextContents()).sort(),['ba','na','na']);
        if(w.en!=='banana'&&!wrong){
          // 照打亂的順序直接送出：一定是錯的
          while(await chips.count()) await chips.first().click();
          await page.click('.sb-submit');
          await page.waitForSelector('#q-next-btn');
          assert.match(await page.innerText('#q-options .pr-feedback'),/答錯了/);
          assert.match(await page.innerText('.sb-right'),/・/);
          wrong++;
        } else {
          let rest=w.en.toLowerCase();
          while(rest){
            const texts=(await chips.allTextContents()).map(t=>t.toLowerCase());
            const k=texts.map((t,j)=>[t,j]).filter(([t])=>rest.startsWith(t)).sort((a,b)=>b[0].length-a[0].length)[0];
            assert.ok(k,'排不出 '+w.en+'：'+texts);
            const interchangeable=texts.map((t,j)=>[t,j]).filter(([t])=>t===k[0]);
            await chips.nth(interchangeable.at(-1)[1]).click(); rest=rest.slice(k[0].length);
          }
          await page.click('.sb-submit');
          await page.waitForSelector('#q-next-btn');
          assert.match(await page.innerText('#q-options .pr-feedback'),/答對了/);
        }
      } else {
        fills++;
        assert.ok(!/^(hamburger|banana|cabin)$/.test(w.en));
        const input=page.getByRole('textbox',{name:'英文拼字'});
        await input.fill(w.en); await input.press('Enter');
        await page.waitForSelector('#q-next-btn');
      }
      await page.click('#q-next-btn');
    }
    assert.equal(blocks,3);
    assert.equal(fills,7);
    assert.equal(wrong,1);
    assert.equal(await page.textContent('#r-correct'),'9/10');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await page.setViewportSize({width:1280,height:900});
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(({user,bundle})=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      bundle.ver=db.vm_bundles.w_c1.ver+1;
      db.vm_bundles.w_c1=bundle;db.vm_bundles._index.w.c1=bundle.ver;
      db.vm_users.bhcs00001=user;
    },original);
  });
  await step('單元闖關：同一套遊戲畫面練一個課程；不加分、不改複習排程和每日進度，全程不寫雲端；訂正可接續；只列本班課程，換帳號不沿用', async () => {
    // 合成的別班課程和別班學生，用完還原
    const saved=await page.evaluate(()=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'], cls='國小-合成班', id='bhcs00026', uid='questOtherUid', authEmail=id+'@stu.bhcs.local';
      const old={classes:structuredClone(db.vm_classes),settings:structuredClone(db.vm_class_settings),hadUser:!!f.users[authEmail]};
      db.vm_classes[cls]={id:cls,level:'國小',grade:'合成',createdAt:9};
      db.vm_class_settings[cls]={newWordsPerDay:5,dailyLimit:5,startDate:'2026-01-01',reviewCap:20};
      const b=db.vm_bundles;
      b.courses.items.cOther={id:'cOther',name:'別班課程',classId:cls,classIds:[cls],createdAt:50}; b.courses.ver++; b._index.c=b.courses.ver;
      b.w_cOther={cid:'cOther',ver:1,words:Object.fromEntries(['cat','dog','pig','hen','fox'].map((en,i)=>['o'+i,{id:'o'+i,cid:'cOther',en,zh:'別班字'+i,pos:'n.',createdAt:i}]))};
      b._index.w.cOther=1;
      f.users[authEmail]={uid,pass:'synthetic26'};
      db.logins[id]={uid,authEmail};
      db.vm_uids[uid]={accountId:id,role:'student'};
      db.vm_accounts[id]={role:'student',name:'測試 26',classes:[cls],uid,authEmail};
      db.vm_users[id]={...structuredClone(db.vm_users.bhcs00001),score:0,sr:{},daily_progress:{},notebook:[],quiz_stats:{},known:{},completed_courses:[]};
      return old;
    });
    const snap=()=>page.evaluate(()=>{ const db=window.__FAKE.stores['[DEFAULT]'];
      return JSON.stringify({u:db.vm_users.bhcs00001,r:db.vm_rank?.bhcs00001||null,p:Object.keys(db).filter(k=>k.startsWith('vm_class_progress')).map(k=>[k,db[k]])}); });
    const play=async(i,right)=>{
      if(!right) return answer(false);
      const words=Object.values(await W());
      if(await tk('.tk-opt').count()){ const en=await tk('.tk-qw h1').textContent(); await tk(`.tk-opt span:text-is("${words.find(w=>w.en===en).zh}")`).click(); }
      else { const zh=await tk('.tk-qw h1').textContent(); await tk('#tk-fill').fill(words.find(w=>w.zh===zh).en); await tk('#tk-fill').press('Enter'); }
      await page.waitForFunction(()=>document.querySelector('#tk-sheet.ok')?.textContent.includes('答對了'));
      assert.ok(!(await tk('#tk-sheet').textContent()).includes('+10'),'單元闖關答對不顯示 +10');
      await page.waitForFunction(()=>!document.querySelector('#tk-sheet.ok'));
    };
    const openQuest=async cid=>{ await page.evaluate(()=>window.stuTab('practice')); await page.selectOption('#quest-course',cid); await page.click('#quest-panel button:has-text("開始闖關")'); };
    const stuOpts=()=>page.$$eval('#quest-course option',o=>o.map(x=>x.value));
    const dialogsBefore=uiDialogs.length, deniedBefore=await page.evaluate(()=>window.__FAKE.denied.length);
    await page.evaluate(()=>localStorage.setItem('vm_force_games','balloon,spell-type'));

    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await page.evaluate(()=>window.stuTab('practice'));
    assert.deepEqual((await stuOpts()).includes('c1'),true);
    assert.equal((await stuOpts()).includes('cOther'),false,'別班課程不出現在清單');
    await page.evaluate(()=>window.startCoursePractice('cOther'));   // 直接叫別班課程也開不了
    assert.equal(await page.isVisible('#s-task'),false);
    assert.ok(uiDialogs.slice(dialogsBefore).some(d=>d.message.includes('沒有分派給你的班級')));
    const before=await snap();

    await openQuest('c1');
    await tk('.tk-h1').filter({hasText:'單元闖關'}).waitFor();
    const intro=await tk('.tk').textContent();
    assert.ok(intro.includes('不加積分')&&intro.includes('不改複習排程'),intro);
    const n=Number(intro.match(/共 (\d+) 題/)[1]);
    assert.ok(n>=4&&n<=10,'一場最多 10 個字：'+n);
    await tk('button:has-text("開始測驗")').click();
    for(let i=0;i<n;i++){
      if(i>0&&i%5===0) await tk('button:has-text("前往第")').click();
      await tk('.gm-q').waitFor();
      await play(i,i>=2);   // 前兩題故意答錯
    }
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 2 個字要訂正'));
    assert.ok((await tk('.tk-info').textContent()).includes('不會改複習時間'));
    // 再看字卡：沒有「加入複習本」，不會寫雲端
    await tk('button:has-text("先再看一次這 2 張字卡")').click();
    await tk('.tk-card').waitFor();
    assert.equal(await tk('.tk-ghost').count(),0,'單元闖關的字卡沒有加入複習本');
    await tk('button:has-text("下一張")').click();
    await tk('button:has-text("開始訂正")').click();
    await play(0,true);   // 打倒一個字
    // 真的重新整理：打倒的字不再出現
    await page.evaluate(()=>{window.__beforeReload=1;});
    await reloadPage(); await waitScreen('s-student');
    assert.equal(await page.evaluate(()=>window.__beforeReload),undefined,'頁面真的重新載入');
    await openQuest('c1');
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 1 個字要訂正'));
    // 離開再回來也一樣
    await page.evaluate(()=>window.taskExit());
    assert.equal(await page.isVisible('#t-practice'),true,'離開回到練習頁');
    await openQuest('c1');
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 1 個字要訂正'));

    // 換帳號：別班學生只看到自己班的課程，拿不到前一個人的暫存
    await page.evaluate(()=>window.logout()); await waitScreen('s-login');
    assert.equal(await page.isVisible('#s-task'),false);
    await login('bhcs00026','synthetic26'); await waitScreen('s-student');
    await page.evaluate(()=>window.stuTab('practice'));
    assert.deepEqual(await stuOpts(),['cOther'],'別班學生只看到自己班的課程');
    await page.evaluate(()=>window.startCoursePractice('c1'));
    assert.equal(await page.isVisible('#s-task'),false,'別班學生開不了 c1');
    await openQuest('cOther');
    await tk('.tk-h1').filter({hasText:'別班課程'}).waitFor();
    assert.ok((await tk('.tk-h1').textContent()).includes('共 5 題'),'不沿用前一個帳號的作答');
    await page.evaluate(()=>window.taskExit());
    await page.evaluate(()=>window.logout()); await waitScreen('s-login');

    // 換回原帳號：接著訂正最後一個字
    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await openQuest('c1');
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 1 個字要訂正'));
    await tk('button:has-text("開始訂正")').click();
    await play(0,true);
    await tk('.tk-h1').filter({hasText:'單元闖關完成'}).waitFor();
    const res=await tk('.tk').textContent();
    assert.ok(res.includes(`${n-2} / ${n}`)&&res.includes('不加分')&&res.includes('本次練習不計入正式積分')&&!res.includes('+10'),res);
    assert.equal(await snap(),before,'單元闖關不寫積分、排名、複習排程、每日進度、複習本或班級摘要');
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('vm_task_bhcs00001_')&&k.includes('_pr_')).length),0,'玩完清掉這台裝置的暫存');
    await tk('button:has-text("回到練習")').click();
    assert.equal(await page.isVisible('#t-practice'),true);
    assert.deepEqual(await page.evaluate(n=>window.__FAKE.denied.slice(n),deniedBefore),[]);
    await page.evaluate(()=>window.logout()); await waitScreen('s-login');
    await page.evaluate(old=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'], id='bhcs00026';
      db.vm_classes=old.classes; db.vm_class_settings=old.settings;
      const b=db.vm_bundles; delete b.courses.items.cOther; delete b.w_cOther; delete b._index.w.cOther; b.courses.ver++; b._index.c=b.courses.ver;   // 版本只往上加，不讓快取以為沒變
      delete db.logins[id]; delete db.vm_uids.questOtherUid; delete db.vm_accounts[id]; delete db.vm_users[id];
      if(!old.hadUser) delete f.users[id+'@stu.bhcs.local'];
      Object.keys(localStorage).filter(k=>k.startsWith('vm_task_'+id)).forEach(k=>localStorage.removeItem(k));
    },saved);
  });

  await step('每日任務：訂正到一半真的重新整理，只剩沒打倒的字；完成只加一次分', async () => {
    const setup=await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      const old=structuredClone(db.vm_users.bhcs00001), oldRank=structuredClone(db.vm_rank?.bhcs00001??null);
      const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10), key='國中-國一_'+day;
      db.vm_users.bhcs00001.daily_progress={...(db.vm_users.bhcs00001.daily_progress||{}),[key]:{studyDone:true,quizDone:false,doneIds:['w0','w1','w2','w3','w4','w5']}};
      // 測驗已做完：w0、w1 第一次答錯，其他 4 題答對
      localStorage.setItem('vm_task_bhcs00001_'+key,JSON.stringify({quiz:[['w0','mc'],['w1','mc'],['w2','mc'],['w3','mc'],['w4','mc'],['w5','mc']],
        ans:[{ok:false,given:'x'},{ok:false,given:'x'},{ok:true,given:''},{ok:true,given:''},{ok:true,given:''},{ok:true,given:''}],forgot:[]}));
      return {old,oldRank,key,score:db.vm_users.bhcs00001.score||0,rank:db.vm_rank?.bhcs00001?.score??null};
    });
    await page.evaluate(()=>localStorage.setItem('vm_force_games','balloon,spell-type'));
    await login('bhcs00001','newpass1'); await waitScreen('s-student');
    await page.click('#daily-tasks-container .go');
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 2 個字要訂正'));
    await tk('button:has-text("開始訂正")').click();
    await answer(true);   // 打倒一個字
    assert.equal((await S()).vm_users.bhcs00001.score,setup.score,'訂正中不加分');
    await reloadPage(); await waitScreen('s-student');
    assert.ok((await page.textContent('#daily-tasks-container')).includes('繼續訂正'),await page.textContent('#daily-tasks-container'));
    await page.click('#daily-tasks-container .go');
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('剩 1 個字要訂正'));
    await tk('button:has-text("開始訂正")').click();
    await answer(true);
    await page.waitForFunction(()=>document.querySelector('#s-task .tk-h1')?.textContent.includes('今天的任務完成了'));
    const res=await tk('.tk').textContent();
    const shown=Number(res.match(/這次積分\s*\+(\d+)/)[1]), bonus=Number(res.match(/多 (\d+) 分/)?.[1]||0);
    assert.equal(shown,40+bonus,'第一次答對 4 題 × 10（加上完成課程獎勵，如果有）：'+res);
    const after=await S();
    assert.equal(after.vm_users.bhcs00001.score,setup.score+shown,'只加一次分');
    assert.equal(after.vm_users.bhcs00001.daily_progress[setup.key].quizCorrect,4);
    assert.deepEqual([...after.vm_users.bhcs00001.daily_progress[setup.key].wrongWords].sort(),['w0','w1']);
    // 完成後再重新整理：不會再算一次
    await reloadPage(); await waitScreen('s-student');
    assert.equal((await S()).vm_users.bhcs00001.score,setup.score+shown,'重新整理後分數不變');
    await page.evaluate(()=>window.logout()); await waitScreen('s-login');
    await page.evaluate(({old,oldRank})=>{ const db=window.__FAKE.stores['[DEFAULT]']; db.vm_users.bhcs00001=old; if(oldRank) db.vm_rank.bhcs00001=oldRank; },setup);
  });

  await step('老師登入、查看學生分頁不查排名，也看不到帳號管理', async () => {
    const rankBefore=(await rankReads()).length;
    await login('bhcst0002', 'teachpw'); await waitScreen('s-admin');
    assert.equal(await page.textContent('#admin-role-tag'), '老師');
    // 一進來就是「今日」，班級選單只有自己負責的班
    await waitTodayCounts(1,0,0,0); // 學生前面已經做完今天的任務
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
    await page.getByRole('button',{name:'已完成 1',exact:true}).click();
    await page.locator('.tw-row').click();
    await page.getByRole('dialog',{name:'王 小明'}).waitFor();
    assert.match(await page.getByRole('dialog').innerText(),/任務已完成/);
    await page.getByRole('button',{name:'回到名單',exact:true}).click();
    assert.equal(await page.locator('#at-today').isVisible(),true);
    await go('students');
    await page.waitForFunction(() => document.getElementById('student-list-view').textContent.includes('王 小明'));
    assert.equal((await rankReads()).length,rankBefore);
    assert.deepEqual(await page.evaluate(() => window.__FAKE.denied), []);
  });
  await step('老師桌機與手機：名單可用鍵盤開啟，今日可直接調整新字量',async()=>{
    const nav=label=>page.locator('#admin-tab-bar').getByRole('button',{name:label,exact:true});
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      await nav('學生').press('Enter');
      const roster=page.locator('#student-list-view'), row=roster.getByRole('button',{name:/王 小明/});
      await row.waitFor();await checkViewport();
      assert.equal(await nav('學生').getAttribute('aria-current'),'page');
      assert.equal(await page.getByLabel('搜尋學生',{exact:true}).count(),1);
      await roster.getByRole('heading',{name:'今天收到的紀錄'}).waitFor();
      await page.evaluate(()=>window.scrollTo(0,0));
      await captureUI('teacher-students-'+width);
      await row.press('Enter');
      await page.locator('#stu-back-btn').click();
      assert.equal(await page.locator('#stu-panel-title').evaluate(el=>document.activeElement===el),true);
      await nav('今日').press('Enter');
      const adjust=page.locator('#at-today').getByRole('button',{name:/每日新字.*調整/});
      await adjust.waitFor();await captureUI('teacher-today-'+width);
      await adjust.click();
      await page.getByLabel('每日新單字數量',{exact:true}).waitFor();await checkViewport();
      await captureUI('teacher-settings-'+width);
    }
    await page.setViewportSize({width:420,height:900});
  });
  await step('老師手機完整流程：選班、加學生、指派教材、每日新字、今日進度都找得到', async () => {
    await page.setViewportSize({width:390,height:844});
    const nav=label=>page.locator('#admin-tab-bar').getByRole('button',{name:label,exact:true});
    const shot=async name=>{await page.evaluate(()=>window.scrollTo(0,0));await captureUI('flow-'+name,{fullPage:true});};
    await nav('今日').click();
    await page.locator('#at-today').getByRole('button',{name:/每日新字.*調整/}).waitFor();
    await shot('1-today');
    await nav('學生').click();
    await page.locator('#student-list-view').getByRole('button',{name:/王 小明/}).waitFor();
    await shot('2-students');
    await page.click('#stu-list-tools button:has-text("新增學生")');
    await page.locator('#roster-names').waitFor();
    await shot('3-add-students');
    await page.locator('.vm-modal').getByRole('button',{name:'取消',exact:true}).click();
    await nav('教材').click();
    await page.locator('#at-courses').waitFor();
    await page.waitForTimeout(300);
    await shot('4-courses');
    await nav('設定').click();
    await page.getByLabel('每日新單字數量',{exact:true}).waitFor();
    await shot('5-daily-words');
    await nav('今日').click();
    await page.locator('#at-today').getByRole('button',{name:/每日新字.*調整/}).waitFor();
    await checkViewport();
    await page.setViewportSize({width:420,height:900});
  });
  await step('老師設定本班每日新字 1～30；其他班、複習及手動指定不變', async () => {
    const cls='國中-國一', other='國中-國二';
    const original=await page.evaluate(({cls,other})=>{
      const db=window.__FAKE.stores['[DEFAULT]'], day=window.__vmTest.todayStr(), key=cls+'_'+day;
      const old={settings:structuredClone(db.vm_class_settings[cls]),other:db.vm_class_settings[other]||null,
        flag:db.vm_settings.class_progress_rollout||null,key,manual:db.vm_daily_plan?.[key]||null};
      (db.vm_daily_plan??={})[key]={wordIds:['w0','w2']};
      db.vm_class_settings[cls].futureField='keep';
      db.vm_class_settings[other]={newWordsPerDay:19,dailyLimit:19};
      db.vm_settings.class_progress_rollout={teacherSummariesOnly:true};
      return old;
    },{cls,other});
    await page.setViewportSize({width:390,height:844});
    await go('settings');
    const input=page.getByLabel('每日新單字數量',{exact:true});
    const save=page.locator('[data-save-daily-settings]').first();
    await page.waitForFunction(()=>!document.querySelector('[data-save-daily-settings]').disabled);
    assert.equal(await input.inputValue(),'5');
    for(const bad of ['0','31','2.5','']){
      await input.fill(bad); await save.click();
      await page.locator('#settings-msg').getByText('每日新單字請填 1～30 的整數。').waitFor();
      assert.equal((await S()).vm_class_settings[cls].newWordsPerDay,5);
    }
    for(const n of [1,17,30]){
      await input.fill(String(n));await save.click();
      await page.locator('#settings-msg').getByText('已儲存。每日新單字 '+n+' 個，學生重新進站後套用；今天已背完的任務照原本那批字繼續。',{exact:true}).waitFor();
      const db=await S(), c=db.vm_class_settings[cls];
      assert.equal(c.newWordsPerDay,n);assert.equal(c.dailyLimit,n);
      assert.equal(c.reviewCap,20);assert.equal(c.startDate,original.settings.startDate);
      assert.equal(c.futureField,'keep');assert.equal(db.vm_class_settings[other].newWordsPerDay,19);
      assert.deepEqual(db.vm_daily_plan[original.key].wordIds,['w0','w2']);
    }
    await go('classes');
    await page.locator('#class-list').getByRole('button',{name:'升級條件',exact:true}).click();
    const modalInput=page.locator('#tc-new-per-day');
    assert.equal(await modalInput.inputValue(),'30');
    await modalInput.fill('31');
    await page.locator('button[data-tc-save]').click();
    await page.locator('#tc-msg').getByText('每日新單字請填 1～30 的整數。').waitFor();
    assert.equal((await S()).vm_class_settings[cls].newWordsPerDay,30);
    await modalInput.fill('13');
    await page.locator('button[data-tc-save]').click();
    await page.locator('#tc-msg').getByText(/已儲存/).waitFor();
    assert.equal((await S()).vm_class_settings[cls].dailyLimit,13);
    assert.equal((await S()).vm_class_settings[cls].futureField,'keep');
    await modalInput.waitFor({state:'detached'});
    await page.evaluate(cid=>window.editClassThreshold(cid),other);
    assert.equal(await modalInput.count(),0);
    // Remove only the synthetic fixture changes before the other workflows run.
    await page.evaluate(({cls,other,original})=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      db.vm_class_settings[cls]=original.settings;
      if(original.manual) db.vm_daily_plan[original.key]=original.manual; else delete db.vm_daily_plan[original.key];
      if(original.other) db.vm_class_settings[other]=original.other; else delete db.vm_class_settings[other];
      if(original.flag) db.vm_settings.class_progress_rollout=original.flag; else delete db.vm_settings.class_progress_rollout;
    },{cls,other,original});
    await page.setViewportSize({width:420,height:900});
  });
  await step('老師工作台：只列負責班級；未同步、已背完、0% 已完成與無任務分開', async () => {
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      const other='國中-國二',foreign='高中-高二',own='國中-國一',day=new Date(Date.now()+28800000).toISOString().slice(0,10);
      db.vm_classes[other]={id:other,level:'國中',grade:'國二'};
      db.vm_classes[foreign]={id:foreign,level:'高中',grade:'高二'};
      db.vm_accounts.bhcst0002.assignedClasses=[own,other];
      const id=n=>'bhcs'+String(n).padStart(5,'0');
      for(const [n,name,c] of [[4901,'合成尚未登入',own],[4902,'合成已背完',own],[4903,'合成零分完成',own],[4904,'合成讀不到進度',own],[4905,'合成已用完新字',own],[4906,'合成無教材',other],[4907,'其他班不顯示',foreign]]){
        db.vm_accounts[id(n)]={role:'student',name,classes:[c]};
      }
      db.vm_users[id(4902)]={daily_progress:{[own+'_'+day]:{studyDone:true}}};
      db.vm_accounts[id(4903)].classes.push(foreign);
      db.vm_users[id(4903)]={daily_progress:{[own+'_'+day]:{quizDone:true,finalPct:0}}};
      db.vm_users[id(4904)]={score:5};
      db.vm_users[id(4905)]={daily_progress:{},known:{w11:true},sr:{}};
    });
    const readsAtLogin=await page.evaluate(()=>window.__FAKE.measure.length);
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    const wide=page.locator('.tw');
    const bx=(name)=>wide.getByRole('button',{name,exact:true});
    await waitTodayCounts(2,1,2,1);
    assert.deepEqual(await wide.locator('[data-class]').allTextContents(),['國中 國一','國中 國二']);
    const scopedReads=async n=>page.evaluate(n=>window.__FAKE.measure.slice(n).filter(r=>r.col==='vm_accounts'||r.col==='vm_users'),n);
    const first=await scopedReads(readsAtLogin);
    assert.deepEqual(first.filter(x=>x.kind==='list'),[{col:'vm_accounts',kind:'list',n:6,constraints:[{type:'where',field:'classes',op:'array-contains',val:'國中-國一'}]}]);
    assert.equal(first.filter(x=>x.kind==='get'&&x.col==='vm_users').length,6);
    const endFirst=await page.evaluate(()=>window.__FAKE.measure.length);
    await go('students');
    await page.locator('#student-list-view').getByText('合成尚未登入',{exact:true}).waitFor();
    assert.match(await page.locator('#student-list-view').innerText(),/尚無學生紀錄/);
    assert.doesNotMatch(await page.locator('#student-list-view').innerText(),/其他班不顯示|合成無教材/);
    const dl=page.waitForEvent('download');
    await page.getByRole('button',{name:/匯出成績 CSV/}).click();
    const download=await dl;
    assert.match(download.suggestedFilename(),/國中-國一/);
    const csv=fs.readFileSync(await download.path(),'utf8');
    assert.match(csv,/合成尚未登入|王 小明/);
    assert.doesNotMatch(csv,/其他班不顯示|合成無教材/);
    assert.match(csv.split('\n')[0],/完成狀態.*答對率/);
    assert.deepEqual(await scopedReads(endFirst),[],'師生分頁與匯出共用近期的班級資料');
    await page.locator('#student-list-view').getByText('合成零分完成',{exact:true}).click();
    await page.locator('#student-detail-view').getByText(/跨班異動請由主管處理/).first().waitFor();
    assert.equal(await page.locator('#student-detail-view details').filter({hasText:'危險操作'}).count(),0);
    assert.equal(await page.locator('#student-detail-view').getByRole('button',{name:/重置今日測驗/}).count(),0);

    await go('today');
    await waitTodayCounts(2,1,2,1);

    assert.match(await wide.locator('.tw-row').filter({hasText:'合成尚未登入'}).innerText(),/未收到紀錄/);
    assert.match(await wide.locator('.tw-row').filter({hasText:'合成已背完'}).innerText(),/已背完，待測驗/);
    assert.match(await wide.locator('.tw-row').filter({hasText:'合成讀不到進度'}).innerText(),/未收到紀錄/);
    const readCount=await page.evaluate(()=>window.__FAKE.measure?.length||0);
    const changes=structuredClone((await S()).vm_users);
    await page.evaluate(()=>{
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copiedToday=text;}}});
    });
    await bx('複製待追蹤名單').click();
    const followUp=await page.evaluate(()=>window.__copiedToday);
    assert.match(followUp,/合成尚未登入：未收到紀錄/);
    assert.match(followUp,/合成讀不到進度：未收到紀錄/);
    assert.match(followUp,/合成已背完：已背完，待測驗/);
    assert.match(followUp,/不代表未作答/);
    assert.doesNotMatch(followUp,/合成零分完成|合成已用完新字|其他班不顯示/);
    await page.evaluate(()=>{delete navigator.clipboard;delete window.__copiedToday;});
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
      await bx('已完成 2').press('Enter');
      await wide.locator('.tw-row').filter({hasText:'合成零分完成'}).press('Enter');
      const detail=page.getByRole('dialog',{name:'合成零分完成'});
      assert.match(await detail.innerText(),/紀錄答對率 0%/);
      await detail.getByRole('button',{name:'複製給家長'}).waitFor();
      assert.match(await detail.innerText(),/近 7 天.*易錯字（第一次作答）/s);
      await detail.getByRole('button',{name:'回到名單'}).click();
      await page.waitForFunction(()=>document.activeElement.textContent.includes('合成零分完成'));
      await bx('全班 6').click();
      assert.match(await wide.locator('.tw-row').filter({hasText:'合成已用完新字'}).innerText(),/今日無任務/);
    }
    assert.equal(await page.evaluate(()=>window.__FAKE.measure?.length||0),readCount,'本班篩選及開明細不額外讀取');
    const planKey='國中-國一_'+await page.evaluate(()=>window.__vmTest.todayStr());
    const getsBefore=await page.evaluate(()=>window.__FAKE.gets.length);
    // Simulate the server state after a supervisor assigns today's plan while the teacher keeps this page open.
    await page.evaluate(k=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      (db.vm_daily_plan??={})[k]={wordIds:['w0']};
    },planKey);
    await bx('更新進度').click();
    await waitTodayCounts(2,1,3,0);
    assert.match(await wide.locator('.tw-row').filter({hasText:'合成已用完新字'}).innerText(),/未收到紀錄/);
    const refreshed=await page.evaluate(n=>window.__FAKE.gets.slice(n),getsBefore);
    assert.ok(refreshed.includes('vm_daily_plan/'+planKey));
    assert.equal(refreshed.filter(k=>k.startsWith('vm_users/')).length,6);
    assert.ok(!refreshed.includes('vm_users/bhcs04907'));
    await page.evaluate(k=>{window.__FAKE.serverReadFailure='vm_daily_plan/'+k;},planKey);
    await bx('更新進度').click();
    await wide.getByText(/無法確認這個班/).waitFor();
    assert.equal(await wide.locator('.tw-row').count(),0);
    await page.evaluate(k=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      delete db.vm_daily_plan[k];
      delete window.__FAKE.serverReadFailure;
    },planKey);
    await bx('重新讀取').click();
    await waitTodayCounts(2,1,2,1);
    await page.evaluate(()=>{window.__FAKE.serverReadFailure='vm_users/bhcs04904';});
    await bx('更新進度').click();
    await wide.getByText(/無法確認這個班/).waitFor();
    assert.equal(await wide.locator('.tw-row').count(),0,'讀取出錯不可顯示成尚無紀錄');
    await go('students');
    await page.locator('#student-list-view').getByText(/無法確認這個班/).waitFor();
    await page.evaluate(()=>{delete window.__FAKE.serverReadFailure;window.__FAKE.serverListFailure='vm_accounts';});
    await page.locator('#student-list-view').getByRole('button',{name:'重新讀取'}).click();
    await page.locator('#student-list-view').getByText(/無法確認這個班/).waitFor();
    await page.evaluate(()=>{
      delete window.__FAKE.serverListFailure;
      window.__FAKE.stores['[DEFAULT]'].vm_accounts.bhcs04904.classes=['國中-國二'];
    });
    await page.locator('#student-list-view').getByRole('button',{name:'重新讀取'}).click();
    await page.locator('#student-list-view').getByText('合成尚未登入',{exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('#student-list-view').innerText(),/合成讀不到進度/);
    await go('today');
    await waitTodayCounts(2,1,1,1);
    await bx('國中 國二').click();
    await wide.getByText('今天沒有待完成的任務',{exact:true}).waitFor();
    assert.equal(await wide.locator('#today-copy').count(),0);
    await bx('全班 2').click();
    assert.match(await wide.locator('.tw-row').filter({hasText:'合成無教材'}).innerText(),/今日無任務/);
    assert.match(await wide.innerText(),/合成讀不到進度/);
    assert.ok(!(await wide.innerText()).includes('其他班不顯示'));
    assert.deepEqual((await S()).vm_users,changes,'老師工作台為唯讀');
    assert.equal((await S()).vm_class_settings["國中-國二"],undefined);
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      delete db.vm_classes['國中-國二'];delete db.vm_classes['高中-高二'];
      delete db.vm_class_settings['國中-國二'];
      db.vm_accounts.bhcst0002.assignedClasses=['國中-國一'];
      for(let i=4901;i<=4907;i++){const id='bhcs'+String(i).padStart(5,'0');delete db.vm_accounts[id];delete db.vm_users[id];}
    });
    await page.setViewportSize({width:420,height:900});
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('25 人班級只讀 25 份帳號與 25 份進度；未分班不讀學生資料', async () => {
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    const before=await page.evaluate(()=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'];
      for(let i=5000;i<5200;i++){
        const id='bhcs'+String(i).padStart(5,'0');
        db.vm_accounts[id]={role:'student',name:'合成量測 '+i,classes:[i<5024?'國中-國一':'高中-高二']};
        db.vm_users[id]={score:5};
      }
      return f.measure.length;
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await page.locator('.tw').getByRole('button',{name:'全班 25',exact:true}).waitFor();
    const measured=await page.evaluate(n=>window.__FAKE.measure.slice(n),before);
    assert.deepEqual(measured.filter(r=>r.col==='vm_accounts'&&r.kind==='list').map(r=>r.n),[25]);
    assert.equal(measured.filter(r=>r.col==='vm_users'&&r.kind==='get').length,25);
    assert.ok(!measured.some(r=>r.col==='vm_users'&&r.kind==='list'));
    console.log('    合成 Browser：班級名冊 1 次查詢／25 份，進度 25 次文件讀取；未計規則依賴讀取');
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    const noClass=await page.evaluate(()=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'];
      for(let i=5000;i<5200;i++){
        const id='bhcs'+String(i).padStart(5,'0');delete db.vm_accounts[id];delete db.vm_users[id];
      }
      db.vm_accounts.bhcst0002.assignedClasses=[];
      return f.measure.length;
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await go('students');
    await page.locator('#student-list-view').getByText(/還沒有分派給你的班級/).waitFor();
    assert.deepEqual(await page.evaluate(n=>window.__FAKE.measure.slice(n).filter(r=>r.col==='vm_users'||r.col==='vm_accounts'&&r.kind==='list'),noClass),[]);
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{window.__FAKE.stores['[DEFAULT]'].vm_accounts.bhcst0002.assignedClasses=['國中-國一'];});
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('逐班隔離開啟後：老師看今日、明細及匯出都只讀本班摘要',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    const n=await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'],day=window.__vmTest.todayStr();
      db.vm_settings.class_progress_rollout={teacherSummariesOnly:true};
      db.vm_accounts.bhcs00001.classes.push('高中-高三');
      db.vm_classes['高中-高三']={level:'高中',grade:'高三'};
      db.vm_accounts.bhcst0002.assignedClasses.push('高中-高三');
      localStorage.setItem('vm_admin_class','國中-國一');
      db['vm_class_progress/國中-國一/days/'+day+'/students']={bhcs00001:{status:'completed',accuracy:0}};
      db['vm_class_progress/高中-高三/days/'+day+'/students']={bhcs00001:{status:'completed',accuracy:80}};
      return window.__FAKE.measure.length;
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await waitTodayCounts(1,0,0,0);
    const historyReads=()=>page.evaluate(()=>window.__FAKE.measure.filter(r=>r.kind==='get'&&r.col.startsWith('vm_class_progress/')).length);
    const beforeHistory=await historyReads();
    await page.locator('.tw').getByRole('button',{name:'已完成 1',exact:true}).click();
    await page.locator('.tw-row').click();
    const detail=page.getByRole('dialog',{name:'王 小明'});
    assert.match(await detail.innerText(),/紀錄答對率 0%/);
    await detail.getByRole('button',{name:'複製給家長'}).waitFor();
    assert.equal(await historyReads(),beforeHistory+14,'學生近況卡只讀本班近 14 天摘要');
    assert.doesNotMatch(await detail.innerText(),/80%/);
    await detail.getByRole('button',{name:'回到名單'}).click();
    await go('students');
    const list=page.locator('#student-list-view');
    const history=page.locator('#student-detail-view');
    const openHistory=async()=>{
      await list.getByText('王 小明',{exact:true}).click();
      await history.getByText('本班近 14 天的紀錄').waitFor();
    };
    await openHistory();
    assert.equal(await historyReads(),beforeHistory+14,'學生分頁沿用近況卡剛讀到的紀錄');
    await page.locator('#stu-back-btn').click();
    await openHistory();
    assert.equal(await historyReads(),beforeHistory+14,'返回名單再開同一人，不重讀任何一天');
    console.log('    合成 Browser：近 14 天明細，首次 14 次文件讀取，返回再開 0 次');

    assert.match(await history.innerText(),/已完成.*0%/s);
    assert.doesNotMatch(await history.innerText(),/80%|危險操作/);
    await go('students');
    const dl=page.waitForEvent('download'); nextPrompt='1';
    await page.getByRole('button',{name:/匯出成績 CSV/}).click();
    const file=await dl;nextPrompt=null;
    const csv=fs.readFileSync(await file.path(),'utf8');
    assert.match(csv,/完成狀態/);assert.match(csv,/已完成","0%"/);assert.doesNotMatch(csv,/高中|80%|積分/);
    const data=await page.evaluate(n=>({measures:window.__FAKE.measure.slice(n),denied:window.__FAKE.denied}),n);
    assert.ok(!data.measures.some(r=>r.col==='vm_users'||r.col.startsWith('vm_class_progress/高中')));
    assert.deepEqual(data.denied,[]);

    await openHistory();
    const beforeRefresh=await historyReads();
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'], day=window.__vmTest.todayStr();
      db['vm_class_progress/國中-國一/days/'+day+'/students'].bhcs00001.accuracy=55;
    });
    await history.getByRole('button',{name:'重新讀取',exact:true}).click();
    await history.getByText('55%',{exact:true}).waitFor();
    assert.equal(await historyReads(),beforeRefresh+14);
    await page.evaluate(()=>{
      const day=window.__vmTest.todayStr();
      window.__FAKE.serverReadFailure='vm_class_progress/國中-國一/days/'+day+'/students/bhcs00001';
    });
    await history.getByRole('button',{name:'重新讀取',exact:true}).click();
    await history.getByText('無法讀取本班紀錄，請回到名單再試。').waitFor();
    assert.doesNotMatch(await history.innerText(),/55%/);
    await page.evaluate(()=>{delete window.__FAKE.serverReadFailure;});
    await page.locator('#stu-back-btn').click();
    const beforeRetry=await historyReads();
    await openHistory();
    assert.equal(await historyReads(),beforeRetry+14,'失敗不會快取部分結果');
    await page.evaluate(()=>{window.__realNow=Date.now;Date.now=()=>window.__realNow()+31_000;});
    await page.locator('#stu-back-btn').click();
    const beforeExpiry=await historyReads();
    await openHistory();
    assert.equal(await historyReads(),beforeExpiry+14,'30 秒後重新讀取');
    await page.evaluate(()=>{Date.now=window.__realNow;delete window.__realNow;});

    await page.locator('#admin-class-select').selectOption('高中-高三');
    const beforeSecondClass=await historyReads();
    await openHistory();
    assert.match(await history.innerText(),/80%/);
    assert.doesNotMatch(await history.innerText(),/55%/);
    assert.equal(await historyReads(),beforeSecondClass+14,'跨班同一個學生也需讀取正確班級');
    await page.locator('#admin-class-select').selectOption('國中-國一');
    await openHistory();
    assert.match(await history.innerText(),/55%/);
    await page.evaluate(()=>window.logout());await waitScreen('s-login');

    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await go('students');
    const beforeRelogin=await historyReads();
    await openHistory();
    assert.equal(await historyReads(),beforeRelogin+14,'重新登入不可沿用前一次明細');
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      delete db.vm_settings.class_progress_rollout;
      db.vm_accounts.bhcs00001.classes=['國中-國一'];
      db.vm_accounts.bhcst0002.assignedClasses=['國中-國一'];
      delete db.vm_classes['高中-高三'];
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('CSV 連按只匯出一次、離開不下載；重匯保留原本的查詢節省',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    const fixture=await page.evaluate(()=>{
      const f=window.__FAKE, db=f.stores['[DEFAULT]'], today=window.__vmTest.todayStr(), day=window.__vmTest.dayShift(today,-1);
      db.vm_settings.class_progress_rollout={teacherSummariesOnly:true};
      const col=d=>'vm_class_progress/國中-國一/days/'+d+'/students';
      const todayPath=col(today), yesterdayPath=col(day);
      db[todayPath]={bhcs00001:{status:'completed',accuracy:40}};
      db[yesterdayPath]={bhcs00001:{status:'completed',accuracy:61}};
      return {todayPath,yesterdayPath,firstPath:col(window.__vmTest.dayShift(today,-30))};
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await go('students');
    await page.locator('#student-list-view').getByText('王 小明',{exact:true}).waitFor();
    const button=page.getByRole('button',{name:/匯出成績 CSV/});
    const count=()=>page.evaluate(()=>window.__FAKE.measure.length);
    const queries=n=>page.evaluate(n=>window.__FAKE.measure.slice(n).filter(r=>r.kind==='list'&&r.col.startsWith('vm_class_progress/')).map(r=>r.col),n);
    const download=async(days)=>{
      nextPrompt=String(days);
      const event=page.waitForEvent('download');
      await button.click();
      const file=await event;
      nextPrompt=null;
      return fs.readFileSync(await file.path(),'utf8');
    };

    const cancelBefore=await count();
    dismissNextPrompt=true;
    await button.click();
    assert.equal(await count(),cancelBefore,'取消天數選擇不發查詢');
    assert.equal(await button.isEnabled(),true);
    await page.evaluate(({todayPath})=>{window.__FAKE.serverListFailure=todayPath;},fixture);
    let downloads=0;
    const sawDownload=()=>{downloads++;};
    page.on('download',sawDownload);
    const dlg0=uiDialogs.length;
    nextPrompt='31'; await button.click();
    assert.equal((await nextUiDialog('alert',dlg0)).message,'無法確認班級名單或進度，這次沒有匯出。請再試一次。');
    assert.equal(downloads,0);
    await button.waitFor();
    assert.equal(await button.isEnabled(),true);
    await page.evaluate(({firstPath})=>{delete window.__FAKE.serverListFailure;window.__FAKE.serverListGate=firstPath;},fixture);

    const coldBefore=await count(), coldDownload=page.waitForEvent('download');
    nextPrompt='31';
    await button.click();
    await page.waitForFunction(()=>typeof window.__FAKE.releaseServerList==='function');
    const busy=page.getByRole('button',{name:'正在匯出，請稍候',exact:true});
    assert.equal(await busy.isDisabled(),true);
    const firstReads=await count();
    await busy.evaluate(async b=>{b.click();b.click();await window.exportGrades();});
    assert.equal(await count(),firstReads,'連按及直接再次呼叫都不發查詢');
    await page.evaluate(()=>{const f=window.__FAKE;const release=f.releaseServerList;delete f.releaseServerList;release();});
    const cold=fs.readFileSync(await (await coldDownload).path(),'utf8');
    await button.waitFor();
    assert.equal(await button.isEnabled(),true);
    assert.equal(downloads,1,'同一輪只下載一份');
    page.off('download',sawDownload);
    nextPrompt=null;
    assert.equal((await queries(coldBefore)).length,31,'先前匯出失敗，沒有留下不完整快取');
    assert.match(cold,/"已完成","61%".*"已完成","40%"/);
    assert.doesNotMatch(cold,/積分|高中/);
    await page.evaluate(({todayPath})=>{window.__FAKE.stores['[DEFAULT]'][todayPath].bhcs00001.accuracy=70;},fixture);
    const warmBefore=await count(), warm=await download(31);
    assert.deepEqual(await queries(warmBefore),[fixture.todayPath],'歷史 30 天重用，今天再查一次');
    assert.match(warm,/"已完成","61%".*"已完成","70%"/);
    const reads=await page.evaluate(n=>window.__FAKE.measure.slice(n),warmBefore);
    assert.equal(reads.filter(x=>x.kind==='list'&&x.col==='vm_accounts').length,1);
    assert.equal(reads.filter(x=>x.kind==='get'&&x.col==='vm_settings').length,1);
    assert.ok(!reads.some(x=>x.col==='vm_users'));
    console.log('    合成 Browser：連按只查 31 天、下載一次；完成後重匯僅再查今天');

    page.on('download',sawDownload);
    await page.evaluate(({todayPath})=>{window.__FAKE.serverListGate=todayPath;},fixture);
    nextPrompt='1';
    await page.evaluate(()=>{window.__pendingExport=window.exportGrades();});
    await page.waitForFunction(()=>typeof window.__FAKE.releaseServerList==='function');
    await go('today');
    await go('students');
    await button.waitFor();
    assert.equal(await button.isEnabled(),true,'離開後回列表可重新匯出');
    await page.evaluate(async()=>{const f=window.__FAKE;const release=f.releaseServerList;delete f.releaseServerList;release();await window.__pendingExport;delete window.__pendingExport;});
    assert.equal(downloads,1,'離開再回來後，之前的匯出不可下載');
    page.off('download',sawDownload);
    nextPrompt=null;

    await page.evaluate(({yesterdayPath})=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      db.vm_accounts.bhcs00096={role:'student',name:'剛加入同班',classes:['國中-國一']};
      db[yesterdayPath].bhcs00096={status:'completed',accuracy:93};
    },fixture);
    const addedBefore=await count(), added=await download(31);
    assert.equal((await queries(addedBefore)).length,31,'名單變更不能沿用上一次的名冊快取');
    assert.match(added,/"剛加入同班".*"已完成","93%"/);
    await page.evaluate(()=>{delete window.__FAKE.stores['[DEFAULT]'].vm_accounts.bhcs00096;});
    const removed=await download(31);
    assert.doesNotMatch(removed,/剛加入同班|93%/);
    await page.evaluate(()=>{window.__realNow=Date.now;Date.now=()=>window.__realNow()+31_000;});
    const expiredBefore=await count();
    await download(31);
    assert.equal((await queries(expiredBefore)).length,31,'逾時不可沿用歷史資料');
    await page.evaluate(()=>{Date.now=window.__realNow;delete window.__realNow;});
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await go('students');
    await page.locator('#student-list-view').getByText('王 小明',{exact:true}).waitFor();
    const relogBefore=await count();
    await download(31);
    assert.equal((await queries(relogBefore)).length,31,'新登入不可沿用先前匯出的資料');
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(({todayPath,yesterdayPath})=>{
      const db=window.__FAKE.stores['[DEFAULT]']; delete db.vm_settings.class_progress_rollout;
      delete db[todayPath];delete db[yesterdayPath];
    },fixture);
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('全班易錯字：讀取有上限、單班、首次作答、舊紀錄與全對分開、桌機手機都可讀',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    const fixture=await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'], source='國中-國一', today=window.__vmTest.todayStr();
      const path=(cid,day)=>'vm_class_progress/'+cid+'/days/'+day+'/students';
      const todayPath=path(source,today), yesterdayPath=path(source,window.__vmTest.dayShift(today,-1)), outside=path('高中-高三',today);
      const books=db.vm_bundles;
      const oldCatalog={index:structuredClone(books._index),courses:structuredClone(books.courses)};
      const ver=books._index.c+1;
      books._index.c=books.courses.ver=books._index.w.otherCourse=ver;
      books.courses.items.otherCourse={name:'Other Course',classId:source,classIds:['高中-高三']};
      books.w_otherCourse={cid:'otherCourse',ver,words:{otherWord:{en:'Other Course Word',zh:'別班的字',cid:'otherCourse'}}};
      const ids=['bhcs00080','bhcs00081','bhcs00082','bhcs00083'];
      ids.forEach((id,i)=>{db.vm_accounts[id]={role:'student',name:'合成錯字樣本'+i,classes:[source]};});
      db.vm_settings.class_progress_rollout={teacherSummariesOnly:true};
      db[todayPath]={
        bhcs00001:{status:'completed',accuracy:30,wrongIds:['w0','retiredWord','otherWord']},
        bhcs00080:{status:'completed',accuracy:60,wrongIds:['w0','w1']},
        bhcs00081:{status:'completed',accuracy:99,wrongIds:[]},
        bhcs00082:{status:'completed',accuracy:100},
        bhcs00083:{status:'studied'},
        bhcs00079:{status:'completed',accuracy:50,wrongIds:['w11']},
      };
      db[yesterdayPath]={bhcs00001:{status:'completed',wrongIds:['w0']}};
      db[outside]={bhcs00001:{status:'completed',wrongIds:['w11']}};
      return {source,todayPath,yesterdayPath,outside,ids,oldCatalog};
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    const launch=page.getByRole('button',{name:'查看全班易錯字'});
    const d=page.getByRole('dialog',{name:'全班易錯字'});
    const report=page.locator('[data-wrong-output]');
    const list=()=>d.getByRole('list',{name:'易錯單字'}).locator('li').allTextContents();
    const close=()=>d.getByRole('button',{name:'關閉',exact:true}).click();
    const total=()=>page.evaluate(()=>window.__FAKE.measure.length);
    const measured=n=>page.evaluate(n=>window.__FAKE.measure.slice(n),n);
    await launch.waitFor();
    assert.equal(await d.count(),0);
    const noFlag=await total();
    await launch.click();
    await report.getByText('目前還未啟用錯字摘要。啟用前的任務不會補登。').waitFor();
    assert.deepEqual((await measured(noFlag)).map(x=>x.col),['vm_settings']);
    await close();
    await page.evaluate(()=>{window.__FAKE.stores['[DEFAULT]'].vm_settings.class_progress_rollout.writeClassWrongIds=true;});
    const cold=await total();
    await launch.click();
    await report.getByText(/已收到的完成紀錄 4 筆/).waitFor();
    assert.match(await report.innerText(),/3 筆.*4 筆（3 名學生）/s);
    assert.match(await report.innerText(),/1 筆完成紀錄沒有錯字資料/);
    assert.match(await report.innerText(),/有 2 次錯字無法對應目前教材/);
    assert.deepEqual((await list()).map(x=>x.replace(/\s+/g,'')),['word0字02次','word1字11次']);
    assert.doesNotMatch(await d.innerText(),/合成錯字樣本|王 小明|bhcs000|word11|retiredWord|Other Course Word|100%/);
    const reads=await measured(cold);
    assert.deepEqual(reads.map(r=>r.col),['vm_settings','vm_accounts',fixture.todayPath]);
    for(const r of reads.slice(1)) assert.ok(r.constraints.some(q=>q.type==='limit'&&q.val===101));
    // 出考卷：用上面列出的易錯字出小考卷和答案卷，不讀資料、報表留著
    await page.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed++;};});
    const beforePrint=await total();
    await d.getByRole('button',{name:'用這 2 個字出考卷'}).click();
    const pd=page.locator('dialog.print-dialog');
    await pd.waitFor();
    assert.equal(await pd.locator('[data-p="list"]').isChecked(),false);
    await pd.getByRole('button',{name:'列印',exact:true}).click();
    await page.waitForFunction(()=>window.__printed===1);
    await pd.waitFor({state:'detached'});
    const sheet=await page.evaluate(()=>{const box=document.getElementById('print-sheet'),ids=s=>[...box.querySelectorAll(`[data-sheet="${s}"] [data-item]`)].map(x=>x.dataset.item);
      return {sheets:[...box.querySelectorAll('[data-sheet]')].map(x=>x.dataset.sheet),quiz:ids('quiz'),answer:ids('answer')};});
    assert.deepEqual(sheet.sheets,['quiz','answer']);
    assert.deepEqual([...sheet.quiz].sort(),['w0','w1']);
    assert.deepEqual(sheet.answer,sheet.quiz);
    assert.equal(await total(),beforePrint);
    assert.ok(await d.isVisible());
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.locator('#print-sheet').count(),0);
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      const b=await d.boundingBox(), x=await d.getByRole('button',{name:'近 7 天'}).boundingBox();
      assert.ok(b.x>=0&&b.x+b.width<=width && b.y>=0 && b.y+b.height<=844);
      assert.ok(x.height>=44&&x.x>=b.x&&x.x+x.width<=b.x+b.width);
    }
    const weekly=await total();
    await d.getByRole('button',{name:'近 7 天'}).click();
    await report.getByText(/已收到的完成紀錄 5 筆/).waitFor();
    assert.match((await list())[0],/word0.*3 次/);
    const daysOnly=(await measured(weekly)).filter(r=>r.col.startsWith('vm_class_progress/'));
    assert.equal(daysOnly.length,7);
    assert.ok(daysOnly.every(r=>r.col.startsWith('vm_class_progress/'+fixture.source+'/days/')));
    await page.evaluate(({yesterdayPath})=>{window.__FAKE.serverListFailure=yesterdayPath;},fixture);
    await d.getByRole('button',{name:'近 7 天'}).click();
    await report.getByText(/這次無法讀完本班紀錄/).waitFor();
    assert.equal((await list()).length,0);
    await page.evaluate(({todayPath})=>{
      const f=window.__FAKE;
      delete f.serverListFailure;
      const c=f.stores['[DEFAULT]'][todayPath];
      delete c.bhcs00081.wrongIds;
    },fixture);
    await d.getByRole('button',{name:'今天'}).click();
    await report.getByText(/至少要有 3 名學生/).waitFor();
    assert.equal((await list()).length,0);
    await page.evaluate(({todayPath})=>{
      const c=window.__FAKE.stores['[DEFAULT]'][todayPath];
      for(let i=0;i<101;i++) c['overflow-'+i]={status:'completed',wrongIds:[]};
    },fixture);
    await d.getByRole('button',{name:'今天'}).click();
    await report.getByText(/紀錄超過報表上限/).waitFor();
    assert.equal((await list()).length,0);
    await page.evaluate(({todayPath})=>{window.__FAKE.serverListGate=todayPath;},fixture);
    await d.getByRole('button',{name:'今天'}).click();
    await page.waitForFunction(()=>typeof window.__FAKE.releaseServerList==='function');
    await d.press('Escape');
    await launch.waitFor();
    await page.evaluate(()=>{window.__FAKE.releaseServerList();delete window.__FAKE.releaseServerList;});
    assert.equal(await d.count(),0,'已關閉的報表不能被較晚完成的查詢重開');
    assert.ok(await launch.evaluate(el=>el===document.activeElement));
    await page.setViewportSize({width:420,height:900});
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(({todayPath,yesterdayPath,outside,ids,oldCatalog})=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      delete db.vm_settings.class_progress_rollout;
      db.vm_bundles._index=oldCatalog.index;
      db.vm_bundles.courses=oldCatalog.courses;
      delete db.vm_bundles.w_otherCourse;
      for(const p of [todayPath,yesterdayPath,outside]) delete db[p];
      for(const id of ids) delete db.vm_accounts[id];
    },fixture);
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    assert.equal(await launch.count(),0,'未隔離的舊模式不顯示此入口，也不以完整學習紀錄替代');
  });
  await step('老師報表：沒收到紀錄、啟用前沒補登、已完成 0% 與未記錄答對率分開',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      window.__realNow=Date.now;Date.now=()=>Date.parse('2026-12-12T04:00:00Z');
      db.vm_settings.class_progress_rollout={teacherSummariesOnly:true};
      db.vm_accounts.bhcs00091={role:'student',name:'合成無摘要',classes:['國中-國一']};
      db.vm_accounts.bhcs00092={role:'student',name:'合成不明答對率',classes:['國中-國一']};
      db.vm_accounts.bhcs00093={role:'student',name:'合成待測驗',classes:['國中-國一']};
      db['vm_class_progress/國中-國一/days/2026-12-09/students']={bhcs00001:{status:'completed',accuracy:30}};
      db['vm_class_progress/國中-國一/days/2026-12-12/students']={
        bhcs00001:{status:'completed',accuracy:0},bhcs00092:{status:'completed'},bhcs00093:{status:'studied'}
      };
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await waitTodayCounts(2,1,1,0);
    await page.locator('.tw').getByRole('button',{name:'全班 4',exact:true}).click();
    const row=n=>page.locator('.tw-row').filter({hasText:n});
    assert.match(await row('合成無摘要').innerText(),/未收到紀錄/);
    assert.match(await row('合成待測驗').innerText(),/已背完，待測驗/);
    await row('合成不明答對率').click();
    const modal=page.getByRole('dialog',{name:'合成不明答對率'});
    assert.match(await modal.innerText(),/已完成.*未記錄答對率/s);
    assert.doesNotMatch(await modal.innerText(),/0%/);
    await modal.getByRole('button',{name:'回到名單'}).click();

    await go('students');
    const list=page.locator('#student-list-view');
    const noRecord=list.getByRole('button',{name:/合成無摘要/});
    assert.match(await noRecord.innerText(),/未收到紀錄/);
    await list.getByText('王 小明',{exact:true}).click();
    const history=page.locator('#student-detail-view');
    await history.getByText('本班近 14 天的紀錄').waitFor();
    const historical=d=>history.locator('.today-row').filter({hasText:d});
    assert.match(await historical('2026-12-08').innerText(),/啟用前，未補登/);
    assert.match(await historical('2026-12-09').innerText(),/已完成.*30%/s);
    assert.match(await historical('2026-12-10').innerText(),/未收到紀錄/);
    assert.match(await historical('2026-12-12').innerText(),/已完成.*0%/s);

    await page.locator('#stu-back-btn').click();
    const dl=page.waitForEvent('download');nextPrompt='5';
    await page.getByRole('button',{name:/匯出成績 CSV/}).click();
    const file=await dl;nextPrompt=null;
    const csv=fs.readFileSync(await file.path(),'utf8');
    const line=id=>csv.split('\n').find(x=>x.startsWith('"'+id+'"'));
    assert.match(line('bhcs00001'),/"啟用前，未補登","","已完成","30%","未收到紀錄","","未收到紀錄","","已完成","0%"$/);
    assert.match(line('bhcs00091'),/"未收到紀錄",""$/);
    assert.match(line('bhcs00092'),/"已完成","未記錄答對率"$/);
    assert.match(line('bhcs00093'),/"已背完，待測驗",""$/);
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      Date.now=window.__realNow;delete window.__realNow;delete db.vm_settings.class_progress_rollout;
      for(const id of ['bhcs00091','bhcs00092','bhcs00093']) delete db.vm_accounts[id];
      for(const day of ['2026-12-09','2026-12-12']) delete db['vm_class_progress/國中-國一/days/'+day+'/students'];
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('學生近況卡、家長文字與班級週報：只看本班摘要，週報不列個人',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    const w0=(await S()).vm_bundles.w_c1.words.w0;
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'],cls='國中-國一',p=d=>'vm_class_progress/'+cls+'/days/'+d+'/students';
      window.__realNow=Date.now;Date.now=()=>Date.parse('2026-12-16T04:00:00Z');
      db.vm_settings.class_progress_rollout={teacherSummariesOnly:true,writeClassWrongIds:true};
      db.vm_accounts.bhcs00094={role:'student',name:'合成天天做',classes:[cls]};
      db.vm_accounts.bhcs00095={role:'student',name:'合成做一天',classes:[cls]};
      const ok=(extra={})=>({status:'completed',accuracy:90,wrongIds:[],...extra});
      db[p('2026-12-09')]={bhcs00001:ok({accuracy:10,wrongIds:['w0']}),bhcs00094:ok()};
      db[p('2026-12-10')]={bhcs00001:ok({accuracy:80,wrongIds:['w0']}),bhcs00094:ok({wrongIds:['w0']}),bhcs00095:ok({wrongIds:['w0']})};
      db[p('2026-12-11')]={bhcs00001:ok({accuracy:100}),bhcs00094:ok()};
      db[p('2026-12-12')]={bhcs00001:{status:'studied'},bhcs00094:ok()};
      db[p('2026-12-13')]={bhcs00001:ok({accuracy:60,wrongIds:['w0','wGone']}),bhcs00094:ok()};
      db[p('2026-12-14')]={bhcs00094:ok()};
      db[p('2026-12-15')]={bhcs00094:ok()};
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copied=text;}}});
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await page.locator('.tw-row').filter({hasText:'王 小明'}).click();
    const detail=page.getByRole('dialog',{name:'王 小明'});
    const copy=detail.getByRole('button',{name:'複製給家長'});
    await copy.waitFor();
    const card=await detail.innerText();
    assert.equal(await detail.locator('.tw-day').count(),7);
    assert.match(card,/完成 3／6 天 · 第一次作答平均答對率 80%/,'12/10 以前不算，今天未完成也不算');
    assert.match(card,/12\/10 以前沒有本班紀錄/);
    assert.match(card,/已連續 2 天沒有收到完成紀錄/);
    assert.match(await detail.locator('.tw-wrong-list li').first().innerText(),new RegExp(w0.en+'[\\s\\S]*2 次'));
    assert.doesNotMatch(card,/wGone/);
    await copy.click();
    const parent=await page.evaluate(()=>window.__copied);
    assert.match(parent,/^王 小明 家長您好，這是 王 小明 近 6 天（12\/10 至 12\/15）的單字練習情形：/);
    assert.match(parent,/完成每日單字任務：3／6 天/);
    assert.match(parent,/第一次作答平均答對率：80%/);
    assert.ok(parent.includes('建議多練習：'+w0.en),parent);
    assert.match(parent,/有幾天沒有收到完成紀錄/);
    assert.doesNotMatch(parent,/wGone|10%/);
    await detail.getByRole('button',{name:'回到名單'}).click();

    await page.evaluate(()=>{delete window.__copied;});
    await page.locator('.tw').getByRole('button',{name:'複製班級週報'}).click();
    await page.waitForFunction(()=>typeof window.__copied==='string');
    const week=await page.evaluate(()=>window.__copied);
    assert.match(week,/^國中 國一 近 6 天單字練習（12\/10 至 12\/15）/);
    assert.match(week,/全班 \d+ 人，平均每人完成 [\d.]+／6 天/);
    assert.match(week,/6 天都完成：1 人/);
    assert.ok(week.includes('全班較常答錯：'+w0.en),week);
    assert.doesNotMatch(week,/王 小明|合成|%/,'週報不列個人姓名或分數');
    assert.deepEqual(await page.evaluate(()=>window.__FAKE.denied),[]);

    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      Date.now=window.__realNow;delete window.__realNow;delete db.vm_settings.class_progress_rollout;
      delete navigator.clipboard;delete window.__copied;
      for(const id of ['bhcs00094','bhcs00095']) delete db.vm_accounts[id];
      for(let d=9;d<=15;d++) delete db['vm_class_progress/國中-國一/days/2026-12-'+String(d).padStart(2,'0')+'/students'];
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('主管 CSV：跨班分列，0% 和未記錄分開，日期舊資料不猜班',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'], home='國中-國一', second='高中-高三';
      window.__actualCsvNow=Date.now;Date.now=()=>Date.parse('2026-12-31T16:30:00Z');
      db.vm_classes[second]={level:'高中',grade:'高三'};
      db.vm_accounts.bhcs09001={role:'student',name:'合成跨班',classes:[second,home,second]};
      db.vm_accounts.bhcs09002={role:'student',name:'合成未分班',classes:[]};
      db.vm_users.bhcs09001={score:85,known:{w0:true,wCsv:true},daily_progress:{
        [home+'_2027-01-01']:{quizDone:true,finalPct:0},
        [second+'_2027-01-01']:{quizDone:true},
        '2026-12-31':{quizDone:true,finalPct:99},
        [home+'_2026-12-30']:{studyDone:true},
        [second+'_2026-12-30']:{doneIds:['wCsv']}
      }};
      db.vm_bundles._index.c=90;
      db.vm_bundles._index.w.csvC=90;
      db.vm_bundles.courses.ver=90;
      db.vm_bundles.courses.items.csvC={name:'合成高三課程',classIds:[second]};
      db.vm_bundles.w_csvC={cid:'csvC',ver:90,words:{wCsv:{cid:'csvC',en:'csvword',zh:'合成'}}};
    });
    await login('admin','adminpw');await waitScreen('s-admin');
    await go('students');
    const button=page.getByRole('button',{name:'匯出成績 CSV',exact:true});
    const exportReport=async()=>{
      nextPrompt='3';
      const event=page.waitForEvent('download');
      await button.click();
      const download=await event;nextPrompt=null;
      return fs.readFileSync(await download.path(),'utf8').replace(/^\uFEFF/,'');
    };
    const before=structuredClone((await S()).vm_users);
    const first=await exportReport();
    const list=first.split('\n').filter(l=>l.startsWith('"bhcs09001"'));
    assert.equal(list.length,2,'班籍去重，跨班各一列');
    assert.match(first.split('\n')[0],/"帳號積分（跨班勿加總）","帳號已學單字（跨班勿加總）"/);
    assert.match(first.split('\n')[0],/"2026-12-31 完成狀態","2026-12-31 答對率","2027-01-01 完成狀態","2027-01-01 答對率"/);
    assert.match(list.find(l=>l.includes('"國中-國一"')),/"已背完，待測驗","","舊紀錄未標班級","","已完成","0%","8%",""$/);
    assert.match(list.find(l=>l.includes('"高中-高三"')),/"已有部分進度","","舊紀錄未標班級","","已完成","未記錄","","100%"$/);
    assert.match(first.split('\n').find(l=>l.startsWith('"bhcs09002"')),/"未分班","","0","0"/);
    assert.doesNotMatch(first,/99%/);
    await page.evaluate(()=>window.__FAKE.stores['[DEFAULT]'].vm_accounts.bhcs09001.classes=['國中-國一','高中-高三']);
    assert.equal(await exportReport(),first,'班籍順序不影響匯出');
    assert.deepEqual((await S()).vm_users,before,'主管匯出不寫入學習紀錄');
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]'];
      Date.now=window.__actualCsvNow;delete window.__actualCsvNow;
      delete db.vm_classes['高中-高三'];delete db.vm_accounts.bhcs09001;delete db.vm_accounts.bhcs09002;delete db.vm_users.bhcs09001;
      db.vm_bundles._index.c=91;db.vm_bundles.courses.ver=91;
      delete db.vm_bundles._index.w.csvC;delete db.vm_bundles.courses.items.csvC;delete db.vm_bundles.w_csvC;
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('隔離下移出本班：名冊與排名同步，排名失敗時名冊不變',async()=>{
    await page.evaluate(()=>window.logout());await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]']; db.vm_settings.class_progress_rollout={teacherSummariesOnly:true};
      db.vm_accounts.bhcs00097={role:'student',name:'合成跨班移出',classes:['國中-國一','高中-高三']};
      db.vm_rank.bhcs00097={name:'合成跨班移出',classes:['國中-國一','高中-高三'],score:7};
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
    await go('students');await page.click('#stu-list-tools button:has-text("管理名單")');
    await page.locator('#roster-list').getByText('合成跨班移出',{exact:true}).waitFor();
    await page.evaluate(()=>{window.__FAKE.rankUpdateFailure=true;});
    await page.evaluate(()=>window.rosterRemove('bhcs00097'));
    let db=await S();
    assert.deepEqual(db.vm_accounts.bhcs00097.classes,['國中-國一','高中-高三']);
    assert.deepEqual(db.vm_rank.bhcs00097.classes,db.vm_accounts.bhcs00097.classes);
    await page.evaluate(()=>{delete window.__FAKE.rankUpdateFailure;});
    await page.evaluate(()=>window.rosterRemove('bhcs00097'));
    db=await S();
    assert.deepEqual(db.vm_accounts.bhcs00097.classes,['高中-高三']);
    assert.deepEqual(db.vm_rank.bhcs00097,{name:'合成跨班移出',classes:['高中-高三'],score:7});
    await page.evaluate(()=>{window.closeRoster();return window.logout();});await waitScreen('s-login');
    await page.evaluate(()=>{
      const db=window.__FAKE.stores['[DEFAULT]']; delete db.vm_settings.class_progress_rollout;
      delete db.vm_accounts.bhcs00097; delete db.vm_rank.bhcs00097;
    });
    await login('bhcst0002','teachpw');await waitScreen('s-admin');
  });
  await step('批次新增共用密碼：桌機和手機整行可輸入，短密碼擋下，名單不遺失',async()=>{
    await go('students');
    const snapshot=await page.evaluate(()=>structuredClone({
      store:window.__FAKE.stores['[DEFAULT]'], users:window.__FAKE.users
    }));
    await page.getByRole('button',{name:'新增學生／批次貼上',exact:true}).click();
    const modal=page.locator('.vm-roster-enroll'), shared=modal.getByRole('radio',{name:'全部用同一組密碼'});
    const field=modal.getByLabel('共用初始密碼',{exact:true}), names=modal.locator('#roster-names');
    await names.fill('合成共用甲\n合成共用乙');
    assert.equal(await field.isVisible(),false);
    await shared.check();
    assert.equal(await field.getAttribute('type'),'password');
    assert.equal(await field.evaluate(el=>document.activeElement===el),true);
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      const box=await field.boundingBox();
      assert.ok(box.width>=240&&box.height>=44&&box.x+box.width<=width);
      await field.fill('test-7836');
      assert.equal(await field.inputValue(),'test-7836');
    }
    await modal.getByRole('radio',{name:/每人一組隨機密碼/}).check();
    assert.equal(await field.isVisible(),false);
    assert.equal(await names.inputValue(),'合成共用甲\n合成共用乙');
    await shared.check();
    await field.fill('123');
    await modal.getByRole('button',{name:'建立帳號'}).click();
    await modal.getByRole('status').getByText('共用密碼至少 6 碼').waitFor();
    assert.deepEqual(Object.keys((await S()).vm_accounts),Object.keys(snapshot.store.vm_accounts));
    await field.fill('test-7836');
    await modal.getByRole('button',{name:'建立帳號'}).click();
    await modal.getByText(/已建立 2 個帳號/).waitFor();
    const created=Object.values((await S()).vm_accounts).filter(a=>a.name?.startsWith('合成共用'));
    assert.equal(created.length,2);
    assert.ok(created.every(a=>!('pass' in a)&&!('password' in a)));
    const authPasswords=await page.evaluate(emails=>emails.map(e=>window.__FAKE.users[e]?.pass),created.map(a=>a.authEmail));
    assert.deepEqual(authPasswords,['test-7836','test-7836']);
    await modal.getByRole('button',{name:'完成',exact:true}).click();
    await page.evaluate(original=>{
      window.__FAKE.stores['[DEFAULT]']=original.store;
      window.__FAKE.users=original.users;
    },snapshot);
    await page.setViewportSize({width:420,height:900});
  });
  await step('老師在自己的班一次新增多位學生（貼名單），密碼只顯示一次', async () => {
    await go('students');
    await page.click('#stu-list-tools button:has-text("新增學生")');
    assert.ok((await page.textContent('.vm-modal')).includes('新增學生到「國中 國一」'));
    await page.fill('#roster-names', '1\t陳 一\n2\t林 二\n3\t王 小明\n\n陳一');   // 座號略過；班上已有的、名單內重複的都不重建
    await page.click('#roster-go');
    await page.waitForFunction(() => document.querySelector('.vm-modal')?.textContent.includes('已建立 2 個帳號'));
    const txt = await page.textContent('.vm-modal');
    assert.ok(txt.includes('已經在班上') && txt.includes('王 小明') && txt.includes('密碼只會顯示這一次'), txt);
    const s = await S(); const made = Object.entries(s.vm_accounts).filter(([, a]) => a.createdBy === 'bhcst0002');
    assert.deepEqual(made.map(([, a]) => a.name), ['陳 一', '林 二']);
    const fake = await page.evaluate(() => window.__FAKE.users);
    const passes = [];
    for (const [id, a] of made) {
      assert.match(id, /^bhcs\d{5}$/); assert.deepEqual(a.classes, ['國中-國一']);
      assert.equal(s.logins[id].uid, a.uid); assert.equal(s.vm_uids[a.uid].accountId, id);
      assert.ok(!('pass' in a) && !('password' in a));                           // 資料庫裡沒有密碼
      const pw = fake[a.authEmail].pass; assert.equal(pw.length, 6); assert.ok(txt.includes(pw)); passes.push(pw);
    }
    assert.notEqual(passes[0], passes[1]);
    assert.equal(s.vm_settings.account_counter.studentNext, Number(made[1][0].slice(4)) + 1);
    globalThis.__made = made.map(([id]) => id);
    await page.click('.vm-modal button:has-text("完成")');
    await page.waitForFunction(() => !document.querySelector('.vm-modal'));
    assert.deepEqual(await page.evaluate(() => window.__FAKE.denied), []);
  });
  await step('老師可以移出、刪除自己班的學生；別班的學生動不了', async () => {
    const [a, b] = globalThis.__made;
    await page.click('#stu-list-tools button:has-text("管理名單")');
    await page.waitForFunction(() => document.getElementById('roster-list')?.textContent.includes('林 二'));
    await page.evaluate(id => window.rosterDelete(id), a);
    await page.waitForFunction(id => !window.__FAKE.stores['[DEFAULT]'].vm_accounts[id], a);
    let s = await S();
    assert.ok(!s.logins[a] && Object.values(s.vm_uids).every(x => x.accountId !== a));
    await page.evaluate(id => window.rosterRemove(id), b);
    await page.waitForFunction(id => window.__FAKE.stores['[DEFAULT]'].vm_accounts[id].classes.length === 0, b);
    assert.ok(!(await page.textContent('#roster-list')).includes('林 二'));
    assert.deepEqual(await page.evaluate(() => window.__FAKE.denied), []);
    // 已經不在自己班上的學生、別班的學生：規則擋下來
    await page.evaluate(() => { const S = window.__FAKE.stores['[DEFAULT]']; S.vm_accounts.bhcs00090 = { role: 'student', name: '別班生', classes: ['高中-高二'], uid: 'uX' }; S.vm_uids.uX = { accountId: 'bhcs00090', role: 'student' }; S.logins.bhcs00090 = { authEmail: 'bhcs00090@stu.bhcs.local', uid: 'uX' }; });
    for (const id of [b, 'bhcs00090']) await page.evaluate(id => window.rosterDelete(id), id);
    s = await S();
    assert.ok(s.vm_accounts[b] && s.vm_accounts.bhcs00090 && s.logins.bhcs00090 && s.vm_uids.uX && s.logins[b]);
    assert.ok((await page.evaluate(() => window.__FAKE.denied)).length > 0);
    await page.evaluate(() => { window.__FAKE.denied = []; const S = window.__FAKE.stores['[DEFAULT]']; delete S.vm_accounts.bhcs00090; delete S.vm_uids.uX; delete S.logins.bhcs00090; window.closeRoster(); });
  });
  await page.evaluate(() => window.logout()); await waitScreen('s-login');

  await step('主管可以替雲端學院學生沿用四位數學號；已有帳號的學號不會被蓋掉，老師不能指定學號', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    const snapshot = await page.evaluate(() => structuredClone({ store: window.__FAKE.stores['[DEFAULT]'], users: window.__FAKE.users }));
    await page.evaluate(() => { const S = window.__FAKE.stores['[DEFAULT]']; S.logins.bhcs0034 = { authEmail: 'someone@stu.bhcs.local', uid: 'uTaken' }; });
    const next0 = (await S()).vm_settings.account_counter.studentNext;
    await go('accounts');
    await page.locator('#account-list').getByRole('button', { name: '新增學生', exact: true }).click();
    const modal = page.locator('.vm-roster-enroll');
    assert.ok((await modal.textContent()).includes('雲端學號'));
    await modal.locator('#roster-class').selectOption('國中-國一');
    await modal.locator('#roster-names').fill('合成雲端甲 bhcs0033\nBHCS0035\t合成雲端乙\n合成雲端丙\t bhcs0034\n合成自動丁');
    await modal.getByRole('radio', { name: '全部用同一組密碼' }).check();
    await modal.locator('#roster-pass').fill('cloud-123');
    await modal.getByRole('button', { name: '建立帳號' }).click();
    await modal.getByText(/已建立 3 個帳號（國中 國一）/).waitFor();
    const txt = await modal.textContent();
    assert.ok(txt.includes('已經有帳號') && txt.includes('合成雲端丙（bhcs0034）'), txt);
    const s = await S();
    for (const [id, name] of [['bhcs0033', '合成雲端甲'], ['bhcs0035', '合成雲端乙']]) {
      const a = s.vm_accounts[id];
      assert.equal(a.name, name); assert.deepEqual(a.classes, ['國中-國一']);
      assert.equal(s.logins[id].authEmail, id + '@stu.bhcs.local'); assert.equal(s.vm_uids[a.uid].accountId, id);
    }
    assert.equal(s.logins.bhcs0034.uid, 'uTaken'); assert.ok(!s.vm_accounts.bhcs0034);
    const auto = Object.entries(s.vm_accounts).find(([, a]) => a.name === '合成自動丁');
    assert.match(auto[0], /^bhcs\d{5}$/);
    assert.equal(s.vm_settings.account_counter.studentNext, next0 + 1);   // 只替沒有學號的人領號
    await modal.getByRole('button', { name: '完成', exact: true }).click();
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs0033', 'cloud-123');
    await page.waitForFunction(() => ['s-student', 's-class-select'].includes(document.querySelector('.screen.active')?.id), null, { timeout: 5000 });   // 四位數學號也能登入
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    // 老師：名單裡有學號就擋下來，什麼都不建
    await login('bhcst0002', 'teachpw'); await waitScreen('s-admin');
    await go('students');
    await page.click('#stu-list-tools button:has-text("新增學生")');
    const tModal = page.locator('.vm-roster-enroll');
    assert.ok(!(await tModal.textContent()).includes('雲端學號'));
    await tModal.locator('#roster-names').fill('合成老師填 bhcs0040');
    await tModal.getByRole('button', { name: '建立帳號' }).click();
    await tModal.getByRole('status').getByText('只有主管可以指定雲端學院的學號').waitFor();
    assert.ok(!(await S()).vm_accounts.bhcs0040);
    await page.evaluate(() => window.closeRoster());
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await page.evaluate(original => { window.__FAKE.stores['[DEFAULT]'] = original.store; window.__FAKE.users = original.users; }, snapshot);
  });
  await step('沒指派給任何班的課程：教材頁會說有幾個，並可直接加進目前的班', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.evaluate(async () => { await window.__vmTest.setCourse('cLoose', { id: 'cLoose', name: '未指派課', classIds: [], classId: null, createdAt: 9 }); });
    await page.evaluate(() => window.setAdminClass('國中-國一')); await go('courses');
    await page.waitForFunction(() => document.getElementById('loose-courses')?.textContent.includes('還有 1 個課程沒有指派給任何班'));
    await page.click('#loose-courses button:has-text("顯示")');
    await page.click('#loose-courses button:has-text("加到國中 國一")');
    await page.waitForFunction(() => !document.getElementById('loose-courses') && document.getElementById('admin-course-list').textContent.includes('未指派課'));
    assert.deepEqual((await S()).vm_bundles.courses.items.cLoose.classIds, ['國中-國一']);
    await page.evaluate(async () => { await window.__vmTest.delCourse('cLoose'); });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('老師改單字後版本更新，學生下次登入拿到新內容', async () => {
    await login('bhcst0002', 'teachpw'); await waitScreen('s-admin');
    const v0 = (await S()).vm_bundles._index.w.c1;
    await go('import');
    await page.waitForSelector('#import-course option[value="c1"]', { state: 'attached' });
    await page.selectOption('#import-course', 'c1'); await page.fill('#import-text', 'zebra | 斑馬 | n.');
    await page.locator('#at-import').getByRole('button',{name:'匯入單字',exact:true}).click();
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
    assert.deepEqual((await S()).vm_bundles.courses.items[tmp].classIds,[]);
    await page.evaluate(id=>window.__vmTest.setWord('prepBackupWord',{cid:id,en:'sample',zh:'測試',createdAt:1}),tmp);
    await page.evaluate(id => window.deleteCourse(id), tmp);
    await page.waitForFunction(id => !(id in window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items), tmp);
    s = await S(); assert.ok(!(tmp in s.vm_bundles._index.w)); assert.ok(!s.vm_bundles['w_' + tmp]); assert.ok(s.vm_bundles.courses.items.c1);
    assert.equal(s.vm_bundles['trash_'+tmp].words.prepBackupWord.en,'sample','未指派課程也須完整備份');
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('手機好操作：單字排序用上下按鈕；跳窗 Esc 可關、焦點回到原本的按鈕', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(async () => {
      const t = window.__vmTest;
      await Promise.all([t.setCourse('cSort', { name: '排序課', classIds: ['國中-國一'], classId: '國中-國一', createdAt: 30 }),
        t.setWord('ws1', { cid: 'cSort', en: 'alpha', zh: '甲', pos: 'n.', createdAt: 1 }),
        t.setWord('ws2', { cid: 'cSort', en: 'beta', zh: '乙', pos: 'n.', createdAt: 2 }),
        t.setWord('ws3', { cid: 'cSort', en: 'gamma', zh: '丙', pos: 'n.', createdAt: 3 })]);
      await t.reloadAdmin();
    });
    await page.evaluate(() => window.setAdminClass('國中-國一')); await go('courses');
    const sortBtn = page.locator('.course-row[data-id="cSort"] button:has-text("排序單字")');
    await sortBtn.click();
    await page.waitForSelector('#word-sort-list .ws-item');
    assert.equal(await page.getAttribute('[aria-modal="true"]', 'role'), 'dialog');
    assert.ok(await page.getByRole('button', { name: 'alpha 往上移' }).isDisabled());
    await page.getByRole('button', { name: 'gamma 往上移' }).click();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'gamma 往上移');
    await page.getByRole('button', { name: 'gamma 往上移' }).click();
    assert.deepEqual(await page.$$eval('#word-sort-list .ws-item', xs => xs.map(x => x.dataset.id)), ['ws3', 'ws1', 'ws2']);
    const box = await page.getByRole('button', { name: 'gamma 往下移' }).boundingBox(); assert.ok(box.width >= 40 && box.height >= 40);
    await page.click('button:has-text("儲存順序")');
    await page.waitForFunction(() => { const w = window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_cSort?.words; return w && w.ws3.sortOrder === 0 && w.ws1.sortOrder === 1 && w.ws2.sortOrder === 2; });
    await page.waitForFunction(() => !document.querySelector('[aria-modal="true"]'));
    // 自訂跳窗按 Esc 關掉，焦點回到「排序單字」
    await sortBtn.click(); await page.waitForSelector('#word-sort-list .ws-item');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[aria-modal="true"]'));
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '排序單字');
    // 共用確認窗：按 Esc 等於取消，焦點回到原本的按鈕；刪除類的預設焦點在「取消」
    await page.evaluate(() => { window.__e2eManualDialogs = true; window.__r = window.uiConfirm('確定刪除測試？'); });
    await page.waitForSelector('dialog.ui-dialog[open]');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '取消');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.__r), false);
    assert.equal(await page.locator('dialog.ui-dialog').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '排序單字');
    await page.evaluate(() => { window.__r = window.uiAlert('已儲存'); });
    await page.click('dialog.ui-dialog [data-ok]');
    assert.equal(await page.evaluate(() => window.__r), true);
    await page.evaluate(() => { window.__e2eManualDialogs = false; });
    await page.evaluate(async () => { await window.__vmTest.delCourse('cSort'); });
    await page.setViewportSize({ width: 420, height: 900 });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('列印：每課單字表、小考卷、答案卷同一個順序；單字只當文字顯示', async () => {
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    const evil = `<b>bold</b> "quote" 'x'`, title = '列印課 <i>"Q"</i>';
    await page.evaluate(async ({ evil, title }) => {
      const t = window.__vmTest;
      await Promise.all([t.setCourse('cPrint', { name: title, classIds: ['國中-國一'], classId: '國中-國一', createdAt: 40 }),
        t.setWord('wp1', { cid: 'cPrint', en: 'apple', zh: '蘋果', pos: 'n.', ex: 'An <b>apple</b> a day.', createdAt: 1 }),
        t.setWord('wp2', { cid: 'cPrint', en: evil, zh: '粗體<b>字</b>', pos: 'n.', createdAt: 2 }),
        t.setWord('wp3', { cid: 'cPrint', en: 'run', zh: '跑', pos: 'v.', createdAt: 3 }),
        t.setWord('wp4', { cid: 'cPrint', en: 'blue', zh: '藍色的', pos: 'adj.', createdAt: 4 }),
        t.setWord('wp5', { cid: 'cPrint', en: 'only-english', zh: '', createdAt: 5 })]);
      await t.reloadAdmin();
    }, { evil, title });
    await page.evaluate(() => window.setAdminClass('國中-國一')); await go('courses');
    await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    const printBtn = page.locator('.course-row[data-id="cPrint"]').getByRole('button', { name: '列印', exact: true });
    await printBtn.click();
    const d = page.locator('dialog.print-dialog');
    await d.waitFor();
    assert.equal(await d.locator('h2').textContent(), '列印「' + title + '」');
    // 題數不對就擋下來，不會叫出列印
    await d.getByLabel('題數').fill('0');
    await d.getByRole('button', { name: '列印', exact: true }).click();
    await d.getByRole('status').getByText(/題數請填/).waitFor();
    assert.equal(await page.evaluate(() => window.__printed), 0);
    await d.getByLabel('題數').fill('');
    await d.getByLabel('單字表附例句').check();
    await d.getByLabel('題型').selectOption('mix');
    await d.getByRole('button', { name: '列印', exact: true }).click();
    await page.waitForFunction(() => window.__printed === 1);
    await d.waitFor({ state: 'detached' });
    const r = await page.evaluate(() => {
      const box = document.getElementById('print-sheet'), q = (s, sel) => [...box.querySelectorAll(`[data-sheet="${s}"] ${sel}`)];
      return { sheets: [...box.querySelectorAll('[data-sheet]')].map(x => x.dataset.sheet),
        list: q('list', '[data-item]').map(x => x.dataset.item), quiz: q('quiz', '[data-item]').map(x => x.dataset.item), answer: q('answer', '[data-item]').map(x => x.dataset.item),
        quizQ: q('quiz', '.ps-q').map(x => x.textContent), answerQ: q('answer', '.ps-q').map(x => x.textContent), answerA: q('answer', '.ps-a').map(x => x.textContent),
        fill: box.querySelector('[data-sheet="quiz"] .ps-fill')?.textContent || '', text: box.textContent, tags: box.querySelectorAll('b,i').length,
        cls: document.body.classList.contains('printing-sheet'), shown: getComputedStyle(box).display };
    });
    assert.deepEqual(r.sheets, ['list', 'quiz', 'answer']);
    assert.deepEqual(r.list, ['wp1', 'wp2', 'wp3', 'wp4', 'wp5']);
    assert.deepEqual([...r.quiz].sort(), ['wp1', 'wp2', 'wp3', 'wp4'], '沒有中文的字不出題');
    assert.deepEqual(r.answer, r.quiz, '答案卷和小考卷同一個順序');
    assert.deepEqual(r.answerQ, r.quizQ);
    assert.ok(r.answerA.every(Boolean));
    assert.match(r.fill, /姓名.*班級.*日期.*分數/);
    for (const s of [evil, '粗體<b>字</b>', 'An <b>apple</b> a day.', title]) assert.ok(r.text.includes(s), s);
    assert.equal(r.tags, 0, '單字裡的標籤不會變成 HTML');
    assert.ok(r.cls); assert.equal(r.shown, 'none', '螢幕上不顯示，只在列印時出現');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '列印');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.evaluate(() => !!document.getElementById('print-sheet') || document.body.classList.contains('printing-sheet')), false);
    await page.evaluate(async () => { await window.__vmTest.delCourse('cPrint'); });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('刪課程：別班在用只能從自己班移除；刪前備份可還原；各班自己排順序', async () => {
    // 等不到時說清楚卡在哪一步，並附上當下的課程列與資料
    let waitNo = 0;
    const wf = async (fn, arg) => { waitNo++; try { await page.waitForFunction(fn, arg, { timeout: 8000 }); } catch (e) {
      const st = await page.evaluate(() => { const b = window.__FAKE.stores['[DEFAULT]'].vm_bundles; return { rows: [...document.querySelectorAll('#admin-course-list .course-row')].map(r => r.dataset.id), items: Object.fromEntries(Object.entries(b.courses.items).map(([k, v]) => [k, { classIds: v.classIds, classOrder: v.classOrder, sortOrder: v.sortOrder }])), trash: b.trash, trashBox: document.getElementById('course-trash')?.textContent, denied: window.__FAKE.denied.slice(-3), modals: [...document.querySelectorAll('dialog[open],.vm-modal')].map(m => m.textContent.slice(0, 80)) }; });
      throw new Error('第 ' + waitNo + ' 個等待逾時：' + JSON.stringify(st)); } };
    await page.evaluate(()=>{window.__FAKE.stores['[DEFAULT]'].vm_accounts.bhcst0002.assignedClasses=['國中-國一'];});
    // 共用課和未分類課由主管建立；老師只能動自己班的課程
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.evaluate(async () => {
      const t = window.__vmTest;
      await Promise.all([t.setCourse('cShared', { name: '共用課', classIds: ['國中-國一', '國中-國二'], classId: '國中-國一', createdAt: 20 }),
        t.setCourse('cLoose', { name: '未分類課', classIds: [], classId: null, createdAt: 22 }),
        t.setCourse('cOther', { name: '別班課', classIds: ['國中-國二'], classId: '國中-國二', createdAt: 23 })]);
    });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcst0002', 'teachpw'); await waitScreen('s-admin');
    const denied0 = await page.evaluate(() => window.__FAKE.denied.length);
    await page.evaluate(async () => {
      const t = window.__vmTest;
      await Promise.all([t.setCourse('cMine', { name: '本班課', classIds: ['國中-國一'], classId: '國中-國一', createdAt: 21 }),
        t.setWord('wm1', { cid: 'cMine', en: 'mango', zh: '芒果', pos: 'n.', createdAt: 1 })]);
      await t.reloadAdmin();
    });
    await page.evaluate(() => window.setAdminClass('國中-國一')); await go('courses');
    const rowIds = () => page.evaluate(() => [...document.querySelectorAll('#admin-course-list .course-row')].map(r => r.dataset.id));
    await wf(() => ['c1', 'cShared', 'cMine'].every(id => document.querySelector(`#admin-course-list .course-row[data-id="${id}"]`)));
    const before = await rowIds(), n = before.length;
    assert.ok(before.indexOf('c1') < before.indexOf('cShared') && before.indexOf('cShared') < before.indexOf('cMine'), before.join());
    assert.ok(await page.locator('#admin-course-list .course-row').first().locator('.course-move button').first().isDisabled());
    assert.match(await page.locator('.course-row[data-id="cShared"] .course-actions').innerText(), /2 個班在用/);
    await page.getByRole('button', { name: '本班課 往上移' }).click();
    const expected = [...before]; const mi = expected.indexOf('cMine'); [expected[mi - 1], expected[mi]] = [expected[mi], expected[mi - 1]];
    await wf(i => window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items.cMine.classOrder?.['國中-國一'] === i, mi - 1);
    let s = await S(); const items = s.vm_bundles.courses.items;
    expected.forEach((id, i) => assert.equal(items[id].classOrder?.['國中-國一'], i, id));
    assert.equal(items.c1.sortOrder, undefined, '不再改全校共用的 sortOrder');
    assert.ok(!('國中-國二' in (items.cShared.classOrder || {})), '別班的順序不動');
    await wf(ids => [...document.querySelectorAll('#admin-course-list .course-row')].map(r => r.dataset.id).join() === ids, expected.join());
    // 別班也在用：只從自己班移除，課程和別班不動
    await page.evaluate(() => window.deleteCourse('cShared'));
    await wf(() => window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items.cShared?.classIds?.join() === '國中-國二');
    s = await S(); assert.ok(!s.vm_bundles.trash_cShared); assert.equal(s.vm_bundles.courses.items.cShared.name, '共用課');
    // 只在自己班用：先備份再刪
    await page.evaluate(() => window.deleteCourse('cMine'));
    await wf(() => !('cMine' in window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items));
    s = await S();
    assert.equal(s.vm_bundles.trash_cMine.words.wm1.en, 'mango'); assert.deepEqual(s.vm_bundles.trash_cMine.course.classIds, ['國中-國一']);
    assert.equal(s.vm_bundles.trash.items.cMine.n, 1); assert.ok(!s.vm_bundles.w_cMine);
    await wf(() => document.getElementById('course-trash')?.textContent.includes('本班課'));
    await page.click('#course-trash summary');
    // 前面刪掉的「暫時課程」也在清單裡（測試時鐘固定，刪除時間一樣），要按本班課那一列的還原
    await page.locator('#course-trash > div').filter({ hasText: '本班課' }).getByRole('button', { name: '還原' }).click();
    await wf(() => window.__FAKE.stores['[DEFAULT]'].vm_bundles.courses.items.cMine && window.__FAKE.stores['[DEFAULT]'].vm_bundles.w_cMine?.words?.wm1);
    s = await S();
    assert.deepEqual(s.vm_bundles.courses.items.cMine.classIds, ['國中-國一']); assert.equal(s.vm_bundles.w_cMine.words.wm1.zh, '芒果');
    assert.ok(!s.vm_bundles.trash_cMine && !('cMine' in s.vm_bundles.trash.items));
    // 前面刪掉的「暫時課程」也在最近刪除裡，所以只檢查本班課已經不在了
    await wf(n => !(document.getElementById('course-trash')?.textContent || '').includes('本班課') && document.querySelectorAll('#admin-course-list .course-row').length === n - 1, n);
    assert.deepEqual(await page.evaluate(n => window.__FAKE.denied.slice(n), denied0), []);
    // 未分類課程：老師看得到，但不能加到班、不能刪；畫面上也沒有這些按鈕
    await page.click('#loose-courses button');
    await wf(() => document.getElementById('loose-courses')?.textContent.includes('未分類課'));
    assert.equal(await page.locator('#loose-courses').getByRole('button', { name: /^加到/ }).count(), 0);
    assert.match(await page.locator('#loose-courses').innerText(), /由主管指派/);
    assert.equal(await page.locator('#batch-assign-btn').isVisible(), false, '批次指派只給主管');
    const dlgLoose = uiDialogs.length;
    await page.evaluate(() => window.deleteCourse('cLoose'));
    assert.match((await nextUiDialog('alert', dlgLoose)).message, /未分類.*只有主管能刪除/);
    await page.evaluate(() => window.addCourseToCurrentClass('cLoose', document.createElement('button')));
    s = await S(); assert.ok(s.vm_bundles.courses.items.cLoose); assert.deepEqual(s.vm_bundles.courses.items.cLoose.classIds, []);
    // 依班級分組時，未分類和別班的課程只有列印，沒有指派、排序、刪除
    await page.selectOption('#course-group-mode', 'class');
    await wf(() => document.querySelector('.course-row[data-id="cLoose"]') && document.querySelector('.course-row[data-id="cOther"]'));
    for (const id of ['cLoose', 'cOther']) {
      assert.deepEqual(await page.locator(`.course-row[data-id="${id}"] .course-actions button`).allInnerTexts(), ['列印'], id);
      assert.match(await page.locator(`.course-row[data-id="${id}"] .course-actions`).innerText(), /只有主管/, id);
    }
    // cShared 前面已從本班移除，現在只剩別班在用，也只有列印；本班的課程照常能刪
    assert.deepEqual(await page.locator('.course-row[data-id="cShared"] .course-actions button').allInnerTexts(), ['列印']);
    assert.match(await page.locator('.course-row[data-id="cMine"] .course-actions').first().innerText(), /刪除/);
    // 共用課的指派：別班的勾選框不能動，存檔時別班照舊
    await page.evaluate(() => window.manageCourseClasses('c1'));
    await page.locator('input[data-cid="國中-國二"]').waitFor();
    assert.ok(await page.locator('input[data-cid="國中-國二"]').isDisabled());
    assert.ok(!(await page.locator('input[data-cid="國中-國一"]').isDisabled()));
    await page.getByRole('button', { name: '取消' }).last().click();
    await page.selectOption('#course-group-mode', 'none');
    // 直接呼叫寫入也會被規則擋：未分類、別班的課程改不了也刪不了
    const denied1 = await page.evaluate(() => window.__FAKE.denied.length);
    const tries = await page.evaluate(async () => {
      const t = window.__vmTest, out = [];
      for (const f of [() => t.delCourse('cLoose'), () => t.setCourse('cOther', { name: '偷改' }),
        () => t.setCourse('cLoose', { classIds: ['國中-國一'], classId: '國中-國一' }), () => t.setCourse('cNew', { name: '新的未分類', classIds: [] })]) {
        try { await f(); out.push('ok'); } catch (e) { out.push(e.code || e.message); }
      }
      return out;
    });
    assert.deepEqual(tries, Array(4).fill('permission-denied'));
    assert.ok(await page.evaluate(n => window.__FAKE.denied.length > n, denied1));
    s = await S(); assert.equal(s.vm_bundles.courses.items.cOther.name, '別班課'); assert.ok(s.vm_bundles.courses.items.cLoose); assert.ok(!s.vm_bundles.courses.items.cNew);
    await page.evaluate(async () => { await window.__vmTest.delCourse('cMine'); });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.evaluate(async () => { await Promise.all(['cShared', 'cLoose', 'cOther'].map(id => window.__vmTest.delCourse(id))); });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('主管打開「第一次登入要換密碼」後重設學生密碼：舊密碼失效、學習紀錄保留', async () => {
    const scoreBeforeReset = String((await S()).vm_users.bhcs00001.score);
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await go('accounts');
    await page.waitForFunction(() => { const cb = document.getElementById('pw-force'); return cb && !cb.disabled; });
    assert.equal(await page.isChecked('#pw-force'), false, '預設關閉');
    await page.check('#pw-force');
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].vm_settings?.password_policy?.forceChange === true);
    await page.evaluate(() => window.resetPassword('bhcs00001'));
    const modal = page.locator('.vm-reset-pw');
    await modal.getByRole('radio', { name: '自己設定一組' }).check();
    await modal.locator('#reset-pass').fill('123');
    await modal.getByRole('button', { name: '重設密碼' }).click();
    await modal.getByRole('status').getByText('密碼至少 6 碼').waitFor();
    await modal.locator('#reset-pass').fill('reset999');
    await modal.getByRole('button', { name: '重設密碼' }).click();
    await modal.getByText('新密碼只會顯示這一次').waitFor();
    assert.equal(await page.textContent('#reset-new'), 'reset999');
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].logins.bhcs00001.authEmail !== 'bhcs00001@stu.bhcs.local');
    const s = await S(); assert.equal(Object.values(s.vm_uids).filter(x => x.accountId === 'bhcs00001').length, 1);
    assert.equal(s.vm_accounts.bhcs00001.mustChangePassword, true);
    assert.ok(!JSON.stringify(s).includes('reset999'), '資料庫不存密碼');
    await modal.getByRole('button', { name: '完成', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.vm-reset-pw'));
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'newpass1'); await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
    globalThis.__scoreBeforeReset = scoreBeforeReset;
  });
  await step('重設後第一次登入：先換自己的密碼才進得去；可以先登出', async () => {
    const denied0 = await page.evaluate(() => window.__FAKE.denied.length);
    await login('bhcs00001', 'reset999');
    const box = page.locator('.vm-force-pw');
    await box.getByRole('heading', { name: '先換一組你自己的密碼' }).waitFor();
    assert.notEqual(await active(), 's-student');
    await box.getByRole('button', { name: '先登出' }).click();
    await page.waitForFunction(() => !document.querySelector('.vm-force-pw') && !window.__FAKE.auths['[DEFAULT]'].currentUser);
    assert.equal(await active(), 's-login');
    assert.equal(await page.isVisible('#login-err'), false);
    await login('bhcs00001', 'reset999');
    await box.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await box.isVisible(), true, 'Esc 關不掉');
    await box.getByLabel('新密碼（至少 6 碼）').fill('reset999');
    await box.getByLabel('再輸入一次新密碼').fill('reset999');
    await box.getByRole('button', { name: '換好了，進入' }).click();
    await box.getByRole('alert').getByText('新密碼不能和老師給的一樣').waitFor();
    await box.getByLabel('新密碼（至少 6 碼）').fill('mine2468');
    await box.getByLabel('再輸入一次新密碼').fill('mine2460');
    await box.getByRole('button', { name: '換好了，進入' }).click();
    await box.getByRole('alert').getByText('兩次輸入的新密碼不一樣').waitFor();
    await box.getByLabel('再輸入一次新密碼').fill('mine2468');
    await page.keyboard.press('Enter');
    await waitScreen('s-student');
    assert.equal(await page.textContent('#stu-score'), globalThis.__scoreBeforeReset);
    assert.equal((await S()).vm_accounts.bhcs00001.mustChangePassword, false);
    assert.equal(await page.evaluate(d0 => window.__FAKE.denied.length - d0, denied0), 0);
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await login('bhcs00001', 'reset999'); await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('帳號或密碼錯誤'));
    await login('bhcs00001', 'mine2468'); await waitScreen('s-student');
    assert.equal(await page.locator('.vm-force-pw').count(), 0, '換好之後不再要求');
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
  });
  await step('被重設前的舊登入對不回帳號', async () => {
    // 直接用舊 Auth 使用者登入（模擬還開著的舊分頁）
    await page.evaluate(async () => { const a = window.__FAKE.auths['[DEFAULT]']; a.currentUser = { uid: 'uid101', email: 'bhcs00001@stu.bhcs.local' }; a.listeners.forEach(l => l(a.currentUser)); });
    await page.waitForFunction(() => document.getElementById('login-err').textContent.includes('無法使用'));
    assert.equal(await active(), 's-login');
    await page.evaluate(() => { window.__FAKE.denied.length = 0; });
  });
  await step('排名隱私：名字遮過、只查得到自己班和全校前 30、本週排名；主管整理舊的全名', async () => {
    const denied0 = await page.evaluate(() => window.__FAKE.denied.length);
    const gets0 = await ownRankGets(), lists0 = (await rankReads()).length;
    await page.evaluate(() => { const db = window.__FAKE.stores['[DEFAULT]']; db.vm_rank.bhcs00002 = { name:'測○2', score:500, classes:['國中-國一'], week:-5, weekBase:0 }; });
    await login('bhcs00001', 'mine2468'); await waitScreen('s-student');
    await page.waitForFunction(() => window.__FAKE.stores['[DEFAULT]'].vm_rank?.bhcs00001?.week != null);
    const w = await page.evaluate(() => window.__vmTest.rankWeek());
    let mine = (await S()).vm_rank.bhcs00001;
    assert.equal(mine.name, '王○明', '排名上的名字要遮過');
    assert.equal(mine.week, w); assert.equal(typeof mine.weekBase, 'number'); assert.ok(mine.weekBase <= mine.score);
    assert.equal(await ownRankGets() - gets0, 1, '一次登入只讀一次自己的摘要');
    // 別班、整個集合、超過 30 筆查不到：在 bhcs-system 的 test/vocab-rank-privacy-rules.cjs 用模擬器驗證
    // 拿分之後本週排名多出來的分數
    const before = (await S()).vm_users.bhcs00001.score;
    const base0 = mine.weekBase;
    await page.evaluate(() => window.__vmTest.updateScore('w0', true));
    await page.waitForFunction(s0 => { const r = window.__FAKE.stores['[DEFAULT]'].vm_rank.bhcs00001; return r.score > s0 && r.score === window.__FAKE.stores['[DEFAULT]'].vm_users.bhcs00001.score; }, before);
    mine = (await S()).vm_rank.bhcs00001;
    assert.equal(mine.weekBase, base0, '同一週起點分數不變');
    const gain = mine.score - mine.weekBase; assert.ok(gain > 0);
    await page.evaluate(() => window.stuTab('rank'));
    await page.click('[data-rank-mode="week"]');
    await page.waitForFunction(() => document.getElementById('rank-scope').textContent.includes('這週一起'));
    const meRow = page.locator('#rank-list .rank-row').filter({ hasText: '(我)' });
    await meRow.waitFor();
    assert.match(await meRow.innerText(), new RegExp('王 小明[\\s\\S]*\\+' + gain + ' 分'));
    assert.match(await page.locator('#rank-list .rank-row').filter({ hasText: '測○2' }).innerText(), /\+0 分/, '上週的分數不算本週');
    assert.equal(await page.getAttribute('[data-rank-mode="week"]', 'aria-pressed'), 'true');
    await page.click('[data-rank-mode="class"]');
    await page.waitForFunction(() => [...document.querySelectorAll('#rank-list .rank-row')].some(r => r.textContent.includes('測○2') && r.textContent.includes('500 分')));
    assert.equal(await page.evaluate(d0 => window.__FAKE.denied.length - d0, denied0), 0, '學生自己的排名寫入沒有被規則擋下');
    assert.ok((await rankReads()).length > lists0);
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    // 主管：舊摘要裡的全名一次改成遮過的
    await page.evaluate(() => { const db = window.__FAKE.stores['[DEFAULT]']; db.vm_rank.bhcs00001.name = '王 小明'; db.vm_rank.bhcs00002.name = '測試 2'; });
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    const fixed = await page.evaluate(async () => { localStorage.removeItem('vmRankNamesMasked'); return window.__vmTest.fixRankNames(); });
    assert.ok(fixed >= 2);
    const s = await S();
    assert.equal(s.vm_rank.bhcs00001.name, '王○明');
    assert.equal(s.vm_rank.bhcs00002.name, s.vm_accounts.bhcs00002?.name ? await page.evaluate(n => window.__vmTest.rankName(n), s.vm_accounts.bhcs00002.name) : 'bhcs00002');
    assert.ok(Object.values(s.vm_rank).every(r => !/^測試 /.test(r.name)), '不留全名');
    assert.equal(await page.evaluate(() => localStorage.getItem('vmRankNamesMasked')), '1');
    await page.evaluate(() => { delete window.__FAKE.stores['[DEFAULT]'].vm_rank.bhcs00002; window.logout(); }); await waitScreen('s-login');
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
  await step('名稱有 < 或引號：課程、單字、班級照原樣顯示，編輯與改名不截字', async () => {
    const course = `<b>x</b> Tom's "Q" & Co`, word = { cid: 'cEsc', en: 'say "hi"', zh: '說<i>嗨</i>', pos: 'v.', ex: 'Tom &amp; Jerry say "hi".', phonetic: "seɪ 'haɪ", createdAt: 1 };
    const cls = `Amy's "A" <b>班</b>`;
    await login('admin', 'adminpw'); await waitScreen('s-admin');
    await page.evaluate(async ([course, word]) => {
      const t = window.__vmTest;
      await Promise.all([t.setCourse('cEsc', { name: course, classIds: ['國中-國一'], classId: '國中-國一', createdAt: 40 }), t.setWord('wEsc', word)]);
      await t.reloadAdmin();
    }, [course, word]);
    await page.evaluate(() => window.setAdminClass('國中-國一')); await go('courses');
    const row = page.locator('#admin-course-list .course-row[data-id="cEsc"]');
    await row.waitFor();
    assert.equal(await row.locator('.course-main .bold').textContent(), course);
    assert.equal(await row.locator('.course-main b, .course-main i').count(), 0);
    assert.equal(await page.getByRole('button', { name: course + ' 往上移', exact: true }).count(), 1);
    // 課程改名：跳窗預設值是完整名稱（按取消，不改）
    let from = uiDialogs.length; dismissNextPrompt = true;
    await row.getByRole('button', { name: '改名', exact: true }).click();
    assert.equal((await nextUiDialog('prompt', from)).value, course);
    // 單字列表：照原樣顯示，沒有多出 <i>
    await page.evaluate(() => { window._wordGroupCollapsed.cEsc = false; }); await go('words');
    const wrow = page.locator('#word-list .word-cb[data-id="wEsc"]').locator('xpath=..');
    await wrow.waitFor();
    assert.equal(await wrow.locator('.en-word').textContent(), word.en);
    assert.equal(await wrow.locator('.text-muted').textContent(), word.zh);
    assert.equal(await page.locator('#word-list i').count(), 0);
    assert.ok((await page.locator('#word-list').innerText()).includes(course));   // 課程分組標題
    // 編輯：每個欄位都是完整原文；不改直接存，資料不變
    await page.evaluate(() => window.editWord('wEsc'));
    for (const [id, k] of [['#edit-en', 'en'], ['#edit-zh', 'zh'], ['#edit-pos', 'pos'], ['#edit-ex', 'ex'], ['#edit-phonetic', 'phonetic']]) assert.equal(await page.inputValue(id), word[k], k);
    await page.click('button[onclick^="saveEditWord"]');
    await page.locator('#edit-word-msg').getByText('已儲存').waitFor();
    const saved = (await S()).vm_bundles.w_cEsc.words.wEsc;
    for (const k of ['cid', 'en', 'zh', 'pos', 'ex', 'phonetic']) assert.equal(saved[k], word[k], k);
    await page.waitForFunction(() => !document.querySelector('[aria-modal="true"]'));
    // 班級改名：名稱有引號、角括號照原樣顯示；再按改名，預設值是完整名稱
    await go('classes');
    const crow = () => page.locator('#class-list [data-grade]').filter({ hasText: '國一' });
    from = uiDialogs.length; nextPrompt = cls;
    await crow().getByRole('button', { name: '改名', exact: true }).click();
    await page.waitForFunction(n => window.__FAKE.stores['[DEFAULT]'].vm_classes['國中-國一']?.displayName === n, cls);
    nextPrompt = null;
    await page.waitForFunction(n => [...document.querySelectorAll('#class-list [data-grade] .bold')].some(e => e.textContent === n), cls);
    assert.equal(await page.locator('#class-list b').count(), 0);
    from = uiDialogs.length; dismissNextPrompt = true;
    await crow().getByRole('button', { name: '改名', exact: true }).click();
    assert.equal((await nextUiDialog('prompt', from)).value, cls);
    assert.equal((await S()).vm_classes['國中-國一'].displayName, cls);
    await page.evaluate(async () => { await window.__vmTest.delCourse('cEsc'); });
    await page.evaluate(() => window.logout()); await waitScreen('s-login');
    await page.evaluate(() => { delete window.__FAKE.stores['[DEFAULT]'].vm_classes['國中-國一'].displayName; });
  });
  await step('HTML 上每個 onclick／oninput 呼叫的函式都叫得到', async () => {
    const root = require('path').join(__dirname, '..'), html = fs.readFileSync(root + '/index.html', 'utf8') + fs.readFileSync(root + '/app.js', 'utf8');
    const calls = new Set();
    for (const h of html.matchAll(/\bon(?:click|input|change|keydown|keyup|blur|focus|error)="([^"]*)"/g))
      for (const m of h[1].matchAll(/(?<![\w.$'])([A-Za-z_$][\w$]*)\s*\(/g)) calls.add(m[1]);
    const skip = new Set(['if', 'for', 'function', 'return', 'esc']);   // esc 是組字串時就執行的，不在點擊時呼叫
    const missing = await page.evaluate(names => names.filter(n => typeof window[n] !== 'function'), [...calls].filter(n => !skip.has(n)));
    // 有些是開啟對話框時才掛上去的（例如診斷工具），原始碼裡有 window.名稱= 就算數
    assert.deepEqual(missing.filter(n => !new RegExp('window\\.' + n + '\\s*=').test(html)), []);
  });
  await step('index.html 裡 app.js／styles.css 的版本戳和檔案內容一致', async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.equal(require('../tools/stamp.cjs').stamp(html), html, '改過 app.js 或 styles.css 之後要執行 node tools/stamp.cjs');
  });
  if(!process.env.VM_PRIVATE_IMPORT_FILES)await testPdfCoverage();
  await testVocabularyFile();
  await browser.close();
  if (problems.length) { console.log('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('ALL PASS');
})().catch(e => { console.error('FAIL:', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
