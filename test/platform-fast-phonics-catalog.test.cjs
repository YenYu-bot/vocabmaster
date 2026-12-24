const test = require('node:test'), assert = require('node:assert/strict');
const crypto = require('node:crypto');
const load = () => import('../platform/data/fast-phonics-catalog.mjs');
test('12頁印刷編號順序固定：192字、每頁16字、無重字或跨課加字，保留 June 大寫', async () => {
  const { FAST_PHONICS_WORD_LISTS: lists, fastPhonicsCatalog } = await load();
  const units = fastPhonicsCatalog();
  assert.equal(lists.length, 12);
  assert.equal(new Set(lists.flat().map(x => x.toLowerCase())).size, 192);
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(lists)).digest('hex'), '8e39a9919cb672fc95764ebf47f47b95395c27df63b51747dbb83898ba474c48');
  for (const [i,u] of units.entries()) {
    assert.equal(u.id, 'FP'+(i+1)); assert.equal(u.sourcePage, i+1); assert.ok(u.goal);
    assert.deepEqual(u.words.map(w=>w.en), lists[i]);
    assert.deepEqual(u.words.map(w=>w.number), Array.from({length:16},(_,j)=>j+1));
    assert.equal(new Set(u.plannedActivities).size, 5);
    assert.equal(u.soundScoring, 'not-enabled');
  }
  assert.equal(units[7].words[5].en,'June');
});
test('短母音的形狀分組正確，VC、ch、x 仍保留原教材且不當成三音 CVC', async () => {
  const { fastPhonicsCatalog } = await load(); const u = fastPhonicsCatalog();
  for(const [index,v] of [[0,'a'],[1,'i'],[2,'e'],[3,'u']]) {
    for(const w of u[index].words.filter(w=>w.rule==='short-'+v+'-cvc')) assert.match(w.en,new RegExp('^[b-df-hj-np-tv-z]'+v+'[b-df-hj-np-tv-z]$'));
  }
  assert.equal(u[1].words.find(w=>w.en==='in').rule,'short-i-vc');
  assert.equal(u[1].words.find(w=>w.en==='chin').rule,'short-i-digraph');
  assert.equal(u[1].words.find(w=>w.en==='six').rule,'short-i-x');
  assert.equal(u[2].words.find(w=>w.en==='fox').rule,'short-o-x');
  assert.equal(u[3].words.length, 16);
  for(const w of ['fan','fat','hat','help','milk','dance']) assert.ok(!u[3].words.some(x=>x.en===w));
});
test('母音拼法、音素與多音節例外分開：oo 拼法同組但讀音不同，use/desert 須語境', async () => {
  const { fastPhonicsCatalog } = await load(); const u=fastPhonicsCatalog();
  const word=(index,en)=>u[index].words.find(w=>w.en===en);
  for(const [i,v] of [[4,'a'],[5,'i'],[6,'o']]) {
    assert.ok(u[i].words.every(w=>new RegExp(v+'[^aeiou]+e$').test(w.en)));
    assert.ok(u[i].plannedActivities.includes('vowel-repair'));
  }
  for(const en of ['cure','pure','sure']) assert.equal(word(7,en).role,'contrast');
  assert.equal(word(7,'use').sound,'sense-required'); assert.equal(word(11,'desert').sound,'sense-required');
  assert.equal(word(10,'book').spellingFamily,'oo'); assert.equal(word(10,'moon').spellingFamily,'oo');
  assert.equal(word(10,'book').rule,word(10,'cook').rule); assert.equal(word(10,'moon').rule,word(10,'spoon').rule);
  assert.notEqual(word(10,'book').rule,word(10,'moon').rule);
  assert.equal(new Set(u[10].words.map(w=>w.spellingFamily)).size,4);
  assert.equal(word(8,'princess').syllables,2); assert.equal(word(11,'afternoon').syllables,3);
  assert.ok(u.slice(4).every(x=>!x.plannedActivities.includes('change')));
});
test('借用既有的字只保留原 ID，缺詞義不造字，不改 Unit1 試跑或正式資料', async () => {
  const { fastPhonicsCatalog, fastPhonicsInventory } = await load();
  const { phonicsWords }=await import('../platform/data/phonics-lessons.mjs');
  const { fastPhonicsPilotCourse, FAST_PHONICS_UNIT1_WORD_IDS }=await import('../platform/data/fast-phonics-pilot.mjs');
  const words=phonicsWords(), start=JSON.stringify(words), catalog=fastPhonicsCatalog(words), inventory=fastPhonicsInventory(words);
  const all=catalog.flatMap(u=>u.words);
  assert.deepEqual(catalog[0].words.map(w=>w.wordId), FAST_PHONICS_UNIT1_WORD_IDS);
  assert.equal(inventory.reduce((s,u)=>s+u.reused,0),165);
  assert.equal(inventory.flatMap(u=>u.missing).length,27);
  for(const w of all) if(w.wordId) assert.equal(words.filter(x=>x.id===w.wordId&&x.en.toLowerCase()===w.en.toLowerCase()).length,1);
  else assert.equal(w.meaningStatus,'missing');
  assert.equal(JSON.stringify(words), start);
  assert.equal(fastPhonicsPilotCourse().units.length,1);
  assert.equal(fastPhonicsCatalog([]).flatMap(u=>u.words).filter(w=>w.wordId).length,0);
});
