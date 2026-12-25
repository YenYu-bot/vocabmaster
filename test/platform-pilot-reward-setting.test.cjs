const test=require('node:test'),assert=require('node:assert/strict');
test('每課設定使用永久條件鍵，拒絕超額或零點啟用，明定證據範圍',async()=>{
 const {pilotRewardSetting,pilotPracticeEvidence,PILOT_REWARD_CONDITION}=await import('../platform/features/pilot-rewards.mjs');
 const s=pilotRewardSetting({enabled:true,cap:30,points:30,minAccuracy:80});
 assert.equal(s.conditions[PILOT_REWARD_CONDITION].points,30);
 assert.throws(()=>pilotRewardSetting({enabled:true,cap:10,points:30,minAccuracy:80}));
 assert.throws(()=>pilotRewardSetting({enabled:true,cap:30,points:0,minAccuracy:80}));
 assert.throws(()=>pilotRewardSetting({enabled:true,cap:30,points:30,minAccuracy:101}));
 const ctx={studentId:'demo-s1',classId:'demo-A',courseId:'fp-pilot',unitId:'FP1'},a={studentId:ctx.studentId,classId:ctx.classId,courseId:ctx.courseId,lessonId:'FP1',unitIds:['FP1'],activityId:'build',questionCount:16,firstTryRate:88,wrongIds:['w-ph-bag','w-ph-bat']};
 assert.ok(pilotPracticeEvidence(a,ctx));assert.ok(!pilotPracticeEvidence({...a,questionCount:1},ctx));assert.ok(!pilotPracticeEvidence({...a,unitIds:['OTHER']},ctx));assert.ok(!pilotPracticeEvidence({...a,studentId:'demo-s2'},ctx));
});
test('同一輪自主練習證據重試使用固定 attempt ID，不能覆寫不同首答',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs');const m=new Map(),storage={getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]??null,get length(){return m.size;}};
 const ad=createAdapter('synthetic',{storage,today:()=> '2026-12-24',strict:true,pilotFastPhonics:true});
 ad.signIn('demo-s3');const a={studentId:'demo-s3',classId:'demo-A',courseId:'fp-pilot',lessonId:'FP1',unitIds:['FP1'],activityId:'meaning',questionCount:16,firstTryRate:88,wrongIds:['w-ph-bag','w-ph-bat']},id='a00000000000000000000001';
 const first=await ad.recordPracticeAttempt(a,{attemptId:id}),again=await ad.recordPracticeAttempt(a,{attemptId:id});
 assert.equal(first.id,again.id);assert.equal(again.replayed,true);assert.equal((await ad.listPracticeAttempts('demo-A',{studentId:'demo-s3'})).length,1);
 await assert.rejects(ad.recordPracticeAttempt({...a,firstTryRate:100,wrongIds:[]},{attemptId:id}),e=>e.reason==='attempt-conflict');
 assert.equal((await ad.listPracticeAttempts('demo-A',{studentId:'demo-s3'}))[0].firstTryRate,88);
});
