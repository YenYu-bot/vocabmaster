// P2：帳號管理、課程編輯、文法題庫、報表的資料層檢查（data/synthetic-content.mjs、synthetic-staff.mjs、features/access.mjs、features/report.mjs）。
// 老師只能動自己負責的班；學生什麼都不能改；主管全部。這只是新平台資料層自己的檢查，正式版要由 Firestore 規則保證（另開 PR）。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const R = import('../platform/features/report.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}
const TODAY = '2026-12-23';
async function make() { const { createAdapter } = await A; const s = memStorage(); return { s, ad: createAdapter('synthetic', { storage: s, today: () => TODAY, strict: true }) }; }
const refused = reason => e => e && e.reason === reason;

test('主管：新增學生（學號照順序）、改姓名、改班級；新的學生可以登入、從空的紀錄開始', async () => {
  const { ad } = await make();
  ad.signIn('demo-admin');
  const made = await ad.createStudents({ names: ['合成新生一', '合成新生二'], classId: 'demo-B' });
  assert.deepEqual(made.map(m => m.id), ['demo-s6', 'demo-s7']);
  assert.ok((await ad.listAccounts()).some(a => a.id === 'demo-s7'));
  await ad.updateStudent('demo-s6', { name: '合成新生甲' });
  await ad.updateStudent('demo-s6', { classes: ['demo-A', 'demo-B'] });
  assert.deepEqual((await ad.getAccount('demo-s6')).classes, ['demo-A', 'demo-B']);
  assert.equal((await ad.listClassStudents('demo-A')).some(s => s.id === 'demo-s6'), true, '老師端名單也看得到');
  ad.signIn('demo-s6');
  assert.equal((await ad.getUser('demo-s6')).score, 0);
  await assert.rejects(ad.createStudents({ names: [''], classId: 'demo-A' }), refused('not-staff'));
  ad.signIn('demo-admin');
  await assert.rejects(ad.createStudents({ names: ['  '], classId: 'demo-A' }), refused('empty'));
  await assert.rejects(ad.createStudents({ names: ['x'], classId: 'demo-Z' }), refused('unknown-class'));
});

test('改班級不動學習紀錄：移出再加回來，積分、排程、紀錄都在', async () => {
  const { ad } = await make();
  ad.signIn('demo-s3');
  await ad.commitQuizAnswer('demo-s3', { opId: 'q-keep', wid: 'w-cA1-cat', ok: true, today: TODAY, classId: 'demo-A' });
  const before = await ad.getUser('demo-s3');
  ad.signIn('demo-admin');
  await ad.updateStudent('demo-s3', { classes: ['demo-B'] });
  await ad.updateStudent('demo-s3', { classes: ['demo-A', 'demo-B'] });
  ad.signIn('demo-s3');
  assert.deepEqual(await ad.getUser('demo-s3'), before);
});

test('老師：只看自己班的學生；只能在自己班新增、移動；別班、改姓名、老師帳號都不行', async () => {
  const { ad } = await make();
  ad.signIn('demo-t1');
  const list = await ad.listManagedAccounts();
  assert.deepEqual(list.students.map(s => s.id).sort(), ['demo-s1', 'demo-s3', 'demo-s4']);
  assert.deepEqual(list.students.find(s => s.id === 'demo-s3').classes, ['demo-A'], '別班不列出來');
  assert.equal(list.students.find(s => s.id === 'demo-s3').otherClasses, 1);
  assert.deepEqual(list.staff, [], '老師看不到老師帳號');
  await assert.rejects(ad.createStudents({ names: ['x'], classId: 'demo-B' }), refused('other-class'));
  const [n] = await ad.createStudents({ names: ['T1 的新生'], classId: 'demo-A' });
  assert.deepEqual(n.classes, ['demo-A']);
  await assert.rejects(ad.updateStudent('demo-s2', { classes: ['demo-A', 'demo-B'] }), refused('other-class'), '乙不在 T1 的班');
  await ad.updateStudent('demo-s3', { classes: ['demo-B'] });
  assert.deepEqual((await ad.getAccount('demo-s3')).classes, ['demo-B'], '移出自己的班，別班照舊');
  await assert.rejects(ad.updateStudent('demo-s1', { classes: ['demo-A', 'demo-C'] }), refused('other-class'), '不能加到別班');
  await assert.rejects(ad.updateStudent('demo-s1', { name: '改名' }), refused('admin-only'));
  await assert.rejects(ad.createStaff({ name: 'x' }), refused('admin-only'));
  await assert.rejects(ad.updateStaff('demo-t2', { assignedClasses: ['demo-A'] }), refused('admin-only'));
  ad.signIn('demo-s1');
  await assert.rejects(ad.listManagedAccounts(), refused('not-staff'));
});

