// 真瀏覽器試跑；全部合成資料、網路攔截。兩種尺寸，實際刷新/登入切換/音訊失敗、任務結果及教師查核。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'), SINGLE=process.env.PLATFORM_SINGLE, ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',BASE=ENTRY+'?pilot=fp12', MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const {assignedQuestions}=await import('../platform/features/assigned-activities.mjs');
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
   const units=course.units.filter(u=>['FP8','FP12'].includes(u.id)),runs=[];
   for(const unit of units){
     await page.selectOption('#assign-unit',unit.id);await page.waitForURL(new RegExp('staff-assign-'+unit.id+'$'));await page.waitForFunction(id=>document.querySelector('#assign-unit')?.value===id&&document.querySelector('#assign-empty'),unit.id);
     assert.equal(await page.locator('[data-activity]').count(),5);assert.equal(await page.locator('[data-activity="listen"]').count(),0);
     await page.selectOption('#assign-audience','demo-s1');await page.fill('#assign-count','16');
     for(const a of await page.locator('[data-activity]').evaluateAll(xs=>xs.map(x=>x.dataset.activity)))await page.locator('[data-activity="'+a+'"]').setChecked(['context-cloze','spelling-repair'].includes(a));
     await page.fill('[data-count-for="context-cloze"]','16');await page.fill('[data-count-for="spelling-repair"]','16');await page.click('#assign-submit');await wait('#assign-runs');runs.push(await page.locator('#assign-runs').inputValue());
   }
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#assigned-go');const score=await pointBefore();
   for(let i=0;i<units.length;i++){
     const unit=units[i],ids=unit.groups[0].wordIds,qs=assignedQuestions({scope:{unitIds:[unit.id]},wordIds:ids,activities:[{id:'context-cloze',count:16},{id:'spelling-repair',count:16}]});
     await goto('#assigned-'+runs[i],'#assigned-start');assert.equal(await page.locator('.pilot-word').count(),16);
     await page.click('#assigned-start');
     for(let j=0;j<qs.length;j++){
       const q=qs[j], p=q.context;await wait('.pilot-context');assert.equal(await page.locator('.pilot-context p').textContent(),p.sentence);assert.equal(await page.locator('.pilot-context b').textContent(),p.zh);assert.equal(await page.locator('#assigned-hear').count(),0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'context must fit viewport');
       if(q.activityId==='context-cloze'){await wait('[data-context]');await page.locator('[data-context='+JSON.stringify(p.en)+']').click();}
       else{await wait('#context-answer');assert.equal(await page.locator('#context-answer').inputValue(),p.typo);await page.fill('#context-answer',p.capital?'june':p.en);await page.click('#context-submit');}
       await wait('#assigned-next');assert.match(await page.locator('#q').textContent(),new RegExp(p.en));
       if(q.activityId==='spelling-repair'&&p.capital){assert.match(await page.locator('#q').textContent(),/再練習/);await page.reload();await wait('#assigned-start');await page.click('#assigned-start');}
       else await page.click('#assigned-next');
     }
     await wait('#assigned-result');
     if(i===0){assert.match(await page.locator('#assigned-result').textContent(),/97%/);await page.click('#assigned-correct');await wait('#assigned-correct-input');await page.fill('#assigned-correct-input','june');await page.click('#assigned-correct-submit');await page.getByText('月份名稱首字母要大寫，請再試。').waitFor();await page.fill('#assigned-correct-input','June');await page.click('#assigned-correct-submit');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/任務完成/);}
     else assert.match(await page.locator('#assigned-result').textContent(),/100%/);
   }
   await goto('#home','#home-points');assert.equal(await pointBefore(),score);
   await page.click('#home-practice');await wait('[data-pilot-unit="FP8"]');await page.click('[data-pilot-unit="FP8"]');await wait('a[href="#assigned-practice-FP8-context-cloze"]');await page.click('a[href="#assigned-practice-FP8-context-cloze"]');await wait('#assigned-start');await page.click('#assigned-start');await wait('[data-context]');
   assert.equal(await page.locator('.pilot-context p').textContent(),'An ice ____ melts in my glass.');
   await goto('#login','[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-assign-link');await page.click('#staff-assign-link');await wait('#assign-unit');await page.selectOption('#assign-unit','FP8');await page.waitForURL(/staff-assign-FP8/);await wait('#assign-runs');
   await page.selectOption('#assign-audience','demo-s1');await page.fill('#assign-count','1');for(const a of await page.locator('[data-activity]').evaluateAll(xs=>xs.map(x=>x.dataset.activity)))await page.locator('[data-activity="'+a+'"]').setChecked(a==='context-cloze');
   await page.fill('[data-count-for="context-cloze"]','1');await page.click('#assign-submit');await page.waitForFunction(old=>[...document.querySelectorAll('#assign-runs option')].some(x=>x.value!==old),runs[0]);const single=(await page.locator('#assign-runs option').evaluateAll(xs=>xs.map(x=>x.value))).find(x=>x!==runs[0]);
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#assigned-go');await goto('#assigned-'+single,'#assigned-start');await page.click('#assigned-start');await wait('#context-answer');assert.equal(await page.locator('[data-context]').count(),0);assert.equal(await page.locator('#context-answer').inputValue(),'');await page.fill('#context-answer','cube');await page.click('#context-submit');await wait('#assigned-next');await page.click('#assigned-next');await wait('#assigned-result');assert.match(await page.locator('#assigned-result').textContent(),/100%/);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await context.close();console.log('64 text-context questions, capitalization & correction PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
