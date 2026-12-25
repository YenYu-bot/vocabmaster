// 新平台資料層：合成資料的形狀照 VocabMaster、每個帳號分開存、只看得到本班課程、正式資料層還沒接。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = import('../platform/data/adapter.mjs');
const ST = import('../platform/data/store.mjs');

function memStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const today = () => '2026-12-23';

test('學生資料欄位照 VocabMaster vm_users；sr 的 key 是 班級ID_單字ID', async () => {
  const { createAdapter } = await A;
  const ad = createAdapter('synthetic', { storage: memStorage(), today });
  for (const a of await ad.listAccounts()) {
    const u = await ad.getUser(a.id);
    for (const k of ['score', 'sr', 'daily_progress', 'quiz_stats', 'notebook', 'known', 'completed_courses']) assert.ok(k in u, a.id + ' ' + k);
    for (const k of Object.keys(u.sr)) assert.match(k, /^demo-[AB]_w-/);
    for (const k of Object.keys(u.sr)) assert.ok(a.classes.includes(k.split('_')[0]), '排程只在自己的班');
  }
  const ws = await ad.getWords(['cA1']);
  for (const w of ws) { assert.deepEqual(Object.keys(w).filter(k => !['ex', 'phonetic', 'unit', 'rule'].includes(k)).sort(), ['cid', 'en', 'id', 'pos', 'zh']); }
  const cs = await ad.getCourses();
  for (const c of cs) assert.ok(Array.isArray(c.classIds) && c.id && c.name);
});

test('合成學生：甲 A 班、乙 B 班、丙 A＋B 班；第 4 批加了丁 A 班、戊 B 班（老師端每班至少 3 人）', async () => {
  const { createAdapter } = await A;
  const ad = createAdapter('synthetic', { storage: memStorage(), today });
  assert.deepEqual((await ad.listAccounts()).map(a => a.classes), [['demo-A'], ['demo-B'], ['demo-A', 'demo-B'], ['demo-A'], ['demo-B']]);
  assert.equal(await ad.getAccount('nobody'), null);
  await assert.rejects(ad.getUser('nobody'), /no such account/);
});

test('畫面上只列 classIds 有本班的課程（真正隔離之後由 Firestore 規則保證）', async () => {
  const { createAdapter, visibleCourses } = await A;
  const ad = createAdapter('synthetic', { storage: memStorage(), today });
  const all = await ad.getCourses();
  assert.deepEqual(visibleCourses(all, 'demo-A').map(c => c.id), ['cS', 'cA1', 'cA2', 'ph1', 'ph2', 'ph3', 'ph4', 'ph5']);
  assert.deepEqual(visibleCourses(all, 'demo-B').map(c => c.id), ['cS', 'cB1', 'ph1', 'ph2', 'ph3', 'ph4']);
  assert.deepEqual(visibleCourses(all, 'demo-X'), []);
  assert.deepEqual(visibleCourses([{ id: 'old', classId: 'demo-A' }], 'demo-A').map(c => c.id), ['old'], '舊資料只有 classId 也認得');
});

test('每個帳號分開存：寫甲的資料不影響乙；寫入次數分開記', async () => {
  const { createAdapter } = await A;
  const { userDocKey, writeLogKey } = await ST;
  const storage = memStorage();
  const ad = createAdapter('synthetic', { storage, today });
  const before = await ad.getUser('demo-s2');
  await ad.updateUser('demo-s1', { score: 999, notebook: ['x'] });
  assert.equal((await ad.getUser('demo-s1')).score, 999);
  assert.deepEqual(await ad.getUser('demo-s2'), before);
  assert.equal(ad.writeLog('demo-s1').length, 1);
  assert.deepEqual(ad.writeLog('demo-s1')[0].fields, ['notebook', 'score']);
  assert.equal(ad.writeLog('demo-s2').length, 0);
  assert.ok(storage.getItem(userDocKey('demo-s1')).includes('999'));
  assert.ok(!storage.getItem(userDocKey('demo-s2')).includes('999'));
  assert.notEqual(writeLogKey('demo-s1'), writeLogKey('demo-s2'));
  const u = await ad.getUser('demo-s1'); u.score = 1;   // 拿到的是複本
  assert.equal((await ad.getUser('demo-s1')).score, 999);
});

test('updateUser 照 Firestore updateDoc：頂層欄位整個換掉', async () => {
  const { createAdapter } = await A;
  const ad = createAdapter('synthetic', { storage: memStorage(), today });
  await ad.updateUser('demo-s3', { daily_progress: { k: { quizDone: true } } });
  assert.deepEqual((await ad.getUser('demo-s3')).daily_progress, { k: { quizDone: true } });
});

