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
