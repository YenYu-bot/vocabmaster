import {grammarRevision,staleGrammar} from '../features/grammar-authoring.mjs';
import {materialForClass,materialDigest,materialError} from '../features/daily-material.mjs';
import {taskMaterial} from '../features/contract/task-material.mjs';
// 合成資料層：資料只存在這個瀏覽器的 localStorage，不連網路、不碰 Firebase。
// 每個帳號的學習紀錄分開存（key 帶帳號 ID），寫入次數另外記一份，給測試檢查「只在背完、完成時寫」。
// 第 4 批：signIn(帳號) 記下「現在登入的人」（actor），讀寫學生資料時檢查是不是本人（老師、主管走 synthetic-staff.mjs 的班級方法）。
//   strict＝true（平台畫面用）：沒登入就拒絕；strict＝false（單元測試直接測資料層）：沒登入時不檢查。
//   這只是資料層自己的檢查，正式版真正的保證是 Firestore 規則（bhcs-system 另開 PR）。
import { SECONDARY_PILOT_CLASSES, SECONDARY_PILOT_SETTINGS, SECONDARY_PILOT_ACCOUNTS, SECONDARY_PILOT_STAFF, SECONDARY_PILOT_COURSES, SECONDARY_PILOT_WORDS } from './secondary-pilot-seed.mjs';
import { fastPhonicsPilotCourse } from './fast-phonics-pilot.mjs';
import { buildFastPhonicsFullPilot } from './fast-phonics-full-pilot.mjs';
import { ACCOUNTS, CLASSES, CLASS_SETTINGS, COURSES, WORDS, PHONICS_LESSONS, STAFF, seedUser, seedExams } from './synthetic-seed.mjs';
import { readJSON, writeJSON, userDocKey, writeLogKey, examsKey, practiceLogKey, skillKey, courseClassesKey, keysWithPrefix, removeKey, PREFIX, CUE_KEY } from './store.mjs';
import { requireSelf, canReadExam, canReadClass, isStaff, AccessError, requireReadCourses } from '../features/access.mjs';
import { wordsInCourses, borrowedWords, courseWordIds } from '../features/course-words.mjs';
import { staffMethods, allExamRecords } from './synthetic-staff.mjs';
import { createClassCourseOrder } from './synthetic-course-order.mjs';
import { classSettingsMethods } from './synthetic-class-settings.mjs';
import { createContent } from './synthetic-content.mjs';
import { examRecordProblem, ExamExistsError, examClientFields, examCourseIds, EXAM_ID_RE } from '../features/exam-record.mjs';
import { normalizeLog, mergePracticeLog, practiceOpProblem } from '../features/practice-log.mjs';
import { normalizeProgress, mergeSkillRun, skillDeltaProblem } from '../features/phonics-skills.mjs';
import { mergeStudyDone, mergeDailyTask, mergeNotebook, dailyDeltaProblem } from '../features/user-commit.mjs';
import { fullPilotPracticeEvidence } from '../features/full-pilot-rewards.mjs';
import { validPilotUnit } from '../features/full-pilot-ui.mjs';
import { contractMethods } from './contract-methods.mjs';
import { phonicsTeacherAssessmentMethods } from './phonics-teacher-assessments.mjs';
import { unitPracticeEvidence } from '../features/unit-practice-rewards.mjs';
import { unitTaskProblems } from '../features/unit-task-activities.mjs';
import { isUnitLessonId } from '../features/contract/lesson-identity.mjs';
import { scopePool } from '../features/contract/tasks.mjs';
import { courseUnits } from '../features/course-select.mjs';
import { syntheticStore, collectionKey } from './synthetic-collections.mjs';
import { mergeOverdueReview, overdueDeltaProblem, mergeQuizAnswer, quizOpProblem, mergeGrammarSet, grammarOpProblem } from '../features/points.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

