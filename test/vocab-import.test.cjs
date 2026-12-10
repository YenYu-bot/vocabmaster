const { test }=require('node:test');
const assert=require('node:assert/strict');
const f=import('../modules/vocab-import.js');
const row=(...text)=>({type:'row',children:text.map(text=>({type:'cell',text}))});
const table=(...children)=>({type:'table',children});

test('Word table pairs across side-by-side columns; preserves phrases and missing answers', async()=>{
  const {wordGroups,quality}=await f;
  const [g]=wordGroups([{type:'paragraph',text:'Unit 2 單字卷'},
    table(row('1.','小孩','kid / child','4.','果園','orchard'),
      row('2.','搭公車；','搭車','take a bus','5.','啄木鳥',''),
      row('3. 保持安靜','be quiet','提早到達','arrive early'))]);
  assert.equal(g.title,'Unit 2');
  assert.deepEqual(g.rows.map(r=>[r.en,r.zh]),[['kid / child','小孩'],['orchard','果園'],['take a bus','搭公車；搭車'],['','啄木鳥'],['be quiet','保持安靜'],['arrive early','提早到達']]);
  assert.equal(g.rows.filter(quality).length,2);
});

test('PDF preserves two columns and Chinese wrapped above and below the question',async()=>{
  const {pdfGroup}=await f;
  const t=(x,y,str,w=20)=>({str,width:w,transform:[1,0,0,1,x,y]});
  const tokens=[t(20,155,'Unit 3'),t(20,100,'1.'),t(58,113,'（接在後面）',56),t(60,85,'機會'),t(170,100,'turn'),
    t(20,60,'2.'),t(60,60,'風箏'),t(170,60,'kite'),t(240,100,'3.'),t(280,100,'橘子'),t(390,100,'orange'),
    t(240,60,'4.'),t(280,60,'雞蛋'),t(390,60,'egg')];
  const rules=[125,80,40].map(y=>({l:12,r:480,y}));
  const g=pdfGroup(tokens,1,rules);
  assert.deepEqual(g.rows.map(r=>[r.en,r.zh]),[['turn','（接在後面）機會'],['kite','風箏'],['orange','橘子'],['egg','雞蛋']]);
  assert.ok(pdfGroup(tokens,1).rows.every(r=>r.note||!r.en));
});

test('import plan rejects invalid/uncertain rows and never overwrites an existing or conflicted answer',async()=>{
  const {planRows}=await f;
  const r=planRows([{en:'APPLE',zh:'蘋果'},{en:'pear',zh:'水梨'},{en:'pear',zh:'梨'},
    {en:'TAXI',zh:'計程車'},{en:' taxi ',zh:'計程車'},{en:'bus',zh:''},{en:'car',zh:'車',note:'需核對'},
    {en:'van',zh:'<不允許>'}], [{en:'apple',zh:'蘋果'}]);
  assert.deepEqual(r,{added:[{en:'TAXI',zh:'計程車'}],duplicates:2,conflicts:2,invalid:3});
});
