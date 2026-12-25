// 真瀏覽器試跑；全部合成資料、網路攔截。兩種尺寸，實際刷新/登入切換/音訊失敗、任務結果及教師查核。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'), SINGLE=process.env.PLATFORM_SINGLE, ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',BASE=ENTRY+'?pilot=fp12', MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const {letterTiles,pilotActivities,practiceCount,practiceLink}=await import('../platform/features/full-pilot-ui.mjs');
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



   await page.goto(BASE+'#login');await wait('[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-rewards-link');await page.click('#staff-rewards-link');await wait('#reward-unit');
   assert.equal(await page.locator('#reward-unit option').count(),12);
   for(const [unit,cap,points] of [['FP5',20,20],['FP8',30,15]]){
     await page.selectOption('#reward-unit',unit);await page.waitForURL(new RegExp('staff-rewards-'+unit+'$'));await page.waitForFunction(id=>document.querySelector('#reward-unit')?.value===id&&document.querySelector('#reward-version')?.textContent.includes('尚未設定'),unit);
     await page.check('#reward-enabled');await page.fill('#reward-cap',String(cap));await page.fill('#reward-points',String(points));await page.fill('#reward-rate','80');await page.click('#reward-save');await page.getByText('設定版本 1').waitFor();
   }
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-practice');const score=await pointBefore();
   async function practice(unit,activity){
     const u=course.units.find(x=>x.id===unit),ids=u.groups[0].wordIds;
     await goto(practiceLink(true,u),'a[href="'+practiceLink(true,u,activity)+'"]');
     await page.click('a[href="'+practiceLink(true,u,activity)+'"]');await wait('#assigned-start');await page.click('#assigned-start');
     const qs=assignedQuestions({scope:{unitIds:[unit]},wordIds:ids,activities:[{id:activity,count:practiceCount(u,activity)}]});
     for(const q of qs){
       if(activity==='vowel-repair'){await wait('#assigned-hear');await page.click('#assigned-hear');await page.waitForFunction(()=>document.querySelector('#assigned-audio-msg')?.textContent.includes('可以作答'));await page.locator('[data-repair='+JSON.stringify(q.repair.answer)+']').click();}
       else{await wait('[data-context]');await page.locator('[data-context='+JSON.stringify(q.context.en)+']').click();}
       await wait('#assigned-next');await page.click('#assigned-next');
     }
     await wait('#practice-result');assert.match(await page.locator('#practice-result').textContent(),/100%/);await wait('#practice-claim');await page.click('#practice-claim');await page.getByText(/已有申請等待老師確認/).waitFor();await page.reload();await page.getByText(/已有申請等待老師確認/).waitFor();assert.equal(await page.locator('#practice-claim').count(),0);
   }
   await practice('FP5','vowel-repair');
   await goto('#assigned-practice-FP5','#pilot-reward-summary');assert.equal(await page.locator('#pilot-reward-cap').textContent(),'20');assert.equal(await page.locator('#pilot-reward-pending').textContent(),'20');
   await practice('FP8','context-cloze');
   await goto('#assigned-practice-FP8','#pilot-reward-summary');assert.equal(await page.locator('#pilot-reward-cap').textContent(),'30');assert.equal(await page.locator('#pilot-reward-pending').textContent(),'15');
   await goto('#home','#home-points');assert.equal(await pointBefore(),score);
   await goto('#login','[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#staff-rewards-link');await page.click('#staff-rewards-link');await wait('#reward-unit');
   await page.selectOption('#reward-unit','FP5');await page.waitForURL(/staff-rewards-FP5/);await wait('[data-confirm-reward]');assert.equal(await page.locator('.reward-entry').count(),1);assert.ok(await page.locator('[data-confirm-reward]').isDisabled());assert.match(await page.locator('.reward-entry').textContent(),/6 題/);
   const {collectionKey}=await import('../platform/data/synthetic-collections.mjs');
   await page.evaluate(k=>localStorage.setItem('fp12.'+k,JSON.stringify({class_progress_rollout:{rewardConfirm:true}})),collectionKey('vm_settings'));
   await page.reload();await wait('[data-confirm-reward]');assert.ok(await page.locator('[data-confirm-reward]').isEnabled());await page.click('[data-confirm-reward]');await page.getByText('已確認',{exact:true}).waitFor();assert.equal(await page.locator('[data-confirm-reward]').count(),0);
   await page.selectOption('#reward-unit','FP8');await page.waitForURL(/staff-rewards-FP8/);await wait('[data-confirm-reward]');assert.equal(await page.locator('.reward-entry').count(),1);assert.match(await page.locator('.reward-entry').textContent(),/16 題/);
   await page.fill('.reward-reject textarea','請再練習');await page.click('[data-reject-reward]');await page.getByText('已駁回',{exact:true}).waitFor();
   await goto('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');assert.equal(await pointBefore(),score+20);
   await goto('#assigned-practice-FP5','#pilot-reward-summary');assert.equal(await page.locator('#pilot-reward-earned').textContent(),'20');assert.equal(await page.locator('#pilot-reward-remaining').textContent(),'0');
   await goto('#assigned-practice-FP8','#pilot-reward-summary');assert.equal(await page.locator('#pilot-reward-earned').textContent(),'0');assert.equal(await page.locator('#pilot-reward-pending').textContent(),'0');
   await goto('#assigned-practice-FP8-context-cloze','#practice-result');await page.getByText(/這一輪證據已被駁回/).waitFor();await page.click('#practice-again');await wait('#assigned-start');await page.click('#assigned-start');
   const u8=course.units[7], qs=assignedQuestions({scope:{unitIds:['FP8']},wordIds:u8.groups[0].wordIds,activities:[{id:'context-cloze',count:16}]});
   for(const q of qs){await wait('[data-context]');await page.locator('[data-context='+JSON.stringify(q.context.en)+']').click();await wait('#assigned-next');await page.click('#assigned-next');}
   await wait('#practice-claim');await page.click('#practice-claim');await page.getByText(/已有申請等待老師確認/).waitFor();
   await goto('#home','#home-points');assert.equal(await pointBefore(),score+20);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await context.close();console.log('full-pilot two lesson rewards, cap, reject and replay PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