test('主管：新增老師、改負責的班；新的老師登入只看得到那些班；主管帳號不能在這裡改', async () => {
  const { ad } = await make();
  ad.signIn('demo-admin');
  const t = await ad.createStaff({ name: '合成老師 T3', assignedClasses: ['demo-C'] });
  assert.equal(t.id, 'demo-t3');
  ad.signIn('demo-t3');
  assert.deepEqual((await ad.staffClasses()).map(c => c.id), ['demo-C']);
  await assert.rejects(ad.listClassStudents('demo-A'), refused('other-class'));
  ad.signIn('demo-admin');
  await ad.updateStaff('demo-t3', { assignedClasses: ['demo-A'] });
  ad.signIn('demo-t3');
  assert.deepEqual((await ad.staffClasses()).map(c => c.id), ['demo-A']);
  ad.signIn('demo-admin');
  await assert.rejects(ad.updateStaff('demo-admin', { name: 'x' }), refused('admin-account'));
});

test('課程編輯：老師只能改自己班的課程、新課程放在自己的班；主管新課程是未分派；學生看得到改過的字', async () => {
  const { ad } = await make();
  ad.signIn('demo-t1');
  const c = await ad.createCourse({ name: 'T1 新課本', classId: 'demo-A' });
  assert.deepEqual(c.classIds, ['demo-A']);
  await assert.rejects(ad.createCourse({ name: 'x', classId: 'demo-B' }), refused('other-class'));
  await assert.rejects(ad.saveWord('cB1', { en: 'x', zh: 'y' }), refused('not-your-course'));
  await assert.rejects(ad.saveWord('cU', { en: 'x', zh: 'y' }), refused('not-your-course'), '未分派的課程只有主管能改');
  await assert.rejects(ad.saveWord(c.id, { en: 'x', zh: '' }), refused('empty'));
  const u = await ad.updateCourse(c.id, { addUnit: 'Unit 1' });
  const w = await ad.saveWord(c.id, { en: 'moon', zh: '月亮', pos: 'n.', unit: u.units[0].id });
  await ad.saveWord(c.id, { id: w.id, en: 'moon', zh: '月亮；月球', pos: 'n.' });
  const r = await ad.importWords(c.id, [{ en: 'Moon', zh: '重複' }, { en: 'star', zh: '星星' }, { en: '', zh: '沒英文' }]);
  assert.equal(r.added.length, 1); assert.equal(r.duplicates, 1);
  await ad.updateCourse('cA1', { name: '合成 A 課本 1（改名）' });
  await assert.rejects(ad.updateCourse('cB1', { name: 'x' }), refused('not-your-course'));
  const cat = (await ad.getWords(['cA1'])).find(x => x.en === 'cat');
  await ad.deleteWord(cat.id);
  ad.signIn('demo-s1');
  const ws = await ad.getWords([c.id, 'cA1']);
  assert.deepEqual(ws.filter(x => x.cid === c.id).map(x => [x.en, x.zh]).sort(), [['moon', '月亮；月球'], ['star', '星星']]);
  assert.ok(!ws.some(x => x.en === 'cat'), '刪掉的字不再出現');
  assert.equal((await ad.getCourses()).find(x => x.id === 'cA1').name, '合成 A 課本 1（改名）');
  assert.ok((await ad.getUser('demo-s1')).sr['demo-A_w-cA1-cat'], '學生原本的排程還在（不重設）');
  await assert.rejects(ad.saveWord('cA1', { en: 'x', zh: 'y' }), refused('not-staff'));
  ad.signIn('demo-admin');
  assert.deepEqual((await ad.createCourse({ name: '主管新課本' })).classIds, []);
});

