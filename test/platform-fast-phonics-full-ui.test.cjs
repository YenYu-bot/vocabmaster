const {test}=require('node:test');
const assert=require('node:assert/strict');
test('full pilot storage never reads or removes original mode keys',async()=>{
  const {scopedStorage,keysWithPrefix}=await import('../platform/data/store.mjs');
  const m=new Map([['bhcsPlatform.v1.session','old']]), src={get length(){return m.size},key:i=>[...m.keys()][i],getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
  const iso=scopedStorage(src,'fp12.');
  assert.equal(iso.getItem('bhcsPlatform.v1.session'),null);
  iso.setItem('bhcsPlatform.v1.session','new');
  assert.equal(src.getItem('bhcsPlatform.v1.session'),'old');
  assert.equal(iso.eventKey('bhcsPlatform.v1.session'),'fp12.bhcsPlatform.v1.session');
  assert.deepEqual(keysWithPrefix(iso,'bhcsPlatform.v1.'),['bhcsPlatform.v1.session']);
  iso.removeItem('bhcsPlatform.v1.session');assert.equal(src.getItem('bhcsPlatform.v1.session'),'old');
});
test('full pilot exposes only implemented, lesson-appropriate activities and no ambiguous audio',async()=>{
  const {WORDS}=await import('../platform/data/synthetic-seed.mjs');
  const {buildFastPhonicsFullPilot}=await import('../platform/data/fast-phonics-full-pilot.mjs');
  const {pilotActivities,letterTiles,validPilotUnit}=await import('../platform/features/full-pilot-ui.mjs');
  const {changePairs}=await import('../platform/features/assigned-activities.mjs');
  const {course,newWords}=buildFastPhonicsFullPilot(WORDS);
  const all=[...WORDS,...newWords];
  for(const u of course.units){
    assert.equal(validPilotUnit(u,all),true);
    assert.equal(validPilotUnit(u,all.filter(w=>w.id!==u.groups[0].wordIds[0])),false);
    const ids=u.groups[0].wordIds, a=pilotActivities(u,true).map(x=>x.id);
    assert.ok(a.includes('meaning')&&a.includes('build'));
    assert.equal(a.includes('change'),['FP1','FP2','FP4'].includes(u.id));
    if(['FP8','FP12'].includes(u.id)){assert.ok(!a.includes('listen')&&!a.includes('dictation'));}
    for(const id of ids){const {en}=all.find(w=>w.id===id);assert.equal(letterTiles(en).join(''),en);}
  }
  assert.deepEqual(letterTiles('chicken'),['ch','i','ck','e','n']);
  const ids=['big','pig','fix','six','in','bug','bun','bin'].map(w=>'w-ph-'+w);
  for(const p of changePairs(ids)){assert.ok(!['w-ph-fix','w-ph-six','w-ph-in'].some(id=>id===p.fromId||id===p.wordId));assert.equal(p.fromId.at(-2),p.wordId.at(-2));}
  assert.ok(changePairs(ids).some(p=>p.fromId==='w-ph-bug'&&p.wordId==='w-ph-bun'));
});
