// 新平台正式資料層（platform/data/firestore/）在 Firestore＋Auth Emulator 上跑，規則用 bhcs-system 班級隔離規則的複本（test/fixtures/bhcs-firestore.rules）。
// platform-13：真的資料層（同一份 data/contract-methods.mjs）對真的規則——老師任務、每日實例、進度、逾期補做、每課獎勵（待確認 → 確認一次、
//   上限、任務和自主練習不能重複領）、借字投影 r_{課程}（乙班只拿到借來的字，不是整份別班的單字包）、列出／查詢的拒絕、移班後的快取。
// 只用合成資料、demo- 專案，不會連到正式的 bhcs-system 專案。測試帳號由這個測試在 Auth Emulator 建立，密碼每次隨機產生、只放在記憶體、不印出來。
// 執行（CI 也是這樣跑）：
//   npx firebase emulators:exec --config test/fixtures/firebase.platform-emulator.json --only firestore,auth --project demo-bhcs-platform "node test/platform-firestore.emu.cjs"
// 需要 firebase@10.12.0（和 app.js 同一版）、@firebase/rules-unit-testing@3（只用來放種子資料）。
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase/app');
const firestore = require('firebase/firestore');
const authMod = require('firebase/auth');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, deleteDoc, getDocs, collection, query, where, updateDoc, serverTimestamp, runTransaction: runTx } = firestore;

const PROJECT = 'demo-bhcs-platform';
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST, AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!FS_HOST || !AUTH_HOST) throw Error('Use only the Firestore and Auth emulators (run through firebase emulators:exec).');
const day = o => new Date(Date.now() + (8 + 24 * o) * 3600000).toISOString().slice(0, 10);
const TODAY = day(0), YESTERDAY = day(-1), D2 = day(-2), TOMORROW = day(1);
const A = '合成-甲班', B = '合成-乙班', C = '合成-丙班';
let passed = 0;
const results = [];
async function step(name, fn) { await fn(); passed++; results.push(name); console.log('  ok  ' + name); }
const rejects = async (p, re, label) => { try { await p; } catch (e) { if (re && !re.test(`${e.code} ${e.name} ${e.reason} ${e.message}`)) throw Error(label + ': wrong error ' + e.code + ' ' + e.message); return e; } throw Error(label + ': expected an error'); };