test('文法題庫：老師、主管新增、匯入、刪；學生只能讀', async () => {
  const { ad } = await make();
  ad.signIn('demo-s1');
  assert.equal((await ad.getGrammarSets()).length, 3);
  await assert.rejects(ad.createGrammarSet({ name: 'x' }), refused('not-staff'));
  ad.signIn('demo-t2');
  const s = await ad.createGrammarSet({ name: 'T2 題組' });
  await assert.rejects(ad.importGrammarQuestions(s.id, [{ q: 'x', opts: ['a'], ans: 0 }]), refused('bad-question'));
  assert.deepEqual(await ad.importGrammarQuestions(s.id, [{ q: 'I ＿＿ ok.', opts: ['am', 'is'], ans: 0, analysis: '', difficulty: '易' }]), {added:1,duplicates:0});
  const qs = (await ad.getGrammarSets()).find(x => x.id === s.id).questions;
  await ad.deleteGrammarQuestion(qs[0].id);
  await ad.deleteGrammarSet('gs-demo2');
  ad.signIn('demo-s2');
  const sets = await ad.getGrammarSets();
  assert.ok(!sets.some(x => x.id === 'gs-demo2'));
  assert.equal(sets.find(x => x.id === s.id).questions.length, 0);
  await assert.rejects(ad.commitGrammarSet('demo-s2', { opId: 'g-del', setId: 'gs-demo2', correct: 1, total: 1, today: TODAY, classId: 'demo-B' }), e=>e.reason==='stale-grammar');
});

test('報表：老師只看自己班的學生；完整匯出只有主管；CSV 照 VocabMaster 的寫法', async () => {
  const { ad } = await make();
  const { teacherCsv, adminCsv, csvLine, csvText } = await R;
  ad.signIn('demo-t1');
  const rep = await ad.studentReport('demo-s4', 'demo-A', ['2026-12-22', '2026-12-23']);
  assert.equal(rep.score, 150); assert.equal(rep.days['2026-12-22'].quizCorrect, 6); assert.equal(rep.exams.length, 1);
  assert.equal(rep.sr, undefined, '老師拿不到整份學習紀錄');
  await assert.rejects(ad.studentReport('demo-s2', 'demo-B', []), refused('other-class'));
  await assert.rejects(ad.studentReport('demo-s2', 'demo-A', []), refused('other-class'), '乙不在 A 班');
  await assert.rejects(ad.listClassReport('demo-A', []), refused('admin-only'));
  const rows = await ad.listClassProgress('demo-A', ['2026-12-22']);
  const csv = teacherCsv(rows, ['2026-12-22'], '合成 A 班');
  assert.equal(csv[0], '"學號","姓名","班級","積分","2026-12-22 完成狀態","2026-12-22 答對率"');
  assert.ok(csv.some(l => l.startsWith('"demo-s4","合成同學丁","合成 A 班","150","已完成","75%"')));
  ad.signIn('demo-admin');
  const full = await ad.listClassReport('demo-A', ['2026-12-22']);
  const s1 = full.find(r => r.id === 'demo-s1');
  assert.equal(s1.learned, 8); assert.equal(s1.courses.cA1, '75%');
  const a = adminCsv(full, ['2026-12-22'], { classId: 'demo-A', classLabel: '合成 A 班', courses: [{ id: 'cA1', name: '合成 A 課本 1' }] });
  assert.match(a[0], /帳號積分（跨班勿加總）/); assert.match(a[0], /合成 A 課本 1 進度%/);
  assert.equal(csvLine(['=1+1', '-x', 'a"b']), '"\'=1+1","\'-x","a""b"', '公式開頭的格子加 \'');
  assert.ok(csvText(['a']).startsWith('\uFEFF'));
});

