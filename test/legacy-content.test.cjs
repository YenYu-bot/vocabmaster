const test=require('node:test'),assert=require('node:assert/strict');
const m=import('../modules/legacy-content.js');
test('legacy ordinary courses retain support; source and destination of shared words cannot be edited',async()=>{
  const {assertLegacyEditable,assertLegacyReadable,assertNoGroupReferences}=await m;
  const ordinary={name:'Old',units:[{id:'u1',name:'U1'}]};
  assert.doesNotThrow(()=>assertLegacyEditable('plain',ordinary,{}));
  assert.doesNotThrow(()=>assertLegacyEditable('plain',ordinary,{s:{plain:[]}}));
  assert.throws(()=>assertLegacyEditable('plain',ordinary,{s:{plain:['other']}}),/新版整合教材/);
  assert.doesNotThrow(()=>assertLegacyReadable('plain',ordinary,{s:{plain:['other']}}));
  for(const [id,c,idx] of [['fp-pilot',ordinary,{}],['plain',ordinary,{r:{plain:7}}],['plain',{units:[{groups:[]}]},{}],['plain',{units:[{lesson:1}]},{}],['plain',{units:[{roles:{}}]},{}]]){
    assert.throws(()=>assertLegacyEditable(id,c,idx),/新版整合教材/);assert.throws(()=>assertLegacyReadable(id,c,idx),/新版整合教材/);
  }
  assert.throws(()=>assertLegacyEditable('plain',ordinary,{s:[]}),/新版整合教材/);
  assert.throws(()=>assertNoGroupReferences('plain',{other:{units:[{groups:[{wordIds:['w1']}]}]}},['w1']),/新版整合教材/);
  assert.doesNotThrow(()=>assertNoGroupReferences('plain',{other:{units:[{groups:[{wordIds:['w2']}]}]}},['w1']));
});
