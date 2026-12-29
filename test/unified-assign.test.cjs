// 跨課、跨教材派任務：天數分配、重複字、編號、停掉的任務不會因為改點數又活過來。
const test = require('node:test'), assert = require('node:assert');
const load = () => import('../platform/unified/data-entry.mjs');

test('天數夠：一課接一課，每一課至少一天，天數剛好排滿', async () => {
  const { planParts, busiest } = await load();
  assert.deepEqual(planParts([12], 3, 4), [{ from: 0, days: 3, daily: 4 }]); // 只有一課：和以前一樣
  for (const [ns, d] of [[[8, 8, 8], 3], [[8, 24, 8], 5], [[1, 30], 10], [[5, 5, 5, 5], 31]]) {
    const p = planParts(ns, d, 4); let at = 0;
    p.forEach((x, i) => { assert.equal(x.from, at); assert(x.days >= 1); at += x.days; assert(x.daily * x.days >= ns[i], '每個字都排得到'); assert(x.daily <= ns[i]); }); assert.equal(at, d);
  }
  assert.deepEqual(planParts([8, 24, 8], 5, 4).map(x => x.days), [1, 3, 1]); assert.equal(busiest(planParts([8, 8, 8], 3, 4)), 8);
});
test('課比天數多：前後幾課排同一天，每一天都有課，順序不變', async () => {
  const { planParts, busiest } = await load();
  assert.deepEqual(planParts([5, 5, 5], 1, 4), [0, 1, 2].map(() => ({ from: 0, days: 1, daily: 5 })));
  const p = planParts([10, 2, 2, 2, 10], 3, 4); assert.deepEqual(p.map(x => x.from), [0, 1, 1, 1, 2]); assert.equal(busiest(p), 10);
  for (let k = 2; k <= 10; k++) for (let d = 1; d < k; d++) { const q = planParts(Array.from({ length: k }, (_, i) => 3 + i % 4), d, 4); assert.equal(new Set(q.map(x => x.from)).size, d); q.forEach((x, i) => i && assert(x.from >= q[i - 1].from)); }
  assert.deepEqual(planParts([], 3, 4), []); assert.deepEqual(planParts([3], 0, 4), []);
});
test('重複的字只派一次：主教材先算、前面的課先算；取消的字不會跑到後面的課', async () => {
  const { assignParts } = await load(), L = [{ key: 'A-1-0', texts: [{ key: 'A1x', ids: ['a', 'b'] }, { key: 'A1y', ids: ['b', 'c'] }] }, { key: 'B-1-0', texts: [{ key: 'B1x', ids: ['c', 'a', 'd'] }] }];
  const go = (o, off, taken) => assignParts(L, new Map(Object.entries(o)), new Set(off), taken).map(p => [p.role, p.lesson, p.words.join(''), p.unitIds.join()]);
  assert.deepEqual(go({ A1x: 'main', B1x: 'main' }), [['main', 'A-1-0', 'ab', 'A1x'], ['main', 'B-1-0', 'cd', 'B1x']]);
  assert.deepEqual(go({ A1x: 'extra', B1x: 'main' }), [['main', 'B-1-0', 'cad', 'B1x'], ['extra', 'A-1-0', 'b', 'A1x']]);
  assert.deepEqual(go({ A1x: 'main', A1y: 'extra', B1x: 'extra' }, ['a']), [['main', 'A-1-0', 'b', 'A1x'], ['extra', 'A-1-0', 'c', 'A1y'], ['extra', 'B-1-0', 'd', 'B1x']]);
  assert.deepEqual(go({ B1x: 'main' }, [], ['c', 'a', 'd']), [['main', 'B-1-0', '', '']]);
});
test('編號：同一次派的是一組，格式合契約，不會撞號', async () => {
  const { groupOf, partId, newTaskId, taskRole, taskProblems } = await load(), id = newTaskId(), g = groupOf(id), used = new Set(), ids = [];
  for (let i = 0; i < 20; i++) { const x = partId(i % 2 ? 'extra' : 'main', g, used); used.add(x); ids.push(x); }
  assert.equal(new Set(ids).size, 20); assert.equal(ids[0], id); for (const x of ids) { assert.equal(groupOf(x), g); assert(!taskProblems({ id: x }).some(m => /任務 ID/.test(m)), x); } assert.equal(taskRole(ids[3]), 'extra'); assert.equal(groupOf('tdemo20261228'), groupOf('xdemo20261228'));
});
test('還沒開始就停掉的課，改點數時不會又派出去', async () => {
  const m = new Map(), storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }, W = ['w1', 'w2'], now = Date.parse('2026-12-28T02:00:00Z');
  const D = (await load()).createUnifiedData({ storage, now: () => now, accounts: [{ id: 't1', name: 'T', role: 'teacher', assignedClasses: ['ca'] }, { id: 's1', name: 'S', role: 'student', classes: ['ca'] }], classes: { ca: { open: ['P1'] } }, pool: () => W, limits: () => 50 });
  D.signIn('t1'); const C = D.contract, T = (id, s, e) => C.saveTask({ id, classId: 'ca', audience: ['*'], scope: { type: 'words', courseId: 'P', unitIds: ['P1_A'], wordIds: W }, lessonId: 'P1', dailyCount: 2, activities: [{ id: 'write', count: 2 }], pass: { minAccuracy: 80, needAllRequired: true }, startDate: s, dueDate: e, requireCorrection: true, reward: false, repeat: 'daily' });
  await T('tgroup0001', '2026-12-28', '2026-12-29'); await T('tgroup0001-l2', '2026-12-30', '2026-12-31'); await C.cancelRuns('tgroup0001-l2', ['2026-12-30', '2026-12-31']);
  assert.equal((await D.rewards.saveLesson('ca', 'P1', { points: { main: 10, extra: 0, quiz: 0 }, minAccuracy: 80 })).tasks, 1);
  const R = await C.listClassTaskRuns('ca'); assert(R.filter(r => r.taskId === 'tgroup0001-l2').every(r => r.cancelled)); assert.equal(R.find(r => r.date === '2026-12-29').spec.reward, true);
});
