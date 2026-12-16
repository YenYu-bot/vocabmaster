const test = require('node:test');
const assert = require('node:assert/strict');
const mod = import('../modules/syllables.js');

test('只用核對過的分組；不拿舊字卡的猜測來出題', async () => {
  const {teachingSpellingBlocks: blocks} = await mod;
  for (const [en,expected] of [
    ['banana',['ba','na','na']], ['Cabin',['Cab','in']], ['planet',['plan','et']],
    ['watermelon',['wa','ter','mel','on']], ['basketball',['bas','ket','ball']],
    ['pencil',['pen','cil']], ['people',['peo','ple']], ['jacket',['jack','et']],
    ['station',['sta','tion']], ['playing',['play','ing']],
  ]) assert.deepEqual(blocks(en),expected,en);
  for (const en of ['cat','smile','ice cream','T-shirt','e-mail','color / colour','region','real','chocolate','__proto__']) assert.equal(blocks(en),null,en);
});

test('積木不足補整字，限制題數且不重複或漏掉單字', async () => {
  const {planBlockPractice: plan} = await mod;
  const words=['cat','rain','banana','ship','book','cabin','ice cream','T-shirt','planet','region'].map(en=>({en}));
  const result=plan(words,10);
  assert.equal(result.blocks,3);
  assert.equal(result.fills,7);
  assert.equal(new Set(result.questions.map(x=>x.word)).size,10);
  assert.deepEqual(plan(words,5).questions.map(q=>q.type),['blocks','blocks','blocks','fill','fill']);
  assert.equal(plan(words,20).questions.length,10);
  const only=words.filter(w=>w.en==='cat'||w.en==='T-shirt');
  assert.deepEqual(plan(only,10),{blocks:0,fills:2,questions:only.map(word=>({word,type:'fill'}))});
  assert.equal(plan([],10).questions.length,0);
  assert.equal(plan(words,10,()=>false).fills,10);
});
