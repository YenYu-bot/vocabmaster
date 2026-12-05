const F = window.__FAKE;
const err = code => Object.assign(new Error(code), { code });
const notify = a => a.listeners.forEach(l => setTimeout(() => l(a.currentUser), 0));
export function getAuth(app) { F.auths[app.name] ??= { name: app.name, currentUser: null, listeners: [] }; return F.auths[app.name]; }
export async function signInWithEmailAndPassword(a, email, pass) {
  const u = F.users[email]; if (!u || u.pass !== pass) throw err('auth/invalid-credential');
  a.currentUser = { uid: u.uid, email }; notify(a); return { user: a.currentUser };
}
export async function createUserWithEmailAndPassword(a, email, pass) {
  if (F.users[email]) throw err('auth/email-already-in-use');
  if (pass.length < 6) throw err('auth/weak-password');
  const uid = 'uid' + (++F.seq); F.users[email] = { uid, pass };
  a.currentUser = { uid, email }; notify(a); return { user: a.currentUser };
}
export async function signOut(a) { a.currentUser = null; notify(a); }
export async function updatePassword(user, p) { if (p.length < 6) throw err('auth/weak-password'); F.users[user.email].pass = p; }
export function onAuthStateChanged(a, cb) { a.listeners.push(cb); setTimeout(() => cb(a.currentUser), 0); }
export const EmailAuthProvider = { credential: (email, pass) => ({ email, pass }) };
export async function reauthenticateWithCredential(user, c) { if (F.users[c.email]?.pass !== c.pass) throw err('auth/wrong-password'); }