(async () => {
  const { createFirestoreAdapter } = await import(path.join(__dirname, '..', 'platform', 'data', 'firestore', 'index.mjs'));
  const { buildBundles } = await import(path.join(__dirname, '..', 'platform', 'features', 'bundles.mjs'));
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: fs.readFileSync(path.join(__dirname, 'fixtures', 'bhcs-firestore.rules'), 'utf8') } });
  const seed = fn => env.withSecurityRulesDisabled(async c => fn(c.firestore()));
  const peek = async (...p) => { let v; await seed(async db => { const s = await getDoc(doc(db, ...p)); v = s.exists() ? s.data() : null; }); return v; };
  const rollout = flags => seed(db => setDoc(doc(db, 'vm_settings', 'class_progress_rollout'), flags));

  // ── Auth Emulator 測試帳號（REST；密碼隨機、只在記憶體）──
  const secrets = new Map();
  async function authUser(email) {
    const password = crypto.randomBytes(18).toString('base64url');
    const r = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
    const j = await r.json(); if (!j.localId) throw Error('auth emulator signUp failed');
    secrets.set(email, password); return j.localId;
  }
  // 一個「分頁／裝置」＝一個 Firebase app（各自的 Firestore 連線、各自的登入）
  const apps = [];
  // faults：模擬存檔失敗。'before'＝送出前就斷線（沒寫進去）；'lost'＝寫進去了但回應掉了。每次用掉一個。
  function client(name, { now = () => Date.now(), faults = [] } = {}) {
    const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: PROJECT + '.firebaseapp.com' }, name);
    const db = firestore.getFirestore(app);
    const [h, p] = FS_HOST.split(':'); firestore.connectFirestoreEmulator(db, h, Number(p));
    const auth = authMod.getAuth(app); authMod.connectAuthEmulator(auth, 'http://' + AUTH_HOST, { disableWarnings: true });
    apps.push(app);
    const fsx = { ...firestore, async runTransaction(d, fn) {
      const f = faults.shift();
      if (f === 'before') throw Object.assign(new Error('simulated network failure before commit'), { code: 'unavailable' });
      const r = await firestore.runTransaction(d, fn);
      if (f === 'lost') throw Object.assign(new Error('simulated lost response after commit'), { code: 'unavailable' });
      return r;
    } };
    const ad = createFirestoreAdapter({ sdk: { firestore: fsx, auth: authMod }, db, auth, emulator: true, now });
    ad._db = db;   // 測試直接用 SDK 繞過資料層，確認規則本身也擋
    return ad;
  }
  const login = (ad, id, email) => ad.signInWithPassword(id, secrets.get(email));

  try {
    // ── 種子資料（合成）──
    const people = [['bhcs00001', '合成生甲', [A]], ['bhcs00002', '合成生乙', [B]], ['bhcs00003', '合成生丙', [A, B]], ['bhcs00004', '合成生丁', [C]]];
    const uids = {};
    for (const [id] of people) uids[id] = await authUser(id + '@stu.bhcs.local');
    const t1 = await authUser('bhcst0001@bhcs.local'), t2 = await authUser('bhcst0002@bhcs.local'), tE = await authUser('bhcst0008@bhcs.local');
    await authUser('admin@bhcs.local');
    const words = (cid, list) => Object.fromEntries(list.map(en => ['w_' + cid + '_' + en, { en, zh: '合成' + en, pos: 'n.', cid }]));
    const wA = ['cat', 'hat', 'bat', 'mat', 'rat', 'sat', 'pat'], wB = ['pen', 'hen', 'ten', 'den', 'men'], wRef = ['ship', 'shop'];
    await seed(async db => {
      for (const [id, name, classes] of people) {
        await setDoc(doc(db, 'vm_uids', uids[id]), { accountId: id, role: 'student' });
        await setDoc(doc(db, 'vm_accounts', id), { role: 'student', name, classes, uid: uids[id], authEmail: id + '@stu.bhcs.local' });
        await setDoc(doc(db, 'logins', id), { authEmail: id + '@stu.bhcs.local', uid: uids[id] });
      }
      await setDoc(doc(db, 'teachers', t1), { userId: 'bhcst0001', name: '合成老師一' });
      await setDoc(doc(db, 'teachers', t2), { userId: 'bhcst0002', name: '合成老師二' });
      await setDoc(doc(db, 'vm_accounts', 'bhcst0001'), { role: 'admin', assignedClasses: [A] });
      await setDoc(doc(db, 'vm_accounts', 'bhcst0002'), { role: 'admin', assignedClasses: [B] });
      await setDoc(doc(db, 'logins', 'bhcst0001'), { authEmail: 'bhcst0001@bhcs.local', uid: t1 });
      await setDoc(doc(db, 'logins', 'bhcst0002'), { authEmail: 'bhcst0002@bhcs.local', uid: t2 });
      await setDoc(doc(db, 'teachers', tE), { userId: 'bhcst0008', name: '合成老師未分班' });
      await setDoc(doc(db, 'vm_accounts', 'bhcst0008'), { role: 'admin', assignedClasses: [] });
      await setDoc(doc(db, 'logins', 'bhcst0008'), { authEmail: 'bhcst0008@bhcs.local', uid: tE });
      for (const c of [A, B, C]) { await setDoc(doc(db, 'vm_classes', c), { level: '國小', grade: c }); await setDoc(doc(db, 'vm_class_settings', c), { newWordsPerDay: 7, startDate: YESTERDAY }); }
      // 教材照匯入工具打包（features/bundles.mjs buildBundles）：cA 的單元借 cRef 的 ship（多對多；cRef 只分派給丁的 C 班）→ r_cA 只有 ship。
      //   cB2（乙班）的單元借 cRef 的 shop：先當成舊工具匯入的（沒有 r_cB2），後面由乙班老師發布借字（publishBorrowedWords）。
      const all = Object.entries({ ...words('cA', wA), ...words('cB', wB), ...words('cRef', wRef), ...words('cX', ['zz']) }).map(([id, w]) => ({ id, ...w }));
      const courses = [
        { id: 'cA', name: '甲班課本', classIds: [A], units: [{ id: 'u1', name: '第 1 課', groups: [{ rule: 'sh', wordIds: ['w_cRef_ship'] }] }] },
        { id: 'cB', name: '乙班課本', classIds: [B] }, { id: 'cRef', name: '丁班課本', classIds: [C] }, { id: 'cX', name: '未分派', classIds: [] },
        { id: 'cB2', name: '乙班借字課本', classIds: [B], units: [{ id: 'u1', name: '第 1 課', groups: [{ rule: 'sh', wordIds: ['w_cRef_shop', 'w_cB_pen'] }] }] }];
      const bundles = buildBundles({ courses, words: all, ver: 1 });
      delete bundles.r_cB2; delete bundles._index.r.cB2;
      for (const [id, d] of Object.entries(bundles)) await setDoc(doc(db, 'vm_bundles', id), d);
      await setDoc(doc(db, 'vm_grammar_sets', 'gs1'), { name: '合成文法', count: 4 });
      await setDoc(doc(db, 'vm_users', 'bhcs00003'), { score: 200, known: {}, sr: {}, completed_courses: [], daily_progress: {}, quiz_stats: {}, achievements: [], joinDate: YESTERDAY });
      await setDoc(doc(db, 'vm_rank', 'bhcs00003'), { name: '合○丙', score: 200, classes: [A, B], learned: 0, done: 0, updatedAt: 1 });
    });
    const ids = (cid, list) => list.map(en => 'w_' + cid + '_' + en);
    const daily = (cls, wordIds, correct, courseWords) => ({ key: cls + '_' + TODAY, classId: cls, today: TODAY, intervals: undefined,
      st: { quiz: wordIds.map(id => [id, 'mc']), ans: wordIds.map((_, i) => ({ ok: i < correct, given: i < correct ? 'ok' : 'x' })), forgot: [] },
      wordIds, courseWords, courseCount: courseWords.length });

    // 嚴格模式打開跑（最嚴的規則）；P0 再用嚴格模式關著跑一次（現行規則）
    await rollout({ strictStudentWrites: true, teacherSummariesOnly: true, writeClassWrongIds: true });
    const tabA = client('tab-a'), tabB = client('tab-b');
    console.log('platform Firestore adapter on the emulator (rules fixture, strict student writes on):');

    await step('登入：學號＋密碼（使用者自己的步驟）→ 對回學號、班級；密碼錯就丟錯', async () => {
      const wrong = client('wrong');
      await rejects(wrong.signInWithPassword('bhcs00003', 'not-the-password'), /auth\//, 'wrong password');
      tabA.resetStats();
      const me = await login(tabA, 'bhcs00003', 'bhcs00003@stu.bhcs.local');
      assert.deepEqual([me.id, me.role, me.classes], ['bhcs00003', 'student', [A, B]]);
      assert.equal(tabA.readStats().reads, 3, 'sign-in reads logins, vm_uids, vm_accounts');
      assert.equal(tabA.signIn('bhcs00003').id, 'bhcs00003');
      assert.equal(tabA.signIn('bhcs00001'), null);
      await login(tabB, 'bhcs00003', 'bhcs00003@stu.bhcs.local');
    });

    const reads = {};
    await step('讀取次數：打開今日任務（甲班）＝ 4 ＋ 班數 ＋ 單字包數', async () => {
      tabA.resetStats();
      const acct = await tabA.getAccount('bhcs00003');
      const classes = await tabA.getClasses(acct.classes);
      const courses = (await tabA.getCourses()).filter(c => c.classIds.includes(A));
      await tabA.getClassSettings(A);
      const ws = await tabA.getWords(courses.map(c => c.id));
      const user = await tabA.getUser('bhcs00003');
      assert.equal(classes.length, 2); assert.deepEqual(courses.map(c => c.id), ['cA']);
      assert.ok(ws.some(w => w.id === 'w_cRef_ship'), 'unit-referenced word from cRef is visible');
      assert.ok(!ws.some(w => w.id === 'w_cRef_shop'), 'unreferenced word of cRef is not listed');
      assert.equal(user.score, 200);
      reads.today = tabA.readStats().reads;
      // _index、courses、班級設定、學習紀錄 4 ＋ vm_classes 2 ＋ w_cA、w_cRef 2 ＝ 8（登入另 3）
      assert.equal(reads.today, 8, tabA.readStats().log.join('\n'));
      tabA.resetStats(); await tabA.getCourses(); await tabA.getWords(['cA']);
      reads.cached = tabA.readStats().reads;
      assert.equal(reads.cached, 0, 'same versions within 60 s: no re-read');
    });

    await step('P0：同一個雙班學生兩個分頁，200 分，甲班 +70、乙班 +50 同時交卷 → 320，兩班完成紀録都在', async () => {
      await tabA.commitStudyDone('bhcs00003', { classId: A, key: A + '_' + TODAY, wordIds: ids('cA', wA), forgot: [] });
      await tabB.commitStudyDone('bhcs00003', { classId: B, key: B + '_' + TODAY, wordIds: ids('cB', wB), forgot: [] });
      tabA.resetStats();
      const [ra, rb] = await Promise.all([
        tabA.commitDailyTask('bhcs00003', daily(A, ids('cA', wA), 7, [{ id: 'cA', wordIds: ids('cA', wA) }])),
        tabB.commitDailyTask('bhcs00003', daily(B, ids('cB', wB), 5, [{ id: 'cB', wordIds: ids('cB', wB) }])),
      ]);
      reads.dailyCommit = tabA.readStats().reads;
      assert.equal(ra.applied && rb.applied, true); assert.equal(ra.gain + rb.gain, 120);
      const u = await peek('vm_users', 'bhcs00003');
      assert.equal(u.score, 320);
      assert.equal(u.daily_progress[A + '_' + TODAY].quizDone, true); assert.equal(u.daily_progress[B + '_' + TODAY].quizDone, true);
      assert.equal(u.daily_progress[A + '_' + TODAY].quizCorrect, 7); assert.equal(u.daily_progress[B + '_' + TODAY].quizCorrect, 5);
      assert.equal((await peek('vm_rank', 'bhcs00003')).score, 320);
      assert.equal((await peek('vm_class_progress', A, 'days', TODAY, 'students', 'bhcs00003')).status, 'completed');
      assert.equal((await peek('vm_class_progress', B, 'days', TODAY, 'students', 'bhcs00003')).accuracy, 100);
      assert.ok(Object.keys(u.sr).some(k => k.startsWith(A + '_')) && Object.keys(u.sr).some(k => k.startsWith(B + '_')), 'review schedule of both classes kept');
    });

    await step('同班兩個分頁同時交卷（同一份作答）→ 只加一次分、答題統計只算一次', async () => {
      const before = await peek('vm_users', 'bhcs00003');
      const d = daily(A, ids('cA', wA), 7, [{ id: 'cA', wordIds: ids('cA', wA) }]);
      const [x, y] = await Promise.all([tabA.commitDailyTask('bhcs00003', d), tabB.commitDailyTask('bhcs00003', d)]);
      assert.equal([x, y].filter(r => r.applied).length, 0, 'already completed today in 甲班');
      const after = await peek('vm_users', 'bhcs00003');
      assert.equal(after.score, before.score); assert.deepEqual(after.quiz_stats, before.quiz_stats);
    });

    await step('另一個學生：同班兩個分頁第一次同時交卷 → 一個寫進去、一個 applied＝false，分數只加一次', async () => {
      const s1a = client('s1-a'), s1b = client('s1-b');
      await login(s1a, 'bhcs00001', 'bhcs00001@stu.bhcs.local'); await login(s1b, 'bhcs00001', 'bhcs00001@stu.bhcs.local');
      await Promise.all([s1a.getUser('bhcs00001'), s1b.getUser('bhcs00001')]);   // 兩個分頁同時第一次登入：只建一份
      const d = daily(A, ids('cA', wA).slice(0, 5), 4, [{ id: 'cA', wordIds: ids('cA', wA) }]);
      const rs = await Promise.all([s1a.commitDailyTask('bhcs00001', d), s1b.commitDailyTask('bhcs00001', d)]);
      assert.equal(rs.filter(r => r.applied).length, 1);
      const u = await peek('vm_users', 'bhcs00001');
      assert.equal(u.score, 40); assert.equal(u.quiz_stats['w_cA_cat'].attempts, 1);
    });

    await step('存檔失敗要丟錯：斷線沒寫進去 → 再存一次加分；寫進去了但回應掉了 → 再存一次不重複加分', async () => {
      const faults = [];
      const s2 = client('s2', { faults });
      await login(s2, 'bhcs00002', 'bhcs00002@stu.bhcs.local');
      await s2.getUser('bhcs00002');
      const d = daily(B, ids('cB', wB), 3, [{ id: 'cB', wordIds: ids('cB', wB) }]);
      faults.push('before');
      await rejects(s2.commitDailyTask('bhcs00002', d), /unavailable/, 'failure before commit');
      assert.equal((await peek('vm_users', 'bhcs00002')).score, 0, 'nothing written');
      s2.resetStats();
      const r1 = await s2.commitDailyTask('bhcs00002', d);
      reads.dailyCommitSolo = s2.readStats().reads;   // 學習紀錄、開關、排名、帳號
      assert.equal(reads.dailyCommitSolo, 4, s2.readStats().log.join('\n'));
      assert.equal(r1.applied, true);
      assert.equal((await peek('vm_users', 'bhcs00002')).score, 30);
      // 自由測驗：寫進去了但回應掉了，畫面用同一個 opId 再送一次
      s2.resetStats(); await s2.getPracticeLog('bhcs00002', B); await s2.getSkillProgress('bhcs00002', B); await s2.listExamRecords('bhcs00002', B);
      reads.practiceScreens = s2.readStats().reads;   // 錯題紀錄 1、拼讀技能 1、考試紀錄查詢（沒有結果也算 1）
      assert.equal(reads.practiceScreens, 3);
      faults.push('lost');
      const op = { opId: 'qz-lost', wid: 'w_cB_pen', ok: true, today: TODAY, classId: B, courseId: 'cB' };
      await rejects(s2.commitQuizAnswer('bhcs00002', op), /unavailable/, 'lost response');
      const again = await s2.commitQuizAnswer('bhcs00002', op);
      assert.equal(again.applied, false); assert.equal(again.gain, 10, 'shows the gain of the first save');
      assert.equal((await peek('vm_users', 'bhcs00002')).score, 40);
      faults.push('lost');
      await rejects(s2.commitDailyTask('bhcs00002', d), /unavailable/, 'lost response on daily task');
      assert.equal((await s2.commitDailyTask('bhcs00002', d)).applied, false);
      assert.equal((await peek('vm_users', 'bhcs00002')).score, 40);
    });

    await step('同時寫：複習本、自由測驗、逾期複習、錯題紀錄、拼讀技能都不會互相蓋掉', async () => {
      // 逾期：先放一個已經逾期的字（甲班），讓逾期複習有東西
      await seed(db => setDoc(doc(db, 'vm_users', 'bhcs00003'), { sr: { [A + '_w_cA_cat']: { level: 1, nextDate: day(-3) } } }, { merge: true }));
      const quizOp = (opId, wid, ok) => ({ opId, wid, ok, today: TODAY, classId: B, courseId: 'cB' });
      const overdue = { opId: 'ov-1', classId: A, today: TODAY, wordIds: ['w_cA_cat'], st: { quiz: [['w_cA_cat', 'mc']], ans: [{ ok: true, given: 'ok' }], forgot: [] } };
      const pa = { opId: 'pl-a', add: { ids: ['w_cA_hat'], from: '課程練習', at: TODAY, courseId: 'cA', pend: true } };
      const pb = { opId: 'pl-b', add: { ids: ['w_cA_bat'], from: '單元闖關', at: TODAY, courseId: 'cA', pend: true } };
      const run = (runId, n, skill) => ({ runId, n, skill, today: TODAY, done: true, items: [['q1', true, 0], ['q2', false, 1]] });
      await Promise.all([
        tabA.commitNotebook('bhcs00003', { add: ['w_cA_mat'] }),
        tabB.commitQuizAnswer('bhcs00003', quizOp('qz-1', 'w_cB_pen', false)),
        tabB.commitQuizAnswer('bhcs00003', quizOp('qz-2', 'w_cB_hen', true)),
        tabA.commitOverdueReview('bhcs00003', overdue),
        tabA.commitPracticeLog('bhcs00003', A, pa), tabB.commitPracticeLog('bhcs00003', A, pb),
        tabA.commitSkillRun('bhcs00003', A, run('run-a', 9, 'swap')), tabB.commitSkillRun('bhcs00003', A, run('run-b', 10, 'blend')),
      ]);
      const u = await peek('vm_users', 'bhcs00003');
      assert.ok(u.notebook.includes('w_cA_mat') && u.notebook.includes('w_cB_pen'), 'notebook: both adds kept');
      assert.deepEqual(u.quiz_stats['w_cB_hen'], { attempts: 2, correct: 2 }, 'daily task + free quiz'); assert.equal(u.quiz_stats['w_cA_cat'].attempts, 2);
      assert.equal(u.sr[A + '_w_cA_cat'].nextDate > TODAY, true, 'overdue word rescheduled');
      assert.equal(u.score, 320 + 10 + 10, 'quiz +10, overdue +10');
      assert.deepEqual(u.point_op_ids.slice().sort(), ['ov-1', 'qz-1', 'qz-2']);
      assert.equal((await peek('vm_rank', 'bhcs00003')).score, u.score);
      const log = await tabA.getPracticeLog('bhcs00003', A);
      assert.deepEqual(Object.keys(log.pending).sort(), ['w_cA_bat', 'w_cA_hat']);
      const sk = await tabB.getSkillProgress('bhcs00003', A);
      assert.equal(sk.lessons['9'].swap.runs, 1); assert.equal(sk.lessons['10'].blend.runs, 1);
      // 重送同一個 opId／runId：不再記
      assert.equal((await tabB.commitQuizAnswer('bhcs00003', quizOp('qz-2', 'w_cB_hen', true))).applied, false);
      assert.equal((await tabA.commitPracticeLog('bhcs00003', A, pa)).applied, false);
      assert.equal((await tabA.commitSkillRun('bhcs00003', A, run('run-a', 9, 'swap'))).applied, false);
      assert.equal((await peek('vm_users', 'bhcs00003')).score, 340);
    });

    await step('文法：4 題答對 +20、同一組今天再做 0 分；分數規則對不上的寫法被規則擋', async () => {
      const r1 = await tabA.commitGrammarSet('bhcs00003', { opId: 'gr-1', setId: 'gs1', correct: 4, total: 4, today: TODAY, classId: A });
      const r2 = await tabA.commitGrammarSet('bhcs00003', { opId: 'gr-2', setId: 'gs1', correct: 4, total: 4, today: TODAY, classId: A });
      assert.equal(r1.gain, 20); assert.equal(r2.gain, 0);
      await rejects(tabA.commitGrammarSet('bhcs00003', { opId: 'gr-3', setId: 'gs1', correct: 5, total: 5, today: TODAY, classId: A }), /too many/, 'more than count');
      // 繞過資料層直接寫：學生自己加分 → 規則擋
      await rejects(firestore.updateDoc(doc(tabA._db, 'vm_users', 'bhcs00003'), { score: 9999 }), /permission/i, 'forged score');
      await rejects(firestore.updateDoc(doc(tabA._db, 'vm_accounts', 'bhcs00003'), { classes: [A, B, C] }), /permission/i, 'forged classes');
      assert.equal((await peek('vm_users', 'bhcs00003')).score, 360);
    });

    await step('考試紀錄：寫一次；同一個 ID 再寫 → already-exists；兩個分頁同時寫只有一份', async () => {
      const id = 'bhcs00003_' + 'Ab12'.repeat(4);
      const rec = { studentId: 'bhcs00003', classId: B, courseId: 'cB', range: '第 1 課', total: 5, correct: 4, wrongIds: ['w_cB_pen'] };
      const saved = await tabA.saveExamRecord(id, rec);
      assert.ok(saved.completedAt > 0);
      const e = await rejects(tabB.saveExamRecord(id, { ...rec, correct: 5, wrongIds: [] }), /already-exists/, 'second write');
      assert.equal(e.code, 'already-exists');
      const id2 = 'bhcs00003_' + 'Zz98'.repeat(4);
      const both = await Promise.allSettled([tabA.saveExamRecord(id2, rec), tabB.saveExamRecord(id2, rec)]);
      assert.equal(both.filter(x => x.status === 'fulfilled').length, 1);
      assert.equal((await tabA.getExamRecord(id)).correct, 4);
      assert.equal((await tabA.listExamRecords('bhcs00003', B)).length, 2);
      assert.equal(await tabA.getExamRecord('bhcs00003_' + 'Nope'.repeat(4)), null);
      assert.equal((await peek('vm_users', 'bhcs00003')).score, 360, 'exam adds no points');
      await rejects(tabA.saveExamRecord('bhcs00003_' + 'Cc33'.repeat(4), { ...rec, classId: C, courseId: 'cRef' }), /permission|other-class/, 'exam for a class not in account');
    });

    await step('跨班：資料層和規則都擋，錯誤會丟出來（不會默默空白）', async () => {
      await rejects(tabA.getWords(['cX']), /permission-denied|not-assigned/, 'unassigned course via adapter');
      await rejects(getDoc(doc(tabA._db, 'vm_bundles', 'w_cX')), /permission/i, 'unassigned bundle via SDK');
      const s1 = client('s1-x'); await login(s1, 'bhcs00001', 'bhcs00001@stu.bhcs.local');
      await rejects(s1.getWords(['cB']), /not-assigned/, '甲 asks for 乙 course');
      await rejects(getDoc(doc(s1._db, 'vm_bundles', 'w_cB')), /permission/i, '甲 reads w_cB directly');
      await rejects(s1.getUser('bhcs00003'), /not-self/, 'another student record');
      await rejects(getDoc(doc(s1._db, 'vm_users', 'bhcs00003')), /permission/i, 'another student record directly');
      await rejects(s1.commitPracticeLog('bhcs00001', B, { opId: 'x1', fixed: ['w'] }), /other-class/, 'practice log in another class');
      await rejects(setDoc(doc(s1._db, 'vm_practice', 'bhcs00001_' + B), { studentId: 'bhcs00001', classId: B, mistakes: [], pending: {}, ops: ['x1'], updatedAt: firestore.serverTimestamp() }), /permission/i, 'practice log for another class directly');
      await rejects(s1.getClassSettings(B), /permission|rules/, 'other class settings');
      await rejects(s1.listRank('class', B), /other-class/, 'other class rank');
      // 畫面上的班級是舊的（主管剛把學生移出甲班）：資料層的檢查會過，規則照樣擋，丟 AccessError（reason＝rules）
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcs00001'), { classes: [C] }, { merge: true }));
      s1.clearCache();
      const e = await rejects(s1.getWords(['cA']), /rules/, 'stale class membership');
      assert.equal(e.code, 'permission-denied');
      await rejects(s1.commitPracticeLog('bhcs00001', A, { opId: 'x2', fixed: ['w'] }), /rules/, 'stale class practice log');
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcs00001'), { classes: [A] }, { merge: true }));
    });

    await step('換帳號：同一個分頁登出、換乙登入 → 只看得到乙的，快取清掉', async () => {
      const t = client('switch');
      await login(t, 'bhcs00001', 'bhcs00001@stu.bhcs.local');
      assert.equal((await t.getWords(['cA'])).length > 0, true);
      await t.signOutAsync();
      await rejects(t.getCourses(), /unauthenticated|登入/, 'signed out');
      await login(t, 'bhcs00002', 'bhcs00002@stu.bhcs.local');
      assert.equal(t.whoami().id, 'bhcs00002');
      await rejects(t.getWords(['cA']), /not-assigned/, 'previous account course');
      await rejects(t.getUser('bhcs00001'), /not-self/, 'previous account record');
      assert.ok((await t.getWords(['cB'])).length === 5);
    });

    await step('別的分頁存了：watchUser 收到最新的分數', async () => {
      const got = new Promise(res => { const stop = tabA.watchUser('bhcs00003', u => { if (u.score === 370) { stop(); res(u); } }); });
      await new Promise(r => setTimeout(r, 300));
      await tabB.commitQuizAnswer('bhcs00003', { opId: 'qz-3', wid: 'w_cB_ten', ok: true, today: TODAY, classId: B, courseId: 'cB' });
      const u = await Promise.race([got, new Promise((_, rej) => setTimeout(() => rej(Error('no snapshot')), 5000))]);
      assert.equal(u.score, 370);
    });

    await step('老師：只讀自己班（名單、每日摘要、考試、拼讀技能）；指派課程只能動自己的班', async () => {
      const t = client('teacher');
      await login(t, 'bhcst0001', 'bhcst0001@bhcs.local');
      assert.deepEqual((await t.staffClasses()).map(c => c.id), [A]);
      t.resetStats();
      const prog = await t.listClassProgress(A, [TODAY]);
      reads.teacherProgress = t.readStats().reads;
      const s3 = prog.find(p => p.id === 'bhcs00003');
      assert.equal(s3.days[TODAY].quizDone, true); assert.equal(s3.score, 370);
      assert.equal(prog.length, 2);
      await rejects(t.listClassProgress(B, [TODAY]), /other-class/, 'other class progress');
      await rejects(firestore.getDocs(firestore.collection(t._db, 'vm_class_progress', B, 'days', TODAY, 'students')), /permission/i, 'other class summaries directly');
      await rejects(getDoc(doc(t._db, 'vm_users', 'bhcs00003')), /permission/i, 'full student record (teacherSummariesOnly)');
      assert.equal((await t.listClassSkills(A)).find(p => p.id === 'bhcs00003').progress.lessons['9'].swap.runs, 1);
      assert.equal((await t.listClassExamRecords(A)).length, 0, '甲班 has no exam (they were 乙班)');
      const t2c = client('teacher2'); await login(t2c, 'bhcst0002', 'bhcst0002@bhcs.local');
      assert.equal((await t2c.listClassExamRecords(B)).length, 2);
      const rep = await t.studentReport('bhcs00003', A, [TODAY]);
      assert.deepEqual(Object.keys(rep.pending).sort(), ['w_cA_bat', 'w_cA_hat']);
      await rejects(t.studentReport('bhcs00002', A, [TODAY]), /other-class/, 'student not in class');
      assert.deepEqual(await t.setCourseClasses('cA', [A]), [A]);
      await rejects(t.setCourseClasses('cA', [A, B]), /other-class/, 'teacher adds another class');
      await rejects(t.setCourseClasses('cB', [B, A]), /not-your-course/, 'teacher edits another class course');
      await rejects(t.createStudents([]), /unimplemented/, 'not in the real layer yet');
    });

    await step('排名：學生讀自己班、全校前 30；讀不到別人的學習紀錄', async () => {
      const cls = await tabA.listRank('class', A), school = await tabA.listRank('school', A);
      assert.ok(cls.every(r => r.classes.includes(A))); assert.ok(school.length >= 1);
      assert.equal(cls.find(r => r.id === 'bhcs00003').name, '合○丙');
    });

    // ── platform-13：資料契約（真的資料層 × 真的規則）──
    const teacher = async (name, id) => { const t = client(name); await login(t, id, id + '@bhcs.local'); return t; };
    const student = async (name, id) => { const t = client(name); await login(t, id, id + '@stu.bhcs.local'); return t; };
    const T1 = await teacher('c-t1', 'bhcst0001'), T2 = await teacher('c-t2', 'bhcst0002'), TE = await teacher('c-te', 'bhcst0008');
    const S1 = await student('c-s1', 'bhcs00001'), S2 = await student('c-s2', 'bhcs00002'), S3 = await student('c-s3', 'bhcs00003'), S3b = await student('c-s3b', 'bhcs00003');
    const ADM = client('c-admin'); await ADM.signInWithPassword('admin@bhcs.local', secrets.get('admin@bhcs.local'));
    const TASK = 'tdaily0000000001', ONLY1 = 'tonly00000000001';
    const task = (o = {}) => ({ id: TASK, classId: A, audience: ['*'], scope: { type: 'unit', courseId: 'cA', unitIds: ['u1'] }, lessonId: 'L1', dailyCount: 5,
      activities: [{ id: 'listen', count: 10 }, { id: 'spell', count: 5 }], pass: { minAccuracy: 80 }, startDate: D2, dueDate: TOMORROW, requireCorrection: true, reward: true, repeat: 'daily', ...o });
    const rid = (t, d) => t + '_' + d;
    const denied = /permission|rules|other-class|not-self|not-staff|not-assigned/;

    await step('任務：老師建任務＋同一個 transaction 建每日實例（規則 getAfter）；別班老師、未分班老師、學生都被擋', async () => {
      const r = await T1.saveTask(task());
      assert.deepEqual(r.runs, [D2, YESTERDAY, TODAY, TOMORROW].map(d => rid(TASK, d)));
      const run = await peek('vm_task_runs', rid(TASK, TODAY));
      assert.deepEqual([run.audience, run.createdBy, run.dueDate], [['*'], 'bhcst0001', TODAY]);
      assert.ok(run.createdAt && typeof run.createdAt.toMillis === 'function', '實例建立時間是伺服器時間');
      const saved = await peek('vm_tasks', TASK);
      assert.ok(!('id' in saved) && saved.createdBy === 'bhcst0001' && saved.scope.unitIds[0] === 'u1');
      await rejects(T2.saveTask(task({ id: 'tother0000000001' })), /other-class/, '乙班老師替甲班派任務（資料層）');
      await rejects(setDoc(doc(T2._db, 'vm_tasks', 'tother0000000002'), { ...(({ id, ...x }) => x)(task()), createdBy: 'bhcst0002', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), /permission/i, '乙班老師直接寫（規則）');
      await rejects(TE.saveTask(task({ id: 'tother0000000003' })), /other-class/, '未分班的老師');
      await rejects(S1.saveTask(task({ id: 'tother0000000004' })), /not-staff/, '學生派任務');
      await rejects(setDoc(doc(S1._db, 'vm_task_runs', rid(TASK, day(2))), { taskId: TASK, classId: A, date: day(2), dueDate: day(2), audience: ['*'], createdBy: 'bhcs00001', createdAt: serverTimestamp() }), /permission/i, '學生自己建實例（規則）');
      // 改任務（延長截止日）：只 update 會改的欄位，建立者、建立時間不動；新的日期補建實例，已經有的不動
      const r2 = await T1.saveTask(task({ dueDate: day(3) }));
      assert.deepEqual(r2.runs, [day(2), day(3)].map(d => rid(TASK, d)));
      assert.deepEqual(await T1.ensureTaskRuns(TASK, D2, day(3)), [], '已經有的不再建');
      await rejects(T2.ensureTaskRuns(TASK, D2, day(3)), denied, '別班老師補實例');
      await rejects(T1.saveTask(task({ classId: B, scope: { type: 'course', courseId: 'cB' } })), /other-class/, '任務換班');
      assert.ok((await T1.saveTask(task({ id: ONLY1, audience: ['bhcs00001'], dueDate: TOMORROW }))).runs.length === 4);
    });

    await step('任務：學生只讀派給自己的（查詢帶 classId＋audience）；別班、沒被指定的同班學生都讀不到', async () => {
      assert.deepEqual((await S1.listTasks(A)).map(t => t.id).sort(), [TASK, ONLY1].sort());
      assert.deepEqual((await S3.listTasks(A)).map(t => t.id), [TASK], '丙（雙班）沒被指定');
      await rejects(S2.listTasks(A), /other-class/, '乙班學生查甲班（資料層）');
      await rejects(getDocs(query(collection(S2._db, 'vm_tasks'), where('classId', '==', A), where('audience', 'array-contains-any', ['*', 'bhcs00002']))), /permission/i, '乙班學生直接查（規則）');
      await rejects(getDocs(query(collection(S1._db, 'vm_tasks'), where('classId', '==', A))), /permission/i, '學生查自己班但沒帶 audience（規則）');
      await rejects(getDoc(doc(S3._db, 'vm_tasks', ONLY1)), /permission/i, '沒被指定的學生讀單筆');
      await rejects(getDocs(collection(S1._db, 'vm_tasks')), /permission/i, '學生列出全部任務');
      await rejects(getDocs(collection(T1._db, 'vm_tasks')), /permission/i, '老師列出全部任務（要帶 classId）');
      await rejects(TE.listTasks(A), /other-class/, '未分班的老師');
      await rejects(getDocs(query(collection(TE._db, 'vm_tasks'), where('classId', '==', A))), /permission/i, '未分班的老師直接查');
      const mine = await S1.myTaskRuns('bhcs00001', A);
      assert.equal(mine.today, TODAY);
      assert.deepEqual(mine.runs.map(x => [x.run.taskId, x.status]).sort(), [[TASK, 'notStarted'], [ONLY1, 'notStarted']]);
      assert.deepEqual(mine.overdue.map(x => x.run.date).sort(), [D2, D2, YESTERDAY, YESTERDAY]);
    });

    await step('進度：只能往前走（未開始 → 進行中 → 完成）、完成時間是伺服器時間、首次答對率寫一次；逾期補做記在原日期（late）', async () => {
      const r1 = await S1.commitTaskProgress(rid(TASK, TODAY), 'bhcs00001', { type: 'start' });
      assert.ok(r1.applied && r1.progress.status === 'inProgress');
      assert.equal((await S1.commitTaskProgress(rid(TASK, TODAY), 'bhcs00001', { type: 'start' })).reason, 'started');
      const r2 = await S1.commitTaskProgress(rid(TASK, TODAY), 'bhcs00001', { type: 'complete', firstTryRate: 85, wrongIds: ['w_cA_cat'] });
      assert.ok(r2.applied && r2.progress.late === false);
      const p = await peek('vm_task_progress', rid(TASK, TODAY) + '_bhcs00001');
      assert.ok(p.completedAt.toMillis() >= p.startedAt.toMillis() && p.firstTryRate === 85 && p.status === 'done');
      assert.equal((await S1.commitTaskProgress(rid(TASK, TODAY), 'bhcs00001', { type: 'complete', firstTryRate: 100, wrongIds: [] })).reason, 'done', '完成以後不重算');
      await rejects(updateDoc(doc(S1._db, 'vm_task_progress', rid(TASK, TODAY) + '_bhcs00001'), { firstTryRate: 100, updatedAt: serverTimestamp() }), /permission/i, '直接改首次答對率（規則）');
      await rejects(updateDoc(doc(S1._db, 'vm_task_progress', rid(TASK, TODAY) + '_bhcs00001'), { status: 'inProgress', updatedAt: serverTimestamp() }), /permission/i, '完成改回進行中（規則）');
      assert.ok((await S1.commitTaskProgress(rid(TASK, TODAY), 'bhcs00001', { type: 'correct', ids: ['w_cA_cat'] })).applied, '完成後訂正');
      // 逾期補做：昨天的實例今天才做 → 記在昨天的實例、late＝true（規則用 request.time 算）
      const late = await S1.commitTaskProgress(rid(TASK, YESTERDAY), 'bhcs00001', { type: 'complete', firstTryRate: 60, wrongIds: [] });
      assert.ok(late.applied && late.progress.late === true && late.progress.date === YESTERDAY);
      assert.equal((await peek('vm_task_progress', rid(TASK, YESTERDAY) + '_bhcs00001')).late, true);
      await rejects(setDoc(doc(S1._db, 'vm_task_progress', rid(TASK, D2) + '_bhcs00001'), { runId: rid(TASK, D2), taskId: TASK, classId: A, studentId: 'bhcs00001', status: 'done', startedAt: serverTimestamp(), completedAt: serverTimestamp(), firstTryRate: 90, wrongIds: [], late: false, updatedAt: serverTimestamp() }), /permission/i, '補做卻標成沒逾期（規則）');
      assert.equal((await S1.commitTaskProgress(rid(TASK, TOMORROW), 'bhcs00001', { type: 'start' })).reason, 'not-open', '明天的實例還不能做（資料層）');
      await rejects(setDoc(doc(S1._db, 'vm_task_progress', rid(TASK, TOMORROW) + '_bhcs00001'), { runId: rid(TASK, TOMORROW), taskId: TASK, classId: A, studentId: 'bhcs00001', status: 'notStarted', updatedAt: serverTimestamp() }), /permission/i, '明天的實例（規則）');
      await rejects(S3.commitTaskProgress(rid(ONLY1, TODAY), 'bhcs00003', { type: 'start' }), denied, '沒被指定的學生寫進度');
      await rejects(S2.commitTaskProgress(rid(TASK, TODAY), 'bhcs00002', { type: 'start' }), denied, '乙班學生寫甲班進度');
      await rejects(S1.commitTaskProgress(rid(TASK, TODAY), 'bhcs00003', { type: 'start' }), /not-self/, '替別人寫');
      await rejects(S1.commitTaskProgress('tnope00000000001_' + TODAY, 'bhcs00001', { type: 'start' }), /no-run/, '沒有的實例（規則回答「沒有」）');
      // 兩個分頁同時第一次完成：只有一份、首次答對率是先到的那一個
      const [x, y] = await Promise.all([S3.commitTaskProgress(rid(TASK, TODAY), 'bhcs00003', { type: 'complete', firstTryRate: 90, wrongIds: [] }),
        S3b.commitTaskProgress(rid(TASK, TODAY), 'bhcs00003', { type: 'complete', firstTryRate: 85, wrongIds: [] })]);
      assert.equal([x, y].filter(v => v.applied).length, 1);
      assert.equal((await peek('vm_task_progress', rid(TASK, TODAY) + '_bhcs00003')).firstTryRate, [x, y].find(v => v.applied).progress.firstTryRate);
    });

    await step('進度：老師看自己班一個實例（查詢帶 classId）——完成、逾期、補做、訂正；別班老師、學生查全班都被擋', async () => {
      const rows = await T1.listRunProgress(rid(TASK, YESTERDAY));
      assert.deepEqual(rows.map(r => [r.studentId, r.status, r.late]), [['bhcs00001', 'done', true], ['bhcs00003', 'overdue', false]]);
      const today = await T1.listRunProgress(rid(TASK, TODAY));
      assert.deepEqual(today.find(r => r.studentId === 'bhcs00001').corrected, ['w_cA_cat']);
      assert.equal(typeof today.find(r => r.studentId === 'bhcs00001').completedAt, 'number', '時間轉成毫秒');
      await rejects(T2.listRunProgress(rid(TASK, TODAY)), denied, '乙班老師');
      await rejects(getDocs(query(collection(T2._db, 'vm_task_progress'), where('classId', '==', A))), /permission/i, '乙班老師直接查');
      await rejects(getDocs(query(collection(S1._db, 'vm_task_progress'), where('classId', '==', A))), /permission/i, '學生查全班進度');
      await rejects(getDocs(collection(T1._db, 'vm_task_progress')), /permission/i, '老師列出全部進度');
      assert.equal((await ADM.listRunProgress(rid(TASK, TODAY))).length, 2, '主管看得到');
    });

    const SET = { enabled: true, cap: 30, conditions: { first80: { points: 20, rule: '首次答對 8 成', minAccuracy: 80 }, perfect: { points: 10, rule: '全對', minAccuracy: 100 } } };
    const lid = (sid, lesson, cond) => `${sid}_${A}_${lesson}_${cond}`;
    await step('獎勵設定：現行＋凍結副本同一批寫（_v1、_v2）；一樣的設定不算新版本；只有該班老師、主管能改', async () => {
      assert.equal((await T1.saveRewardSetting(A, 'L1', SET)).version, 1);
      assert.equal((await T1.saveRewardSetting(A, 'L1', SET)).changed, false);
      const cur = await peek('vm_reward_settings', A + '_L1'), v1 = await peek('vm_reward_settings', A + '_L1_v1');
      assert.equal(cur.updatedAt.toMillis(), v1.updatedAt.toMillis()); assert.equal(v1.conditions.first80.minAccuracy, 80);
      await rejects(T2.saveRewardSetting(A, 'L1', SET), /other-class/, '乙班老師');
      await rejects(S1.saveRewardSetting(A, 'L1', SET), denied, '學生');
      await rejects(setDoc(doc(T1._db, 'vm_reward_settings', A + '_L1_v1'), { ...v1, cap: 999 }), /permission/i, '改凍結副本（規則）');
      assert.equal((await S1.getRewardSetting(A, 'L1')).cap, 30);
      assert.equal(await S1.getRewardSetting(A, 'L9'), null, '還沒設定的課（規則回答「沒有」）');
      await rejects(S2.getRewardSetting(A, 'L1'), /other-class/, '乙班學生');
      await rejects(getDoc(doc(S2._db, 'vm_reward_settings', A + '_L1')), /permission/i, '乙班學生直接讀');
      await T1.saveRewardSetting(A, 'L3', { enabled: true, cap: 30, conditions: { a: { points: 20, rule: 'a', minAccuracy: 0 }, b: { points: 20, rule: 'b', minAccuracy: 0 } } });
    });

    await step('獎勵：自主練習領待確認一次；兩個分頁同時領只有一筆；任務領過的條件自主練習不能再領（反過來也一樣）', async () => {
      const a = await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', accuracy: 90 });
      assert.ok(a.ok && a.entry.amount === 20 && a.entry.settingsVersion === 1 && a.entry.status === 'pending');
      assert.equal((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', accuracy: 95 })).reason, 'duplicate');
      await rejects(setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'first80')), { studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', sourceRef: 'practice', settingsVersion: 1, amount: 20, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '直接再寫一次同一筆（規則：已經有就是 update）');
      assert.equal((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', accuracy: 90 })).reason, 'not-met');
      // 丙：兩個分頁同時用任務成果（今天的實例，首次答對率 90）領 first80 → 一筆
      const c = { studentId: 'bhcs00003', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'task', runId: rid(TASK, TODAY) };
      const [x, y] = await Promise.all([S3.claimReward(c), S3b.claimReward(c)]);
      assert.equal([x, y].filter(v => v.ok).length, 1); assert.equal([x, y].find(v => !v.ok).reason, 'duplicate');
      assert.equal((await peek('vm_reward_ledger', lid('bhcs00003', 'L1', 'first80'))).sourceRef, rid(TASK, TODAY) + '_bhcs00003');
      assert.equal((await S3.claimReward({ ...c, source: 'practice', runId: undefined, accuracy: 100 })).reason, 'duplicate', '任務領過 → 自主練習不能再領同一個條件');
      assert.equal((await S3.claimReward({ ...c, source: 'practice', accuracy: 100 })).reason, 'task-result', '自主練習帶任務實例');
      await rejects(setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'perfect')), { studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', sourceRef: rid(TASK, TODAY) + '_bhcs00001', settingsVersion: 1, amount: 10, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '自主練習的來源寫成任務進度（規則）');
      await rejects(S2.claimReward({ studentId: 'bhcs00002', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', accuracy: 100 }), /other-class/, '乙班學生領甲班');
      await rejects(S1.claimReward({ studentId: 'bhcs00003', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', accuracy: 100 }), /not-self/, '替別人領');
      await rejects(setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'perfect')), { studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', sourceRef: 'practice', settingsVersion: 1, amount: 10, status: 'confirmed', createdAt: serverTimestamp() }), /permission/i, '學生自己寫已確認（規則）');
      // 上限：L3 上限 30、兩個條件各 20 → 第二個資料層就不領
      assert.ok((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L3', conditionId: 'a', source: 'practice', accuracy: 50 })).ok);
      assert.equal((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L3', conditionId: 'b', source: 'practice', accuracy: 50 })).reason, 'cap');
      assert.deepEqual(await S1.lessonRewards('bhcs00001', A, 'L1'), { enabled: true, cap: 30, earned: 0, pending: 20, remaining: 10 });
    });

    await step('獎勵確認：該班老師、主管確認一次，同一次寫 vm_reward_totals；重複確認、別班、偽造累計、超過上限都被擋；學習紀錄不動', async () => {
      const before = await peek('vm_users', 'bhcs00001');
      await rejects(T2.confirmReward(lid('bhcs00001', 'L1', 'first80')), denied, '乙班老師確認');
      await rejects(TE.confirmReward(lid('bhcs00001', 'L1', 'first80')), denied, '未分班老師確認');
      await rejects(S1.confirmReward(lid('bhcs00001', 'L1', 'first80')), /not-staff/, '學生確認');
      const c = await T1.confirmReward(lid('bhcs00001', 'L1', 'first80'));
      assert.ok(c.ok && c.total === 20);
      assert.equal((await T1.confirmReward(lid('bhcs00001', 'L1', 'first80'))).reason, 'already-confirmed');
      const tot = await peek('vm_reward_totals', 'bhcs00001');
      assert.deepEqual([tot.total, tot.byLesson[A + '_L1'], tot.lastLedgerId], [20, 20, lid('bhcs00001', 'L1', 'first80')]);
      await rejects(updateDoc(doc(T1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'first80')), { status: 'pending' }), /permission/i, '改回待確認（規則）');
      await rejects(setDoc(doc(T1._db, 'vm_reward_totals', 'bhcs00001'), { studentId: 'bhcs00001', total: 999, byLesson: {}, lastLedgerId: 'x', updatedAt: serverTimestamp() }), /permission/i, '直接改累計（規則）');
      // 偽造：學生直接建 L3 b（規則不在建立時算上限），老師確認會超過 L3 上限 → 資料層回 cap，硬寫被規則擋
      await setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L3', 'b')), { studentId: 'bhcs00001', classId: A, lessonId: 'L3', conditionId: 'b', source: 'practice', sourceRef: 'practice', settingsVersion: 1, amount: 20, status: 'pending', createdAt: serverTimestamp() });
      assert.ok((await T1.confirmReward(lid('bhcs00001', 'L3', 'a'))).ok);
      assert.equal((await T1.confirmReward(lid('bhcs00001', 'L3', 'b'))).reason, 'cap');
      await rejects(runTx(T1._db, async tx => {
        tx.update(doc(T1._db, 'vm_reward_ledger', lid('bhcs00001', 'L3', 'b')), { status: 'confirmed', confirmedBy: 'bhcst0001', confirmedAt: serverTimestamp() });
        tx.set(doc(T1._db, 'vm_reward_totals', 'bhcs00001'), { studentId: 'bhcs00001', total: 60, byLesson: { [A + '_L1']: 20, [A + '_L3']: 40 }, lastLedgerId: lid('bhcs00001', 'L3', 'b'), updatedAt: serverTimestamp() });
      }), /permission/i, '硬寫超過上限的確認（規則）');
      // 主管確認丙的任務成果
      assert.ok((await ADM.confirmReward(lid('bhcs00003', 'L1', 'first80'))).ok);
      // 老師把 L1 調低（第 2 版）：已確認的不回扣
      assert.equal((await T1.saveRewardSetting(A, 'L1', { enabled: true, cap: 5, conditions: { first80: { points: 5, rule: 'x', minAccuracy: 80 } } })).version, 2);
      assert.deepEqual(await S1.lessonRewards('bhcs00001', A, 'L1'), { enabled: true, cap: 5, earned: 20, pending: 0, remaining: 0 });
      assert.deepEqual(await S1.getRewardTotals('bhcs00001'), { total: 40, byLesson: { [A + '_L1']: 20, [A + '_L3']: 20 } });
      assert.deepEqual(await peek('vm_users', 'bhcs00001'), before, '學習紀錄（score、point_ops）完全不動');
      await rejects(getDoc(doc(T2._db, 'vm_reward_totals', 'bhcs00001')), /permission/i, '乙班老師讀甲班學生的累計');
      await rejects(getDocs(collection(T1._db, 'vm_reward_ledger')), /permission/i, '老師列出全部帳本');
      await rejects(getDocs(collection(T1._db, 'vm_reward_totals')), /permission/i, '老師列出全部累計');
      assert.equal((await T1.listRewardLedger(A, { lessonId: 'L1' })).length, 2);
      await rejects(T2.listRewardLedger(A), /other-class/, '乙班老師查帳本');
    });

    await step('共用單字（借字 r_）：乙班的單元借丁班課本的 shop → 發布後乙班只拿到借來的字，讀不到丁班整份單字包', async () => {
      assert.deepEqual(await S2.getWords(['cB2']), [], '還沒發布：沒有借來的字（也不會去讀別門課程整份的 w_）');
      await rejects(getDoc(doc(S2._db, 'vm_bundles', 'w_cRef')), /permission/i, '乙班學生讀丁班整份單字包（以前 _index.s 放行）');
      await rejects(T1.publishBorrowedWords(['cB2']), /permission|rules/, '甲班老師發布乙班課程（規則：r_ 的課程要在自己班）');
      assert.deepEqual(await T2.publishBorrowedWords(['cB2']), { cB2: 2 }, 'cB2 借丁班的 shop、乙班 cB 的 pen');
      const r = await peek('vm_bundles', 'r_cB2'), idx = await peek('vm_bundles', '_index');
      assert.deepEqual(Object.keys(r.words).sort(), ['w_cB_pen', 'w_cRef_shop']); assert.equal(r.words.w_cRef_shop.cid, 'cRef', '家的 cid 不變');
      assert.equal(idx.r.cB2, r.ver, '_index.r 同一個 transaction 加版本'); assert.deepEqual(idx.s.cRef, ['cA', 'cB2'], '老師不能改 _index.s（匯入時登記的）');
      const S2n = await student('c-s2n', 'bhcs00002');
      const ws = await S2n.getWords(['cB2']);
      assert.deepEqual(ws.map(w => [w.id, w.cid]).sort(), [['w_cB_pen', 'cB'], ['w_cRef_shop', 'cRef']], '只有借來的那兩個字，ID、家都不變；沒有丁班的 ship');
      await rejects(getDoc(doc(S1._db, 'vm_bundles', 'r_cB2')), /permission/i, '甲班學生讀乙班的借字');
      assert.ok((await getDoc(doc(S1._db, 'vm_bundles', 'r_cA'))).exists(), '甲班學生讀自己課程的借字');
      assert.deepEqual(Object.keys((await peek('vm_bundles', 'r_cA')).words), ['w_cRef_ship']);
      assert.deepEqual(await ADM.publishBorrowedWords(['cA', 'cB2']), { cA: 1, cB2: 2 }, '主管發布（找全部單字包）結果一樣');
    });

    await step('列出／查詢：整個集合都不能列；沒帶班的查詢、讀不存在的別人的文件都被擋', async () => {
      for (const col of ['vm_bundles', 'vm_tasks', 'vm_task_runs', 'vm_task_progress', 'vm_reward_settings', 'vm_reward_ledger', 'vm_reward_totals', 'vm_courses', 'vm_words'])
        await rejects(getDocs(collection(T1._db, col)), /permission/i, 'teacher lists ' + col);
      for (const col of ['vm_bundles', 'vm_tasks', 'vm_task_progress', 'vm_reward_ledger'])
        await rejects(getDocs(collection(S1._db, col)), /permission/i, 'student lists ' + col);
      await rejects(getDocs(query(collection(S1._db, 'vm_reward_ledger'), where('classId', '==', A))), /permission/i, '學生查全班帳本');
      await rejects(getDoc(doc(S2._db, 'vm_task_progress', rid(TASK, TODAY) + '_bhcs00009')), /permission/i, '學生讀別人（不存在）的進度');
      await rejects(getDoc(doc(S2._db, 'vm_reward_ledger', 'bhcs00009_' + A + '_L1_first80')), /permission/i, '學生讀別人（不存在）的帳本');
      await rejects(getDoc(doc(S1._db, 'vm_tasks', 'tnope00000000001')), /permission/i, '學生讀不存在的任務');
      await rejects(getDoc(doc(TE._db, 'vm_tasks', 'tnope00000000001')), /permission/i, '未分班老師讀不存在的任務');
    });

    await step('移班、改班以後：畫面上的身分是舊的，資料層的檢查會過，規則照樣擋（每次讀 vm_accounts）', async () => {
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcs00001'), { classes: [C] }, { merge: true }));
      await rejects(S1.commitTaskProgress(rid(ONLY1, TODAY), 'bhcs00001', { type: 'start' }), /rules/, '移出甲班後寫甲班任務進度');
      await rejects(S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', accuracy: 100 }), /rules/, '移出甲班後領甲班獎勵');
      await rejects(S1.listTasks(A), /rules/, '移出甲班後查甲班任務');
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcs00001'), { classes: [A] }, { merge: true }));
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcst0001'), { assignedClasses: [B] }, { merge: true }));
      await rejects(T1.listRunProgress(rid(TASK, TODAY)), /rules/, '老師改到乙班後看甲班進度');
      await rejects(T1.saveRewardSetting(A, 'L1', SET), /rules/, '老師改到乙班後改甲班獎勵');
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcst0001'), { assignedClasses: [A] }, { merge: true }));
      assert.ok((await S1.commitTaskProgress(rid(ONLY1, TODAY), 'bhcs00001', { type: 'start' })).applied, '移回來就可以');
    });

    // 嚴格模式關著（現行規則）：一樣的 P0 案例
    await step('嚴格模式關著（現行規則）：P0 一樣 200＋70＋50＝320', async () => {
      await rollout({});
      await seed(async db => {
        await setDoc(doc(db, 'vm_users', 'bhcs00003'), { score: 200, known: {}, sr: {}, completed_courses: [], daily_progress: {}, quiz_stats: {}, achievements: [], joinDate: YESTERDAY });
        await setDoc(doc(db, 'vm_rank', 'bhcs00003'), { name: '合○丙', score: 200, classes: [A, B], learned: 0, done: 0, updatedAt: 1 });
      });
      const [ra, rb] = await Promise.all([
        tabA.commitDailyTask('bhcs00003', daily(A, ids('cA', wA), 7, [{ id: 'cA', wordIds: ids('cA', wA) }])),
        tabB.commitDailyTask('bhcs00003', daily(B, ids('cB', wB), 5, [{ id: 'cB', wordIds: ids('cB', wB) }])),
      ]);
      assert.ok(ra.applied && rb.applied);
      assert.equal((await peek('vm_users', 'bhcs00003')).score, 320);
      assert.equal((await peek('vm_rank', 'bhcs00003')).score, 320);
    });

    console.log(`PASS platform Firestore adapter: ${passed} scenarios on the emulator; reads — sign-in 3, today-task screen ${reads.today} (cached reload ${reads.cached}), ` +
      `daily-task commit ${reads.dailyCommitSolo} (with a concurrent tab, incl. retries: ${reads.dailyCommit}), practice-log + skills + exams ${reads.practiceScreens}, teacher progress (2 students × 1 day) ${reads.teacherProgress}.`);
  } finally {
    for (const a of apps) await deleteApp(a).catch(() => {});
    await env.cleanup();
  }
})().catch(e => { console.error(e); process.exit(1); });
