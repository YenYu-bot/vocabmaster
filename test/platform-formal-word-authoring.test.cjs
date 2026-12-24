const test=require('node:test'),assert=require('node:assert/strict');
test('正式新編教材拒絕斜線、重複不同義及錯誤單元；新字別名明確、舊字判分不重寫',async()=>{
 const {authorOne,planWordImport}=await import('../platform/features/formal-word-authoring.mjs');
 const c={id:'cTest',units:[{id:'u1',name:'Unit 1'}]};
 const old={cid:'cTest',en:'woman / women',zh:'女人',unit:'u1'};
 assert.equal(authorOne(c,{en:old.en,zh:'女士',unit:'u1'},old).accept,undefined);
 assert.throws(()=>authorOne(c,old),/斜線/);
 assert.throws(()=>authorOne(c,{en:'cat',zh:'貓',unit:'bad'}),/單元/);
 assert.throws(()=>authorOne(c,{en:'cat',zh:'貓',accept:null}),/清單/);
 const result=planWordImport(c,[{en:'color',zh:'顏色',unit:'u1',accept:[{en:'colour',inSentence:true}]},{en:'cat',zh:'貓'}],[{id:'a',en:'cat',zh:'貓'}],['w1','w2']);
 assert.deepEqual(result.added,['w1']);assert.equal(result.duplicates,1);assert.deepEqual(result.patches.w1.accept,[{en:'colour',inSentence:true}]);
 assert.throws(()=>planWordImport(c,[{en:'cat',zh:'不同義'},{en:'dog',zh:'狗'}],[{id:'a',en:'cat',zh:'貓'}],['x','y']),/課程已有/);
 assert.throws(()=>authorOne({...c,units:[{id:'u1',groups:[{wordIds:['w1']}]}]},{id:'w1',en:'cat',zh:'貓',unit:''},{cid:'cTest',en:'cat',zh:'貓',unit:'u1'}),/單元引用/);
});
