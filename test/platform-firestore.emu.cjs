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
// EMU_REPORT_ALL=1：失敗的情境記下來、接著跑下一個（看舊程式、舊規則上哪幾個失敗用）；平常第一個失敗就停
const failures = [];
async function step(name, fn) {
  try { await fn(); } catch (e) { if (!process.env.EMU_REPORT_ALL) throw e; failures.push(name); console.log('  FAIL ' + name + '\n       ' + String(e && e.message).split('\n').slice(0, process.env.EMU_VERBOSE ? 14 : 1).join('\n       ') + (process.env.EMU_VERBOSE ? '\n       at ' + String(e && e.stack).split('\n').filter(l => l.includes('emu.cjs')).slice(0, 2).join(' / ') : '')); return; }
  passed++; results.push(name); console.log('  ok  ' + name);
}
const rejects = async (p, re, label) => { try { await p; } catch (e) { if (re && !re.test(`${e.code} ${e.name} ${e.reason} ${e.message}`)) throw Error(label + ': wrong error ' + e.code + ' ' + e.message); return e; } throw Error(label + ': expected an error'); };

(async () => {
  const { createFirestoreAdapter } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'platform', 'data', 'firestore', 'index.mjs')).href);
  const { buildBundles } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'platform', 'features', 'bundles.mjs')).href);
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
  function client(name, { now = () => Date.now(), faults = [], provision=false, batchFaults=[] } = {}) {
    const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: PROJECT + '.firebaseapp.com' }, name);
    const db = firestore.getFirestore(app);
    const [h, p] = FS_HOST.split(':'); firestore.connectFirestoreEmulator(db, h, Number(p));
    const auth = authMod.getAuth(app); authMod.connectAuthEmulator(auth, 'http://' + AUTH_HOST, { disableWarnings: true });
    apps.push(app);
    let secondaryAuth=null;
    if(provision){const second=initializeApp({projectId:PROJECT,apiKey:'demo-key',authDomain:PROJECT+'.firebaseapp.com'},name+'-secondary');apps.push(second);secondaryAuth=authMod.getAuth(second);authMod.connectAuthEmulator(secondaryAuth,'http://'+AUTH_HOST,{disableWarnings:true});}
    const fsx = { ...firestore, writeBatch(d){
      const b=firestore.writeBatch(d), original=b.commit.bind(b);
      b.commit=async()=>{const fault=batchFaults.shift();if(fault==='denied')throw Object.assign(Error('synthetic denial before write'),{code:'permission-denied'});if(fault==='unknown')throw Object.assign(Error('synthetic unconfirmed request'),{code:'unavailable'});const r=await original();if(fault==='lost')throw Object.assign(Error('synthetic lost reply'),{code:'unavailable'});return r;};return b;
    }, async runTransaction(d, fn) {
      const f = faults.shift();
      if (f === 'definitive') throw Object.assign(Error('synthetic rejected reset'),{code:'failed-precondition'});
      if (f === 'before') throw Object.assign(new Error('simulated network failure before commit'), { code: 'unavailable' });
      const r = await firestore.runTransaction(d, fn);
      if (f === 'lost') throw Object.assign(new Error('simulated lost response after commit'), { code: 'unavailable' });
      return r;
    } };
    const ad = createFirestoreAdapter({ sdk: { firestore: fsx, auth: authMod }, db, auth, emulator: true, now,secondaryAuth });
    ad._auth=auth;ad._db = db;   // 測試直接用 SDK 繞過資料層，確認規則本身也擋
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
        { id: 'cA', name: '甲班課本', classIds: [A], units: [{ id: 'u1', name: '第 1 課', groups: [{ rule: 'sh', wordIds: ['w_cRef_ship'] }] },
          { id: 'uA', name: 'A 單元', groups: [{ rule: '-at', wordIds: ['w_cA_cat', 'w_cA_hat', 'w_cA_bat'] }] }, { id: 'uB', name: 'B 單元', groups: [{ rule: '-at', wordIds: ['w_cA_rat', 'w_cA_sat'] }] }] },
        { id: 'cB', name: '乙班課本', classIds: [B] }, { id: 'cRef', name: '丁班課本', classIds: [C] }, { id: 'cX', name: '未分派', classIds: [] },
        { id: 'cB2', name: '乙班借字課本', classIds: [B], units: [{ id: 'u1', name: '第 1 課', groups: [{ rule: 'sh', wordIds: ['w_cRef_shop', 'w_cB_pen', 'w_cA_hat'] }] }] }];   // platform-14：也借甲班的 hat（家在別班）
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
    const STRICT = { strictStudentWrites: true, teacherSummariesOnly: true, writeClassWrongIds: true, rewardConfirm: true };   // platform-14：rewardConfirm＝確認獎勵的開關（預設關，測試裡才開）
    await rollout(STRICT);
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
    await step('讀取次數：打開今日任務（甲班）＝ 5 ＋ 班數 ＋ 單字包數', async () => {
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
      // _index、courses、班級設定、日計畫、學習紀錄 5 ＋ vm_classes 2 ＋ w_cA、w_cRef 2 ＝ 9（登入另 3）
      assert.equal(reads.today, 9, tabA.readStats().log.join('\n'));
      tabA.resetStats(); await tabA.getCourses(); await tabA.getWords(['cA']);
      reads.cached = tabA.readStats().reads;
      assert.equal(reads.cached, 0, 'same versions within 60 s: no re-read');
    });

    await step('手動今日任務唯讀：只讀本班當日，保持指定順序；無權限與無資料分開', async () => {
      const plan = {date:TODAY, wordIds:['w_cA_bat','w_cA_cat','w_cRef_ship']};
      await seed(async db => { await setDoc(doc(db,'vm_daily_plan',A+'_'+TODAY),plan); await setDoc(doc(db,'vm_daily_plan',B+'_'+TODAY),{date:TODAY,wordIds:['w_cB_pen']}); });
      const onlyA=client('manual-plan-a'); await login(onlyA,'bhcs00001','bhcs00001@stu.bhcs.local');
      onlyA.resetStats(); assert.deepEqual((await onlyA.getClassSettings(A)).todayPlan,plan);
      assert.equal(onlyA.readStats().reads,2);
      await rejects(onlyA.getClassSettings(B),/other.class|permission-denied/,'other class plan');
      await rejects(getDoc(doc(onlyA._db,'vm_daily_plan',B+'_'+TODAY)),/permission-denied/,'direct other class plan');
      await seed(async db=>{await deleteDoc(doc(db,'vm_daily_plan',A+'_'+TODAY));await deleteDoc(doc(db,'vm_daily_plan',B+'_'+TODAY));});
      assert.equal((await onlyA.getClassSettings(A)).todayPlan,null);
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
      assert.equal(reads.dailyCommitSolo, 5, s2.readStats().log.join('\n'));   // platform-14：乙還沒有排名摘要 → 多讀一次獎勵總覽（rewardTotal 要等於總覽）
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
      await rejects(tabA.commitGrammarSet('bhcs00003', { opId: 'gr-3', setId: 'gs1', correct: 5, total: 5, today: TODAY, classId: A }), /stale-grammar/, 'more than count');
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
      const mixed = { ...rec, courseIds: ['cB','cB2'], range: '乙班課本及借字課本' };
      const both = await Promise.allSettled([tabA.saveExamRecord(id2, mixed), tabB.saveExamRecord(id2, mixed)]);
      assert.deepEqual((await tabA.getExamRecord(id2)).courseIds,['cB','cB2']);
      await rejects(tabA.saveExamRecord('bhcs00003_'+'Mbad'.repeat(4),{...mixed,courseIds:['cB','cRef']}),/permission|rules/,'mixed exam second course belongs to another class');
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
      await rejects(t.createStudents([]), /provisioning-disabled/, 'not enabled without secondary Auth');
    });

    await step('排名：依總積分發布固定前 30；拒絕遷移不全、限制跨班任意查詢，只需讀一份', async () => {
      const cls = await tabA.listRank('class', A);
      assert.ok(cls.every(r => r.classes.includes(A)));
      assert.equal(cls.find(r => r.id === 'bhcs00003').name, '合○丙');
      const rankAdmin = client('rank-admin'); await rankAdmin.signInWithPassword('admin@bhcs.local',secrets.get('admin@bhcs.local'));
      await rejects(tabA.listRank('school', A), /rules|school-rank-unpublished/, '沒有摘要不回退跨班查詢');
      await seed(async db => {
        const rankDoc=(id,score,rewardTotal,totalPoints)=>setDoc(doc(db,'vm_rank',id),{name:'合○名',classes:['QA-OTHER'],score,rewardTotal,...(totalPoints===undefined?{}:{totalPoints}),learned:0,done:0});
        for(let i=0;i<30;i++) await rankDoc('qa'+i,1000+i,0,1000+i);
        await rankDoc('qa-winner',999,2000,undefined);
      });
      await rejects(rankAdmin.publishSchoolRankSnapshot(),/rank-migration-required/,'缺 totalPoints 不允許發布假前30');
      await seed(async db => {
        const ranks=await getDocs(collection(db,'vm_rank'));
        for(const r of ranks.docs) if(r.data().totalPoints === undefined) await updateDoc(r.ref,{totalPoints:r.data().score+(r.data().rewardTotal||0)});
      });
      assert.deepEqual(await rankAdmin.publishSchoolRankSnapshot(),{count:30});
      await seed(db=>setDoc(doc(db,'vm_settings','class_progress_rollout'),{schoolRankSnapshotOnly:true},{merge:true}));
      tabA.resetStats();
      const school=await tabA.listRank('school', A);
      assert.equal(school.length,30);
      assert.equal(school[0].id,'qa-winner'); assert.equal(school[0].score,2999);
      assert.ok(school.every(r=>!('classes' in r)&&!('rewardTotal' in r)));
      assert.equal(tabA.readStats().reads,1);
      await rejects(getDocs(query(collection(tabA._db,'vm_rank'),where('classes','array-contains','QA-OTHER'),firestore.limit(1))),/permission/i,'任意查別班限定筆數也不准');
      await rejects(getDocs(query(collection(tabA._db,'vm_rank'),firestore.orderBy('score','desc'),firestore.limit(30))),/permission/i,'舊全校直接查也拒絕');
      assert.ok((await tabA.listRank('class',A)).every(r=>r.classes.includes(A)));
      await rejects(tabA.publishSchoolRankSnapshot(),/not-staff|admin-only/,'學生不能發布');
      await seed(db=>setDoc(doc(db,'vm_settings','class_progress_rollout'),{schoolRankSnapshotOnly:false},{merge:true}));
    });

    // ── platform-13：資料契約（真的資料層 × 真的規則）──
    const teacher = async (name, id) => { const t = client(name); await login(t, id, id + '@bhcs.local'); return t; };
    const student = async (name, id) => { const t = client(name); await login(t, id, id + '@stu.bhcs.local'); return t; };
    const T1 = await teacher('c-t1', 'bhcst0001'), T2 = await teacher('c-t2', 'bhcst0002'), TE = await teacher('c-te', 'bhcst0008');
    const S1 = await student('c-s1', 'bhcs00001'), S2 = await student('c-s2', 'bhcs00002'), S3 = await student('c-s3', 'bhcs00003'), S3b = await student('c-s3b', 'bhcs00003');
    const ADM = client('c-admin'); await ADM.signInWithPassword('admin@bhcs.local', secrets.get('admin@bhcs.local'));
    const TASK = 'tdaily0000000001', ONLY1 = 'tonly00000000001';
    const task = (o = {}) => ({ id: TASK, classId: A, audience: ['*'], scope: { type: 'unit', courseId: 'cA', unitIds: ['uA'] }, lessonId: 'L1', dailyCount: 5,
      activities: [{ id: 'listen', count: 10 }, { id: 'spell', count: 5 }], pass: { minAccuracy: 80 }, startDate: D2, dueDate: TOMORROW, requireCorrection: true, reward: true, repeat: 'daily', ...o });
    const rid = (t, d) => t + '_' + d;
    const denied = /permission|rules|other-class|not-self|not-staff|not-assigned/;

    const SET = { enabled: true, cap: 30, conditions: { first80: { points: 20, rule: '首次答對 8 成', minAccuracy: 80 }, perfect: { points: 10, rule: '全對', minAccuracy: 100 } } };
    await T1.saveRewardSetting(A, 'L1', SET);

    await step('任務：老師建任務＋同一個 transaction 建每日實例（規則 getAfter）；別班老師、未分班老師、學生都被擋', async () => {
      const r = await T1.saveTask(task());
      assert.deepEqual(r.runs, [D2, YESTERDAY, TODAY, TOMORROW].map(d => rid(TASK, d)));
      const run = await peek('vm_task_runs', rid(TASK, TODAY));
      assert.deepEqual([run.audience, run.createdBy, run.dueDate], [['*'], 'bhcst0001', TODAY]);
      assert.ok(run.createdAt && typeof run.createdAt.toMillis === 'function', '實例建立時間是伺服器時間');
      const saved = await peek('vm_tasks', TASK);
      assert.ok(!('id' in saved) && saved.createdBy === 'bhcst0001' && saved.scope.unitIds[0] === 'uA');
      await rejects(T2.saveTask(task({ id: 'tother0000000001' })), /other-class/, '乙班老師替甲班派任務（資料層）');
      await rejects(setDoc(doc(T2._db, 'vm_tasks', 'tother0000000002'), { ...(({ id, ...x }) => x)(task()), createdBy: 'bhcst0002', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), /permission/i, '乙班老師直接寫（規則）');
      await rejects(TE.saveTask(task({ id: 'tother0000000003' })), /other-class/, '未分班的老師');
      await rejects(S1.saveTask(task({ id: 'tother0000000004' })), /not-staff/, '學生派任務');
      await rejects(setDoc(doc(S1._db, 'vm_task_runs', rid(TASK, day(2))), { taskId: TASK, classId: A, date: day(2), dueDate: day(2), audience: ['*'], createdBy: 'bhcs00001', createdAt: serverTimestamp() }), /permission/i, '學生自己建實例（規則）');
      // 改任務（延長截止日）：只 update 會改的欄位，建立者、建立時間不動；新的日期補建實例，已經有的不動
      const r2 = await T1.saveTask(task({ dueDate: day(3) }));
      assert.deepEqual(r2.created, [day(2), day(3)].map(d => rid(TASK, d)));
      assert.deepEqual([r2.version, r2.revised, r2.frozen.sort()], [2, [rid(TASK, TOMORROW)], [D2, YESTERDAY, TODAY].map(d => rid(TASK, d))], 'platform-14：明天的實例修訂成 v2，今天以前的不動');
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

    // platform-14：自主練習要有作答證據（vm_practice_attempts，學生建一次、不能改）
    const evid = async (S, sid, lesson, rate, cls = A, course = 'cA') => (await S.recordPracticeAttempt({ studentId: sid, classId: cls, courseId: course, unitIds: ['uA'], lessonId: lesson, activityId: 'listen', questionCount: 10, firstTryRate: rate, wrongIds: [] })).id;
    await step('獎勵：自主練習領待確認一次；兩個分頁同時領只有一筆；任務領過的條件自主練習不能再領（反過來也一樣）', async () => {
      const a = await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', attemptId: await evid(S1, 'bhcs00001', 'L1', 90) });
      assert.ok(a.ok && a.entry.amount === 20 && a.entry.settingsVersion === 1 && a.entry.status === 'pending');
      assert.equal((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', attemptId: await evid(S1, 'bhcs00001', 'L1', 95) })).reason, 'duplicate');
      await rejects(setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'first80')), { studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', sourceRef: 'practice', settingsVersion: 1, amount: 20, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '直接再寫一次同一筆（規則：已經有就是 update）');
      assert.equal((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', attemptId: await evid(S1, 'bhcs00001', 'L1', 90) })).reason, 'not-met');
      // 丙：兩個分頁同時用任務成果（今天的實例，首次答對率 90）領 first80 → 一筆
      const c = { studentId: 'bhcs00003', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'task', runId: rid(TASK, TODAY) };
      const [x, y] = await Promise.all([S3.claimReward(c), S3b.claimReward(c)]);
      assert.equal([x, y].filter(v => v.ok).length, 1); assert.equal([x, y].find(v => !v.ok).reason, 'duplicate');
      assert.equal((await peek('vm_reward_ledger', lid('bhcs00003', 'L1', 'first80'))).sourceRef, rid(TASK, TODAY) + '_bhcs00003');
      assert.equal((await S3.claimReward({ ...c, source: 'practice', runId: undefined, attemptId: await evid(S3, 'bhcs00003', 'L1', 100) })).reason, 'duplicate', '任務領過 → 自主練習不能再領同一個條件');
      assert.equal((await S3.claimReward({ ...c, source: 'practice', attemptId: await evid(S3, 'bhcs00003', 'L1', 100) })).reason, 'task-result', '自主練習帶任務實例');
      await rejects(setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'perfect')), { studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', sourceRef: rid(TASK, TODAY) + '_bhcs00001', settingsVersion: 1, amount: 10, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '自主練習的來源寫成任務進度（規則）');
      await rejects(S2.claimReward({ studentId: 'bhcs00002', classId: A, lessonId: 'L1', conditionId: 'first80', source: 'practice', attemptId: 'bhcs00002_a0000000000000000' }), /other-class/, '乙班學生領甲班');
      await rejects(S1.claimReward({ studentId: 'bhcs00003', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', attemptId: 'bhcs00003_a0000000000000000' }), /not-self/, '替別人領');
      await rejects(setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'perfect')), { studentId: 'bhcs00001', classId: A, lessonId: 'L1', conditionId: 'perfect', source: 'practice', sourceRef: 'practice', settingsVersion: 1, amount: 10, status: 'confirmed', createdAt: serverTimestamp() }), /permission/i, '學生自己寫已確認（規則）');
      // 上限：L3 上限 30、兩個條件各 20 → 第二個資料層就不領
      assert.ok((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L3', conditionId: 'a', source: 'practice', attemptId: await evid(S1, 'bhcs00001', 'L3', 50) })).ok);
      assert.equal((await S1.claimReward({ studentId: 'bhcs00001', classId: A, lessonId: 'L3', conditionId: 'b', source: 'practice', attemptId: await evid(S1, 'bhcs00001', 'L3', 50) })).reason, 'cap');
      assert.deepEqual(await S1.lessonRewards('bhcs00001', A, 'L1'), { enabled: true, cap: 30, earned: 0, pending: 20, remaining: 10 });
    });

    await step('獎勵確認：該班老師、主管確認一次，同一次寫 vm_reward_totals；重複確認、別班、偽造累計、超過上限都被擋；學習紀錄不動', async () => {
      const before = await peek('vm_users', 'bhcs00001');
      await rejects(T2.confirmReward(lid('bhcs00001', 'L1', 'first80')), denied, '乙班老師確認');
      await rejects(TE.confirmReward(lid('bhcs00001', 'L1', 'first80')), denied, '未分班老師確認');
      await rejects(S1.confirmReward(lid('bhcs00001', 'L1', 'first80')), /not-staff/, '學生確認');
      const c = await T1.confirmReward(lid('bhcs00001', 'L1', 'first80'));
      assert.ok(c.ok && c.classTotal === 20);
      assert.equal((await T1.confirmReward(lid('bhcs00001', 'L1', 'first80'))).reason, 'already-confirmed');
      const tot = await peek('vm_reward_totals', 'bhcs00001_' + A);   // platform-14：一班一份明細＋只有本人、主管讀得到的總覽
      assert.deepEqual([tot.total, tot.byLesson.L1, tot.lastLedgerId, tot.classId], [20, 20, lid('bhcs00001', 'L1', 'first80'), A]);
      assert.deepEqual([(await peek('vm_reward_totals', 'bhcs00001')).total, (await peek('vm_reward_totals', 'bhcs00001')).byLesson], [20, undefined]);
      await rejects(updateDoc(doc(T1._db, 'vm_reward_ledger', lid('bhcs00001', 'L1', 'first80')), { status: 'pending' }), /permission/i, '改回待確認（規則）');
      await rejects(setDoc(doc(T1._db, 'vm_reward_totals', 'bhcs00001_' + A), { studentId: 'bhcs00001', classId: A, total: 999, byLesson: {}, lastLedgerId: 'x', updatedAt: serverTimestamp() }), /permission/i, '直接改累計（規則）');
      // 偽造：學生直接建 L3 b（規則不在建立時算上限），老師確認會超過 L3 上限 → 資料層回 cap，硬寫被規則擋
      const evB = await evid(S1, 'bhcs00001', 'L3', 50);
      await setDoc(doc(S1._db, 'vm_reward_ledger', lid('bhcs00001', 'L3', 'b')), { studentId: 'bhcs00001', classId: A, lessonId: 'L3', conditionId: 'b', source: 'practice', sourceRef: evB, usedRefs: [evB], settingsVersion: 1, amount: 20, status: 'pending', createdAt: serverTimestamp() });
      assert.ok((await T1.confirmReward(lid('bhcs00001', 'L3', 'a'))).ok);
      assert.equal((await T1.confirmReward(lid('bhcs00001', 'L3', 'b'))).reason, 'cap');
      await rejects(runTx(T1._db, async tx => {
        tx.update(doc(T1._db, 'vm_reward_ledger', lid('bhcs00001', 'L3', 'b')), { status: 'confirmed', confirmedBy: 'bhcst0001', confirmedAt: serverTimestamp() });
        tx.set(doc(T1._db, 'vm_reward_totals', 'bhcs00001_' + A), { studentId: 'bhcs00001', classId: A, total: 60, byLesson: { L1: 20, L3: 40 }, lastLedgerId: lid('bhcs00001', 'L3', 'b'), updatedAt: serverTimestamp() });
        tx.set(doc(T1._db, 'vm_reward_totals', 'bhcs00001'), { studentId: 'bhcs00001', total: firestore.increment(20), lastLedgerId: lid('bhcs00001', 'L3', 'b'), updatedAt: serverTimestamp() }, { merge: true });
      }), /permission/i, '硬寫超過上限的確認（規則）');
      // 主管確認丙的任務成果
      assert.ok((await ADM.confirmReward(lid('bhcs00003', 'L1', 'first80'))).ok);
      // 老師把 L1 調低（第 2 版）：已確認的不回扣
      assert.equal((await T1.saveRewardSetting(A, 'L1', { enabled: true, cap: 5, conditions: { first80: { points: 5, rule: 'x', minAccuracy: 80 } } })).version, 2);
      assert.deepEqual(await S1.lessonRewards('bhcs00001', A, 'L1'), { enabled: true, cap: 5, earned: 20, pending: 0, remaining: 0 });
      assert.deepEqual(await S1.getRewardTotals('bhcs00001', A), { classId: A, total: 40, byLesson: { L1: 20, L3: 20 } });
      assert.equal((await S1.pointsOverview('bhcs00001')).rewards, 40);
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
      assert.deepEqual(await T2.publishBorrowedWords(['cB2']), { cB2: 3 }, 'cB2 借丁班的 shop、乙班 cB 的 pen、甲班的 hat');
      const r = await peek('vm_bundles', 'r_cB2'), idx = await peek('vm_bundles', '_index');
      assert.deepEqual(Object.keys(r.words).sort(), ['w_cA_hat', 'w_cB_pen', 'w_cRef_shop']);
      assert.deepEqual(Object.keys(r.src).sort(), ['cA', 'cB', 'cRef'], 'platform-14：記每個家的版本'); assert.equal(r.words.w_cRef_shop.cid, 'cRef', '家的 cid 不變');
      assert.equal(idx.r.cB2, r.ver, '_index.r 同一個 transaction 加版本'); assert.deepEqual(idx.s.cRef, ['cA', 'cB2'], '老師不能改 _index.s（匯入時登記的）');
      const S2n = await student('c-s2n', 'bhcs00002');
      const ws = await S2n.getWords(['cB2']);
      assert.deepEqual(ws.map(w => [w.id, w.cid]).sort(), [['w_cA_hat', 'cA'], ['w_cB_pen', 'cB'], ['w_cRef_shop', 'cRef']], '只有借來的那三個字，ID、家都不變；沒有丁班的 ship');
      await rejects(getDoc(doc(S1._db, 'vm_bundles', 'r_cB2')), /permission/i, '甲班學生讀乙班的借字');
      assert.ok((await getDoc(doc(S1._db, 'vm_bundles', 'r_cA'))).exists(), '甲班學生讀自己課程的借字');
      assert.deepEqual(Object.keys((await peek('vm_bundles', 'r_cA')).words), ['w_cRef_ship']);
      assert.deepEqual(await ADM.publishBorrowedWords(['cA', 'cB2']), { cA: 1, cB2: 3 }, '主管發布（找全部單字包）結果一樣');
    });

    // ══ platform-14：YenYu 12/24 18:16 審查的四個 P0（docs/platform-data-contract.md §10）══
    const { dailyWords } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'platform', 'features', 'contract', 'tasks.mjs')).href);
    const { rankRows } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'platform', 'features', 'rank.mjs')).href);
    const poolA = ['w_cA_cat', 'w_cA_hat', 'w_cA_bat'], poolB = ['w_cA_rat', 'w_cA_sat'];
    const TAB = 'tabunit000000001', TNB = 'tnewb00000000001', TC = 'tcorr00000000001';
    const tAB = (o = {}) => ({ id: TAB, classId: A, audience: ['*'], scope: { type: 'unit', courseId: 'cA', unitIds: ['uA'] }, dailyCount: 2,
      activities: [{ id: 'listen', count: 4 }], pass: { minAccuracy: 80 }, startDate: YESTERDAY, dueDate: day(3), requireCorrection: true, reward: false, repeat: 'daily', ...o });
    const toB = o => tAB({ scope: { type: 'unit', courseId: 'cA', unitIds: ['uB'] }, dailyCount: 1, pass: { minAccuracy: 50 }, ...o });

    await step('通用單元識別及資料層範圍：同名單元分開、主管也不得把未分派課程派給班級、拒絕單元外及外班單字', async () => {
      const {unitLessonId}=await import('../platform/features/contract/lesson-identity.mjs');
      const aKey=await unitLessonId('cA','uA'), bKey=await unitLessonId('cA','uB');
      const aFirst=await unitLessonId('cA','u1'), bFirst=await unitLessonId('cB2','u1');
      assert.notEqual(aFirst,bFirst);
      const sample=tAB({id:'tunitguard000001',startDate:day(20),dueDate:day(20),repeat:'once',lessonId:aKey});
      await rejects(T1.saveTask({...sample,lessonId:bKey}),/bad-lesson/,'另一單元的鍵');
      await rejects(T1.saveTask({...sample,scope:{type:'words',courseId:'cA',unitIds:['uA'],wordIds:['w_cA_rat']}}),/bad-task/,'同課本別單元的字');
      await rejects(T1.saveTask({...sample,scope:{type:'words',courseId:'cA',unitIds:['uA'],wordIds:['w_cB_pen']}}),/bad-task/,'別班字');
      await rejects(ADM.saveTask({...sample,lessonId:bFirst,scope:{type:'unit',courseId:'cB2',unitIds:['u1']}}),/bad-task/,'主管也只能派該班已分派課程');
      assert.equal(await peek('vm_tasks',sample.id),null);
      const a={studentId:'bhcs00001',classId:A,courseId:'cA',unitIds:['uA'],lessonId:aKey,activityId:'meaning',questionCount:3,firstTryRate:67,wrongIds:['w_cA_rat']};
      await rejects(S1.recordPracticeAttempt(a),/bad-evidence/,'錯字不是該單元');
      await rejects(S1.recordPracticeAttempt({...a,lessonId:bKey,wrongIds:['w_cA_cat']}),/bad-evidence/,'課鍵不符');
      const valid={...a,activityId:'unit-meaning',wrongIds:['w_cA_cat']};
      await rejects(S1.recordPracticeAttempt({...valid,firstTryRate:100}),/bad-evidence/,'明細與首次達標率不一致');
      await rejects(S1.recordPracticeAttempt({...valid,questionCount:2}),/bad-evidence/,'未做完整一課');
      await rejects(S1.recordPracticeAttempt({...valid,activityId:'fake-activity'}),/bad-evidence/,'未知活動');
      const good=(await S1.recordPracticeAttempt(valid)).id;
      assert.ok((await T1.listPracticeAttempts(A,{lessonId:aKey})).some(x=>x.id===good));
      assert.ok(!(await T1.listPracticeAttempts(A,{lessonId:bKey})).some(x=>x.id===good));
      const saved=await T1.saveTask({...sample,lessonId:aFirst,scope:{type:'unit',courseId:'cA',unitIds:['u1']}});
      const run=await peek('vm_task_runs',saved.runs[0]);
      assert.deepEqual(run.spec.wordIds,['w_cRef_ship'],'允許明確借入且有效的單字');
      assert.equal(run.spec.lessonId,aFirst);
    });

    await step('P0-1 任務實例凍結：A 單元做到一半 → 老師改成 B 單元、新題數、新門檻 → 今天續做、隔天補做照 A；明天以後的實例、新任務才是 B（規則擋直接改）', async () => {
      const r1 = await T1.saveTask(tAB());
      assert.equal(r1.version, 1);
      const before = await peek('vm_task_runs', rid(TAB, TODAY));
      assert.deepEqual([before.spec.taskVersion, before.spec.scope.unitIds, before.spec.dailyCount, before.spec.pass.minAccuracy, before.spec.wordIds],
        [1, ['uA'], 2, 80, dailyWords(poolA, 2, 1)], '今天＝第 1 天：A 單元的第 3、1 個字');
      assert.ok((await S1.commitTaskProgress(rid(TAB, TODAY), 'bhcs00001', { type: 'start' })).applied, '學生今天做到一半');
      const r2 = await T1.saveTask(toB());
      assert.equal(r2.version, 2);
      assert.deepEqual(r2.revised.sort(), [TOMORROW, day(2), day(3)].map(d => rid(TAB, d)), '只修訂明天以後');
      assert.deepEqual((await peek('vm_task_runs', rid(TAB, TODAY))).spec, before.spec, '今天的實例一個字都沒變');
      assert.equal((await peek('vm_task_runs', rid(TAB, YESTERDAY))).spec.taskVersion, 1, '昨天（逾期待補）的也沒變');
      const tm = await peek('vm_task_runs', rid(TAB, TOMORROW));
      assert.deepEqual([tm.spec.taskVersion, tm.spec.scope.unitIds, tm.spec.dailyCount, tm.spec.pass.minAccuracy, tm.spec.wordIds, tm.revisions.v1.by, tm.revisions.v1.wasCancelled],
        [2, ['uB'], 1, 50, dailyWords(poolB, 1, 2), 'bhcst0001', false]);
      // 續做：照 A 的字、A 的門檻
      assert.equal((await S1.commitTaskProgress(rid(TAB, TODAY), 'bhcs00001', { type: 'complete', firstTryRate: 60, wrongIds: ['w_cA_rat'] })).reason, 'not-in-run', 'B 的字不是今天的題目');
      await rejects(updateDoc(doc(S1._db, 'vm_task_progress', rid(TAB, TODAY) + '_bhcs00001'), { status: 'done', completedAt: serverTimestamp(), firstTryRate: 60, wrongIds: ['w_cA_rat'], late: false, passed: true, fullyDone: false, updatedAt: serverTimestamp() }), /permission/i, '直接寫：錯題不在實例的字裡、照 B 的門檻算達標（規則）');
      const done = await S1.commitTaskProgress(rid(TAB, TODAY), 'bhcs00001', { type: 'complete', firstTryRate: 60, wrongIds: [before.spec.wordIds[0]] });
      assert.deepEqual([done.progress.taskVersion, done.progress.passed, done.progress.fullyDone], [1, false, false], '60 < A 的 80：沒達標');
      // 隔天補做：昨天的實例今天才做，照 A、late
      const late = await S1.commitTaskProgress(rid(TAB, YESTERDAY), 'bhcs00001', { type: 'complete', firstTryRate: 85, wrongIds: [] });
      assert.deepEqual([late.progress.late, late.progress.taskVersion, late.progress.passed, late.progress.fullyDone], [true, 1, true, true]);
      // 規則：今天以前的實例不能改、不能取消；明天以後的取消要明寫
      await rejects(updateDoc(doc(T1._db, 'vm_task_runs', rid(TAB, TODAY)), { spec: tm.spec }), /permission/i, '直接把今天的實例改成 B（規則）');
      await rejects(updateDoc(doc(T1._db, 'vm_task_runs', rid(TAB, TODAY)), { cancelled: { by: 'bhcst0001', at: serverTimestamp(), reason: 'teacher' } }), /permission/i, '取消今天的實例（規則）');
      await rejects(T1.cancelRuns(TAB, [TODAY]), /frozen/, '取消今天的實例（資料層）');
      await rejects(T2.cancelRuns(TAB, [day(3)]), denied, '乙班老師取消');
      assert.deepEqual(await T1.cancelRuns(TAB, [day(3)]), [rid(TAB, day(3))]);
      assert.equal((await peek('vm_task_runs', rid(TAB, day(3)))).cancelled.reason, 'teacher');
      await rejects(setDoc(doc(T1._db, 'vm_task_runs', rid(TAB, day(4))), { taskId: TAB, classId: A, date: day(4), dueDate: day(4), audience: ['*'], createdBy: 'bhcst0001', createdAt: serverTimestamp(), spec: before.spec }), /permission/i, '建一個 spec 是舊版本的實例（規則）');
      // 改任務 v3（延長一天）：取消過的大後天用修訂恢復；新的日期用新版本
      const r3 = await T1.saveTask(toB({ dueDate: day(4) }));
      assert.equal(r3.version, 3);
      const back = await peek('vm_task_runs', rid(TAB, day(3)));
      assert.deepEqual([back.cancelled, back.spec.taskVersion, back.revisions.v2.wasCancelled], [undefined, 3, true]);
      assert.equal((await peek('vm_task_runs', rid(TAB, day(4)))).spec.taskVersion, 3);
      // 學生的今日任務：讀實例本身
      const mine = await S1.myTaskRuns('bhcs00001', A);
      assert.deepEqual(mine.runs.find(x => x.run.taskId === TAB).run.spec.scope.unitIds, ['uA']);
      // 新的任務用 B
      await T1.saveTask(toB({ id: TNB, startDate: TODAY, dueDate: TODAY }));
      assert.deepEqual((await peek('vm_task_runs', rid(TNB, TODAY))).spec.scope.unitIds, ['uB']);
      const rows = await T1.listRunProgress(rid(TAB, TODAY));
      assert.deepEqual(rows.find(x => x.studentId === 'bhcs00001').taskVersion, 1, '老師端看到批改用的版本');
    });

    await step('P0-2 訂正：錯 cat、bat → 訂正 cat → 再加 bat（任務全部完成）；換字、拿掉 cat、改原錯題都被規則擋；測驗完成 ≠ 任務全部完成', async () => {
      await T1.saveTask({ id: TC, classId: A, audience: ['*'], scope: { type: 'words', courseId: 'cA', wordIds: poolA }, dailyCount: 3, activities: [{ id: 'spell', count: 3 }],
        pass: { minAccuracy: 50 }, startDate: TODAY, dueDate: TODAY, requireCorrection: true, reward: false, repeat: 'once' });
      const R = rid(TC, TODAY), P = doc(S3._db, 'vm_task_progress', R + '_bhcs00003');
      const d = await S3.commitTaskProgress(R, 'bhcs00003', { type: 'complete', firstTryRate: 33, wrongIds: ['w_cA_cat', 'w_cA_bat'] });
      await rejects(updateDoc(P, { corrected: ['w_cA_hat'], updatedAt: serverTimestamp() }), /permission/i, '訂正一個不是錯題的字（規則）');
      await rejects(updateDoc(P, { corrected: ['w_cA_cat', 'w_cA_bat', 'w_cA_rat'], updatedAt: serverTimestamp() }), /permission/i, '訂正裡混了別的字（規則）');
      assert.deepEqual([d.progress.status, d.progress.fullyDone], ['done', false]);
      let row = (await T1.listRunProgress(R)).find(x => x.studentId === 'bhcs00003');
      assert.deepEqual([row.status, row.quizDone, row.fullyDone], ['needsCorrection', true, false], '測驗完成、還沒訂正：不算完成老師的要求');
      assert.equal((await S3.commitTaskProgress(R, 'bhcs00003', { type: 'correct', ids: ['w_cA_hat'] })).reason, 'not-wrong');
      assert.ok((await S3.commitTaskProgress(R, 'bhcs00003', { type: 'correct', ids: ['w_cA_cat'] })).applied, '訂正 cat');
      await rejects(updateDoc(P, { corrected: ['w_cA_bat'], updatedAt: serverTimestamp() }), /permission/i, '把 cat 換成 bat（規則）');
      await rejects(updateDoc(P, { corrected: ['w_cA_rat'], updatedAt: serverTimestamp() }), /permission/i, '改成別的字（規則）');
      await rejects(updateDoc(P, { corrected: firestore.deleteField(), updatedAt: serverTimestamp() }), /permission/i, '拿掉 cat（規則）');
      await rejects(updateDoc(P, { corrected: [], updatedAt: serverTimestamp() }), /permission/i, '清空訂正（規則）');
      await rejects(updateDoc(P, { wrongIds: ['w_cA_cat'], updatedAt: serverTimestamp() }), /permission/i, '改原錯題（規則）');
      await rejects(updateDoc(P, { wrongIds: ['w_cA_cat'], fullyDone: true, fullyDoneAt: serverTimestamp(), updatedAt: serverTimestamp() }), /permission/i, '改原錯題讓訂正變完整（規則）');
      await rejects(updateDoc(P, { corrected: ['w_cA_cat', 'w_cA_bat'], updatedAt: serverTimestamp() }), /permission/i, '都訂正了卻不標全部完成（規則）');
      const all = await S3.commitTaskProgress(R, 'bhcs00003', { type: 'correct', ids: ['w_cA_bat'] });
      assert.deepEqual([all.applied, all.progress.corrected, all.progress.fullyDone], [true, ['w_cA_cat', 'w_cA_bat'], true], '再加 bat → 任務全部完成');
      row = (await T1.listRunProgress(R)).find(x => x.studentId === 'bhcs00003');
      assert.deepEqual([row.status, row.fullyDone, typeof row.fullyDoneAt], ['done', true, 'number']);
      await rejects(updateDoc(P, { fullyDone: false, updatedAt: serverTimestamp() }), /permission/i, '全部完成改回沒完成（規則）');
      await rejects(updateDoc(P, { firstTryRate: 100, updatedAt: serverTimestamp() }), /permission/i, '改首次答對率（規則）');
      await rejects(updateDoc(P, { classId: B, updatedAt: serverTimestamp() }), /permission/i, '改班級（規則）');
      const p = await peek('vm_task_progress', R + '_bhcs00003');
      assert.deepEqual([p.wrongIds, p.corrected, p.firstTryRate, p.fullyDone], [['w_cA_cat', 'w_cA_bat'], ['w_cA_cat', 'w_cA_bat'], 33, true]);
    });

    // 固定回歸案例的學生：bhcs00005（甲班），原本 200 分
    const u5 = await authUser('bhcs00005@stu.bhcs.local');
    await seed(async db => {
      await setDoc(doc(db, 'vm_uids', u5), { accountId: 'bhcs00005', role: 'student' });
      await setDoc(doc(db, 'vm_accounts', 'bhcs00005'), { role: 'student', name: '合成生戊', classes: [A], uid: u5, authEmail: 'bhcs00005@stu.bhcs.local' });
      await setDoc(doc(db, 'logins', 'bhcs00005'), { authEmail: 'bhcs00005@stu.bhcs.local', uid: u5 });
      await setDoc(doc(db, 'vm_users', 'bhcs00005'), { score: 200, known: {}, sr: {}, completed_courses: [], daily_progress: {}, quiz_stats: {}, achievements: [], joinDate: YESTERDAY });
      await setDoc(doc(db, 'vm_rank', 'bhcs00005'), { name: '合○戊', score: 200, classes: [A], learned: 0, done: 0, updatedAt: 1 });
    });
    const S5 = await student('c-s5', 'bhcs00005'), S5b = await student('c-s5b', 'bhcs00005');
    const c30 = { enabled: true, cap: 30, conditions: { c30: { points: 30, rule: '首次答對 8 成', minAccuracy: 80 } } };
    const L5 = 'bhcs00005_' + A + '_L5_c30';
    const claim5 = (attemptId, o = {}) => ({ studentId: 'bhcs00005', classId: A, lessonId: 'L5', conditionId: 'c30', source: 'practice', attemptId, ...o });

    await step('P0-3 固定回歸案例：200 → 申請 30 仍 200 → 確認一次 230（排名同一個數）；重送、兩個分頁、指派任務、改設定版本、301 筆其他活動都不再發 30', async () => {
      await T1.saveRewardSetting(A, 'L5', c30);
      assert.deepEqual(await S5.pointsOverview('bhcs00005'), { legacy: 200, rewards: 0, total: 200 });
      const a1 = await evid(S5, 'bhcs00005', 'L5', 90);
      const ev = await peek('vm_practice_attempts', a1);
      assert.deepEqual([ev.courseId, ev.unitIds, ev.lessonId, ev.activityId, ev.questionCount, ev.firstTryRate, ev.wrongIds, typeof ev.submittedAt.toMillis], ['cA', ['uA'], 'L5', 'listen', 10, 90, [], 'function']);
      await rejects(updateDoc(doc(S5._db, 'vm_practice_attempts', a1), { firstTryRate: 100 }), /permission/i, '改作答證據（規則）');
      const c = await S5.claimReward(claim5(a1));
      assert.ok(c.ok && c.entry.status === 'pending' && c.entry.sourceRef === a1);
      assert.deepEqual(await S5.pointsOverview('bhcs00005'), { legacy: 200, rewards: 0, total: 200 }, '申請 30 仍是 200');
      await rollout({ ...STRICT, rewardConfirm: false });
      assert.equal((await T1.confirmReward(L5)).reason, 'confirm-off', '開關關著（試跑）：不寫正式新積分');
      await rollout(STRICT);
      await rejects(T2.confirmReward(L5), denied, '別班老師確認');
      await rejects(TE.confirmReward(L5), denied, '未分班老師確認');
      assert.ok((await T1.confirmReward(L5)).ok);
      assert.deepEqual(await S5.pointsOverview('bhcs00005'), { legacy: 200, rewards: 30, total: 230 }, '確認一次 → 230');
      assert.equal((await peek('vm_rank', 'bhcs00005')).rewardTotal, 30, '排名摘要同一個 transaction 跟著改');
      const rows = rankRows(await S5.listRank('class', A), 'class', { classId: A, week: 0, me: { id: 'bhcs00005' } });
      assert.equal(rows.find(r => r.isMe).pts, 230, '排名用同一個總點數');
      // 不再發第二次
      assert.equal((await S5.claimReward(claim5(a1))).reason, 'duplicate', '重送');
      const a2 = await evid(S5, 'bhcs00005', 'L5', 100);
      assert.equal((await S5.claimReward(claim5(a2))).reason, 'duplicate', '新的證據');
      const two = await Promise.all([S5.claimReward(claim5(a2)), S5b.claimReward(claim5(a2))]);
      assert.deepEqual(two.map(x => x.reason), ['duplicate', 'duplicate'], '兩個分頁');
      await T1.saveTask({ id: 'trew500000000001', classId: A, audience: ['bhcs00005'], scope: { type: 'unit', courseId: 'cA', unitIds: ['uA'] }, lessonId: 'L5', dailyCount: 3,
        activities: [{ id: 'listen', count: 3 }], pass: { minAccuracy: 80 }, startDate: TODAY, dueDate: TODAY, requireCorrection: false, reward: true, repeat: 'once' });
      await S5.commitTaskProgress(rid('trew500000000001', TODAY), 'bhcs00005', { type: 'complete', firstTryRate: 100, wrongIds: [] });
      assert.equal((await S5.claimReward({ ...claim5(undefined), source: 'task', runId: rid('trew500000000001', TODAY) })).reason, 'duplicate', '由指派任務重複申領');
      assert.equal((await T1.saveRewardSetting(A, 'L5', { ...c30, conditions: { c30: { ...c30.conditions.c30, rule: '第 2 版說明' } } })).version, 2);
      assert.equal((await S5.claimReward(claim5(a2))).reason, 'duplicate', '修改設定版本');
      await rejects(setDoc(doc(S5._db, 'vm_reward_ledger', L5), { studentId: 'bhcs00005', classId: A, lessonId: 'L5', conditionId: 'c30', source: 'practice', sourceRef: a2, usedRefs: [a2], settingsVersion: 2, amount: 30, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '直接再建同一個鍵（規則）');
      for (let i = 0; i < 301; i++) await S5.commitQuizAnswer('bhcs00005', { opId: 'p0-op-' + i, wid: 'w_cA_cat', ok: false, today: TODAY, classId: A, courseId: 'cA' });
      assert.equal((await peek('vm_users', 'bhcs00005')).point_ops.length, 300, '舊的 point_ops 只留最近 300 筆');
      assert.equal((await S5.claimReward(claim5(a2))).reason, 'duplicate', '301 筆其他活動以後');
      assert.deepEqual(await S5.pointsOverview('bhcs00005'), { legacy: 200, rewards: 30, total: 230 }, '同一筆 30 只發一次（答錯不加舊積分）');
      assert.equal((await T1.confirmReward(L5)).reason, 'already-confirmed');
      await rejects(updateDoc(doc(T1._db, 'vm_reward_ledger', L5), { status: 'rejected', rejectedBy: 'bhcst0001', rejectedAt: serverTimestamp(), rejectReason: 'x' }), /permission/i, '駁回已確認的（規則）');
    });

    await step('P0-3 老師核對證據、駁回（理由、操作者、時間）→ 學生用新證據重送（留歷史）→ 確認；舊證據、已確認的不能重送；上限、未達門檻、別班老師', async () => {
      await T1.saveRewardSetting(A, 'L6', c30);
      await T1.saveRewardSetting(A, 'L7', { enabled: true, cap: 30, conditions: { a: { points: 20, rule: 'a', minAccuracy: 0 }, b: { points: 20, rule: 'b', minAccuracy: 0 } } });
      await T1.saveRewardSetting(A, 'L8', c30);
      const b1 = await evid(S5, 'bhcs00005', 'L6', 85);
      const L6 = 'bhcs00005_' + A + '_L6_c30';
      assert.ok((await S5.claimReward(claim5(b1, { lessonId: 'L6' }))).ok);
      const ev = await T1.listPracticeAttempts(A, { studentId: 'bhcs00005' });
      assert.ok(ev.some(a => a.id === b1 && a.firstTryRate === 85 && a.questionCount === 10 && typeof a.submittedAt === 'number'), '老師看得到證據');
      await rejects(T2.listPracticeAttempts(A), /other-class/, '乙班老師看甲班證據');
      await rejects(getDocs(query(collection(T2._db, 'vm_practice_attempts'), where('classId', '==', A))), /permission/i, '乙班老師直接查（規則）');
      await rejects(getDoc(doc(S1._db, 'vm_practice_attempts', b1)), /permission/i, '同班別人讀證據（規則）');
      await rejects(T2.rejectReward(L6, '理由'), denied, '乙班老師駁回');
      await rejects(S5.rejectReward(L6, '理由'), /not-staff/, '學生駁回');
      await rejects(T1.rejectReward(L6, ''), /bad-reason/, '沒有理由');
      const rj = await T1.rejectReward(L6, '錯題太多，請重新練習');
      const e6 = await peek('vm_reward_ledger', L6);
      assert.deepEqual([rj.entry.status, e6.rejectedBy, e6.rejectReason, typeof e6.rejectedAt.toMillis], ['rejected', 'bhcst0001', '錯題太多，請重新練習', 'function']);
      assert.equal((await T1.confirmReward(L6)).reason, 'bad-status', '駁回的不能確認');
      assert.equal((await S5.claimReward(claim5(b1, { lessonId: 'L6' }))).reason, 'evidence-used', '同一份證據重送');
      await rejects(setDoc(doc(S5._db, 'vm_reward_ledger', L6), { studentId: 'bhcs00005', classId: A, lessonId: 'L6', conditionId: 'c30', source: 'practice', sourceRef: b1, usedRefs: [b1, b1], settingsVersion: 1, amount: 30, status: 'pending', createdAt: e6.createdAt,
        history: [{ source: 'practice', sourceRef: b1, settingsVersion: 1, amount: 30, rejectedBy: 'bhcst0001', rejectedAt: e6.rejectedAt, rejectReason: e6.rejectReason }], resubmittedAt: serverTimestamp() }), /permission/i, '直接用舊證據重送（規則）');
      const b2 = await evid(S5, 'bhcs00005', 'L6', 95);
      const re = await S5.claimReward(claim5(b2, { lessonId: 'L6' }));
      assert.ok(re.ok && re.resubmitted);
      const e6b = await peek('vm_reward_ledger', L6);
      assert.deepEqual([e6b.status, e6b.sourceRef, e6b.usedRefs, e6b.history.length, e6b.history[0].sourceRef, e6b.history[0].rejectReason, 'rejectedBy' in e6b], ['pending', b2, [b1, b2], 1, b1, '錯題太多，請重新練習', false]);
      assert.ok((await T1.confirmReward(L6)).ok, '確認重送的');
      assert.equal((await S5.claimReward(claim5(await evid(S5, 'bhcs00005', 'L6', 100), { lessonId: 'L6' }))).reason, 'duplicate', '已確認的不能藉重送重領');
      assert.equal((await S5.pointsOverview('bhcs00005')).rewards, 60);
      // 上限
      const c7 = await evid(S5, 'bhcs00005', 'L7', 50);
      assert.ok((await S5.claimReward(claim5(c7, { lessonId: 'L7', conditionId: 'a' }))).ok);
      assert.equal((await S5.claimReward(claim5(c7, { lessonId: 'L7', conditionId: 'b' }))).reason, 'cap', '超過每課上限');
      // 未達門檻：資料層、規則都擋
      const low = await evid(S5, 'bhcs00005', 'L8', 70);
      assert.equal((await S5.claimReward(claim5(low, { lessonId: 'L8' }))).reason, 'not-met');
      await rejects(setDoc(doc(S5._db, 'vm_reward_ledger', 'bhcs00005_' + A + '_L8_c30'), { studentId: 'bhcs00005', classId: A, lessonId: 'L8', conditionId: 'c30', source: 'practice', sourceRef: low, usedRefs: [low], settingsVersion: 1, amount: 30, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '直接用未達門檻的證據領（規則）');
      await rejects(setDoc(doc(S5._db, 'vm_reward_ledger', 'bhcs00005_' + A + '_L8_c30'), { studentId: 'bhcs00005', classId: A, lessonId: 'L8', conditionId: 'c30', source: 'practice', sourceRef: 'practice', usedRefs: ['practice'], settingsVersion: 1, amount: 30, status: 'pending', createdAt: serverTimestamp() }), /permission/i, '沒有證據（sourceRef＝practice）（規則）');
    });

    await step('P0-4 累計分班：跨班學生的乙班老師讀不到甲班明細、讀不到總覽；本人、主管看總覽；移班、改班、未分班老師', async () => {
      await T2.saveRewardSetting(B, 'L1', c30);
      const eB = await S3.claimReward({ studentId: 'bhcs00003', classId: B, lessonId: 'L1', conditionId: 'c30', source: 'practice', attemptId: await evid(S3, 'bhcs00003', 'L1', 90, B, 'cB') });
      await rejects(T1.confirmReward(eB.id), denied, '甲班老師確認跨班生乙班的');
      assert.ok((await T2.confirmReward(eB.id)).ok);
      assert.deepEqual(await T2.getRewardTotals('bhcs00003', B), { classId: B, total: 30, byLesson: { L1: 30 } });
      await rejects(T2.getRewardTotals('bhcs00003', A), /other-class/, '乙班老師讀甲班明細（資料層）');
      await rejects(getDoc(doc(T2._db, 'vm_reward_totals', 'bhcs00003_' + A)), /permission/i, '乙班老師讀甲班明細（規則）');
      await rejects(getDoc(doc(T2._db, 'vm_reward_totals', 'bhcs00003')), /permission/i, '乙班老師讀跨班生的總覽（規則；platform-13 讀得到所有班的 byLesson）');
      await rejects(getDoc(doc(T1._db, 'vm_reward_totals', 'bhcs00003')), /permission/i, '甲班老師讀總覽（規則）');
      await rejects(T1.pointsOverview('bhcs00003'), /not-self/, '老師讀總覽（資料層）');
      assert.deepEqual(await T1.getRewardTotals('bhcs00003', A), { classId: A, total: 20, byLesson: { L1: 20 } });
      const me = await S3.pointsOverview('bhcs00003');
      assert.equal(me.rewards, 50, '本人：甲班 20＋乙班 30');
      assert.equal((await ADM.pointsOverview('bhcs00003')).rewards, 50, '主管');
      await rejects(S1.pointsOverview('bhcs00003'), /not-self/, '同班別人');
      await rejects(TE.getRewardTotals('bhcs00003', A), /other-class/, '未分班老師');
      await rejects(TE.listPracticeAttempts(A), /other-class/, '未分班老師看證據');
      await rejects(getDocs(query(collection(TE._db, 'vm_reward_totals'), where('classId', '==', A))), /permission/i, '未分班老師查明細（規則）');
      // 移班：戊移到乙班 → 甲班的證據、領獎勵、訂正都被規則擋；老師改班 → 甲班的確認、駁回、明細都被擋
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcs00005'), { classes: [B] }, { merge: true }));
      await rejects(evid(S5, 'bhcs00005', 'L8', 90), /rules/, '移到乙班後建甲班證據');
      await rejects(S5.claimReward(claim5('bhcs00005_a0000000000000000', { lessonId: 'L8' })), /rules/, '移到乙班後領甲班獎勵');
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcs00005'), { classes: [A] }, { merge: true }));
      const p7 = 'bhcs00005_' + A + '_L7_a';
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcst0001'), { assignedClasses: [B] }, { merge: true }));
      await rejects(T1.confirmReward(p7), /rules/, '老師改到乙班後確認甲班');
      await rejects(T1.rejectReward(p7, '理由'), /rules/, '老師改到乙班後駁回甲班');
      await rejects(T1.getRewardTotals('bhcs00003', A), /rules/, '老師改到乙班後讀甲班明細');
      await seed(db => setDoc(doc(db, 'vm_accounts', 'bhcst0001'), { assignedClasses: [A] }, { merge: true }));
      assert.ok((await T1.confirmReward(p7)).ok, '改回來就可以');
    });

    await step('P0-4 共用單字：家的字改了 → 自己能寫的 r_ 同一個 transaction 重做、別班的 r_ 判過期不用；舊版 app.js 式的寫法也判過期；刪字從 w_、單元、r_ 一起拿掉；重新整理後不拿舊的中文', async () => {
      const zhOf = async (S, cid, wid) => { S.clearCache(); const w = (await S.getWords([cid])).find(x => x.id === wid); return w ? w.zh : null; };
      const S2r = await student('c-s2r', 'bhcs00002');
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), '合成hat');
      // 甲班老師改甲班課本的 hat：乙班的 r_cB2 甲班老師不能寫 → 過期
      const u1 = await T1.updateHomeWords('cA', { w_cA_hat: { zh: '帽子' } });
      assert.deepEqual([u1.rebuilt, u1.stale], [[], ['cB2']]);
      assert.equal((await peek('vm_bundles', 'w_cA')).words.w_cA_hat.zh, '帽子');
      const cached = (await S2r.getWords(['cB2'])).find(x => x.id === 'w_cA_hat');
      assert.equal(cached ? cached.zh : null, '合成hat', '已知限制：60 秒內沒重新整理的畫面還是舊的（快取）');
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), null, '重新整理後：過期的借字整份不用，不拿舊的中文');
      assert.deepEqual(S2r.staleBorrowed(), ['cB2']);
      // 甲老師無法改乙班投影；主管接著修改同一來源的另一個字，不得把舊 hat 標成有效。
      const repaired = await ADM.updateHomeWords('cA', { w_cA_bat: { zh: '蝙蝠' } });
      assert.deepEqual(repaired.rebuilt, ['cB2']);
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), '帽子', '完整重建同來源的借字，不復活舊中文');
      assert.deepEqual(S2r.staleBorrowed(), []);
      assert.deepEqual(await T2.publishBorrowedWords(['cB2']), { cB2: 3 }, '乙班老師重新發布');
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), '帽子');
      // 主管改：引用的 r_ 同一個 transaction 重做
      const u2 = await ADM.updateHomeWords('cA', { w_cA_hat: { zh: '帽子２', en: 'hat' } });
      assert.deepEqual([u2.rebuilt, u2.stale], [['cB2'], []]);
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), '帽子２', '同一個 transaction：馬上是新的');
      assert.deepEqual(S2r.staleBorrowed(), []);
      // 乙班老師改乙班課本的 pen：自己班的 cB2 同一個 transaction 重做
      assert.deepEqual((await T2.updateHomeWords('cB', { w_cB_pen: { zh: '鋼筆' } })).rebuilt, ['cB2']);
      assert.equal(await zhOf(S2r, 'cB2', 'w_cB_pen'), '鋼筆');
      // 舊版 app.js（flushBundles）只寫 w_ 和 _index.w，不知道 r_ → 判過期
      const ver = Date.now() + 1000;
      await setDoc(doc(T1._db, 'vm_bundles', 'w_cA'), { cid: 'cA', ver, words: { w_cA_hat: { zh: '舊版改的' } } }, { merge: true });
      await setDoc(doc(T1._db, 'vm_bundles', '_index'), { w: { cA: ver } }, { merge: true });
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), null, '舊版改了家：不拿舊的「帽子２」');
      await T2.publishBorrowedWords(['cB2']);
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), '舊版改的');
      // 刪字：老師只有在借它的課程全在自己班時才能刪；主管一次從 w_、單元、r_ 拿掉
      await rejects(T1.deleteHomeWords('cA', ['w_cA_hat']), /shared-in-use/, '乙班的課程借著：甲班老師不能刪');
      const dl = await ADM.deleteHomeWords('cA', ['w_cA_hat']);
      assert.deepEqual(dl.rebuilt, ['cB2']);
      assert.ok(!('w_cA_hat' in (await peek('vm_bundles', 'w_cA')).words));
      assert.ok(!('w_cA_hat' in (await peek('vm_bundles', 'r_cB2')).words));
      const items = (await peek('vm_bundles', 'courses')).items;
      assert.ok(!JSON.stringify(items.cB2.units).includes('w_cA_hat') && !JSON.stringify(items.cA.units).includes('w_cA_hat'), '單元裡也拿掉');
      assert.equal(await zhOf(S2r, 'cB2', 'w_cA_hat'), null);
      assert.ok((await zhOf(S2r, 'cB2', 'w_cB_pen')) === '鋼筆', '其他借字照常');
      await rejects(getDoc(doc(S2r._db, 'vm_bundles', 'w_cA')), /permission/i, '乙班學生讀不到甲班整份單字包');
    });

    await step('列出／查詢：整個集合都不能列；沒帶班的查詢、讀不存在的別人的文件都被擋', async () => {
      for (const col of ['vm_bundles', 'vm_tasks', 'vm_task_runs', 'vm_task_progress', 'vm_reward_settings', 'vm_reward_ledger', 'vm_reward_totals', 'vm_practice_attempts', 'vm_courses', 'vm_words'])
        await rejects(getDocs(collection(T1._db, col)), /permission/i, 'teacher lists ' + col);
      for (const col of ['vm_bundles', 'vm_tasks', 'vm_task_progress', 'vm_reward_ledger', 'vm_practice_attempts', 'vm_reward_totals'])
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
      await rejects(S1.commitTaskProgress(rid(ONLY1,TODAY),'bhcs00001',{type:'start'}),/material-changed/,'移回原班也不可使用已修改的舊教材');
      const fresh='tMaterialMoveBack01';await T1.saveTask(task({id:fresh,startDate:TODAY,dueDate:TODAY,repeat:'once',reward:false,audience:['bhcs00001'],dailyCount:2}));
      assert.ok((await S1.commitTaskProgress(rid(fresh,TODAY),'bhcs00001',{type:'start'})).applied,'移回來且重新指派就可以');
    });

    await step('任務獎勵：凍結版號、必做活動、達標及訂正，後續停用設定不改原任務', async () => {
      const lesson = 'Lqa', id = 'tqaFrozen00000001', runId = rid(id,TODAY);
      const config = { enabled:true, cap:30, conditions:{ c30:{points:30,rule:'任務達標',minAccuracy:80} } };
      await T1.saveRewardSetting(A,lesson,config);
      await T1.saveTask(task({id,lessonId:lesson,startDate:TODAY,dueDate:TODAY,pass:{minAccuracy:90,needAllRequired:true}}));
      const run = await peek('vm_task_runs',runId);
      assert.equal(run.spec.rewardVersion,1);
      await T1.saveRewardSetting(A,lesson,{enabled:false,cap:5,conditions:{c30:{points:5,rule:'停用',minAccuracy:100}}});
      const c1={studentId:'bhcs00001',classId:A,lessonId:lesson,conditionId:'c30',source:'task',runId};
      const word = run.spec.wordIds[0], result={type:'complete',firstTryRate:95,wrongIds:[word]};
      assert.equal((await S1.commitTaskProgress(runId,'bhcs00001',result)).reason,'activities-incomplete');
      assert.ok((await S1.commitTaskProgress(runId,'bhcs00001',{...result,completedActivities:run.spec.activities})).applied);
      assert.equal((await S1.claimReward(c1)).reason,'task-not-qualified');
      const entry={studentId:c1.studentId,classId:A,lessonId:lesson,conditionId:'c30',source:'task',sourceRef:runId+'_bhcs00001',settingsVersion:1,amount:30,status:'pending',createdAt:serverTimestamp(),usedRefs:[runId+'_bhcs00001']};
      await rejects(setDoc(doc(S1._db,'vm_reward_ledger',lid(c1.studentId,lesson,'c30')),entry), /permission/i, '直接寫入未訂正仍拒絕');
      await S1.commitTaskProgress(runId,'bhcs00001',{type:'correct',ids:[word]});
      const won=await S1.claimReward(c1); assert.deepEqual([won.ok,won.entry.settingsVersion,won.entry.amount],[true,1,30]);
      const c3={...c1,studentId:'bhcs00003'};
      assert.ok((await S3.commitTaskProgress(runId,c3.studentId,{type:'complete',firstTryRate:80,wrongIds:[],completedActivities:run.spec.activities})).applied);
      assert.equal((await S3.claimReward(c3)).reason,'task-not-qualified');
    });

    await step('指派任務 UI 資料層：逾期後待訂正仍在原實例、完成歷史、老師只查本班實際生成的實例', async () => {
      const taskId='tOverdueFix00001', runId=rid(taskId,YESTERDAY);
      await T1.saveTask(task({id:taskId,startDate:YESTERDAY,dueDate:YESTERDAY,repeat:'once',reward:false,audience:['bhcs00001'],dailyCount:3}));
      assert.ok((await T1.listClassTaskRuns(A)).some(r=>r.id===runId));
      await rejects(T2.listClassTaskRuns(A),denied,'別班老師不能讀實例列表');
      await rejects(S1.listClassTaskRuns(A),denied,'學生不能讀全班實例列表');
      const word=(await peek('vm_task_runs',runId)).spec.wordIds[0];
      await S1.commitTaskProgress(runId,'bhcs00001',{type:'complete',firstTryRate:67,wrongIds:[word]});
      assert.equal((await S1.myTaskRuns('bhcs00001',A)).overdue.find(x=>x.run.id===runId).status,'needsCorrection');
      await S1.commitTaskProgress(runId,'bhcs00001',{type:'correct',ids:[word]});
      const mine=await S1.myTaskRuns('bhcs00001',A);
      assert.ok(!mine.overdue.some(x=>x.run.id===runId));
      const item=mine.history.find(x=>x.run.id===runId);assert.ok(item && item.progress.firstTryRate===67 && item.progress.late && !item.progress.passed);
    });

    await step('自主練習固定輪次證據：真實規則下重送同一輪不改寫、不同內容拒絕', async () => {
      const attempt={studentId:'bhcs00001',classId:A,courseId:'cA',unitIds:['uA'],lessonId:'LqaSelf',activityId:'meaning',questionCount:16,firstTryRate:88,wrongIds:['w_cA_cat','w_cA_bat']};
      const attemptId='a99999999999999999999999';
      const one=await S1.recordPracticeAttempt(attempt,{attemptId}),two=await S1.recordPracticeAttempt(attempt,{attemptId});
      assert.equal(one.id,two.id);assert.equal(two.replayed,true);
      await rejects(S1.recordPracticeAttempt({...attempt,firstTryRate:100,wrongIds:[]},{attemptId}),/attempt-conflict/,'同輪不同成績不可覆寫');
      const stored=await peek('vm_practice_attempts',one.id);assert.equal(stored.firstTryRate,88);
      assert.equal((await S1.listPracticeAttempts(A,{studentId:'bhcs00001'})).filter(x=>x.id===one.id).length,1);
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

    await step('正式資料層教材 metadata／新增空課程：原子版本、清除欄位、班級權限與舊稿衝突', async () => {
      const {courseMetaVersion}=await import('../platform/features/course-meta.mjs');
      const t=client('course-edit-teacher',{now:()=>1});await login(t,'bhcst0001','bhcst0001@bhcs.local');
      const admin=client('course-edit-admin',{now:()=>1});await admin.signInWithPassword('admin@bhcs.local',secrets.get('admin@bhcs.local'));
      const s=client('course-edit-student');await login(s,'bhcs00001','bhcs00001@stu.bhcs.local');
      const index0=await peek('vm_bundles','_index'),home0=await peek('vm_bundles','w_cA'),borrow0=await peek('vm_bundles','r_cA');
      const before=(await t.getCourses()).find(x=>x.id==='cA'),version=courseMetaVersion(before);
      const after=await t.updateCourse('cA',{meta:{category:'合成系列',edition:'自編',gradeLevel:'國小',volume:'第2冊'},expectedMeta:version});
      assert.equal(after.category,'合成系列');assert.deepEqual(after.units,before.units);assert.deepEqual(after.classIds,before.classIds);
      const ix1=await peek('vm_bundles','_index'),cs1=await peek('vm_bundles','courses');
      assert.equal(ix1.c,cs1.ver);assert.ok(ix1.c>index0.c);
      assert.deepEqual(ix1.w,index0.w);assert.deepEqual(ix1.r,index0.r);assert.deepEqual(ix1.s,index0.s);
      assert.deepEqual(await peek('vm_bundles','w_cA'),home0);assert.deepEqual(await peek('vm_bundles','r_cA'),borrow0);
      await rejects(t.updateCourse('cA',{meta:{category:'舊稿'},expectedMeta:version}),/stale-meta/,'舊教材編輯稿');
      await rejects(t.updateCourse('cB',{meta:{gradeLevel:'國中'}}),/not-your-course/,'別班教材');
      await rejects(s.updateCourse('cA',{name:'未授權'}),/not-staff/,'學生不可編輯');
      await rejects(t.createCourse({name:'別班',classId:B}),/other-class/,'不可新增別班');
      await rejects(t.updateCourse('cA',{meta:{classIds:[B]}}),/bad-meta/,'meta不能繞過指派');
      await t.updateCourse('cA',{meta:{category:null,edition:'',volume:null,gradeLevel:null},expectedMeta:courseMetaVersion(after)});
      const cleared=(await t.getCourses()).find(x=>x.id==='cA');
      assert.equal(cleared.edition,undefined);assert.equal(cleared.category,undefined);
      assert.ok((await peek('vm_bundles','_index')).c>ix1.c);
      const made=await t.createCourse({name:'新增合成課本',classId:A});
      assert.deepEqual(made.classIds,[A]);
      const renamed=await t.updateCourse(made.id,{name:'合成改名',addUnit:'Unit 1'});
      assert.equal(renamed.units.length,1);assert.equal(renamed.name,'合成改名');
      assert.deepEqual(await t.getWords([made.id]),[],'課程還沒有單字');
      const unassigned=await admin.createCourse({name:'合成未分派',classId:B});
      assert.deepEqual(unassigned.classIds,[]);
      await rejects(t.updateCourse(unassigned.id,{name:'不能改'}),/not-your-course/,'未分派只有主管');
      assert.equal((await peek('vm_bundles','courses')).items[made.id].units[0].name,'Unit 1');
      const latest=await peek('vm_bundles','_index');
      assert.equal(latest.c,(await peek('vm_bundles','courses')).ver);
      assert.deepEqual(latest.w,index0.w);assert.deepEqual(latest.r,index0.r);
    });

    await step('正式單字新增／匯入／修改／刪除：舊ID保存、重複與跨班阻止、字包版本同交易', async () => {
      const t=client('word-edit-teacher');await login(t,'bhcst0001','bhcst0001@bhcs.local');
      const student=client('word-edit-student');await login(student,'bhcs00001','bhcs00001@stu.bhcs.local');
      const course=await t.createCourse({name:'合成單字編輯',classId:A});
      const updated=await t.updateCourse(course.id,{addUnit:'Unit 1'}),unit=updated.units[0].id;
      const idx0=await peek('vm_bundles','_index');
      const beforeUser=await peek('vm_users','bhcs00001');
      const made=await t.saveWord(course.id,{en:'colour',zh:'顏色',unit,pos:'n.',ex:'The colour is blue.',phonetic:'test',accept:[{en:'color',inSentence:true}]});
      assert.equal(made.cid,course.id);assert.equal(made.unit,unit);
      const ix1=await peek('vm_bundles','_index'),w1=await peek('vm_bundles','w_'+course.id);
      assert.equal(ix1.w[course.id],w1.ver);assert.equal(w1.words[made.id].id,undefined);
      assert.equal(ix1.c,idx0.c);
      await rejects(t.saveWord(course.id,{en:'woman / women',zh:'女人',unit}),/bad-word/,'斜線待拆');
      await rejects(t.saveWord(course.id,{en:'colour',zh:'同一字',unit}),/meaning-conflict/,'重複新增');
      await rejects(t.importWords(course.id,[{en:'colour',zh:'不同義'},{en:'tree',zh:'樹'}]),/meaning-conflict/,'整批拒絕不同義');
      assert.equal(Object.keys((await peek('vm_bundles','w_'+course.id)).words).length,1);
      const batch=await t.importWords(course.id,[{en:'colour',zh:'顏色',unit},{en:'tree',zh:'樹',unit,accept:[]}]);
      assert.equal(batch.added.length,1);assert.equal(batch.duplicates,1);
      const edit=await t.saveWord(course.id,{id:made.id,en:'colour',zh:'顏色；色彩',unit:'',ex:'',phonetic:'',accept:[{en:'color',inSentence:false}]});
      assert.equal(edit.id,made.id);assert.equal(edit.ex,'');assert.equal(edit.unit,'');
      assert.deepEqual(edit.accept,[{en:'color',inSentence:false}]);
      const bundle2=await peek('vm_bundles','w_'+course.id);
      assert.equal(bundle2.words[made.id].zh,'顏色；色彩');assert.equal(bundle2.words[made.id].ex,'');assert.equal(bundle2.words[made.id].unit,'');
      assert.ok(bundle2.ver>w1.ver);
      const {wordEditVersion}=await import('../platform/features/word-authoring.mjs');
      await rejects(t.saveWord(course.id,{...made,zh:'舊分頁覆蓋'},wordEditVersion(made)),/stale-word/,'舊稿禁止修改');
      await rejects(t.deleteWord(made.id,course.id,wordEditVersion(made)),/stale-word/,'舊稿禁止刪除');
      assert.deepEqual(await peek('vm_bundles','w_'+course.id),bundle2);
      assert.equal((await peek('vm_bundles','_index')).w[course.id],bundle2.ver);
      await rejects(t.saveWord('cB',{en:'other',zh:'別班'}),/not-your-course/,'別班單字');
      await rejects(student.saveWord(course.id,{en:'other',zh:'學生改'}),/not-staff/,'學生不能改教材');
      await t.deleteWord(batch.added[0],course.id);
      assert.equal((await t.getWords([course.id])).length,1);
      assert.deepEqual(await peek('vm_users','bhcs00001'),beforeUser);
    });

    await step('正式班級學習計畫：同日不重排，次日生效、舊稿拒寫、跨班權限、舊欄位與手動任務保留',async()=>{
      const {legacyClassSettingsWrite,effectiveLegacyClassSettings}=await import('../modules/class-settings-compat.js');
      await rollout({...STRICT});
      let stamp=Date.now();const t=client('class-plan-t',{now:()=>stamp}),st=client('class-plan-s',{now:()=>stamp});
      await login(t,'bhcst0001','bhcst0001@bhcs.local');await login(st,'bhcs00001','bhcs00001@stu.bhcs.local');
      const prior=await peek('vm_class_settings',A),other=await peek('vm_class_settings',B),p0=await peek('vm_daily_plan',A+'_'+TODAY);
      const patch={newWordsPerDay:30,planTotal:30,planGrad:'strict',planSpots:2,quizCount:10,upgradeCompletion:80,upgradeAccuracy:90};
      const start=await t.getManagedClassSettings(A);assert.equal(start.revision,0);assert.equal(start.current.newWordsPerDay,prior.newWordsPerDay);
      await rejects(t.updateClassSettings(B,{patch,expectedRevision:0}),/other-class/,'老師不能改別班');
      await rejects(st.updateClassSettings(A,{patch,expectedRevision:0}),/not-staff/,'學生不能改班級設定');
      await rejects(t.updateClassSettings(A,{patch:{...patch,newWordsPerDay:31},expectedRevision:0}),/bad-settings/,'超過30');
      const next=await t.updateClassSettings(A,{patch,expectedRevision:0});assert.equal(next.revision,1);assert.equal(next.pending.effectiveDate,TOMORROW);assert.equal(next.current.newWordsPerDay,prior.newWordsPerDay);
      const doc1=await peek('vm_class_settings',A),{platformPlan,...base}=doc1;assert.deepEqual(base,prior);assert.equal(platformPlan.pending.settings.dailyLimit,30);
      assert.equal((await st.getClassSettings(A)).newWordsPerDay,prior.newWordsPerDay);
      await rejects(t.updateClassSettings(A,{patch,expectedRevision:0}),/stale-settings/,'舊版本');
      // 舊版開啟頁面的寫入被新版方案保護，直接寫同樣由草稿規則拒絕。
      await rejects(legacyClassSettingsWrite({fs:firestore,db:t._db,ref:doc(t._db,'vm_class_settings',A),data:{newWordsPerDay:1}}),/legacy-class-plan/,'舊版防呆');
      await rejects(updateDoc(doc(t._db,'vm_class_settings',A),{newWordsPerDay:1}),/permission/i,'舊版開啟頁面直寫規則拒絕');
      const revised=await t.updateClassSettings(A,{patch:{...patch,newWordsPerDay:1,planTotal:null,planSpots:null},expectedRevision:1});assert.equal(revised.revision,2);assert.equal(revised.current.newWordsPerDay,prior.newWordsPerDay);
      stamp+=86400000;const effective=await st.getClassSettings(A);assert.equal(effective.newWordsPerDay,1);assert.equal(effective.planNewMax,1);assert.equal(effective.planTotal,null);assert.equal(effective.startDate,prior.startDate);
      assert.equal(effectiveLegacyClassSettings(await peek('vm_class_settings',A),TOMORROW).newWordsPerDay,1);
      assert.equal((await t.getManagedClassSettings(A)).pending,null);
      assert.deepEqual(await peek('vm_class_settings',B),other);assert.deepEqual(await peek('vm_daily_plan',A+'_'+TODAY),p0);
      await rollout({});
    });

    await step('正式課本順序：次日生效、共用課本分班、指派變更與舊稿拒寫',async()=>{
      const {managedCourseComparator,assertLegacyOrderWritable}=await import('../modules/class-order-compat.js');
      const {courseOrderCmp}=await import('../platform/features/course-order.mjs');
      const {visibleCourses}=await import('../platform/data/adapter.mjs');
      await rollout({...STRICT});
      let stamp=Date.now();const t=client('course-order-t',{now:()=>stamp}),st=client('course-order-s',{now:()=>stamp});
      await login(t,'bhcst0001','bhcst0001@bhcs.local');await login(st,'bhcs00001','bhcs00001@stu.bhcs.local');
      const original=await peek('vm_class_settings',A),other=await peek('vm_class_settings',B);
      const c=await t.createCourse({name:'合成排序新增課本',classId:A});
      const before=await t.getManagedCourseOrder(A),flipped=before.current.slice().reverse();
      assert.ok(before.live.length>=2);assert.equal(before.revision,0);
      await rejects(t.scheduleCourseOrder(B,{ids:flipped,expectedRevision:0,expectedIds:before.live}),/other-class/,'跨班排序');
      await rejects(st.scheduleCourseOrder(A,{ids:flipped,expectedRevision:0,expectedIds:before.live}),/not-staff/,'學生排序');
      await rejects(t.scheduleCourseOrder(A,{ids:[...flipped,'cB'],expectedRevision:0,expectedIds:before.live}),/bad-course-order/,'不可加別班');
      const saved=await t.scheduleCourseOrder(A,{ids:flipped,expectedRevision:0,expectedIds:before.live});
      assert.deepEqual(saved.current,before.current);assert.deepEqual(saved.pending.ids,flipped);assert.equal(saved.pending.effectiveDate,TOMORROW);
      const raw=await peek('vm_class_settings',A),{platformOrder,...rest}=raw;assert.deepEqual(rest,original);
      assert.throws(()=>assertLegacyOrderWritable(raw),/新版管理/);
      await rejects(t.scheduleCourseOrder(A,{ids:flipped,expectedRevision:0,expectedIds:before.live}),/stale-course-order/,'同日舊稿');
      const beforeCourses=await st.getCourses();
      const sorted=async date=>visibleCourses(beforeCourses,A).sort(managedCourseComparator(await st.getClassSettings(A),date,courseOrderCmp(A))).map(x=>x.id);
      assert.deepEqual(await sorted(TODAY),before.current);
      stamp+=86400000;assert.deepEqual(await sorted(TOMORROW),flipped);
      assert.deepEqual((await t.getManagedCourseOrder(A)).current,flipped);
      stamp-=86400000;
      const appended=await t.createCourse({name:'合成增派',classId:A});
      await rejects(t.scheduleCourseOrder(A,{ids:flipped,expectedRevision:1,expectedIds:before.live}),/stale-course-order/,'指派變更');
      const fresh=await t.getManagedCourseOrder(A);assert.ok(fresh.pending.ids.includes(appended.id));assert.ok(fresh.current.includes(c.id));assert.deepEqual(await peek('vm_class_settings',B),other);
      await rollout({});
    });

    await step('教材指紋：同一字 ID 改意思後不可以續做／補做／訂正，回復原教材不重算成績',async()=>{
      await rollout({...STRICT,taskMaterialsRequired:true});
      const t=client('material-t');await login(t,'bhcst0001','bhcst0001@bhcs.local');
      const st=client('material-s');await login(st,'bhcs00001','bhcs00001@stu.bhcs.local');
      const course=await t.createCourse({name:'合成版本教材',classId:A});const c=await t.updateCourse(course.id,{addUnit:'Unit 1'}),unit=c.units[0].id;
      const words=await t.importWords(course.id,[{en:'apple',zh:'蘋果',unit,accept:[]},{en:'pear',zh:'梨子',unit,accept:[]}]);
      const wid=words.added[0],id='tMaterialFrozen01',runId=rid(id,TODAY),pid=runId+'_bhcs00001';
      await t.saveTask(task({id,scope:{type:'unit',courseId:course.id,unitIds:[unit]},startDate:TODAY,dueDate:TODAY,repeat:'once',reward:false,dailyCount:2,audience:['bhcs00001']}));
      const run=await peek('vm_task_runs',runId);assert.match(run.spec.materialStamp,/^m1-[0-9a-f]{64}$/);
      assert.equal(await st.checkTaskMaterial(runId,'bhcs00001'),run.spec.materialStamp);
      await st.commitTaskProgress(runId,'bhcs00001',{type:'start'});const initial=await peek('vm_task_progress',pid);
      const original=(await t.getWords([course.id])).find(w=>w.id===wid);
      await t.updateHomeWords(course.id,{[wid]:{zh:'已變更'}});
      await rejects(st.checkTaskMaterial(runId,'bhcs00001'),/material-changed/,'舊任務不可繼續學不同的意思');
      await rejects(st.commitTaskProgress(runId,'bhcs00001',{type:'start'}),/material-changed/,'重開已開始的任務也要核對');
      await rejects(st.commitTaskProgress(runId,'bhcs00001',{type:'complete',firstTryRate:50,wrongIds:[wid]}),/material-changed/,'作答中另一老師改字，不能提交');
      assert.deepEqual(await peek('vm_task_progress',pid),initial);
      await t.updateHomeWords(course.id,{[wid]:{zh:original.zh}});
      assert.ok((await st.commitTaskProgress(runId,'bhcs00001',{type:'complete',firstTryRate:50,wrongIds:[wid]})).applied);
      const attempted=await peek('vm_task_progress',pid);
      await t.updateHomeWords(course.id,{[wid]:{zh:'新中文'}});
      await rejects(st.commitTaskProgress(runId,'bhcs00001',{type:'correct',ids:[wid]}),/material-changed/,'原錯題不改成新意思');
      assert.deepEqual(await peek('vm_task_progress',pid),attempted);
      await t.updateHomeWords(course.id,{[wid]:{zh:original.zh}});
      assert.ok((await st.commitTaskProgress(runId,'bhcs00001',{type:'correct',ids:[wid]})).applied);
      assert.equal((await peek('vm_task_progress',pid)).firstTryRate,50);
      assert.equal((await peek('vm_task_runs',runId)).spec.materialStamp,run.spec.materialStamp);
      await rollout({});
    });

    await step('舊版教材交易：普通課本與索引同版，借字來源／新版教材拒寫，刪除備份同交易', async()=>{
      const {legacyWordsTransaction,legacyCoursesTransaction,legacyTrashTransaction}=await import('../modules/legacy-content.js');
      await rollout({});
      const t=client('legacy-content-teacher');await login(t,'bhcst0001','bhcst0001@bhcs.local');
      const db=t._db,ref=id=>doc(db,'vm_bundles',id),cid='cLegacyQa',other='cLegacyBorrow',w='wLegacyQa',fs=firestore;
      const change=(patch,dropped=new Set())=>legacyCoursesTransaction({fs,db,ref,ids:[cid],patches:{[cid]:patch},dropped,teacher:true});
      const write=ops=>legacyWordsTransaction({fs,db,ref,cid,ops});
      await change({name:'合成舊版課本',classId:A,classIds:[A]});
      const first=await write({[w]:{cid,en:'cat',zh:'貓'}});assert.equal((await peek('vm_bundles','_index')).w[cid],first);
      // 另一台裝置的版本可能比時鐘快，必須單調遞增。
      const ahead=Date.now()+60000;await seed(async db=>{await updateDoc(doc(db,'vm_bundles','w_'+cid),{ver:ahead});await updateDoc(doc(db,'vm_bundles','_index'),{['w.'+cid]:ahead});});
      const next=await write({[w]:{zh:'小貓'}});assert.ok(next>ahead);assert.equal((await peek('vm_bundles','w_'+cid)).ver,next);assert.equal((await peek('vm_bundles','_index')).w[cid],next);
      await seed(async db=>{await setDoc(doc(db,'vm_bundles','courses'),{items:{[other]:{name:'合成借用課',classIds:[B],units:[{id:'u1',groups:[{wordIds:[w]}]}]}}},{merge:true});});
      const before=await peek('vm_bundles','w_'+cid),indexBefore=await peek('vm_bundles','_index');
      await rejects(write({[w]:{zh:'錯誤'} }),/legacy-content/,'沒有反向索引仍拒來源編輯');
      await rejects(change({name:'錯誤'}),/legacy-content/,'拒來源課程編輯');
      await rejects(change(null,new Set([cid])),/legacy-content/,'拒來源課程刪除');
      await rejects(legacyTrashTransaction({fs,db,ref,cid,expected:{cver:(await peek('vm_bundles','courses')).ver,wver:next},teacher:true,by:'QA'}),/legacy-content/,'借字來源不可備份刪除');
      assert.deepEqual(await peek('vm_bundles','w_'+cid),before);assert.deepEqual(await peek('vm_bundles','_index'),indexBefore);assert.equal(await peek('vm_bundles','trash_'+cid),null);
      await seed(db=>updateDoc(doc(db,'vm_bundles','courses'),{['items.'+other]:firestore.deleteField()}));
      await change({name:'普通課本改名'});const cs=await peek('vm_bundles','courses');assert.equal(cs.ver,(await peek('vm_bundles','_index')).c);
      const expected={cver:cs.ver,wver:next};
      await rejects(legacyTrashTransaction({fs,db,ref,cid,expected:{...expected,wver:1},teacher:true,by:'QA'}),/教材或備份已變更/,'舊稿不刪');
      await legacyTrashTransaction({fs,db,ref,cid,expected,teacher:true,by:'QA'});
      assert.equal(await peek('vm_bundles','w_'+cid),null);assert.equal((await peek('vm_bundles','courses')).items[cid],undefined);
      assert.equal((await peek('vm_bundles','trash_'+cid)).words[w].zh,'小貓');assert.equal((await peek('vm_bundles','trash')).items[cid].n,1);
    });

    await step('舊版排名 transaction：不啟用保留舊欄位；新規則保留確認獎勵、總分與週起點，不覆寫學習積分', async () => {
      const {commitRankCompat,rankPoints,validatedSchoolRows}=await import('../modules/rank-compat.js');
      const uid='bhcs00009',u=await authUser(uid+'@stu.bhcs.local');
      const account={role:'student',name:'合成生九',classes:[A],uid:u,authEmail:uid+'@stu.bhcs.local'};
      await seed(async db=>{
        await setDoc(doc(db,'vm_accounts',uid),account);
        await setDoc(doc(db,'vm_uids',u),{accountId:uid,role:'student'});
        await setDoc(doc(db,'logins',uid),{uid:u,authEmail:account.authEmail});
        await setDoc(doc(db,'vm_users',uid),{score:200,known:{},sr:{},completed_courses:[],daily_progress:{},quiz_stats:{},achievements:[],joinDate:YESTERDAY});
      });
      const student=client('legacy-rank-s9');await login(student,uid,account.authEmail);
      const db=student._db,rank=doc(db,'vm_rank',uid),rolloutRef=doc(db,'vm_settings','class_progress_rollout'),reward=doc(db,'vm_reward_totals',uid);
      const write=(score,fs=firestore)=>commitRankCompat({fs,db,rank,rollout:rolloutRef,reward,data:{name:'合○九',score,classes:[A],learned:0,done:0,updatedAt:Date.now()}});
      await rollout({});await write(200);
      let r=await peek('vm_rank',uid);assert.equal(r.score,200);assert.equal(r.weekBase,200);assert.ok(!('rewardTotal' in r)&&!('totalPoints' in r));
      // 遷移準備：沒有總覽時是零，仍不改 vm_users.score。
      await rollout({rankTotalsWrite:true});await write(200);r=await peek('vm_rank',uid);assert.equal(r.rewardTotal,0);assert.equal(r.totalPoints,200);
      // 模擬老師在同一交易確認的兩份摘要（教師確認流程已在 P0-3 實測）。
      await seed(async db=>{const b=firestore.writeBatch(db);b.set(doc(db,'vm_reward_totals',uid),{studentId:uid,total:30});b.update(doc(db,'vm_rank',uid),{rewardTotal:30,totalPoints:230});await b.commit();});
      await updateDoc(doc(db,'vm_users',uid),{score:210});await write(210);
      r=await peek('vm_rank',uid);assert.equal(r.score,210);assert.equal(r.rewardTotal,30);assert.equal(r.totalPoints,240);assert.equal(r.weekBase,200);assert.equal(rankPoints(r),240);
      assert.equal((await peek('vm_users',uid)).score,210);
      // 真實 transaction 先讀 30 點，另一份已確認獎勵摘要在送出之前更新成 45 點；必須重讀而非覆蓋。
      let injected=false,tries=0;
      const racing={...firestore,runTransaction:(d,fn)=>firestore.runTransaction(d,tx=>{
        tries++;return fn({get:async ref=>{const read=await tx.get(ref);if(!injected&&ref.path===rank.path){injected=true;await seed(async d2=>{const b=firestore.writeBatch(d2);b.update(doc(d2,'vm_reward_totals',uid),{total:45});b.update(doc(d2,'vm_rank',uid),{rewardTotal:45,totalPoints:255});await b.commit();});}return read;},set:(...a)=>tx.set(...a),update:(...a)=>tx.update(...a)});
      })};
      await write(210,racing);assert.ok(injected&&tries>=2);assert.equal((await peek('vm_rank',uid)).totalPoints,255);
      // 若排名還未建立，總覽有值也不會被重設成零。
      await seed(db=>deleteDoc(doc(db,'vm_rank',uid)));await write(210);r=await peek('vm_rank',uid);assert.equal(r.rewardTotal,45);assert.equal(r.totalPoints,255);
      // 已經有資料就算暫時關掉 flag，也必須保留，不能還原成舊整份覆寫。
      await rollout({});await write(210);assert.equal((await peek('vm_rank',uid)).rewardTotal,45);
      await rollout({schoolRankSnapshotOnly:true});await write(210);assert.equal((await peek('vm_rank',uid)).totalPoints,255);
      const snap=await getDoc(doc(db,'vm_school_rank','current'));const rows=validatedSchoolRows(snap.data());assert.equal(rows.length,30);assert.equal(rows[0].id,'qa-winner');
      await rejects(getDocs(query(collection(db,'vm_rank'),firestore.orderBy('score','desc'),firestore.limit(30))),/permission/i,'隔離後不得退回全校舊查詢');
      await rollout({});
      // 可選：本機用已核對的目前 main 舊規則複驗同一個 app helper。CI 固定用草稿規則，不拉遠端。
      if(process.env.VM_LEGACY_RULES_FILE){
        const oldEnv=await initializeTestEnvironment({projectId:PROJECT,firestore:{rules:fs.readFileSync(process.env.VM_LEGACY_RULES_FILE,'utf8')}});
        try {
          await seed(db=>deleteDoc(doc(db,'vm_rank',uid)));await write(210);const old=await peek('vm_rank',uid);assert.equal(old.score,210);assert.ok(!('rewardTotal' in old)&&!('totalPoints' in old));
          const {legacyWordsTransaction,legacyCoursesTransaction,legacyTrashTransaction}=await import('../modules/legacy-content.js');
          const oldTeacher=client('legacy-rules-content');await login(oldTeacher,'bhcst0001','bhcst0001@bhcs.local');
          const oldDb=oldTeacher._db,ref=id=>doc(oldDb,'vm_bundles',id),cid='oldLegacyQa',word='oldWordQa';
          await legacyCoursesTransaction({fs:firestore,db:oldDb,ref,ids:[cid],patches:{[cid]:{name:'舊規則合成課本',classId:A,classIds:[A]}},dropped:new Set(),teacher:true});
          const wver=await legacyWordsTransaction({fs:firestore,db:oldDb,ref,cid,ops:{[word]:{cid,en:'dog',zh:'狗'}}});
          const cver=(await peek('vm_bundles','courses')).ver;
          await legacyTrashTransaction({fs:firestore,db:oldDb,ref,cid,expected:{cver,wver},teacher:true,by:'QA'});
          assert.equal((await peek('vm_bundles','trash_'+cid)).words[word].zh,'狗');assert.equal(await peek('vm_bundles','w_'+cid),null);
        }
        finally {await oldEnv.cleanup();}
      }
    });

    await step('正式名冊：25 人逐班查、跨班遮罩、雙份班籍同交易、不動積分與歷史', async()=>{
      const D='合成-名冊班', tid='bhcst0050', email=tid+'@bhcs.local', tuid=await authUser(email);
      const id='bhcs50000', solo='bhcs50001';
      await seed(async db=>{
        const b=firestore.writeBatch(db);
        b.set(doc(db,'vm_classes',D),{name:D,level:'國小'});
        b.set(doc(db,'teachers',tuid),{userId:tid,name:'合成名冊老師'});
        b.set(doc(db,'vm_accounts',tid),{role:'admin',assignedClasses:[D]});
        b.set(doc(db,'logins',tid),{uid:tuid,authEmail:email});
        for(let i=0;i<25;i++){
          const sid='bhcs'+(50000+i);
          b.set(doc(db,'vm_accounts',sid),{role:'student',name:'合成名冊'+i,classes:i===0?[D,B]:[D],uid:'fixture-'+i,authEmail:sid+'@stu.bhcs.local'});
        }
        b.set(doc(db,'vm_rank',id),{classes:[D,B],name:'合○0',score:200,rewardTotal:30,totalPoints:230,updatedAt:1,learned:3,done:2,week:1,weekBase:100});
        b.set(doc(db,'vm_users',id),{score:200,daily_progress:{old:{quizDone:true}}});
        b.set(doc(db,'vm_reward_totals',id),{total:30,studentId:id});
        await b.commit();
      });
      await rollout({teacherSummariesOnly:true});
      const t=client('roster-teacher');await login(t,tid,email);
      t.resetStats();
      let list=await t.listManagedAccounts();
      assert.equal(list.students.length,25);assert.equal(t.readStats().reads,26);assert.deepEqual(list.staff,[]);
      const cross=list.students.find(s=>s.id===id);
      assert.deepEqual(cross,{id,name:'合成名冊0',classes:[D],otherClasses:1});
      assert.ok(list.students.every(s=>!('uid' in s)&&!('authEmail' in s)));
      // rules 也必須拒絕老師讀別班整份名冊。
      await rejects(getDocs(collection(t._db,'vm_accounts')),/permission/i,'老師不可全查');
      await rejects(t.updateStudent(id,{ownClasses:[B]}),/other-class/,'不能直接勾別班');
      await rejects(t.updateStudent(id,{classes:[D]}),/other-class/,'不能移除別班');
      await rejects(t.updateStudent(id,{name:'不准改名'}),/admin-only/,'不能改名');
      await rejects(t.updateStudent(id,{ownClasses:[],expectedClasses:[]}),/stale-roster/,'舊班籍預覽');
      const score=await peek('vm_users',id),reward=await peek('vm_reward_totals',id),rank=await peek('vm_rank',id);
      await t.updateStudent(id,{ownClasses:[],expectedClasses:[D]});
      assert.deepEqual((await peek('vm_accounts',id)).classes,[B]);
      assert.deepEqual(await peek('vm_rank',id),{...rank,classes:[B]});
      assert.deepEqual(await peek('vm_users',id),score);assert.deepEqual(await peek('vm_reward_totals',id),reward);
      await rejects(t.updateStudent(id,{ownClasses:[D]}),/permission|other-class/i,'移出後不能拉回');
      await t.updateStudent(solo,{ownClasses:[],expectedClasses:[D]});
      assert.deepEqual((await peek('vm_accounts',solo)).classes,[]);assert.equal(await peek('vm_rank',solo),null);
      const ad=client('roster-admin');await ad.signInWithPassword('admin@bhcs.local',secrets.get('admin@bhcs.local'));
      list=await ad.listManagedAccounts();assert.ok(list.students.some(s=>s.id===solo));
      assert.ok(list.staff.some(s=>s.id===tid&&s.assignedClasses.includes(D)));
      assert.ok(list.staff.every(s=>!('uid' in s)&&!('authEmail' in s)));
      await ad.updateStudent(id,{name:'  合成 新名  ',expectedName:'合成名冊0',classes:[D,B],expectedClasses:[B]});
      const r=await peek('vm_rank',id),acct=await peek('vm_accounts',id);
      assert.equal(acct.name,'合成 新名');assert.equal(acct.nameKey,'合成新名');
      assert.deepEqual(r,{...rank,name:'合○名',classes:[D,B]});assert.deepEqual(await peek('vm_users',id),score);
      await rejects(ad.updateStudent(id,{classes:['不存在']}),/unknown-class/,'不存在班');
      // 老師授權改變，即使舊分頁仍保有舊 assignedClasses，也要重讀。
      await seed(db=>updateDoc(doc(db,'vm_accounts',tid),{assignedClasses:[D,B]}));
      list=await t.listManagedAccounts();assert.equal(list.students.filter(s=>s.id===id).length,1);assert.deepEqual(list.students.find(s=>s.id===id).classes,[D,B]);
      await seed(db=>updateDoc(doc(db,'vm_accounts',tid),{assignedClasses:[]}));
      list=await t.listManagedAccounts();assert.equal(list.students.length,0);
      await rejects(t.updateStudent(id,{ownClasses:[]}),/permission|other-class/i,'老師撤權');
      await rollout({});
    });

    await step('正式教師指派：主管初始化既有老師、改班與英文名稱，未碰共用教師身分', async()=>{
      const id='bhcst0051',email=id+'@bhcs.local',uid=await authUser(email);
      const common={userId:id,name:'合成共用老師',role:'teacher',journalOnly:'保留'};
      await seed(async db=>{
        await setDoc(doc(db,'teachers',uid),common);
        await setDoc(doc(db,'logins',id),{authEmail:email,uid});
      });
      await rollout({teacherSummariesOnly:true});
      const admin=client('teacher-manage-admin');await admin.signInWithPassword('admin@bhcs.local',secrets.get('admin@bhcs.local'));
      const t=client('teacher-manage-session');await login(t,id,email);
      assert.equal((await t.listManagedAccounts()).students.length,0);
      const first=await admin.updateStaff(id,{assignedClasses:[A,B],expectedClasses:[],expectedName:common.name});
      assert.deepEqual(first.assignedClasses,[A,B]);
      assert.deepEqual(await peek('vm_accounts',id),{role:'admin',assignedClasses:[A,B]});
      assert.deepEqual(await peek('teachers',uid),common);
      assert.ok((await t.listManagedAccounts()).students.length>0);
      await rejects(admin.updateStaff(id,{assignedClasses:[C],expectedClasses:[]}),/stale-roster/,'舊稿拒絕');
      await rejects(admin.updateStaff(id,{assignedClasses:['不存在']}),/unknown-class/,'錯班');
      await rejects(t.updateStaff(id,{assignedClasses:[C]}),/admin|permission/i,'老師不能自改');
      await rejects(admin.updateStaff('bhcs50000',{assignedClasses:[A]}),/teacher-identity/,'不能覆寫學生');
      await admin.updateStaff(id,{name:'合成英文老師',expectedName:common.name});
      assert.equal((await peek('vm_accounts',id)).name,'合成英文老師');
      assert.deepEqual(await peek('teachers',uid),common);
      assert.equal((await t.restoreSession()).name,'合成英文老師');
      assert.equal((await admin.listManagedAccounts()).staff.find(x=>x.id===id).name,'合成英文老師');
      await admin.updateStaff(id,{assignedClasses:[],expectedClasses:[A,B]});
      assert.equal((await t.listManagedAccounts()).students.length,0);
      await rejects(getDocs(query(collection(t._db,'vm_accounts'),where('classes','array-contains',A))),/permission/i,'撤權後規則拒讀');
      await seed(db=>setDoc(doc(db,'teachers','duplicate-teacher-qa'),{userId:id,name:'合成重複'}));
      await rejects(admin.updateStaff(id,{assignedClasses:[A]}),/teacher-identity/,'重複身分拒絕');
      await rollout({});
    });

    await step('新增學生 Auth：獨立登入、保留老師身分、三文件原子、領號碰撞／競爭／失敗／重送',async()=>{
      const {rosterVersion}=await import('../platform/features/roster-review.mjs');
      const tid='bhcst0091',email=tid+'@bhcs.local',uid=await authUser(email);
      await seed(async db=>{
        await setDoc(doc(db,'teachers',uid),{name:'合成新增老師',userId:tid});
        await setDoc(doc(db,'logins',tid),{uid,authEmail:email});
        await setDoc(doc(db,'vm_accounts',tid),{role:'admin',assignedClasses:[A]});
        await setDoc(doc(db,'vm_settings','account_counter'),{studentNext:72001});
        await setDoc(doc(db,'logins','bhcs72001'),{uid:'collision-seed',authEmail:'bhcs72001@stu.bhcs.local'});
      });
      await rollout({...STRICT});
      const faults=[],t=client('provision-teacher',{provision:true,batchFaults:faults}),t2=client('provision-teacher2',{provision:true});
      await login(t,tid,email);await login(t2,tid,email);
      assert.equal(t.canCreateStudents(),true);
      const version=async ad=>rosterVersion((await ad.listManagedAccounts()).students,A);
      const password=crypto.randomBytes(18).toString('base64url');
      const make=async(ad,names,extra={})=>ad.createStudents({names,classId:A,password,force:false,expectedRoster:await version(ad),...extra});
      await rejects(make(t,['合成錯班'],{classId:B}),/other-class/,'別班');
      await rejects(make(t,['合成短密碼'],{password:'short'}),/invalid-password/,'密碼不足');
      await rejects(make(t,['合成舊名冊'],{expectedRoster:'old'}),/stale-roster/,'舊名冊');
      assert.equal((await peek('vm_settings','account_counter')).studentNext,72001);
      const first=await make(t,['合成碰撞','合成新生']);
      assert.deepEqual(first.results.map(x=>[x.id,x.status]),[['bhcs72001','skipped'],['bhcs72002','created']]);
      assert.equal((await peek('logins','bhcs72001')).uid,'collision-seed');
      const a=await peek('vm_accounts','bhcs72002'),l=await peek('logins','bhcs72002');
      assert.deepEqual([a.uid,a.authEmail,a.classes],[l.uid,l.authEmail,[A]]);
      assert.deepEqual(await peek('vm_uids',l.uid),{accountId:'bhcs72002',role:'student'});
      assert.equal(t.whoami().id,tid);
      const s=client('provision-new-student');await s.signInWithPassword('bhcs72002',password);assert.equal(s.whoami().id,'bhcs72002');assert.equal((await s.getUser('bhcs72002')).score,0);
      const common=await version(t);
      const parallel=await Promise.all([make(t,['合成同時甲'],{expectedRoster:common}),make(t2,['合成同時乙'],{expectedRoster:common})]);
      assert.equal(parallel.flatMap(r=>r.created).length,2);assert.equal(new Set(parallel.flatMap(r=>r.created.map(x=>x.id))).size,2);
      faults.push('denied');const denied=await make(t,['合成失敗']);assert.equal(denied.results[0].status,'failed');assert.equal(await peek('vm_accounts',denied.results[0].id),null);assert.equal(await peek('logins',denied.results[0].id),null);
      const probe=client('provision-auth-probe');
      await rejects(authMod.signInWithEmailAndPassword(probe._auth,denied.results[0].id+'@stu.bhcs.local',password),/auth\//,'確定拒寫，清理暫存 Auth');
      faults.push('unknown');const unknown=await make(t,['合成未知']);assert.equal(unknown.results[0].status,'needs-review');assert.equal(await peek('logins',unknown.results[0].id),null);
      // Ambiguous response must preserve Auth for reconciliation, but cannot access the platform.
      await authMod.signInWithEmailAndPassword(probe._auth,unknown.results[0].id+'@stu.bhcs.local',password);await authMod.signOut(probe._auth);
      await rejects(probe.signInWithPassword(unknown.results[0].id,password),/invalid-credential/,'沒有登入對照，不可進入平台');
      faults.push('lost');const lost=await make(t,['合成失回應']);assert.equal(lost.results[0].status,'created');assert.ok(await peek('logins',lost.results[0].id));
      const admin=client('provision-admin',{provision:true});await admin.signInWithPassword('admin@bhcs.local',secrets.get('admin@bhcs.local'));
      const byAdmin=await make(admin,['合成主管新增'],{force:true});
      assert.equal(byAdmin.created.length,1);assert.equal((await peek('vm_accounts',byAdmin.created[0].id)).mustChangePassword,true);
      await seed(db=>updateDoc(doc(db,'vm_accounts',tid),{assignedClasses:[]}));
      await rejects(make(t,['合成撤權']),/other-class|permission/i,'撤權');
      assert.equal(t.whoami().id,tid);
      await rollout({});
    });
    await step('首次密碼變更：自己的 Auth 與旗標；錯誤、存檔中斷、重新登入及重試',async()=>{
      const id='bhcs00004',email=id+'@stu.bhcs.local',old=secrets.get(email);
      const next=crypto.randomBytes(18).toString('base64url'),last=crypto.randomBytes(18).toString('base64url');
      await seed(db=>updateDoc(doc(db,'vm_accounts',id),{mustChangePassword:true}));
      const faults=[],a=client('password-change',{faults}),b=client('password-other-tab');
      await a.signInWithPassword(id,old);await b.signInWithPassword(id,old);
      const before=await peek('vm_users',id);
      assert.equal(a.whoami().mustChangePassword,true);
      await rejects(a.changeOwnPassword(old,old),/invalid-argument/,'same password');
      await rejects(a.changeOwnPassword(old,'short'),/invalid-argument/,'short password');
      await rejects(a.changeOwnPassword('wrong-test-password',next),/auth\//,'wrong current password');
      assert.equal((await peek('vm_accounts',id)).mustChangePassword,true);
      faults.push('before');
      await rejects(a.changeOwnPassword(old,next),/password-change-unconfirmed/,'Auth changed but flag failed');
      assert.equal(a.whoami().mustChangePassword,true);
      assert.equal((await peek('vm_accounts',id)).mustChangePassword,true);
      await a.signOutAsync();
      await rejects(a.signInWithPassword(id,old),/auth\//,'old credential revoked');
      await a.signInWithPassword(id,next);
      assert.equal(a.whoami().mustChangePassword,true);
      await a.changeOwnPassword(next,last);
      assert.equal(a.whoami().mustChangePassword,false);
      assert.equal((await peek('vm_accounts',id)).mustChangePassword,false);
      await rejects(b.changeOwnPassword(old,next),/session-changed/,'stale tab');
      await a.signOutAsync();await rejects(a.signInWithPassword(id,next),/auth\//,'previous credential revoked');
      await a.signInWithPassword(id,last);assert.equal(a.whoami().mustChangePassword,false);
      assert.deepEqual(await peek('vm_users',id),before);
      await rejects(a.changeOwnPassword(last,next),/password-change-unavailable/,'not first change');
      const teacher=client('password-teacher');await login(teacher,'bhcst0002','bhcst0002@bhcs.local');
      await rejects(teacher.changeOwnPassword(old,next),/password-change-unavailable/,'shared teacher excluded');
    });
    await step('主管重設學生密碼：四文件同交易、保留學籍學習、舊登入失權、衝突與中斷',async()=>{
      const id='bhcs00003',email=id+'@stu.bhcs.local',old=secrets.get(email);
      const fresh=()=>crypto.randomBytes(18).toString('base64url');
      const faults=[],a=client('reset-supervisor',{provision:true,faults}),b=client('reset-supervisor2',{provision:true});
      const t=client('reset-teacher',{provision:true}),s=client('reset-student',{provision:true});
      await login(a,'admin@bhcs.local','admin@bhcs.local');await login(b,'admin@bhcs.local','admin@bhcs.local');
      await login(t,'bhcst0002','bhcst0002@bhcs.local');await s.signInWithPassword(id,old);
      const snapshot=async()=>({acct:await peek('vm_accounts',id),user:await peek('vm_users',id),rank:await peek('vm_rank',id),login:await peek('logins',id)});
      const start=await snapshot(),target=await a.prepareStudentPasswordReset(id);
      assert.equal(target.expectedUid,start.acct.uid);
      await rejects(t.prepareStudentPasswordReset(id),/admin|主管/,'teacher cannot prepare');
      await rejects(s.resetStudentPassword({id,expectedUid:target.expectedUid,password:fresh()}),/admin|主管/,'student cannot reset');
      await rejects(a.resetStudentPassword({id,expectedUid:target.expectedUid,password:'short'}),/invalid-argument/,'short password');
      await rejects(a.resetStudentPassword({id,expectedUid:'stale-uid',password:fresh()}),/stale-reset/,'stale UID');
      // Bad mapping fails before creating an Auth user.
      await seed(db=>updateDoc(doc(db,'vm_uids',start.acct.uid),{accountId:'bhcs00001'}));
      await rejects(a.prepareStudentPasswordReset(id),/invalid-mapping/,'corrupt old UID mapping');
      await seed(db=>updateDoc(doc(db,'vm_uids',start.acct.uid),{accountId:id}));
      const reset=async(ad,pw,expectedUid=target.expectedUid,force=true)=>ad.resetStudentPassword({id,expectedUid,password:pw,force});
      faults.push('definitive');assert.equal((await reset(a,fresh())).status,'failed');assert.deepEqual(await snapshot(),start);
      faults.push('before');assert.equal((await reset(a,fresh())).status,'needs-review');assert.deepEqual(await snapshot(),start);
      const next=fresh();faults.push('lost');assert.equal((await reset(a,next)).status,'reset');
      const after=await snapshot();
      assert.notEqual(after.acct.uid,start.acct.uid);assert.equal(after.acct.authEmail,after.login.authEmail);
      assert.equal(after.login.uid,after.acct.uid);assert.equal(after.acct.mustChangePassword,true);
      assert.deepEqual(after.acct.classes,start.acct.classes);assert.deepEqual(after.user,start.user);assert.deepEqual(after.rank,start.rank);
      assert.equal(await peek('vm_uids',start.acct.uid),null);
      assert.deepEqual(await peek('vm_uids',after.acct.uid),{accountId:id,role:'student'});
      await rejects(getDoc(doc(s._db,'vm_users',id)),/permission-denied/,'old signed-in UID denied');
      await rejects(updateDoc(doc(s._db,'vm_users',id),{score:999}),/permission-denied/,'old signed-in UID cannot write');
      const oldProbe=client('reset-old-auth-probe');
      await rejects(oldProbe.signInWithPassword(email,old),/permission-denied/,'old Auth exists but cannot enter');
      await rejects(oldProbe.signInWithPassword(id,old),/auth\//,'old login password rejected');
      const newStudent=client('reset-new-student');await newStudent.signInWithPassword(id,next);
      assert.equal(newStudent.whoami().mustChangePassword,true);
      const chosen=fresh();await newStudent.changeOwnPassword(next,chosen);
      assert.equal(newStudent.whoami().mustChangePassword,false);
      const pair=await Promise.allSettled([reset(a,fresh(),after.acct.uid,false),reset(b,fresh(),after.acct.uid,false)]);
      assert.equal(pair.filter(x=>x.status==='fulfilled'&&x.value.status==='reset').length,1);
      const final=await snapshot();assert.equal(final.acct.mustChangePassword,false);assert.notEqual(final.acct.uid,after.acct.uid);
      assert.equal(await peek('vm_uids',after.acct.uid),null);
      assert.deepEqual(final.user,start.user);assert.deepEqual(final.rank,start.rank);
      assert.equal(a.whoami().role,'admin');assert.equal(b.whoami().role,'admin');
    });
    await step('每日任務全錯後訂正完成：0 分仍同步已學字數及完成課程，重送不再寫',async()=>{
      const id='bhcs00888',email=id+'@stu.bhcs.local',uid=await authUser(email);
      await seed(async db=>{
        await setDoc(doc(db,'vm_accounts',id),{role:'student',name:'合成零分',classes:[A],uid,authEmail:email});
        await setDoc(doc(db,'logins',id),{uid,authEmail:email});
        await setDoc(doc(db,'vm_uids',uid),{accountId:id,role:'student'});
      });
      await rollout(STRICT);
      const zero=client('zero-rank');await login(zero,id,email);await zero.getUser(id);
      const words=ids('cA',wA),delta=daily(A,words,0,[{id:'cA',wordIds:words}]);
      const r=await zero.commitDailyTask(id,delta);assert.equal(r.gain,0);
      const rank=await peek('vm_rank',id);assert.equal(rank.score,0);assert.equal(rank.learned,words.length);assert.equal(rank.done,1);
      assert.equal((await peek('vm_users',id)).score,0);
      assert.equal((await zero.commitDailyTask(id,delta)).applied,false);assert.deepEqual(await peek('vm_rank',id),rank);
    });
    await step('25 人班報表：教師摘要不讀 vm_users、主管按需完整記錄、缺值及班級隔離',async()=>{
      const R='合成-報表班',tid='bhcst0099',email=tid+'@bhcs.local',tuid=await authUser(email);
      const id='bhcs59000',zero='bhcs59001',none='bhcs59002',old='bhcs59003',missingPct='bhcs59004';
      await seed(async db=>{
        const b=firestore.writeBatch(db);
        b.set(doc(db,'vm_classes',R),{name:R,level:'國小'});
        b.set(doc(db,'teachers',tuid),{userId:tid,name:'合成報表老師'});
        b.set(doc(db,'vm_accounts',tid),{role:'admin',assignedClasses:[R]});
        b.set(doc(db,'logins',tid),{uid:tuid,authEmail:email});
        for(let i=0;i<25;i++)b.set(doc(db,'vm_accounts','bhcs'+(59000+i)),{role:'student',name:'合成報表'+i,classes:i===0?[R,B]:[R],uid:'report-fixture-'+i,authEmail:'bhcs'+(59000+i)+'@stu.bhcs.local'});
        const idx=(await getDoc(doc(db,'vm_bundles','_index'))).data(),cs=(await getDoc(doc(db,'vm_bundles','courses'))).data();
        const version=Math.max(idx.c||0,Date.now())+1;
        const courses=[{id:'reportC',name:'合成報表課本',classIds:[R],units:[{id:'u1',name:'短母音',groups:[{wordIds:['report-shared']}]}]},{id:'reportHome',name:'合成來源',classIds:[B]}];
        const bundles=buildBundles({courses,words:[{id:'report-cat',cid:'reportC',unit:'u1',en:'cat',zh:'貓'},{id:'report-shared',cid:'reportHome',en:'dog',zh:'狗'}],ver:version});
        for(const [k,v] of Object.entries(bundles)){
          if(k==='courses')b.set(doc(db,'vm_bundles',k),{...cs,ver:version,items:{...cs.items,...v.items}});
          else if(k==='_index')b.set(doc(db,'vm_bundles',k),{...idx,c:version,w:{...idx.w,...v.w},r:{...idx.r,...v.r},s:{...idx.s,...v.s}});
          else b.set(doc(db,'vm_bundles',k),v);
        }
        b.set(doc(db,'vm_users',id),{score:240,known:{'report-shared':true},daily_progress:{[R+'_'+TODAY]:{quizDone:true,quizCorrect:2,quizTotal:3,finalPct:67,wrongWords:['report-cat']},[B+'_'+TODAY]:{quizDone:true,quizCorrect:4,quizTotal:4,finalPct:100,wrongWords:[]}},point_ops:[{id:'test-report-1',src:'quiz',classId:R,day:TODAY,pts:10},{id:'test-report-2',src:'quiz',classId:B,day:TODAY,pts:10}]});
        b.set(doc(db,'vm_users',zero),{score:0,known:{},daily_progress:{[R+'_'+TODAY]:{quizDone:true,finalPct:0,quizCorrect:0,quizTotal:1,wrongWords:['report-cat']}}});
        b.set(doc(db,'vm_users',old),{score:15,known:{},daily_progress:{[YESTERDAY]:{quizDone:true,finalPct:100}}});
        b.set(doc(db,'vm_rank',id),{score:240,classes:[R,B]});b.set(doc(db,'vm_rank',zero),{score:0,classes:[R]});
        b.set(doc(db,'vm_class_progress',R,'days',TODAY,'students',id),{status:'completed',accuracy:67,wrongIds:['report-cat'],updatedAt:1});
        b.set(doc(db,'vm_class_progress',R,'days',TODAY,'students',zero),{status:'completed',accuracy:0,wrongIds:['report-cat'],updatedAt:1});
        b.set(doc(db,'vm_class_progress',R,'days',TODAY,'students',missingPct),{status:'completed',updatedAt:1});
        await b.commit();
      });
      await rollout(STRICT);
      const teacher=client('report-teacher');await login(teacher,tid,email);
      teacher.resetStats();const rows=await teacher.listClassProgress(R,[YESTERDAY,TODAY]),tr=teacher.readStats();
      assert.equal(rows.length,25);assert.equal(rows.find(x=>x.id===id).score,240);assert.equal(rows.find(x=>x.id===zero).score,0);assert.equal(rows.find(x=>x.id===none).score,null);
      assert.equal(rows.find(x=>x.id===zero).days[TODAY].finalPct,0);assert.equal(rows.find(x=>x.id===missingPct).days[TODAY].finalPct,undefined);
      assert.ok(!tr.log.some(x=>x.includes('vm_users')));assert.equal(tr.reads,54);
      await rejects(teacher.listClassReport(R,[TODAY]),/admin-only/,'teacher no full export');
      await rejects(teacher.listClassProgress(B,[TODAY]),/other-class/,'teacher no other class');
      teacher.resetStats();const detail=await teacher.studentReport(id,R,[YESTERDAY,TODAY]);assert.equal(detail.points.length,0);assert.ok(detail.pointsNote.includes('主管'));assert.ok(!teacher.readStats().log.some(x=>x.includes('vm_users')));
      const ad=client('report-admin');await login(ad,'admin@bhcs.local','admin@bhcs.local');ad.resetStats();
      const report=await ad.listClassReport(R,[YESTERDAY,TODAY]),ar=ad.readStats();
      assert.equal(report.length,25);assert.deepEqual(report.reportCourses,[{id:'reportC',name:'合成報表課本'}]);
      const per=id=>report.find(x=>x.id===id);assert.equal(per(id).courses.reportC,'50%');assert.equal(per(id).days[TODAY].finalPct,67);
      assert.equal(per(zero).score,0);assert.equal(per(zero).learned,0);assert.equal(per(zero).courses.reportC,'0%');
      assert.equal(per(none).score,null);assert.equal(per(none).learned,null);assert.equal(per(none).courses.reportC,'');
      assert.equal(per(old).legacy[YESTERDAY].finalPct,100);assert.equal(per(old).days[YESTERDAY],null);
      assert.equal(ar.log.filter(x=>x.startsWith('read vm_users/')).length,25);assert.ok(!ar.log.some(x=>x.startsWith('write')));assert.equal(await peek('vm_users',none),null);
      const full=await ad.studentReport(id,R,[TODAY]);assert.equal(full.score,240);assert.deepEqual(full.points.map(x=>x.classId),[R,R]);assert.equal(full.days[TODAY].finalPct,67);
      // Force a stale shared projection; the report must not calculate a false 100%.
      await seed(db=>updateDoc(doc(db,'vm_bundles','_index'),{'w.reportHome':Date.now()+100000}));
      const ad2=client('report-stale-admin');await login(ad2,'admin@bhcs.local','admin@bhcs.local');
      const stale=await ad2.listClassReport(R,[TODAY]);assert.equal(stale.find(x=>x.id===id).courses.reportC,'教材待同步');
      console.log('  report reads (client docs only): teacher 25 pupils x 2 days '+tr.reads+', supervisor full '+ar.reads+'; dependencies not counted');
    });
    if (failures.length) { console.log(`${failures.length} scenarios FAILED, ${passed} passed`); process.exit(1); }
    await step('每日素材凍結：真交易防跨分頁換批、同 ID 改字義、錯誤班級；復原後只加一次',async()=>{
      const {materialPayload,materialDigest}=await import('../platform/features/daily-material.mjs');
      const id='bhcs99001',email=id+'@stu.bhcs.local',uid=await authUser(email);
      await seed(async db=>{await setDoc(doc(db,'vm_uids',uid),{accountId:id,role:'student'});await setDoc(doc(db,'vm_accounts',id),{role:'student',name:'素材合成生',classes:[A],uid,authEmail:email});await setDoc(doc(db,'logins',id),{authEmail:email,uid});});
      await seed(async db=>{
        const ver=Date.now(),bundle=buildBundles({ver,courses:[{id:'mDaily',classIds:[A],units:[{id:'u',groups:[{wordIds:['m-ship']}]}]},{id:'mHome',classIds:[C]}],words:[{id:'m-cat',cid:'mDaily',en:'cat',zh:'貓'},{id:'m-hat',cid:'mDaily',en:'hat',zh:'帽子'},{id:'m-ship',cid:'mHome',en:'ship',zh:'船'}]});
        // Dedicated synthetic bank: no dependence on preceding tests' deliberate stale projections.
        for(const [key,value] of Object.entries(bundle))await setDoc(doc(db,'vm_bundles',key),value);
      });
      const s=client('material-daily-a'),other=client('material-daily-b');await login(s,id,email);await login(other,id,email);await s.getUser(id);
      const bank=await s.getWords(['mDaily']),wordIds=['m-cat','m-ship'],intervals=[1,2,4,7,15,30],quizCount=0;
      const mk=async(list)=>({...daily(A,list,list.length,[{id:'mDaily',wordIds:bank.map(w=>w.id)}]),intervals,quizCount,materialCourses:['mDaily'],materialStamp:await materialDigest(materialPayload(bank,list,intervals,quizCount))});
      const d=await mk(wordIds),different=await mk(['m-hat']);
      const study={...d,forgot:[]};s.resetStats();await s.commitStudyDone(id,study);const studyReads=s.readStats().reads;
      assert.equal(studyReads,6);assert.equal((await peek('vm_users',id)).daily_progress[d.key].materialStamp,d.materialStamp);
      await rejects(other.commitStudyDone(id,different),/daily-material-changed/,'other tab batch change');
      await rejects(other.commitDailyTask(id,different),/daily-material-changed/,'other tab completion change');
      const original=await peek('vm_bundles','w_mDaily'),index=await peek('vm_bundles','_index');
      const update=async()=>seed(async db=>{await setDoc(doc(db,'vm_bundles','w_mDaily'),{...original,ver:original.ver+1,words:{...original.words,'m-cat':{...original.words['m-cat'],zh:'更新的合成意思'}}});await setDoc(doc(db,'vm_bundles','_index'),{...index,w:{...index.w,mDaily:original.ver+1}});});
      const restore=async()=>seed(async db=>{await setDoc(doc(db,'vm_bundles','w_mDaily'),original);await setDoc(doc(db,'vm_bundles','_index'),index);});
      try{
        await update();
        await rejects(s.commitDailyTask(id,d),/daily-material-changed/,'stale material');
        assert.equal((await peek('vm_users',id)).score,0);
        await restore();
        await rejects(s.commitDailyTask(id,{...d,materialCourses:['mHome']}),/daily-material-changed/,'borrowed home not authorized');
        s.resetStats();const res=await s.commitDailyTask(id,d);assert.equal(res.gain,20);const finishReads=s.readStats().reads;
        assert.equal(finishReads,9);assert.equal((await peek('vm_users',id)).score,20);
        await update();const replay=await other.commitDailyTask(id,d);assert.equal(replay.applied,false);assert.equal((await peek('vm_users',id)).score,20);
        console.log('  frozen daily reads (client docs only): study '+studyReads+', finish '+finishReads+' (one home and one projection, index+courses; no rule dependency reads)');
      }finally{await restore();}
    });
    await step('正式文法共用題庫：老師新增、整批原子、重複/衝突、舊稿拒、計數與學生積分',async()=>{
      const {grammarVersion}=await import('../platform/features/grammar-authoring.mjs');
      const t=client('grammar-editor'),tB=client('grammar-editor-b'),stu=client('grammar-editor-stu');
      await login(t,'bhcst0002','bhcst0002@bhcs.local');await login(tB,'bhcst0002','bhcst0002@bhcs.local');await login(stu,'bhcs99001','bhcs99001@stu.bhcs.local');
      const s=await t.createGrammarSet({name:'合成正式文法',desc:'共用'}),id=s.id,Q={q:'We ＿＿ ready.',opts:['are','is','am'],ans:0,analysis:'We 用 are。',difficulty:'易'};
      const get=async()=> (await t.getGrammarSets()).find(x=>x.id===id),v=grammarVersion(s);
      await rejects(t.importGrammarQuestions(id,[Q,{...Q,opts:['only']}],v),/bad-question/,'invalid batch');
      assert.equal((await get()).questions.length,0);
      assert.deepEqual(await t.importGrammarQuestions(id,[Q,{...Q,q:'They ＿＿ ready.'}],v),{added:2,duplicates:0});
      let row=await get();assert.equal(row.count,2);assert.equal(row.grammarRevision,1);
      await rejects(tB.importGrammarQuestions(id,[{...Q,q:'I ＿＿ ready.'}],v),/stale-grammar/,'stale import');
      await rejects(tB.deleteGrammarSet(id,v),/stale-grammar/,'stale delete');
      assert.deepEqual(await t.importGrammarQuestions(id,[Q],grammarVersion(row)),{added:0,duplicates:1});
      await rejects(t.importGrammarQuestions(id,[{...Q,ans:1}],grammarVersion(row)),/answer-conflict/,'conflicting answer');
      await rejects(stu.createGrammarSet({name:'學生不得寫'}),/not-staff/,'student adapter write');
      await rejects(setDoc(doc(stu._db,'vm_grammar_questions','unauth-test'),{setId:id,q:'x'}),/permission-denied/,'student raw write');
      const studentRows=await stu.getGrammarSets();assert.equal(studentRows.find(x=>x.id===id).questions.length,2);
      const op={opId:'grammar-managed-1',setId:id,grammarRevision:1,correct:2,total:2,today:TODAY,classId:A};
      assert.equal((await stu.commitGrammarSet('bhcs99001',op)).gain,10);
      await t.deleteGrammarQuestion(row.questions[0].id,{setId:id,expectedVersion:grammarVersion(row)});row=await get();assert.equal(row.count,1);assert.equal(row.grammarRevision,2);
      await rejects(stu.commitGrammarSet('bhcs99001',{...op,opId:'grammar-managed-stale'}),/stale-grammar/,'student old version');
      await t.deleteGrammarSet(id,grammarVersion(row));assert.equal(await get(),undefined);
      assert.equal((await stu.commitGrammarSet('bhcs99001',op)).applied,false);
      assert.equal((await peek('vm_users','bhcs99001')).score,30);
      const remaining=await getDocs(query(collection(t._db,'vm_grammar_questions'),where('setId','==',id)));assert.equal(remaining.size,0);
    });
    console.log(`PASS platform Firestore adapter: ${passed} scenarios on the emulator; reads — sign-in 3, today-task screen ${reads.today} (cached reload ${reads.cached}), ` +
      `daily-task commit ${reads.dailyCommitSolo} (with a concurrent tab, incl. retries: ${reads.dailyCommit}), practice-log + skills + exams ${reads.practiceScreens}, teacher progress (2 students × 1 day) ${reads.teacherProgress}.`);
  } finally {
    for (const a of apps) await deleteApp(a).catch(() => {});
    await env.cleanup();
  }
})().catch(e => { console.error(e); process.exit(1); });
