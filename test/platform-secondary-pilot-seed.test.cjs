const {test}=require('node:test'),assert=require('node:assert/strict');
test('secondary synthetic pilot has separately scoped books, 6 explicit units and complete original example sentences',async()=>{
 const {SECONDARY_PILOT_COURSES:c,SECONDARY_PILOT_WORDS:w,SECONDARY_PILOT_ACCOUNTS:a,SECONDARY_PILOT_STAFF:t}=await import('../platform/data/secondary-pilot-seed.mjs');
 const {courseUnits,unitIds}=await import('../platform/features/course-select.mjs');
 const {unitLessonId}=await import('../platform/features/contract/lesson-identity.mjs');
 assert.equal(c.length,3);assert.equal(w.length,36);assert.equal(new Set(w.map(x=>x.id)).size,w.length);
 assert.equal(a.length,2);assert.equal(t.length,2);
 assert.deepEqual([...new Set(c.map(x=>x.gradeLevel))],['國中','高中']);
 const ids=[];
 for(const book of c){
  assert.equal(book.edition,'自編合成示例');
  const u=courseUnits(book,w);
  assert.equal(u.length,2);
  for(const x of u){
   const words=unitIds(x);assert.equal(words.length,6);
   assert.ok(words.every(id=>w.some(y=>y.id===id&&y.cid===book.id&&y.unit===x.id)));
   ids.push(await unitLessonId(book.id,x.id));
  }
 }
 assert.equal(new Set(ids).size,6);
 for(const word of w){
  assert.ok(word.zh&&word.pos);
  assert.equal(word.ex.match(new RegExp('\\b'+word.en+'\\b','gi'))?.length,1,word.en+' must appear exactly once');
 }
 assert.deepEqual(a.map(x=>x.classes),t.map(x=>x.assignedClasses));
});
test('opt-in secondary adapter keeps only secondary books and accounts; class guard works with newly seeded high school',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs');
 const m=new Map(),storage={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};
 const opts={storage,strict:true,today:()=> '2026-12-24',now:()=>Date.UTC(2026,11,24,1)};
 const ad=createAdapter('synthetic',{...opts,pilotSecondary:true});
 assert.deepEqual((await ad.listAccounts()).map(a=>a.id),['demo-s6','demo-s7']);
 assert.equal(ad.signIn('demo-s1'),null);
 ad.signIn('demo-s6');assert.deepEqual((await ad.getClasses(['demo-C','demo-D','demo-A'])).map(c=>c.level),['國中','高中']);
 assert.equal((await ad.getWords(['sec-j1','sec-j2'])).length,24);
 await assert.rejects(ad.getWords(['sec-h1']));
 await assert.rejects(ad.getWords(['fp-pilot']));
 ad.signIn('demo-s7');assert.equal((await ad.getWords(['sec-h1'])).length,12);await assert.rejects(ad.getWords(['sec-j1']));
 ad.signIn('demo-t4');assert.deepEqual((await ad.staffClasses()).map(c=>c.id),['demo-D']);assert.equal((await ad.listClassStudents('demo-D'))[0].id,'demo-s7');await assert.rejects(ad.listClassStudents('demo-C'));
 ad.signIn('demo-admin');assert.deepEqual((await ad.staffClasses()).map(c=>c.id),['demo-C','demo-D']);
 assert.ok((await ad.listClassReport('demo-D',[])).some(x=>x.id==='demo-s7'));
 // Original adapter uses independent storage in the app; this verifies default seeds did not change.
 const original=createAdapter('synthetic',opts);assert.equal((await original.listAccounts()).length,5);assert.ok(!(await original.getCourses()).some(c=>c.id.startsWith('sec-')));
});