test('報表 CSV：明確區別 0 分、未記錄和舊無班級記錄',async()=>{
  const {teacherCsv,adminCsv}=await R,d='2026-12-22';
  const rows=[{id:'a',name:'=SUM(1)',score:0,learned:0,days:{[d]:{quizDone:true,finalPct:0}},legacy:{},courses:{x:'0%'}},
    {id:'b',name:'未記錄',score:null,learned:null,days:{[d]:{quizDone:true}},legacy:{},courses:{}},
    {id:'c',name:'舊紀錄',score:15,learned:1,days:{[d]:null},legacy:{[d]:{quizDone:true,finalPct:100}},courses:{x:'50%'}}];
  const t=teacherCsv(rows,[d],'合成班'),a=adminCsv(rows,[d],{classId:'A',classLabel:'合成班',courses:[{id:'x',name:'課本'}]});
  assert.ok(t[1].includes('"0","已完成","0%"'));assert.ok(t[1].includes("'=SUM(1)"));
  assert.ok(t[2].includes('"未記錄","已完成","未記錄"'));
  assert.ok(a[1].includes('"0","0","已完成","0%","0%"'));
  assert.ok(a[2].includes('"未記錄","未記錄","已完成","未記錄",""'));
  assert.ok(a[3].includes('"舊紀錄未標班級","","50%"'));
});

test('新匯入批次完整驗證、保留單元與明確別名，不改舊版判分或半批儲存', async () => {
  const { ad } = await make(); ad.signIn('demo-t1');
  const { authoredWord } = await import('../platform/features/word-authoring.mjs');
  const { acceptedSpellings } = await import('../platform/core/words.mjs');
  const c = (await ad.getCourses()).find(x=>x.id==='cA1');
  const good = { en:'color', zh:'顏色', unit:c.units[0].id, accept:[{en:'hue',inSentence:false}] };
  const invalid = { en:'woman / women', zh:'女人', accept:[] };
  assert.ok(authoredWord(invalid,c.units).errors.length);
  assert.ok(authoredWord({...good,accept:[{en:'colour / colors'}]},c.units).errors.length);
  await assert.rejects(ad.importWords(c.id,[good,invalid]),refused('bad-word'));
  assert.ok(!(await ad.getWords([c.id])).some(w=>w.en==='color'));
  await assert.rejects(ad.importWords(c.id,[{...good,unit:'other'}]),refused('bad-word'));
  await assert.rejects(ad.saveWord(c.id,invalid),refused('bad-word'));
  const result=await ad.importWords(c.id,[good]); assert.equal(result.added.length,1);
  const saved=(await ad.getWords([c.id])).find(w=>w.en==='color');
  assert.equal(saved.unit,c.units[0].id); assert.deepEqual(saved.accept,good.accept);
  assert.ok(acceptedSpellings(saved).has('hue')); assert.ok(!acceptedSpellings(saved,{sentence:true}).has('hue'));
  await assert.rejects(ad.importWords(c.id,[{...good,zh:'不能覆寫'}]),refused('meaning-conflict'));
  assert.equal((await ad.importWords(c.id,[good])).duplicates,1);
  assert.equal((await ad.getWords([c.id])).find(w=>w.en==='color').zh,'顏色');
  await assert.rejects(ad.importWords('cB1',[good]),refused('not-your-course'));
});

