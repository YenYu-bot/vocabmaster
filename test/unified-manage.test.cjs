// 三站整合：老師新增教材和帳號。權限、貼上字表的解析、換成書架上的書。
const test = require('node:test'), assert = require('node:assert');
const load = () => import('../platform/unified/data-entry.mjs');
async function make() {
  const m = new Map(), storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; let actor = null;
  const M = (await load()).createManage({ storage, classes: { ca: { name: '甲', level: '國小' }, cb: { name: '乙', level: '國中' } }, getActor: () => actor,
    students: [{ id: 's1', name: 'A', classes: ['ca'] }, { id: 's3', name: 'C', classes: ['cb'] }], staff: [{ id: 't1', name: 'T1', role: 'teacher', assignedClasses: ['ca'] }, { id: 't2', name: 'T2', role: 'teacher', assignedClasses: ['cb'] }, { id: 'a1', name: 'AD', role: 'admin', isSuper: true }] });
  return { M, as: id => { actor = M.accounts().find(a => a.id === id) || null; } };
}
test('貼上字表：Tab、逗號、直線、空格都看得懂', async () => {
  const { parseWordLines: p, wordProblem: bad } = await load(), one = s => { const r = p(s)[0]; return [r.en, r.zh, r.pos, r.ex]; };
  assert.deepEqual(one('1. apple 蘋果'), ['apple', '蘋果', '', '']); assert.deepEqual(one('run v. 跑步'), ['run', '跑步', 'v.', '']); assert.deepEqual(one('ice cream (冰品) 冰淇淋'), ['ice cream', '(冰品) 冰淇淋', '', '']);
  assert.deepEqual(one('hat\t帽子\tn.\tI like it, too.'), ['hat', '帽子', 'n.', 'I like it, too.']); assert.deepEqual(one('hat\tn.\t帽子'), ['hat', '帽子', 'n.', '']); assert.deepEqual(one('map, 地圖'), ['map', '地圖', '', '']); assert.deepEqual(one('bat|蝙蝠|n.'), ['bat', '蝙蝠', 'n.', '']);
  assert.equal(p('\n\n').length, 0); assert.equal(bad(p('nozh')[0]), '沒有中文'); assert.equal(bad(p('cat 貓')[0], new Set(['cat'])), '已經有這個字'); assert.equal(bad(p('cat 貓')[0]), '');
});
test('老師只能動自己班的教材；換成書以後別班看不到', async () => {
  const { M, as } = await make(); as('t1'); const c = await M.createCourse({ name: '新教材', classId: 'ca' }); await assert.rejects(M.createCourse({ name: 'x', classId: 'cb' }));
  const u = (await M.updateCourse(c.id, { addUnit: 'Lesson 1' })).units[0].id; assert.equal(M.books().books.length, 0, '沒有單字的教材不上架');
  await M.importWords(c.id, [{ en: 'cat', zh: '貓', unit: u }, { en: 'Yo-yo!', zh: '溜溜球', unit: u }]); const B = M.books(); assert.deepEqual(B.books[0].classIds, ['ca']); assert(!B.books[0].id.includes('-')); assert.deepEqual(B.units[0].w.map(w => w[7]), ['w-cat', 'w-yo-yo']);
  as('t2'); assert.equal((await M.listCourses()).length, 0); await assert.rejects(M.importWords(c.id, [{ en: 'dog', zh: '狗', unit: u }])); await assert.rejects(M.setCourseClasses(c.id, ['cb']));
  as('t1'); await assert.rejects(M.setCourseClasses(c.id, ['ca', 'cb'])); as('a1'); await M.setCourseClasses(c.id, ['ca', 'cb']); assert.deepEqual(M.books().books[0].classIds, ['ca', 'cb']); as('t2'); assert.equal((await M.listCourses()).length, 1);
  as('s1'); await assert.rejects(M.createCourse({ name: 'x', classId: 'ca' })); await assert.rejects(M.importWords(c.id, [{ en: 'dog', zh: '狗', unit: u }]));
});
test('帳號：老師只能加自己班的學生，只有主管能加老師', async () => {
  const { M, as } = await make(); as('t1'); const [s] = await M.createStudents({ names: ['新生'], classId: 'ca' }); assert(M.accounts().some(a => a.id === s.id && a.role === 'student' && a.classes[0] === 'ca'));
  await assert.rejects(M.createStudents({ names: ['x'], classId: 'cb' })); await assert.rejects(M.createStaff({ name: 'x' })); assert(!(await M.listAccounts()).students.some(x => x.id === 's3'));
  as('s1'); await assert.rejects(M.createStudents({ names: ['x'], classId: 'ca' })); await assert.rejects(M.listAccounts());
  as('a1'); const t = await M.createStaff({ name: '新老師', assignedClasses: ['cb'] }); assert(M.accounts().some(a => a.id === t.id && a.role === 'teacher')); await assert.rejects(M.updateStaff('a1', { name: 'x' }));
});
test('表格：有標題照標題，沒標題自己認；編號、音標略過', async () => {
  const { cellsToRows: c } = await load();
  assert.deepEqual(c([['第一課', ''], ['編號', '中文', '英文', '例句'], ['1', '貓', 'cat', 'My cat.']]), [{ en: 'cat', zh: '貓', pos: '', ex: 'My cat.' }]);
  assert.deepEqual(c([['1', 'hat', '[hæt]', 'n.', '帽子', 'It is a hat.'], ['', ''], ['2', 'red', 'adj.', '紅色的']]), [{ en: 'hat', zh: '帽子', pos: 'n.', ex: 'It is a hat.' }, { en: 'red', zh: '紅色的', pos: 'adj.', ex: '' }]);
  assert.deepEqual(c([['cat 貓']]), [{ en: 'cat', zh: '貓', pos: '', ex: '' }]);
});
test('刪除學生：只有主管，或學生只在自己班的老師；可以還原', async () => {
  const { M, as } = await make(); as('t2'); await assert.rejects(M.removeStudent('s1')); as('s1'); await assert.rejects(M.removeStudent('s1')); await assert.rejects(M.listRemoved());
  as('a1'); await M.updateStudent('s1', { classes: ['ca', 'cb'] }); as('t1'); await assert.rejects(M.removeStudent('s1'), /別的老師/); as('a1'); await M.updateStudent('s1', { classes: ['ca'] });
  as('t1'); await M.removeStudent('s1'); assert(!M.accounts().some(a => a.id === 's1')); assert(!(await M.listAccounts()).students.some(s => s.id === 's1')); assert.equal((await M.listRemoved()).length, 1); as('t2'); assert.equal((await M.listRemoved()).length, 0); await assert.rejects(M.restoreStudent('s1'));
  as('t1'); await M.restoreStudent('s1'); assert(M.accounts().some(a => a.id === 's1'));
});
