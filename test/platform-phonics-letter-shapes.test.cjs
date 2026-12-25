const test=require('node:test'),assert=require('node:assert/strict');
test('大小寫配對逐堂來源，易混字母限第7堂，題目不重複且含真正易混對照',async()=>{
 const {caseLetters,confusionLetters,letterShapeQuestions}=await import('../platform/features/phonics-letter-shapes.mjs');
 const {PHONICS_DATA}=await import('../platform/data/phonics-lessons.mjs');
 for(let n=1;n<=40;n++){
  const L={n,data:PHONICS_DATA[n-1],set:{all:[]}},letters=caseLetters(L),qs=letterShapeQuestions(L,'case',()=>.4);
  assert.equal(letters.length,n<=6?4:n===7?2:n===8?26:0);
  assert.equal(qs.length,letters.length);assert.equal(new Set(qs.map(q=>q.letter)).size,letters.length);
  for(const q of qs){assert.ok(q.options.includes(q.letter));assert.ok(q.options.every(x=>letters.includes(x)));assert.equal(new Set(q.options).size,q.options.length);assert.equal(q.uppercase,q.letter.toUpperCase());}
  assert.equal(confusionLetters(L).length,n===7?4:0);assert.equal(letterShapeQuestions({...L,set:null},'case').length,0);
 }
 const L={n:7,data:PHONICS_DATA[6],set:{}},qs=letterShapeQuestions(L,'confuse',()=>.3);
 assert.deepEqual(qs.map(q=>q.letter).sort(),['b','d','g','j','m','n','p','q']);
 for(const q of qs){const g=confusionLetters(L).find(g=>g.letters.includes(q.letter));assert.ok(g.letters.every(c=>q.options.includes(c)));assert.equal(q.options.length,4);assert.ok(q.tip);}
 assert.deepEqual(letterShapeQuestions({...L,set:null},'confuse'),[]);
});
