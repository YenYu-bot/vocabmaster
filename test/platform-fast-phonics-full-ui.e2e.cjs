// 真瀏覽器試跑；全部合成資料、網路攔截。兩種尺寸，實際刷新/登入切換/音訊失敗、任務結果及教師查核。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'), SINGLE=process.env.PLATFORM_SINGLE, ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',BASE=ENTRY+'?pilot=fp12', MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const {letterTiles,pilotActivities}=await import('../platform/features/full-pilot-ui.mjs');
 const {course,newWords}=buildFastPhonicsFullPilot(WORDS), pool=[...WORDS,...newWords];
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

   await page.goto(BASE+'#login');await wait('[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await wait('#assign-unit');
   assert.equal(await page.locator('#assign-unit option').count(),12);
   const runs=[];
   for(const unit of course.units){
     await page.selectOption('#assign-unit',unit.id);
     if(unit.id!=='FP1')await page.waitForURL(new RegExp('staff-assign-'+unit.id+'$'));
     await page.waitForFunction(id=>document.querySelector('#assign-unit')?.value===id && document.querySelector('#assign-empty'),unit.id);
     await wait('#assign-submit');
     assert.equal(await page.locator('[data-activity]').count(),pilotActivities(unit,true).length);
     await page.selectOption('#assign-audience','demo-s1');await page.fill('#assign-count','2');
     for(const a of pilotActivities(unit,true)){await page.locator('[data-activity="'+a.id+'"]').setChecked(a.id==='build');}
     await page.fill('[data-count-for="build"]','1');await page.click('#assign-submit');await wait('#assign-runs');
     runs.push(await page.locator('#assign-runs').inputValue());
   }
   assert.equal(new Set(runs).size,12);
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#assigned-go');const score=await pointBefore();
   await page.click('#assigned-go');await wait('a[href="#assigned-'+runs[0]+'"]');
   for(let i=0;i<runs.length;i++){
     await goto('#assigned-'+runs[i],'#assigned-start');
     const unit=course.units[i], ids=unit.groups[0].wordIds;
     const words=ids.slice(0,2).map(id=>pool.find(w=>w.id===id));
     assert.deepEqual(await page.locator('.pilot-word strong').allTextContents(),words.map(w=>w.en));
     await page.click('#assigned-start');await wait('.pilot-tile');
     assert.doesNotMatch(await page.locator('#q').textContent(),i===0?/不可能命中/:/排列子音・短母音 a・子音/);
     for(const c of letterTiles(words[0].en))await page.locator('.pilot-tile:not([disabled])').filter({hasText:new RegExp('^'+c+'$')}).first().click();
     await page.click('#assigned-build-ok');await wait('#assigned-next');await page.click('#assigned-next');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/100%/);
   }
   await goto('#home','#home-points');assert.equal(await pointBefore(),score);
   await page.click('#home-practice');await wait('[data-pilot-unit="FP12"]');assert.equal(await page.locator('[data-pilot-unit]').count(),12);
   await page.click('[data-pilot-unit="FP12"]');await wait('a[href="#assigned-practice-FP12-build"]');assert.equal(await page.locator('a[href="#assigned-practice-FP12-listen"]').count(),0);
   await page.click('a[href="#assigned-practice-FP12-build"]');await wait('#assigned-start');
   assert.deepEqual(await page.locator('.pilot-word strong').allTextContents(),course.units[11].groups[0].wordIds.map(id=>pool.find(w=>w.id===id).en));
   await page.click('#assigned-start');await wait('.pilot-tile');const fw=pool.find(w=>w.id===course.units[11].groups[0].wordIds[0]);for(const c of letterTiles(fw.en))await page.locator('.pilot-tile:not([disabled])').filter({hasText:new RegExp('^'+c+'$')}).first().click();await page.click('#assigned-build-ok');await wait('#assigned-next');
   await page.reload();await wait('#assigned-start');assert.match(await page.locator('#assigned-resume').textContent(),/1 \/ 16/);
   await goto('#assigned-practice-FP2-build','#assigned-start');assert.match(await page.locator('#assigned-resume').textContent(),/還沒開始/);
   const old=await context.newPage();await old.goto(ENTRY+'?pilot=fp1#login');await old.locator('[data-staff="demo-t1"]').waitFor();await old.click('[data-staff="demo-t1"]');await old.locator('#staff-assign-link').waitFor();await old.click('#staff-assign-link');await old.locator('#assign-empty').waitFor();assert.equal(await page.locator('#assigned-start').count(),1);await old.close();
   await goto('#assigned-practice-FP2-meaning','#assigned-start');await page.click('#assigned-start');await wait('.assigned-opt');
   const fp2=course.units[1].groups[0].wordIds.map(id=>pool.find(w=>w.id===id));
   for(const word of fp2){await wait('.assigned-opt');await page.getByRole('button',{name:word.zh,exact:true}).click();await wait('#assigned-next');await page.click('#assigned-next');}
   await wait('#practice-result');assert.match(await page.locator('#practice-result').textContent(),/100%/);assert.equal(await page.locator('#practice-claim').count(),0);
   await page.reload();await wait('#practice-result');assert.match(await page.locator('#practice-result').textContent(),/100%/);
   await goto('#home','#home-points');assert.equal(await pointBefore(),score);
   await goto('#login','[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await wait('#assign-unit');
   await page.selectOption('#assign-unit','FP12');await page.waitForURL(/staff-assign-FP12/);await wait('#assign-runs');await page.click('#assign-report');await wait('[data-result-student="demo-s1"]');assert.match(await page.locator('#assign-report-out').textContent(),/100%/);
   await goto('#login','[data-login="demo-s3"]');await page.click('[data-login="demo-s3"]');await wait('[data-class="demo-B"]');await page.click('[data-class="demo-B"]');await page.waitForFunction(()=>document.querySelector('[data-class="demo-B"]')?.getAttribute('aria-pressed')==='true');
   await page.evaluate(()=>location.hash='#assigned-practice-FP2-build');await page.getByText('這個任務不在目前班級或已無法存取。').waitFor();assert.equal(await page.locator('#assigned-start').count(),0);assert.equal(await page.locator('.pilot-word').count(),0);
   await goto('#login','[data-staff="demo-t2"]');await page.click('[data-staff="demo-t2"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await page.getByText('這班尚未指派 Fast Phonics 試跑課程').waitFor();assert.equal(await page.locator('#assign-form').count(),0);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await context.close();console.log('12-unit assignment, build, scope and draft isolation PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
