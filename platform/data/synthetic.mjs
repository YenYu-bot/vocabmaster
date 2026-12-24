// 合成資料層：資料只存在這個瀏覽器的 localStorage，不連網路、不碰 Firebase。
// 每個帳號的學習紀錄分開存（key 帶帳號 ID），寫入次數另外記一份，給測試檢查「只在背完、完成時寫」。
import { ACCOUNTS, CLASSES, CLASS_SETTINGS, COURSES, WORDS, PHONICS_LESSONS, seedUser } from './synthetic-seed.mjs';
import { readJSON, writeJSON, userDocKey, writeLogKey, examsKey, practiceLogKey, skillKey, keysWithPrefix, removeKey, PREFIX } from './store.mjs';
import { examRecordProblem, ExamExistsError, CLIENT_FIELDS, EXAM_ID_RE } from '../features/exam-record.mjs';
import { normalizeLog } from '../features/practice-log.mjs';
import { normalizeProgress } from '../features/phonics-skills.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

export function createSyntheticAdapter({ storage, today, now = () => Date.now() }) {
  if (!storage) throw new Error('synthetic adapter needs storage');
  const account = uid => ACCOUNTS.find(a => a.id === uid) || null;
  const loadUser = uid => {
    if (!account(uid)) throw new Error('no such account: ' + uid);
    let u = readJSON(storage, userDocKey(uid));
    if (!u) { u = seedUser(uid, today()); writeJSON(storage, userDocKey(uid), u); }
    return u;
  };
  const inClass = (uid, classId) => !!account(uid) && account(uid).classes.includes(classId);
  return {
    kind: 'synthetic',
    async listAccounts() { return clone(ACCOUNTS); },
    async getAccount(uid) { const a = account(uid); return a ? clone(a) : null; },
    async getClasses(ids) { return ids.map(i => CLASSES[i]).filter(Boolean).map(clone); },
    async getClassSettings(classId) { return clone(CLASS_SETTINGS[classId] || {}); },
    async getCourses() { return clone(COURSES); },
    async getWords(courseIds) { const s = new Set(courseIds); return clone(WORDS.filter(w => s.has(w.cid))); },
    async getUser(uid) { return clone(loadUser(uid)); },
    async updateUser(uid, patch) {
      const u = loadUser(uid);
      Object.assign(u, clone(patch));
      writeJSON(storage, userDocKey(uid), u);
      const log = readJSON(storage, writeLogKey(uid), []);
      log.push({ at: Date.now(), fields: Object.keys(patch).sort() });
      writeJSON(storage, writeLogKey(uid), log.slice(-50));
    },
    // ── 考試紀錄：只能新增，不能改；同一個 ID 第二次寫入就拒絕（照草稿規則 PR）──
    async saveExamRecord(examId, rec) {
      const problem = examRecordProblem(examId, rec);
      if (problem) throw new Error('exam record refused: ' + problem);
      if (!inClass(rec.studentId, rec.classId)) throw new Error('exam record refused: student is not in this class');
      const course = COURSES.find(c => c.id === rec.courseId);
      if (!course || !course.classIds.includes(rec.classId)) throw new Error('exam record refused: course is not assigned to this class');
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
      const r = readJSON(storage, examsKey(m[1]), {})[examId];
      return r ? clone(r) : null;
    },
    // 學生只看自己的；classId 給了就只看那一班
    async listExamRecords(uid, classId) {
      const all = readJSON(storage, examsKey(uid), {});
      return Object.entries(all).map(([id, r]) => ({ id, ...clone(r) }))
        .filter(r => !classId || r.classId === classId).sort((a, b) => b.completedAt - a.completedAt);
    },
    // ── 錯題紀錄、待訂正：每個帳號、每個班一份 ──
    async getPracticeLog(uid, classId) { return normalizeLog(readJSON(storage, practiceLogKey(uid, classId))); },
    async savePracticeLog(uid, classId, log) {
      if (!inClass(uid, classId)) throw new Error('practice log refused: student is not in this class');
      writeJSON(storage, practiceLogKey(uid, classId), normalizeLog(log));
    },
    // ── 自然拼讀：每一堂另外的內容（換音、陌生字）；拼讀技能進度每個帳號、每個班一份，不在這班就拒絕讀寫 ──
    async getPhonicsLessons() { return clone(PHONICS_LESSONS); },
    async getSkillProgress(uid, classId) {
      if (!inClass(uid, classId)) throw new Error('skill progress refused: student is not in this class');
      return normalizeProgress(readJSON(storage, skillKey(uid, classId)));
    },
    async saveSkillProgress(uid, classId, prog) {
      if (!inClass(uid, classId)) throw new Error('skill progress refused: student is not in this class');
      writeJSON(storage, skillKey(uid, classId), normalizeProgress(prog));
    },
    // 合成資料才有：寫入紀錄、重設
    writeLog(uid) { return readJSON(storage, writeLogKey(uid), []); },
    resetAll() { keysWithPrefix(storage, PREFIX + '.').forEach(k => removeKey(storage, k)); },
  };
}
