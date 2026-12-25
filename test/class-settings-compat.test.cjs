const test=require('node:test'),assert=require('node:assert/strict');
const m=import('../modules/class-settings-compat.js');
test('next-day settings preserve older keys and refuse malformed records',async()=>{
  const {effectiveLegacyClassSettings,splitClassPlan}=await m;
  const settings={newWordsPerDay:30,planNewMax:30,dailyLimit:30,planTotal:null,planGrad:'standard',planSpots:null,quizCount:10,upgradeCompletion:80,upgradeAccuracy:90};
  const raw={reviewCap:20,startDate:'2026-12-20',newWordsPerDay:5,platformPlan:{revision:1,current:{newWordsPerDay:5},pending:{effectiveDate:'2026-12-26',settings}}};
  assert.equal(effectiveLegacyClassSettings(raw,'2026-12-25').newWordsPerDay,5);const next=effectiveLegacyClassSettings(raw,'2026-12-26');assert.equal(next.newWordsPerDay,30);assert.equal(next.reviewCap,20);assert.equal(next.startDate,raw.startDate);assert.ok(!('platformPlan' in next));
  assert.throws(()=>splitClassPlan({...raw,platformPlan:null}));assert.throws(()=>splitClassPlan({...raw,platformPlan:{...raw.platformPlan,pending:{effectiveDate:'2026-02-30',settings}}}));
});
