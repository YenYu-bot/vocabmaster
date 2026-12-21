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

test('conflicting meanings are listed row by row, the same way the import plan blocks them',async()=>{
  const {conflictNotes,planRows}=await f;
  const spring1={en:'spring',zh:'春天',selected:true}, spring2={en:'Spring',zh:'彈簧',selected:true};
  const apple={en:'apple',zh:'蘋果果',selected:true}, pear={en:'pear',zh:'梨',selected:true}, off={en:'kite',zh:'鳥',selected:false};
  const existing=[{en:'apple',zh:'蘋果'},{en:'kite',zh:'風箏'}];
  const rows=[spring1,spring2,apple,pear,off];
  const notes=conflictNotes(rows,existing);
  assert.deepEqual([...notes.keys()],[apple,spring1,spring2]);
  assert.deepEqual(notes.get(spring1),{kind:'file',meanings:['春天','彈簧']});
  assert.deepEqual(notes.get(apple),{kind:'existing',zh:'蘋果'});
  // 計數和逐筆清單一致：三筆衝突、只新增 pear；取消勾選其中一個 spring 後另一個就能新增
  assert.equal(planRows(rows.filter(r=>r.selected),existing).conflicts,notes.size);
  spring2.selected=false;
  assert.ok(!conflictNotes(rows,existing).has(spring1));
  assert.deepEqual(planRows(rows.filter(r=>r.selected),existing).added.map(r=>r.en),['spring','pear']);
});

test('slash answers wait for the teacher to choose split or accept both spellings',async()=>{
  const {quality,splitRow,variantAnswer,planRows}=await f;
  assert.match(quality({en:'woman / women',zh:'女人'}),/有 2 個英文答案/);
  assert.equal(quality({en:'color/colour',zh:'顏色',multi:'variants'}),'');
  assert.equal(quality({en:'color / ',zh:'顏色',multi:'variants'}),'字形或配對需確認');
  assert.equal(variantAnswer('color/ colour'),'color / colour');
  const parts=splitRow({en:'woman / women',zh:'女人',source:'第 3 題',selected:true});
  assert.deepEqual(parts.map(r=>[r.en,r.zh,r.source,r.selected]),[['woman','女人','第 3 題 · 拆分 1/2',false],['women','女人','第 3 題 · 拆分 2/2',false]]);
  assert.deepEqual(planRows([{en:'color / colour',zh:'顏色',multi:'variants'},{en:'woman / women',zh:'女人'}],[]),
    {added:[{en:'color / colour',zh:'顏色'}],duplicates:0,conflicts:0,invalid:1});
});

test('PDF coverage identifies the unmatched source marker even when an unnumbered row balances the total',async()=>{
  const {pdfGroup}=await f;
  const {rows,masked,rulers}=require('./fixtures/pdf-coverage.cjs');
  const first=pdfGroup(rows,2,rulers), balanced=pdfGroup(masked,2,rulers);
  assert.deepEqual(first.rows.map(r=>r.en),['pond','woman / women']);
  assert.deepEqual(balanced.rows.map(r=>r.en),['pond','woman / women','map']);
  const expected={page:2,unpaired:[{number:'3',column:2,occurrence:null}],numberingGap:false};
  assert.deepEqual(first.pdfCoverage,expected);
  assert.deepEqual(balanced.pdfCoverage,expected);
});

test('PDF coverage tracks repeated markers by position and does not label a numbering jump as a known omission',async()=>{
  const {pdfGroup}=await f;
  const {row,rulers,gap}=require('./fixtures/pdf-coverage.cjs');
  const duplicate=[
    ...row(20,620,'1.','池塘','pond'),
    ...row(20,590,'1.','女人',''),
    ...row(300,500,'1.','背包','backpack')
  ];
  const {pdfCoverage}=pdfGroup(duplicate,2,rulers);
  assert.deepEqual(pdfCoverage.unpaired,[
    {number:'1',column:1,occurrence:2},{number:'1',column:2,occurrence:null}
  ]);
  assert.equal(pdfCoverage.numberingGap,false);
  assert.deepEqual(pdfGroup(gap,3,rulers).pdfCoverage,{page:3,unpaired:[],numberingGap:true});
  assert.deepEqual(pdfGroup([],4).pdfCoverage,{page:4,unpaired:[],numberingGap:false});
});
