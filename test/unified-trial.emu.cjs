// 一班試用版：在本機模擬器上用真的規則和假帳號，走一次「放教材 → 開給兒美C → 老師派任務 → 學生練 → 收回」。
//   一課一課放、一課一課收：別的課、別的班、學生的紀錄都不動。
//   一、只有那一班進得來；二、舊版 VocabMaster 的資料前後完全一樣；三、每一種會改到舊資料的動作都在送出前被擋；四、收回後學生馬上看不到，練習紀錄留著。
const path = require('path'), assert = require('node:assert/strict'), { initializeApp, deleteApp } = require('firebase/app'), fs = require('firebase/firestore'), au = require('firebase/auth'), seed = require('./unified-emu-seed.cjs'), { packFile, voicePacks } = require('../tools/make-packs.cjs'), { voiceDir, isNew, isMan, MAN, SRC, A } = require('./unified-voice-fixture.cjs'), os = require('os'), F = require('fs');
fs.setLogLevel('silent'); let n = 0; const step = async (t, f) => { try { await f(); } catch (e) { console.log('FAIL ' + t); throw e; } n++; console.log('PASS ' + t); };
const C = '國小-兒美C', O = '國小-兒美A', H = '高中-一年級', S1 = 'bhcs00001', S2 = 'bhcs00002', S3 = 'bhcs00003', S4 = 'bhcs00004', L = 'PL-1-0', NAME = '兒美C';
const people = [{ id: S1, name: '王小明', role: 'student', classes: [C, H] }, { id: S2, name: '林小華', role: 'student', classes: [C], must: true }, { id: S3, name: '陳小美', role: 'student', classes: [O] }, { id: S4, name: '李小安', role: 'student', classes: [O], must: true },
  { id: 'ck1', name: '甲老師', role: 'teacher', classes: [C, O] }, { id: 'ck2', name: '乙老師', role: 'teacher', classes: [O] }, { id: 'admin', name: '主管', role: 'admin' }];
