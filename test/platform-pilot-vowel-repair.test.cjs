const {test}=require('node:test'),assert=require('node:assert/strict');
test('vowel-repair contrast uses only source long word IDs, two directions per real pair and deterministic resume',async()=>{
 const {fastPhonicsCatalog}=await import('../platform/data/fast-phonics-catalog.mjs');
 const {phonicsWordId}=await import('../platform/data/phonics-lessons.mjs');
 const {vowelPairs,vowelRepairQuestions}=await import('../platform/features/pilot-vowel-repair.mjs');
 const {assignedQuestions}=await import('../platform/features/assigned-activities.mjs');
 const units=fastPhonicsCatalog().filter(u=>u.plannedActivities.includes('vowel-repair'));
 assert.deepEqual(units.map(u=>u.id),['FP5','FP6','FP7']);
 for(const [i,u] of units.entries()){
  const ids=u.words.map(w=>phonicsWordId(w.en));
  const pairs=vowelPairs(u.id,ids),count=[6,10,8][i];
  assert.equal(pairs.length*2,count);assert.ok(pairs.every(p=>p.long===p.short+'e'&&ids.includes(p.wordId)&&!ids.includes(phonicsWordId(p.short))&&p.shortZh&&p.longZh));
  const spec={scope:{courseId:'fp-pilot',unitIds:[u.id]},wordIds:ids,activities:[{id:'vowel-repair',count}]};
  const qs=assignedQuestions(spec);assert.deepEqual(qs,assignedQuestions(spec));assert.equal(qs.length,count);assert.equal(qs.filter(x=>x.repair.answer===x.repair.short).length,count/2);
  assert.equal(qs.filter(x=>x.repair.answer===x.repair.long).length,count/2);
  for(const p of pairs){const q=qs.filter(x=>x.wordId===p.wordId);assert.deepEqual(new Set(q.map(x=>x.repair.answer)),new Set([p.short,p.long]));}
  assert.throws(()=>vowelRepairQuestions(u.id,ids,count+2),/每組2題/);
  assert.throws(()=>vowelRepairQuestions(u.id,ids,1),/每組2題/);
  assert.throws(()=>vowelRepairQuestions(u.id,['w-ph-foreign'],2),/共有 0 組/);
 }
});
