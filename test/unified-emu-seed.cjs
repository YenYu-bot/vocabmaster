// 三站整合模擬器測試共用：假帳號、假班級。密碼每次隨機、只在記憶體，不印出來。只准連本機 demo- 專案。
const crypto = require('crypto'), { initializeTestEnvironment } = require('@firebase/rules-unit-testing'), { doc, setDoc, getDoc, collection, getDocs, Bytes } = require('firebase/firestore');
const { unifiedRules } = require('../tools/unified-rules.cjs'), PROJECT = 'demo-bhcs-platform', FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!/^(127\.0\.0\.1|localhost):8086$/.test(FS || '') || !/^(127\.0\.0\.1|localhost):9099$/.test(AU || '')) throw Error('只能在本機模擬器跑');
const HASH = u => crypto.createHash('sha256').update(u).digest('hex').slice(0, 32);
module.exports = async function seed({ people, classes, courses = {}, packs = null, open = null }) {
  // packs：教材包（tools/make-packs.cjs），open(書)＝開給哪些班；直接放進資料庫，等於主管已經放好
  const P = packs ? await (await import('../platform/data/firestore/packs.mjs')).readPacks(packs.packs, Object.fromEntries(Object.entries(packs.media).map(([k, u]) => [k, [0, u.length, HASH(u)]]))) : []; for (const p of P) courses = { ...courses, [p.id]: { name: p.name, shared: true, pack: p.hash, gradeLevel: p.level, sortOrder: p.order, classIds: open(p), units: [] } };
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: unifiedRules() } }); await env.clearFirestore().catch(() => new Promise(r => setTimeout(r, 1500)).then(() => env.clearFirestore()));   // 前一支測試剛關連線時，模擬器偶爾會取消第一次
  await fetch(`http://${AU}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } });
  const pw = {}, uid = {};
  for (const p of people) {
    pw[p.id] = crypto.randomBytes(12).toString('base64url'); p.email = p.id + (p.role === 'student' ? '@stu.bhcs.local' : '@bhcs.local');
    const j = await (await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: p.email, password: pw[p.id], returnSecureToken: true }) })).json(); if (!j.localId) throw Error('假帳號沒有建好'); uid[p.id] = j.localId;
  }
  const raw = fn => { let v; return env.withSecurityRulesDisabled(async c => { v = await fn(c.firestore()); }).then(() => v); };
  await raw(async db => {
    const put = (c, id, d) => setDoc(doc(db, c, id), d);
    for (const p of people) {
      await put('logins', p.id, { authEmail: p.email, uid: uid[p.id] });
      if (p.role === 'student') { await put('vm_accounts', p.id, { role: 'student', name: p.name, uid: uid[p.id], authEmail: p.email, classes: p.classes, ...(p.must ? { mustChangePassword: true } : {}) }); await put('vm_uids', uid[p.id], { accountId: p.id, role: 'student' }); }
      else if (p.role === 'admin') await put('admins', uid[p.id], { name: p.name });
      else { await put('teachers', uid[p.id], { name: p.name, userId: p.id }); await put('vm_accounts', p.id, { role: 'admin', name: p.name, assignedClasses: p.classes }); }
    }
    for (const [id, c] of Object.entries(classes)) await put('vm_classes', id, c);
    await put('vm_bundles', 'courses', { items: courses, ver: 1 }); await put('vm_bundles', '_index', { c: 1, w: {}, r: {}, s: {} });
    for (const p of P) await put('vm_lesson_packs', p.id, { courseId: p.id, hash: p.hash, json: p.json, updatedBy: 'admin', updatedAt: new Date() });
    if (packs) for (const [k, u] of Object.entries(packs.media)) await put('vm_lesson_media', `${k}_${HASH(u)}_0`, { courseId: k.split('-')[0], data: Bytes.fromUint8Array(u) });
    await put('vm_settings', 'class_progress_rollout', { teacherSummariesOnly: true, strictStudentWrites: true, rewardConfirm: true });
    await put('vm_settings', 'account_counter', { studentNext: 81001 });
  });
  return { count: c => raw(async db => (await getDocs(collection(db, c))).size), env, pw, uid, PROJECT, FS, AU, raw, peek: (c, id) => raw(async db => { const s = await getDoc(doc(db, c, id)); return s.exists() ? s.data() : null; }), all: c => raw(async db => (await getDocs(collection(db, c))).docs.map(d => ({ id: d.id, ...d.data() }))), put: (c, id, d) => raw(db => setDoc(doc(db, c, id), d)) };
};
