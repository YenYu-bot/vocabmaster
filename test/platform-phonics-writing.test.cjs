const test=require('node:test'),assert=require('node:assert/strict');
test('四線格保留原課寫字板堂次、大小寫和班級教材，不混入未見挑戰',async()=>{
 const {GLYPHS,writingTargets}=await import('../platform/features/phonics-writing.mjs'),{PHONICS_DATA,phonicsWords,phonicsCourses}=await import('../platform/data/phonics-lessons.mjs'),{lessonSet}=await import('../platform/features/phonics-route.mjs');
 assert.equal(Object.keys(GLYPHS).length,52);for(const c of 'AaGgPpQqZz')assert.ok(GLYPHS[c]);
 const ws=phonicsWords(),courses=phonicsCourses(Array.from({length:5},()=>['A']));
 const L=n=>({n,data:PHONICS_DATA[n-1],set:lessonSet(n,courses,ws)});
 assert.deepEqual(writingTargets(L(1),ws).filter(t=>t.kind==='letter').map(t=>t.text),['Aa','Bb','Cc','Dd']);
 assert.deepEqual(writingTargets(L(7),ws).filter(t=>t.kind==='letter').map(t=>t.text),['Yy','Zz']);
 assert.equal(writingTargets(L(8),ws).length,26);
 assert.deepEqual(writingTargets(L(16),ws),[]);assert.deepEqual(writingTargets(L(24),ws),[]);assert.deepEqual(writingTargets(L(38),ws),[]);assert.deepEqual(writingTargets(L(39),ws),[]);assert.deepEqual(writingTargets(L(40),ws),[]);
 assert.equal(PHONICS_DATA.filter(d=>writingTargets(L(d.n),ws).length).length,35);
 for(const d of PHONICS_DATA){const l=L(d.n);for(const t of writingTargets(l,ws).filter(t=>t.kind==='word')){assert.ok(l.set.all.includes(t.id));assert.ok(t.text.length<=(d.n<=16?6:10));assert.ok(!l.set.unit.challenge.includes(t.text));}}
 assert.deepEqual(writingTargets({...L(9),set:null},ws),[]);
 assert.deepEqual(writingTargets({...L(9),set:{...L(9).set,all:[]}},ws),[]);
});
