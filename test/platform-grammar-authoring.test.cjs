const {test}=require('node:test'),assert=require('node:assert/strict');
const Q={q:'We ＿＿ ready.',opts:['are','is'],ans:0,analysis:'We 用 are。',difficulty:'易'};
test('grammar validation, exact duplicate skip, conflict and incomplete source blocked',async()=>{
 const {grammarImportPlan,reviewGrammarText,grammarSetFields}=await import('../platform/features/grammar-authoring.mjs');
 assert.deepEqual(grammarImportPlan([Q],[Q]),{added:[],duplicates:1});
 assert.throws(()=>grammarImportPlan([Q],[{...Q,ans:1}]),/不同答案/);
 assert.throws(()=>grammarImportPlan([], [{...Q,opts:['are','are']}]),/不重複/);
 assert.throws(()=>grammarSetFields({name:' '}),/必填/);
 assert.throws(()=>reviewGrammarText('（　）We ___ ready.\n（A）are（B）is\n答案：（A）\n（　）I ___ here.\n（A）am（B）is'),/格式不完整/);
 assert.equal(reviewGrammarText('（　）We ＿＿ ready.\n（A）are（B）is\n答案：（A）\n解析：We 用 are。').length,1);
 const inline=reviewGrammarText('（　）We ___ ready.（A）are（B）is\n答案：（A）\n（　）I ___ here.（A）am（B）is\n答案：（A）');
 assert.deepEqual(inline.map(q=>q.q),['We ___ ready.','I ___ here.']);
 assert.throws(()=>reviewGrammarText('（　）We ___ ready.\n（A）are（C）is\n答案：（C）'),/格式不完整/);
});
test('synthetic shared grammar bank uses revision, checks stale snapshot, duplicates skip and preserves old scoring',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs'),{grammarVersion}=await import('../platform/features/grammar-authoring.mjs');
 const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const ad=createAdapter('synthetic',{storage,today:()=> '2026-12-25',now:()=>Date.now(),strict:true});ad.signIn('demo-t1');
 const created=await ad.createGrammarSet({name:'合成文法'});
 const before=grammarVersion(created);assert.deepEqual(await ad.importGrammarQuestions(created.id,[Q],before),{added:1,duplicates:0});
 await assert.rejects(ad.importGrammarQuestions(created.id,[Q],before),e=>e.reason==='stale-grammar');
 const read=async()=> (await ad.getGrammarSets()).find(s=>s.id===created.id);
 let s=await read();assert.equal(s.count,1);assert.equal(s.grammarRevision,1);
 assert.deepEqual(await ad.importGrammarQuestions(s.id,[Q],grammarVersion(s)),{added:0,duplicates:1});assert.equal((await read()).grammarRevision,1);
 await assert.rejects(ad.deleteGrammarSet(s.id,before),e=>e.reason==='stale-grammar');
 await ad.deleteGrammarQuestion(s.questions[0].id,{setId:s.id,expectedVersion:grammarVersion(s)});s=await read();assert.equal(s.count,0);assert.equal(s.grammarRevision,2);
 await ad.deleteGrammarSet(s.id,grammarVersion(s));assert.equal(await read(),undefined);
});
