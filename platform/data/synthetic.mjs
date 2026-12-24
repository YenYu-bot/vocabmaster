// 合成資料層：資料只存在這個瀏覽器的 localStorage，不連網路、不碰 Firebase。
// 每個帳號的學習紀錄分開存（key 帶帳號 ID），寫入次數另外記一份，給測試檢查「只在背完、完成時寫」。
// 第 4 批：signIn(帳號) 記下「現在登入的人」（actor），讀寫學生資料時檢查是不是本人（老師、主管走 synthetic-staff.mjs 的班級方法）。
//   strict＝true（平台畫面用）：沒登入就拒絕；strict＝false（單元測試直接測資料層）：沒登入時不檢查。
//   這只是資料層自己的檢查，正式版真正的保證是 Firestore 規則（bhcs-system 另開 PR）。
import { ACCOUNTS, CLASSES, CLASS_SETTINGS, COURSES, WORDS, PHONICS_LESSONS, STAFF, seedUser, seedExams } from './synthetic-seed.mjs';
import { readJSON, writeJSON, userDocKey, writeLogKey, examsKey, practiceLogKey, skillKey, courseClassesKey, keysWithPrefix, removeKey, PREFIX, CUE_KEY } from './store.mjs';
import { requireSelf, canReadExam, canReadClass, isStaff, AccessError } from '../features/access.mjs';
import { staffMethods, allExamRecords } from './synthetic-staff.mjs';
import { examRecordProblem, ExamExistsError, CLIENT_FIELDS, EXAM_ID_RE } from '../features/exam-record.mjs';
import { normalizeLog } from '../features/practice-log.mjs';
import { normalizeProgress } from '../features/phonics-skills.mjs';
import { mergeStudyDone, mergeDailyTask, mergeNotebook, dailyDeltaProblem } from '../features/user-commit.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

