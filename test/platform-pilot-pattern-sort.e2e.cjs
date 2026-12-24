// 真瀏覽器試跑；全部合成資料、網路攔截。兩種尺寸，實際刷新/登入切換/音訊失敗、任務結果及教師查核。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'), SINGLE=process.env.PLATFORM_SINGLE, ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',BASE=ENTRY+'?pilot=fp12', MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const {patternSortQuestion}=await import('../platform/features/pilot-pattern-sort.mjs');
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
   const units=course.units.filter(u=>u.plannedActivities.includes('pattern-sort')),runs=[];
   for(const unit of units){
     await page.selectOption('#assign-unit',unit.id);await page.waitForURL(new RegExp('staff-assign-'+unit.id+'$'));await page.waitForFunction(id=>document.querySelector('#assign-unit')?.value===id && document.querySelector('#assign-empty'),unit.id);
     await page.selectOption('#assign-audience','demo-s1');await page.fill('#assign-count','16');
     for(const a of await page.locator('[data-activity]').evaluateAll(xs=>xs.map(x=>x.dataset.activity)))await page.locator('[data-activity="'+a+'"]').setChecked(a==='pattern-sort');
     await page.fill('[data-count-for="pattern-sort"]','16');await page.click('#assign-submit');await wait('#assign-runs');runs.push(await page.locator('#assign-runs').inputValue());
   }
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#assigned-go');const score=await pointBefore();
   for(let i=0;i<units.length;i++){
     const unit=units[i];await goto('#assigned-'+runs[i],'#assigned-start');await page.click('#assigned-start');await wait('[data-sort]');
     for(let j=0;j<16;j++){
       const id=unit.groups[0].wordIds[j], w=pool.find(w=>w.id===id), pattern=patternSortQuestion(unit.id,id,j);
       await wait('[data-sort]');assert.equal(await page.locator('.pilot-sort-word b').textContent(),w.en);
       assert.deepEqual(await page.locator('[data-sort]').evaluateAll(xs=>xs.map(x=>x.dataset.sort)),pattern.options);
       const wrong=unit.id==='FP11'&&w.en==='book', label=wrong?pattern.options.find(x=>x!==pattern.answer):pattern.answer;
       await page.locator('[data-sort='+JSON.stringify(label)+']').click();await wait('#assigned-next');
       if(unit.id==='FP11'&&['book','cook','moon','spoon'].includes(w.en))assert.match(await page.locator('#q').textContent(),/拼法相同，聲音可能不同/);
       if(wrong){await page.reload();await wait('#assigned-start');assert.match(await page.locator('#assigned-resume').textContent(),/2 \/ 16/);await page.click('#assigned-start');}
       else await page.click('#assigned-next');
     }
     await wait('#assigned-result');
     if(unit.id==='FP11'){assert.match(await page.locator('#assigned-result').textContent(),/94%/);await page.click('#assigned-correct');await wait('#assigned-correct-input');await page.fill('#assigned-correct-input','book');await page.click('#assigned-correct-submit');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/任務完成/);assert.match(await page.locator('#assigned-result').textContent(),/94%/);}
     else assert.match(await page.locator('#assigned-result').textContent(),/100%/);
   }
   await goto('#home','#home-points');assert.equal(await pointBefore(),score);
   await page.click('#home-practice');await wait('[data-pilot-unit="FP3"]');await page.click('[data-pilot-unit="FP3"]');await wait('a[href="#assigned-practice-FP3-pattern-sort"]');await page.click('a[href="#assigned-practice-FP3-pattern-sort"]');await wait('#assigned-start');await page.click('#assigned-start');await wait('[data-sort]');
   assert.equal(await page.locator('.pilot-sort-word b').textContent(),'bed');
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await context.close();console.log('96 pattern-sort questions, correction & per-unit task PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
