const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 const {SOUND_CARDS}=await import('../platform/data/phonics/sound-cards.mjs');
 try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));await context.addInitScript(()=>{window.SpeechSynthesisUtterance=function(t){this.text=t};window.testUtterances=[];Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'en-US'}],cancel(){},speak(u){window.testUtterances.push(u.text);const fail=!!window.testVoiceFail;setTimeout(()=>fail?u.onerror?.():u.onend?.(),5)}}})});
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
 const wait=s=>page.locator(s).first().waitFor({state:'visible'}),go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)},text=s=>page.locator(s).textContent();
 await page.goto(ENTRY+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');const points=await text('#home-points');
 async function open(n){await go('#phonics-'+n,'#ph-sound-cards');await page.locator('#ph-sound-cards').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-sound-cards');await wait('#sound-label');}
 await go('#phonics-17','#ph-sound-cards');const before=await page.evaluate(()=>JSON.stringify(localStorage));
 await open(17);assert.equal(await text('#sound-label'),'a_e');assert.equal(await text('#sound-ipa'),'/eɪ/');assert.equal(await page.locator('[data-speak],[data-say]').count(),0);
 await page.locator('[data-sound-word]').first().click();await page.getByText(/整字示範播放完畢/).waitFor();assert.equal(await page.evaluate(()=>window.testUtterances.at(-1)),'cake');
 await page.evaluate(()=>window.testVoiceFail=true);await page.locator('[data-sound-word]').first().click();await page.getByText(/未能播放/).waitFor();await page.evaluate(()=>window.testVoiceFail=false);
 await page.locator('#sound-next').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#sound-next');assert.equal(await text('#sound-label'),'i_e');
 await page.click('#g-back');await wait('#ph-sound-cards');assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)),before);
 await open(31);for(const card of SOUND_CARDS[31].slice(0,2)){assert.equal(await text('#sound-label'),card.label);assert.equal(await text('#sound-ipa'),'/'+card.ipa+'/');if(process.env.VM_WRITING_SHOTS)await page.screenshot({path:process.env.VM_WRITING_SHOTS+'/sound-'+width+'.png'});await page.locator('#sound-next').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#sound-next');}
 await page.click('#g-back');await open(34);assert.equal(await text('#sound-label'),'-s');assert.match(await text('#q'),/沒有可見的原教案例字/);assert.equal(await page.locator('[data-sound-word]').count(),0);await page.click('#g-back');
 await go('#phonics-16','#ph-title');assert.equal(await page.locator('#ph-sound-cards').count(),0);await go('#home','#home-points');assert.equal(await text('#home-points'),points);
 await go('#login','[data-login="demo-s2"]');await page.click('[data-login="demo-s2"]');await wait('#home-points');await go('#phonics-34','#ph-not-loaded');assert.equal(await page.locator('#ph-sound-cards').count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await context.close();console.log('Sound cards exact contrast, whole word only, failure and class scope PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
