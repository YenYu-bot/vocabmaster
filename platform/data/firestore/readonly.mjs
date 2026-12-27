// 唯讀的 Firebase 介面：只放行讀取和登入、登出，其餘（存檔、刪除、交易、改密碼、建帳號…）一律在送出前擋下來。
//   用白名單：以後程式多用了別的寫入方法，沒列在這裡就是不能用。
//   第二層在網頁檔的 CSP（tools/build-unified.cjs --check）：瀏覽器只准連讀取和登入的網址，寫入的網址連不出去。
//   讀取一律跟伺服器要：斷線時 getDocs 會拿空的快取當結果，核對時會誤以為「沒有學生」。斷一下先自己再試兩次，還是不行就說連不上。
import { AccessError } from '../../features/access.mjs';

export const READ = {
  firestore: ['doc', 'collection', 'query', 'where', 'orderBy', 'limit', 'documentId', 'getDoc', 'getDocs', 'getDocFromServer', 'getDocsFromServer'],
  auth: ['signInWithEmailAndPassword', 'signOut', 'onAuthStateChanged', 'getIdTokenResult'],
};
export const READ_ONLY_MESSAGE = '這是檢查版，只能看，不能存。';
const SERVER = { getDoc: 'getDocFromServer', getDocs: 'getDocsFromServer' };
const again = (f, wait) => async (...a) => { for (let i = 0; ; i++) try { return await f(...a); } catch (e) { if (e?.code !== 'unavailable' || i >= 2) throw e; await new Promise(r => setTimeout(r, wait * (i + 1))); } };
export function readOnlySdk(sdk, blocked = () => {}, wait = 800) {
  const stop = name => { const f = () => { blocked(name); throw new AccessError(READ_ONLY_MESSAGE, { code: 'failed-precondition', reason: 'read-only' }); }; f.credential = f.fromUint8Array = f; return f; };
  const only = (m, names) => new Proxy({}, { get: (_, k) => (typeof k !== 'string' || k === 'then' ? undefined : names.includes(k) ? m[k] : stop(k)), set: () => false });
  const live = Object.fromEntries(READ.firestore.map(k => [k, SERVER[k] || /^getDoc/.test(k) ? again((...a) => sdk.firestore[SERVER[k] || k](...a), wait) : sdk.firestore[k]]));
  return { firestore: only(live, READ.firestore), auth: only(sdk.auth, READ.auth) };
}
