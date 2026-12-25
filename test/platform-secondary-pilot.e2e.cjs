// 國高中合成試跑原頁/單一HTML。無外部網路或正式資料，實際走課本、字卡、測驗、換帳號。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const {SECONDARY_PILOT_WORDS:words}=await import('../platform/data/secondary-pilot-seed.mjs');
 const {teachingSpellingBlocks}=await import('../modules/syllables.js');
 const {unitLessonId}=await import('../platform/features/contract/lesson-identity.mjs');
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(()=>{window.SpeechSynthesisUtterance=function(t){this.text=t};Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'en-US'}],cancel(){},speak(u){window.testLastSpoken=u.text;setTimeout(()=>u.onend?.(),5)}}})});
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();
   if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}
   const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);
   if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});
   return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});
  });
  const wait=s=>page.locator(s).first().waitFor({state:'visible',timeout:12000});
  const go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)};
  const text=s=>page.locator(s).first().textContent();
  const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow');
  await page.goto(ENTRY+'#login');await wait('#secondary-enter');await page.click('#secondary-enter');await wait('[data-login="demo-s6"]');
  assert.equal(await page.locator('[data-login]').count(),2);assert.equal(await page.locator('[data-staff]').count(),3);
  await page.click('[data-login="demo-s6"]');await wait('#secondary-course');const score=await text('#home-points');
  await page.click('#secondary-course');await wait('#sel-title');assert.match(await text('#sel-title'),/已選 1 課、6 個單字/);
  assert.equal(await page.locator('.unit').count(),2);assert.equal(await page.locator('[data-secondary-stations] [data-game]').count(),5);await noOverflow();
  await go('#course-sec-h1','#course-locked');assert.equal(await page.locator('.unit').count(),0);
  await go('#course-sec-j2','#sel-title');assert.match(await text('#sel-title'),/6 個單字/);
  await page.click('#learn');await wait('#learn-card');
  const book=words.filter(w=>w.cid==='sec-j2'&&w.unit==='u1');
  for(const w of book){assert.equal(await text('#learn-card .en'),w.en);assert.equal(await text('#learn-card .ex'),w.ex);assert.match(await text('#learn-card .syl'),/拼字切塊/);await page.click('#learn-next');}
  await wait('#sel-title');
  if(width<1100){await page.click('#sb-pick');await page.click('.modal [data-game="p:mc"]');}
  else await page.click('#sel-panel [data-game="p:mc"]');
  for(let i=0;i<book.length;i++){
   await wait('#q .opt');const en=(await text('#q .prompt')).trim(),w=book.find(x=>x.en===en);
   assert.ok(w,en);await page.click('#q .opt[data-v="'+w.id+'"]');await wait('#g-next');await page.click('#g-next');
  }
  await wait('#course-result');assert.match(await text('#cr-score'),/6 \/ 6/);
  await page.click('#menu');await wait('#sel-title');
  // 語境填詞：同一本第二冊 u1，先錯一題、刷新接續，完成並訂正。
  if(width<1100){await page.click('#sb-pick');await page.click('.modal [data-game="p:context"]');}
  else await page.click('#sel-panel [data-game="p:context"]');
  for(let i=0;i<book.length;i++){
   await wait('#context-input');const displayed=await text('#context-sentence');
   const w=book.find(x=>displayed.replace('＿＿＿＿',x.en)===x.ex);
   assert.ok(w,displayed);
   await noOverflow();assert.ok(await page.locator('#context-input').evaluate(el=>el.getBoundingClientRect().bottom<innerHeight));assert.ok(!displayed.toLowerCase().includes(w.en));assert.equal(await page.locator('#q [data-say]').count(),0);
   await page.fill('#context-input',i===0?'wrong-answer':w.en);await page.click('#context-check');await page.click('#g-next');
   if(i===0){await page.reload();await wait('#resume-practice');await page.click('[data-resume="practice"]');}
  }
  await wait('#course-result');assert.match(await text('#cr-score'),/5 \/ 6/);
  await page.click('#fix');await wait('#ty');await page.fill('#ty',book[0].en);await page.click('#ty-ok');await page.click('#g-next');await wait('#sel-title');

  for(const kind of ['listen','blocks','type']){
   if(width<1100){await page.click('#sb-pick');await page.click('.modal [data-game="p:'+kind+'"]');}
   else await page.click('#sel-panel [data-game="p:'+kind+'"]');
   for(let i=0;i<book.length;i++){
    await wait('#q .feedback');const w=book[i];
    if(await page.locator('#q [data-speak]').count()){
     assert.ok(await page.locator('#q [data-answer]:disabled').count()>0);
     await page.click('#q [data-speak]');
     await page.waitForFunction(()=>document.querySelectorAll('#q [data-answer]:not([disabled])').length>0);
    }
    if(kind==='listen')await page.click('#q .opt[data-v="'+w.id+'"]');
    else if(await page.locator('#sb-pool').count()){
     assert.match(await text('#q'),/不代表口語音節/);const blocks=teachingSpellingBlocks(w.en);
     for(const b of blocks)await page.locator('#sb-pool .sb-chip',{hasText:b}).evaluateAll((els,exact)=>els.find(x=>x.textContent===exact&&!x.disabled).click(),b);
     await page.click('#sb-ok');
    }else{await page.fill('#ty',w.en);await page.click('#ty-ok');}
    await wait('#q .feedback.ok');await page.click('#g-next');
   }
   await wait('#course-result');assert.match(await text('#cr-score'),/6 \/ 6/);await page.click('#menu');await wait('#sel-title');
  }
  await go('#home','#home-points');assert.equal(await text('#home-points'),score);
  await go('#login','[data-login="demo-s7"]');await page.click('[data-login="demo-s7"]');await wait('#secondary-course');
  await page.click('#secondary-course');await wait('#sel-title');assert.match(await text('#sel-title'),/6 個單字/);
  assert.match(await page.locator('h1').first().textContent(),/高中・閱讀與思辨/);await noOverflow();
  await go('#course-sec-j1','#course-locked');
  await go('#login','[data-staff="demo-t4"]');await page.click('[data-staff="demo-t4"]');await wait('[data-student="demo-s7"]');
  assert.equal(await page.locator('[data-student="demo-s6"]').count(),0);
  // 老師按課本+單元派發。兩冊都叫 u1，必須是不同的任務與課鍵。
  await go('#login','[data-staff="demo-t3"]');await page.click('[data-staff="demo-t3"]');await wait('#staff-assign-link');
  await page.click('#staff-assign-link');await wait('#assign-form');
  const k1=await unitLessonId('sec-j1','u1'),k2=await unitLessonId('sec-j2','u1');
  assert.equal(await page.locator('#assign-unit option').count(),4);assert.notEqual(k1,k2);
  async function assign(key,all){
   await page.selectOption('#assign-unit',key);
   await page.waitForFunction(k=>document.querySelector('#assign-unit')?.value===k,key);
   await page.waitForFunction(k=>location.hash.endsWith(k)&&document.querySelector('#assign-form')?.dataset.lessonKey===k,key);
   await page.fill('#assign-count','2');
   for(const id of ['unit-meaning','unit-listen','unit-blocks','unit-dictation','unit-context']){
    const cb=page.locator('[data-activity="'+id+'"]');
    if(all||id==='unit-context')await cb.check();else await cb.uncheck();
    await page.fill('[data-count-for="'+id+'"]','2');
   }
   await page.click('#assign-submit');await wait('#assign-runs');
   return page.locator('#assign-runs').inputValue();
  }
  // 目前選第一課，先選第二冊再回第一冊，確認選課路由而非碰巧取 u1。
  console.log('assigning secondary',width);const rid2=await assign(k2,false),rid1=await assign(k1,true);console.log('assigned both',width);assert.notEqual(rid1,rid2);
  await go('#login','[data-login="demo-s6"]');await page.click('[data-login="demo-s6"]');await wait('#assigned-go');await page.click('#assigned-go');
  await wait('a[href="#assigned-'+rid1+'"]');assert.equal(await page.locator('a[href="#assigned-'+rid2+'"]').count(),1);
  await page.click('a[href="#assigned-'+rid1+'"]');await wait('#assigned-start');await page.click('#assigned-start');
  const targets=words.filter(w=>w.cid==='sec-j1'&&w.unit==='u1').slice(0,2);
  for(let i=0;i<10;i++){
   await wait('#q .feedback');const w=targets[i%2],kind=Math.floor(i/2);
   if(await page.locator('#q [data-speak]').count()){
    assert.ok(await page.locator('#q [data-answer]:disabled').count()>0);
    await page.click('#q [data-speak]');await page.waitForFunction(()=>document.querySelectorAll('#q [data-answer]:not([disabled])').length>0);
   }
   if(kind===0||kind===1)await page.click('#q .opt[data-v="'+w.id+'"]');
   else if(kind===2&&await page.locator('#sb-pool').count()){
    for(const b of teachingSpellingBlocks(w.en))await page.locator('#sb-pool .sb-chip',{hasText:b}).evaluateAll((els,exact)=>els.find(x=>x.textContent===exact&&!x.disabled).click(),b);
    await page.click('#sb-ok');
   }else if(kind===4){await page.fill('#context-input',i===8?'wrong-answer':w.en);await page.click('#context-check');}
   else{await page.fill('#ty',w.en);await page.click('#ty-ok');}
   await page.click('#g-next');
   if(i===2){await page.reload();await wait('#assigned-start');assert.match(await text('#assigned-resume'),/3 \/ 10/);await page.click('#assigned-start');}
  }
  await wait('#assigned-result');assert.match(await text('#assigned-result'),/90%/);await page.click('#assigned-correct');
  await page.fill('#assigned-correct-input',targets[0].en);await page.click('#assigned-correct-submit');await wait('#assigned-result');assert.match(await text('#assigned-result'),/任務完成/);
  await go('#login','[data-staff="demo-t3"]');await page.click('[data-staff="demo-t3"]');await wait('#staff-assign-link');await go('#staff-assign-'+k1,'#assign-runs');
  await page.locator('#assign-report').evaluate(el=>el.scrollIntoView({block:'center'}));assert.ok(await page.locator('#assign-report').evaluate(el=>el.getBoundingClientRect().bottom<document.querySelector('#bottomnav').getBoundingClientRect().top||getComputedStyle(document.querySelector('#bottomnav')).display==='none'));await page.click('#assign-report');await wait('[data-result-student="demo-s6"]');assert.match(await text('#assign-report-out'),/90%/);
  // 老師自訂同名兩課各自的累計獎勵。學生完整一站練習才可申請。
  await go('#staff-rewards-'+k1,'#reward-setting-form');
  async function setReward(key,cap){
   await page.selectOption('#reward-unit',key);
   await page.waitForFunction(k=>document.querySelector('#reward-setting-form')?.dataset.lessonKey===k,key);
   await page.check('#reward-enabled');await page.fill('#reward-cap',String(cap));await page.fill('#reward-points',String(cap));await page.fill('#reward-rate','80');await page.click('#reward-save');
   await page.getByText('設定版本 1',{exact:true}).waitFor();
  }
  await setReward(k1,10);await setReward(k2,20);
  await go('#login','[data-login="demo-s6"]');await page.click('[data-login="demo-s6"]');await wait('#home-practice');
  const prior=Number(await text('#home-points'));
  async function practice(key,course,cap){
   await go('#assigned-practice-'+key,'#pilot-reward-cap');assert.equal(Number(await text('#pilot-reward-cap')),cap);
   await page.click('a[href="#assigned-practice-'+key+'-unit-context"]');await wait('#assigned-start');await page.click('#assigned-start');
   for(const w of words.filter(x=>x.cid===course&&x.unit==='u1')){
    await wait('#context-input');await page.fill('#context-input',w.en);await page.click('#context-check');await page.click('#g-next');
   }
   await wait('#practice-result');assert.match(await text('#practice-result'),/100%/);await page.click('#practice-claim');await page.getByText(/已有申請等待老師確認/).waitFor();
   await page.reload();await page.getByText(/已有申請等待老師確認/).waitFor();assert.equal(await page.locator('#practice-claim').count(),0);
  }
  await practice(k1,'sec-j1',10);await practice(k2,'sec-j2',20);
  await go('#home','#home-points');assert.equal(Number(await text('#home-points')),prior);
  await go('#login','[data-staff="demo-t3"]');await page.click('[data-staff="demo-t3"]');await wait('#staff-rewards-link');
  await go('#staff-rewards-'+k1,'[data-confirm-reward]');assert.ok(await page.locator('[data-confirm-reward]').isDisabled());
  await page.fill('.reward-reject textarea','請再完成一輪');await page.locator('[data-reject-reward]').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('[data-reject-reward]');await page.getByText('已駁回',{exact:true}).waitFor();
  await go('#login','[data-login="demo-s6"]');await page.click('[data-login="demo-s6"]');await go('#assigned-practice-'+k1+'-unit-context','#practice-result');
  assert.match(await text('#practice-reward-status'),/駁回/);assert.equal(await page.locator('#practice-claim').count(),0);await page.click('#practice-again');await wait('#assigned-start');
  await practice(k1,'sec-j1',10);
  await go('#login','[data-staff="demo-t3"]');await page.click('[data-staff="demo-t3"]');await wait('#staff-rewards-link');
  const {collectionKey}=await import('../platform/data/synthetic-collections.mjs');
  await page.evaluate(k=>localStorage.setItem('secondary.'+k,JSON.stringify({class_progress_rollout:{rewardConfirm:true}})),collectionKey('vm_settings'));
  for(const k of [k1,k2]){
   await go('#staff-rewards-'+k,'[data-confirm-reward]');assert.ok(await page.locator('[data-confirm-reward]').isEnabled());await page.locator('[data-confirm-reward]').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('[data-confirm-reward]');await page.getByText('已確認',{exact:true}).waitFor();
   assert.equal(await page.locator('[data-confirm-reward]').count(),0);
  }
  await go('#login','[data-login="demo-s6"]');await page.click('[data-login="demo-s6"]');await wait('#home-points');assert.equal(Number(await text('#home-points')),prior+30);
  // 另一位老師在作答途中改了同一 ID 的中文。原本的分頁再載入，不能拿新字繼續，原進度與草稿都保留。
  await go('#assigned-'+rid2,'#assigned-start');await page.click('#assigned-start');
  await wait('#context-input');await page.fill('#context-input',book[0].en);await page.click('#context-check');await page.click('#g-next');
  const {contentKey}=await import('../platform/data/synthetic-content.mjs'),ck='secondary.'+contentKey(),pk='secondary.'+collectionKey('vm_task_progress');
  const oldOverlay=await page.evaluate(k=>localStorage.getItem(k),ck),oldProgress=await page.evaluate(k=>localStorage.getItem(k),pk);
  await page.evaluate(({k,id})=>{const d=JSON.parse(localStorage.getItem(k)||'{"courses":{},"words":{}}');d.words[id]={...(d.words[id]||{}),zh:'教材已換成另一個意思'};localStorage.setItem(k,JSON.stringify(d));},{k:ck,id:book[0].id});
  await page.reload();await page.getByText('教材版本無法確認',{exact:true}).waitFor();assert.equal(await page.locator('#assigned-start').count(),0);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),pk),oldProgress,'舊作答不被覆寫');
  await page.evaluate(({k,v})=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v),{k:ck,v:oldOverlay});
  await page.reload();await wait('#assigned-start');assert.match(await text('#assigned-resume'),/1 \/ 2/,'恢復原教材可接續原草稿');
  // 完成紀錄不依新文字重算；素材失效時只顯示原成績，不提供錯誤的新字訂正。
  await page.evaluate(({k,id})=>{const d=JSON.parse(localStorage.getItem(k)||'{"courses":{},"words":{}}');d.words[id]={...(d.words[id]||{}),zh:'新中文'};localStorage.setItem(k,JSON.stringify(d));},{k:ck,id:targets[0].id});
  await go('#assigned-'+rid1,'#assigned-result');assert.match(await text('#assigned-result'),/原任務完成紀錄.*90%/s);assert.equal(await page.locator('#assigned-correct').count(),0);
  await page.evaluate(({k,v})=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v),{k:ck,v:oldOverlay});
  await go('#login','[data-login="demo-s7"]');await page.click('[data-login="demo-s7"]');await wait('#assigned-go');await go('#assigned-'+rid1,'#home-assigned, #staff, a[href="#home"]');
  assert.equal(await page.locator('#assigned-start').count(),0);
  await go('#login','[data-staff="demo-t4"]');await page.click('[data-staff="demo-t4"]');await wait('[data-student="demo-s7"]');
  const old=await context.newPage();await old.goto(ENTRY+'#login');await old.locator('[data-login="demo-s1"]').waitFor();assert.equal(await old.locator('[data-login="demo-s6"]').count(),0);await old.click('[data-login="demo-s1"]');await old.locator('#home-points').waitFor();await old.close();
  assert.equal(await page.locator('[data-student="demo-s7"]').count(),1);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();console.log('Secondary separate accounts, course books, study, practice, staff and no overflow PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