test('任務暫存 key 帶帳號、班級、日期；只清這個帳號前幾天的', async () => {
  const { taskKey, sweepOldTasks, writeJSON } = await ST;
  const s = memStorage();
  assert.notEqual(taskKey('u1', 'A', '2026-12-23'), taskKey('u2', 'A', '2026-12-23'));
  assert.notEqual(taskKey('u1', 'A', '2026-12-23'), taskKey('u1', 'B', '2026-12-23'));
  writeJSON(s, taskKey('u1', 'A', '2026-12-22'), 1); writeJSON(s, taskKey('u1', 'A', '2026-12-23'), 2); writeJSON(s, taskKey('u2', 'A', '2026-12-22'), 3);
  sweepOldTasks(s, 'u1', '2026-12-23');
  assert.deepEqual([...s._m.keys()].sort(), [taskKey('u1', 'A', '2026-12-23'), taskKey('u2', 'A', '2026-12-22')].sort());
});

test('VocabMaster 正式資料層還沒接：呼叫就丟錯，不會偷偷連 Firebase', async () => {
  const { createAdapter } = await A;
  const ad = createAdapter('vocabmaster');
  assert.equal(ad.kind, 'vocabmaster');
  assert.throws(() => ad.getUser('x'), /not connected yet/);
  assert.throws(() => createAdapter('other'), /unknown adapter/);
});

test('正式資料層只有明確傳進來才用：介面要完整，不然丟錯', async () => {
  const { createAdapter } = await A;
  const { VOCABMASTER_METHODS } = await import('../platform/data/vocabmaster.mjs');
  const full = { kind: 'vocabmaster', ...Object.fromEntries(VOCABMASTER_METHODS.map(m => [m, () => m])) };
  assert.equal(createAdapter('vocabmaster', { firestore: full }), full);
  const { getUser, ...partial } = full;
  assert.throws(() => createAdapter('vocabmaster', { firestore: partial }), /missing: getUser/);
  assert.throws(() => createAdapter('vocabmaster', { firestore: { kind: 'synthetic' } }), /createFirestoreAdapter/);
  const { createFirestoreAdapter } = await import('../platform/data/firestore/index.mjs');
  const fake = { sdk: { firestore: {}, auth: {} }, db: {}, auth: {} };
  assert.throws(() => createFirestoreAdapter(fake), /only the emulator/);
  const real = createFirestoreAdapter({ ...fake, emulator: true });
  assert.deepEqual(VOCABMASTER_METHODS.filter(m => typeof real[m] !== 'function'), []);
});

test('平台程式沒有 Firebase、網路請求或 iframe（正式資料層 data/firestore/ 除外，而且沒有別的檔案 import 它）；每個檔案不超過 500 行', async () => {
  const fs = require('fs'), path = require('path');
  const root = path.join(__dirname, '..', 'platform');
  const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
  walk(root);
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(t.split('\n').length <= 500, f + ' 超過 500 行');
    const code = t.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const firestoreDir = f.includes(path.join('platform', 'data', 'firestore') + path.sep);
    if (/\.(mjs|html)$/.test(f) && !firestoreDir) {
      assert.ok(!/firebase[\w-]*\.js|gstatic|initializeApp|getFirestore|\bfetch\(|XMLHttpRequest/i.test(code), f + ' 不能有 Firebase 或網路請求');
      if(f===path.join(root,'views','original-practice.mjs')) {
        assert.equal((code.match(/<iframe/g)||[]).length,1);
        assert.ok(code.includes('sandbox="allow-scripts"') && !code.includes('allow-same-origin') && code.includes('frame.srcdoc=originalPracticeHtml') && code.includes("default-src \'none\'".replace(/'/g,"\\'")), '唯一 iframe 只容許本地 srcdoc + 嚴格 CSP');
      }else assert.ok(!/<iframe/i.test(code), f+' 不能有 iframe');
    }
    if (/\.(mjs|html)$/.test(f) && !firestoreDir) assert.ok(!/from\s+['"][^'"]*firestore\/|import\(\s*['"][^'"]*firestore\//.test(code), f + ' 不能 import 正式資料層（只能由呼叫的人明確建立再傳進來）');
    if (firestoreDir) assert.ok(!/AIza|bhcs-system\.firebaseapp|projectId:\s*['"]bhcs-system/.test(code), f + ' 不能放正式專案的設定');
  }
});
