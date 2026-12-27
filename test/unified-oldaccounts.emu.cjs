// 舊版 VocabMaster 的帳號直接登入新版：只沿用帳號、密碼、班級；舊點數和學習紀錄不帶過來，也不改、不刪。
//   只用假帳號，資料形狀照舊版 app.js 的 provisionStudent、saveAdminClasses、createCustomClass。跑法同 unified-firestore.emu.cjs。
const assert = require('node:assert/strict'), { initializeApp, deleteApp } = require('firebase/app'), fs = require('firebase/firestore'), au = require('firebase/auth'), seed = require('./unified-emu-seed.cjs');
fs.setLogLevel('silent'); let n = 0; const step = async (t, f) => { try { await f(); } catch (e) { console.log('FAIL ' + t); throw e; } n++; console.log('PASS ' + t); };
const J = '國中-七年級', N = '國中-南一加強', H = '高中-一年級', S1 = 'bhcs00001', S2 = 'bhcs00002', S3 = 'bhcs0003', S4 = 'bhcs00004', L = 'P-1-0', lex = [{ id: 'w1', t: 'cat', zh: '貓' }];
const people = [{ id: S1, name: '王小明', role: 'student', classes: [J, N] }, { id: S2, name: '林小華', role: 'student', classes: [H] }, { id: S3, name: '四碼學號', role: 'student', classes: [J] }, { id: S4, name: '沒班級', role: 'student', classes: [] },
  { id: 'told1', name: '甲老師', role: 'teacher', classes: [J, H] }, { id: 'told2', name: '新老師', role: 'teacher', classes: [N] }, { id: 'told3', name: '沒分班老師', role: 'teacher', classes: [] }, { id: 'admin', name: '主管', role: 'admin' }];
