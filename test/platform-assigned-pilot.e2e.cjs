// 真瀏覽器試跑；全部合成資料、網路攔截。兩種尺寸，實際刷新/登入切換/音訊失敗、任務結果及教師查核。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'), SINGLE=process.env.PLATFORM_SINGLE, ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',BASE=ENTRY+'?pilot=fp1', MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const pool=WORDS.filter(w=>['w-ph-bag','w-ph-bat'].includes(w.id));
 if(process.env.VM_UI_SCREENSHOTS)fs.mkdirSync(process.env.VM_UI_SCREENSHOTS,{recursive:true});
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [390,1280]){
   const context=await browser.newContext({viewport:{width,height:width===390?844:900},reducedMotion:'reduce'});
   const page=await context.newPage(), errors=[], external=[];
   page.on('pageerror',e=>errors.push(e.message));
   await context.addInitScript(()=>{
     const nativeSet=Storage.prototype.setItem;
     Storage.prototype.setItem=function(k,v){if(window.__failSave && String(k).endsWith('.synthetic.col.vm_task_progress'))throw Error('QuotaExceededError: simulated');return nativeSet.call(this,k,v);};
     window.SpeechSynthesisUtterance=function(t){this.text=t;};
     Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'en-US'}],cancel(){},speak(u){window.__spoken=u.text;setTimeout(()=>window.__failAudio?u.onerror?.({error:'test'}):u.onend?.(),30);}}});
   });
   await context.route('**/*',route=>{
     const u=new URL(route.request().url());if(SINGLE && u.protocol==='file:' && u.pathname===new URL(ENTRY).pathname)return route.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return route.fulfill({status:404,body:''});}
     const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);
     if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.fulfill({status:404,body:''});
     return route.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});
   });
   const wait=s=>page.locator(s).first().waitFor({state:'visible',timeout:10000});
   const goto=async(h,s)=>{await page.evaluate(h=>location.hash=h,h);await wait(s);};
   const pointBefore=async()=>Number(await page.locator('#home-points').textContent());
   await page.goto(ENTRY+'#login');await wait('#pilot-enter');await page.click('#pilot-enter');await page.waitForURL(/pilot=fp1/);await wait('[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await wait('#assign-form');
   await page.selectOption('#assign-audience','demo-s1');
   await page.fill('#assign-count','2');
   await page.check('[data-activity="dictation"]');await page.check('[data-activity="change"]');for(const k of ['meaning','listen','build','dictation','change'])await page.fill('[data-count-for="'+k+'"]','2');
   await page.click('#assign-submit');await wait('#assign-runs');const rid=await page.locator('#assign-runs').inputValue();
   await page.click('#assign-report');await wait('[data-result-student="demo-s1"]');assert.match(await page.locator('#assign-report-out').textContent(),/尚未開始/);
   if(process.env.VM_UI_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'assigned-teacher-'+width+'.png'),fullPage:true});
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#assigned-go');const score=await pointBefore();
   await page.click('#assigned-go');await wait('a[href="#assigned-'+rid+'"]');await page.click('a[href="#assigned-'+rid+'"]');await wait('#assigned-start');
   assert.deepEqual(await page.locator('.pilot-word strong').allTextContents(),['bag','bat']);
   if(process.env.VM_UI_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'assigned-study-'+width+'.png'),fullPage:true});
   await page.click('#assigned-start');await wait('.assigned-opt');
   await page.locator('.assigned-opt').filter({hasText:pool.find(w=>w.en==='bat').zh}).click();await wait('#assigned-next');
   // 第一題答錯、尚未按下一題就真刷新；必須保留首答，不再作答第1題。
   await page.reload();await wait('#assigned-start');assert.match(await page.locator('#assigned-resume').textContent(),/1 \/ 10/);await page.click('#assigned-start');await wait('.assigned-opt');
   await page.locator('.assigned-opt').filter({hasText:pool.find(w=>w.en==='bat').zh}).click();await page.click('#assigned-next');await wait('#assigned-hear');
   // 失敗播放不可以答題。
   await page.evaluate(()=>window.__failAudio=true);await page.click('#assigned-hear');await page.waitForFunction(()=>document.querySelector('#assigned-audio-msg')?.textContent.includes('沒有成功播放'));assert.ok(await page.locator('.assigned-opt').first().isDisabled());
   await page.evaluate(()=>window.__failAudio=false);
   for(let i=0;i<2;i++){await page.click('#assigned-hear');await page.waitForFunction(()=>document.querySelector('#assigned-audio-msg')?.textContent.includes('可以作答'));const word=await page.evaluate(()=>window.__spoken);await page.locator('.assigned-opt').filter({hasText:new RegExp('^'+word+'$')}).click();await wait('#assigned-next');await page.click('#assigned-next');}
   // 拼字積木
   for(let i=0;i<2;i++){await wait('.pilot-tile');if(process.env.VM_UI_SCREENSHOTS&&i===0)await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'assigned-game-'+width+'.png')});const zh=await page.locator('#q .pilot-prompt').textContent(),word=pool.find(w=>w.zh===zh).en;
     for(const c of word)await page.locator('.pilot-tile:not([disabled])').filter({hasText:new RegExp('^'+c+'$')}).first().click();
     await page.click('#assigned-build-ok');await wait('#assigned-next');await page.click('#assigned-next');}
   for(let i=0;i<2;i++){await wait('#assigned-hear');assert.ok(await page.locator('#assigned-answer').isDisabled());await page.click('#assigned-hear');await page.waitForFunction(()=>document.querySelector('#assigned-audio-msg')?.textContent.includes('可以作答'));await page.fill('#assigned-answer',await page.evaluate(()=>window.__spoken));await page.click('#assigned-ok');await wait('#assigned-next');await page.click('#assigned-next');}
   // 換音列車：先聽完整目標字，自己找出與起始字不同的一個字母。
   for(let i=0;i<2;i++){await wait('#assigned-hear');assert.match(await page.locator('#q .pilot-prompt').textContent(),/只改一個字母/);assert.ok(await page.locator('#assigned-answer').isDisabled());await page.click('#assigned-hear');await page.waitForFunction(()=>document.querySelector('#assigned-audio-msg')?.textContent.includes('可以作答'));await page.fill('#assigned-answer',await page.evaluate(()=>window.__spoken));await page.click('#assigned-ok');await wait('#assigned-next');if(i===1)await page.evaluate(()=>window.__failSave=true);await page.click('#assigned-next');}
   await wait('#assigned-retry-submit');assert.match(await page.locator('#q').textContent(),/結果還沒存好/);await page.evaluate(()=>window.__failSave=false);await page.click('#assigned-retry-submit');
   await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/90%/);assert.match(await page.locator('#assigned-result').textContent(),/待訂正/);
   await page.reload();await wait('#assigned-correct');await page.click('#assigned-correct');await wait('#assigned-correct-input');await page.fill('#assigned-correct-input','bag');await page.click('#assigned-correct-submit');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/任務完成/);assert.match(await page.locator('#assigned-result').textContent(),/90%/);
   await goto('#home','#home-points');assert.equal(await pointBefore(),score,'不增加原積分');
   await goto('#login','[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await wait('#assign-runs');await page.selectOption('#assign-runs',rid);await page.click('#assign-report');await wait('[data-result-student="demo-s1"]');assert.match(await page.locator('#assign-report-out').textContent(),/90%/);assert.match(await page.locator('#assign-report-out').textContent(),/訂正 1\/1/);
   // 雙班學生：A 班題目是否在 B 班分頁隱藏，A 分頁刷新仍接續。另一分頁先完成後，本分頁後送不得覆寫首次結果。
   await page.selectOption('#assign-audience','demo-s3');await page.fill('#assign-count','2');
   for(const k of ['listen','build','dictation','change'])await page.uncheck('[data-activity="'+k+'"]');
   await page.fill('[data-count-for="meaning"]','2');await page.fill('#assign-pass','50');await page.uncheck('#assign-correction');await page.click('#assign-submit');
   await page.waitForFunction(old=>Array.from(document.querySelectorAll('#assign-runs option')).some(o=>o.value!==old),rid);
   const rid3=(await page.locator('#assign-runs option').evaluateAll(os=>os.map(o=>o.value))).find(x=>x!==rid);
   await goto('#login','[data-login="demo-s3"]');await page.click('[data-login="demo-s3"]');await wait('#assigned-go');
   if(await page.locator('[data-class="demo-A"]').getAttribute('aria-pressed')!=='true')await page.click('[data-class="demo-A"]');
   await page.click('#assigned-go');await wait('a[href="#assigned-'+rid3+'"]');await page.click('a[href="#assigned-'+rid3+'"]');await wait('#assigned-start');await page.click('#assigned-start');await wait('.assigned-opt');
   await page.locator('.assigned-opt').filter({hasText:pool.find(w=>w.en==='bag').zh}).click();await wait('#assigned-next');await page.reload();await wait('#assigned-start');assert.match(await page.locator('#assigned-resume').textContent(),/1 \/ 2/);await page.click('#assigned-start');await wait('.assigned-opt');
   const other=await context.newPage();
   await other.goto(BASE+'#home');await other.locator('[data-class="demo-B"]').waitFor();await other.click('[data-class="demo-B"]');await other.waitForFunction(()=>document.querySelector('[data-class="demo-B"]')?.getAttribute('aria-pressed')==='true');
   await other.evaluate(h=>location.hash=h,'#assigned-'+rid3);await other.getByText('這個任務不在目前班級或已無法存取。').waitFor();
   await other.evaluate(()=>location.hash='#home');await other.locator('[data-class="demo-A"]').waitFor();await other.click('[data-class="demo-A"]');await other.waitForFunction(()=>document.querySelector('[data-class="demo-A"]')?.getAttribute('aria-pressed')==='true');
   await other.evaluate(h=>location.hash=h,'#assigned-'+rid3);await other.locator('#assigned-start').waitFor();await other.click('#assigned-start');await other.locator('.assigned-opt').first().waitFor();
   await other.locator('.assigned-opt').filter({hasText:pool.find(w=>w.en==='bat').zh}).click();await other.click('#assigned-next');
   await other.locator('.assigned-opt').filter({hasText:pool.find(w=>w.en==='bag').zh}).click();await other.click('#assigned-next');
   await other.locator('#assigned-result').waitFor();assert.match(await other.locator('#assigned-result').textContent(),/0%/);
   await page.locator('.assigned-opt').filter({hasText:pool.find(w=>w.en==='bat').zh}).click();await page.click('#assigned-next');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/0%/,'後交卷不能覆寫第一次成果');
   await other.evaluate(()=>location.hash='#login');await other.locator('[data-login="demo-s2"]').waitFor();await other.click('[data-login="demo-s2"]');
   await page.waitForFunction(()=>document.querySelector('.who-name')?.textContent.includes('乙'));assert.ok(!(await page.locator('#assigned-result').count()),'換帳號清除前一位成果');await other.close();
   await goto('#login','[data-login="demo-s2"]');await page.click('[data-login="demo-s2"]');await wait('#assigned-go');await goto('#assigned-'+rid,'#view h1');assert.match(await page.locator('#view').textContent(),/不在目前班級|沒有老師指派/);
   await goto('#login','[data-staff="demo-t2"]');await page.click('[data-staff="demo-t2"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await page.getByText('這班尚未指派 Fast Phonics 試跑課程').waitFor();assert.match(await page.locator('#staff').textContent(),/尚未指派/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS assigned Unit1 teacher→student→report '+width+'px');await context.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
