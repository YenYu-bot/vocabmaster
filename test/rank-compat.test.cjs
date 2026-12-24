const test=require('node:test'),assert=require('node:assert/strict');
const m=import('../modules/rank-compat.js');
test('legacy rank preserves old rule allowlist, only explicit preparation or existing total fields trigger combined ranking',async()=>{
  const {rankTotalMode,rankPoints}=await m;
  assert.equal(rankTotalMode({},null),false);
  assert.equal(rankTotalMode({}, {score:20}),false);
  assert.equal(rankTotalMode({rankTotalsWrite:true},null),true);
  assert.equal(rankTotalMode({}, {score:20,rewardTotal:0}),true);
  assert.equal(rankTotalMode({schoolRankSnapshotOnly:true},null),true);
  assert.equal(rankPoints({score:200,rewardTotal:30}),230);
});
test('published snapshot validates shape, duplicate IDs, timestamp and limit; never exposes extra fields',async()=>{
  const {validatedSchoolRows}=await m;
  const row={id:'s1',name:'合○生',score:230,learned:4,done:1,classes:['private'],rewardTotal:30};
  assert.deepEqual(validatedSchoolRows({rows:[row],publishedAt:{toMillis:()=>1}}),[{id:'s1',name:'合○生',score:230,learned:4,done:1}]);
  assert.throws(()=>validatedSchoolRows(null));assert.throws(()=>validatedSchoolRows({rows:[row],publishedAt:0}));
  assert.throws(()=>validatedSchoolRows({rows:[row,row],publishedAt:1}));
  assert.throws(()=>validatedSchoolRows({rows:Array.from({length:31},(_,i)=>({...row,id:String(i)})),publishedAt:1}));
  assert.throws(()=>validatedSchoolRows({rows:[{...row,score:NaN}],publishedAt:1}));
});
test('rank permission race retries at most once without stripping combined fields',async()=>{
  const {commitRankCompat}=await m;
  let count=0;const cases=[];
  const snap=d=>({exists:()=>d!==null,data:()=>d});
  const fs={runTransaction:async(_db,fn)=>{count++;await fn({get:async ref=>snap(ref==='rank'?{score:20,rewardTotal:30,totalPoints:50}:ref==='rollout'?{rankTotalsWrite:true}:null),set:(_r,d)=>cases.push(d)});throw Object.assign(Error('permission'),{code:'permission-denied'});}};
  await assert.rejects(commitRankCompat({fs,db:null,rank:'rank',rollout:'rollout',reward:'reward',data:{score:25,updatedAt:Date.now()}}),/permission/);
  assert.equal(count,2);assert.ok(cases.every(r=>r.rewardTotal===30&&r.totalPoints===55));
});
