const test=require('node:test'),assert=require('node:assert/strict');
test('每個國高中合成單字的例句可唯一挖空，正確答案不留在提示中',async()=>{
 const {contextCloze,contextAnswer,contextCoverage}=await import('../platform/features/context-cloze.mjs');
 const {SECONDARY_PILOT_WORDS:w}=await import('../platform/data/secondary-pilot-seed.mjs');
 assert.equal(contextCoverage(w),36);
 for(const row of w){const q=contextCloze(row);assert.ok(q);assert.ok(![q.before,q.after,q.zh,q.pos].join(' ').toLowerCase().includes(row.en));assert.ok(contextAnswer(row,row.en));assert.ok(!contextAnswer(row,'wrong-answer'));}
});
test('語境題拒絕無例句、複數不明、重複或洩題的目標；明確別名才接受',async()=>{
 const {contextCloze,contextAnswer}=await import('../platform/features/context-cloze.mjs');
 const base={en:'woman',zh:'女人（單數）',pos:'n.',ex:'A woman is reading.',accept:[]};
 assert.ok(contextAnswer(base,'WOMAN'));assert.equal(contextAnswer(base,'women'),false);
 for(const r of [{...base,en:'woman / women'},{...base,ex:'These women are reading.'},{...base,ex:'A woman saw another woman.'},{...base,ex:''},{...base,zh:'woman 女人'},{...base,pos:''},{...base,en:'art',ex:'Art is a part of life.'}])assert.equal(contextCloze(r),null);
 const color={en:'color',zh:'顏色',pos:'n.',ex:'Choose a color.',accept:[{en:'colour',inSentence:true}]};
 assert.ok(contextAnswer(color,'colour'));assert.ok(!contextAnswer({...color,accept:[]},'colour'));
 assert.ok(!contextAnswer({...color,accept:[{en:'colour',inSentence:false}]},'colour'));
 assert.equal(contextCloze({...color,ex:'Choose a color or colour.'}),null);
});
