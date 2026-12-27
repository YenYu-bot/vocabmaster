// 帳號檢查版的資料層（createFormal readOnly）：在本機模擬器上跑真的規則和假帳號。
//   一、每種身分讀得到自己該看的班和名單，讀不到別班；二、每一個會存檔、刪除、改密碼、建帳號的方法都在送出前被擋；三、整個資料庫和登入帳號前後完全一樣。
const assert = require('node:assert/strict'), { initializeApp, deleteApp } = require('firebase/app'), fs = require('firebase/firestore'), au = require('firebase/auth'), seed = require('./unified-emu-seed.cjs');
fs.setLogLevel('silent'); let n = 0; const step = async (t, f) => { try { await f(); } catch (e) { console.log('FAIL ' + t); throw e; } n++; console.log('PASS ' + t); };
const J = '國中-七年級', N = '國中-南一加強', H = '高中-一年級', S1 = 'bhcs00001', S2 = 'bhcs00002', S3 = 'bhcs00003', S4 = 'bhcs00004';
const people = [{ id: S1, name: '王小明', role: 'student', classes: [J, N] }, { id: S2, name: '林小華', role: 'student', classes: [H] }, { id: S3, name: '新同學', role: 'student', classes: [J], must: true }, { id: S4, name: '沒班級', role: 'student', classes: [] },
  { id: 'ck1', name: '甲老師', role: 'teacher', classes: [J, H] }, { id: 'ck2', name: '新老師', role: 'teacher', classes: [N] }, { id: 'admin', name: '主管', role: 'admin' }];
