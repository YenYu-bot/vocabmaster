const test=require('node:test'), assert=require('node:assert/strict');
const memory=()=>{ const m=new Map(); return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)} };
test('Fast Phonics Unit 1 固定原書16字、全部 CVC 短 a，引用既有字而非複製 L9 34字',async()=>{
 const {FAST_PHONICS_UNIT1,FAST_PHONICS_PILOT_ID,FAST_PHONICS_UNIT1_ID,FAST_PHONICS_UNIT1_WORD_IDS,fastPhonicsPilotCourse}=await import('../platform/data/fast-phonics-pilot.mjs');
 const {WORDS,COURSES}=await import('../platform/data/synthetic-seed.mjs');
 const {courseUnits}=await import('../platform/features/course-select.mjs');
 const {scopePool}=await import('../platform/features/contract/tasks.mjs');
 assert.deepEqual(FAST_PHONICS_UNIT1,['bag','bat','can','cap','cat','dad','ham','jam','man','map','rag','sad','bad','fan','hat','lap']);
 assert.ok(FAST_PHONICS_UNIT1.every(w=>/^[b-df-hj-np-tv-z]a[b-df-hj-np-tv-z]$/.test(w)));
 assert.equal(new Set(FAST_PHONICS_UNIT1_WORD_IDS).size,16);
 assert.ok(FAST_PHONICS_UNIT1_WORD_IDS.every(id=>WORDS.filter(w=>w.id===id&&w.cid==='ph2').length===1));
 assert.ok(!COURSES.some(c=>c.id===FAST_PHONICS_PILOT_ID),'不改預設教材');
 const scope={type:'unit',courseId:FAST_PHONICS_PILOT_ID,unitIds:[FAST_PHONICS_UNIT1_ID]};
 assert.deepEqual(scopePool(scope,fastPhonicsPilotCourse(),WORDS,courseUnits),FAST_PHONICS_UNIT1_WORD_IDS);
});
test('Unit1 試跑班級與任務資料層：老師派原書前8字，學生做、教師看結果，未派班隔離',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs');
 const {FAST_PHONICS_PILOT_ID,FAST_PHONICS_UNIT1_ID,FAST_PHONICS_UNIT1_WORD_IDS}=await import('../platform/data/fast-phonics-pilot.mjs');
 const date='2026-12-24',t=Date.UTC(2026,11,24,1);
 const ad=createAdapter('synthetic',{storage:memory(),today:()=>date,now:()=>t,strict:true,pilotFastPhonics:true});
 ad.signIn('demo-t1'); const course=(await ad.getCourses()).find(c=>c.id===FAST_PHONICS_PILOT_ID); assert.deepEqual(course.classIds,['demo-A']);
 const activities=[{id:'spell',count:8}];
 const task=await ad.saveTask({id:'fpunit1-pilot',classId:'demo-A',audience:['demo-s1'],scope:{type:'unit',courseId:course.id,unitIds:[FAST_PHONICS_UNIT1_ID]},dailyCount:8,activities,pass:{minAccuracy:80,needAllRequired:true},startDate:date,dueDate:date,requireCorrection:true,reward:false,repeat:'once'});
 const rid=task.runs[0]; ad.signIn('demo-s1'); const row=(await ad.myTaskRuns('demo-s1','demo-A')).runs.find(x=>x.run.id===rid);
 assert.deepEqual(row.run.spec.wordIds,FAST_PHONICS_UNIT1_WORD_IDS.slice(0,8));
 const score=(await ad.getUser('demo-s1')).score;
 await ad.commitTaskProgress(rid,'demo-s1',{type:'start'});
 const done=await ad.commitTaskProgress(rid,'demo-s1',{type:'complete',firstTryRate:88,wrongIds:[row.run.spec.wordIds[0]],completedActivities:activities});
 assert.equal(done.progress.fullyDone,false); assert.equal(done.progress.passed,true);
 await ad.commitTaskProgress(rid,'demo-s1',{type:'correct',ids:[row.run.spec.wordIds[0]]}); assert.equal((await ad.getUser('demo-s1')).score,score);
 ad.signIn('demo-t1'); const report=await ad.listRunProgress(rid); assert.deepEqual(report.map(r=>[r.studentId,r.fullyDone,r.firstTryRate]),[['demo-s1',true,88]]);
 ad.signIn('demo-t2'); await assert.rejects(ad.listRunProgress(rid),e=>e.reason==='other-class');
 ad.signIn('demo-s2'); assert.equal((await ad.myTaskRuns('demo-s2','demo-B')).runs.length,0);
 await assert.rejects(ad.getWords([FAST_PHONICS_PILOT_ID]),e=>e.reason==='not-assigned');
});
test('過期後錯題仍待訂正、完成後回到歷史，老師只能讀本班實例',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs');
 const {FAST_PHONICS_PILOT_ID,FAST_PHONICS_UNIT1_ID}=await import('../platform/data/fast-phonics-pilot.mjs');
 let time=Date.UTC(2026,11,24,1); const d='2026-12-24';
 const ad=createAdapter('synthetic',{storage:memory(),today:()=>d,now:()=>time,strict:true,pilotFastPhonics:true});
 ad.signIn('demo-t1');const activities=[{id:'build',count:2}];
 const r=await ad.saveTask({id:'pilot-overdue',classId:'demo-A',audience:['demo-s1'],scope:{type:'unit',courseId:FAST_PHONICS_PILOT_ID,unitIds:[FAST_PHONICS_UNIT1_ID]},dailyCount:2,activities,pass:{minAccuracy:100,needAllRequired:true},startDate:d,dueDate:d,requireCorrection:true,reward:false,repeat:'once'});
 const rid=r.runs[0];assert.ok((await ad.listClassTaskRuns('demo-A')).find(x=>x.id===rid));
 await assert.rejects(ad.listClassTaskRuns('demo-B'),e=>e.reason==='other-class');
 ad.signIn('demo-s1'); await ad.commitTaskProgress(rid,'demo-s1',{type:'complete',firstTryRate:50,wrongIds:['w-ph-bag'],completedActivities:activities});
 time+=86400000;
 assert.equal((await ad.myTaskRuns('demo-s1','demo-A')).overdue[0].status,'needsCorrection');
 await ad.commitTaskProgress(rid,'demo-s1',{type:'correct',ids:['w-ph-bag']});
 const data=await ad.myTaskRuns('demo-s1','demo-A');
 assert.equal(data.overdue.length,0);assert.equal(data.history[0].progress.firstTryRate,50);assert.equal(data.history[0].progress.passed,false);
});
test('活動依凍結字表與題數生成，缺題不許送、錯字只記一筆',async()=>{
 const {assignedQuestions,assignedResult}=await import('../platform/features/assigned-activities.mjs');
 const spec={wordIds:['a','b'],activities:[{id:'meaning',count:3},{id:'build',count:2}]};
 const q=assignedQuestions(spec);assert.equal(q.length,5);assert.ok(q.every(x=>spec.wordIds.includes(x.wordId)));
 const answers=q.map((x,i)=>({...x,ok:i!==0&&i!==2}));assert.throws(()=>assignedResult(q,answers.slice(1),spec.activities));
 assert.deepEqual(assignedResult(q,answers,spec.activities),{type:'complete',firstTryRate:60,wrongIds:['a'],completedActivities:spec.activities});
});

test('換音列車只在同日 CVC 字之間出一音差異、沒有配對時不能派為有效活動',async()=>{
 const {changePairs,assignedQuestions}=await import('../platform/features/assigned-activities.mjs');
 const ids=['w-ph-bag','w-ph-bat','w-ph-can'];
 const pairs=changePairs(ids);
 assert.ok(pairs.some(x=>x.fromId==='w-ph-bag'&&x.wordId==='w-ph-bat'));
 assert.ok(pairs.every(x=>ids.includes(x.fromId)&&ids.includes(x.wordId)&&[...x.fromId].filter((v,i)=>v!==x.wordId[i]).length===1));
 assert.throws(()=>assignedQuestions({wordIds:['w-ph-bag'],activities:[{id:'change',count:1}]}),/沒有適合/);
 assert.equal(assignedQuestions({wordIds:ids,activities:[{id:'change',count:5}]}).length,5);
});
