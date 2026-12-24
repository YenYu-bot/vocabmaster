const test=require('node:test'),assert=require('node:assert/strict');
test('原版五段教師題卡實際題數、原字池、長字20+10、口語拍數與拼字切塊分開',async()=>{
 const {teacherPromptPlan}=await import('../platform/features/phonics-teacher-prompt.mjs'),{phonicsCourses,phonicsWords}=await import('../platform/data/phonics-lessons.mjs'),{TEACHER_POOLS}=await import('../platform/data/phonics/teacher-pools.mjs');
 const courses=phonicsCourses(Array.from({length:5},()=>['A'])),words=phonicsWords();
 for(let n=1;n<=5;n++){const p=teacherPromptPlan(n,'A',courses,words,()=>.3);for(const q of p.parts)assert.equal(q.paper?q.id==='writing':q.questions.length===q.max,true);}
 const p=teacherPromptPlan(5,'A',courses,words,()=>.3),dict=p.parts.find(x=>x.id==='longDictation').questions;
 assert.equal(dict.filter(q=>q.unseen).length,10);assert.ok(dict.slice(0,20).every(q=>!q.unseen));assert.ok(dict.slice(20).every(q=>q.unseen&&TEACHER_POOLS.unseen5.includes(q.audio||q.answer.split('・')[0])));
 assert.deepEqual(TEACHER_POOLS.syll.banana,{beatCount:3,stress:1,spelling:'ba|nan|a'});
 assert.match(p.parts.find(x=>x.id==='syllable').questions[0].answer,/口語拍數/);
 assert.throws(()=>teacherPromptPlan(5,'A',courses.slice(3),words),/期末題庫需分派/);
 assert.throws(()=>teacherPromptPlan(2,'A',courses,words.filter(w=>w.cid!=='ph2')),/題庫不足/);
});
test('只有本班教師可取得合成教師題卡，不寫任何評分',async()=>{
 const {createAdapter}=await import('../platform/data/adapter.mjs');const m=new Map(),storage={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};const ad=createAdapter('synthetic',{storage,strict:true,today:()=> '2026-12-24'});
 ad.signIn('demo-s1');await assert.rejects(ad.buildPhonicsTeacherPreview('demo-A',1));ad.signIn('demo-t2');await assert.rejects(ad.buildPhonicsTeacherPreview('demo-A',1));await assert.rejects(ad.buildPhonicsTeacherPreview('demo-B',5));ad.signIn('demo-t1');const before=[...m.entries()];const p=await ad.buildPhonicsTeacherPreview('demo-A',1);assert.equal(p.parts[0].questions.length,26);assert.deepEqual([...m.entries()],before);
});
