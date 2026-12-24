const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 try{for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:width===390,reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
  const wait=s=>page.locator(s).first().waitFor({state:'visible'}),go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)};
  await page.goto(ENTRY+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');
  const score=await page.locator('#home-points').textContent();await go('#phonics-1','#ph-writing');
  const before=await page.evaluate(()=>JSON.stringify(localStorage));
  await page.locator('#ph-writing').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-writing');await wait('#writing-board');
  assert.equal(await page.locator('#writing-target').textContent(),'Aa');assert.equal(await page.locator('#writing-guide path').count(),2);
  const stroke=async()=>{
   const board=await page.locator('#writing-board').boundingBox(),x=board.x+board.width*.35,y=board.y+board.height*.3;
   if(width===390){const c=await context.newCDPSession(page);await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+30,y:y+20}]});await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await c.detach();}
   else{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+30,y+20,{steps:4});await page.mouse.up();}
  };
  await stroke();if(process.env.VM_WRITING_SHOTS)await page.screenshot({path:process.env.VM_WRITING_SHOTS+'/writing-'+width+'.png'});assert.equal(await page.locator('#writing-ink path').count(),1);assert.match(await page.locator('#writing-ink path').getAttribute('d'),/ L /);
  await page.click('#write-guide');assert.equal(await page.locator('#writing-guide').isVisible(),false);assert.doesNotMatch(await page.locator('#writing-target').textContent(),/Aa/);
  assert.equal(await page.locator('#writing-ink path').count(),1);
  await page.setViewportSize({width:width===390?844:1000,height:width===390?390:800});assert.equal(await page.locator('#writing-ink path').count(),1);
  await page.setViewportSize({width,height:844});await page.click('#write-undo');assert.equal(await page.locator('#writing-ink path').count(),0);
  await stroke();await page.click('#write-clear');assert.equal(await page.locator('#writing-ink path').count(),0);
  await page.click('#write-next');assert.equal(await page.locator('#writing-target').textContent(),'Bb');assert.ok(await page.locator('#writing-guide').isVisible());
  await page.click('#g-back');await wait('#ph-writing');assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)),before,'handwriting must not store personal traces or points');
  await go('#phonics-9','#ph-writing');await page.click('#ph-writing');await wait('#writing-board');assert.match(await page.locator('#writing-target').textContent(),/^[a-z]+$/);await page.click('#g-back');
  await go('#phonics-16','#ph-title');assert.equal(await page.locator('#ph-writing').count(),0);await go('#home','#home-points');assert.equal(await page.locator('#home-points').textContent(),score);
  await go('#login','[data-login="demo-s2"]');await page.click('[data-login="demo-s2"]');await wait('#home-points');await go('#phonics-40','#ph-not-loaded');assert.equal(await page.locator('#ph-writing').count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await context.close();console.log('Phonics writing source scope, pointer, undo, hidden guide, resize, no persistence PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
