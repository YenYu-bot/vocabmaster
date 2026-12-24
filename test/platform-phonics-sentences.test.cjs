const test=require('node:test'),assert=require('node:assert/strict');
test('399 original lesson sentences preserved, only assigned sentence lessons, no unseen transfer sentences in normal reading',async()=>{
 const {SENTENCES,SENTENCE_SOURCE,SIGHT_FROM}=await import('../platform/data/phonics/sentences.mjs');
 const {lessonSentences,sentenceParts,sentencePlayback}=await import('../platform/features/phonics-sentences.mjs');
 const {PHONICS_DATA}=await import('../platform/data/phonics-lessons.mjs');
 assert.equal(SENTENCE_SOURCE,'4d6c1c88be1754a8a3692a9379510ba213863afb');assert.equal(Object.values(SENTENCES).flat().length,399);assert.equal(Object.keys(SENTENCES).length,31);
 assert.equal(SENTENCES[9][0],'The cat is sad.');
 assert.equal(SENTENCES[39].length,8);
 for(let n=1;n<=40;n++){const L={n,set:{all:[]},data:PHONICS_DATA[n-1]};assert.equal(lessonSentences(L).length>0,n>=9&&n<=39);assert.deepEqual(lessonSentences({...L,set:null}),[]);for(const text of lessonSentences(L))assert.equal(sentenceParts(text,L,[]).map(x=>x.text).join(''),text);}
 const L={n:9,set:{all:['w-ph-cat']},data:PHONICS_DATA[8]},words=[{id:'w-ph-cat',en:'cat'},{id:'w-ph-is',en:'is'}];
 const parts=sentenceParts(SENTENCES[9][0],L,words);assert.ok(parts.find(x=>x.text==='cat').target);assert.equal(parts.find(x=>x.text==='is').target,false);assert.equal(parts.find(x=>x.text==='The').sight,false);
 assert.equal(sentenceParts(SENTENCES[9][0],{...L,n:16},words).find(x=>x.text==='The').sight,true);
 assert.equal(SIGHT_FROM.the,16);assert.equal(sentencePlayback('A','A rat sat.'),'A rat sat.');assert.equal(sentencePlayback('read','I read a book.'),'I read a book.');assert.equal(sentencePlayback('cat','The cat is sad.'),'cat');
});