(async () => {
  // 高中-一年級故意沒有班級設定檔
  const X = await seed({ people, classes: { [J]: { id: J, level: '國中', grade: '七年級', createdAt: 1 }, [N]: { id: N, level: '國中', grade: '南一加強', displayName: '南一 A 班', createdAt: 1 } }, courses: { P: { name: '課', classIds: [J, N, H] },
    cold1: { name: '南一國一上', classIds: [J, N], classId: null, gradeLevel: '國中', units: [{ id: 'u1', name: 'Lesson 1' }], sortOrder: 3, createdAt: 5 }, cold2: { name: '乙班講義', classIds: [N], units: [{ id: 'u1', name: 'L1' }], sortOrder: 4, createdAt: 6 } } }), apps = [];
  const { createFormal } = await import('../platform/data/firestore/unified.mjs'), BHD = await import('../platform/unified/data-entry.mjs'); let k = 0;
  await X.raw(db => fs.deleteDoc(fs.doc(db, 'logins', 'admin')));   // 舊版的 admin 不查 logins
  await X.put('teachers', X.uid.told2, { name: '新老師', userId: 'told2', mustChangePassword: true });
  await X.raw(db => fs.deleteDoc(fs.doc(db, 'vm_accounts', 'told3')));   // 教室日誌有、VocabMaster 還沒分班
  const old = { vm_users: { score: 1234, known: { w1: 1 }, sr: { w1: { level: 3, nextDate: '2026-12-01' } }, completed_courses: ['P'], daily_progress: { [J + '_2026-12-20']: { studyDone: true, quizDone: true, finalPct: 90 } }, quiz_stats: { a: 1 }, achievements: ['x'], joinDate: '2026-09-01' }, vm_rank: { name: '王○明', score: 1234, classes: [J, N], learned: 1, done: 1, week: 1, weekBase: 0 } };
  for (const [c, d] of Object.entries(old)) await X.put(c, S1, d);
  const word = (en, zh, unit, i) => ({ en, zh, pos: '', cid: 'cold1', sortOrder: i, ...(unit ? { unit } : {}) });
  await X.put('vm_bundles', 'w_cold1', { cid: 'cold1', ver: 1, words: { x1: word('school', '學校', 'u1', 1), x2: word('teacher', '老師', 'u1', 2), x3: word('loose', '沒分課的', '', 3) } }); await X.put('vm_bundles', '_index', { c: 1, w: { cold1: 1 }, r: {}, s: {} });
  const peek = async () => JSON.stringify([await X.peek('vm_users', S1), await X.peek('vm_rank', S1), await X.peek('vm_accounts', S1), await X.peek('logins', S1), await X.peek('vm_accounts', 'told1')]), before = await peek();
  const dev = () => { const mk = t => { const app = initializeApp({ projectId: X.PROJECT, apiKey: 'demo-key', authDomain: 'x' }, t), a = au.getAuth(app); au.connectAuthEmulator(a, 'http://' + X.AU, { disableWarnings: true }); apps.push(app); return [app, a]; }, [app, auth] = mk('d' + ++k), db = fs.getFirestore(app), [h, p] = X.FS.split(':'); fs.connectFirestoreEmulator(db, h, +p); return createFormal({ sdk: { firestore: fs, auth: au }, db, auth, secondaryAuth: mk('s' + k)[1], emulator: true }); };
  const open = async id => { const f = dev(), a = await f.login(id, X.pw[id.trim().toLowerCase()]); return { f, a }; };
  try {
    await step('學生用原本的學號密碼登入，班級、班名都對；大小寫、四碼學號也可以', async () => {
      const { f, a } = await open(S1); assert.deepEqual([a.id, a.name, a.role, a.classes, !!a.mustChangePassword], [S1, '王小明', 'student', [J, N], false]);
      assert.deepEqual([f.classes[J], f.classes[N]], [{ name: '國中 七年級', level: '國中' }, { name: '國中 南一 A 班', level: '國中' }]); assert.equal((await open(' BHCS0003 ')).a.id, S3);
    });
    await step('班級沒有設定檔也照列，不會變成沒有班級；真的沒班級的維持沒有', async () => { const { f, a } = await open(S2); assert.deepEqual([a.classes, f.classes[H]], [[H], { name: '高中 一年級', level: '高中' }]); assert.deepEqual((await open(S4)).a.classes, []); });
    await step('老師用原本的帳號登入，只有自己負責的班；沒分班的老師看不到任何班', async () => {
      const { f, a } = await open('told1'); assert.deepEqual([a.role, Object.keys(f.classes).sort()], ['teacher', [J, H].sort()]); await f.roster(J); assert.deepEqual(f.accounts.map(x => x.id).sort(), [S1, S3].sort()); await assert.rejects(f.roster(N), e => e.reason === 'other-class');
      const z = await open('told3'); assert.deepEqual([z.a.role, Object.keys(z.f.classes)], ['teacher', []]);
    });
    await step('主管輸入 admin 就能登入', async () => { const { f, a } = await open('admin'); assert.deepEqual([a.role, a.isSuper], ['admin', true]); assert(f.classes[J] && f.classes[N]); });
    await step('老師還沒換第一次密碼：這裡不改（和教室日誌共用），也先不給看班級；在教室日誌改好就能進', async () => {
      const f = dev(), a = await f.login('told2', X.pw.told2); assert.deepEqual([a.mustChangePassword, Object.keys(f.classes)], [true, []]); await assert.rejects(f.firstPassword(X.pw.told2, 'N' + X.pw.told2), e => e.code === 'password-change-unavailable');
      await X.put('teachers', X.uid.told2, { name: '新老師', userId: 'told2', mustChangePassword: false }); assert.deepEqual(Object.keys((await open('told2')).f.classes), [N]);
    });
    await step('新版從零開始：點數、排名、單字狀況、複習都沒有舊資料；舊資料原封不動', async () => {
      const { f } = await open(S1), D = BHD.createUnifiedData({ storage: null, store: f.store, getActor: f.actor, now: f.now, accounts: f.accounts, classes: new Proxy(f.classes, { get: (c, i) => c[i] && Object.assign(c[i], { open: [L] }) }), lexicon: () => lex, lessonMeta: l => ({ courseId: 'P', unitIds: [l + '_A'] }), pool: () => ['w1'], limits: () => 20 }); D.signIn(S1);
      const m = await D.rewards.mine(J); assert.deepEqual([m.confirmed, m.pending], [0, 0]); assert.deepEqual(await D.mySkills(J), {}); const r = await D.myReview(J); assert.deepEqual(r.book, []); assert(!JSON.stringify(r).includes('w1')); assert((await D.rewards.rank(J, 'all')).every(x => !x.pts));
      await D.saveSkills(J, { opId: 'op-1', marks: [['w1', 'h', true]], src: { w1: L } }); assert.deepEqual(Object.keys(await D.mySkills(J)), ['w1']); assert.equal(await peek(), before);
    });
    await step('舊課程先收起來：學生書架沒有、也不去讀單字；負責的老師打開後才有，收回去就沒有', async () => {
      const item = async () => (await X.peek('vm_bundles', 'courses')).items.cold1, was = await item(), names = f => f.manage.ownCourses().map(c => c.name);
      const s = await open(S1), t = await open('told1'), t2 = await open('told2'), M = t.f.manage; assert.deepEqual([names(s.f), names(t.f), (await M.listCourses()).length], [[], [], 0]);
      assert.deepEqual((await M.hiddenCourses(J)).map(c => c.name), ['課', '南一國一上']); assert.deepEqual((await t2.f.manage.hiddenCourses(N)).map(c => c.name), ['課', '南一國一上', '乙班講義']);
      await assert.rejects(M.showCourse('cold2', true), e => /other-class|not-editable|permission|class/.test(`${e.reason} ${e.code}`), '別班的課'); await assert.rejects(s.f.manage.showCourse('cold1', true), e => /staff|permission/.test(`${e.reason} ${e.code}`), '學生');
      await M.showCourse('cold1', true); const s2 = await open(S1); assert.deepEqual(names(s2.f), ['南一國一上']); assert.deepEqual(names((await open('told2')).f), ['南一國一上']); const B = BHD.toBooks(s2.f.manage.ownCourses(), s2.f.manage.ownCourses().flatMap(c => c.words), s2.f.classes); assert.deepEqual(B.units[0].w.map(w => w[0]), ['school', 'teacher']);
      const now = await item(); assert.equal(now.uni, true); delete now.uni; assert.deepEqual(now, was, '只加一個記號，其他不動');
      await M.showCourse('cold1', false); assert.deepEqual(names((await open(S1)).f), []); assert.equal((await M.hiddenCourses(J)).length, 2); const c = await M.createCourse({ name: '新講義', classId: J }); assert.deepEqual((await M.listCourses()).map(x => x.id), [c.id]);
    });
    console.log(`ALL PASS ${n}`);
  } finally { await Promise.all(apps.map(a => deleteApp(a).catch(() => {}))); await X.env.cleanup(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
