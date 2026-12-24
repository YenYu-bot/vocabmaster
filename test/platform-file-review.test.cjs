const test=require('node:test'),assert=require('node:assert/strict');
test('既有 Word/PDF 解析保留題號、缺漏與人工核對，不把歧義當作可直接存',async()=>{
 const {fileReviewRows,fileGroupWarnings,fileRowProblem,meaningConflicts}=await import('../platform/features/file-review.mjs');
 const {pdfGroup,wordGroups}=await import('../modules/vocab-import.js');
 const {masked,rulers}=require('./fixtures/pdf-coverage.cjs');
 const pdf=pdfGroup(masked,2,rulers);
 assert.match(fileGroupWarnings(pdf).join(''),/尚未配對題號：第 2 欄 3/);
 assert.ok(fileReviewRows(pdf).some(r=>r.en==='woman / women'&&fileRowProblem(r)));
 const row=(...text)=>({type:'row',children:text.map(text=>({type:'cell',text}))});
 const [doc]=wordGroups([{type:'paragraph',text:'Unit 2 單字卷'},{type:'table',children:[row('1.','果園','orchard'),row('2.','燈籠','')]}]);
 const rows=fileReviewRows(doc);assert.equal(rows.length,2);assert.equal(rows[1].en,'');assert.match(fileRowProblem(rows[1]),/缺少英文/);
 assert.match(fileRowProblem({file:true,en:'orchard',zh:'果園',note:'來源錯位',reviewed:false}),/原始配對待確認/);
 assert.equal(fileRowProblem({file:true,en:'orchard',zh:'果園',note:'來源錯位',reviewed:true}),'');
 assert.equal(meaningConflicts([{en:'Spring',zh:'春天'},{en:'spring',zh:'彈簧'}],[]).size,2);
 assert.equal(meaningConflicts([{en:'cat',zh:'貓'}],[{en:'CAT',zh:'貓'}]).size,0);
 assert.equal(meaningConflicts([{en:'cat',zh:'狗'}],[{en:'CAT',zh:'貓'}]).size,1);
});
