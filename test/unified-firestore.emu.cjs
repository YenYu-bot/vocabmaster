// 三站整合接正式資料層：在本機 Firestore＋Auth 模擬器上，用 bhcs-system 規則的複本＋新增的規則草稿，跑登入、學習紀錄、點數、排名、文法和帳號；再直接用 SDK 越權。
//   firebase emulators:exec --config test/fixtures/firebase.platform-emulator.json --only firestore,auth --project demo-bhcs-platform "node test/unified-firestore.emu.cjs"
const assert = require('node:assert/strict'), { initializeApp, deleteApp } = require('firebase/app'), fs = require('firebase/firestore'), au = require('firebase/auth'), seed = require('./unified-emu-seed.cjs');
fs.setLogLevel('silent'); const { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, query, collection, where, serverTimestamp } = fs;
let n = 0; const step = async (t, f) => { try { await f(); } catch (e) { console.log('FAIL ' + t); throw e; } n++; console.log('PASS ' + t); };
const no = async (p, t) => { try { await p; } catch (e) { assert.equal(e.code, 'permission-denied', `${t}：${e.code} ${e.message}`); return; } throw Error('應該被擋卻成功了：' + t); };
const refuse = async (p, re, t) => { try { await p; } catch (e) { assert.match(`${e.code} ${e.reason} ${e.message}`, re, t); return e; } throw Error('應該失敗卻成功了：' + t); };
const A = 'U-甲班', B = 'U-乙班', L = 'P-1-0', LEX = 'cat hat pig sun bed cup dog fan jet lip'.split(' ').map((t, i) => ({ id: 'w-' + t, t, zh: '意思' + 'ABCDEFGHIJ'[i] })), W = LEX.map(w => w.id);
const people = [{ id: 'bhcs82001', name: '王小明', role: 'student', classes: [A] }, { id: 'bhcs82002', name: '林小華', role: 'student', classes: [A] }, { id: 'bhcs82003', name: '陳小美', role: 'student', classes: [B] }, { id: 'bhcs82004', name: '李安', role: 'student', classes: [A, B] }, { id: 'bhcs82005', name: '新同學', role: 'student', classes: [A], must: true },
  { id: 'ut1', name: '甲老師', role: 'teacher', classes: [A] }, { id: 'ut2', name: '乙老師', role: 'teacher', classes: [B] }, { id: 'uadm', name: '主管', role: 'admin' }];
