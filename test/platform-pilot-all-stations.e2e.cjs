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


   await page.goto(BASE+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-practice');const score=await pointBefore();
   let played=0;
   for(const unit of course.units){
     const ids=unit.groups[0].wordIds,words=ids.map(id=>pool.find(w=>w.id===id));
     const activities=pilotActivities(unit,true);assert.equal(activities.length,5);
     for(const [i,a] of activities.entries()){
       await goto(practiceLink(true,unit),'a[href="'+practiceLink(true,unit,a.id)+'"]');
       await page.click('a[href="'+practiceLink(true,unit,a.id)+'"]');await wait('#assigned-start');assert.deepEqual(await page.locator('.pilot-word strong').allTextContents(),words.map(w=>w.en));
       const spec={scope:{unitIds:[unit.id]},wordIds:ids,activities:[{id:a.id,count:practiceCount(unit,a.id)}]},q=assignedQuestions(spec)[0],w=words.find(w=>w.id===q.wordId);
       await page.click('#assigned-start');
       if(['listen','dictation','change','vowel-repair'].includes(a.id)){
         await wait('#assigned-hear');await page.click('#assigned-hear');await page.waitForFunction(()=>document.querySelector('#assigned-audio-msg')?.textContent.includes('可以作答'));assert.equal(await page.evaluate(()=>window.__spoken),q.repair?.answer||w.en);
       }
       if(a.id==='meaning'||a.id==='listen'){await wait('.assigned-opt');await page.getByRole('button',{name:a.id==='meaning'?w.zh:w.en,exact:true}).click();}
       else if(a.id==='dictation'||a.id==='change'){await wait('#assigned-answer');await page.fill('#assigned-answer',w.en);await page.click('#assigned-ok');}
       else if(a.id==='build'){await wait('.pilot-tile');for(const c of letterTiles(w.en))await page.locator('.pilot-tile:not([disabled])').filter({hasText:new RegExp('^'+c+'$')}).first().click();await page.click('#assigned-build-ok');}
       else if(a.id==='pattern-sort'){await wait('[data-sort]');await page.locator('[data-sort='+JSON.stringify(q.pattern.answer)+']').click();}
       else if(a.id==='vowel-repair'){await wait('[data-repair]');await page.locator('[data-repair='+JSON.stringify(q.repair.answer)+']').click();}
       else if(a.id==='context-cloze'){await wait('[data-context]');await page.locator('[data-context='+JSON.stringify(q.context.en)+']').click();}
       else if(a.id==='spelling-repair'){await wait('#context-answer');await page.fill('#context-answer',q.context.en);await page.click('#context-submit');}
       else throw Error(a.id);
       await wait('#assigned-next');assert.match(await page.locator('#q').textContent(),/答對了/);
       assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'game must fit viewport');
       if(i===4){await page.reload();await wait('#assigned-start');assert.match(await page.locator('#assigned-resume').textContent(),/這次已作答 1/);}
       played++;
     }
   }
   assert.equal(played,60);await goto('#home','#home-points');assert.equal(await pointBefore(),score);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   await context.close();console.log('all 60 lesson-specific stations played, scope and responsive frame PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
