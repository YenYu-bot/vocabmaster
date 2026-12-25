// Source-derived original UI in a sandboxed local document, genuine VocabMaster synthetic account/class.
// No publisher imagery or mp3 attached, no TTS stand-in, no external requests.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),SINGLE=process.env.PLATFORM_SINGLE,ENTRY=SINGLE?pathToFileURL(path.resolve(SINGLE)).href:'https://vm.test/platform/?pilot=original',MIME={'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'};
(async()=>{
const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox',...(process.env.VM_FORCE_DARK?['--force-dark-mode','--enable-features=WebContentsForceDark']:[])]});
try{
for(const width of [320,390,1280]){
 const context=await browser.newContext({viewport:{width,height:844},colorScheme:process.env.VM_FORCE_DARK?'dark':'light',reducedMotion:'reduce'}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(SINGLE&&u.protocol==='file:'&&u.pathname===new URL(ENTRY).pathname)return r.continue();if(u.origin!=='https://vm.test'){external.push(u.href);return r.fulfill({status:404,body:''});}const rel=decodeURIComponent(u.pathname).replace(/^\/+/,''),f=path.join(ROOT,rel==='platform/'?'platform/index.html':rel);if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:MIME[path.extname(f)]||'application/octet-stream'});});
 const click=async l=>{await l.waitFor({state:'visible'});await l.click();};
 await page.goto(ENTRY+'#login');await click(page.locator('[data-login="demo-s1"]'));
 const f=page.frameLocator('#original-preview'), first=f.locator('.unit').first();
 await first.waitFor();assert.equal(new URL(page.url()).hash,'#original');assert.equal(await page.locator('.learning-home').count(),0);
 const score=await f.locator('#home-points').textContent();
 const y=(await first.boundingBox()).y;console.log('first-card-y',width,y);if(process.env.VM_UI_SCREENSHOTS){fs.mkdirSync(process.env.VM_UI_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,'landing-'+width+'.png')})}assert.ok(y<390,'first unit is immediately visible even at '+width);
 assert.equal(await f.locator('header.top').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 207, 63)');
 assert.match(await f.locator('html').evaluate(e=>getComputedStyle(e).colorScheme),/only/);
 assert.match(await page.locator('html').evaluate(e=>getComputedStyle(e).colorScheme),/only/);
 assert.equal(await f.locator('.quicknav [data-nav]').count(),4);
 assert.equal(await f.locator('.bk').count(),10);assert.equal(await f.locator('.bk:disabled').count(),9);assert.equal(await f.locator('.unit').count(),12);
 assert.match(await first.textContent(),/-ag\s*bag、rag/);assert.match(await first.textContent(),/16 字/);
 assert.equal(await first.locator('[data-grp]').count(),6);
 assert.equal(await f.locator('#side [data-m]:not([disabled])').count(),0);
 assert.equal(await page.locator('#original-preview').getAttribute('sandbox'),'allow-scripts');
 const screenshot=async name=>{if(process.env.VM_UI_SCREENSHOTS){fs.mkdirSync(process.env.VM_UI_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VM_UI_SCREENSHOTS,name+'-'+width+'.png'),fullPage:false})}};
 await screenshot('original-books');
 await first.locator('[data-grp="0"]').check();
 assert.match(await f.locator('#side h2').textContent(),/已選 1 課、2 個單字/);
 assert.equal(await f.locator('#side [data-m]:not([disabled])').count(),6);
 await click(f.locator('[data-m="flash"]'));await click(f.getByRole('button',{name:'下一步：看答案'}));assert.match(await f.locator('#bd').textContent(),/bag|rag/);const sprite=f.locator('#bd .unit1-art');const b=await sprite.boundingBox();assert.ok(b.width>100&&b.height>100&&Math.abs(b.width-b.height)<4,JSON.stringify(b));await screenshot('original-card');
 await click(f.getByRole('button',{name:'記住了，下一張'}));await click(f.getByRole('button',{name:'下一步：看答案'}));await click(f.getByRole('button',{name:'記住了，下一張'}));await f.locator('#record-status').waitFor();await click(f.getByRole('button',{name:'回選單'}).last());
 // Select a single word for deterministic first-try and mistake persistence.
 await click(f.locator('#words'));await f.locator('[data-id]:checked').last().uncheck();await click(f.getByRole('button',{name:'完成',exact:true}));assert.match(await f.locator('#side h2').textContent(),/1 個單字/);
 await click(f.locator('[data-m="spell"]'));await f.locator('#inp').fill('bag');await click(f.getByRole('button',{name:'檢查'}));await click(f.getByRole('button',{name:'下一題'}));await f.locator('#record-status').waitFor();await click(f.getByRole('button',{name:'回選單'}).last());
 await click(f.locator('[data-m="tiles"]'));for(const c of 'bag')await click(f.locator('#bg .tile:not([disabled])').filter({hasText:new RegExp('^'+c+'$')}).first());await click(f.getByRole('button',{name:'下一題'}));await f.locator('#record-status').waitFor();await click(f.getByRole('button',{name:'回選單'}).last());
 await click(f.locator('[data-m="choose"]'));await screenshot('original-choose');await click(f.locator('#bd .opt').filter({hasText:/bag/}).first());await click(f.getByRole('button',{name:'下一題'}));await f.locator('#record-status').waitFor();await click(f.getByRole('button',{name:'回選單'}).last());
 await click(f.locator('[data-m="mean"]'));await click(f.locator('#bd .opt').filter({hasText:/包包/}).first());await click(f.getByRole('button',{name:'下一題'}));await f.locator('#record-status').waitFor();await click(f.getByRole('button',{name:'回選單'}).last());
 // Wrong guess then correct word must still count as first-try wrong, save one canonical mistake.
 await click(f.locator('[data-m="guess"]'));await click(f.locator('[data-l="z"]'));for(const c of 'bag')await click(f.locator('[data-l="'+c+'"]'));await click(f.getByRole('button',{name:'下一題'}));await f.locator('#record-status').waitFor();await page.waitForTimeout(200);
 assert.match(await f.locator('#record-status').textContent(),/錯題紀錄已儲存/);
 await click(f.getByRole('button',{name:'回選單'}).last());assert.equal(await f.locator('#home-points').textContent(),score);
 await click(f.locator('[data-nav="today"]'));await page.waitForFunction(()=>location.hash==='#today'&&!document.querySelector('#original-preview'));
 await page.evaluate(()=>location.hash='#home');await f.locator('#side h2').waitFor();assert.match(await f.locator('#side h2').textContent(),/1 個單字/);
 await click(f.locator('[data-nav="assigned"]'));await page.waitForFunction(()=>location.hash==='#assigned'&&!document.querySelector('#original-preview'));
 await page.evaluate(()=>location.hash='#home');await f.locator('#side h2').waitFor();
 await click(f.locator('#more-nav'));await click(f.locator('.dlg [data-nav="history"]'));await page.waitForFunction(()=>location.hash==='#me-points'&&!document.querySelector('#original-preview'));
 await page.evaluate(()=>location.hash='#home');await f.locator('#side h2').waitFor();
 // Different account cannot inherit selections.
 await click(f.locator('#account-menu'));await click(f.locator('#switch-account'));await click(page.locator('[data-login="demo-s2"]'));await f.locator('#side h2').waitFor();assert.match(await f.locator('#side h2').textContent(),/已選 0 課、0 個單字/);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('original UI',width,'passed');await context.close();
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
