// 資料契約（platform-13）：寫入時才決定的值。純函式寫文件時放這兩個記號，資料層的 store 在寫入那一刻換掉：
//   SERVER_TIME：正式資料層＝Firestore serverTimestamp()（規則用 == request.time 比對，學生改不了時間）；合成資料層＝那一刻的 now()。
//   DELETE_FIELD：update 時拿掉一個欄位（正式資料層＝deleteField()；合成資料層＝刪掉這個鍵）。
// 讀回來的時間一律是毫秒（正式資料層把 Timestamp 轉成毫秒）。記號用一般物件（不是 Symbol），經過 JSON 複製也認得出來。
export const SERVER_TIME = Object.freeze({ __vm: 'serverTime' });
export const DELETE_FIELD = Object.freeze({ __vm: 'deleteField' });
export const isServerTime = v => !!v && typeof v === 'object' && v.__vm === 'serverTime';
export const isDeleteField = v => !!v && typeof v === 'object' && v.__vm === 'deleteField';
// platform-14：INCREMENT(n)：加上 n（正式資料層＝Firestore increment(n)；合成資料層＝原本的值＋n）。確認獎勵時老師讀不到學生的總覽，只能這樣加。
export const INCREMENT = n => Object.freeze({ __vm: 'increment', n });
export const isIncrement = v => !!v && typeof v === 'object' && v.__vm === 'increment';

// 把文件裡的記號換掉（遞迴進 map，不進陣列）：time() 給 SERVER_TIME 的值；del＝DELETE_FIELD 換成什麼（undefined＝拿掉這個鍵）；
//   inc(n, 原本的值)＝INCREMENT 換成什麼（prev＝原本的文件，合成資料層用來算）
export function resolveSentinels(doc, { time, del, inc = (n, old) => (Number(old) || 0) + n, prev = null }) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc;
  const out = {};
  for (const [k, v] of Object.entries(doc)) {
    if (isServerTime(v)) out[k] = time();
    else if (isDeleteField(v)) { if (del !== undefined) out[k] = del; }
    else if (isIncrement(v)) out[k] = inc(v.n, prev ? prev[k] : undefined);
    else if (v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype) out[k] = resolveSentinels(v, { time, del, inc, prev: prev && typeof prev[k] === 'object' ? prev[k] : null });
    else out[k] = v;
  }
  return out;
}
