const {test}=require('node:test'),assert=require('node:assert/strict');
test('ambiguous-audio units use complete text-context activities without fake letter sounds or off-unit options',async()=>{
 const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
 const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
 const {pilotActivities}=await import('../platform/features/full-pilot-ui.mjs');
 const {pilotContext,contextQuestion}=await import('../platform/features/pilot-context.mjs');
 const {assignedQuestions}=await import('../platform/features/assigned-activities.mjs');
 const {course}=buildFastPhonicsFullPilot(WORDS);
 for(const u of course.units){
  const a=pilotActivities(u,true).map(x=>x.id);assert.equal(a.length,5);
  if(!['FP8','FP12'].includes(u.id)){assert.ok(!a.includes('context-cloze')&&!a.includes('spelling-repair'));continue;}
  assert.ok(a.includes('context-cloze')&&a.includes('spelling-repair'));assert.ok(!a.includes('listen')&&!a.includes('dictation'));
  const ids=u.groups[0].wordIds,qs=assignedQuestions({scope:{unitIds:[u.id]},wordIds:ids,activities:[{id:'context-cloze',count:16},{id:'spelling-repair',count:16}]});
  assert.equal(qs.length,32);
  for(const q of qs){const c=q.context;assert.ok(c.zh&&c.sentence.split('____').length===2&&c.typo!==c.en);assert.ok(!new RegExp('\\b'+c.en+'\\b','i').test(c.sentence));assert.ok(c.options.includes(c.en));assert.ok(c.options.every(opt=>ids.some(id=>pilotContext(u.id,id).en===opt)));assert.equal(new Set(c.options).size,c.options.length);}
  assert.deepEqual(contextQuestion(u.id,ids[0],[ids[0]]).options,[]);
 }
 assert.equal(pilotContext('FP8','w-ph-june').capital,true);
 assert.match(pilotContext('FP8','w-ph-use').zh,/動詞/);assert.match(pilotContext('FP12','w-ph-desert').zh,/名詞/);
 assert.equal(pilotContext('FP1','w-ph-bag'),null);
});
