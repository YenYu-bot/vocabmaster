const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 const {SENTENCES}=await import('../platform/data/phonics/sentences.mjs');
 try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));await context.addInitScript(()=>{window.SpeechSynthesisUtterance=function(t){this.text=t};window.testUtterances=[];Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'en-US'}],cancel(){},speak(u){window.testUtterances.push(u.text);const fail=!!window.testVoiceFail;setTimeout(()=>fail?u.onerror?.():u.onend?.(),window.testVoiceDelay||5)}}})});
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
 const wait=s=>page.locator(s).first().waitFor({state:'visible'}),go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)};
 const text=s=>page.locator(s).textContent(),sentence=()=>page.locator('#sentence-text').getAttribute('aria-label');
 await page.goto(ENTRY+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');const score=await text('#home-points');
 await go('#phonics-9','#ph-sentences');const before=await page.evaluate(()=>JSON.stringify(localStorage));
 await page.locator('#ph-sentences').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-sentences');await wait('#sentence-text');
 assert.equal(await sentence(),SENTENCES[9][0]);assert.equal(await text('#sentence-text'),SENTENCES[9][0]);assert.equal(await page.locator('.sentence-word.sight').count(),0);
 await page.click('#sentence-play');await page.getByText(/示範播放完畢/).waitFor();assert.equal(await page.evaluate(()=>window.testUtterances.at(-1)),SENTENCES[9][0]);
 await page.getByRole('button',{name:'聽 cat',exact:true}).click();await page.getByText(/示範播放完畢/).waitFor();assert.equal(await page.evaluate(()=>window.testUtterances.at(-1)),'cat');
 await page.click('#sentence-next');assert.equal(await sentence(),SENTENCES[9][1]);await page.getByRole('button',{name:'聽 A',exact:true}).click();await page.getByText(/示範播放完畢/).waitFor();assert.equal(await page.evaluate(()=>window.testUtterances.at(-1)),SENTENCES[9][1]);
 await page.evaluate(()=>window.testVoiceFail=true);await page.click('#sentence-play');await page.getByText(/沒有成功播放/).waitFor();await page.evaluate(()=>{window.testVoiceFail=false;window.testVoiceDelay=200;});
 await page.click('#sentence-play');await page.click('#sentence-next');await page.waitForTimeout(250);assert.match(await text('#sentence-status'),/裝置英文語音/);await page.evaluate(()=>window.testVoiceDelay=0);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.click('#sentence-prev');assert.equal(await sentence(),SENTENCES[9][1]);await page.click('#g-back');await wait('#ph-sentences');
 assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)),before);await go('#phonics-16','#ph-sentences');await page.locator('#ph-sentences').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-sentences');await wait('#sentence-text');assert.equal(await sentence(),SENTENCES[16][0]);if(process.env.VM_WRITING_SHOTS)await page.screenshot({path:process.env.VM_WRITING_SHOTS+'/sentence-'+width+'.png'});assert.ok(await page.locator('.sentence-word.sight').count()>0);await page.click('#g-back');
 await go('#phonics-40','#ph-title');assert.equal(await page.locator('#ph-sentences').count(),0);await go('#home','#home-points');assert.equal(await text('#home-points'),score);
 await go('#login','[data-login="demo-s2"]');await page.click('[data-login="demo-s2"]');await wait('#home-points');await go('#phonics-39','#ph-not-loaded');assert.equal(await page.locator('#ph-sentences').count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();console.log('Original sentence navigation, exact text, gated device audio failure/stale, no score/write PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
