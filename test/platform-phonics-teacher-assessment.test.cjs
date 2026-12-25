const test=require('node:test'),assert=require('node:assert/strict');
test('五段原版教師評量逐項門檻，不用平均分數遮掩一項未達標',async()=>{
 const {TEACHER_STAGES,assessmentResult}=await import('../platform/features/phonics-teacher-assessment.mjs');
 assert.deepEqual(TEACHER_STAGES.map(s=>s.parts.map(p=>[p.max,p.min])),[[[26,24],[26,22],[10,8],[26,24]],[[10,8],[10,7],[5,3],[20,16]],[[10,8],[10,7],[5,3],[20,16]],[[10,8],[10,7],[5,3],[20,16],[5,4]],[[50,45],[30,24],[10,8]]]);
 for(const s of TEACHER_STAGES){const atMin=Object.fromEntries(s.parts.map(p=>[p.id,p.min]));assert.ok(assessmentResult(s.n,atMin).passed);const fail={...atMin,[s.parts[0].id]:s.parts[0].min-1};assert.equal(assessmentResult(s.n,fail).passed,false);for(const value of [null,-1,1.2,s.parts[0].max+1,'24'])assert.equal(assessmentResult(s.n,{...atMin,[s.parts[0].id]:value}),null);}
 assert.equal(assessmentResult(6,{}),null);
});
test('教師手動合成評量限定班級、學生與已分派段次，重送不重覆且保留重測，不改積分',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs');
 const m=new Map(),storage={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};
 const ad=createAdapter('synthetic',{storage,strict:true,today:()=> '2026-12-24',now:()=>Date.UTC(2026,11,24,1)});
 const input={id:'pa-12345678',classId:'demo-A',studentId:'demo-s1',stage:1,counts:{case:24,sound:22,first:8,writing:24}};
 ad.signIn('demo-s1');const before=(await ad.getUser('demo-s1')).score;await assert.rejects(ad.savePhonicsTeacherAssessment(input));await assert.rejects(ad.listPhonicsTeacherAssessments('demo-A'));
 ad.signIn('demo-t2');await assert.rejects(ad.savePhonicsTeacherAssessment(input));await assert.rejects(ad.listPhonicsTeacherAssessments('demo-A'));
 ad.signIn('demo-t1');await assert.rejects(ad.savePhonicsTeacherAssessment({...input,studentId:'demo-s2'}));await assert.rejects(ad.savePhonicsTeacherAssessment({...input,counts:{...input.counts,writing:27}}));
 assert.equal((await ad.savePhonicsTeacherAssessment(input)).passed,true);assert.equal((await ad.savePhonicsTeacherAssessment(input)).duplicate,true);
 await assert.rejects(ad.savePhonicsTeacherAssessment({...input,counts:{...input.counts,writing:23}}),e=>e.reason==='assessment-conflict');
 assert.equal((await ad.savePhonicsTeacherAssessment({...input,id:'pa-87654321',counts:{...input.counts,writing:23}})).passed,false);
 const rows=await ad.listPhonicsTeacherAssessments('demo-A');assert.equal(rows.length,2);assert.ok(rows.every(r=>r.recordedBy==='demo-t1'&&r.classId==='demo-A'));
 ad.signIn('demo-t2');await assert.rejects(ad.savePhonicsTeacherAssessment({...input,id:'pa-44444444',classId:'demo-B',studentId:'demo-s2',stage:5,counts:{readMeaning:45,longDictation:24,syllable:8}}));assert.equal((await ad.listPhonicsTeacherAssessments('demo-B')).length,0);
 ad.signIn('demo-s1');assert.equal((await ad.getUser('demo-s1')).score,before);
});
