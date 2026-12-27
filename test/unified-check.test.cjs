// 帳號檢查版的防線（不用模擬器）：唯讀白名單只有讀取和登入；打包設定不會混進教材或模擬器。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
test('唯讀介面：沒列在白名單的一律擋，還會記下被擋的名稱', async () => {
  const { readOnlySdk, READ } = await import('../platform/data/firestore/readonly.mjs'), hit = [], all = n => Object.fromEntries(n.map(k => [k, () => 'real ' + k]));
  const W = { firestore: ['setDoc', 'updateDoc', 'deleteDoc', 'addDoc', 'writeBatch', 'runTransaction', 'onSnapshot', 'deleteField', 'serverTimestamp', '還沒發明的寫法'], auth: ['updatePassword', 'updateEmail', 'updateProfile', 'deleteUser', 'createUserWithEmailAndPassword', 'reauthenticateWithCredential', 'sendPasswordResetEmail', 'confirmPasswordReset', 'setPersistence'] };
  const s = readOnlySdk({ firestore: all([...READ.firestore, ...W.firestore]), auth: all([...READ.auth, ...W.auth]) }, n => hit.push(n));
  for (const m of ['firestore', 'auth']) { for (const k of READ[m]) assert.equal(s[m][k](), 'real ' + k); for (const k of W[m]) assert.throws(() => s[m][k](), e => e.reason === 'read-only' && /只能看，不能存/.test(e.message), k); }
  assert.deepEqual(hit, [...W.firestore, ...W.auth]); assert.throws(() => s.auth.EmailAuthProvider.credential('a', 'b'), e => e.reason === 'read-only'); assert.throws(() => { 'use strict'; s.firestore.getDoc = 1; });
  for (const k of [...READ.firestore, ...READ.auth]) assert(!/^(set|update|delete|add|write|create|run|send|confirm|link|unlink|reauth)/.test(k), k);
});
test('打包：檢查版只准連讀取和登入的網址；能存資料的正式版仍然只連模擬器', () => {
  const b = fs.readFileSync(path.join(root, 'tools/build-unified.cjs'), 'utf8'), c = /'connect-src ([^']*)'/.exec(b)[1].split(' ');
  assert.deepEqual(c, ['https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/', 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', 'https://identitytoolkit.googleapis.com/v1/accounts:lookup', 'https://securetoken.googleapis.com/v1/token']);
  assert.match(b, /default-src 'none'/); assert.match(b, /projectId: 'demo-bhcs-platform'/); assert(!/AIza/.test(b), '設定從 app.js 讀，不另外抄一份');
});
