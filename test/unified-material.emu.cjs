// 三站整合：教材和班級權限，在本機模擬器上跑真的規則。共用教材（主管放、主管開班）、老師自己的教材、越權讀寫。
//   firebase emulators:exec … "node test/unified-material.emu.cjs"
const path = require('path'), assert = require('node:assert/strict'), { initializeApp } = require('firebase/app'), fs = require('firebase/firestore'), au = require('firebase/auth'), seed = require('./unified-emu-seed.cjs'), { packsOf } = require('../tools/make-packs.cjs');
fs.setLogLevel('silent'); const { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, serverTimestamp } = fs;
let n = 0; const step = async (t, f) => { try { await f(); } catch (e) { console.log('FAIL ' + t); throw e; } n++; console.log('PASS ' + t); };
const no = async (p, t) => { try { await p; } catch (e) { assert.equal(e.code, 'permission-denied', `${t}：${e.code} ${e.message}`); return; } throw Error('應該被擋卻成功了：' + t); };
const refuse = async (p, re, t) => { try { await p; } catch (e) { assert.match(`${e.code} ${e.reason} ${e.message}`, re, t); return; } throw Error('應該失敗卻成功了：' + t); };
const A = 'M-甲班', B = 'M-乙班', J = 'M-國二';
(async () => {
  const PACKS = packsOf(path.join(__dirname, '../platform/unified/demo/material.js'));
  const X = await seed({ people: [{ id: 'bhcs84001', name: '王小明', role: 'student', classes: [A] }, { id: 'bhcs84002', name: '林小華', role: 'student', classes: [B] }, { id: 'bhcs84003', name: '陳小美', role: 'student', classes: [] }, { id: 'mt1', name: '甲老師', role: 'teacher', classes: [A] }, { id: 'mt2', name: '乙老師', role: 'teacher', classes: [B] }, { id: 'mt0', name: '沒班老師', role: 'teacher', classes: [] }, { id: 'madm', name: '主管', role: 'admin' }], classes: { [A]: { name: '甲班', level: '國小' }, [B]: { name: '乙班', level: '國小' }, [J]: { name: '國二', level: '國中' } } });
  const { createFormal } = await import('../platform/data/firestore/unified.mjs'), BHD = await import('../platform/unified/data-entry.mjs'); let k = 0;
  const open = async id => { const mk = t => { const app = initializeApp({ projectId: X.PROJECT, apiKey: 'demo-key', authDomain: 'x' }, t), a = au.getAuth(app); au.connectAuthEmulator(a, 'http://' + X.AU, { disableWarnings: true }); return [app, a]; }, tag = id + '-' + ++k, [app, auth] = mk(tag), db = fs.getFirestore(app); fs.connectFirestoreEmulator(db, '127.0.0.1', 8086); const f = createFormal({ sdk: { firestore: fs, auth: au }, db, auth, secondaryAuth: mk(tag + 'x')[1], emulator: true }); if (id !== 'none') await f.login(id, X.pw[id]); return { f, M: f.manage, r: (c, i) => doc(db, c, i), db, ids: () => f.material().books.map(b => b.id) }; };
  const course = async id => (await X.peek('vm_bundles', 'courses')).items[id];
  try {
    const [s1, s2, s0, t1, t2, t0, ad, out] = await Promise.all(['bhcs84001', 'bhcs84002', 'bhcs84003', 'mt1', 'mt2', 'mt0', 'madm', 'none'].map(open));
    await step('資料庫還沒有教材：每個人都登得進去，書架是空的', async () => { for (const x of [s1, t1, ad]) assert.deepEqual(x.ids(), []); });
    await step('主管放教材：先比對再存；新書不開給任何班；沒改過的不重寫；格式不對整批不收', async () => {
      const txt = JSON.stringify(PACKS), p = await ad.M.planBooks(txt); assert.equal(p.added.length, PACKS.books.length); assert.equal((await X.all('vm_lesson_packs')).length, 0, '只是比對，不能寫入'); await p.save();
      assert.equal((await X.all('vm_lesson_packs')).length, PACKS.books.length); assert.deepEqual((await course('PL')).classIds, []);
      const q = await ad.M.planBooks(txt); assert.deepEqual([q.added.length, q.changed.length, q.same.length], [0, 0, PACKS.books.length]);
      for (const bad of ['xx', '{}', JSON.stringify({ ...PACKS, books: [{ ...PACKS.books[0], units: [] }] }), JSON.stringify({ ...PACKS, books: [PACKS.books[0], PACKS.books[0]] }), JSON.stringify({ ...PACKS, books: [{ ...PACKS.books[0], book: { ...PACKS.books[0].book, id: 'courses/x' } }] })]) await refuse(ad.M.planBooks(bad), /bad-pack/, bad.slice(0, 20));
      for (const x of [t1, s1]) await refuse(x.M.planBooks(txt), /admin-only|not-staff/, '老師、學生');
    });
    await step('主管逐班開教材：只有那一班看得到；別班不變', async () => {
      await ad.M.setClassBooks(A, ['PL', 'AZ']); await ad.M.setClassBooks(J, ['J2']); await ad.M.setClassBooks(B, ['AZ']); assert.deepEqual((await course('AZ')).classIds.sort(), [A, B].sort());
      const [a, b, c] = await Promise.all(['bhcs84001', 'bhcs84002', 'mt1'].map(open)); assert.deepEqual([a.ids(), b.ids(), c.ids()], [['AZ', 'PL'], ['AZ'], ['AZ', 'PL']]); const D = a.f.material(), P = PACKS.books.find(x => x.book.id === 'PL'); assert.deepEqual(D.units.filter(u => u.b === 'PL'), P.units, '內容要和教材檔一模一樣');
      await refuse(ad.M.setClassBooks(A, ['NOPE']), /bad-pack/, '沒有的書'); await refuse(t1.M.setClassBooks(A, []), /admin-only/, '老師');
    });
    await step('直接讀資料庫：沒開的書、別班的書、沒登入、沒有班級，都讀不到；不能整批列出', async () => {
      await getDoc(s1.r('vm_lesson_packs', 'PL')); await getDoc(t1.r('vm_lesson_packs', 'PL')); await getDoc(s2.r('vm_lesson_packs', 'AZ'));
      for (const [x, id, t] of [[s1, 'J2', '沒開'], [s2, 'PL', '別班學生'], [t2, 'PL', '別班老師'], [s0, 'AZ', '沒有班級的學生'], [t0, 'AZ', '沒有班級的老師'], [out, 'AZ', '沒登入'], [s1, 'NOPE', '不存在']]) await no(getDoc(x.r('vm_lesson_packs', id)), t);
      for (const x of [s1, t1, out]) await no(getDocs(collection(x.db, 'vm_lesson_packs')), '列出全部');
    });
    await step('共用教材只有主管能改：老師、學生不能改內容、不能自己開班、不能假裝成共用', async () => {
      const cur = await X.peek('vm_lesson_packs', 'PL'), C = await X.peek('vm_bundles', 'courses'), w = (x, id, p, touched = [id]) => setDoc(x.r('vm_bundles', 'courses'), { ver: C.ver + 1, items: { [id]: p }, touched }, { merge: true });
      for (const x of [t1, s1]) { await no(setDoc(x.r('vm_lesson_packs', 'PL'), { ...cur, updatedAt: serverTimestamp() }), '改內容'); await no(deleteDoc(x.r('vm_lesson_packs', 'PL')), '刪'); }
      await no(w(t1, 'PL', { name: '改名' }), '老師改名'); await no(w(t1, 'PL', { classIds: [] }), '老師關掉'); await no(w(t1, 'PL', { shared: false }), '老師取消共用'); await no(w(t2, 'PL', { classIds: [A, B] }), '別班老師自己開'); await no(w(t1, 'c-fake01', { name: 'x', classIds: [A], shared: true, pack: 'x', units: [] }), '假的共用教材'); await no(w(s1, 'PL', { name: 'x' }), '學生');
      t1.f.ad.clearCache(); await refuse(t1.M.updateCourse('PL', { name: 'x' }), /shared/, '介面'); await refuse(t1.M.setCourseClasses('PL', []), /shared/, '介面'); assert.equal((await t1.M.listCourses()).length, 0);
      await no(setDoc(ad.r('vm_lesson_packs', 'PL'), { ...cur, json: 'x', extra: 1, updatedAt: serverTimestamp() }), '主管寫錯格式');
    });
    let cid, unit; const LIST = 'zebra 斑馬\napple 蘋果\nmonkey n. 猴子\nbanana 香蕉\nyellow 黃色\ncat 貓\nxylophone 木琴\ndog 狗\nice cream 冰淇淋\nant 螞蟻\nwolf 狼\negg 蛋';
    await step('老師新增教材、貼單字：順序和貼上的一樣；自己班的學生看得到，別班看不到', async () => {
      const c = await t1.M.createCourse({ name: '甲班補充', classId: A }); cid = c.id; const u = await t1.M.updateCourse(cid, { meta: { gradeLevel: '國小' }, addUnit: 'Lesson 1' }); unit = u.units[0].id;
      const r = await t1.M.importWords(cid, BHD.parseWordLines(LIST).map(w => ({ ...w, unit }))); assert.equal(r.added.length, 12); await t1.M.importWords(cid, [{ en: 'aaa', zh: '後加的', pos: '', ex: '', unit }]);
      const want = [...BHD.parseWordLines(LIST).map(w => w.en), 'aaa'], see = async x => { await x.f.loadMaterial(); const L = x.M.ownCourses(); return BHD.toBooks(L, L.flatMap(c => c.words), x.f.classes); };
      const a = await see(await open('bhcs84001')); assert.deepEqual(a.units[0].w.map(w => w[0]), want, '順序'); assert.equal(a.books[0].series, '甲班補充'); assert.deepEqual((await t1.M.listCourses())[0].words.map(w => w.en), want);
      for (const id of ['bhcs84002', 'mt2']) assert.equal((await see(await open(id))).books.length, 0, id); await no(getDoc(s2.r('vm_bundles', 'w_' + cid)), '別班學生直接讀單字'); await no(getDoc(out.r('vm_bundles', 'w_' + cid)), '沒登入');
    });
    await step('改字、刪字；重複的不再加；別班老師不能改', async () => {
      let w = (await t1.M.listCourses())[0].words; await t1.M.saveWord(cid, { ...w[0], zh: '斑馬（改）' }); await t1.M.deleteWord(w[1].id, cid); w = (await t1.M.listCourses())[0].words; assert.deepEqual([w[0].en, w[0].zh, w[1].en, w.length], ['zebra', '斑馬（改）', 'monkey', 12]);
      assert.equal((await t1.M.importWords(cid, [{ en: 'Zebra', zh: '斑馬（改）', pos: '', ex: '', unit }])).added.length, 0);
      await refuse(t2.M.importWords(cid, [{ en: 'bad', zh: '壞', pos: '', ex: '', unit }]), /permission-denied/, '別班老師'); await no(setDoc(t2.r('vm_bundles', 'w_' + cid), { cid, ver: 9e15, words: {} }), '別班老師直接寫'); await no(updateDoc(s1.r('vm_bundles', 'w_' + cid), { ver: 1 }), '學生直接寫');
    });
    await step('主管把老師的教材也開給乙班；甲班老師只能拿掉自己的班', async () => {
      await ad.M.setCourseClasses(cid, [A, B]); const b = await open('bhcs84002'); assert.equal(b.M.ownCourses().length, 1); t1.f.ad.clearCache(); await t1.M.setCourseClasses(cid, [B]); assert.deepEqual((await course(cid)).classIds, [B]); await no(getDoc(s1.r('vm_bundles', 'w_' + cid)), '拿掉以後，甲班學生馬上讀不到');
    });
    await step('拿掉一本書：馬上讀不到，內容還在；再開就回來。更新內容不影響已開的班', async () => {
      await ad.M.setClassBooks(A, ['AZ']); await no(getDoc(s1.r('vm_lesson_packs', 'PL')), '拿掉以後'); await ad.M.setClassBooks(A, ['AZ', 'PL']); assert((await getDoc(s1.r('vm_lesson_packs', 'PL'))).exists());
      const P2 = JSON.parse(JSON.stringify(PACKS)); P2.books.find(x => x.book.id === 'PL').units[0].title = '第 1 課 新標題'; const p = await ad.M.planBooks(JSON.stringify(P2)); assert.equal(p.changed.length, 1); await p.save(); assert.deepEqual((await course('PL')).classIds, [A]); const a = await open('bhcs84001'); assert.equal(a.f.material().units.find(u => u.b === 'PL').title, '第 1 課 新標題');
    });
    await step('學生登入的讀取量在免費方案內', async () => { const a = await open('bhcs84001'), L = a.f.ad.readStats(); console.log('     這位學生登入讀 ' + L.reads + ' 份'); assert(L.reads < 20); });
    console.log('ALL PASS ' + n);
  } finally { await X.env.cleanup(); }
})().then(() => process.exit(), e => { console.error(e); process.exit(1); });