export function createSyntheticAdapter({ storage, today, now = () => Date.now(), strict = false, win = null, pilotFastPhonics = false, pilotSecondary = false, pilotIntegrated = false }) {
  if (!storage) throw new Error('synthetic adapter needs storage');
  let actor = null;
  const getActor = () => actor;
  // P2：帳號、課程、單字、文法題庫可以被老師、主管改（synthetic-content.mjs），改過的蓋在種子資料上
  const secondary = pilotSecondary===true;
  const integrated = pilotIntegrated===true;
  const fullPilot = integrated || (!secondary && pilotFastPhonics === 'full') ? buildFastPhonicsFullPilot(WORDS) : null;
  const classes=integrated?{...CLASSES,...SECONDARY_PILOT_CLASSES}:secondary?{'demo-C':CLASSES['demo-C'],...SECONDARY_PILOT_CLASSES}:CLASSES;
  const classSettings=integrated?{...CLASS_SETTINGS,...SECONDARY_PILOT_SETTINGS}:secondary?{'demo-C':CLASS_SETTINGS['demo-C'],...SECONDARY_PILOT_SETTINGS}:CLASS_SETTINGS;
  const seedCourses=integrated?[...COURSES.filter(c=>c.id!=='cX'),...SECONDARY_PILOT_COURSES]:secondary?SECONDARY_PILOT_COURSES:COURSES;
  const content = createContent({ storage, now, getActor, ...(fullPilot ? {seedWords:[...WORDS,...fullPilot.newWords]} : {}),
    ...(secondary ? {seedWords:SECONDARY_PILOT_WORDS,seedAccounts:SECONDARY_PILOT_ACCOUNTS,seedStaff:[...SECONDARY_PILOT_STAFF,...STAFF.filter(s=>s.isSuper)],seedClasses:classes}: {}),
    ...(integrated?{seedWords:[...WORDS,...fullPilot.newWords,...SECONDARY_PILOT_WORDS],seedAccounts:[...ACCOUNTS,...SECONDARY_PILOT_ACCOUNTS],seedStaff:[...STAFF,...SECONDARY_PILOT_STAFF],seedClasses:classes}: {}) });
  const account = uid => content.account(uid);
  // 學生本人的資料（strict 時沒登入也拒絕）
  const self = uid => { if (actor || strict) requireSelf(actor, uid); };
  // 課程：老師、主管改過的分派蓋在 COURSES 上
  const baseCourses = () => { const over = readJSON(storage, courseClassesKey(), {}); return content.mergeCourses([...seedCourses.map(clone), ...(fullPilot ? [integrated?{...fullPilot.course,classIds:['demo-A','demo-B']}:fullPilot.course] : !secondary && pilotFastPhonics === true ? [fastPhonicsPilotCourse()] : [])]).map(c => ({ ...clone(c), ...(over[c.id] ? { classIds: over[c.id].slice() } : {}) })); };
  const courseOrder=createClassCourseOrder({storage,today,classes,baseCourses,getActor,staffList:content.staffList});
  const courses=courseOrder.courses;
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
  async function commitMaterial(uid,d,merge){
    if(!d.materialStamp)return commitUser(uid,merge);
    if(!merge(loadUser(uid)).applied)return commitUser(uid,merge);
    const payload=materialForClass(courses(),content.words(),d);
    if(await materialDigest(payload)!==d.materialStamp)throw materialError();
    self(uid);
    if(materialForClass(courses(),content.words(),d)!==payload)throw materialError();
    const r=merge(loadUser(uid));
    for(const id of r.completedNow||[]){const c=courses().find(x=>x.id===id);const want=d.courseWords?.find(x=>x.id===id)?.wordIds||[];if(!c||JSON.stringify(courseWordIds(c,content.words()).sort())!==JSON.stringify([...want].sort()))throw materialError();}
    return commitUser(uid,merge);
  }
  // 錯題紀錄、拼讀技能也一樣：讀最新的 → 併進這一次的變更 → 寫回，在同一個同步步驟裡做完；寫不進去就丟錯
  const failed = () => Object.assign(new Error('synthetic storage write failed'), { code: 'unavailable' });
  const put = (key, value) => { if (!writeJSON(storage, key, value)) throw failed(); };
  const commitDoc = (key, normalize, merge, field) => {
    const r = merge(normalize(readJSON(storage, key)));
    if (r.applied) put(key, r[field]);
    return r;
  };
  const notInClass = what => new AccessError(what + ' refused: student is not in this class', { reason: 'other-class' });
  const exams = () => allExamRecords(storage, seedExams, now(), content.accounts());
  const visibleExam = r => !(actor || strict) || canReadExam(actor, r);
  // 資料契約：老師任務、每課獎勵（vm_tasks…、vm_reward_…）；確認的獎勵只寫 vm_reward_totals，學習紀錄（score、point_ops）不動
  // platform-14：wordPool＝範圍的題庫（實例建立時凍結這一天的字）；legacyScore＝舊積分（總點數＝舊積分＋已確認獎勵）
  const cstore = syntheticStore({ storage, now });
  const contract = contractMethods({ store: cstore,
    getActor, now, classStudents: async classId => content.accounts().filter(a => (a.classes || []).includes(classId)).map(a => ({ id: a.id, name: a.name })),
    materialReader:async(t,scope,classId)=>{
      const take=()=>{const course=courses().find(x=>x.id===scope.courseId&&x.classIds.includes(classId));return {course:course||null,words:course?wordsInCourses([course],content.words()):[]};};
      const m=t.watch?t.watch(take):take();return taskMaterial(scope,m.course,m.words);
    },
    wordPool: async (scope, classId) => {
      const c = courses().find(x => x.id === scope.courseId);
      if (!c || !c.classIds.includes(classId)) return [];
      const words = wordsInCourses([c], content.words());
      return scopePool(scope, c, words, courseUnits);
    },
    ...((secondary||integrated)?{taskValidator:(task,pool)=>{
      if(!task.audience.includes('*')&&task.audience.some(id=>!inClass(id,task.classId)))return ['有學生不在這個班'];
      if(integrated&&task.scope.courseId==='fp-pilot'){
        if(!['demo-A','demo-B'].includes(task.classId))return ['這個班不使用 Fast Phonics 試跑'];
        return []; // 原 Fast Phonics 契約與固定字表檢核照舊
      }
      if(!isUnitLessonId(task.lessonId))return ['請選本課的正確識別碼'];
      const c=courses().find(x=>x.id===task.scope.courseId);
      return unitTaskProblems(task,pool,wordsInCourses([c],content.words()));
    }}:{}),
    ...((secondary||fullPilot)?{practiceValidator:attempt=>{
      const fp=attempt.courseId==='fp-pilot'||/^FP(?:[1-9]|1[0-2])$/.test(attempt.lessonId||'');
      if(fullPilot&&fp){
        const course=courses().find(c=>c.id==='fp-pilot'&&c.classIds.includes(attempt.classId));
        const unit=course?.units?.find(u=>u.id===attempt.lessonId);
        return !!course&&validPilotUnit(unit,content.words())&&fullPilotPracticeEvidence(attempt,{studentId:attempt.studentId,classId:attempt.classId,courseId:course.id,unit});
      }
      if(secondary||integrated){
        const course=courses().find(c=>c.id===attempt.courseId&&c.classIds.includes(attempt.classId));
        if(!course||!inClass(attempt.studentId,attempt.classId))return false;
        const words=wordsInCourses([course],content.words()),unit=courseUnits(course,words).find(u=>u.id===attempt.unitIds?.[0]);
        return unitPracticeEvidence(attempt,{studentId:attempt.studentId,classId:attempt.classId,courseId:course.id,unit,words});
      }
      return true;
    }}:{}),
    legacyScore: async uid => loadUser(uid).score || 0 });
  const settingsApi=classSettingsMethods({storage,today,seed:classSettings,classes,getActor,staffList:content.staffList});
  return {
    kind: 'synthetic',
    // ── 登入（合成資料沒有密碼）：學生或老師、主管 ──
    signIn(id) { const st = content.staffList().find(s => s.id === id); const a = account(id) ? { ...clone(account(id)), role: 'student' } : st ? clone(st) : null; actor = a; return a ? clone(a) : null; },
    signOut() { actor = null; },
    whoami() { return actor ? clone(actor) : null; },
    ...staffMethods({ storage, now, getActor, classes, loadUser: uid => loadUser(uid), rewardTotalOf: uid => (readJSON(storage, collectionKey('vm_reward_totals'), {}) || {})[uid]?.total || 0, courses, allExams: exams, accounts: content.accounts, staffList: content.staffList, content, wordsOf: async ids => { const k = new Set(ids); return wordsInCourses(courses().filter(c => k.has(c.id)), content.words()); } }),
    ...content.methods(courses),
    ...courseOrder.methods,
    ...contract,
    ...phonicsTeacherAssessmentMethods({store:cstore,getActor,courses,accounts:content.accounts,words:content.words}),
    async listAccounts() { return clone(content.accounts()); },
    async getAccount(uid) { const a = account(uid); return a ? clone(a) : null; },
    async getClasses(ids) { return ids.map(i => classes[i]).filter(Boolean).map(clone); },
    ...settingsApi,
    async getClassSettings(id){const base=await settingsApi.getClassSettings(id),order=courseOrder.record(id);return order?{...base,platformOrder:order}:base;},
    async getCourses() { return courses(); },
    // 這些課程看得到的字：家在這些課程，或被這些課程的單元引用（一個字一筆）。登入的人只能讀分派給自己班的課程（strict 時沒登入也拒絕）。
    // platform-13：和正式資料層一樣，只拿這些課程的「家」的字（w_）加上它們的單元借來的字（r_，features/course-words.mjs borrowedWords），
    //   不會因為單元借了別門課程的一個字，就拿到那門課程全部的字。
    staleBorrowed() { return []; },   // 合成資料層每次現算借字，不會過期
    async getWords(courseIds) {
      const s = new Set(courseIds), list = courses().filter(c => s.has(c.id));
      if (actor || strict) requireReadCourses(actor, [...s].map(id => list.find(c => c.id === id) || null));
      const all = content.words(), got = new Map(all.filter(w => s.has(w.cid)).map(w => [w.id, w]));
      list.forEach(c => Object.entries(borrowedWords(c, all)).forEach(([id, w]) => { if (!got.has(id)) got.set(id, w); }));
      return clone(wordsInCourses(list, all.filter(w => got.has(w.id))));   // 順序照字庫（和以前一樣）
    },
    // 正式資料層要把借字寫成 vm_bundles/r_{課程}；合成資料層每次讀都現算（getWords），這裡只回報每門課程借了幾個字
    async publishBorrowedWords(courseIds) {
      if (actor || strict) { if (!isStaff(actor)) throw new AccessError('只有老師和主管能發布教材', { reason: 'not-staff' }); }
      const all = content.words(), s = new Set(courseIds);
      return Object.fromEntries(courses().filter(c => s.has(c.id)).map(c => [c.id, Object.keys(borrowedWords(c, all)).length]));
    },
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
      const k = storage.eventKey?.(userDocKey(uid)) || userDocKey(uid), h = e => { if (e.key === k && e.newValue) { try { cb(JSON.parse(e.newValue)); } catch {} } };
      win.addEventListener('storage', h);
      return () => win.removeEventListener('storage', h);
    },
    // ── 原子提交（features/user-commit.mjs）：回傳 {applied, user＝寫完後最新的整份, ...} ──
    async commitStudyDone(uid, d) {
      const {classId,key}=d;
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('daily task');
      if (typeof key !== 'string' || !key.startsWith(classId + '_')) throw new Error('daily task refused: bad key');
      return commitMaterial(uid,d,u=>mergeStudyDone(u,d));
    },
    async commitDailyTask(uid, delta) {
      self(uid);
      const problem = dailyDeltaProblem(delta);
      if (problem) throw new Error('daily task refused: ' + problem);
      if (!inClass(uid, delta.classId)) throw notInClass('daily task');
      return commitMaterial(uid,delta,u=>mergeDailyTask(u,delta));
    },
    async commitNotebook(uid, { add = [], remove = [] }) {
      self(uid);
      return commitUser(uid, u => mergeNotebook(u, { add, remove }));
    },
    // ── P2：逾期複習、自由測驗、文法（照 VocabMaster 原本的加分規則，features/points.mjs）：一樣是提交那一刻讀最新的再合併，帶 opId，重送只加一次 ──
    async commitOverdueReview(uid, delta) {
      self(uid);
      const problem = overdueDeltaProblem(delta);
      if (problem) throw new Error('overdue review refused: ' + problem);
      if (!inClass(uid, delta.classId)) throw notInClass('overdue review');
      return commitMaterial(uid,delta,u=>mergeOverdueReview(u,delta,now()));
    },
    async commitQuizAnswer(uid, op) {
      self(uid);
      const problem = quizOpProblem(op);
      if (problem) throw new Error('free quiz refused: ' + problem);
      if (!inClass(uid, op.classId)) throw notInClass('free quiz');
      return commitUser(uid, u => mergeQuizAnswer(u, op, now()));
    },
    async commitGrammarSet(uid, op) {
      self(uid);
      const problem = grammarOpProblem(op);
      if (problem) throw new Error('grammar refused: ' + problem);
      if (!inClass(uid, op.classId)) throw notInClass('grammar');
      const merge=u=>mergeGrammarSet(u,op,now());
      if(!merge(loadUser(uid)).applied)return commitUser(uid,merge);
      const s=content.grammarSets().find(s=>s.id===op.setId),n=content.grammarQuestions().filter(q=>q.setId===op.setId).length;
      if(!s||!n||op.total>n||(op.grammarRevision!==undefined&&grammarRevision(s)!==op.grammarRevision))throw staleGrammar();
      return commitUser(uid,merge);
    },
    // ── 考試紀錄：只能新增，不能改；同一個 ID 第二次寫入就拒絕（照草稿規則 PR）──
    async saveExamRecord(examId, rec) {
      const problem = examRecordProblem(examId, rec);
      if (problem) throw new Error('exam record refused: ' + problem);
      self(rec.studentId);
      if (!inClass(rec.studentId, rec.classId)) throw notInClass('exam record');
      const allCourses = courses();
      if (examCourseIds(rec).some(id => !allCourses.some(c => c.id === id && c.classIds.includes(rec.classId)))) throw new AccessError('exam record refused: course is not assigned to this class', { reason: 'course-class' });
      exams();   // 種子紀錄先放進去
      const all = readJSON(storage, examsKey(rec.studentId), {});
      if (all[examId]) throw new ExamExistsError(examId);
      const doc = Object.fromEntries(examClientFields(rec).map(k => [k, clone(rec[k])]));
      doc.completedAt = now();   // 正式版是 serverTimestamp()
      all[examId] = doc;
      put(examsKey(rec.studentId), all);   // 寫不進去要讓畫面知道（畫面會顯示「再存一次」，同一個考試 ID）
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
    // 整份寫入：只給測試放種子資料用。畫面不用（會蓋掉別的分頁剛記的錯字），一律用 commitPracticeLog。
    async savePracticeLog(uid, classId, log) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('practice log');
      put(practiceLogKey(uid, classId), normalizeLog(log));
    },
    // 原子提交：op＝{opId, add?:{ids,from,at,courseId,pend}, fixed?:[單字ID]}；同一個 opId 第二次就不動（applied＝false）
    async commitPracticeLog(uid, classId, op) {
      self(uid);
      const problem = practiceOpProblem(op);
      if (problem) throw new Error('practice log refused: ' + problem);
      if (!inClass(uid, classId)) throw notInClass('practice log');
      const r = commitDoc(practiceLogKey(uid, classId), normalizeLog, l => mergePracticeLog(l, op), 'log');
      return { applied: r.applied, log: clone(r.log) };
    },
    // ── 自然拼讀：每一堂另外的內容（換音、陌生字）；拼讀技能進度每個帳號、每個班一份，不在這班就拒絕讀寫 ──
    async getPhonicsLessons() { return clone(PHONICS_LESSONS); },
    async getSkillProgress(uid, classId) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('skill progress');
      return normalizeProgress(readJSON(storage, skillKey(uid, classId)));
    },
    // 整份寫入：只給測試放種子資料用。畫面一律用 commitSkillRun。
    async saveSkillProgress(uid, classId, prog) {
      self(uid);
      if (!inClass(uid, classId)) throw notInClass('skill progress');
      put(skillKey(uid, classId), normalizeProgress(prog));
    },
    // 原子提交：delta＝runDelta(這一輪)；同一輪（runId）第二次就不動；第一次的結果只記一次（features/phonics-skills.mjs）
    async commitSkillRun(uid, classId, delta) {
      self(uid);
      const problem = skillDeltaProblem(delta);
      if (problem) throw new Error('skill progress refused: ' + problem);
      if (!inClass(uid, classId)) throw notInClass('skill progress');
      const r = commitDoc(skillKey(uid, classId), normalizeProgress, p => mergeSkillRun(p, delta), 'progress');
      return { applied: r.applied, progress: clone(r.progress) };
    },
    // ── 老師朗讀（練習用）：學生送這一題要唸的字，只有這班的老師、主管讀得到。考試不送（views/course-run.mjs）。──
    //   合成版放在這台瀏覽器的共用儲存，學生自己也讀得到，所以絕不能放考試的字。正式版還沒有安全的跨裝置做法（vocabmaster.mjs 是空殼）。
    async postReadAloudCue(classId, word) {
      const me = actor;
      if (!me || me.role !== 'student') throw new AccessError('read-aloud refused: only a student posts the word', { reason: 'not-self' });
      if (!inClass(me.id, classId)) throw notInClass('read-aloud');
      put(CUE_KEY, { word: String(word || '').slice(0, 60), classId, studentId: me.id, at: now() });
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
