const test=require('node:test'),assert=require('node:assert/strict');
test('managed course order is date scoped, does not apply before tomorrow and filters old/foreign IDs',async()=>{
 const {managedCourseComparator,effectiveOrderIds,assertLegacyOrderWritable,orderRecord}=await import('../modules/class-order-compat.js');
 const fallback=(a,b)=>a.sortOrder-b.sortOrder,rows=[{id:'a',sortOrder:1},{id:'b',sortOrder:2},{id:'new',sortOrder:3}],raw={platformOrder:{revision:1,currentIds:null,pending:{ids:['b','a','removed'],effectiveDate:'2026-12-25'}}};
 assert.deepEqual(rows.slice().sort(managedCourseComparator(raw,'2026-12-24',fallback)).map(x=>x.id),['a','b','new']);
 assert.deepEqual(rows.slice().sort(managedCourseComparator(raw,'2026-12-25',fallback)).map(x=>x.id),['b','a','new']);
 assert.equal(effectiveOrderIds({},'2026-12-25'),null);assert.throws(()=>assertLegacyOrderWritable(raw),/新版管理/);
 assert.throws(()=>orderRecord({platformOrder:null}),/不完整/);
 assert.throws(()=>orderRecord({platformOrder:{...raw.platformOrder,pending:{ids:['a','a'],effectiveDate:'2026-12-25'}}}),/不完整/);
});

test('managed reordering does not strand new words before a known tail',async()=>{const {progressNewWords}=await import('../modules/daily-task.js');const c=[{id:'b'},{id:'a'}],w=[{id:'b1',cid:'b',en:'bat'},{id:'a1',cid:'a',en:'cat'}];assert.deepEqual(progressNewWords({},c,w,{a1:true},1,true).ids,['b1']);assert.deepEqual(progressNewWords({},c,w,{a1:true},1).ids,[]);assert.deepEqual(progressNewWords({todayPlan:{wordIds:['a1']}},c,w,{},1,true).ids,['a1']);});
