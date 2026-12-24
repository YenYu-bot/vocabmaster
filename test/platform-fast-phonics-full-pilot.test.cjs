const test=require('node:test'), assert=require('node:assert/strict');
const memory=()=>{ const m=new Map();return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)} };
test('12課合成資料完整保留來源、只增27個待審釋義與穩定ID、165共享字不動', async()=>{
 const { WORDS,COURSES }=await import('../platform/data/synthetic-seed.mjs');
 const { buildFastPhonicsFullPilot }=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const { FAST_PHONICS_WORD_LISTS:lists }=await import('../platform/data/fast-phonics-catalog.mjs');
 const { courseUnits }=await import('../platform/features/course-select.mjs');
 const { scopePool }=await import('../platform/features/contract/tasks.mjs');
 const old=JSON.stringify(WORDS),{course,newWords}=buildFastPhonicsFullPilot(WORDS), all=[...WORDS,...newWords], by=new Map(all.map(w=>[w.id,w]));
 assert.equal(newWords.length,27); assert.ok(newWords.every(w=>w.zh && w.zhBy==='pilot-draft-needs-review'));
 assert.equal(new Set(all.map(w=>w.id)).size,all.length);
 assert.equal(course.units.length,12);
 assert.ok(!COURSES.some(c=>c.id===course.id));
 for(const [i,u] of course.units.entries()){
   const pool=scopePool({type:'unit',courseId:course.id,unitIds:[u.id]},course,all,courseUnits);
   assert.deepEqual(pool.map(id=>by.get(id).en),lists[i]);
   assert.equal(u.plannedActivities.length,5);assert.equal(u.soundScoring,'not-enabled');
 }
 assert.equal(newWords.find(w=>w.en==='June').id,'w-ph-june');
 assert.equal(newWords.find(w=>w.en==='desert').pos,'n.');
 assert.equal(JSON.stringify(WORDS),old);
});
test('完整課本只限 opt-in：A班教師可取12課原序派發；B班拒絕讀取；原 Unit1 路線不變', async()=>{
 const { createAdapter }=await import('../platform/data/adapter.mjs');
 const { FAST_PHONICS_WORD_LISTS:lists }=await import('../platform/data/fast-phonics-catalog.mjs');
 const date='2026-12-24',now=()=>Date.UTC(2026,11,24,1),make=(pilotFastPhonics,storage=memory())=>createAdapter('synthetic',{storage,today:()=>date,now,strict:true,pilotFastPhonics});
 const ad=make('full');
 ad.signIn('demo-t1');const course=(await ad.getCourses()).find(c=>c.id==='fp-pilot');
 const words=await ad.getWords([course.id]),by=new Map(words.map(w=>[w.id,w]));
 ad.signIn('demo-s1');const initialScore=(await ad.getUser('demo-s1')).score;ad.signIn('demo-t1');
 assert.equal(words.length,192);
 for(const [i,u] of course.units.entries()){
   const t=await ad.saveTask({id:'fp-full-unit-'+(i+1),classId:'demo-A',audience:['demo-s1'],scope:{type:'unit',courseId:course.id,unitIds:[u.id]},dailyCount:8,activities:[{id:'meaning',count:8}],pass:{minAccuracy:80,needAllRequired:true},startDate:date,dueDate:date,requireCorrection:true,reward:false,repeat:'once'});
   const rid=t.runs[0];assert.ok(rid);
   ad.signIn('demo-s1');const task=(await ad.myTaskRuns('demo-s1','demo-A')).runs.find(r=>r.run.id===rid);
   assert.deepEqual(task.run.spec.wordIds.map(id=>by.get(id).en),lists[i].slice(0,8));
   await ad.commitTaskProgress(rid,'demo-s1',{type:'complete',firstTryRate:100,wrongIds:[],completedActivities:[{id:'meaning',count:8}]});
   ad.signIn('demo-t1');
   assert.equal((await ad.listRunProgress(rid))[0].fullyDone,true);
 }
 ad.signIn('demo-s1');assert.equal((await ad.getUser('demo-s1')).score,initialScore);
 ad.signIn('demo-s2');await assert.rejects(ad.getWords([course.id]),e=>e.reason==='not-assigned');
 ad.signIn('demo-t2');await assert.rejects(ad.getWords([course.id]),e=>e.reason==='not-assigned');
 const badTask={id:'fp-forbidden-scope',classId:'demo-B',audience:['*'],scope:{type:'unit',courseId:course.id,unitIds:['FP1']},dailyCount:8,activities:[{id:'meaning',count:8}],pass:{minAccuracy:80,needAllRequired:true},startDate:date,dueDate:date,requireCorrection:true,reward:false,repeat:'once'};
 await assert.rejects(ad.saveTask(badTask),e=>e.reason==='bad-task');
 ad.signIn('demo-admin');await assert.rejects(ad.saveTask(badTask),e=>e.reason==='bad-task');
 ad.signIn('demo-t1');await assert.rejects(ad.saveTask({...badTask,classId:'demo-A',scope:{type:'words',courseId:course.id,wordIds:['w-cX-zebra']}}),e=>e.reason==='bad-task');
 await assert.rejects(ad.saveTask({...badTask,classId:'demo-A',scope:{type:'unit',courseId:course.id,unitIds:['FP1','FP999']}}),e=>e.reason==='bad-task');
 ad.signIn('demo-admin');await ad.setCourseClasses(course.id,[]);ad.signIn('demo-t1');
 assert.deepEqual(await ad.ensureTaskRuns('fp-full-unit-1',date,date),[]);
 const old=make(true);old.signIn('demo-t1');assert.equal((await old.getCourses()).find(c=>c.id===course.id).units.length,1);
 assert.equal((await old.getWords([course.id])).length,16);
 const normal=make(false);normal.signIn('demo-t1');assert.ok(!(await normal.getCourses()).some(c=>c.id===course.id));
});