const [S1, S2, S3, S4, S5] = people.map(p => p.id);
(async () => {
  const X = await seed({ people, classes: { [A]: { name: '甲班', level: '國小' }, [B]: { name: '乙班', level: '國小' } }, courses: { P: { name: '課', classIds: [A, B] } } });
  const { createFormal } = await import('../platform/data/firestore/unified.mjs'), BHD = await import('../platform/unified/data-entry.mjs'), apps = [];
  const dev = tag => { const mk = t => { const app = initializeApp({ projectId: X.PROJECT, apiKey: 'demo-key', authDomain: 'x' }, t), a = au.getAuth(app); au.connectAuthEmulator(a, 'http://' + X.AU, { disableWarnings: true }); apps.push(app); return [app, a]; }, [app, auth] = mk(tag), db = fs.getFirestore(app), [h, p] = X.FS.split(':'); fs.connectFirestoreEmulator(db, h, +p); return { db, auth, f: createFormal({ sdk: { firestore: fs, auth: au }, db, auth, secondaryAuth: mk(tag + '-2')[1], emulator: true }) }; };
  const open = async (id, tag = id, pw = X.pw[id]) => {
    const d = dev(tag); await d.f.login(id, pw);
    d.D = BHD.createUnifiedData({ storage: null, store: d.f.store, getActor: d.f.actor, now: d.f.now, accounts: d.f.accounts, classes: new Proxy(d.f.classes, { get: (c, k) => c[k] && Object.assign(c[k], { open: [L, 'P-2-0'] }) }), lexicon: () => LEX, lessonMeta: l => ({ courseId: 'P', unitIds: [l + '_A'] }), pool: s => (s.type === 'words' ? s.wordIds : W), limits: () => 20 });
    d.D.signIn(id); d.C = d.D.contract; d.ref = (c, i) => doc(d.db, c, i); d.find = (c, ...w) => getDocs(query(collection(d.db, c), ...w.map(x => where(...x)))); return d;
  };
  try {
    const wrong = dev('wrong'); await step('登入：密碼錯、沒有這個帳號都進不去，說法一樣', async () => { for (const id of [S1, 'bhcs99999']) { const e = await refuse(wrong.f.login(id, 'not-the-password'), /auth\//, id); assert.equal(wrong.f.say(e), '帳號或密碼不對，請再試一次。'); } assert.equal(wrong.f.actor(), null); });
    const [s1, s2, s3, s4, t1, t2, ad] = await Promise.all([S1, S2, S3, S4, 'ut1', 'ut2', 'uadm'].map(i => open(i)));
    await step('登入後身分、班級正確；老師只讀自己班的名單', async () => {
      assert.deepEqual([s1.f.actor().role, s1.f.actor().classes, Object.keys(s1.f.classes)], ['student', [A], [A]]); assert.deepEqual(Object.keys(t1.f.classes), [A]); assert.equal(Object.keys(ad.f.classes).length, 2);
      await t1.f.roster(A); assert.deepEqual(t1.f.accounts.map(a => a.id).sort(), [S1, S2, S4, S5]); await t2.f.roster(B); await refuse(t1.f.roster(B), /other-class/, '別班名單'); await ad.f.roster(A); assert(!ad.f.accounts.some(a => a.id === S3), '主管只讀選到的班');
    });

    const today = BHD.twDate(Date.now()), acts = [{ id: 'check', count: 6 }, { id: 'write', count: 3 }], task = x => ({ id: 'task-u001', classId: A, audience: ['*'], scope: { type: 'words', courseId: 'P', unitIds: [L + '_A'], wordIds: W.slice(0, 3) }, lessonId: L, dailyCount: 3, activities: acts, pass: { minAccuracy: 80, needAllRequired: true }, startDate: today, dueDate: today, requireCorrection: true, reward: true, repeat: 'daily', ...x });
    await step('老師設點數、派任務；學生做完、訂正、領點數', async () => {
      await t1.D.rewards.saveLesson(A, L, { points: { main: 10, extra: 5, quiz: 20 }, minAccuracy: 60 }); await t1.C.saveTask(task()); await refuse(t2.D.rewards.saveLesson(A, L, { points: { main: 1, extra: 1, quiz: 1 }, minAccuracy: 60 }), /other-class/, '別班老師設點數');
      const r = (await s1.C.myTaskRuns(S1, A)).runs[0].run.id; assert.equal((await s3.C.myTaskRuns(S3, B)).runs.length, 0);
      await s1.C.commitTaskProgress(r, S1, { type: 'start' }); await s1.C.commitTaskProgress(r, S1, { type: 'complete', firstTryRate: 90, wrongIds: [W[1]], completedActivities: acts }); assert.equal((await s1.D.rewards.claimTask(A, r)).ok, false); await s1.C.commitTaskProgress(r, S1, { type: 'correct', ids: [W[1]] }); assert.equal((await s1.D.rewards.claimTask(A, r)).ok, true);
    });
    await step('老師派得出多種活動、多天、有點數的任務（不會撞到規則的運算上限）；格式不對照樣擋', async () => {
      const mk = (id, k, days) => task({ id, audience: [S2], activities: Array.from({ length: k }, (_, i) => ({ id: 'act-' + i, count: 5 })), scope: { type: 'words', courseId: 'P', unitIds: [L + '_A', L + '_B', L + '_C'], wordIds: W }, dailyCount: 10, startDate: BHD.addDays(today, 1), dueDate: BHD.addDays(today, days) });
      await t1.C.saveTask(mk('task-u004', 4, 31)); await t1.C.saveTask(mk('task-u010', 8, 31)); await t1.C.saveTask(mk('task-u004', 5, 20)); await t1.C.saveTask(mk('task-u010', 8, 25));
      const good = await X.peek('vm_tasks', 'task-u010'), put = acts => setDoc(t1.ref('vm_tasks', 'task-u099'), { ...good, version: 1, activities: acts, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), a0 = { id: 'a', count: 5 };
      await put([a0]);
      for (const [t, v] of [['沒有活動', []], ['11 種', Array(11).fill(a0)], ['次數 0', [{ id: 'a', count: 0 }]], ['次數 51', [a0, { id: 'a', count: 51 }]], ['小數', [{ id: 'a', count: 1.5 }]], ['多一個欄位', [{ ...a0, x: 1 }]], ['少一個欄位', [{ id: 'a' }]], ['編號有底線', [{ id: 'a_b', count: 5 }]], ['不是物件', ['a']], ['第 10 個不對', [...Array(9).fill(a0), { id: 'a', count: 99 }]]]) await no(setDoc(t1.ref('vm_tasks', 'task-u098'), { ...good, version: 1, activities: v, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), '活動：' + t);
    });
    await step('一次派很多課（一課一項、編號成組）：規則收得下；一起做、分開記；停掉後面的課', async () => {
      const g = BHD.newTaskId().slice(1), used = new Set(), id = r => { const i = BHD.partId(r, g, used); used.add(i); return i; }, d = n => BHD.addDays(today, n), M = [id('main'), id('main'), id('main')], x = id('extra');
      const mk = (i, l, w, a, b) => task({ id: i, audience: [S4], lessonId: l, scope: { type: 'words', courseId: 'P', unitIds: [l + '_A'], wordIds: w }, startDate: d(a), dueDate: d(b) });
      const T = [mk(M[0], L, W.slice(0, 3), 0, 0), mk(M[1], 'P-2-0', W.slice(3, 6), 0, 0), mk(M[2], 'P-2-0', W.slice(6, 9), 1, 3), mk(x, L, W.slice(3, 6), 0, 2)]; for (const t of T) await t1.C.saveTask(t); await t1.C.saveTask(T[0]);
      const rs = (await s4.C.myTaskRuns(S4, A)).runs.map(r => r.run).filter(r => BHD.groupOf(r.taskId) === g); assert.equal(rs.length, 3);
      for (const [i, r] of rs.entries()) { await s4.C.commitTaskProgress(r.id, S4, { type: 'start' }); await s4.C.commitTaskProgress(r.id, S4, { type: 'complete', firstTryRate: 80 + i, wrongIds: i ? [] : [r.spec.wordIds[0]], completedActivities: acts }); } await s4.C.commitTaskProgress(rs[0].id, S4, { type: 'correct', ids: [rs[0].spec.wordIds[0]] });
      for (const [i, r] of rs.entries()) { const p = (await t1.C.listRunProgress(r.id)).find(p => p.studentId === S4); assert.equal(p.firstTryRate, 80 + i); assert.equal(p.status, 'done'); }
      await t1.C.saveTask({ ...T[2], startDate: d(2), dueDate: d(4) }); await t1.C.cancelRuns(M[2], [2, 3, 4].map(d)); assert((await t1.C.listClassTaskRuns(A)).filter(r => r.taskId === M[2]).every(r => r.cancelled)); await t1.C.saveTask({ ...T[3], dueDate: d(0) }); await refuse(t2.C.saveTask(T[0]), /other-class|denied/, '別班老師改');
    });
    await step('單字學習狀況、複習、複習本：存得進去、重送只算一次；老師看得到', async () => {
      const op = { opId: 'op-1', marks: [[W[0], 'h', true], [W[1], 'p', false]], src: { [W[0]]: L } }; await s1.D.saveSkills(A, op); await s1.D.saveSkills(A, op); assert.deepEqual((await s1.D.mySkills(A))[W[0]].h, [1, 1, 1]); await s1.D.setBook(A, W[2], true); assert.deepEqual((await s1.D.myReview(A)).book, [W[2]]); assert((await t1.D.classSkills(A))[S1]); assert((await t1.D.classReview(A))[S1]);
    });
    await step('每一次自己練習：存一筆、重送不會變兩筆、不能改；老師一次讀一週；別班看不到；不能拿來領點數', async () => {
      const rec = (id, c, x) => BHD.logRecord({ studentId: id, classId: c, courseId: 'P', kind: 'free', lessons: [L, 'P-2-0'], total: 12, rate: 75, wrongIds: [W[0]], sec: 200, day: today, ...x }), id = s1.D.newLogId(), key = `${S1}_${id}`;
      assert.equal(await s1.D.saveLog(id, rec(S1, A)), true); assert.equal(await s1.D.saveLog(id, rec(S1, A)), false); await s2.D.saveLog(s2.D.newLogId(), rec(S2, A, { kind: 'rev', rate: 100, wrongIds: [] })); await s4.D.saveLog(s4.D.newLogId(), rec(S4, B));
      const l = await t1.D.classLogs(A); assert.deepEqual(l.map(r => r.studentId).sort(), [S1, S2].sort()); const m = l.find(r => r.studentId === S1); assert.deepEqual([m.firstTryRate, m.questionCount, m.durationSec, m.wrongIds, m.unitIds], [75, 12, 200, [W[0]], [L, 'P-2-0']]); assert(Math.abs(m.submittedAt - Date.now()) < 6e4); assert.deepEqual(await t1.D.classLogs(A, 1), []); assert.equal((await t2.D.classLogs(B)).length, 1);
      await refuse(t2.D.classLogs(A), /other-class/, '別班老師'); await no(t2.find('vm_practice_attempts', ['classId', '==', A]), '別班老師直接讀'); await no(getDoc(s2.ref('vm_practice_attempts', key)), '同學讀'); await no(updateDoc(s1.ref('vm_practice_attempts', key), { firstTryRate: 100 }), '改成績'); await no(deleteDoc(s1.ref('vm_practice_attempts', key)), '刪成績');
      const raw = await X.peek('vm_practice_attempts', key); await no(setDoc(s1.ref('vm_practice_attempts', S2 + '_' + s1.D.newLogId()), { ...raw, studentId: S2, submittedAt: serverTimestamp() }), '替別人存'); await no(setDoc(s1.ref('vm_practice_attempts', S1 + '_' + s1.D.newLogId()), { ...raw, classId: B, submittedAt: serverTimestamp() }), '存到別班');
      const v = await X.peek('vm_reward_settings', `${A}_${L}`), cond = Object.keys(v.conditions)[0]; await no(setDoc(s1.ref('vm_reward_ledger', `${S1}_${A}_${L}_${cond}`), { studentId: S1, classId: A, lessonId: L, conditionId: cond, source: 'practice', sourceRef: key, settingsVersion: v.version, amount: v.conditions[cond].points, status: 'pending', createdAt: serverTimestamp(), usedRefs: [key] }), '拿練習紀錄領點數');
    });
    let tk; const back = async (id, sec) => X.put('vm_quiz_tickets', id, { ...(await X.peek('vm_quiz_tickets', id)), startedAt: fs.Timestamp.fromMillis(Date.now() - sec * 1000) });
    const answers = q => q.plan.map(p => (p.kind === 'spell' ? LEX.find(w => w.id === p.id).t : p.id));
    await step('過關測驗：太快不算；第二次通過、等老師確認；不能再測', async () => {
      const q = await s1.D.rewards.startQuiz(A, L), a = await s1.D.rewards.finishQuiz(A, q.ticket.id, answers(q)); assert.equal(a.rate, 100); assert.equal(a.reward.reason, 'too-fast');
      const q2 = await s1.D.rewards.startQuiz(A, L); tk = q2.ticket.id; assert.equal((await s1.D.rewards.startQuiz(A, L)).ticket.id, tk); await back(tk, 60); const b = await s1.D.rewards.finishQuiz(A, tk, answers(q2)); assert.equal(b.reward.ok, true, JSON.stringify(b.reward)); assert.equal((await s1.D.rewards.mine(A)).pending, 30);
      const c = await s2.D.rewards.startQuiz(A, L); await back(c.ticket.id, 50); await s2.D.rewards.finishQuiz(A, c.ticket.id, answers(c));
    });
    await step('老師確認後入帳；排名給學生看的沒有學號、同學名字遮住', async () => {
      const led = await t1.D.rewards.review(A); assert.equal(led.length, 3); assert.equal((await s2.D.rewards.rank(A, 'all')).length, 1); for (const e of led) assert.equal((await t1.C.confirmReward(e.id)).ok, true);
      await t1.D.rewards.rank(A, 'all'); const v = m => s2.D.rewards.rank(A, m); for (const m of ['week', 'all']) assert.deepEqual((await v(m)).map(r => [r.name, r.pts, r.pos, r.isMe]), [['王○明', 30, 1, false], ['林小華', 20, 2, true]]);
      assert.deepEqual((await s1.D.rewards.rank(A, 'all')).map(r => [r.name, r.pos, r.isMe]), [['王小明', 1, true], ['林○華', 2, false]]); assert.deepEqual((await s4.D.rewards.rank(A, 'week')).map(r => [r.name, r.pos]), [['王○明', 1], ['林○華', 2], ['李安', null]]);
      const raw = JSON.stringify(await X.peek('vm_class_rank', A)); assert(!/bhcs|王小明|林小華/.test(raw)); const w0 = t1.f.ad.readStats(); assert(w0);
    });
    await step('文法：題組、指定主題、成績；別班看不到', async () => {
      const G = t1.D.grammar, p = await G.create({ name: '現在式', note: '重點', classId: A }), r = await G.addQuestions(p.id, BHD.parseGrammar('1. Tom ___ a boy.\n(A) is (B) are (C) am (D) be\n答案：A\n解析：單數'), 1); assert.equal(r.added, 1); const set = (await s1.D.grammar.list(A))[0], q = set.questions[0], o = { opId: 'gr-0001', setId: set.id, rev: set.rev, answers: [[q.id, q.ans]] };
      await s1.D.grammar.commit(A, o); await s1.D.grammar.commit(A, o); assert.equal((await s1.D.grammar.myRuns(A))[set.id].tries, 1); assert.equal((await s3.D.grammar.list(B)).length, 0); await G.setPlan(A, [BHD.GT.GTOPICS[0].id], 0); assert.equal((await s1.D.grammar.plan(A)).topics.length, 1);
      const T = BHD.GT.GTOPICS[0], Q = BHD.GT.makeRound(T.id, T.levels[0], 7), res = await s1.D.grammar.commitTopic(A, { opId: 'gt-0001', topic: T.id, level: T.levels[0], seed: 7, answers: Q.map(() => null) }); assert.equal(res.tries, 1); assert.equal((await t1.D.grammar.classRuns(A)).length, 2);
      await refuse(t2.D.grammar.remove(set.id, set.rev), /other-class|permission|rules/, '別班老師刪題組'); const tmp = await G.create({ name: '要刪的', note: '', classId: A }); await G.remove(tmp.id, 1); assert.equal(await X.peek('vm_grammar_packs', tmp.id), null); X.pack = set.id;
    });

    // ── 直接用 SDK 越權：畫面和資料層都繞過，只剩規則 ──
    const sk = (id, c) => `${id}_${c}`;
    await step('越權讀取：同學、別班學生、別班老師、沒登入都讀不到', async () => {
      const anon = dev('anon').db; const docs = [['vm_word_skills', sk(S1, A)], ['vm_quiz_tickets', tk], ['vm_grammar_runs', `${S1}__${A}__${X.pack}`], ['vm_reward_ledger', `${S1}_${A}_${L}_quiz`], ['vm_accounts', S1]];
      for (const [c, i] of docs) { for (const [who, d] of [['同學', s2.db], ['別班學生', s3.db], ['別班老師', t2.db], ['沒登入', anon]]) await no(getDoc(doc(d, c, i)), `${who} 讀 ${c}`); assert((await getDoc(t1.ref(c, i))).exists(), '自己班老師讀得到 ' + c); }
      for (const c of ['vm_word_skills', 'vm_quiz_tickets', 'vm_grammar_runs', 'vm_reward_ledger', 'vm_task_progress']) { await no(s2.find(c, ['classId', '==', A]), '學生列全班 ' + c); await no(s2.find(c, ['studentId', '==', S1]), '學生列同學 ' + c); await no(t2.find(c, ['classId', '==', A]), '別班老師列 ' + c); await no(getDocs(collection(s1.db, c)), '全部列出 ' + c); }
      for (const c of ['vm_class_rank', 'vm_grammar_plans']) { await no(getDoc(s3.ref(c, A)), '別班學生 ' + c); await no(getDoc(t2.ref(c, A)), '別班老師 ' + c); await no(getDocs(collection(t1.db, c)), '列出 ' + c); } await no(getDoc(s3.ref('vm_grammar_packs', X.pack)), '別班題組'); await no(getDocs(collection(s1.db, 'vm_accounts')), '學生列帳號');
    });
    await step('越權寫入：不能改別人的、不能寫到別班、不能清掉紀錄、不能刪', async () => {
      const mine = await X.peek('vm_word_skills', sk(S1, A)); await no(setDoc(s2.ref('vm_word_skills', sk(S1, A)), mine), '改同學的'); await no(setDoc(s1.ref('vm_word_skills', sk(S1, B)), { ...mine, classId: B }), '寫到別班'); await no(setDoc(t1.ref('vm_word_skills', sk(S1, A)), mine), '老師改學生的'); await no(setDoc(s1.ref('vm_word_skills', sk(S1, A)), { ...mine, words: {} }), '清掉練過的字'); await no(setDoc(s1.ref('vm_word_skills', sk(S1, A)), { ...mine, points: 999 }), '多塞欄位');
      for (const [c, i] of [['vm_word_skills', sk(S1, A)], ['vm_quiz_tickets', tk], ['vm_grammar_runs', `${S1}__${A}__${X.pack}`]]) await no(deleteDoc(s1.ref(c, i)), '刪 ' + c);
      const run = await X.peek('vm_grammar_runs', `${S1}__${A}__${X.pack}`); await no(setDoc(s3.ref('vm_grammar_runs', `${S3}__${B}__${X.pack}`), { ...run, studentId: S3, classId: B, tries: 1 }), '別班題組的成績'); await no(updateDoc(s1.ref('vm_grammar_runs', `${S1}__${A}__${X.pack}`), { tries: 0 }), '倒退次數');
      const board = await X.peek('vm_class_rank', A); await no(setDoc(s1.ref('vm_class_rank', A), { ...board, updatedAt: serverTimestamp() }), '學生改排名'); await no(setDoc(t2.ref('vm_class_rank', A), { ...board, updatedBy: 'ut2', updatedAt: serverTimestamp() }), '別班老師改排名'); await no(setDoc(t1.ref('vm_class_rank', A), { ...board, all: { names: ['王小明'], pts: [30] }, updatedAt: serverTimestamp() }), '排名放全名');
      await no(setDoc(s1.ref('vm_grammar_plans', A), { topics: [], rev: 2, updatedBy: S1, updatedAt: 1 }), '學生改指定主題'); await no(updateDoc(s1.ref('vm_accounts', S1), { classes: [A, B] }), '學生自己加班級'); await no(updateDoc(s1.ref('vm_reward_ledger', `${S1}_${A}_${L}_quiz`), { amount: 100 }), '學生改點數'); await no(setDoc(s1.ref('vm_reward_totals', S1), { studentId: S1, total: 999, lastLedgerId: 'x', updatedAt: serverTimestamp() }), '學生改總點數');
    });
    await step('測驗單造假：時間、次數、日期、交卷後改分數、沒測驗就交證據都擋掉', async () => {
      const id = d => `${S4}_${A}_${L}_${today.replace(/-/g, '')}-${d}`, k = { studentId: S4, classId: A, lessonId: L, date: today, n: 1, seed: 1, startedAt: serverTimestamp(), status: 'open' };
      await no(setDoc(s4.ref('vm_quiz_tickets', id(1)), { ...k, startedAt: fs.Timestamp.fromMillis(Date.now() - 6e4) }), '倒填開始時間'); await no(setDoc(s4.ref('vm_quiz_tickets', id(2)), { ...k, n: 2 }), '跳過第一次'); await no(setDoc(s4.ref('vm_quiz_tickets', id(3)), { ...k, n: 3 }), '第三次'); await no(setDoc(s4.ref('vm_quiz_tickets', id(1)), { ...k, status: 'done', rate: 100 }), '直接交滿分');
      const y = BHD.addDays(today, -1); await no(setDoc(s4.ref('vm_quiz_tickets', `${S4}_${A}_${L}_${y.replace(/-/g, '')}-1`), { ...k, date: y }), '昨天的測驗'); await setDoc(s4.ref('vm_quiz_tickets', id(1)), k); const done = { status: 'done', rate: 100, wrongIds: [], count: 10, durationSec: 60, counted: true, finishedAt: serverTimestamp() };
      await no(updateDoc(s4.ref('vm_quiz_tickets', id(1)), done), '謊報做了 60 秒'); await no(updateDoc(s4.ref('vm_quiz_tickets', id(1)), { ...done, durationSec: 0 }), '太快卻說有效'); await no(updateDoc(s1.ref('vm_quiz_tickets', tk), { rate: 100 }), '交卷後改');
      const ev = { studentId: S4, classId: A, courseId: 'P', unitIds: [L + '_A'], lessonId: L, activityId: `quiz-${today.replace(/-/g, '')}-1`, questionCount: 10, firstTryRate: 100, wrongIds: [], durationSec: 60, submittedAt: serverTimestamp() }; await no(setDoc(s4.ref('vm_practice_attempts', `${S4}_a${'0'.repeat(15)}`), ev), '沒交卷就交證據');
    });

    await step('第一次登入要換密碼；換完才進得去，舊密碼失效', async () => {
      const d = dev('first'), a = await d.f.login(S5, X.pw[S5]); assert.equal(a.mustChangePassword, true); assert.deepEqual(Object.keys(d.f.classes), []); await refuse(d.f.firstPassword(X.pw[S5], 'short'), /invalid-argument/, '太短'); const p = 'N' + X.pw[S2]; const b = await d.f.firstPassword(X.pw[S5], p); assert.equal(b.mustChangePassword, false); assert.deepEqual(Object.keys(d.f.classes), [A]);
      await refuse(dev('first2').f.login(S5, X.pw[S5]), /auth\//, '舊密碼'); await d.f.changePassword(p, p + '2'); await refuse(d.f.changePassword('nope-nope', p + '3'), /auth\//, '現在的密碼錯');
    });
    await step('老師新增學生到自己班；別班不行；新學生登入要換密碼', async () => {
      const p = 'T' + X.pw[S1], r = await t1.f.manage.createStudents({ names: ['新生一', '新生二'], classId: A, password: p }); assert.deepEqual(r.map(x => x.id), ['bhcs81001', 'bhcs81002'], JSON.stringify(r.failed)); assert.equal(t1.f.actor().id, 'ut1', '老師自己沒有被登出'); assert.equal((await dev('new1').f.login('bhcs81001', p)).mustChangePassword, true); await refuse(t1.f.manage.createStudents({ names: ['別班生'], classId: B, password: p }), /other-class/, '新增到別班'); await refuse(t1.f.manage.resetPassword(S1, p), /not-admin|權限|主管|super/i, '老師重設密碼');
    });
    await step('主管重設密碼：舊密碼、還開著的舊登入都失效，紀錄和點數照舊', async () => {
      const p = 'R' + X.pw[S1], before = await X.peek('vm_word_skills', sk(S1, A)); let kicked = 0; s1.f.onDenied(() => kicked++); await ad.f.manage.resetPassword(S1, p); await refuse(dev('old').f.login(S1, X.pw[S1]), /auth\//, '舊密碼');
      await refuse(s1.D.mySkills(A), /rules/, '舊登入讀資料'); assert(kicked > 0); await no(getDoc(s1.ref('vm_word_skills', sk(S1, A))), '舊登入直接讀'); await no(updateDoc(s1.ref('vm_word_skills', sk(S1, A)), { book: [] }), '舊登入直接寫'); assert.equal(await s1.f.recheck(), null);
      const d = dev('again'); assert.equal((await d.f.login(S1, p)).mustChangePassword, true); await d.f.firstPassword(p, p + 'x'); const e = await open(S1, 'again2', p + 'x'); assert.deepEqual(await e.D.mySkills(A), JSON.parse(JSON.stringify(before.words))); assert.equal((await e.D.rewards.mine(A)).confirmed, 30);
    });
    await step('主管調班後馬上生效：舊班的老師、學生本人都讀不到不該讀的', async () => {
      const s = ad.f.accounts.find(a => a.id === S2); await ad.D.carrySkills(S2, A, B); await ad.f.manage.updateStudent(S2, { classes: [B], expectedClasses: s.classes }); await no(getDoc(s2.ref('vm_class_rank', A)), '轉班後讀舊班排名'); await no(setDoc(s2.ref('vm_word_skills', sk(S2, A)), { studentId: S2, classId: A, words: {} }), '轉班後寫舊班'); await no(getDoc(t1.ref('vm_accounts', S2)), '舊班老師讀帳號');
    });
    await step('規則沒列出來的新集合一律不能碰', async () => { for (const d of [s3, t1]) { await no(getDoc(d.ref('vm_unknown', 'x')), 'vm_unknown'); await no(setDoc(d.ref('vm_unknown', 'x'), { a: 1 }), 'vm_unknown'); } });
    console.log(`ALL PASS ${n}`);
  } finally { await Promise.all(apps.map(a => deleteApp(a).catch(() => {}))); await X.env.cleanup(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
