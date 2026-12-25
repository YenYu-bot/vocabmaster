const assert=require('node:assert/strict'),{doc,getDoc,setDoc,deleteDoc}=require('firebase/firestore');
module.exports=async({p,q,url,wait,has,login,logout,person,A,B,env,width,day})=>{
 const seed=fn=>env.withSecurityRulesDisabled(c=>fn(c.firestore()));
 let book,idx,old;
 await seed(async db=>{
   book=(await getDoc(doc(db,'vm_bundles','w_uiA'))).data();
   idx=(await getDoc(doc(db,'vm_bundles','_index'))).data();
   old=(await getDoc(doc(db,'vm_daily_plan',A+'_'+day))).data();
   const v=Date.now(),words={...book.words,
     'ui-spring1':{cid:'uiA',unit:'u1',en:'spring',zh:'春天'},
     'ui-spring2':{cid:'uiA',unit:'u1',en:'spring',zh:'彈簧'}};
   await setDoc(doc(db,'vm_bundles','w_uiA'),{...book,ver:v,words});
   await setDoc(doc(db,'vm_bundles','_index'),{...idx,w:{...idx.w,uiA:v}});
   await deleteDoc(doc(db,'vm_users',person.id));
   await deleteDoc(doc(db,'vm_rank',person.id));
   await deleteDoc(doc(db,'vm_class_progress',A,'days',day,'students',person.id));
   await setDoc(doc(db,'vm_daily_plan',A+'_'+day),{date:day,wordIds:['ui-spring1','ui-pen']});
 });
 try{
   await p.goto(url+'#login');await login(p,person);await has(p,'#who',person.name);await has(p,'#view','今日任務暫停');
   await p.evaluate(()=>location.hash='#today');await wait(p,'#today-blocked');assert.equal(await p.locator('#go').count(),0);
   await p.evaluate(()=>location.hash='#today-overdue');await wait(p,'#overdue-blocked');assert.equal(await p.locator('#od-go').count(),0);
   await p.evaluate(()=>location.hash='#today');await wait(p,'#today-blocked');
   await seed(db=>setDoc(doc(db,'vm_daily_plan',A+'_'+day),{date:day,wordIds:['ui-spring2','ui-spring1']}));
   await p.reload();await wait(p,'#today-card');assert.equal(await p.locator('#today-blocked').count(),0);
   assert.match(await p.locator('#today-card').innerText(),/新字 2/);
   const key='firebase.bhcsPlatform.v1.task.'+person.id+'.'+A+'.'+day;
   const stored=()=>p.evaluate(k=>localStorage.getItem(k),key);
   let current,version;
   await seed(async db=>{current=(await getDoc(doc(db,'vm_bundles','w_uiA'))).data();version=(await getDoc(doc(db,'vm_bundles','_index'))).data();});
   const mutate=()=>seed(async db=>{await setDoc(doc(db,'vm_bundles','w_uiA'),{...current,ver:current.ver+1,words:{...current.words,'ui-spring1':{...current.words['ui-spring1'],zh:'變更中的意思'}}});await setDoc(doc(db,'vm_bundles','_index'),{...version,w:{...version.w,uiA:current.ver+1}});});
   const restore=()=>seed(async db=>{await setDoc(doc(db,'vm_bundles','w_uiA'),current);await setDoc(doc(db,'vm_bundles','_index'),version);});
   await p.click('#go');await has(p,'#q','彈簧');await p.click('#know');await has(p,'#q','春天');
   const localBefore=await stored();assert.match(JSON.parse(localBefore).materialStamp,/^d1-/);
   await mutate();await p.reload();await wait(p,'#material-blocked');assert.equal(await stored(),localBefore,'do not discard draft');
   await restore();await p.reload();await wait(p,'#resume-note');await p.click('#go');await has(p,'#q','春天');await p.click('#know');
   await wait(p,'#ty');await p.fill('#ty','spring');await p.click('#ty-ok');await has(p,'#q .feedback','答對了');await p.click('#g-next');
   // On another device (no local draft), the saved cloud stamp still protects the batch.
   let cloud;
   for(let i=0;i<30&&!cloud?.materialStamp;i++){await seed(async db=>{cloud=(await getDoc(doc(db,'vm_users',person.id))).data().daily_progress?.[A+'_'+day];});if(!cloud?.materialStamp)await new Promise(r=>setTimeout(r,100));}
   assert.match(cloud.materialStamp,/^d1-/);
   const quizDraft=await stored();assert.equal(JSON.parse(quizDraft).ans.length,1);
   await mutate();await p.evaluate(k=>localStorage.removeItem(k),key);await p.reload();await wait(p,'#today-card');await p.click('#go');await wait(p,'#material-blocked');
   await restore();await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,quizDraft]);await p.reload();await wait(p,'#resume-note');await p.click('#go');await wait(p,'#ty');
   // Edit on the server while the old question is already open: transaction must refuse the stale result.
   await mutate();await p.fill('#ty','spring');await p.click('#ty-ok');await has(p,'#q .feedback','答對了');await p.click('#g-next');await wait(p,'#material-blocked');
   const failed=await stored();assert.equal(JSON.parse(failed).ans.length,2);assert.equal(JSON.parse(failed).stage,'saving');
   await seed(async db=>{const u=(await getDoc(doc(db,'vm_users',person.id))).data();assert.equal(u.score,0);assert.equal(u.daily_progress[A+'_'+day].quizDone,false);});
   await restore();await p.reload();await wait(p,'#resume-note');await p.click('#go');
   await has(p,'#r-first','2 / 2');await has(p,'#r-gain','+20');
   await seed(async db=>{const u=(await getDoc(doc(db,'vm_users',person.id))).data();assert.equal(u.score,20);assert.deepEqual(u.daily_progress[A+'_'+day].doneIds,['ui-spring2','ui-spring1']);assert.ok(u.known['ui-spring1']&&u.known['ui-spring2']);});
   await logout(p);await wait(q,'#firebase-login-form');
   console.log('  ok manual day plan blocks foreign ID, specified order, both senses typed and scored, stale local/cloud/commit rejected and retried @ '+width);
 }finally{
   await seed(async db=>{await deleteDoc(doc(db,'vm_users',person.id));await deleteDoc(doc(db,'vm_rank',person.id));await deleteDoc(doc(db,'vm_class_progress',A,'days',day,'students',person.id));await setDoc(doc(db,'vm_bundles','w_uiA'),book);await setDoc(doc(db,'vm_bundles','_index'),idx);if(old)await setDoc(doc(db,'vm_daily_plan',A+'_'+day),old);else await deleteDoc(doc(db,'vm_daily_plan',A+'_'+day));});
 }
};
