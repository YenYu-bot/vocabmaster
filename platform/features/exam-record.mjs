// 考試紀錄（純函式）。照 bhcs-system 草稿規則 PR #4 的設計：
//   一場考試一份紀錄，文件 ID＝學號_16 碼亂數（開考時產生，存在本機接續狀態，存檔失敗重試用同一個 ID）；
//   只能新增、不能修改（create-only），所以同一個 ID 第二次寫入一律拒絕；
//   完成時間由資料層用「伺服器時間」補上，前端不能自己填。
//   考試不加分，不改 score、sr、daily_progress、quiz_stats、notebook。

export const EXAM_FIELDS = Object.freeze(['studentId', 'classId', 'courseId', 'range', 'total', 'correct', 'wrongIds', 'completedAt']);
export const CLIENT_FIELDS = Object.freeze(EXAM_FIELDS.filter(k => k !== 'completedAt'));
// Mixed-book records preserve the legacy primary courseId for existing readers,
// but include every actually administered source book, in question order.
export const EXAM_COURSE_MAX = 12;
export const examCourseIds = rec => Array.isArray(rec?.courseIds) ? rec.courseIds : [rec?.courseId];
export const examClientFields = rec => Object.hasOwn(rec, 'courseIds') ? [...CLIENT_FIELDS, 'courseIds'] : CLIENT_FIELDS;
export const examCourseLabel = (rec, nameOf) => examCourseIds(rec).map(id => nameOf(id) || id).join('、');
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const EXAM_ID_RE = /^(.+)_([A-Za-z0-9]{16})$/;

// 16 碼亂數：有 crypto 就用 crypto（瀏覽器、Node 都有），測試可以傳 rand。
export function newExamId(studentId, rand) {
  if (!studentId || /[\/]/.test(studentId)) throw new Error('bad studentId');
  let s = '';
  const cr = !rand && globalThis.crypto && globalThis.crypto.getRandomValues ? globalThis.crypto.getRandomValues(new Uint32Array(16)) : null;
  for (let i = 0; i < 16; i++) s += ID_CHARS[(cr ? cr[i] : Math.floor((rand || Math.random)() * 2 ** 32)) % ID_CHARS.length];
  return `${studentId}_${s}`;
}

// 考完要送出的內容（沒有 completedAt，由資料層補）
export function buildExamRecord({ studentId, classId, courseId, range, qs, ans }) {
  const total = qs.length;
  const correct = qs.filter((_, i) => ans[i]?.ok).length;
  const wrongIds = [...new Set(qs.filter((_, i) => !ans[i]?.ok).map(q => q[0]))];
  return { studentId, classId, courseId, range: String(range || '').slice(0, 120), total, correct, wrongIds };
}

const isInt = v => Number.isInteger(v);
// 檢查形狀，和規則 PR 的條件一樣。回傳錯誤訊息，沒問題回傳 ''。
export function examRecordProblem(examId, rec, { withTime = false } = {}) {
  const m = EXAM_ID_RE.exec(String(examId || ''));
  if (!m) return 'exam id must be studentId_ plus 16 letters or digits';
  if (!rec || typeof rec !== 'object') return 'record missing';
  const keys = Object.keys(rec).sort(), want = (withTime ? [...examClientFields(rec), 'completedAt'] : examClientFields(rec)).slice().sort();
  if (keys.join() !== want.join()) return 'fields must be exactly ' + want.join(',');
  if (rec.studentId !== m[1]) return 'exam id must start with the studentId';
  for (const k of ['studentId', 'classId', 'courseId']) if (typeof rec[k] !== 'string' || !rec[k]) return k + ' must be a string';
  if (typeof rec.range !== 'string' || rec.range.length > 120) return 'range must be a string of at most 120 characters';
  if (!isInt(rec.total) || rec.total < 1 || rec.total > 50) return 'total must be 1-50';
  if (Object.hasOwn(rec, 'courseIds')) {
    const cs=rec.courseIds;
    if (!Array.isArray(cs)||cs.length<2||cs.length>EXAM_COURSE_MAX||cs.length>rec.total||cs[0]!==rec.courseId||new Set(cs).size!==cs.length||cs.some(c=>typeof c!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(c))) return 'invalid mixed exam courseIds';
  }
  if (!isInt(rec.correct) || rec.correct < 0 || rec.correct > rec.total) return 'correct must be 0-total';
  if (!Array.isArray(rec.wrongIds) || rec.wrongIds.some(x => typeof x !== 'string' || !x)) return 'wrongIds must be word ids';
  if (new Set(rec.wrongIds).size !== rec.wrongIds.length) return 'wrongIds must be unique';
  if (rec.wrongIds.length > rec.total - rec.correct) return 'too many wrongIds';
  if (withTime && !isInt(rec.completedAt)) return 'completedAt must be server time';
  return '';
}

export class ExamExistsError extends Error {
  constructor(id) { super('exam record already exists: ' + id); this.code = 'already-exists'; }
}
