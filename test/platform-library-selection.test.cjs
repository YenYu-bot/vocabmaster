const test=require('node:test'),assert=require('node:assert/strict');
const M=import('../platform/features/library-selection.mjs');
const S=import('../platform/data/synthetic-seed.mjs');
const F=import('../platform/data/fast-phonics-full-pilot.mjs');
const R=()=>[
 {id:'a',name:'A',classIds:['c'],units:[{id:'u',groups:[{rule:'a',wordIds:['a','shared','spring1']}]}]},
 {id:'b',name:'B',classIds:['c'],units:[{id:'u',groups:[{rule:'b',wordIds:['b','shared','spring2','hidden']}],roles:{hidden:'challenge'}}]},
 {id:'other',name:'Other',classIds:['d'],units:[{id:'u',groups:[{wordIds:['private']}]}]},
];
const W=()=>[
 {id:'a',cid:'a',en:'cat'},{id:'b',cid:'b',en:'dog'},{id:'shared',cid:'a',en:'cake'},
 {id:'spring1',cid:'a',en:'spring',zh:'春天'},{id:'spring2',cid:'b',en:'spring',zh:'彈簧'},
 {id:'hidden',cid:'b',en:'challenge'},{id:'private',cid:'other',en:'private'}
];
test('same unit ID across books, cross-book shared word and same spelling different sense',async()=>{
 const m=await M, c=m.libraryCatalog({classId:'c',courses:R(),words:W()});
 assert.deepEqual(c.map(x=>x.id),['a','b']);
 let p=m.setLibraryScope(c,[],{courseId:'a',on:true});
 p=m.setLibraryScope(c,p,{courseId:'b',unitId:'u',on:true});
 let s=m.librarySelection(c,p);
 assert.deepEqual(s.ids,['a','shared','spring1','b','spring2']);
 assert.deepEqual(s.sources.get('shared'),[{courseId:'a',unitId:'u'},{courseId:'b',unitId:'u'}]);
 assert.equal(s.units.length,2);
 p=m.setLibraryScope(c,p,{courseId:'a',unitId:'u',on:false});
 s=m.librarySelection(c,p);
 assert.deepEqual(s.ids,['b','shared','spring2']);
 assert.deepEqual(s.sources.get('shared'),[{courseId:'b',unitId:'u'}]);
 assert.deepEqual(m.librarySelection(c,m.removeLibraryWord(c,p,'shared')).ids,['b','spring2']);
});
test('reject other class, hidden challenge, unrecognized, old and duplicate picks; class switch',async()=>{
 const m=await M, c=m.libraryCatalog({classId:'c',courses:R(),words:W()});
 const p=[['a','u','a'],['a','u','a'],['a','u','private'],['other','u','private'],['b','u','hidden'],['a','a'],['a','u','nope']];
 assert.deepEqual(m.cleanLibraryPicks(c,p),[['a','u','a']]);
 assert.deepEqual(m.cleanLibraryPicks(m.libraryCatalog({classId:'d',courses:R(),words:W()}),[['a','u','a']]),[]);
 assert.deepEqual(m.libraryCatalog({courses:R(),words:W()}),[]);
 assert.deepEqual(m.setLibraryScope(c,[],{courseId:'other',on:true}),[]);
});
test('Fast Phonics original screenshot word families all 12 lessons exactly 16 unique words; preserve original print order',async()=>{
 const m=await M,{WORDS}=await S,{buildFastPhonicsFullPilot}=await F;
 const {course,newWords}=buildFastPhonicsFullPilot(WORDS), words=[...WORDS,...newWords];
 const c=m.libraryCatalog({classId:'demo-A',courses:[course],words});
 const map=new Map(words.map(w=>[w.id,w.en]));
 assert.equal(c[0].units.length,12);
 for(const u of c[0].units){
  assert.equal(u.printed.length,16,u.id);
  assert.deepEqual(new Set(u.groups.flatMap(g=>g.ids)),new Set(u.printed),u.id);
  assert.equal(u.groups.flatMap(g=>g.ids).length,16,u.id);
  assert.notEqual(u.groups[0].rule,'原書順序',u.id+' screenshot families available');
 }
 assert.deepEqual(c[0].units[0].groups.map(g=>[g.rule,g.ids.map(x=>map.get(x))]),[
 ['-ag',['bag','rag']],['-at',['bat','cat','hat']],['-an',['can','man','fan']],['-ap',['cap','map','lap']],['-ad',['dad','sad','bad']],['-am',['ham','jam']]
 ]);
 assert.deepEqual(c[0].units[0].printed.map(x=>map.get(x)),'bag bat can cap cat dad ham jam man map rag sad bad fan hat lap'.split(' '));
 const p=m.setLibraryScope(c,[],{courseId:course.id,unitId:c[0].units[0].id,ids:c[0].units[0].groups[0].ids,on:true});
 assert.deepEqual(m.librarySelection(c,p).ids.map(x=>map.get(x)),['bag','rag']);
 // Changed material won't be hidden/replaced by hardcoded display data.
 const altered=words.filter(w=>w.en!=='bag');
 const cc=m.libraryCatalog({classId:'demo-A',courses:[course],words:altered});
 assert.equal(cc[0].units[0].printed.length,15);
 assert.equal(cc[0].units[0].groups[0].rule,'原書順序');
});
