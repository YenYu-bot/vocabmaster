// 唯讀的 Firebase 介面：只放行讀取和登入、登出，其餘（存檔、刪除、交易、改密碼、建帳號…）一律在送出前擋下來。
//   用白名單：以後程式多用了別的寫入方法，沒列在這裡就是不能用。
//   第二層在網頁檔的 CSP（tools/build-unified.cjs --check）：瀏覽器只准連讀取和登入的網址，寫入的網址連不出去。
import { AccessError } from '../../features/access.mjs';

export const READ = {
  firestore: ['doc', 'collection', 'query', 'where', 'orderBy', 'limit', 'documentId', 'getDoc', 'getDocs', 'getDocFromServer', 'getDocsFromServer'],
  auth: ['signInWithEmailAndPassword', 'signOut', 'onAuthStateChanged', 'getIdTokenResult'],
};
export const READ_ONLY_MESSAGE = '這是檢查版，只能看，不能存。';
export function readOnlySdk(sdk, blocked = () => {}) {
  const stop = name => { const f = () => { blocked(name); throw new AccessError(READ_ONLY_MESSAGE, { code: 'failed-precondition', reason: 'read-only' }); }; f.credential = f.fromUint8Array = f; return f; };
  const only = (m, names) => new Proxy({}, { get: (_, k) => (typeof k !== 'string' || k === 'then' ? undefined : names.includes(k) ? m[k] : stop(k)), set: () => false });
  return { firestore: only(sdk.firestore, READ.firestore), auth: only(sdk.auth, READ.auth) };
}
