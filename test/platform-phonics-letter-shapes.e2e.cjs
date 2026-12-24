const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
 const wait=s=>page.locator(s).first().waitFor({state:'visible'}),go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)};
 await page.goto(ENTRY+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');const score=await page.locator('#home-points').textContent();
 async function round(n,mode,expected,wrong=false){
  const link=mode==='case'?'#ph-case':'#ph-confuse';await go('#phonics-'+n,link);const before=await page.evaluate(()=>JSON.stringify(localStorage));
  await page.locator(link).evaluate(el=>el.scrollIntoView({block:'center'}));await page.click(link);await wait('#shape-start');
  await page.locator('#shape-start').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#shape-start');const seen=[];
  for(let i=0;i<expected;i++){
   await wait('.shape-target');const answer=(await page.locator('.shape-target strong').textContent()).toLowerCase();seen.push(answer);
   if(i===0&&wrong){const b=page.locator('.shape-choice:not([data-letter="'+answer+'"])').first();await b.click();assert.ok(await b.isDisabled());assert.match(await page.locator('#shape-feedback').textContent(),/再選|不同處/);}
   await page.locator('.shape-choice[data-letter="'+answer+'"]').click();assert.match(await page.locator('#shape-feedback').textContent(),/配對成功/);
   if(process.env.VM_WRITING_SHOTS&&n===7&&i===0)await page.screenshot({path:process.env.VM_WRITING_SHOTS+'/shape-'+width+'.png'});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.click('#shape-next');
  }
  await wait('#shape-result');assert.equal(await page.locator('#shape-score').textContent(),(expected-(wrong?1:0))+' / '+expected);assert.equal(new Set(seen).size,expected);
  await page.click('#shape-back');await wait(link);assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)),before);
 }
 await round(1,'case',4,true);await round(7,'case',2);await round(7,'confuse',8,true);await round(8,'case',26);
 await go('#phonics-9','#ph-title');assert.equal(await page.locator('#ph-case,#ph-confuse').count(),0);
 await go('#home','#home-points');assert.equal(await page.locator('#home-points').textContent(),score);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();console.log('Phonics letter shapes 40 questions, distractor feedback, no writes PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
