// 瀏覽器載入 Firebase JS SDK：和 VocabMaster app.js 同一版（10.12.0）、同一種載法（gstatic 的 ES module）。
// 只有明確選用正式資料層時才呼叫；平台預設不 import 這個檔。config 一定要由呼叫的人傳進來（這裡不放正式專案的設定）。
// emulatorHost 給了就連 Firestore／Auth Emulator（測試用）；沒給就要 production: true 才能用。
const V = '10.12.0';
export async function loadBrowserSdk({ config, name = 'bhcs-platform', emulatorHost = '', firestorePort = 8080, authPort = 9099, production = false, secondary = '' } = {}) {
  if (!config || !config.projectId) throw new Error('loadBrowserSdk needs a Firebase config');
  if (!emulatorHost && production !== true) throw new Error('loadBrowserSdk: emulator only unless production: true');
  const base = `https://www.gstatic.com/firebasejs/${V}/`;
  const [appMod, firestore, auth] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-firestore.js'), import(base + 'firebase-auth.js')]);
  const app = appMod.getApps().find(a => a.name === name) || appMod.initializeApp(config, name);
  const db = firestore.getFirestore(app), au = auth.getAuth(app);
  if (emulatorHost) { firestore.connectFirestoreEmulator(db, emulatorHost, firestorePort); auth.connectAuthEmulator(au, `http://${emulatorHost}:${authPort}`, { disableWarnings: true }); }
  // 建帳號、重設密碼要用另一個登入，老師自己才不會被換掉
  let secondaryAuth = null;
  if (secondary) { const n = name + '-' + secondary, a2 = appMod.getApps().find(a => a.name === n) || appMod.initializeApp(config, n); secondaryAuth = auth.getAuth(a2); if (emulatorHost) auth.connectAuthEmulator(secondaryAuth, `http://${emulatorHost}:${authPort}`, { disableWarnings: true }); }
  return { sdk: { firestore, auth }, db, auth: au, secondaryAuth, emulator: !!emulatorHost };
}
