const test=require('node:test'),assert=require('node:assert/strict');
const M=import('../platform/features/library-session.mjs');
const P=import('../platform/features/practice-log.mjs');
const a=[{id:'book1',units:[{id:'unit1',printed:['shared','spring1'],groups:[{ids:['shared','spring1']}]}]},
{id:'book2',units:[{id:'unit1',printed:['shared','spring2'],groups:[{ids:['shared','spring2']}]}]}];
const picks=[['book1','unit1','shared'],['book1','unit1','spring1'],['book2','unit1','shared'],['book2','unit1','spring2']];
test('session freezes source and applies count/shuffle before deciding whether one book exam can save',async()=>{
 const m=await M;
 const s=m.prepareLibrarySession(a,picks,{exam:true});
 assert.deepEqual(s.items,[{id:'shared',courseId:'book1',unitId:'unit1'},{id:'spring1',courseId:'book1',unitId:'unit1'},{id:'spring2',courseId:'book2',unitId:'unit1'}]);
 assert.equal(s.canSaveLegacyExam,false);assert.equal(s.canRequestLessonReward,false);
 const one=m.prepareLibrarySession(a,picks,{exam:true,count:'1',shuffle:true},x=>x.reverse());
 assert.deepEqual(one.items,[{id:'spring2',courseId:'book2',unitId:'unit1'}]);
 assert.equal(one.canSaveLegacyExam,true);
 assert.throws(()=>m.prepareLibrarySession(a,picks,{shuffle:true},x=>['shared','shared','shared']),/invalid shuffle/);
});
test('multi-book mistakes use one atomic op, preserve distinct origin, no duplicate on retry, legacy compatible',async()=>{
 const m=await M,p=await P;
 const s=m.prepareLibrarySession(a,picks);
 const op=m.libraryMistakeOp(s,['spring2','shared','spring2'],{opId:'new-1',from:'課程練習',at:'2026-12-25'});
 assert.equal(p.practiceOpProblem(op),'');
 let r=p.mergePracticeLog(p.emptyLog(),op);
 assert.equal(r.applied,true);assert.equal(r.log.pending.spring2.courseId,'book2');assert.equal(r.log.pending.shared.courseId,'book1');
 assert.equal(r.log.mistakes.length,2);assert.equal(r.log.mistakes[0].unitId,'unit1');
 assert.equal(p.mergePracticeLog(r.log,op).applied,false);
 const old={opId:'old-1',add:{ids:['spring1'],courseId:'book1',units:['unit1']}};
 assert.equal(p.practiceOpProblem(old),'');r=p.mergePracticeLog(r.log,old);
 assert.equal(r.log.pending.spring1.courseId,'book1');assert.equal(r.log.mistakes.length,3);
 assert.equal(m.libraryMistakeOp(s,[],{opId:'none'}),null);
 assert.throws(()=>m.libraryMistakeOp(s,['private'],{opId:'bad'}),/outside session/);
 assert.match(p.practiceOpProblem({opId:'bad',add:{ids:['shared'],courseIds:[],units:['unit1']}}),/bad course sources/);
 assert.match(p.practiceOpProblem({opId:'bad',add:{ids:['shared'],courseIds:['book1'],units:['']}}),/bad course sources/);
});
 
test('cross-book exam record draws actual courses only, single B item never attributed to A, no points',async()=>{
 const m=await M, E=await import('../platform/features/exam-record.mjs');
 const catalog=a.map(c=>({...c,name:c.id,units:c.units.map(u=>({...u,name:'Unit 1'}))}));
 const s=m.prepareLibrarySession(catalog,picks,{exam:true});
 const info={studentId:'demo-s1',classId:'demo-A',ans:[{ok:true},{ok:false},{ok:true}]};
 const r=m.libraryExamRecord(s,catalog,info);
 assert.deepEqual(r.courseIds,['book1','book2']);assert.equal(r.courseId,'book1');
 assert.equal(r.total,3);assert.equal(r.correct,2);assert.deepEqual(r.wrongIds,['spring1']);
 assert.equal(E.examRecordProblem('demo-s1_1234567890abcdef',r),'');
 assert.equal(E.examCourseLabel(r,id=>id), 'book1、book2');
 assert.match(r.range,/book1：Unit 1；book2：Unit 1/);
 assert.equal(E.examClientFields(r).includes('courseIds'),true);
 assert.equal('score' in r,false);
 const one=m.prepareLibrarySession(catalog,picks,{exam:true,count:1,shuffle:true},x=>x.reverse());
 const rr=m.libraryExamRecord(one,catalog,{...info,ans:[{ok:true}]});
 assert.equal(rr.courseId,'book2');assert.equal('courseIds' in rr,false);assert.match(rr.range,/book2/);
 const only=m.prepareLibrarySession(catalog,[['book2','unit1','spring2']],{exam:true});
 assert.deepEqual(m.libraryExamRecord(only,catalog,{...info,ans:[{ok:true}]}),rr);
 assert.match(E.examRecordProblem('demo-s1_1234567890abcdef',{...r,courseIds:['book2','book1']}),/invalid mixed/);
 assert.match(E.examRecordProblem('demo-s1_1234567890abcdef',{...r,courseIds:['book1','book1']}),/invalid mixed/);
 assert.throws(()=>m.libraryExamRecord(s,catalog.slice(0,1),info),/exam source not available/);
});
