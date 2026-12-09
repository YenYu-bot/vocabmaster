const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {prepareClassSummaryPreview,currentTaipeiDay}=require('../tools/class-summary-preview.cjs');
const x='國中-國一_英文',y='國中-國二',student='bhcs00001';
const dest=(c,d)=>'vm_class_progress/'+c+'/days/'+d+'/students/'+student;
function fixture(){
  return {
    accounts:{[student]:{role:'student',name:'不應出現在輸出的合成姓名',classes:[x,y]}},
    users:{[student]:{daily_progress:{
      [x+'_2026-12-19']:{quizDone:true,finalPct:0},
      [x+'_2026-12-18']:{quizDone:true,finalPct:70},
      [x+'_2027-01-01']:{quizDone:true,finalPct:0,notebook:['private']},
      [y+'_2027-01-01']:{quizDone:true},
      [x+'_2027-01-02']:{quizDone:true,finalPct:100},
      ['2027-01-01']:{quizDone:true,finalPct:99},
      [x+'_2026-12-31']:{quizDone:true,finalPct:65},
      [y+'_2026-12-30']:{studyDone:true},
      [y+'_2026-12-29']:{quizStarted:true},
      [y+'_2026-12-28']:{},
      [y+'_2026-02-30']:{quizDone:true},
      ['已離開班_2027-01-01']:{quizDone:true},
    }}},
    existingSummaries:{[dest(x,'2026-12-31')]:{status:'completed',accuracy:80}},
  };
}
test('14 天含啟用日，跨年；紀錄格式固定且不猜測班籍或答對率',()=>{
  const input=fixture(), original=structuredClone(input);
  const r=prepareClassSummaryPreview(input,'2027-01-01');
  assert.deepEqual(r.window,{from:'2026-12-19',through:'2027-01-01'});
  assert.equal(Object.keys(r.counts.days).length,14);
  const byPath=Object.fromEntries(r.plan.map(x=>[x.path,x.summary]));
  assert.deepEqual(byPath[dest(x,'2027-01-01')],{status:'completed',accuracy:0});
  assert.deepEqual(byPath[dest(y,'2027-01-01')],{status:'completed'});
  assert.deepEqual(byPath[dest(y,'2026-12-30')],{status:'studied'});
  assert.deepEqual(byPath[dest(y,'2026-12-29')],{status:'study'});
  assert.equal(byPath[dest(x,'2026-12-31')],undefined);
  assert.equal(r.counts.newSummaries,5);
  assert.equal(r.counts.completedWithoutAccuracy,1);
  assert.deepEqual(r.counts.skipped,{unrecognizedStudent:0,ambiguousClass:1,invalidKey:1,outsideWindow:2,notCurrentClass:1,noProgress:1,alreadyExists:1,existingDiffers:1});
  assert.deepEqual(input,original);
  input.accounts[student].classes.reverse();
  assert.deepEqual(prepareClassSummaryPreview(input,'2027-01-01'),r);
});
test('拒絕不存在的日期或缺少既有摘要資料；預設日期按台灣換日',()=>{
  assert.throws(()=>prepareClassSummaryPreview(fixture(),'2027-02-29'),/有效/);
  const input=fixture();delete input.existingSummaries;
  assert.throws(()=>prepareClassSummaryPreview(input,'2027-01-01'),/existingSummaries/);
  assert.equal(currentTaipeiDay(new Date('2026-12-31T16:01:00Z')),'2027-01-01');
});
test('本機 CLI 只輸出摘要統計，不會列出學號、姓名或文件路徑',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vm-summary-'));
  try{
    const file=path.join(dir,'fixture.json');
    fs.writeFileSync(file,JSON.stringify(fixture()));
    const r=spawnSync(process.execPath,[path.resolve(__dirname,'../tools/class-summary-preview.cjs'),file,'2027-01-01'],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).counts.newSummaries,5);
    assert.doesNotMatch(r.stdout,/bhcs00001|合成姓名|vm_class_progress|private/);
    assert.deepEqual(fs.readdirSync(dir),['fixture.json']);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
