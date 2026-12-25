const test=require('node:test'),assert=require('node:assert/strict');
const S=import('../platform/data/synthetic-seed.mjs'),F=import('../platform/data/fast-phonics-full-pilot.mjs'),A=import('../platform/original-practice/adapter.mjs');
test('original preview: original 10-book shell, 12 lessons loaded from authorized class canon, no publisher files',async()=>{
 const {WORDS}=await S,{buildFastPhonicsFullPilot}=await F,{originalPreviewData,originalStorageKey}=await A;
 const {course,newWords}=buildFastPhonicsFullPilot(WORDS),words=[...WORDS,...newWords];
 const m=originalPreviewData({classId:'demo-A',courses:[course],words});
 assert.equal(m.data.books.length,10);assert.equal(m.data.books.filter(b=>!b.locked).length,1);
 assert.equal(m.data.units.length,12);assert.equal(m.data.units.flatMap(u=>u.w).length,192);
 assert.equal(m.data.units[0].w.filter(w=>w[1]>=0).length,16);
 assert.equal(new Set(m.data.units[0].w.map(w=>w[5])).size,16);
 assert.ok(m.images.every(x=>x.startsWith('<svg')||x.startsWith('<span class="unit1-art"')));
 const first=m.data.units[0],w=first.w[0];
 const loaded=originalPreviewData({classId:'demo-A',courses:[course],words,saved:{picks:[[course.id,first.sourceUnitId,w[5]],['other',first.sourceUnitId,w[5]]]}});
 assert.equal(loaded.saved.sel.length,1);assert.equal(loaded.saved.off.length,15);
 assert.equal(originalPreviewData({classId:'demo-B',courses:[course],words}).data.units.length,0);
 assert.notEqual(originalStorageKey('a','b'),originalStorageKey('a','c'));
 assert.notEqual(originalStorageKey('a','b'),originalStorageKey('other','b'));
});