export function createSyntheticAdapter({ storage, today, now = () => Date.now(), strict = false, win = null }) {
  if (!storage) throw new Error('synthetic adapter needs storage');
  const account = uid => ACCOUNTS.find(a => a.id === uid) || null;
  let actor = null;
  const getActor = () => actor;
  // 學生本人的資料（strict 時沒登入也拒絕）
  const self = uid => { if (actor || strict) requireSelf(actor, uid); };
  // 課程：老師、主管改過的分派蓋在 COURSES 上
  const courses = () => { const over = readJSON(storage, courseClassesKey(), {}); return COURSES.map(c => ({ ...clone(c), ...(over[c.id] ? { classIds: over[c.id].slice() } : {}) })); };
  const loadUser = uid => {
    if (!account(uid)) throw new Error('no such account: ' + uid);
    let u = readJSON(storage, userDocKey(uid));
    if (!u) { u = seedUser(uid, today()); writeJSON(storage, userDocKey(uid), u); }
    return u;
  };
  const inClass = (uid, classId) => !!account(uid) && account(uid).classes.includes(classId);
  // 學習紀錄的寫入一律「讀最新的 → 算 → 寫回」在同一個同步步驟裡做完（中間沒有 await），同一個瀏覽器的兩個分頁不會交錯。
  // 寫不進去（例如儲存空間滿了）要丟錯，不能假裝存好。
  const writeUser = (uid, u, fields) => {
    if (!writeJSON(storage, userDocKey(uid), u)) throw Object.assign(new Error('synthetic storage write failed'), { code: 'unavailable' });
    const log = readJSON(storage, writeLogKey(uid), []);
    log.push({ at: Date.now(), fields: fields.slice().sort() });
    writeJSON(storage, writeLogKey(uid), log.slice(-50));
  };
  const commitUser = (uid, merge) => {
    const latest = loadUser(uid);
    const r = merge(latest);
    if (!r.applied) return { ...r, user: clone(latest) };
    const next = { ...latest, ...clone(r.patch) };
    writeUser(uid, next, Object.keys(r.patch));
    return { ...r, user: clone(next) };
  };
  const notInClass = what => new AccessError(what + ' refused: student is not in this class', { reason: 'other-class' });
  const exams = () => allExamRecords(storage, seedExams, now());
  const visibleExam = r => !(actor || strict) || canReadExam(actor, r);
  return {
    kind: 'synthetic',
    // ── 登入（合成資料沒有密碼）：學生或老師、主管 ──
    signIn(id) { const a = account(id) ? { ...clone(account(id)), role: 'student' } : STAFF.find(s => s.id === id) ? clone(STAFF.find(s => s.id === id)) : null; actor = a; return a ? clone(a) : null; },
    signOut() { actor = null; },
    whoami() { return actor ? clone(actor) : null; },
    ...staffMethods({ storage, now, getActor, loadUser: uid => loadUser(uid), courses, allExams: exams }),
    async listAccounts() { return clone(ACCOUNTS); },
    async getAccount(uid) { const a = account(uid); return a ? clone(a) : null; },
    async getClasses(ids) { return ids.map(i => CLASSES[i]).filter(Boolean).map(clone); },
    async getClassSettings(classId) { return clone(CLASS_SETTINGS[classId] || {}); },
    async getCourses() { return courses(); },
    async getWords(courseIds) { const s = new Set(courseIds); return clone(WORDS.filter(w => s.has(w.cid))); },
    async getUser(uid) { self(uid); return clone(loadUser(uid)); },
    // 照 Firestore updateDoc：頂層欄位整個換掉。畫面不再用它寫學習紀錄（會用舊快照蓋掉別的分頁），改用下面的 commit*。
    async updateUser(uid, patch) {
      self(uid);
      const u = loadUser(uid);
      Object.assign(u, clone(patch));
      writeUser(uid, u, Object.keys(patch));
    },
    // 別的分頁寫了這個學生的學習紀錄就通知（瀏覽器的 storage 事件；正式版用 onSnapshot 聽自己那一份）。回傳取消的函式。
    watchUser(uid, cb) {
      if (!win || !win.addEventListener) return () => {};
      const k = userDocKey(uid), h = e => { if (e.key === k && e.newValue) { try { cb(JSON.parse(e.newValue)); } catch {} } };
      win.addEventListener('storage', h);
      return () => win.removeEventListener('storage', h);
    },
    // ── 原子提交（features/user-commit.mjs）：回傳 {applied, user＝寫完後最新的整份, ...} ──
    async commitStudyDone(uid, { classId, key, wordIds, forgot }) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('daily task');
      if (typeof key !== 'string' || !key.startsWith(classId + '_')) throw new Error('daily task refused: bad key');
      return commitUser(uid, u => mergeStudyDone(u, { key, wordIds, forgot }));
    },
    async commitDailyTask(uid, delta) {
      self(uid);
      const problem = dailyDeltaProblem(delta);
      if (problem) throw new Error('daily task refused: ' + problem);
      if (!inClass(uid, delta.classId)) throw notInClass('daily task');
      return commitUser(uid, u => mergeDailyTask(u, delta));
    },
    async commitNotebook(uid, { add = [], remove = [] }) {
      self(uid);
      return commitUser(uid, u => mergeNotebook(u, { add, remove }));
    },
    // ── 考試紀錄：只能新增，不能改；同一個 ID 第二次寫入就拒絕（照草稿規則 PR）──
    async saveExamRecord(examId, rec) {
      const problem = examRecordProblem(examId, rec);
      if (problem) throw new Error('exam record refused: ' + problem);
      self(rec.studentId);
      if (!inClass(rec.studentId, rec.classId)) throw notInClass('exam record');
      const course = courses().find(c => c.id === rec.courseId);
      if (!course || !course.classIds.includes(rec.classId)) throw new AccessError('exam record refused: course is not assigned to this class', { reason: 'course-class' });
      exams();   // 種子紀錄先放進去
      const all = readJSON(storage, examsKey(rec.studentId), {});
      if (all[examId]) throw new ExamExistsError(examId);
      const doc = Object.fromEntries(CLIENT_FIELDS.map(k => [k, clone(rec[k])]));
      doc.completedAt = now();   // 正式版是 serverTimestamp()
      all[examId] = doc;
      writeJSON(storage, examsKey(rec.studentId), all);
      return clone(doc);
    },
    async getExamRecord(examId) {
      const m = EXAM_ID_RE.exec(String(examId || '')); if (!m) return null;
      const r = exams().find(x => x.id === examId);
      if (r && !visibleExam(r)) throw new AccessError('exam record refused: not yours', { reason: 'not-self' });
      if (!r) return null;
      const { id, ...doc } = r; return doc;
    },
    // 學生只看自己的（看別人的就拒絕）；classId 給了就只看那一班。老師、主管用 listClassExamRecords。
    async listExamRecords(uid, classId) {
      self(uid);
      return exams().filter(r => r.studentId === uid && (!classId || r.classId === classId)).sort((a, b) => b.completedAt - a.completedAt);
    },
    // ── 錯題紀錄、待訂正：每個帳號、每個班一份 ──
    async getPracticeLog(uid, classId) { self(uid); return normalizeLog(readJSON(storage, practiceLogKey(uid, classId))); },
    async savePracticeLog(uid, classId, log) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('practice log');
      writeJSON(storage, practiceLogKey(uid, classId), normalizeLog(log));
    },
    // ── 自然拼讀：每一堂另外的內容（換音、陌生字）；拼讀技能進度每個帳號、每個班一份，不在這班就拒絕讀寫 ──
    async getPhonicsLessons() { return clone(PHONICS_LESSONS); },
    async getSkillProgress(uid, classId) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('skill progress');
      return normalizeProgress(readJSON(storage, skillKey(uid, classId)));
    },
    async saveSkillProgress(uid, classId, prog) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('skill progress');
      writeJSON(storage, skillKey(uid, classId), normalizeProgress(prog));
    },
    // ── 老師朗讀（練習用）：學生送這一題要唸的字，只有這班的老師、主管讀得到。考試不送（views/course-run.mjs）。──
    //   合成版放在這台瀏覽器的共用儲存，學生自己也讀得到，所以絕不能放考試的字。正式版還沒有安全的跨裝置做法（vocabmaster.mjs 是空殼）。
    async postReadAloudCue(classId, word) {
      const me = actor;
      if (!me || me.role !== 'student') throw new AccessError('read-aloud refused: only a student posts the word', { reason: 'not-self' });
      if (!inClass(me.id, classId)) throw notInClass('read-aloud');
      writeJSON(storage, CUE_KEY, { word: String(word || '').slice(0, 60), classId, studentId: me.id, at: now() });
    },
    clearReadAloudCue() {
      const c = readJSON(storage, CUE_KEY);
      if (c && (!actor || actor.role !== 'student' || c.studentId === actor.id || !c.studentId)) removeKey(storage, CUE_KEY);
    },
    async readAloudCue() {
      if (!isStaff(actor)) throw new AccessError('read-aloud refused: teacher or admin only', { reason: 'not-staff' });
      const c = readJSON(storage, CUE_KEY);
      if (!c || !c.word) return null;
      if (!canReadClass(actor, c.classId)) throw new AccessError('read-aloud refused: not your class', { reason: 'other-class' });
      return { word: c.word, classId: c.classId, at: c.at };
    },
    // 合成資料才有：寫入紀錄、重設
    writeLog(uid) { return readJSON(storage, writeLogKey(uid), []); },
    resetAll() { keysWithPrefix(storage, PREFIX + '.').forEach(k => removeKey(storage, k)); },
  };
}
