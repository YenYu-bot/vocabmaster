const test=require('node:test'),assert=require('node:assert/strict');
const m=import('../platform/features/contract/task-material.mjs');
test('material stamp is based on the actual word, unit, and aliases, not map order, time or sort metadata',async()=>{
  const {taskMaterial,isMaterialStamp}=await m;
  const scope={type:'unit',courseId:'c',unitIds:['u']},course={id:'c',units:[{id:'u',groups:[{rule:'a',wordIds:['w1','w2']}]}]};
  const words=[{id:'w1',cid:'c',en:'cat',zh:'貓',createdAt:1},{id:'w2',cid:'other',en:'bat',zh:'蝙蝠',accept:[]}];
  const first=await taskMaterial(scope,course,words);assert.ok(isMaterialStamp(first.stamp));assert.deepEqual(first.pool,['w1','w2']);
  assert.equal((await taskMaterial(scope,course,[{...words[1]}, {...words[0],createdAt:2,sortOrder:10}])).stamp,first.stamp);
  for(const patch of [{zh:'另一個意思'},{en:'car'},{ex:'A cat.'},{accept:[{en:'cats',inSentence:false}]}])assert.notEqual((await taskMaterial(scope,course,[{...words[0],...patch},words[1]])).stamp,first.stamp);
  assert.notEqual((await taskMaterial(scope,{...course,units:[{...course.units[0],name:'changed'}]},words)).stamp,first.stamp);
  assert.equal((await taskMaterial(scope,course,words.slice(0,1))).stamp,null,'借字缺漏時拒絕而非少出一字');
});