(async () => {
  const X = await seed({ people, classes: { [J]: { id: J, level: '國中', grade: '七年級' }, [N]: { id: N, level: '國中', grade: '南一加強', displayName: '南一 A 班' } }, courses: { cold1: { name: '舊課程', classIds: [J, N], units: [{ id: 'u1', name: 'L1' }] } } }), apps = [];
  const { createFormal } = await import('../platform/data/firestore/unified.mjs'), BHD = await import('../platform/unified/data-entry.mjs'); let k = 0;
  await X.put('teachers', X.uid.ck2, { name: '新老師', userId: 'ck2', mustChangePassword: true }); await X.put('vm_users', S1, { score: 10 });
  const before = await X.dump();
  const open = async id => {
    const app = initializeApp({ projectId: X.PROJECT, apiKey: 'demo-key', authDomain: 'x' }, 'c' + ++k), auth = au.initializeAuth(app, { persistence: au.inMemoryPersistence }), db = fs.getFirestore(app), [h, p] = X.FS.split(':'); apps.push(app);
    au.connectAuthEmulator(auth, 'http://' + X.AU, { disableWarnings: true }); fs.connectFirestoreEmulator(db, h, +p);
    const f = createFormal({ sdk: { firestore: fs, auth: au }, db, auth, readOnly: true }); return { f, a: await f.login(id, X.pw[id]) };   // 沒有 emulator: true，走的是檢查版那條路
  };
  const D = f => BHD.createUnifiedData({ storage: null, store: f.store, getActor: f.actor, now: f.now, accounts: f.accounts, classes: new Proxy(f.classes, { get: (c, i) => c[i] && Object.assign(c[i], { open: ['P-1-0'] }) }), lexicon: () => [{ id: 'w1', t: 'cat', zh: '貓' }], lessonMeta: () => ({ courseId: 'P', unitIds: ['P-1-0_A'] }), pool: () => ['w1'], limits: () => 20 });
  const stop = async (p, t) => { let e; try { await p(); } catch (x) { e = x; } assert(e, '應該被擋卻成功了：' + t); assert.equal(e.reason, 'read-only', `${t}：${e.code} ${e.reason} ${e.message}`); };
  try {
    await step('沒有說是模擬器、也沒有說是唯讀：不准連', async () => assert.throws(() => createFormal({ sdk: { firestore: fs, auth: au }, db: {}, auth: {} }), /只能連本機模擬器/));
    const [s1, s2, s3, s4, t1, t2, ad] = await Promise.all([S1, S2, S3, S4, 'ck1', 'ck2', 'admin'].map(open)), names = f => Object.values(f.classes).map(c => c.name).sort();
    await step('學生：班級、班名對；沒有設定檔的班會標出來；沒換過密碼也看得到班級；沒班級就是沒有', async () => {
      assert.deepEqual([s1.a.name, names(s1.f), s1.f.bookCount()], ['王小明', ['國中 七年級', '國中 南一 A 班'], 0]); assert.deepEqual([names(s2.f), s2.f.bare(H), s1.f.bare(J)], [['高中 一年級'], true, false]);
      assert.deepEqual([s3.a.mustChangePassword, names(s3.f)], [true, ['國中 七年級']]); assert.deepEqual(names(s4.f), []);
    });
    await step('老師：只有負責的班，名單對，別班讀不到；還沒換密碼的老師也看得到自己的班名', async () => {
      assert.deepEqual(names(t1.f), ['國中 七年級', '高中 一年級']); await t1.f.roster(J, true); assert.deepEqual(t1.f.accounts.map(x => x.id).sort(), [S1, S3]); await assert.rejects(t1.f.roster(N), e => e.reason === 'other-class'); assert.throws(() => t1.f.staffList(), e => !!e.reason);
      assert.deepEqual([t2.a.mustChangePassword, names(t2.f)], [true, ['國中 南一 A 班']]);
    });
    await step('主管：全部班級、老師和負責的班、沒有班級的學生；沒按名單之前不讀任何學生', async () => {
      assert.deepEqual(names(ad.f), ['國中 七年級', '國中 南一 A 班']); assert(!ad.f.ad.readStats().log.some(x => /vm_accounts/.test(x)), '一登入就讀了學生');
      const T = await ad.f.staffList(); assert.deepEqual(T.map(t => [t.id, t.name, t.assignedClasses]).sort(), [['ck1', '甲老師', [J, H]], ['ck2', '新老師', [N]]]); assert.deepEqual((await ad.f.noClass()).map(s => s.id), [S4]);
      const log = ad.f.ad.readStats().log.length; await ad.f.roster(N, true); assert.deepEqual(ad.f.accounts.filter(x => x.classes.includes(N)).map(x => x.id), [S1]); assert.deepEqual(ad.f.ad.readStats().log.slice(log), ['read vm_accounts?classes'], '一班一次查詢，不掃全校');
    });
    await step('改密碼、第一次密碼、重設、建學生：全部被擋', async () => {
      await stop(() => s1.f.changePassword(X.pw[S1], 'N' + X.pw[S1]), '改密碼'); await stop(() => s3.f.firstPassword(X.pw[S3], 'N' + X.pw[S3]), '第一次改密碼');
      const M = ad.f.manage; assert.equal(M.canReset(), false); await assert.rejects(M.resetPassword(S1, 'N' + X.pw[S1])); await assert.rejects(M.createStudents({ names: ['新生'], classId: J, password: 'N' + X.pw[S1] })); await assert.rejects(t1.f.manage.createStudents({ names: ['新生'], classId: J, password: 'N' + X.pw[S1] }));
    });
    await step('帳號、班級、教材的每一種存檔：全部被擋', async () => {
      const M = ad.f.manage, T = t1.f.manage;
      for (const [t, p] of Object.entries({ 改學生: () => M.updateStudent(S1, { name: '改名' }), 改班級: () => M.updateStudent(S1, { classes: [J] }), 改老師: () => M.updateStaff('ck1', { assignedClasses: [J] }), 新教材: () => M.createCourse({ name: '新', classId: J }), 老師新教材: () => T.createCourse({ name: '新', classId: J }), 打開舊課程: () => M.showCourse('cold1', true), 改課程: () => M.updateCourse('cold1', { addUnit: 'L2' }), 放單字: () => M.importWords('cold1', [{ en: 'cat', zh: '貓', unit: 'L1' }]), 課程指定班級: () => M.setCourseClasses('cold1', [J]), 共用教材開班: () => M.setClassBooks(J, []) })) await stop(p, t);
      await stop(() => ad.f.ad.savePacks([{ id: 'PL', name: 'x', level: '國小', order: 1, json: '{}', hash: 'x' }]), '放教材包'); await stop(() => ad.f.ad.putMedia('PL', 'PL-1-0', 'h', new Uint8Array([1])), '放圖音'); await stop(() => ad.f.ad.dropMedia('PL-1-0', ['h', 1]), '刪圖音');
    });
    await step('學習紀錄、任務、點數、文法、直接寫 store：全部被擋', async () => {
      const d = D(s1.f), t = D(t1.f); d.signIn(S1); t.signIn('ck1');
      await stop(() => d.saveSkills(J, { opId: 'op-1', marks: [['w1', 'h', true]], src: { w1: 'P-1-0' } }), '單字狀況'); await stop(() => d.setBook(J, 'w1', true), '複習本');
      for (const op of ['set', 'update', 'merge']) await stop(() => s1.f.store.tx(x => x[op]('vm_users', S1, { score: 999 })), 'store ' + op); await stop(() => ad.f.store.tx(x => x.set('vm_accounts', S1, null)), 'store 刪除');
    });
    await step('資料層的底層寫入也擋：set、update、batch、transaction', async () => { const { io } = ad.f, r = io.ref('vm_users', S1); await stop(() => io.set(r, {}), 'set'); await stop(() => io.update(r, { a: 1 }), 'update'); await stop(() => io.batchSet([[r, {}]]), 'batch'); await stop(() => io.tx(t => t.set(r, {})), 'tx'); });
    await step('登出後再換人登入：前一個人的班級和名單都清掉', async () => { await t1.f.logout(); const a = await t1.f.login(S2, X.pw[S2]); assert.deepEqual([a.id, names(t1.f), t1.f.accounts.map(x => x.id)], [S2, ['高中 一年級'], [S2]]); });
    await step('整個資料庫、登入帳號、密碼前後完全一樣；沒有任何寫入送出', async () => { assert.equal(await X.dump(), before); for (const x of [s1, s2, s3, s4, t1, t2, ad]) assert.deepEqual([x.f.ad.readStats().writes], [0]); });
    console.log(`ALL PASS ${n}`);
  } finally { await Promise.all(apps.map(a => deleteApp(a).catch(() => {}))); await X.env.cleanup(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
