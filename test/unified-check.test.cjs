// 帳號檢查版的防線（不用模擬器）：唯讀白名單只有讀取和登入；打包設定不會混進教材或模擬器。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
test('唯讀介面：沒列在白名單的一律擋，還會記下被擋的名稱', async () => {
  const { readOnlySdk, READ } = await import('../platform/data/firestore/readonly.mjs'), hit = [], all = n => Object.fromEntries(n.map(k => [k, () => 'real ' + k]));
  const W = { firestore: ['setDoc', 'updateDoc', 'deleteDoc', 'addDoc', 'writeBatch', 'runTransaction', 'onSnapshot', 'deleteField', 'serverTimestamp', '還沒發明的寫法'], auth: ['updatePassword', 'updateEmail', 'updateProfile', 'deleteUser', 'createUserWithEmailAndPassword', 'reauthenticateWithCredential', 'sendPasswordResetEmail', 'confirmPasswordReset', 'setPersistence'] };
  const s = readOnlySdk({ firestore: all([...READ.firestore, ...W.firestore]), auth: all([...READ.auth, ...W.auth]) }, n => hit.push(n));
  const to = { getDoc: 'getDocFromServer', getDocs: 'getDocsFromServer' }; for (const m of ['firestore', 'auth']) { for (const k of READ[m]) assert.equal(await s[m][k](), 'real ' + (to[k] || k)); for (const k of W[m]) assert.throws(() => s[m][k](), e => e.reason === 'read-only' && /只能看，不能存/.test(e.message), k); }
  assert.deepEqual(hit, [...W.firestore, ...W.auth]); assert.throws(() => s.auth.EmailAuthProvider.credential('a', 'b'), e => e.reason === 'read-only'); assert.throws(() => { 'use strict'; s.firestore.getDoc = 1; });
  for (const k of [...READ.firestore, ...READ.auth]) assert(!/^(set|update|delete|add|write|create|run|send|confirm|link|unlink|reauth)/.test(k), k);
});
test('斷線：不拿空的快取當結果，自己再試兩次；還是不行就照實說，規則擋的不重試', async () => {
  const { readOnlySdk } = await import('../platform/data/firestore/readonly.mjs'); let n = 0, code = 'unavailable', okAt = 3; const s = readOnlySdk({ firestore: { getDocs: () => 'cache', getDocsFromServer: async () => { if (++n < okAt) throw Object.assign(new Error('x'), { code }); return 'server'; } }, auth: {} }, () => {}, 1);
  assert.equal(await s.firestore.getDocs('q'), 'server'); assert.equal(n, 3); n = 0; okAt = 99; await assert.rejects(s.firestore.getDocs('q'), e => e.code === 'unavailable'); assert.equal(n, 3); n = 0; code = 'permission-denied'; await assert.rejects(s.firestore.getDocs('q'), e => e.code === code); assert.equal(n, 1);
});
test('打包：檢查版只准連讀取和登入的網址；能存資料的正式版仍然只連模擬器', () => {
  const b = fs.readFileSync(path.join(root, 'tools/build-unified.cjs'), 'utf8'), c = /'connect-src ([^']*)'/.exec(b)[1].split(' ');
  assert.deepEqual(c, ['https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/', 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', 'https://identitytoolkit.googleapis.com/v1/accounts:lookup', 'https://securetoken.googleapis.com/v1/token']);
  assert.match(b, /default-src 'none'/); assert.match(b, /projectId: 'demo-bhcs-platform'/); assert(!/AIza/.test(b), '設定從 app.js 讀，不另外抄一份');
});
