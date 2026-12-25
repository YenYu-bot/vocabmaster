const test=require('node:test'),assert=require('node:assert/strict');
test('原教案16堂84聲音文字卡，僅本班可見原例字，未有授權錄音絕不取 clip',async()=>{
 const {SOUND_CARDS,SOUND_CARD_SOURCE}=await import('../platform/data/phonics/sound-cards.mjs'),{PHONICS_DATA,phonicsWords,phonicsCourses}=await import('../platform/data/phonics-lessons.mjs'),{lessonSet}=await import('../platform/features/phonics-route.mjs'),{soundCardsOf,canDemonstrateWord}=await import('../platform/features/phonics-sound-cards.mjs');
 assert.equal(SOUND_CARD_SOURCE,'4d6c1c88be1754a8a3692a9379510ba213863afb');assert.equal(Object.keys(SOUND_CARDS).length,16);assert.equal(Object.values(SOUND_CARDS).flat().length,84);assert.ok(!JSON.stringify(SOUND_CARDS).includes('"clips"'));
 const words=phonicsWords(),courses=phonicsCourses(Array.from({length:5},()=>['A']));
 for(const data of PHONICS_DATA){const L={n:data.n,data,set:lessonSet(data.n,courses,words)},cs=soundCardsOf(L,words);assert.equal(cs.length,SOUND_CARDS[data.n]?.length||0);for(const c of cs){assert.ok(c.label&&c.ipa&&c.mouth&&c.note);assert.ok(c.examples.every(w=>L.set.all.includes(w.id)));assert.ok(c.examples.every(w=>w.canSpeak===canDemonstrateWord(w.en)));}}
 assert.deepEqual(soundCardsOf({n:17,data:PHONICS_DATA[16],set:null},words),[]);
 assert.equal(soundCardsOf({n:17,data:PHONICS_DATA[16],set:{all:[]}},words)[0].examples.length,0);
 for(const x of ['a','I','the','use','desert','read','wind','a_e','sh-'])assert.equal(canDemonstrateWord(x),false);
 assert.equal(canDemonstrateWord('cake'),true);
 const oo=SOUND_CARDS[31].filter(x=>x.label==='oo');assert.deepEqual(oo.map(x=>x.ipa),['u','ʊ']);
 assert.ok(!SOUND_CARDS[32][0].note.includes('按「聽'));
});
