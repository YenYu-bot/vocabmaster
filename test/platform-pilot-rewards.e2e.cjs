// 合成資料設定/帳本 UI。此批先用真資料層產生「自主練習證據」測審核；下一批從自主遊戲直接產生。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const ROOT=path.resolve(__dirname,'..'),BASE='https://vm.test/platform/?pilot=fp1', MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});try{
 for(const width of [390,1280]){
  const c=await browser.newContext({viewport:{width,height:width===390?844:900}}),p=await c.newPage(),errors=[],external=[];
  p.on('pageerror',e=>errors.push(e.message));
  await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);
   if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
  const wait=s=>p.locator(s).first().waitFor();
  const login=async(id,staff=false)=>{await p.evaluate(()=>location.hash='#login');const s=staff?'[data-staff="'+id+'"]':'[data-login="'+id+'"]';await wait(s);await p.click(s);await wait(staff?'#staff-rewards-link':'#assigned-go');};
  const rewards=async()=>{await p.click('#staff-rewards-link');await wait('#reward-setting-form');};
  const studentPanel=async()=>{await p.click('#assigned-go');await wait('#pilot-reward-summary');};
  const claim=async(override={})=>p.evaluate(async(override)=>{
    // 此真實資料層使用本機合成帳號，不觸碰 Firebase。
    const {createAdapter}=await import('/platform/data/adapter.mjs');
    const ad=createAdapter('synthetic',{storage:localStorage,today:()=>new Date().toISOString().slice(0,10),strict:true,pilotFastPhonics:true});
    ad.signIn('demo-s3'); const a=await ad.recordPracticeAttempt({studentId:'demo-s3',classId:'demo-A',courseId:'fp-pilot',lessonId:'FP1',unitIds:['FP1'],activityId:'build',questionCount:16,firstTryRate:88,wrongIds:['w-ph-bag','w-ph-bat'],...override});
    return ad.claimReward({studentId:'demo-s3',classId:'demo-A',lessonId:'FP1',conditionId:'unit-complete',source:'practice',attemptId:a.id});
  },override);
  await p.goto(BASE+'#login');await login('demo-t1',true);await rewards();
  assert.match(await p.locator('#reward-confirm-status').textContent(),/未啟用/);await p.check('#reward-enabled');await p.click('#reward-save');await p.waitForFunction(()=>document.querySelector('#reward-version')?.textContent.includes('1'));
  await login('demo-s3');await wait('[data-class="demo-A"]');if(await p.locator('[data-class="demo-A"]').getAttribute('aria-pressed')!=='true'){await p.click('[data-class="demo-A"]');await p.waitForFunction(()=>document.querySelector('[data-class="demo-A"]')?.getAttribute('aria-pressed')==='true');}
  assert.equal(await p.locator('#home-points').textContent(),'200');await studentPanel();assert.equal(await p.locator('#pilot-reward-cap').textContent(),'30');assert.equal(await p.locator('#pilot-reward-earned').textContent(),'0');assert.equal(await p.locator('#pilot-reward-pending').textContent(),'0');
  assert.equal((await claim()).ok,true);assert.equal((await claim()).reason,'duplicate');
  await p.reload();await wait('#pilot-reward-pending');assert.equal(await p.locator('#pilot-reward-pending').textContent(),'30');assert.equal(await p.locator('#pilot-reward-earned').textContent(),'0');
  await login('demo-t1',true);await rewards();await wait('[data-confirm-reward]');assert.ok(await p.locator('[data-confirm-reward]').isDisabled());assert.match(await p.locator('.reward-entry').textContent(),/16 題.*88%/);
  await p.fill('.reward-reject textarea','請再檢查一次。');await p.click('[data-reject-reward]');await p.getByText('駁回理由：請再檢查一次。').waitFor();
  await login('demo-s3');await studentPanel();assert.match(await p.locator('#pilot-reward-summary').textContent(),/請再檢查一次/);assert.equal(await p.locator('#pilot-reward-pending').textContent(),'0');assert.equal((await claim()).ok,true);await p.reload();await wait('#pilot-reward-pending');assert.equal(await p.locator('#pilot-reward-pending').textContent(),'30');
  // 只有測試資料內自行開啟合成開關，用來證明確認 UI；產品沒有任何啟用按鈕。
  await p.evaluate(async()=>{const {collectionKey}=await import('/platform/data/synthetic-collections.mjs');localStorage.setItem(collectionKey('vm_settings'),JSON.stringify({class_progress_rollout:{rewardConfirm:true}}));});
  await login('demo-t1',true);await rewards();await wait('[data-confirm-reward]');assert.ok(await p.locator('[data-confirm-reward]').isEnabled());await p.click('[data-confirm-reward]');await p.getByText('已確認',{exact:true}).waitFor();assert.equal(await p.locator('[data-confirm-reward]').count(),0);
  if(process.env.VM_UI_SCREENSHOTS){fs.mkdirSync(process.env.VM_UI_SCREENSHOTS,{recursive:true});await p.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'reward-teacher-'+width+'.png'),fullPage:true});}
  await login('demo-s3');assert.equal(await p.locator('#home-points').textContent(),'230');await studentPanel();assert.equal(await p.locator('#pilot-reward-earned').textContent(),'30');assert.equal(await p.locator('#pilot-reward-pending').textContent(),'0');assert.equal((await claim()).reason,'duplicate');
  await login('demo-t2',true);await p.click('#staff-rewards-link');await p.getByText('這班尚未指派 Unit 1 試跑課程。').waitFor();assert.equal(await p.locator('.reward-entry').count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS pilot reward settings, pending, reject, confirm once '+width+'px');await c.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
