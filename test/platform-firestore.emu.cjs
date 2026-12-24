// 新平台正式資料層（platform/data/firestore/）在 Firestore＋Auth Emulator 上跑，規則用 bhcs-system 班級隔離規則的複本（test/fixtures/bhcs-firestore.rules）。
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
const { doc, setDoc, getDoc, deleteDoc } = firestore;

const PROJECT = 'demo-bhcs-platform';
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST, AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!FS_HOST || !AUTH_HOST) throw Error('Use only the Firestore and Auth emulators (run through firebase emulators:exec).');
const day = o => new Date(Date.now() + (8 + 24 * o) * 3600000).toISOString().slice(0, 10);
const TODAY = day(0), YESTERDAY = day(-1);
const A = '合成-甲班', B = '合成-乙班', C = '合成-丙班';
let passed = 0;
const results = [];
async function step(name, fn) { await fn(); passed++; results.push(name); console.log('  ok  ' + name); }
const rejects = async (p, re, label) => { try { await p; } catch (e) { if (re && !re.test(`${e.code} ${e.name} ${e.reason} ${e.message}`)) throw Error(label + ': wrong error ' + e.code + ' ' + e.message); return e; } throw Error(label + ': expected an error'); };

(async () => {
  const { createFirestoreAdapter } = await import(path.join(__dirname, '..', 'platform', 'data', 'firestore', 'index.mjs'));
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
    const t1 = await authUser('bhcst0001@bhcs.local'), t2 = await authUser('bhcst0002@bhcs.local');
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
      for (const c of [A, B, C]) { await setDoc(doc(db, 'vm_classes', c), { level: '國小', grade: c }); await setDoc(doc(db, 'vm_class_settings', c), { newWordsPerDay: 7, startDate: YESTERDAY }); }
      // cA 的單元引用 cRef 的字（多對多；cRef 只分派給丙班）：_index.s.cRef＝['cA']
      await setDoc(doc(db, 'vm_bundles', '_index'), { c: 1, w: { cA: 1, cB: 1, cRef: 1, cX: 1 }, s: { cRef: ['cA'] } });
      await setDoc(doc(db, 'vm_bundles', 'courses'), { ver: 1, items: {
        cA: { name: '甲班課本', classIds: [A], units: [{ id: 'u1', name: '第 1 課', groups: [{ rule: 'sh', wordIds: ['w_cRef_ship'] }] }] },
        cB: { name: '乙班課本', classIds: [B] }, cRef: { name: '丙班課本', classIds: [C] }, cX: { name: '未分派', classIds: [] } } });
      await setDoc(doc(db, 'vm_bundles', 'w_cA'), { cid: 'cA', ver: 1, words: words('cA', wA) });
      await setDoc(doc(db, 'vm_bundles', 'w_cB'), { cid: 'cB', ver: 1, words: words('cB', wB) });
      await setDoc(doc(db, 'vm_bundles', 'w_cRef'), { cid: 'cRef', ver: 1, words: words('cRef', wRef) });
      await setDoc(doc(db, 'vm_bundles', 'w_cX'), { cid: 'cX', ver: 1, words: words('cX', ['zz']) });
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
