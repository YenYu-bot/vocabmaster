const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
 const {TRANSFER_SENTENCES}=await import('../platform/data/phonics/transfer-sentences.mjs');
 try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));await context.addInitScript(()=>{window.SpeechSynthesisUtterance=function(t){this.text=t};window.testUtterances=[];Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'en-US'}],cancel(){},speak(u){window.testUtterances.push(u.text);const fail=!!window.testVoiceFail;setTimeout(()=>fail?u.onerror?.():u.onend?.(),5)}}})});
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
 const wait=s=>page.locator(s).first().waitFor({state:'visible'}),go=async(h,s)=>{await page.evaluate(x=>location.hash=x,h);await wait(s)},text=s=>page.locator(s).textContent();
 await page.goto(ENTRY+'#login');await wait('[data-login="demo-s1"]');await page.click('[data-login="demo-s1"]');await wait('#home-points');const score=await text('#home-points');
 for(const n of [16,24]){
  await go('#phonics-'+n,'#ph-transfer');const before=await page.evaluate(()=>JSON.stringify(localStorage)),seen=[];
  await page.locator('#ph-transfer').evaluate(el=>el.scrollIntoView({block:'center'}));await page.click('#ph-transfer');await wait('#transfer-flip');
  for(let i=0;i<TRANSFER_SENTENCES[n].length;i++){
   await wait('#transfer-flip');assert.equal(await text('#transfer-sentence'),'');assert.ok(await page.locator('#transfer-speak').isDisabled());assert.ok(await page.locator('#transfer-next').isDisabled());
   const b=await page.locator('#q').innerHTML();assert.ok(TRANSFER_SENTENCES[n].every(s=>!b.includes(s)),'unrevealed sentence absent from DOM');
   await page.click('#transfer-flip');const sentence=await text('#transfer-sentence');assert.ok(TRANSFER_SENTENCES[n].includes(sentence));seen.push(sentence);
   if(i===0){await page.click('#transfer-speak');await page.getByText(/示範播放完畢/).waitFor();assert.equal(await page.evaluate(()=>window.testUtterances.at(-1)),sentence);}
   if(i===1){await page.evaluate(()=>window.testVoiceFail=true);await page.click('#transfer-speak');await page.getByText(/沒有成功播放/).waitFor();await page.evaluate(()=>window.testVoiceFail=false);}
   if(process.env.VM_WRITING_SHOTS&&i===0&&n===16)await page.screenshot({path:process.env.VM_WRITING_SHOTS+'/transfer-'+width+'.png'});
   await page.click('#transfer-next');
  }
  await wait('#transfer-result');assert.equal(new Set(seen).size,TRANSFER_SENTENCES[n].length);assert.deepEqual([...seen].sort(),[...TRANSFER_SENTENCES[n]].sort());await page.click('#transfer-back');await wait('#ph-transfer');assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)),before);
 }
 await go('#phonics-17','#ph-title');assert.equal(await page.locator('#ph-transfer').count(),0);
 await go('#home','#home-points');assert.equal(await text('#home-points'),score);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await context.close();console.log('Unseen sentence decks 9+7, flip before audio, no repeat or scoring PASS',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
