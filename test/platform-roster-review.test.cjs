const test=require('node:test'),assert=require('node:assert/strict');
test('Excel名單座號、標題、空行、既有學號與同名都保留給老師確認',async()=>{
 const {rosterRows,rosterProblems}=await import('../platform/features/roster-review.mjs');
 const rows=rosterRows('座號\t姓名\n1\t合成新生\n\n2, 合成學生甲\n3\t合成新生\n4\t合成舊生 bhcs0001\n5\n6\t合成新生二\t備註');
 assert.deepEqual(rows.map(r=>[r.line,r.name,r.id]),[[2,'合成新生',''],[4,'合成學生甲',''],[5,'合成新生',''],[6,'合成舊生','bhcs0001'],[7,'',''],[8,'合成新生二','']]);
 const problems=rosterProblems(rows,[{id:'demo-s1',name:'合成學生甲',classes:['demo-A']}],'demo-A');
 assert.match(problems[1].warnings.join(''),/此班已有/);assert.match(problems[2].warnings.join(''),/同名/);
 assert.match(problems[3].errors.join(''),/既有正式學號/);assert.ok(problems[4].errors.length);assert.match(problems[5].warnings.join(''),/多欄/);
 assert.equal(rosterProblems(rows,[{id:'demo-s1',name:'合成學生甲',classes:['demo-B']}],'demo-A')[1].warnings.length,0);
});
