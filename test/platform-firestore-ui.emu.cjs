const {pinnedAsset,serveParserFixture}=require('./platform-material-fixtures.cjs');
// Only localhost demo emulators. Browser UI uses real Auth + Firestore adapter and exact fixture rules.
// Credentials are random test-only strings in process memory, never printed or included in artifacts.
const fs=require('node:fs'), path=require('node:path'), http=require('node:http'), crypto=require('node:crypto'), assert=require('node:assert/strict');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing'), {doc,setDoc,getDoc}=require('firebase/firestore');
const {chromium}=require('playwright'), esbuild=require('esbuild');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'), project='demo-bhcs-platform';
const firestore=process.env.FIRESTORE_EMULATOR_HOST, auth=process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!/^(127\.0\.0\.1|localhost):8086$/.test(firestore||'')||!/^(127\.0\.0\.1|localhost):9099$/.test(auth||''))throw Error('Run only with local demo emulators on 8086 and 9099.');
const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const A='UI-甲班',B='UI-乙班',C='UI-丙班',D='UI-丁班';
const coreWords=[['ui-dog','dog','狗'],['ui-log','log','木頭'],['ui-fog','fog','霧'],['ui-pot','pot','鍋'],['ui-hot','hot','熱'],['ui-red','red','紅色'],['ui-bed','bed','床']];
const people=[
 {id:'bhcs61001',name:'合成甲',classes:[A,B],role:'student'},
 {id:'bhcs61002',name:'合成乙',classes:[B],role:'student'},
 {id:'bhcs61003',name:'合成待改密碼',classes:[A],role:'student',mustChangePassword:true},
 {id:'bhcs61004',name:'合成尚未分班',classes:[],role:'student'},
 {id:'bhcst0610',name:'合成老師',assignedClasses:[A],role:'teacher'},
 {id:'bhcs61005',name:'合成獎勵生',classes:[A],role:'student'},
 {id:'bhcs61006',name:'合成班籍生',classes:[A,B],role:'student'},
 {id:'bhcst0611',name:'合成乙班老師',assignedClasses:[B],role:'teacher'},
 {id:'ui-admin',name:'合成主管',role:'admin'},
 {id:'bhcs61007',name:'合成學習生',classes:[C,D],role:'student'},
 {id:'bhcst0612',name:'合成報表老師',assignedClasses:[C],role:'teacher'},
 {id:'bhcs61008',name:'合成指定任務生',classes:[A],role:'student'}
];
async function run(){
 const env=await initializeTestEnvironment({projectId:project,firestore:{rules:fs.readFileSync(path.join(root,'test/fixtures/bhcs-firestore.rules'),'utf8')}});
 let server,browser;
 try{
  for(const p of people){
   p.password=crypto.randomBytes(18).toString('base64url');
   p.email=p.id+(p.role==='student'?'@stu.bhcs.local':'@bhcs.local');
   const r=await fetch('http://'+auth+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:p.email,password:p.password,returnSecureToken:true})});
   const j=await r.json();if(!j.localId)throw Error('Cannot create synthetic Auth account');p.uid=j.localId;
  }
  const {buildBundles}=await import(pathToFileURL(path.join(root,'platform/features/bundles.mjs')).href);
  await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore();
   for(const p of people){
    await setDoc(doc(db,'logins',p.id),{authEmail:p.email,uid:p.uid});
    if(p.role==='student'){
     await setDoc(doc(db,'vm_accounts',p.id),{role:'student',name:p.name,uid:p.uid,authEmail:p.email,classes:p.classes,...(p.mustChangePassword?{mustChangePassword:true}:{})});
     await setDoc(doc(db,'vm_uids',p.uid),{accountId:p.id,role:'student'});
    }else if(p.role==='admin'){
     await setDoc(doc(db,'admins',p.uid),{name:p.name});
    }else{
     await setDoc(doc(db,'teachers',p.uid),{name:p.name,userId:p.id});
     await setDoc(doc(db,'vm_accounts',p.id),{role:'admin',assignedClasses:p.assignedClasses});
    }
   }
   await setDoc(doc(db,'vm_users',people[6].id),{score:111,known:{},sr:{},daily_progress:{},quiz_stats:{},notebook:[],completed_courses:[],achievements:[],joinDate:day});
   await setDoc(doc(db,'vm_rank',people[6].id),{name:'合○生',score:111,classes:[A,B],learned:0,done:0,updatedAt:1});
   for(const id of [A,B,C,D]){
    await setDoc(doc(db,'vm_classes',id),{name:id,level:'國小'});
    await setDoc(doc(db,'vm_class_settings',id),{newWordsPerDay:id===D?2:3,startDate:day});
   }
   const courses=[{id:'uiShared',name:'合成共用空課本',classIds:[A,B],sortOrder:1000,units:[]},{id:'uiA',name:'合成甲課本',classIds:[A],units:[{id:'u1',name:'短母音 a'}]},{id:'uiB',name:'合成乙課本',classIds:[B],units:[{id:'u1',name:'短母音 e'}]},{id:'uiC',name:'合成丙課本',classIds:[C],units:[{id:'u1',name:'短母音 o'}]},{id:'uiD',name:'合成丁課本',classIds:[D],units:[{id:'u1',name:'短母音 e'}]}];
   const words=[{id:'ui-cat',cid:'uiA',unit:'u1',en:'cat',zh:'貓'},{id:'ui-cap',cid:'uiA',unit:'u1',en:'cap',zh:'帽子'},{id:'ui-bat',cid:'uiA',unit:'u1',en:'bat',zh:'蝙蝠'},{id:'ui-pen',cid:'uiB',unit:'u1',en:'pen',zh:'筆'},...coreWords.map(([id,en,zh],i)=>({id,en,zh,cid:i<5?'uiC':'uiD',unit:'u1'}))];
   const bundles=buildBundles({courses,words,ver:1});
   // Tests run after the data layer script in same demo, so combine synthetic bundles without disturbing prior fixture docs.
   for(const [id,d] of Object.entries(bundles))await setDoc(doc(db,'vm_bundles',id),d);
   await setDoc(doc(db,'vm_settings','class_progress_rollout'),{teacherSummariesOnly:true,strictStudentWrites:true,taskMaterialsRequired:true,writeClassWrongIds:true});
   await setDoc(doc(db,'vm_settings','account_counter'),{studentNext:73001});
   await setDoc(doc(db,'vm_grammar_sets','ui-grammar'),{name:'合成文法測驗',count:4});
   for(let i=0;i<4;i++)await setDoc(doc(db,'vm_grammar_questions','ui-grammar-'+i),{setId:'ui-grammar',q:'Synthetic sentence '+(i+1)+' ___ here.',opts:['is','are','am','be'],ans:0,explain:'合成題目',createdAt:i});

  });
  const src=`import {initializeApp} from 'firebase/app';
   import * as firestore from 'firebase/firestore';import * as auth from 'firebase/auth';
   import {createApp} from './platform/app.mjs';import {createFirestoreAdapter} from './platform/data/firestore/index.mjs';
   if(location.hostname!=='127.0.0.1')throw Error('Local demo only');
   const app=initializeApp({projectId:'demo-bhcs-platform',apiKey:'demo-key',authDomain:'localhost'},'platform-ui-demo');
   const db=firestore.getFirestore(app), au=auth.getAuth(app);
   firestore.connectFirestoreEmulator(db,'127.0.0.1',8086);auth.connectAuthEmulator(au,'http://127.0.0.1:9099',{disableWarnings:true});
   const sec=auth.getAuth(initializeApp({projectId:'demo-bhcs-platform',apiKey:'demo-key',authDomain:'localhost'},'platform-ui-secondary'));auth.connectAuthEmulator(sec,'http://127.0.0.1:9099',{disableWarnings:true});
   document.querySelector('footer').textContent='本機 Firebase 模擬器｜全部合成資料，非正式網站';
   document.querySelector('.demo-flag').textContent='本機模擬器';
   const now=()=>Date.now()+(new URLSearchParams(location.search).get('readTomorrow')==='1'?86400000:0);
   const adapter=createFirestoreAdapter({sdk:{firestore,auth},db,auth:au,emulator:true,now,secondaryAuth:sec});
   if(new URLSearchParams(location.search).get('reportFailure')==='1')adapter.listClassReport=async()=>{throw Error('合成完整報表失敗');};
   createApp(window,{adapterKind:'vocabmaster',now,adapterOptions:{firestore:adapter}}).start().catch(()=>{document.getElementById('view').textContent='啟動失敗';});
  `;
  const bundle=(await esbuild.build({stdin:{contents:src,resolveDir:root},bundle:true,write:false,platform:'browser',format:'esm',logLevel:'error',nodePaths:(process.env.NODE_PATH||'').split(path.delimiter).filter(Boolean)})).outputFiles[0].text;
  server=http.createServer((req,res)=>{
   const p=new URL(req.url,'http://127.0.0.1').pathname;
   if(serveParserFixture(req,res,p))return;
   if(p==='/platform/ui-emulator.mjs'){res.setHeader('content-type','text/javascript');return res.end(bundle);}
   if(p==='/platform/index.html'){
    res.setHeader('content-type','text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(root,p),'utf8').replace('./main.mjs','./ui-emulator.mjs'));
   }
   const file=path.resolve(root,'.'+p);
   if(!file.startsWith(root+path.sep)||!/^\/(platform|assets|modules)\//.test(p)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
   const types={'.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
   res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/platform/index.html';
  browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
  for(const width of [390,1280]){
   const context=await browser.newContext({viewport:{width,height:844}}), external=[],errors=[];
   await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    const pinned=pinnedAsset(u,route);if(pinned)return pinned;
    if(u.hostname!=='127.0.0.1'&&u.hostname!=='localhost'){external.push(u.origin);return route.abort();}
    return route.continue();
   });
   await context.addInitScript(()=>{
     window.SpeechSynthesisUtterance=function(t){this.text=t;};
     Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{lang:'en-US'}],cancel(){},speak(u){setTimeout(()=>u.onend?.(),20);}},configurable:true});
   });
   const p=await context.newPage(), q=await context.newPage();
   for(const x of [p,q])x.on('pageerror',e=>errors.push(e.message));
   const wait=async(x,selector)=>{try{await x.locator(selector).waitFor({timeout:15000});}catch(e){throw Error(selector+' '+new URL(x.url()).hash+' '+(await x.locator('#view').innerText().catch(()=>'' )).slice(0,400)+' '+e.message);}};
   const has=async(x,selector,t)=>{await x.locator(selector).filter({hasText:t}).waitFor({timeout:15000});};
   const login=async(x,person,password=person.password)=>{await wait(x,'#firebase-login-form');await x.fill('#firebase-id',person.id);await x.fill('#firebase-password',password);await x.click('#firebase-submit');};
   const logout=async x=>{await x.locator('#who').click();await wait(x,'#firebase-logout');await x.click('#firebase-logout');await wait(x,'#firebase-login-form');};
   await p.goto(url+'#login');await q.goto(url+'#login');await wait(p,'#firebase-login-form');await wait(q,'#firebase-login-form');
   if(process.env.GRAMMAR_ONLY==='1'){await require('./platform-grammar-admin-ui.cjs')({p,q,url,wait,has,login,logout,teacher:people[4],student:people[11],env,width,day});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();continue;}
   if(process.env.DAILY_SELECTION_ONLY==='1'){await require('./platform-daily-selection-ui.cjs')({p,q,url,wait,has,login,logout,person:people[11],A,B,env,width,day});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();continue;}
   if(process.env.MATERIAL_ONLY==='1'){await require('./platform-material-ui.cjs')({p,q,url,wait,has,login,logout,people,A,B,env,width,administrator:people[8]});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();continue;}
   // Repeated navigation while signed out must not replace a filled form.
   await p.fill('#firebase-id',people[0].id);await p.fill('#firebase-password','synthetic-form-probe');
   const form=await p.locator('#firebase-login-form').elementHandle();
   await p.evaluate(async()=>{location.hash='#home';await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));location.hash='#login';await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
   await wait(p,'#firebase-login-form');
   assert.equal(await form.evaluate(el=>el.isConnected),true);
   assert.equal(await p.locator('#firebase-id').inputValue(),people[0].id);
   assert.equal(await p.locator('#firebase-password').inputValue(),'synthetic-form-probe');
   await login(p,people[0],'not-the-password');await has(p,'#login-issue','帳號或密碼錯誤');
   await login(p,people[0]);await has(p,'#who','合成甲');await has(q,'#who','合成甲');await has(p,'#who',A);await has(q,'#who',A);
   await p.locator('[data-class="'+B+'"]').click();await has(p,'#who',B);await has(q,'#who',A);
   await p.reload();await has(p,'#who',B);await has(q,'#who',A);
   await p.evaluate(()=>location.hash='#staff');await wait(p,'#staff-refused');
   await logout(q);await wait(p,'#firebase-login-form');assert.equal(await p.locator('#home-points').count(),0);
   await login(q,people[1]);await has(p,'#who','合成乙');await has(q,'#who','合成乙');assert.equal(await p.locator('[data-class="'+A+'"]').count(),0);
   await logout(p);await wait(q,'#firebase-login-form');
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'vm_accounts',people[2].id),{mustChangePassword:true},{merge:true});});
   await login(p,people[2]);await has(p,'#login-issue','首次密碼變更');assert.equal(await p.locator('#home-points').count(),0);
   await wait(q,'#change-password-form');await p.reload();await wait(p,'#change-password-form');
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();if(width===390)assert.ok(!(await getDoc(doc(db,'vm_users',people[2].id))).exists(),'forced change must not initialize progress');});
   const newPassword=crypto.randomBytes(18).toString('base64url');
   const change=async(current,next,confirm=next)=>{await p.fill('#current-password',current);await p.fill('#new-password',next);await p.fill('#confirm-password',confirm);await p.click('#change-password-submit');};
   await change(people[2].password,newPassword,'mismatch-password');await has(p,'#password-issue','不一致');
   await change('wrong-current-password',newPassword);await has(p,'#login-issue','無法確認目前密碼');assert.equal(await p.locator('#home-points').count(),0);
   await change(people[2].password,newPassword);await has(p,'#who','合成待改密碼');await has(p,'#home-points','0');
   const prevPassword=people[2].password;people[2].password=newPassword;
   await q.reload();await has(q,'#who','合成待改密碼');assert.equal(await q.locator('#change-password-form').count(),0);
   await logout(p);await wait(q,'#firebase-login-form');
   await login(p,people[2],prevPassword);await has(p,'#login-issue','帳號或密碼錯誤');
   await login(p,people[2]);await has(p,'#who','合成待改密碼');await logout(p);
   console.log('  ok first password change, mismatch/wrong current, refresh, previous password rejected @ '+width);
   await wait(q,'#firebase-login-form');await login(q,people[3]);await has(q,'#login-issue','尚未指派班級');assert.equal(await q.locator('#home-points').count(),0);await q.click('#firebase-logout');
   await wait(p,'#firebase-login-form');await login(p,people[4]);await has(p,'#who','合成老師');await has(q,'#who','合成老師');
   // Actual course-order UI, two tabs, current vs pending, next Taiwan day.
   await require('./platform-course-order-ui.cjs')({p,q,url,wait,has,login,logout,people,A,B});
   // Same class settings opened twice: only the current revision may save.
   const tomorrow=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10), requested=width===390?1:2;
   const snapshot=async()=>{let value;await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();value={a:(await getDoc(doc(db,'vm_class_settings',A))).data(),b:(await getDoc(doc(db,'vm_class_settings',B))).data(),daily:(await getDoc(doc(db,'vm_daily_plan',A+'_'+day))).data(),user:(await getDoc(doc(db,'vm_users',people[0].id))).data()};});return value;};
   const beforePlan=await snapshot();
   await wait(p,'#staff-settings-link');await p.click('#staff-settings-link');await wait(p,'#cs-save');
   await q.evaluate(()=>location.hash='#staff-settings');await wait(q,'#cs-save');
   assert.equal(await p.locator('[data-staff-class="'+B+'"]').count(),0);
   await has(p,'#class-settings-active','新字上限 3 字');
   await p.fill('#cs-new','31');await p.click('#cs-save');await has(p,'#cs-msg','1～30');
   await p.fill('#cs-new',String(requested));await p.selectOption('#cs-total','30');await p.selectOption('#cs-grad','strict');await p.selectOption('#cs-spots','2');await p.selectOption('#cs-quiz','10');
   await p.click('#cs-save');await has(p,'#class-settings-pending',tomorrow);
   await p.waitForFunction(n=>document.querySelector('#cs-new')?.value===String(n)&&!document.querySelector('#cs-save')?.disabled,requested);
   await has(p,'#class-settings-active','新字上限 3 字');
   await q.fill('#cs-new','3');await q.click('#cs-save');await has(q,'#cs-msg','重新讀取');
   await p.reload();await has(p,'#class-settings-pending',tomorrow);assert.equal(await p.locator('#cs-new').inputValue(),String(requested));
   const afterPlan=await snapshot();
   assert.equal(afterPlan.a.platformPlan.revision,(beforePlan.a.platformPlan?.revision||0)+1);
   assert.equal(afterPlan.a.platformPlan.pending.effectiveDate,tomorrow);
   assert.equal(afterPlan.a.platformPlan.pending.settings.newWordsPerDay,requested);
   assert.equal(afterPlan.a.newWordsPerDay,3);
   assert.deepEqual(afterPlan.b,beforePlan.b);assert.deepEqual(afterPlan.daily,beforePlan.daily);assert.deepEqual(afterPlan.user,beforePlan.user);
   await logout(p);await login(q,people[0]);await has(q,'#who',A);
   await q.evaluate(()=>location.hash='#today');await has(q,'#today-card','新字 3');
   // Read only using a test fixture clock offset; real emulator request.time is unchanged.
   await q.goto(url+'?readTomorrow=1#today');await has(q,'#today-card','新字 '+requested);
   await has(q,'#today-card','每日上限 30');
   await q.goto(url+'#today');await has(q,'#today-card','新字 3');
   await q.evaluate(()=>location.hash='#staff-settings');await wait(q,'#staff-refused');
   await logout(q);await login(p,people[4]);await has(p,'#who','合成老師');await has(q,'#who','合成老師');
   await wait(p,'#staff-settings-link');await wait(q,'#staff-settings-link');
   console.log('  ok real class plan UI: invalid, stale, next Taipei-day effective, other class and existing history untouched @ '+width);
   await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');assert.equal(await p.locator('[data-acc="'+people[1].id+'"]').count(),0);assert.ok(await p.locator('[data-acc="'+people[0].id+'"]').count());
   await p.locator('#tools-btn').click();assert.equal(await p.locator('#reset').count(),0);assert.equal(await p.locator('#teacher-mode').count(),0);
   await p.locator('#tools-close').click();
   await q.evaluate(()=>location.hash='#staff-accounts');await wait(q,'#acc-list');
   await q.locator('[data-classes="'+people[0].id+'"]').click();await wait(q,'.modal-back');
   await logout(p);await wait(q,'#firebase-login-form');assert.equal(await q.locator('.modal-back').count(),0,'old account dialog closed');
   // Actual teacher assignment, student answers, correction and report through the SDK.
   await login(p,people[4]);await has(p,"#who","合成老師");
   await wait(p,'#staff-assign-link');await p.click('#staff-assign-link');await wait(p,'#assign-form');
   assert.equal(await p.locator('#assign-unit option').count(),1);
   assert.equal(await p.locator('#assign-unit option').first().textContent(),'合成甲課本・短母音 a');
   await p.selectOption('#assign-audience',people[0].id);
   await p.locator('[data-activity="unit-listen"]').uncheck();
   await p.locator('[data-activity="unit-blocks"]').uncheck();
   await p.fill('[data-count-for="unit-meaning"]','2');
   const oldRuns=await p.locator('#assign-runs option').evaluateAll(xs=>xs.map(x=>x.value));
   await p.click('#assign-submit');
   await p.waitForFunction(old=>Array.from(document.querySelectorAll('#assign-runs option')).some(o=>!old.includes(o.value)),oldRuns,{timeout:20000});
   const rid=await p.locator('#assign-runs option').evaluateAll((xs,old)=>xs.find(x=>!old.includes(x.value)).value,oldRuns);
   await p.selectOption('#assign-runs',rid);await p.click('#assign-report');
   await has(p,'#assign-report-out','尚未開始');
   await logout(p);await wait(q,'#firebase-login-form');
   await login(q,people[1]);await has(q,'#who',B);
   await q.evaluate(id=>location.hash='#assigned-'+id,rid);await has(q,'#view','這個任務不在目前班級');
   assert.equal(await q.locator('#assigned-start').count(),0);
   await logout(q);await login(p,people[0]);await has(p,'#who','合成甲');
   if(!(await p.locator('#who').textContent()).includes(A)){await p.locator('[data-class="'+A+'"]').click();await has(p,'#who',A);}
   let score;await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();score=(await getDoc(doc(db,'vm_users',people[0].id))).data()?.score||0;});
   await wait(p,'#assigned-go');await p.click('#assigned-go');
   await p.locator('a[href="#assigned-'+rid+'"]').click();await wait(p,'#assigned-start');
   assert.equal(await p.locator('.pilot-word').count(),3);
   await p.click('#assigned-start');await wait(p,'.qbox .opts');
   // First word wrong, second right; refresh between questions must retain first answer.
   const first=await p.locator('.qbox .prompt').textContent();
   const ids={cat:'ui-cat',cap:'ui-cap',bat:'ui-bat'};
   assert.ok(ids[first]);
   await p.locator('.qbox .opt:not([data-v="'+ids[first]+'"])').first().click();
   await wait(p,'#g-next');await p.reload();await wait(p,'#assigned-start');
   await has(p,'#assigned-resume','1 / 2');await p.click('#assigned-start');await wait(p,'.qbox .opts');
   const second=await p.locator('.qbox .prompt').textContent();assert.notEqual(second,first);
   await p.locator('.qbox .opt[data-v="'+ids[second]+'"]').click();await p.click('#g-next');
   await has(p,'#assigned-result','待訂正');await has(p,'#assigned-result','50%');
   await p.click('#assigned-correct');await p.fill('#assigned-correct-input',first);await p.click('#assigned-correct-submit');
   await has(p,'#assigned-result','未達標');await has(p,'#assigned-result','50%');
   await p.reload();await has(p,'#assigned-result','50%');assert.equal(await p.locator('#assigned-start').count(),0);
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(), progress=(await getDoc(doc(db,'vm_task_progress',rid+'_'+people[0].id))).data();
    assert.equal(progress.firstTryRate,50);assert.equal(progress.fullyDone,true);assert.deepEqual(progress.wrongIds,[ids[first]]);assert.deepEqual(progress.corrected,[ids[first]]);
    assert.equal((await getDoc(doc(db,'vm_users',people[0].id))).data()?.score||0,score);
   });
   await logout(p);await login(q,people[4]);await has(q,'#who','合成老師');
   await q.evaluate(()=>location.hash='#staff-assign');await wait(q,'#assign-runs');await q.selectOption('#assign-runs',rid);await q.click('#assign-report');
   await has(q,'#assign-report-out','首次答對 50%');await has(q,'#assign-report-out','訂正 1/1');
   await has(q,'#assign-report-out','未達標');assert.equal(await q.locator('[data-result-student]').count(),1);
   // The same unit is a single reward qualification per student/class. Use a
   // different synthetic student for the second viewport, not a data reset.
   const learner=width===390?people[0]:people[5];
   const lesson=await (await import(pathToFileURL(path.join(root,'platform/features/contract/lesson-identity.mjs')).href)).unitLessonId('uiA','u1');
   const ledgerId=learner.id+'_'+A+'_'+lesson+'_unit-complete';
   const flag=async enabled=>env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'vm_settings','class_progress_rollout'),{rewardConfirm:enabled},{merge:true});});
   await flag(false);
   await q.evaluate(()=>location.hash='#staff-rewards');await wait(q,'#reward-setting-form');
   await q.check('#reward-enabled');await q.fill('#reward-cap','30');await q.fill('#reward-points','30');await q.fill('#reward-rate','100');await q.click('#reward-save');await has(q,'#reward-version','設定版本');
   await logout(q);await login(p,learner);await has(p,'#who',learner.name);
   if(!(await p.locator('#who').textContent()).includes(A)){await p.locator('[data-class="'+A+'"]').click();await has(p,'#who',A);}
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
     await setDoc(doc(db,'vm_users',learner.id),{score:200},{merge:true});
     await setDoc(doc(db,'vm_rank',learner.id),{name:'合○生',score:200,classes:learner.classes,learned:0,done:0,updatedAt:1});
   });
   await p.reload();await has(p,'#home-points','200');await p.click('#home-practice');
   await p.locator('[data-pilot-unit="'+lesson+'"]').click();
   await p.locator('a[href="#assigned-practice-'+lesson+'-unit-meaning"]').click();
   const completePractice=async()=>{
     await wait(p,'#assigned-start');await p.click('#assigned-start');
     for(let j=0;j<3;j++){await wait(p,'.qbox .opts');const word=await p.locator('.qbox .prompt').textContent();await p.locator('.qbox .opt[data-v="'+ids[word]+'"]').click();await p.click('#g-next');}
     await has(p,'#practice-result','100%');await wait(p,'#practice-claim');await p.click('#practice-claim');await has(p,'#practice-reward-status','等待老師確認');
   };
   await completePractice();
   const inspectReward=async(status,total)=>{
     await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
       const entry=(await getDoc(doc(db,'vm_reward_ledger',ledgerId))).data();
       assert.equal(entry.status,status);assert.equal(entry.amount,30);
       const overview=(await getDoc(doc(db,'vm_reward_totals',learner.id))).data();
       const classTotal=(await getDoc(doc(db,'vm_reward_totals',learner.id+'_'+A))).data();
       assert.equal(overview?.total||0,total);assert.equal(classTotal?.total||0,total);
       assert.equal((await getDoc(doc(db,'vm_users',learner.id))).data().score,200);
       const rank=(await getDoc(doc(db,'vm_rank',learner.id))).data();
       assert.equal(rank.score,200);assert.equal(rank.rewardTotal||0,total);assert.equal(rank.totalPoints||rank.score,200+total);
     });
   };
   await inspectReward('pending',0);
   await p.reload();await has(p,'#practice-reward-status','等待老師確認');assert.equal(await p.locator('#practice-claim').count(),0);
   await logout(p);await login(q,people[4]);await has(q,'#who','合成老師');await q.evaluate(()=>location.hash='#staff-rewards');await wait(q,'#reward-review');
   const entry=q.locator('[data-ledger-id="'+ledgerId+'"]');
   assert.equal(await entry.locator('[data-confirm-reward]').isDisabled(),true);
   await entry.locator('textarea').fill('請再練習一次');await entry.locator('[data-reject-reward]').click();
   await entry.filter({hasText:'已駁回'}).waitFor();await inspectReward('rejected',0);
   await logout(q);await login(p,learner);await has(p,'#who',learner.name);
   await p.evaluate(key=>location.hash='#assigned-practice-'+key+'-unit-meaning',lesson);
   await has(p,'#practice-reward-status','這一輪證據已被駁回');await p.click('#practice-again');await completePractice();await inspectReward('pending',0);
   await logout(p);await login(q,people[4]);await has(q,'#who','合成老師');await q.evaluate(()=>location.hash='#staff-rewards');await wait(q,'#reward-review');
   assert.equal(await entry.locator('[data-confirm-reward]').isDisabled(),true);
   await flag(true);await q.reload();await entry.locator('[data-confirm-reward]:enabled').waitFor();await entry.locator('[data-confirm-reward]').click();
   await entry.filter({hasText:'已確認'}).waitFor();await inspectReward('confirmed',30);
   await q.reload();await entry.filter({hasText:'已確認'}).waitFor();assert.equal(await entry.locator('[data-confirm-reward]').count(),0);
   await logout(q);await login(p,learner);await has(p,'#who',learner.name);await has(p,'#home-points','230');
   await p.evaluate(key=>location.hash='#assigned-practice-'+key+'-unit-meaning',lesson);await has(p,'#practice-reward-status','不會再重複發放');
   await inspectReward('confirmed',30);await flag(false);
   await logout(p);await wait(q,'#firebase-login-form');
   console.log('  ok real reward setup, 200 → pending 200, flag off, reject, resubmit, approve 230, reload no duplicate @ '+width);
   console.log('  ok real teacher assignment / student resume, 50%, correction, no points, other class denied, teacher result @ '+width);
   // Verify actual existing-account management and route-safe modal save.
   const moved=people[6], otherTeacher=people[7], administrator=people[8];
   const clickRoster=async(x,selector)=>{const b=x.locator(selector);await b.evaluate(el=>el.scrollIntoView({block:'center'}));await b.click();};
   let oldUser,oldTeacher;
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();oldUser=(await getDoc(doc(db,'vm_users',moved.id))).data();oldTeacher=(await getDoc(doc(db,'teachers',otherTeacher.uid))).data();});
   const inspectClass=async classes=>env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),a=(await getDoc(doc(db,'vm_accounts',moved.id))).data(),r=(await getDoc(doc(db,'vm_rank',moved.id))).data();
    assert.deepEqual(a.classes.slice().sort(),classes.slice().sort());assert.deepEqual(r.classes.slice().sort(),classes.slice().sort());assert.equal(r.score,111);assert.deepEqual((await getDoc(doc(db,'vm_users',moved.id))).data(),oldUser);
   });
   await login(p,people[4]);await has(p,'#who','合成老師');await has(q,'#who','合成老師');await wait(p,'#staff-settings-link');await wait(q,'#staff-settings-link');
   await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');assert.equal(await p.locator('#acc-create').isDisabled(),false);
   await q.evaluate(()=>location.hash='#staff-accounts');await wait(q,'#acc-list');
   await clickRoster(p,'[data-classes="'+moved.id+'"]');await wait(p,'#pc-list');
   assert.equal(await p.locator('[data-pc]').count(),1);assert.equal(await p.locator('[data-pc][value="'+B+'"]').count(),0);
   await p.evaluate(()=>location.hash='#staff');await wait(p,'#staff-settings-link');assert.equal(await p.locator('.modal-back').count(),0);
   await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');
   await clickRoster(p,'[data-classes="'+moved.id+'"]');await clickRoster(q,'[data-classes="'+moved.id+'"]');
   await p.uncheck('[data-pc][value="'+A+'"]');await p.click('#pc-ok');
   await p.locator('[data-acc="'+moved.id+'"]').waitFor({state:'detached'});await inspectClass([B]);
   await q.click('#pc-ok');await q.locator('#pc-msg').filter({hasText:/./}).waitFor();await inspectClass([B]);
   await logout(p);await login(q,moved);await has(q,'#who',B);assert.equal(await q.locator('[data-class="'+A+'"]').count(),0);
   await logout(q);await login(p,administrator);await has(p,'#who','主管');await wait(p,'#staff-settings-link');await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');
   assert.equal(await p.locator('#acc-staff-create').count(),0);await clickRoster(p,'[data-classes="'+moved.id+'"]');await p.check('[data-pc][value="'+A+'"]');await p.click('#pc-ok');await p.locator('.modal-back').waitFor({state:'detached'});await has(p,'[data-acc="'+moved.id+'"]',A);await inspectClass([A,B]);
   await clickRoster(p,'[data-rename="'+moved.id+'"]');await p.fill('#rn-v','合成改名'+width);await p.click('#rn-ok');await has(p,'[data-acc="'+moved.id+'"]','合成改名'+width);
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),a=(await getDoc(doc(db,'vm_accounts',moved.id))).data(),r=(await getDoc(doc(db,'vm_rank',moved.id))).data();assert.equal(a.name,'合成改名'+width);assert.equal(r.name,'合○'+String(width).at(-1));});
   await clickRoster(p,'[data-staff-classes="'+otherTeacher.id+'"]');await p.check('[data-pc][value="'+A+'"]');await p.click('#pc-ok');await p.locator('.modal-back').waitFor({state:'detached'});await has(p,'[data-staff-acc="'+otherTeacher.id+'"]',A);
   await clickRoster(p,'[data-staff-rename="'+otherTeacher.id+'"]');await p.fill('#rn-v','英文老師'+width);await p.click('#rn-ok');await has(p,'[data-staff-acc="'+otherTeacher.id+'"]','英文老師'+width);
   await logout(p);await login(q,otherTeacher);await has(q,'#who','英文老師'+width);await wait(q,'[data-staff-class="'+A+'"]');
   await logout(q);await login(p,administrator);await has(p,'#who','主管');await wait(p,'#staff-settings-link');await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-staff-list');
   await clickRoster(p,'[data-staff-classes="'+otherTeacher.id+'"]');await p.uncheck('[data-pc][value="'+A+'"]');await p.click('#pc-ok');await p.locator('.modal-back').waitFor({state:'detached'});
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),a=(await getDoc(doc(db,'vm_accounts',otherTeacher.id))).data();assert.deepEqual(a.assignedClasses,[B]);assert.deepEqual((await getDoc(doc(db,'teachers',otherTeacher.uid))).data(),oldTeacher);});
   await logout(p);await login(q,otherTeacher);await has(q,'#who',B);await wait(q,'#staff-settings-link');assert.equal(await q.locator('[data-staff-class="'+A+'"]').count(),0);
   await logout(q);await wait(p,'#firebase-login-form');
   console.log('  ok real roster UI: scoped remove retains other class, stale modal denied, supervisor restores/renames, teacher assignment and revoke, shared identity preserved @ '+width);
   // Only supervisor can reset, and the stable student's learning/rank stay.
   await login(p,people[4]);await has(p,'#who','合成老師');await wait(p,'#staff-settings-link');
   await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');assert.equal(await p.locator('[data-reset-password]').count(),0);
   await logout(p);await login(p,administrator);await has(p,'#who','主管');await wait(p,'#staff-settings-link');
   await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');
   const resetPerson=people[6],resetOld=resetPerson.password,newPwd=crypto.randomBytes(18).toString('base64url');
   let resetBefore;await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();resetBefore={account:(await getDoc(doc(db,'vm_accounts',resetPerson.id))).data(),user:(await getDoc(doc(db,'vm_users',resetPerson.id))).data(),rank:(await getDoc(doc(db,'vm_rank',resetPerson.id))).data()};});
   await clickRoster(p,'[data-reset-password="'+resetPerson.id+'"]');await wait(p,'#reset-password-form');
   await p.fill('#reset-password',newPwd);await p.fill('#reset-confirm','different-test-password');await p.click('#reset-submit');await has(p,'#reset-message','不一致');
   await p.fill('#reset-confirm',newPwd);await p.uncheck('#reset-force');await p.click('#reset-submit');await p.locator('#reset-password-form').waitFor({state:'detached'});
   await has(p,'#who','主管');
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),acct=(await getDoc(doc(db,'vm_accounts',resetPerson.id))).data(),l=(await getDoc(doc(db,'logins',resetPerson.id))).data();
     assert.notEqual(acct.uid,resetBefore.account.uid);assert.equal(acct.uid,l.uid);assert.deepEqual(acct.classes,resetBefore.account.classes);
     assert.ok(!(await getDoc(doc(db,'vm_uids',resetBefore.account.uid))).exists());
     assert.deepEqual((await getDoc(doc(db,'vm_users',resetPerson.id))).data(),resetBefore.user);
     assert.deepEqual((await getDoc(doc(db,'vm_rank',resetPerson.id))).data(),resetBefore.rank);
   });
   resetPerson.password=newPwd;
   await logout(p);await login(q,resetPerson,resetOld);await has(q,'#login-issue','帳號或密碼錯誤');
   await login(q,resetPerson);await has(q,'#who',resetBefore.account.name);await has(q,'#home-points','111');await logout(q);await wait(p,'#firebase-login-form');
   console.log('  ok supervisor password reset UI, old password rejected, unchanged points and class @ '+width);
   // Local emulator UI: create a genuine Auth user, three linked Firestore
   // documents and a new login without changing the teacher's active identity.
   await login(p,people[4]);await has(p,'#who','合成老師');await wait(p,'#staff-settings-link');
   await p.evaluate(()=>location.hash='#staff-accounts');await wait(p,'#acc-list');
   const pwd=crypto.randomBytes(18).toString('base64url'),newName='合成UI新增'+width;
   await p.fill('#acc-names',newName);await p.selectOption('#acc-class',A);await p.click('#acc-create');
   await wait(p,'#roster-password');await p.fill('#roster-password',pwd);await p.uncheck('#roster-force');await p.click('#roster-review-save');
   await has(p,'#roster-created-result','已新增 1 位');const newId=await p.locator('[data-provision-id]').getAttribute('data-provision-id');assert.match(newId,/^bhcs7300[12]$/);await has(p,'#who','合成老師');
   assert.equal(await p.locator('#roster-password').count(),0);
   await p.click('#roster-created-close');await has(p,'[data-acc="'+newId+'"]',newName);
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore(),a=(await getDoc(doc(db,'vm_accounts',newId))).data(),l=(await getDoc(doc(db,'logins',newId))).data(),u=(await getDoc(doc(db,'vm_uids',l.uid))).data();
     assert.equal(a.name,newName);assert.deepEqual(a.classes,[A]);assert.equal(a.uid,l.uid);assert.equal(a.authEmail,l.authEmail);assert.deepEqual(u,{accountId:newId,role:'student'});assert.ok(!('password'in a)&&!('password'in l)&&!('password'in u));
   });
   await logout(p);await login(q,{id:newId,password:pwd});await has(q,'#who',newName);await has(q,'#home-points','0');
   await logout(q);await wait(p,'#firebase-login-form');
   console.log('  ok real student provisioning UI, secondary Auth keeps teacher, new student 0 points @ '+width);
   {
   // Core legacy study flows using the real SDK, not only synthetic adapters.
   // This learner's isolated fixture is reset for each viewport; unrelated students untouched.
   const learner=people[9], readCore=async()=>{let value;await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();value={u:(await getDoc(doc(db,'vm_users',learner.id))).data(),r:(await getDoc(doc(db,'vm_rank',learner.id))).data(),c:(await getDoc(doc(db,'vm_class_progress',C,'days',day,'students',learner.id))).data(),d:(await getDoc(doc(db,'vm_class_progress',D,'days',day,'students',learner.id))).data()};});return value;};
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'vm_users',learner.id),{score:200,known:{},sr:{},daily_progress:{},quiz_stats:{},notebook:[],completed_courses:[],achievements:[],joinDate:day});
     await setDoc(doc(db,'vm_rank',learner.id),{name:'合○生',score:200,classes:[C,D],learned:0,done:0,updatedAt:1});});
   await login(p,learner);await has(p,'#who',learner.name);await has(q,'#who',learner.name);await has(p,'#home-points','200');
   await q.locator('[data-class="'+D+'"]').click();await has(q,'#who',D);await has(p,'#who',C);
   const stored=(x,key)=>x.evaluate(k=>JSON.parse(localStorage.getItem('firebase.'+k)||'null'),key);
   const taskKey=cid=>'bhcsPlatform.v1.task.'+learner.id+'.'+cid+'.'+day;
   const wordMap=new Map(coreWords.map(([id,en])=>[id,en]));
   const answer=async(x,wid,correct=true)=>{
     if(await x.locator('#q .opt').count())await x.locator(correct?'#q .opt[data-v="'+wid+'"]':'#q .opt:not([data-v="'+wid+'"])').first().click();
     else if(await x.locator('#q #ty').count()){await x.fill('#q #ty',correct?wordMap.get(wid):'wrong');await x.click('#ty-ok');}
     else {
       assert.ok(correct,'test wrong answer uses MC or whole spelling');await x.click('#q [data-speak]');
       for(let left=wordMap.get(wid);left.length;){
         const i=await x.evaluate(rest=>[...document.querySelectorAll('#sb-pool .sb-chip')].findIndex(b=>rest.toLowerCase().startsWith(b.textContent.toLowerCase())),left);
         assert.ok(i>=0);const part=await x.locator('#sb-pool .sb-chip').nth(i).innerText();await x.locator('#sb-pool .sb-chip').nth(i).click();left=left.slice(part.length);
       }await x.click('#sb-ok');
     }
     await wait(x,'#g-next');
   };
   const startDaily=async(x,cid)=>{await x.click('#home-go');await wait(x,'#today-card');await x.click('#go');await wait(x,'#know');
     for(let i=0;i<5&&await x.locator('#know').count();i++)await x.click('#know');
     await wait(x,'#q .opt:first-of-type');assert.equal((await stored(x,taskKey(cid))).stage,'quiz');
   };
   await startDaily(p,C);await startDaily(q,D);
   let ps=await stored(p,taskKey(C)),qs=await stored(q,taskKey(D));assert.equal(ps.quiz.length,3);assert.equal(qs.quiz.length,2);
   const wrong=ps.quiz[0][0];await answer(p,wrong,false);await p.click('#g-next');
   await p.reload();await wait(p,'#today-card');await has(p,'#resume-note','測驗');await p.click('#go');await wait(p,'#q .opt:first-of-type');
   ps=await stored(p,taskKey(C));assert.equal(ps.ans.length,1);
   while(ps.ans.length<ps.quiz.length){await answer(p,ps.quiz[ps.ans.length][0]);await p.click('#g-next');ps=await stored(p,taskKey(C));}
   await wait(p,'#fix-card');await p.click('#go');await answer(p,wrong); // first-attempt miss stays recorded
   await answer(q,qs.quiz[0][0]);await q.click('#g-next');qs=await stored(q,taskKey(D));await answer(q,qs.quiz[1][0]);
   // Submit both classes from independent tabs simultaneously.
   await Promise.all([p.click('#g-next'),q.click('#g-next')]);
   await has(p,'#r-first','2 / 3');await has(q,'#r-first','2 / 2');await has(p,'#r-gain','+20');await has(q,'#r-gain','+20');
   let result=await readCore();assert.equal(result.u.score,240);assert.equal(result.r.score,240);
   assert.deepEqual(result.u.daily_progress[C+'_'+day].wrongWords,[wrong]);assert.equal(result.c.accuracy,67);assert.equal(result.d.accuracy,100);
   assert.equal(result.c.status,'completed');assert.equal(result.d.status,'completed');assert.deepEqual(result.c.wrongIds,[wrong]);
   await p.reload();await q.reload();await wait(p,'#today-result');await wait(q,'#today-result');assert.equal((await readCore()).u.score,240);
   await p.evaluate(()=>location.hash='#home');await has(p,'#home-points','240');
   await p.evaluate(()=>location.hash='#me-rank-class');await has(p,'#rank-list','240');
   console.log('  ok real student daily study, wrong/resume/correction, two classes concurrent +40, summaries/rank @ '+width);
   await p.evaluate(()=>location.hash='#course-quiz');await wait(p,'#fq-card');
   const quizKey='bhcsPlatform.v1.quiz.'+learner.id+'.'+C;
   for(let round=0;round<3;round++){
     await p.selectOption('#fq-count','5');await p.click('#fq-start');await wait(p,'#q .opt:first-of-type');
     for(let i=0;i<5;i++){const st=await stored(p,quizKey);await answer(p,st.qs[i][0]);if(round<2)await wait(p,'#fq-status b');else await has(p,'#fq-status','已經滿了');await p.click('#g-next');}
     await has(p,'#fq-gain',round<2?'+50':'+0');
     if(round<2){await p.click('#fq-again');await wait(p,'#fq-card');}
   }
   result=await readCore();assert.equal(result.u.score,340);assert.equal(result.r.score,340);
   await p.reload();await wait(p,'#fq-result');assert.equal((await readCore()).u.score,340);
   console.log('  ok real free quiz daily cap 100, no reload duplicate @ '+width);
   await p.evaluate(()=>location.hash='#course-grammar');await wait(p,'#gr-sets');
   for(let round=0;round<2;round++){
     await p.click('[data-gstart="ui-grammar"]');
     for(let i=0;i<4;i++){await p.click('[data-gopt="0"]');await p.click('#g-next');}
     await has(p,'#gr-gain',round===0?'+20':'+0');
     if(round===0){await p.click('#gr-back');await wait(p,'#gr-sets');}
   }
   result=await readCore();assert.equal(result.u.score,360);assert.equal(result.r.score,360);
   await p.reload();await wait(p,'#gr-result');assert.equal((await readCore()).u.score,360);
   console.log('  ok real grammar score once and reload @ '+width);
   // Simulate passage of time for two remaining words using only this test fixture.
   const previous=result.u.daily_progress,yesterday=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
   await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();const known={...result.u.known},sr={...result.u.sr};
     for(const [id] of coreWords.slice(0,5))known[id]=true;
     for(const id of ['ui-pot','ui-hot'])sr[C+'_'+id]={level:1,nextDate:yesterday,grad:false};
     await setDoc(doc(db,'vm_users',learner.id),{known,sr},{merge:true});
   });
   await p.reload();await has(p,'#who',learner.name);await p.evaluate(()=>location.hash='#today-overdue');await wait(p,'#od-go');
   await p.click('#od-go');await wait(p,'#know');for(let i=0;i<4&&await p.locator('#know').count();i++)await p.click('#know');
   await wait(p,'#q');const odKey='bhcsPlatform.v1.overdue.'+learner.id+'.'+C+'.'+day;
   let od=await stored(p,odKey);assert.equal(od.quiz.length,2);
   await answer(p,od.quiz[0][0]);await p.click('#g-next');
   await p.reload();await wait(p,'#od-resume');await p.click('#od-go');od=await stored(p,odKey);assert.equal(od.ans.length,1);
   await answer(p,od.quiz[1][0]);await p.click('#g-next');await has(p,'#od-gain','+20');
   result=await readCore();assert.equal(result.u.score,380);assert.equal(result.r.score,380);assert.deepEqual(result.u.daily_progress,previous);
   await p.reload();await has(p,'#od-gain','+20');assert.equal((await readCore()).u.score,380);
   console.log('  ok real overdue review, resume, +20, no daily rewrite or duplicate @ '+width);
   await logout(p);await wait(q,'#firebase-login-form');
   const reportTeacher=people[10];
   await login(p,reportTeacher);await has(p,'#who',reportTeacher.name);await wait(p,'#staff-settings-link');
   await p.evaluate(()=>location.hash='#staff-reports');await has(p,'#report-table','67%');
   assert.equal(await p.locator('#report-admin').count(),0);
   assert.equal(await p.locator('[data-staff-class="'+D+'"]').count(),0);
   await p.click('[data-rdays="7"]');await has(p,'#report-class','近 7 天');
   const getCsv=async(x,button)=>{
     await x.locator(button).evaluate(el=>el.scrollIntoView({block:'center'}));const event=x.waitForEvent('download');await x.click(button);const d=await event,stream=await d.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
     return {name:d.suggestedFilename(),text:Buffer.concat(chunks).toString('utf8')};
   };
   const tcsv=await getCsv(p,'#report-csv');assert.ok(tcsv.name.includes(C));assert.match(tcsv.text,/^\uFEFF"學號"/);assert.ok(tcsv.text.includes('67%')&&tcsv.text.includes(learner.id)&&!tcsv.text.includes(D));
   await p.locator('[data-rstudent="'+learner.id+'"]').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('[data-rstudent="'+learner.id+'"]');await has(p,'#rs-points-note','僅主管');assert.equal(await p.locator('#rs-points-empty').count(),0);
   await has(p,'#rs-score','380');await has(p,'#rs-daily-wrong',wordMap.get(wrong));await logout(p);await wait(q,'#firebase-login-form');
   await login(p,administrator);await has(p,'#who','主管');await wait(p,'#staff-settings-link');
   await p.locator('[data-staff-class="'+C+'"]').click();await has(p,'#staff-today',C);
   await p.evaluate(()=>location.hash='#staff-reports');await has(p,'#report-table','67%');
   assert.equal(await p.locator('#report-admin-table').count(),0);
   // Simulated full-export failure must not suppress summary, filters or its CSV.
   await p.goto(url+'?reportFailure=1#staff-reports');await has(p,'#report-table','67%');
   await p.locator('#report-admin-generate').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('#report-admin-generate');await has(p,'#report-full-error','合成完整報表失敗');
   assert.equal(await p.locator('#report-admin-csv').count(),0);
   assert.ok((await getCsv(p,'#report-csv')).text.includes('67%'));
   await p.goto(url+'#staff-reports');await has(p,'#report-table','67%');
   await p.locator('#report-admin-generate').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('#report-admin-generate');await has(p,'#report-admin-table','帳號已學單字');
   const acsv=await getCsv(p,'#report-admin-csv');assert.ok(acsv.name.includes(C));assert.ok(acsv.text.includes('380')&&acsv.text.includes('100%')&&acsv.text.includes('合成丙課本 進度%')&&!acsv.text.includes('合成丁課本'));
   await p.locator('[data-rstudent="'+learner.id+'"]').evaluate(el=>el.scrollIntoView({block:'center'}));await p.click('[data-rstudent="'+learner.id+'"]');await has(p,'#rs-points','今日任務');await has(p,'#rs-score','380');
   // Only one class's daily points row appears, despite a dual-class learner.
   assert.equal(await p.locator('#rs-points [data-src="daily"]').count(),1);
   await p.click('[data-rdays="7"]');await has(p,'#report-class','近 7 天');assert.equal(await p.locator('#report-admin-csv').count(),0);
   await p.locator('[data-staff-class="'+D+'"]').click();await has(p,'#report-class',D);await has(p,'#report-table','100%');
   assert.equal(await p.locator('#report-admin-table').count(),0);
   await logout(p);await wait(q,'#firebase-login-form');
   console.log('  ok teacher/admin report and CSV, unavailable full report preserves summary, date/class invalidation @ '+width);
   await require('./platform-material-ui.cjs')({p,q,url,wait,has,login,logout,people,A,B,env,width,administrator});

   }
   await require('./platform-daily-selection-ui.cjs')({p,q,url,wait,has,login,logout,person:people[11],A,B,env,width,day});
   await require('./platform-grammar-admin-ui.cjs')({p,q,url,wait,has,login,logout,teacher:people[4],student:people[11],env,width,day});
   // Forged app-local storage must not establish any identity without Firebase Auth.
   await q.evaluate(()=>localStorage.setItem('firebase.bhcsPlatform.v1.session',JSON.stringify({uid:'bhcs61001',classId:'UI-甲班'})));
   await q.reload();await wait(q,'#firebase-login-form');assert.equal(await q.locator('#home-points').count(),0);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   console.log('  ok real browser / emulator login, reload, class switch, cross-tab sign-out and switch, role guard, blocked records, scoped teacher roster @ '+width);
   await context.close();
  }
  await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();for(const p of people.slice(3,4))assert.ok(!(await getDoc(doc(db,'vm_users',p.id))).exists(),'blocked login must not initialize progress');});
  console.log('PASS real Firebase UI, 390/1280, localhost only.');
 }finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await env.cleanup();}
}
run().catch(e=>{console.error(String(e?.message||e).replace(/Bearer\s+[^\s]+/g,'[redacted]'));process.exit(1);});
