// 誰可以讀、可以改什麼（純函式）。資料層每一次讀寫先過這裡，畫面再另外把不能用的東西藏起來。
// 規則照 bhcs-system firestore.rules（vmTeacherCourseOk、vm_exams 的讀取、vmTeacherClassRule）和 VocabMaster app.js（canEditCourse、saveCourseClasses）。
// 注意：這只是新平台資料層自己的檢查。正式版真正的保證是 Firestore 規則（bhcs-system 另開 PR），不是這裡，也不是畫面。

export class AccessError extends Error {
  constructor(message, { code = 'permission-denied', reason = '' } = {}) { super(message); this.name = 'AccessError'; this.code = code; this.reason = reason; }
}
const deny = (msg, reason, code) => { throw new AccessError(msg, { reason, code }); };

export const isStaff = a => !!a && (a.role === 'teacher' || a.role === 'admin');
export const isAdmin = a => !!a && a.role === 'admin' && !!a.isSuper;
export const courseClasses = c => (Array.isArray(c?.classIds) ? c.classIds : c?.classId ? [c.classId] : []);
// 老師負責的班；主管是全部的班
export const staffClassIds = (a, allIds) => (isAdmin(a) ? allIds.slice() : isStaff(a) ? (a.assignedClasses || []).slice() : []);
export const canReadClass = (a, classId) => isAdmin(a) || (isStaff(a) && (a.assignedClasses || []).includes(classId));

export function requireClass(a, classId) {
  if (!isStaff(a)) deny('只有老師和主管能看班級資料', 'not-staff');
  if (!canReadClass(a, classId)) deny('這不是你負責的班', 'other-class');
}

// 學生自己的資料：學生只能讀寫自己的
export function requireSelf(actor, uid) {
  if (!actor) deny('還沒登入', 'signed-out', 'unauthenticated');
  if (actor.role !== 'student' || actor.id !== uid) deny('只能讀寫自己的學習紀錄', 'not-self');
}

// 考試紀錄能不能讀：學生只看自己的；老師只看自己負責班的；主管看全部（照 vm_exams 的 allow get / list）
export function canReadExam(actor, rec) {
  if (!actor || !rec) return false;
  if (isAdmin(actor)) return true;
  if (isStaff(actor)) return (actor.assignedClasses || []).includes(rec.classId);
  return actor.role === 'student' && actor.id === rec.studentId;
}

// 老師能不能改這門課程：至少指派給一個自己的班（照 canEditCourse；未分派或只在別班的課程只有主管能改）
export function canEditCourse(a, course) {
  if (isAdmin(a)) return true;
  if (!isStaff(a)) return false;
  const mine = new Set(a.assignedClasses || []);
  return courseClasses(course).some(c => mine.has(c));
}

// 讀課程的單字：學生只能讀分派給自己班的課程（被單元引用的字跟著那門課程走，不另外放寬）；老師只能讀指派給自己班的課程；主管全部。
//   一個字看不看得到＝分派給這一班的課程裡有沒有一個單元（或課程本身）有它（features/course-words.mjs wordsInCourses）。
export function requireReadCourses(actor, courses) {
  if (!actor) deny('還沒登入', 'signed-out', 'unauthenticated');
  if (isAdmin(actor)) return;
  const mine = new Set(isStaff(actor) ? actor.assignedClasses || [] : actor.classes || []);
  const bad = courses.find(c => !c || !courseClasses(c).some(id => mine.has(id)));
  if (bad !== undefined) deny('這門課程沒有分派給你的班', 'not-assigned');
}

// 改一門課程分派到哪些班。回傳要存的 classIds，不行就丟 AccessError（reason 給畫面顯示）。
//   老師：課程現在要有自己的班；只能勾、取消自己的班，別班的指派原樣保留；至少留一個班（照 saveCourseClasses）。
//   主管：任何班都可以，也可以全部取消（變成未分派）。
export function courseClassChange(actor, course, wanted, knownIds) {
  if (!isStaff(actor)) deny('只有老師和主管能指派課程', 'not-staff');
  if (!course) deny('沒有這門課程', 'no-course', 'not-found');
  const next = [...new Set(Array.isArray(wanted) ? wanted : [])];
  if (next.some(id => !knownIds.includes(id))) deny('有不存在的班級', 'unknown-class', 'invalid-argument');
  if (isAdmin(actor)) return next;
  const before = courseClasses(course), mine = new Set(actor.assignedClasses || []);
  if (!before.length) deny('未分派的課程只有主管能指派', 'admin-only');
  if (!before.some(c => mine.has(c))) deny('這門課程只在別班使用，只有主管能改', 'not-your-course');
  const othersBefore = before.filter(c => !mine.has(c)).sort().join(), othersAfter = next.filter(c => !mine.has(c)).sort().join();
  if (othersBefore !== othersAfter) deny('別班的指派只有主管能改', 'other-class');
  if (!next.length) deny('至少要留一個班。這門課程不用了，請主管處理', 'keep-one', 'failed-precondition');
  return next;
}

// ── P2：帳號管理、課程編輯、文法題庫（照 VocabMaster app.js 的 renderAccountList、canDeleteStudent／canTransferStudent、
//    saveStudentClasses、manageAdminClass、addCourse、canEditCourse、renderAdminGrammar）──
export function requireAdmin(a, what = '這個動作') {
  if (!isAdmin(a)) deny(`${what}只有主管能做`, isStaff(a) ? 'admin-only' : 'not-staff');
}
export function requireStaff(a) { if (!isStaff(a)) deny('只有老師和主管能用', 'not-staff'); }

// 學生的班級：主管任何班；老師只能勾、取消自己負責的班（別班照舊保留，照 canTransferStudent：老師只動自己的班），
//   而且這個學生現在要在老師的某一班（新增的學生除外）。回傳要存的 classes。
export function studentClassChange(actor, before, wanted, knownIds, { isNew = false } = {}) {
  if (!isStaff(actor)) deny('只有老師和主管能改學生的班級', 'not-staff');
  const next = [...new Set(Array.isArray(wanted) ? wanted : [])];
  if (next.some(id => !knownIds.includes(id))) deny('有不存在的班級', 'unknown-class', 'invalid-argument');
  if (isAdmin(actor)) return next;
  const mine = new Set(actor.assignedClasses || []), prev = before || [];
  if (!isNew && !prev.some(c => mine.has(c))) deny('這個學生不在你負責的班', 'other-class');
  if (isNew && !next.length) deny('新增的學生要放在你負責的班', 'keep-one', 'failed-precondition');
  const othersBefore = prev.filter(c => !mine.has(c)).sort().join(), othersAfter = next.filter(c => !mine.has(c)).sort().join();
  if (othersBefore !== othersAfter) deny('別班的名單只有主管能改', 'other-class');
  return next;
}

// 新增課程：老師新增的課程放在自己負責的這一班；主管新增的是「未分派」（之後再指派），照 addCourse
export function newCourseClasses(actor, classId) {
  if (isAdmin(actor)) return [];
  if (!isStaff(actor)) deny('只有老師和主管能新增課程', 'not-staff');
  if (!(actor.assignedClasses || []).includes(classId)) deny('只能在自己負責的班新增課程', 'other-class');
  return [classId];
}
export function requireEditCourse(actor, course) {
  if (!course) deny('沒有這門課程', 'no-course', 'not-found');
  if (!isStaff(actor)) deny('只有老師和主管能編輯課程', 'not-staff');
  if (!canEditCourse(actor, course)) deny(courseClasses(course).length ? '這門課程只在別班使用，只有主管能改' : '未分派的課程只有主管能改', 'not-your-course');
}
