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
   await p.click('#go');await has(p,'#q','彈簧');await p.click('#know');await has(p,'#q','春天');await p.click('#know');
   for(let i=0;i<2;i++){await wait(p,'#ty');await p.fill('#ty','spring');await p.click('#ty-ok');await has(p,'#q .feedback','答對了');await p.click('#g-next');}
   await has(p,'#r-first','2 / 2');await has(p,'#r-gain','+20');
   await seed(async db=>{const u=(await getDoc(doc(db,'vm_users',person.id))).data();assert.equal(u.score,20);assert.deepEqual(u.daily_progress[A+'_'+day].doneIds,['ui-spring2','ui-spring1']);assert.ok(u.known['ui-spring1']&&u.known['ui-spring2']);});
   await logout(p);await wait(q,'#firebase-login-form');
   console.log('  ok manual day plan blocks foreign ID, specified order, both senses typed and scored @ '+width);
 }finally{
   await seed(async db=>{await deleteDoc(doc(db,'vm_users',person.id));await deleteDoc(doc(db,'vm_rank',person.id));await deleteDoc(doc(db,'vm_class_progress',A,'days',day,'students',person.id));await setDoc(doc(db,'vm_bundles','w_uiA'),book);await setDoc(doc(db,'vm_bundles','_index'),idx);if(old)await setDoc(doc(db,'vm_daily_plan',A+'_'+day),old);else await deleteDoc(doc(db,'vm_daily_plan',A+'_'+day));});
 }
};
