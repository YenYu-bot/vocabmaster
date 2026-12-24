const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
 const wait=s=>page.locator(s).first().waitFor({state:'visible'}),go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)},text=s=>page.locator(s).textContent();
 await page.goto(ENTRY+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');const score=await text('#home-points');await go('#staff-phonics-assess','#staff-refused');
 await go('#login','[data-staff="demo-t1"]');await page.click('[data-staff="demo-t1"]');await wait('#ph-assess-link');await page.locator('#ph-assess-link').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-assess-link');await wait('#ph-assess-form');
 assert.equal(await page.locator('#ph-assess-stage option').count(),5);await page.selectOption('#ph-assess-student','demo-s1');await page.waitForFunction(()=>document.querySelector('#ph-assess-student')?.value==='demo-s1');
 assert.equal(await page.locator('#ph-assess-case').inputValue(),'');assert.match(await text('#ph-assess-preview'),/逐項填完/);
 async function save(values,passed,count){
  for(const [k,v] of Object.entries(values))await page.fill('#ph-assess-'+k,String(v));
  assert.match(await text('#ph-assess-preview'),passed?/全部達標/:/尚未達標/);
  await page.locator('#ph-assess-save').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-assess-save');
  await page.waitForFunction(c=>document.querySelectorAll('[data-assess-record]').length===c&&[...document.querySelectorAll('[data-assess-part]')].every(e=>e.value===''),count);
 }
 await save({case:24,sound:22,first:8,writing:24},true,1);
 await save({case:26,sound:26,first:10,writing:23},false,2);
 assert.match(await text('#ph-assess-history'),/全部達標/);assert.match(await text('#ph-assess-history'),/尚未達標/);await page.reload();await wait('#ph-assess-form');await page.selectOption('#ph-assess-student','demo-s1');await page.waitForFunction(()=>document.querySelectorAll('[data-assess-record]').length===2);
 await page.selectOption('#ph-assess-stage','5');await wait('#ph-assess-readMeaning');assert.match(await text('#ph-assess-form'),/同一題讀音和中文都對/);
 await save({readMeaning:45,longDictation:24,syllable:8},true,1);
 if(process.env.VM_WRITING_SHOTS)await page.screenshot({path:process.env.VM_WRITING_SHOTS+'/assessment-'+width+'.png'});
 await go('#login','[data-staff="demo-t2"]');await page.click('[data-staff="demo-t2"]');await wait('#ph-assess-link');await go('#staff-phonics-assess','#ph-assess-form');assert.equal(await page.locator('#ph-assess-stage option[value="5"]').count(),0);assert.equal(await page.locator('#ph-assess-student option[value="demo-s1"]').count(),0);assert.equal(await page.locator('[data-assess-record]').count(),0);
 await go('#login','[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');assert.equal(await text('#home-points'),score);await go('#staff-phonics-assess','#staff-refused');assert.equal(await page.locator('#ph-assess-form').count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await context.close();console.log('Teacher stage rubric, blank entry, historical attempts, class isolation and score unchanged PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
