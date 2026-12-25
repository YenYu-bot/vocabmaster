// 錯題紀錄、待訂正、拼讀技能的原子提交（data/synthetic.mjs commitPracticeLog、commitSkillRun；純函式在 features/practice-log.mjs、features/phonics-skills.mjs）。
// 兩個資料層實例共用同一份儲存＝同一個瀏覽器的兩個分頁。每一次變更帶自己的 ID，重送、重試同一個 ID 不會算兩次。
const test = require('node:test');
const assert = require('node:assert/strict');
const SY = import('../platform/data/synthetic.mjs');
const ST = import('../platform/data/store.mjs');
const PL = import('../platform/features/practice-log.mjs');
const PS = import('../platform/features/phonics-skills.mjs');

function memStorage() {
  const m = new Map(), s = { failNext: null };
  return Object.assign(s, { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (s.failNext && s.failNext(k)) { s.failNext = null; throw new Error('QuotaExceededError (simulated)'); } m.set(k, String(v)); }, removeItem: k => m.delete(k) });
}
const today = () => '2026-12-23';
async function twoTabs(uid) {
  const { createSyntheticAdapter } = await SY;
  const s = memStorage(), a = createSyntheticAdapter({ storage: s, today }), b = createSyntheticAdapter({ storage: s, today });
  a.signIn(uid); b.signIn(uid);
  return { s, a, b };
}
const add = (opId, ids, from = '課程練習') => ({ opId, add: { ids, from, at: '2026-12-23', courseId: 'cA1', pend: true } });

test('錯題紀錄：兩個分頁同時提交，兩邊的字都在；同一個 ID 重送不會多記', async () => {
  const { a, b } = await twoTabs('demo-s1');
  const [ra, rb] = await Promise.all([a.commitPracticeLog('demo-s1', 'demo-A', add('op-a', ['w1'])), b.commitPracticeLog('demo-s1', 'demo-A', add('op-b', ['w2', 'w1']))]);
  assert.equal(ra.applied, true); assert.equal(rb.applied, true);
  const L = await a.getPracticeLog('demo-s1', 'demo-A');
  assert.deepEqual(L.mistakes.map(x => x.id).sort(), ['w1', 'w1', 'w2']);
  assert.equal(L.pending.w1.n, 2); assert.equal(L.pending.w2.n, 1);
  const again = await b.commitPracticeLog('demo-s1', 'demo-A', add('op-a', ['w1']));
  assert.equal(again.applied, false, '重送同一個 ID：不再記');
  const L2 = await a.getPracticeLog('demo-s1', 'demo-A');
  assert.equal(L2.mistakes.length, 3); assert.equal(L2.pending.w1.n, 2);
});

test('待訂正：訂正和另一個分頁的新錯字同時提交，兩個都保留；訂正重送不會刪掉之後又答錯的字', async () => {
  const { a, b } = await twoTabs('demo-s1');
  await a.commitPracticeLog('demo-s1', 'demo-A', add('m1', ['w1', 'w2']));
  await Promise.all([a.commitPracticeLog('demo-s1', 'demo-A', { opId: 'f1', fixed: ['w1'] }), b.commitPracticeLog('demo-s1', 'demo-A', add('m2', ['w3']))]);
  let L = await a.getPracticeLog('demo-s1', 'demo-A');
  assert.deepEqual(Object.keys(L.pending).sort(), ['w2', 'w3']);
  assert.equal(L.mistakes.length, 3, '訂正後錯題紀錄保留');
  await b.commitPracticeLog('demo-s1', 'demo-A', add('m3', ['w1']));   // 之後 w1 又答錯
  const r = await a.commitPracticeLog('demo-s1', 'demo-A', { opId: 'f1', fixed: ['w1'] });   // 上一次訂正的重送
  assert.equal(r.applied, false);
  L = await a.getPracticeLog('demo-s1', 'demo-A');
  assert.ok(L.pending.w1, '舊的訂正重送不會把後來又答錯的字移出待訂正');
});

test('錯題紀錄：寫不進去就丟錯、什麼都沒改；同一個 ID 再送一次只記一次；不在這班、沒有 ID 拒絕', async () => {
  const { s, a } = await twoTabs('demo-s3');
  const { practiceLogKey } = await ST;
  s.failNext = k => k === practiceLogKey('demo-s3', 'demo-A');
  await assert.rejects(a.commitPracticeLog('demo-s3', 'demo-A', add('x1', ['w1'])), /write failed/);
  assert.equal((await a.getPracticeLog('demo-s3', 'demo-A')).mistakes.length, 0);
  assert.equal((await a.commitPracticeLog('demo-s3', 'demo-A', add('x1', ['w1']))).applied, true);
  assert.equal((await a.commitPracticeLog('demo-s3', 'demo-A', add('x1', ['w1']))).applied, false);
  assert.equal((await a.getPracticeLog('demo-s3', 'demo-A')).mistakes.length, 1);
  await assert.rejects(a.commitPracticeLog('demo-s3', 'demo-C', add('x2', ['w1'])), /not in this class/);
  await assert.rejects(a.commitPracticeLog('demo-s3', 'demo-A', { add: { ids: ['w1'] } }), /op id/);
  await assert.rejects(a.commitPracticeLog('demo-s1', 'demo-A', add('x3', ['w1'])), e => e.code === 'permission-denied', '別人的錯題紀錄不能寫');
});

