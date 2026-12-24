// 本機存檔的 key 都從這裡出，一律帶帳號 ID，換帳號不會讀到別人的東西。
export const PREFIX = 'bhcsPlatform.v1';
export const userDocKey = uid => `${PREFIX}.synthetic.user.${uid}`;
export const writeLogKey = uid => `${PREFIX}.synthetic.writes.${uid}`;
export const examsKey = uid => `${PREFIX}.synthetic.exams.${uid}`;
export const practiceLogKey = (uid, classId) => `${PREFIX}.synthetic.log.${uid}.${classId}`;
export const skillKey = (uid, classId) => `${PREFIX}.synthetic.skills.${uid}.${classId}`;
// 自然拼讀每一站的接續狀態：每個帳號、每個班、每一堂、每個技能一格
export const phonicsRunKey = (uid, classId, n, skill) => `${PREFIX}.phonics.${uid}.${classId}.L${n}.${skill}`;
// 課程練習的接續狀態：每個帳號、每個班，練習、考試、闖關各一格
export const courseRunKey = (uid, classId, slot) => `${PREFIX}.course.${uid}.${classId}.${slot}`;
// 錯題紀錄、訂正還沒存進資料層的變更（每個帳號、每個班一格）：每一筆帶自己的 opId，存好才拿掉，重送只記一次
export const outboxKey = (uid, classId) => `${PREFIX}.outbox.${uid}.${classId}`;
// platform-12：課程練習的選取（哪一課選了哪個字，features/course-picks.mjs），每個帳號、每個班一格，重新整理還在
export const coursePicksKey = (uid, classId) => `${PREFIX}.picks.${uid}.${classId}`;
export const taskKey = (uid, classId, date) => `${PREFIX}.task.${uid}.${classId}.${date}`;
// P2：逾期複習（補複習）這一批的接續狀態（帳號＋班級＋日期；這一批的字和 opId 開始時就固定）
export const overdueKey = (uid, classId, date) => `${PREFIX}.overdue.${uid}.${classId}.${date}`;
// P2：自由測驗、文法的接續狀態（帳號＋班級一格）
export const freeQuizKey = (uid, classId) => `${PREFIX}.quiz.${uid}.${classId}`;
export const grammarRunKey = (uid, classId) => `${PREFIX}.grammar.${uid}.${classId}`;
// 登入的人：整個瀏覽器共用一份（正式版是 Firebase Auth，所有分頁同一個登入）。classId 是最後一次自己選的班（新分頁沒選過就用它）。
export const SESSION_KEY = `${PREFIX}.session`;
// 這個分頁自己選的班（sessionStorage，每個分頁一份，重新整理同一個分頁還在，別的分頁看不到）：每個帳號一格
export const tabClassKey = id => `${PREFIX}.tab.class.${id}`;
export const CUE_KEY = `${PREFIX}.cue`;

export function readJSON(storage, key, fallback = null) {
  try { const v = storage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function writeJSON(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
export function removeKey(storage, key) { try { storage.removeItem(key); } catch {} }

export function keysWithPrefix(storage, prefix) {
  const out = [];
  try { for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(prefix)) out.push(k); } } catch {}
  return out;
}

// 清掉這個帳號前幾天沒做完的任務暫存（照 VocabMaster taskSweep）
export function sweepOldTasks(storage, uid, today, kind = 'task') {
  keysWithPrefix(storage, `${PREFIX}.${kind}.${uid}.`).filter(k => !k.endsWith('.' + today)).forEach(k => removeKey(storage, k));
}
// 第 4 批：合成資料的課程分派（老師、主管改過的 classIds 蓋在 COURSES 上）、老師端課程指派還沒存的草稿（每個老師帳號、每門課一格）
export const courseClassesKey = () => `${PREFIX}.synthetic.courseClasses`;
export const assignDraftKey = (staffId, courseId) => `${PREFIX}.assign.${staffId}.${courseId}`;

// 12 課合成試跑的獨立瀏覽器命名空間，不搬移原試跑紀錄。
export function scopedStorage(storage, prefix) {
  const keys=()=>Array.from({length:storage.length},(_,i)=>storage.key(i)).filter(k=>k?.startsWith(prefix));
  return {
    get length(){return keys().length;}, key:i=>keys()[i]?.slice(prefix.length)??null,
    getItem:k=>storage.getItem(prefix+k), setItem:(k,v)=>storage.setItem(prefix+k,v),
    removeItem:k=>storage.removeItem(prefix+k), eventKey:k=>prefix+k,
    volatile:storage.volatile
  };
}
