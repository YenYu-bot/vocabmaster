const {test}=require('node:test'),assert=require('node:assert/strict');
const today='2026-12-25', classInfo={id:'A',level:'國小'};
const spring1={id:'spring1',en:'spring',zh:'春天',cid:'a',unit:'u1'};
const spring2={id:'spring2',en:'spring',zh:'彈簧',cid:'b',unit:'u2'};
const shared={id:'shared',en:'river',zh:'河流',cid:'a',unit:'u1'};
const a={id:'a',units:[{id:'u1'}]}, b={id:'b',units:[{id:'u2',groups:[{wordIds:['shared','spring2']}]}]};
const words=[spring1,spring2,shared,{id:'foreign',en:'run',zh:'跑',cid:'x'}];
const settings={newWordsPerDay:1,planNewMax:1};
const run=async(user,courses=[a,b],s=settings,ws=words)=>(await import('../platform/features/today-plan.mjs')).planToday({user,classInfo,settings:s,courses,words:ws,today});
test('canonical ids: both senses learnable even when later known word exists; shared id once',async()=>{
  for(const courses of [[a,b],[b,a]]){
    const p=await run({known:{spring1:true,shared:true}},courses);
    assert.deepEqual(p.words.map(w=>w.id),['spring2']);
    const q=await run({known:{spring2:true,shared:true}},courses);
    assert.deepEqual(q.words.map(w=>w.id),['spring1']);
    const r=await run({known:{}},courses,{planNewMax:10});
    assert.deepEqual([...r.newIds].sort(),['shared','spring1','spring2']);
  }
  const {progressNewWords}=await import('../modules/daily-task.js');
  assert.equal(progressNewWords({},[a,b],words,{spring1:true,shared:true},1,true).exhausted,false);
});
test('manual day plan preserves order, deduplicates exact IDs, blocks foreign/missing/malformed; saved batch takes precedence',async()=>{
  const user={known:{}}, manual={...settings,todayPlan:{wordIds:['spring2','shared','spring2','spring1'],date:today}};
  assert.deepEqual((await run(user,[a,b],manual)).words.map(w=>w.id),['spring2','shared','spring1']);
  for(const bad of [{wordIds:['spring1','foreign']},{wordIds:['missing']},{wordIds:'spring1'},{wordIds:[]}]){
    const p=await run(user,[a,b],{...settings,todayPlan:bad});
    assert.match(p.problem,/不完整/);assert.equal(p.words.length,0);
  }
  const down=await run(user,[a,b],{...settings,todayPlanProblem:'暫時無法讀取'});
  assert.equal(down.words.length,0);assert.match(down.problem,/無法讀取/);
  const dp={studyDone:true,doneIds:['spring1','spring2']}, saved={...user,daily_progress:{['A_'+today]:dp}};
  assert.deepEqual((await run(saved,[a,b],manual)).words.map(w=>w.id),dp.doneIds);
  const missing=await run(saved,[a,b],manual,words.filter(w=>w.id!=='spring2'));
  assert.match(missing.problem,/原進度保留/);assert.strictEqual(missing.dp,dp);assert.equal(missing.words.length,0);
});
test('same spelling distinct senses require Chinese prompt, not ambiguous English question',async()=>{
  const {hasDistinctSense,meaningChoices}=await import('../platform/core/words.mjs');
  assert.equal(hasDistinctSense(spring1,words),true);
  assert.equal(hasDistinctSense(spring1,[spring1,{...spring1,id:'copy'}]),false);
  assert.ok(!meaningChoices(spring1,words).some(w=>w.id===spring2.id));
});
test('student daily plan read failure never silently assigns auto words; staff does not read a day plan',async()=>{
  const {formalClassSettingsMethods}=await import('../platform/data/firestore/class-settings.mjs');
  const paths=[],c={actor:{id:'s',role:'student',classes:['A']},today:()=>today,io:{ref:(...p)=>p.join('/'),get:async p=>{paths.push(p);return {exists:()=>true,data:()=>({newWordsPerDay:3})}},getServer:async p=>{paths.push(p);throw Error('offline')}}};
  const api=formalClassSettingsMethods(c);
  const s=await api.getClassSettings('A');
  assert.deepEqual(paths,['vm_class_settings/A','vm_daily_plan/A_'+today]);assert.match(s.todayPlanProblem,/無法讀取/);
  const p=await run({known:{}},[a,b],s);assert.equal(p.words.length,0);
  c.actor={id:'teacher',role:'teacher',assignedClasses:['A']};paths.length=0;
  assert.equal((await api.getClassSettings('A')).todayPlanProblem,undefined);assert.deepEqual(paths,['vm_class_settings/A']);
});

test('manual plan cannot exceed Firestore 60-question bound; reviews fill remaining room',async()=>{
  const bank=Array.from({length:61},(_,i)=>({id:'v'+i,en:'word'+i,zh:'合成'+i,cid:'a'}));
  const all=bank.map(w=>w.id),s={newWordsPerDay:30,planTotal:60,todayPlan:{wordIds:all}};
  const bad=await run({known:{}},[a],s,bank);assert.match(bad.problem,/60/);assert.equal(bad.words.length,0);
  const good=await run({known:{},sr:{'A_v60':{nextDate:'2026-12-24',level:1}}},[a],{...s,todayPlan:{wordIds:all.slice(0,60)}},bank);
  assert.equal(good.words.length,60);assert.ok(good.overdue.some(w=>w.id==='v60'));
});