(async () => {
  const old = { cold1: { name: '舊課程', classIds: [C, O], units: [{ id: 'u1', name: 'L1' }], sortOrder: 1, createdAt: 1 }, cold2: { name: '別班舊課程', classIds: [O], units: [], sortOrder: 2, createdAt: 2 } };
  const X = await seed({ people, classes: { [C]: { id: C, level: '國小', grade: '兒美C' }, [O]: { id: O, level: '國小', grade: '兒美A' } }, courses: old }), apps = [];
  await X.put('vm_bundles', 'w_cold1', { cid: 'cold1', ver: 1, words: { w1: { en: 'cat', zh: '貓', cid: 'cold1', unit: 'u1' } } }); await X.put('vm_bundles', '_index', { c: 1, w: { cold1: 1 }, r: {}, s: {} }); await X.put('vm_settings', 'class_progress_rollout', { teacherSummariesOnly: true, strictStudentWrites: true });
  for (const s of [S1, S2, S3]) { await X.put('vm_users', s, { score: 100, known: { w1: 1 } }); await X.put('vm_rank', s, { score: 100, classes: [C] }); }
  const parse = d => Object.fromEntries(JSON.parse(d)[0].map(x => [x.name.split('/documents/')[1], JSON.stringify(x.fields)])), before = parse(await X.dump()), users0 = JSON.stringify(JSON.parse(await X.dump())[1]);
  const { createFormal } = await import('../platform/data/firestore/unified.mjs'), BHD = await import('../platform/unified/data-entry.mjs'), { writePackFile, packMedia } = await import('../platform/data/firestore/media.mjs'); let k = 0;
  const app = () => { const a = initializeApp({ projectId: X.PROJECT, apiKey: 'demo-key', authDomain: 'x' }, 't' + ++k), auth = au.initializeAuth(a, { persistence: au.inMemoryPersistence }), db = fs.getFirestore(a), [h, p] = X.FS.split(':'); apps.push(a); au.connectAuthEmulator(auth, 'http://' + X.AU, { disableWarnings: true }); fs.connectFirestoreEmulator(db, h, +p); return { auth, db }; };
  const open = async (id, trial = NAME) => { const { auth, db } = app(), f = createFormal({ sdk: { firestore: fs, auth: au }, db, auth, trial }); return { f, db, a: await f.login(id, X.pw[id]), ids: () => f.material().books.map(b => b.id).sort() }; };   // 沒有 emulator: true，走的是試用版那條路
  const tmp = F.mkdtempSync(path.join(os.tmpdir(), 'te-')), from = voiceDir(tmp), { packs, media } = await voicePacks(SRC, A, { from }), file = new Blob([await writePackFile(packs, media)]), only = async (...lessons) => { const r = await voicePacks(SRC, A, { from, lessons }); return new Blob([await writePackFile(r.packs, r.media)]); }, U = packs.books.find(b => b.book.id === 'PL').units.find(u => [u.b, u.u, u.l].join('-') === L), lex = U.w.map(w => ({ id: w[7], t: w[0], zh: w[6] })), text = `${L}_${U.texts[0].id}`;
  const D = f => { const d = BHD.createUnifiedData({ storage: null, store: f.store, getActor: f.actor, now: f.now, accounts: f.accounts, classes: new Proxy(f.classes, { get: (c, i) => c[i] && Object.assign(c[i], { open: [L] }) }), lexicon: () => lex, lessonMeta: () => ({ courseId: 'PL', unitIds: [text] }), pool: () => lex.map(x => x.id), limits: () => 40 }); d.signIn(f.actor().id); return d; };
  const stop = async (p, t) => { let e; try { await p(); } catch (x) { e = x; } assert(e, '應該被擋卻成功了：' + t); assert.equal(e.reason, 'trial', `${t}：${e.code} ${e.reason} ${e.message}`); };
  try {
    let ad, t1;
    await step('只有兒美C 進得來：別班學生、別班老師、找不到班名都停在門外，也讀不到教材', async () => {
      const [s1, s3, s4, t2, a, none] = await Promise.all([open(S1), open(S3), open(S4), open('ck2'), open('admin'), open('admin', '兒美X')]);
      assert.deepEqual([Object.keys(s1.f.classes), s1.a.classes, s1.a.outside], [[C], [C], undefined]); assert.deepEqual([s3, s4, t2, none].map(x => [x.a.outside, Object.keys(x.f.classes)]), Array(4).fill([true, []])); assert.deepEqual(Object.keys(a.f.classes), [C]); ad = a.f;
      await stop(() => s3.f.store.tx(t => t.set('vm_word_skills', 'x', { classId: C })), '門外的人存東西'); await stop(() => s4.f.firstPassword(X.pw[S4], 'N' + X.pw[S4]), '門外的人換密碼'); await stop(() => s3.f.changePassword(X.pw[S3], 'N' + X.pw[S3]), '門外的人改密碼'); for (const s of [S3, S4]) await open(s);
    });
    await step('有字沒有錄音、或還是舊發音的教材：整個不放，說出是哪一本、哪幾個字', async () => {
      const m = { ...media, [L]: packMedia({ g: {}, f: {} }) }; await assert.rejects(ad.manage.planBooks(new Blob([await writePackFile(packs, m)])), e => e.reason === 'no-sound' && /個字（/.test(e.message)); await assert.rejects(ad.manage.planBooks(new Blob([(await packFile(SRC)).bytes])), e => e.reason === 'old-voice'); assert.equal((await X.all('vm_lesson_packs')).length, 0);
    });
    const seen = f => f.material().units.map(u => [u.b, u.u, u.l].join('-')).sort(), snap = async () => JSON.stringify([await X.peek('vm_word_skills', `${S1}_${C}`), await X.all('vm_tasks')]);
    await step('第 1 課先上：按一次確定，兒美C 就看得到，聲音是新的；別班看不到', async () => {
      const p = await ad.manage.planBooks(await only(L)); assert.deepEqual([p.lessons.added.length, p.lessons.changed.length, p.total], [1, 0, 2]); await p.save(); const s = await open(S1), m = await s.f.media(L); assert.deepEqual(seen(s.f), [L]); for (const w of U.w) assert(isNew(m.f[w[0]], w[0]) && m.g[w[1]], w[0]); assert(isNew((await s.f.media('snd')).f['#-an'], '#-an'));
      await D(s.f).setBook(C, lex[0].id, true); await assert.rejects(fs.getDoc(fs.doc((await open(S3)).db, 'vm_lesson_packs', 'PL')), e => e.code === 'permission-denied');
    });
    await step('後來錄好的課再加：第 1 課和學生的紀錄都不動；同一個檔再選一次，沒有東西要放', async () => {
      const b = await snap(), m0 = (await X.all('vm_lesson_media')).length, p = await ad.manage.planBooks(await only('PL-3-0')); assert.deepEqual([p.lessons.added.length, p.total], [1, 1]); await p.save(); const s = await open(S1); assert.deepEqual(seen(s.f), [L, 'PL-3-0']); assert.deepEqual(s.f.material().views.map(v => v.src), ['甲'], '有一課在那本教材裡，書架就有那本'); assert.equal(Object.keys((await s.f.media(L)).f).length, U.w.length); assert.equal((await X.all('vm_lesson_media')).length, m0 + 1); assert.equal(await snap(), b);
      const q = await ad.manage.planBooks(await only('PL-3-0')); assert.deepEqual([q.added, q.changed, q.total], [[], [], 0]);
    });
    await step('收起一課：只有那一課不見，別的課和紀錄都在；再放教材也不會自己打開；打開就回來', async () => {
      const b = await snap(); await ad.manage.setLesson('PL', L, false); const s = await open(S1); assert.deepEqual(seen(s.f), ['PL-3-0']); assert.deepEqual(s.f.material().views, [], '剩下的課都不在那本教材裡，就不列空的書'); assert.equal(await snap(), b); assert.deepEqual((await ad.manage.sharedLessons())[0].lessons.map(l => [l.key, l.on]), [[L, false], ['PL-3-0', true]]);
      await stop(() => s.f.store.tx(t => t.merge('vm_bundles', 'courses', { items: { cold1: { off: [] } } })), '收起舊課程'); await assert.rejects(s.f.manage.setLesson('PL', L, true), e => e.reason === 'not-admin' || /主管/.test(e.message)); await assert.rejects(ad.manage.setLesson('cold1', L, false));
      const p = await ad.manage.planBooks(await only(L, 'PL-2-0')); assert.deepEqual([p.lessons.added.length, p.lessons.changed.length], [1, 0]); await p.save(); assert.deepEqual(seen((await open(S1)).f), ['PL-2-0', 'PL-3-0']);
      for (const k of ['PL-2-0', 'PL-3-0']) await ad.manage.setLesson('PL', k, false); { const s = await open(S1); assert.deepEqual([s.ids(), s.f.inClass(C)], [[], false], '整本都收起來，書就不出現，學生看到「還沒有教材」'); } for (const k of [L, 'PL-2-0', 'PL-3-0']) await ad.manage.setLesson('PL', k, true); assert.deepEqual(seen((await open(S1)).f), [L, 'PL-2-0', 'PL-3-0']); assert.equal(await snap(), b); assert.deepEqual((await X.peek('vm_bundles', 'courses')).items.PL.off, []);
    });
    await step('男聲之後補：第 1 課多一份男聲，女聲照舊；學生按了才讀；別班讀不到；再放只有女聲的檔，男聲還在', async () => {
      const b = await snap(), m0 = (await X.all('vm_lesson_media')).length; voiceDir(from, MAN); const r = await voicePacks(SRC, A, { from, lessons: [L], male: MAN.voice }), p = await ad.manage.planBooks(new Blob([await writePackFile(r.packs, r.media)])); assert.deepEqual([p.lessons.added.length, p.lessons.changed.length, p.total], [0, 1, 1]); await p.save();
      const s = await open(S1), f = (await s.f.media(L)).f, m = (await s.f.media(L + '-m')).f; assert.deepEqual(s.f.material().male, [L]); for (const w of U.w) assert(isNew(f[w[0]], w[0]) && isMan(m[w[0]], w[0]), w[0]); assert.equal((await X.all('vm_lesson_media')).length, m0 + 1); assert.equal(await snap(), b);
      const ref = JSON.parse((await X.peek('vm_lesson_packs', 'PL')).json).media[L + '-m']; await assert.rejects(fs.getDoc(fs.doc((await open(S3)).db, 'vm_lesson_media', `${L}_${ref[0]}_0`)), e => e.code === 'permission-denied');
      assert.equal((await ad.manage.planBooks(await only(L))).total, 0); { const { [L + '-m']: x, ...m2 } = r.media; await assert.rejects(ad.manage.planBooks(new Blob([await writePackFile(r.packs, { ...m2, [L + '-m']: packMedia({ g: {}, f: {} }) })])), e => e.reason === 'no-sound'); }
    });
    await step('全部都放：新的書直接開給兒美C，收回過的書不會自己打開；只有這一班看得到', async () => {
      await ad.manage.setClassBooks(C, []); const p = await ad.manage.planBooks(file); assert.equal(p.added.length, packs.books.length - 1); await p.save(); assert.deepEqual((await open(S1)).ids(), packs.books.map(b => b.book.id).filter(x => x !== 'PL').sort()); await ad.manage.setClassBooks(C, ['PL', 'AZ']);
      const s = await open(S1); assert.deepEqual(s.ids(), ['AZ', 'PL']); assert(Object.keys((await s.f.media(L)).f).length); await assert.rejects(fs.getDoc(fs.doc((await open(S3)).db, 'vm_lesson_packs', 'PL')), e => e.code === 'permission-denied'); await stop(() => ad.manage.setClassBooks(O, ['PL']), '開給別班');
    });
    await step('學生第一次換密碼：換得成，帳號上只改這一個記號', async () => {
      const s = await open(S2); assert.equal(s.a.mustChangePassword, true); assert.deepEqual(s.ids(), []); const nw = 'N' + X.pw[S2], b = await X.peek('vm_accounts', S2); await s.f.firstPassword(X.pw[S2], nw); X.pw[S2] = nw; assert.deepEqual(await X.peek('vm_accounts', S2), { ...b, mustChangePassword: false }); assert.deepEqual(s.ids(), ['AZ', 'PL']); assert.equal((await open(S2)).a.mustChangePassword, false);
    });
    let run; const day = BHD.twDate(Date.now()), act = [{ id: 'check', count: 6 }, { id: 'write', count: 3 }];
    await step('老師派任務、設點數、出文法題組；只看得到兒美C，名單對', async () => {
      const t = await open('ck1'); t1 = t.f; assert.deepEqual(Object.keys(t1.classes), [C]); const A = await t1.manage.listAccounts(C); assert.deepEqual([A.students.map(s => s.id).sort(), A.staff], [[S1, S2], []]); await assert.rejects(t1.manage.listAccounts('國小-不存在'));
      const d = D(t1); await d.rewards.saveLesson(C, L, { points: { main: 10, extra: 5, quiz: 20 }, minAccuracy: 60 }); await d.contract.saveTask({ id: 'task-t001', classId: C, audience: ['*'], scope: { type: 'words', courseId: 'PL', unitIds: [text], wordIds: lex.slice(0, 3).map(x => x.id) }, lessonId: L, dailyCount: 3, activities: act, pass: { minAccuracy: 60, needAllRequired: true }, startDate: day, dueDate: day, requireCorrection: true, reward: true, repeat: 'daily' });
      const g = await d.grammar.create({ name: '現在式', note: '重點', classId: C }); await d.grammar.addQuestions(g.id, BHD.parseGrammar('1. Tom ___ a boy.\n(A) is (B) are (C) am (D) be\n答案：A\n解析：單數'), 1); await d.grammar.setPlan(C, [BHD.GT.GTOPICS[0].id], 0);
    });
    await step('學生做任務、訂正、領點數、記單字、過關測驗、文法：都存得進去，老師看得到', async () => {
      const s = (await open(S1)).f, d = D(s), M = await d.contract.myTaskRuns(S1, C); run = M.runs[0].run.id; for (const x of [{ type: 'start' }, { type: 'complete', firstTryRate: 90, wrongIds: [lex[1].id], completedActivities: act }, { type: 'correct', ids: [lex[1].id] }]) await d.contract.commitTaskProgress(run, S1, x);
      await d.saveSkills(C, { opId: 'op-0001', marks: [[lex[0].id, 'h', true]], src: { [lex[0].id]: text } }); await d.setBook(C, lex[1].id, true); const claim = await d.rewards.claimTask(C, run); assert.equal(claim.ok, true, JSON.stringify(claim)); const q = await d.rewards.startQuiz(C, L); await d.rewards.finishQuiz(C, q.ticket.id, q.plan.map(() => null));
      const set = (await d.grammar.list(C))[0]; await d.grammar.commit(C, { opId: 'gr-0001', setId: set.id, rev: set.rev, answers: [[set.questions[0].id, set.questions[0].ans]] });
      const T = D(t1), P = await T.contract.listRunProgress(run); assert(JSON.stringify(P).includes(S1)); assert((await T.classSkills(C))[S1]); assert.equal((await T.rewards.review(C)).length, 1); await T.rewards.rank(C, 'all'); assert.deepEqual((await T.contract.confirmReward((await T.rewards.review(C))[0].id)).reason, 'confirm-off', '確認點數的總開關沒有開，也打不開');
    });
    await step('會改到舊版的動作：全部在送出前被擋', async () => {
      const M = ad.manage, T = t1.manage, s = (await open(S1)).f; assert.equal(M.canReset(), false);
      for (const [t, p] of Object.entries({ 改學生: () => M.updateStudent(S1, { name: '改名' }), 換班: () => M.updateStudent(S1, { classes: [O] }), 改老師: () => M.updateStaff('ck1', { assignedClasses: [C] }), 建學生: () => M.createStudents({ names: ['新生'], classId: C, password: 'N' + X.pw[S1] }), 重設密碼: () => M.resetPassword(S1, 'N' + X.pw[S1]), 新教材: () => M.createCourse({ name: '新', classId: C }), 老師新教材: () => T.createCourse({ name: '新', classId: C }), 打開舊課程: () => M.showCourse('cold1', true), 改舊課程: () => M.updateCourse('cold1', { addUnit: 'L2' }), 舊課程換班: () => M.setCourseClasses('cold1', [C]), 放單字: () => M.importWords('cold1', [{ en: 'dog', zh: '狗', pos: '', ex: '', unit: 'u1' }]), 刪單字: () => M.deleteWord('w1', 'cold1'), 打開點數開關: () => D(ad).demoRewardConfirm(), 改舊點數: () => s.store.tx(x => x.update('vm_users', S1, { score: 999 })), 改舊排名: () => s.store.tx(x => x.set('vm_rank', S1, { score: 999 })), 刪帳號: () => ad.store.tx(x => x.set('vm_accounts', S1, null)) })) await stop(p, t);
      const { io } = ad, r = io.ref('vm_users', S1); await stop(() => io.set(r, {}), 'set'); await stop(() => io.update(r, { a: 1 }), 'update'); await stop(() => io.batchSet([[r, {}]]), 'batch'); await stop(() => io.tx(t => t.delete(r)), 'delete');
    });
    await step('收回：學生馬上看不到、直接讀也被擋；練習紀錄留著，再開就回來', async () => {
      await ad.manage.setClassBooks(C, []); const s = await open(S1); assert.deepEqual(s.ids(), []); assert.equal(s.f.inClass(C), false); await assert.rejects(fs.getDoc(fs.doc(s.db, 'vm_lesson_packs', 'PL')), e => e.code === 'permission-denied'); assert(Object.keys(await D(s.f).mySkills(C)).length);
      await ad.manage.setClassBooks(C, ['PL']); assert.deepEqual((await open(S1)).ids(), ['PL']); await ad.manage.setClassBooks(C, []);
    });
    await step('舊資料前後完全一樣：只有課程清單多了共用教材、版本號、和那位學生換密碼的記號', async () => {
      const raw = await X.dump(), after = parse(raw), ch = Object.keys(before).filter(p => before[p] !== after[p]).sort(); assert.deepEqual(ch, ['vm_accounts/' + S2, 'vm_bundles/_index', 'vm_bundles/courses']);
      const items = (await X.peek('vm_bundles', 'courses')).items; for (const id in old) assert.deepEqual(items[id], old[id]); assert.deepEqual(Object.keys(items).filter(i => !old[i]).sort(), packs.books.map(b => b.book.id).sort()); assert(Object.values(items).every(x => !x.shared || !x.classIds.length)); assert.deepEqual((await X.peek('vm_bundles', '_index')).w, { cold1: 1 });
      const nw = [...new Set(Object.keys(after).filter(p => !(p in before)).map(p => p.split('/')[0]))].sort(), { TRIAL_COLS } = await import('../platform/data/firestore/trial.mjs'); assert(nw.every(c => TRIAL_COLS.includes(c)), nw.join()); assert.deepEqual(JSON.parse(raw)[1].map(u => u.slice(0, 2)), JSON.parse(users0).map(u => u.slice(0, 2)), '沒有多出或少掉登入帳號'); assert.equal(JSON.parse(raw)[1].filter((u, i) => JSON.stringify(u) !== JSON.stringify(JSON.parse(users0)[i])).length, 1, '只有換密碼的那一位變了'); console.log('     新增：' + nw.join('、'));
    });
    console.log(`ALL PASS ${n}`);
  } finally { F.rmSync(tmp, { recursive: true, force: true }); await Promise.all(apps.map(a => deleteApp(a).catch(() => {}))); await X.env.cleanup(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