test('班級設定：次日生效、隔離、限制、舊設定保留、重複分頁不得覆蓋',async()=>{
  const {createAdapter}=await A;const s=memStorage();let date=TODAY;
  const ad=createAdapter('synthetic',{storage:s,today:()=>date,strict:true});
  const patch={newWordsPerDay:30,planTotal:40,planGrad:'strict',planSpots:3,quizCount:20,upgradeCompletion:80,upgradeAccuracy:90};
  ad.signIn('demo-t1');
  const start=await ad.getManagedClassSettings('demo-A');
  assert.equal(start.current.planNewMax,4);
  await assert.rejects(ad.updateClassSettings('demo-B',{patch,expectedRevision:0}),refused('other-class'));
  await assert.rejects(ad.updateClassSettings('demo-A',{patch:{...patch,newWordsPerDay:31},expectedRevision:0}),refused('bad-settings'));
  await assert.rejects(ad.updateClassSettings('demo-A',{patch:{...patch,extra:'x'},expectedRevision:0}),refused('bad-settings'));
  const next=await ad.updateClassSettings('demo-A',{patch,expectedRevision:start.revision});
  assert.equal(next.current.planNewMax,4);assert.equal(next.pending.effectiveDate,'2026-12-24');
  assert.equal(next.pending.settings.planNewMax,30);assert.equal(next.pending.settings.dailyLimit,30);
  await assert.rejects(ad.updateClassSettings('demo-A',{patch,expectedRevision:0}),refused('stale-settings'));
  ad.signIn('demo-s1');
  await assert.rejects(ad.getManagedClassSettings('demo-A'),refused('not-staff'));
  await assert.rejects(ad.updateClassSettings('demo-A',{patch,expectedRevision:1}),refused('not-staff'));
  const oldUser=await ad.getUser('demo-s1');
  assert.equal((await ad.getClassSettings('demo-A')).planNewMax,4);
  date='2026-12-24';
  const effective=await ad.getClassSettings('demo-A');
  assert.equal(effective.planNewMax,30);assert.equal(effective.quizCount,20);assert.equal(effective.planGrad,'strict');
  assert.equal((await ad.getClassSettings('demo-B')).planNewMax,4);
  assert.deepEqual(await ad.getUser('demo-s1'),oldUser);
  ad.signIn('demo-admin');
  const state=await ad.getManagedClassSettings('demo-A');assert.equal(state.pending,null);
  await ad.updateClassSettings('demo-A',{patch:{...patch,newWordsPerDay:1,planTotal:null,planSpots:null},expectedRevision:state.revision});
  assert.equal((await ad.getClassSettings('demo-A')).planNewMax,30);
  date='2026-12-25';
  assert.equal((await ad.getClassSettings('demo-A')).planNewMax,1);
  assert.equal((await ad.getClassSettings('demo-A')).planTotal,null);
});

test('名單預覽後班級名冊變動，拒絕建立；老師不能以預覽繞過班權限',async()=>{
 const {ad}=await make();const {rosterVersion}=await import('../platform/features/roster-review.mjs');
 ad.signIn('demo-t1');const roster=await ad.listManagedAccounts(),expectedRoster=rosterVersion(roster.students,'demo-A');
 await ad.createStudents({names:['合成甲'],classId:'demo-A',expectedRoster});
 await assert.rejects(ad.createStudents({names:['合成甲'],classId:'demo-A',expectedRoster}),refused('stale-roster'));
 await assert.rejects(ad.createStudents({names:['別班'],classId:'demo-B',expectedRoster}),refused('other-class'));
 assert.equal((await ad.listManagedAccounts()).students.filter(s=>s.name==='合成甲').length,1);
});