test('錯題紀錄規則（純函式）：每一次變更記 ID，重送不算；舊紀錄沒有 ops 也能讀', async () => {
  const { mergePracticeLog, normalizeLog, emptyLog } = await PL;
  const r1 = mergePracticeLog(emptyLog(), add('o1', ['a']));
  assert.equal(r1.applied, true); assert.deepEqual(r1.log.ops, ['o1']);
  assert.equal(mergePracticeLog(r1.log, add('o1', ['a'])).applied, false);
  assert.deepEqual(normalizeLog({ mistakes: [{ id: 'a' }], pending: { a: { n: 1 } } }), { mistakes: [{ id: 'a' }], pending: { a: { n: 1 } } }, '舊資料原樣');
});

test('拼讀技能：兩個分頁同時做完同一堂的兩站，兩站都記下；同一站兩輪同時，第一次的結果只記先到的那一輪', async () => {
  const { a, b } = await twoTabs('demo-s1');
  const { newRun, attempt, runDelta } = await PS;
  const items = [{ key: 's1' }, { key: 's2' }];
  let r1 = newRun(9, 'swap', items); r1 = attempt(attempt(r1, 0, true, true), 1, true, true); r1.id = 'run-1';
  let r2 = newRun(9, 'dict', items); r2 = attempt(attempt(r2, 0, false, true), 0, true, true); r2 = attempt(r2, 1, true, true); r2.id = 'run-2';
  await Promise.all([a.commitSkillRun('demo-s1', 'demo-A', runDelta(r1, '2026-12-23')), b.commitSkillRun('demo-s1', 'demo-A', runDelta(r2, '2026-12-23'))]);
  let P = (await a.getSkillProgress('demo-s1', 'demo-A')).lessons[9];
  assert.equal(P.swap.runs, 1); assert.equal(P.dict.runs, 1); assert.equal(P.dict.first.s1, false); assert.equal(P.dict.retries.s1, 1);
  // 同一站另一輪（別的分頁），全對：first 不變
  let r3 = newRun(9, 'dict', items); r3 = attempt(attempt(r3, 0, true, true), 1, true, true); r3.id = 'run-3';
  await b.commitSkillRun('demo-s1', 'demo-A', runDelta(r3, '2026-12-24'));
  P = (await a.getSkillProgress('demo-s1', 'demo-A')).lessons[9];
  assert.equal(P.dict.first.s1, false, '第一次的結果不會被後來的一輪蓋掉'); assert.equal(P.dict.runs, 2);
  // 重送同一輪：不再加次數、不再加再試次數
  const again = await a.commitSkillRun('demo-s1', 'demo-A', runDelta(r2, '2026-12-23'));
  assert.equal(again.applied, false);
  P = (await a.getSkillProgress('demo-s1', 'demo-A')).lessons[9];
  assert.equal(P.dict.runs, 2); assert.equal(P.dict.retries.s1, 1);
});

test('拼讀技能：寫不進去就丟錯；再送一次只記一次；壞掉的、不在這班的拒絕', async () => {
  const { s, a } = await twoTabs('demo-s1');
  const { skillKey } = await ST;
  const { newRun, attempt, runDelta } = await PS;
  let r = newRun(9, 'swap', [{ key: 's1' }]); r = attempt(r, 0, true, true); r.id = 'run-x';
  s.failNext = k => k === skillKey('demo-s1', 'demo-A');
  await assert.rejects(a.commitSkillRun('demo-s1', 'demo-A', runDelta(r, '2026-12-23')), /write failed/);
  assert.deepEqual((await a.getSkillProgress('demo-s1', 'demo-A')).lessons, {});
  assert.equal((await a.commitSkillRun('demo-s1', 'demo-A', runDelta(r, '2026-12-23'))).applied, true);
  assert.equal((await a.commitSkillRun('demo-s1', 'demo-A', runDelta(r, '2026-12-23'))).applied, false);
  assert.equal((await a.getSkillProgress('demo-s1', 'demo-A')).lessons[9].swap.runs, 1);
  await assert.rejects(a.commitSkillRun('demo-s1', 'demo-B', runDelta(r, '2026-12-23')), /not in this class/);
  await assert.rejects(a.commitSkillRun('demo-s1', 'demo-A', { ...runDelta(r, 'd'), skill: 'bogus' }), /refused/);
  await assert.rejects(a.commitSkillRun('demo-s1', 'demo-A', { ...runDelta(r, 'd'), runId: '' }), /refused/);
});
 
test('跨教材原子錯題提交：保留每字實際課程、不同分頁、重送及寫入失敗行為', async()=>{
  const {s,a,b}=await twoTabs('demo-s1');
  const {practiceLogKey}=await ST;
  const op={opId:'mix-1',add:{ids:['w1','w2'],courseIds:['bookA','bookB'],units:['u1','u1'],at:'2026-12-25',from:'課程練習'}};
  s.failNext=k=>k===practiceLogKey('demo-s1','demo-A');
  await assert.rejects(a.commitPracticeLog('demo-s1','demo-A',op),/write failed/);
  assert.equal((await a.getPracticeLog('demo-s1','demo-A')).mistakes.length,0);
  await Promise.all([a.commitPracticeLog('demo-s1','demo-A',op),b.commitPracticeLog('demo-s1','demo-A',add('legacy-1',['w3']))]);
  const log=await a.getPracticeLog('demo-s1','demo-A');
  assert.equal(log.pending.w1.courseId,'bookA');assert.equal(log.pending.w2.courseId,'bookB');assert.equal(log.pending.w3.courseId,'cA1');
  assert.equal(log.mistakes.length,3);
  assert.equal((await b.commitPracticeLog('demo-s1','demo-A',op)).applied,false);
  assert.equal((await b.getPracticeLog('demo-s1','demo-A')).mistakes.length,3);
  await assert.rejects(a.commitPracticeLog('demo-s1','demo-C',op),/not in this class/);
});
