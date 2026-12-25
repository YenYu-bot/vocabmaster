const {test}=require('node:test'),assert=require('node:assert/strict');
const words=[{id:'x',cid:'c',en:'spring',zh:'春天',accept:['spring']},{id:'y',cid:'c',en:'spring',zh:'彈簧'}],courses=[{id:'c',classIds:['A']}],intervals=[1,2,4,7,15,30];
test('daily material digest binds ordered ids, spelling, sense, acceptable answer and schedule, not transport order',async()=>{
 const {materialPayload:P,materialDigest:H}=await import('../platform/features/daily-material.mjs');
 const base=P(words,['x','y'],intervals,0),hash=await H(base);
 assert.equal(await H(P([...words].reverse(),['x','y'],intervals,0)),hash);
 assert.equal(await H(P([{...words[0],sortOrder:123},words[1]],['x','y'],intervals,0)),hash);
 for(const changed of [
   P(words,['y','x'],intervals,0),P([{...words[0],zh:'彈簧'},words[1]],['x','y'],intervals,0),
   P([{...words[0],accept:[]},words[1]],['x','y'],intervals,0),P(words,['x','y'],[1,2,4],0),P(words,['x','y'],intervals,10)
 ])assert.notEqual(await H(changed),hash);
 assert.equal(P(words,['x','missing'],intervals,0),null);assert.equal(P(words,['x','x'],intervals,0),null);
});
test('same-day study snapshot is write-once, stale batch rejected; completed score replay unchanged',async()=>{
 const {materialPayload,materialDigest}=await import('../platform/features/daily-material.mjs');
 const {mergeStudyDone,mergeDailyTask}=await import('../platform/features/user-commit.mjs');
 const key='A_2026-12-25',d={key,classId:'A',today:'2026-12-25',wordIds:['x','y'],intervals,quizCount:0,materialCourses:['c'],materialStamp:await materialDigest(materialPayload(words,['x','y'],intervals,0)),forgot:[],st:{quiz:[['x','mc'],['y','mc']],ans:[{ok:true},{ok:true}],forgot:[]},courseWords:[]};
 const base={score:200,daily_progress:{},known:{},sr:{},quiz_stats:{}};
 const a={...base,...mergeStudyDone(base,d).patch};
 assert.equal(mergeStudyDone(a,d).applied,false);
 assert.throws(()=>mergeStudyDone(a,{...d,wordIds:['y','x']}),/教材已更新/);
 assert.throws(()=>mergeDailyTask(a,{...d,materialStamp:undefined}),/教材已更新/);
 const res=mergeDailyTask(a,d),done={...a,...res.patch};assert.equal(done.score,220);assert.equal(done.daily_progress[key].materialStamp,d.materialStamp);
 assert.equal(mergeDailyTask(done,{...d,materialStamp:undefined}).applied,false);
});
