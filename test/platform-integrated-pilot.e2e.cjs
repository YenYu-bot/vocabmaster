// One offline/online synthetic entry. Four classes, one supervisor, real UI navigation.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/?pilot=integrated',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const {SECONDARY_PILOT_WORDS}=await import('../platform/data/secondary-pilot-seed.mjs');
 const {letterTiles}=await import('../platform/features/full-pilot-ui.mjs');
 const fp=buildFastPhonicsFullPilot(WORDS), first=[...WORDS,...fp.newWords].find(w=>w.id===fp.course.units[0].groups[0].wordIds[0]);
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [390,1280]){
   const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
   page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
   await context.addInitScript(()=>{window.SpeechSynthesisUtterance=function(text){this.text=text;};window.__voiceCalls=[];Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{name:'Chinese',lang:'zh-TW',voiceURI:'zh'},{name:'English Basic',lang:'en-US',voiceURI:'basic'},{name:'English Natural',lang:'en-US',voiceURI:'natural'}],cancel(){},speak(u){window.__voiceCalls.push({text:u.text,voice:u.voice?.voiceURI});setTimeout(()=>u.onend?.(),10);}}});});
   await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
   const wait=s=>page.locator(s).first().waitFor({state:'visible'}),click=async s=>{await wait(s);await page.locator(s).first().evaluate(el=>el.scrollIntoView({block:'center'}));await page.locator(s).first().click();},go=async(h,s)=>{await page.evaluate(h=>location.hash=h,h);await wait(s);};
   const login=async(id,staff=false)=>{const sel='[data-'+(staff?'staff':'login')+'="'+id+'"]';await go('#login',sel);await click(sel);await wait(staff?'#staff':'#home-points');};
   await page.goto(ENTRY+'#login');await wait('[data-login="demo-s7"]');assert.equal(await page.locator('[data-login]').count(),7);assert.equal(await page.locator('[data-staff]').count(),5);
   await login('demo-admin',true);assert.equal(await page.locator('[data-staff-class]').count(),4);
   const runs={};
   // Same supervisor assigns the elementary and secondary tasks through a single session.
   await click('#staff-assign-link');await wait('#assign-form');
   assert.equal(await page.locator('#assign-unit option').count(),12);
   await page.selectOption('#assign-audience','demo-s1');await page.fill('#assign-count','1');
   for(const el of await page.locator('[data-activity]').all())await el.setChecked(await el.getAttribute('data-activity')==='build');
   await page.fill('[data-count-for="build"]','1');await click('#assign-submit');await wait('#assign-runs');runs.fp=await page.locator('#assign-runs').inputValue();
   await click('[data-staff-class="demo-C"]');await page.waitForFunction(()=>document.querySelector('#assign-unit')?.options.length===4);await wait('#assign-form');
   await page.selectOption('#assign-audience','demo-s6');await page.fill('#assign-count','2');
   for(const el of await page.locator('[data-activity]').all())await el.setChecked(await el.getAttribute('data-activity')==='unit-meaning');
   await page.fill('[data-count-for="unit-meaning"]','1');await click('#assign-submit');await wait('#assign-runs');runs.sec=await page.locator('#assign-runs').inputValue();assert.notEqual(runs.fp,runs.sec);
   await click('[data-staff-class="demo-D"]');await page.waitForFunction(()=>document.querySelector('#assign-unit')?.options.length===2);
   assert.equal(await page.locator('#assign-audience option').count(),2);
   await login('demo-s1');await wait('.learning-home');
   await click('#tools-btn');await wait('#voice-choice');assert.equal(await page.locator('#voice-choice option').count(),3);assert.match(await page.locator('#voice-current').textContent(),/English Natural/);
   await page.selectOption('#voice-choice','basic');await click('#voice-test');await page.waitForFunction(()=>window.__voiceCalls.some(x=>x.voice==='basic'&&x.text==='cat. ship. cake.'));
   await click('#tools-close');
   await go('#home','#home-course');if(process.env.VM_UI_SCREENSHOTS){fs.mkdirSync(process.env.VM_UI_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'home-'+width+'.png')});}
   await click('#home-course');await wait('.learning-unit-grid');assert.equal(await page.locator('.learning-unit-grid [data-pilot-unit]').count(),12);assert.ok(await page.locator('.learning-unit-cover .pic-svg').count()>0);
   if(process.env.VM_UI_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'units-'+width+'.png')});
   await go('#home','#home-points');const score=await page.locator('#home-points').textContent();
   await click('#assigned-go');await wait('a[href="#assigned-'+runs.fp+'"]');assert.equal(await page.locator('a[href="#assigned-'+runs.sec+'"]').count(),0);
   await click('a[href="#assigned-'+runs.fp+'"]');await click('#assigned-start');await wait('.pilot-tile');
   for(const c of letterTiles(first.en))await page.locator('.pilot-tile:not([disabled])').filter({hasText:new RegExp('^'+c+'$')}).first().click();
   await click('#assigned-build-ok');await click('#assigned-next');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/100%/);
   await go('#home','#home-points');assert.equal(await page.locator('#home-points').textContent(),score);
   for(let seg=1;seg<=5;seg++){await go('#phonics-seg'+seg,'[data-lesson="'+((seg-1)*8+1)+'"]');assert.equal(await page.locator('[data-lesson]').count(),8);}
   await login('demo-s6');await click('#secondary-course');await wait('#sel-title');assert.equal(await page.locator('[data-secondary-stations] [data-game]').count(),5);
   await go('#course-sec-h1','#course-locked');
   await go('#assigned','a[href="#assigned-'+runs.sec+'"]');assert.equal(await page.locator('a[href="#assigned-'+runs.fp+'"]').count(),0);
   await click('a[href="#assigned-'+runs.sec+'"]');await click('#assigned-start');await wait('#q .opt');
   const w=SECONDARY_PILOT_WORDS[0];await click('#q .opt[data-v="'+w.id+'"]');await click('#g-next');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/100%/);
   await login('demo-s7');await click('#secondary-course');await wait('#sel-title');assert.match(await page.locator('h1').first().textContent(),/高中/);
   await login('demo-t3',true);assert.equal(await page.locator('[data-staff-class]').count(),1);assert.equal(await page.locator('[data-student="demo-s1"]').count(),0);
   await click('#staff-assign-link');await wait('#assign-runs');await click('#assign-report');await wait('[data-result-student="demo-s6"]');assert.match(await page.locator('#assign-report-out').textContent(),/100%/);
   await login('demo-t1',true);await click('#staff-assign-link');await wait('#assign-runs');await click('#assign-report');await wait('[data-result-student="demo-s1"]');assert.match(await page.locator('#assign-report-out').textContent(),/100%/);
   // Independent per-unit reward settings and evidence gates in the same data store.
   const {unitLessonId}=await import('../platform/features/contract/lesson-identity.mjs'),secKey=await unitLessonId('sec-j1','u1');
   async function rewardSetup(route,cap){await go(route,'#reward-setting-form');await page.check('#reward-enabled');await page.fill('#reward-cap',String(cap));await page.fill('#reward-points',String(cap));await page.fill('#reward-rate','80');await click('#reward-save');await page.getByText('設定版本 1',{exact:true}).waitFor();}
   await rewardSetup('#staff-rewards-FP1',10);
   await login('demo-t3',true);await rewardSetup('#staff-rewards-'+secKey,20);
   await login('demo-s1');const fpScore=Number(await page.locator('#home-points').textContent());
   await go('#assigned-practice-FP1-meaning','#assigned-start');await click('#assigned-start');
   for(const id of fp.course.units[0].groups[0].wordIds){const w=[...WORDS,...fp.newWords].find(w=>w.id===id);await wait('.assigned-opt');await page.getByRole('button',{name:w.zh,exact:true}).click();await click('#assigned-next');}
   await wait('#practice-result');await click('#practice-claim');await page.getByText(/已有申請等待老師確認/).waitFor();
   await go('#home','#home-points');assert.equal(Number(await page.locator('#home-points').textContent()),fpScore);
   await login('demo-s6');const secScore=Number(await page.locator('#home-points').textContent());
   await go('#assigned-practice-'+secKey+'-unit-context','#assigned-start');await click('#assigned-start');
   for(const w of SECONDARY_PILOT_WORDS.filter(w=>w.cid==='sec-j1'&&w.unit==='u1')){await wait('#context-input');await page.fill('#context-input',w.en);await click('#context-check');await click('#g-next');}
   await wait('#practice-result');await click('#practice-claim');await page.getByText(/已有申請等待老師確認/).waitFor();
   await go('#home','#home-points');assert.equal(Number(await page.locator('#home-points').textContent()),secScore);
   // Test-only enablement in isolated localStorage (never Firestore).
   const {collectionKey}=await import('../platform/data/synthetic-collections.mjs');
   await page.evaluate(k=>localStorage.setItem('integrated.'+k,JSON.stringify({class_progress_rollout:{rewardConfirm:true}})),collectionKey('vm_settings'));
   await login('demo-t3',true);await go('#staff-rewards-'+secKey,'[data-confirm-reward]');assert.equal(await page.locator('.reward-entry').count(),1);await click('[data-confirm-reward]');await page.getByText('已確認',{exact:true}).waitFor();
   await login('demo-t1',true);await go('#staff-rewards-FP1','[data-confirm-reward]');assert.equal(await page.locator('.reward-entry').count(),1);await click('[data-confirm-reward]');await page.getByText('已確認',{exact:true}).waitFor();
   await login('demo-s1');assert.equal(Number(await page.locator('#home-points').textContent()),fpScore+10);
   await login('demo-s6');assert.equal(Number(await page.locator('#home-points').textContent()),secScore+20);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await context.close();console.log('integrated four-class assignment, completion, isolation PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