test('教材分類、版本與冊次可修改及清空，保留ID/單元/班級，預覽版本衝突拒絕',async()=>{
 const {ad}=await make();const {courseCategory,filterCourses,courseMetaVersion}=await import('../platform/features/course-meta.mjs');
 ad.signIn('demo-t1');const before=(await ad.getCourses()).find(c=>c.id==='cA1');
 const words=await ad.getWords(['cA1']);
 const changed=await ad.updateCourse(before.id,{meta:{category:'合成系列',gradeLevel:'國小',edition:'自編',volume:'第二冊'},expectedMeta:courseMetaVersion(before)});
 assert.equal(changed.category,'合成系列');assert.deepEqual(changed.units,before.units);assert.deepEqual(changed.classIds,before.classIds);
 assert.deepEqual(await ad.getWords(['cA1']),words);
 assert.equal(filterCourses(await ad.getCourses(),{category:'合成系列',grade:'國小',query:'第二冊'})[0].id,'cA1');
 await assert.rejects(ad.updateCourse(before.id,{meta:{volume:'第一冊'},expectedMeta:courseMetaVersion(before)}),refused('stale-meta'));
 await assert.rejects(ad.updateCourse('cB1',{meta:{category:'x'}}),refused('not-your-course'));
 await assert.rejects(ad.updateCourse(before.id,{meta:{category:'x',classIds:['demo-B']}}),refused('bad-meta'));
 await ad.updateCourse(before.id,{meta:{category:'',edition:null,volume:'',gradeLevel:null},expectedMeta:courseMetaVersion(changed)});
 const after=(await ad.getCourses()).find(c=>c.id==='cA1');assert.equal(after.category,undefined);assert.equal(after.edition,undefined);assert.equal(courseCategory(after),courseCategory(before));assert.deepEqual(after.classIds,before.classIds);
 ad.signIn('demo-admin');const seeded=(await ad.getCourses()).find(c=>c.id==='cX');assert.equal(seeded.gradeLevel,'國中');
 await ad.updateCourse('cX',{meta:{gradeLevel:null}});assert.equal((await ad.getCourses()).find(c=>c.id==='cX').gradeLevel,undefined,'清除原始種子資料欄位不能復活');
});

test('本班課本順序隔日生效、共享課本各班獨立，不可越班或覆寫舊名單',async()=>{
 const {createAdapter,visibleCourses}=await A;const s=memStorage();let date=TODAY;
 const ad=createAdapter('synthetic',{storage:s,today:()=>date,strict:true});ad.signIn('demo-t1');
 const order=await ad.getManagedCourseOrder('demo-A'),b0=visibleCourses(await ad.getCourses(),'demo-B').map(c=>c.id);
 const flipped=order.current.slice().reverse();
 await assert.rejects(ad.scheduleCourseOrder('demo-B',{ids:b0,expectedRevision:0,expectedIds:b0}),refused('other-class'));
 await assert.rejects(ad.scheduleCourseOrder('demo-A',{ids:[...flipped,'cB1'],expectedRevision:0,expectedIds:order.live}),refused('bad-course-order'));
 const next=await ad.scheduleCourseOrder('demo-A',{ids:flipped,expectedRevision:order.revision,expectedIds:order.live});
 assert.equal(next.pending.effectiveDate,'2026-12-24');
 assert.deepEqual(visibleCourses(await ad.getCourses(),'demo-A').map(c=>c.id),order.current);
 await assert.rejects(ad.scheduleCourseOrder('demo-A',{ids:flipped,expectedRevision:0,expectedIds:order.live}),refused('stale-course-order'));
 ad.signIn('demo-s1');await assert.rejects(ad.getManagedCourseOrder('demo-A'),refused('not-staff'));
 const user=await ad.getUser('demo-s1');date='2026-12-24';
 assert.deepEqual(visibleCourses(await ad.getCourses(),'demo-A').map(c=>c.id),flipped);
 assert.deepEqual(visibleCourses(await ad.getCourses(),'demo-B').map(c=>c.id),b0);
 assert.deepEqual(await ad.getUser('demo-s1'),user);
 ad.signIn('demo-admin');
 await ad.setCourseClasses('cU',['demo-A']);
 const changed=await ad.getManagedCourseOrder('demo-A');assert.equal(changed.current.at(-1),'cU');
 await assert.rejects(ad.scheduleCourseOrder('demo-A',{ids:flipped,expectedRevision:changed.revision,expectedIds:order.live}),refused('stale-course-order'));
 assert.deepEqual(visibleCourses([{id:'a',classIds:['x'],sortOrder:0},{id:'b',classIds:['x'],classOrder:{x:2}}],'x').map(c=>c.id),['b','a']);
});
