const {test}=require('node:test'),assert=require('node:assert/strict');
test('all 96 pattern-sort source words have unique, lesson-specific choices; ambiguous spelling versus sound kept separate',async()=>{
 const {fastPhonicsCatalog}=await import('../platform/data/fast-phonics-catalog.mjs');
 const {patternSortQuestion}=await import('../platform/features/pilot-pattern-sort.mjs');
 const {phonicsWordId}=await import('../platform/data/phonics-lessons.mjs');
 const {assignedQuestions}=await import('../platform/features/assigned-activities.mjs');
 const lessons=fastPhonicsCatalog().filter(u=>u.plannedActivities.includes('pattern-sort'));
 assert.deepEqual(lessons.map(u=>u.id),['FP3','FP8','FP9','FP10','FP11','FP12']);
 for(const u of lessons){
  const ids=u.words.map(w=>phonicsWordId(w.en));
  const questions=assignedQuestions({scope:{courseId:'fp-pilot',unitIds:[u.id]},wordIds:ids,activities:[{id:'pattern-sort',count:16}]});
  assert.deepEqual(questions.map(q=>q.wordId),ids);
  for(const q of questions){assert.ok(q.pattern.options.includes(q.pattern.answer));assert.equal(new Set(q.pattern.options).size,q.pattern.options.length);assert.ok(q.pattern.options.length>=2);assert.equal(patternSortQuestion('FP1',q.wordId),null);}
 }
 const q=(u,w)=>patternSortQuestion(u,phonicsWordId(w));
 assert.equal(q('FP3','box').answer,'短 o');
 assert.equal(q('FP8','cure').answer,'-ure 結尾');
 assert.equal(q('FP10','drink').answer,'dr');assert.match(q('FP10','drink').prompt,/開頭/);
 assert.equal(q('FP10','lunch').answer,'ch');assert.match(q('FP10','lunch').prompt,/結尾/);
 assert.equal(q('FP10','three').answer,'thr');
 for(const w of ['book','cook','moon','spoon']){assert.equal(q('FP11',w).answer,'oo');assert.match(q('FP11',w).explain,/ʊ.*uː/);}
 assert.equal(q('FP12','hair').answer,'air');assert.equal(q('FP12','desert').answer,'er');
 assert.throws(()=>assignedQuestions({scope:{unitIds:['FP3']},wordIds:['w-ph-cat'],activities:[{id:'pattern-sort',count:1}]}),/沒有核定/);
});
