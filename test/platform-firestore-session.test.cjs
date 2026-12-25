const {test}=require('node:test'), assert=require('node:assert/strict');
test('delayed prior-identity course response cannot populate new identity cache',async()=>{
 const {contentMethods}=await import('../platform/data/firestore/content.mjs');
 const a={id:'demo-a',uid:'auth-a',role:'student',classes:['A']},b={id:'demo-b',uid:'auth-b',role:'student',classes:['B']};
 let release,entered;const wait=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 const snap=data=>({exists:()=>true,data:()=>data});
 let delay=true;
 const c={actor:a,auth:{currentUser:{uid:a.uid}},cache:{},now:()=>1,io:{ref:(...p)=>p.join('/'),get:async ref=>{
  if(ref.endsWith('/_index'))return snap({c:1,w:{},r:{}});
  if(ref.endsWith('/courses')){
   if(delay){delay=false;entered();await hold;return snap({items:{privateA:{name:'Synthetic A',classIds:['A']}}});}
   return snap({items:{privateB:{name:'Synthetic B',classIds:['B']}}});
  }
  throw Error('unexpected reference');
 }}};
 const adapter=contentMethods(c),old=adapter.getCourses();
 await wait;c.actor=b;c.auth.currentUser={uid:b.uid};c.cache={};release();
 await assert.rejects(old,e=>e.reason==='session-changed');
 assert.equal(c.cache.courses,undefined);
 assert.deepEqual((await adapter.getCourses()).map(x=>x.id),['privateB']);
});
