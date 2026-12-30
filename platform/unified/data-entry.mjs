// 三站整合樣板的資料層入口：任務、進度、訂正全部走 VocabMaster 的資料契約（contract-methods），不另寫一套規則。
// 這裡接的是合成儲存（只存在這個瀏覽器）。正式版改接 data/firestore/contract.mjs，畫面不用改。
import { contractMethods } from '../data/contract-methods.mjs';
import { syntheticStore } from '../data/synthetic-collections.mjs';
import { isStaff, isAdmin, canReadClass, requireClass, AccessError } from '../features/access.mjs';
import { mergeWordSkills, mergeReview, dueWords, toGrad, skillOpProblem, wordSkillsId, level, weakSkills, SKILLS } from '../features/contract/word-skills.mjs';
import { rewardMethods, quizValidator, CONDS, MAX_POINTS } from './rewards.mjs';
import { gradeBooks } from './grade-books.mjs';
import { createManage, toBooks, parseWordLines, wordProblem, cellsToRows, readWordFile, readTextFile } from './manage.mjs';
import { grammarMethods, parseGrammar, pickGrammar, topicSetId, GRAMMAR } from './grammar.mjs';
import * as GT from './gtopics.mjs';
import { logMethods } from './practice-log.mjs';
import { toCsv, detailRows, summaryRows } from './export.mjs';
import { groupOf, partId, planParts, perDay, busiest, assignParts, MAX_LESSONS, MAX_DAY_WORDS } from './assign-plan.mjs';
import { QUIZ } from '../features/contract/lesson-quiz.mjs';
import { hasHomophone, sameSound } from '../features/homophones.mjs';
import { newExamId, examRecordProblem } from '../features/exam-record.mjs';
import { SERVER_TIME } from '../features/contract/server-time.mjs';
import { LEVEL_PLANS } from '../../modules/daily-task.js';
import { twDate, addDays, newTaskId, dailyWords, dayIndex, runEditable, taskProblems } from '../features/contract/tasks.mjs';

// 一位學生的複習狀況：畢業幾個、複習中幾個、哪些字一直學不會
const reviewOf = d => { const r = Object.entries(d.sr || {}); return { grad: r.filter(([, x]) => x.grad).length, going: r.filter(([, x]) => !x.grad && !x.stuck).length, stuck: r.filter(([, x]) => x.stuck).map(([w]) => w) }; };
// 一次派的主教材和額外練習是兩項任務：編號 t＋16 碼、x＋同樣 16 碼，成績分開算，契約不用改
export const taskRole = id => (String(id)[0] === 'x' ? 'extra' : 'main');
export const pairId = (id, role) => (role === 'extra' ? 'x' : 't') + String(id).slice(1);
export { qrSvg } from './qr.mjs';
export { BATCH, batchSize, nextBatch } from './batch.mjs';
export { tally, rateOf, practiceByLesson, classByLesson, EXAM_PASS, EXAM_MAX, WHOLE, PART, examNeed, wrongMax, examMark, examFull, examPass, VOID, voided } from './practice-view.mjs';
export { LOG_KINDS, logRecord } from './practice-log.mjs';
export { groupOf, partId, planParts, perDay, busiest, assignParts, MAX_LESSONS, MAX_DAY_WORDS, GT, topicSetId, readTextFile, parseGrammar, pickGrammar, GRAMMAR, toCsv, detailRows, summaryRows, dueWords, createManage, toBooks, parseWordLines, wordProblem, cellsToRows, readWordFile, twDate, addDays, dailyWords, dayIndex, runEditable, taskProblems, newTaskId, level, weakSkills, SKILLS, QUIZ, CONDS, MAX_POINTS, gradeBooks, hasHomophone, sameSound };

// accounts：[{id,name,role,classes?|assignedClasses?,isSuper?}]；classes：{班級ID:{name,open:[單元]}}；
// pool(scope)：範圍的單字 ID（照課程順序；不含未見挑戰字）；limits(活動ID, 每日的字)：這個活動最多出幾題
export function createUnifiedData({ storage, accounts, classes, pool, limits, lexicon = () => [], lessonMeta = () => ({ courseId: 'x', unitIds: [] }), now = () => Date.now(), store: outer = null, getActor = null }) {
  // outer：正式資料庫的 store（data/firestore/unified.mjs）；登入由 Firebase 管，這裡不能自己換人
  let actor = null, clock = now; const FM = !!outer;
  const students = classId => accounts.filter(a => a.role === 'student' && a.classes.includes(classId)).map(a => ({ id: a.id, name: a.name }));
  const store = outer || syntheticStore({ storage, now: () => clock() });
  const lessonOpen = (classId, l) => !!classes[classId] && classes[classId].open.includes(l);
  const base = contractMethods({
    store, getActor: () => actor, now: () => clock(), practiceValidator: quizValidator,
    classStudents: async id => students(id),
    wordPool: async (scope, classId) => (classes[classId] && (scope.unitIds || []).length && scope.unitIds.every(u => classes[classId].open.some(l => u.startsWith(l + '_'))) ? pool(scope) : []),
    taskValidator: (task, ids) => {
      const out = [], n = Math.min(task.dailyCount, ids.length);
      for (const a of task.activities) { const max = limits(a.id, n); if (!max) out.push('有不能派的關卡：' + a.id); else if (a.count > max) out.push(`題數太多：${a.id} 最多 ${max} 題`); }
      if (!task.audience.includes('*')) { const mine = new Set(students(task.classId).map(s => s.id)); if (task.audience.some(id => !mine.has(id))) out.push('有學生不在這個班'); }
      return out;
    },
  });
  const rewards = rewardMethods({ store, contract: base, getActor: () => actor, now: () => clock(), lexicon, lessonOpen, lessonMeta, students, rankBoard: FM }), contract = rewards.contract;
  return {
    contract, rewards, grammar: grammarMethods({ store, getActor: () => actor, now: () => clock(), classes }),
    signIn(id) { actor = FM ? getActor() : accounts.find(a => a.id === id) || null; return actor; },
    actor: () => actor,
    // 老師看得到的班；學生名單先檢查是不是自己的班
    myClasses() { return isStaff(actor) ? Object.keys(classes).filter(c => canReadClass(actor, c)) : []; },
    classStudents(classId) { if (!actor) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(actor, classId); return students(classId); },
    // 單字學習狀況：學生只能寫、讀自己的；老師只能讀自己班的（正式版要另外加 vm_word_skills 的 Firestore 規則才能開）
    async saveSkills(classId, op) {
      if (!actor || actor.role !== 'student') throw new AccessError('只有學生能記自己的練習', { reason: 'not-self' });
      if (!actor.classes.includes(classId)) throw new AccessError('不在這一班', { reason: 'other-class' });
      const bad = skillOpProblem(op); if (bad) throw new AccessError(bad, { code: 'invalid-argument', reason: 'bad-skill' });
      const me = actor.id, id = wordSkillsId(me, classId);
      return store.tx(async t => { const prev = await t.get('vm_word_skills', id), x = mergeWordSkills(prev, op); if (x.applied) { const day = twDate(clock()), due = new Set(dueWords(prev?.words, prev?.sr, day)), n = new Set(op.marks.map(m => m[0]).filter(w => due.has(w))).size, rv = { d: day, n: (prev?.rv?.d === day ? prev.rv.n : 0) + n }; t.set('vm_word_skills', id, { rv, studentId: me, classId, words: x.words, ops: x.ops, sr: mergeReview(prev?.sr, op.marks, twDate(clock())), src: { ...prev?.src, ...op.src }, book: prev?.book || [] }); } return x.words; });
    },
    async mySkills(classId) { if (!actor || actor.role !== 'student' || !actor.classes.includes(classId)) throw new AccessError('只能看自己的', { reason: 'not-self' }); return (await store.get('vm_word_skills', wordSkillsId(actor.id, classId)))?.words || {}; },
    // 複習：排程和自己加進複習本的字，和學習狀況放在同一份
    async myReview(classId) { if (!actor || actor.role !== 'student' || !actor.classes.includes(classId)) throw new AccessError('只能看自己的', { reason: 'not-self' }); const d = await store.get('vm_word_skills', wordSkillsId(actor.id, classId)); const day = twDate(clock()), all = dueWords(d?.words, d?.sr, day), cap = Math.max(0, (LEVEL_PLANS[classes[classId].level] || LEVEL_PLANS['國小']).total - (d?.rv?.d === day ? d.rv.n : 0)), sr = Object.entries(d?.sr || {});
      return { due: all.slice(0, cap), later: Math.max(0, all.length - cap), grad: sr.filter(([, r]) => r.grad).map(([w]) => w), stuck: sr.filter(([, r]) => r.stuck).map(([w]) => w), going: sr.filter(([, r]) => !r.grad && !r.stuck).map(([w, r]) => ({ w, left: toGrad(r), next: r.nextDate })), book: d?.book || [], src: d?.src || {} }; },
    // 停下來的字，學生想再試就重新排進今天
    async restartWord(classId, wordId) {
      if (!actor || actor.role !== 'student' || !actor.classes.includes(classId)) throw new AccessError('只能改自己的', { reason: 'not-self' }); const id = wordSkillsId(actor.id, classId);
      return store.tx(async t => { const p = await t.get('vm_word_skills', id); if (!p?.sr?.[wordId]?.stuck) return false; t.set('vm_word_skills', id, { ...p, sr: { ...p.sr, [wordId]: { level: 0, nextDate: twDate(clock()) } } }); return true; });
    },
    // 老師看自己班每個學生：畢業幾個、複習中幾個、哪些字一直學不會
    async classReview(classId) { if (!actor) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(actor, classId); return Object.fromEntries((await store.query('vm_word_skills', [['classId', '==', classId]])).map(d => [d.studentId, reviewOf(d)])); },
    async setBook(classId, wordId, on) {
      if (!actor || actor.role !== 'student' || !actor.classes.includes(classId)) throw new AccessError('只能改自己的', { reason: 'not-self' });
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(wordId || '')) throw new AccessError('沒有這個字', { code: 'invalid-argument', reason: 'bad-word' });
      const me = actor.id, id = wordSkillsId(me, classId);
      return store.tx(async t => { const p = await t.get('vm_word_skills', id) || { studentId: me, classId, words: {}, ops: [], sr: {} }, book = (p.book || []).filter(w => w !== wordId); if (on) book.push(wordId); if (book.length > 300) throw new AccessError('複習本最多 300 個字', { code: 'invalid-argument', reason: 'book-full' }); t.set('vm_word_skills', id, { ...p, book }); return book; });
    },
    // 轉班時把學習狀況帶到新班。新班已經有紀錄就不動；原班那份保留
    async carrySkills(uid, from, to) {
      if (!isAdmin(actor)) throw new AccessError('只有主管能轉班', { reason: 'not-admin' }); if (!classes[from] || !classes[to]) throw new AccessError('有不存在的班級', { code: 'invalid-argument', reason: 'unknown-class' });
      return store.tx(async t => { const a = await t.get('vm_word_skills', wordSkillsId(uid, from)), b = await t.get('vm_word_skills', wordSkillsId(uid, to)); if (!a || b) return false; t.set('vm_word_skills', wordSkillsId(uid, to), { ...a, classId: to }); return true; });
    },
    ...logMethods({ store, getActor: () => actor, requireClass, today: () => twDate(clock()) }),
    // 老師看成果要的，一次讀完（一位學生一份，只算一次讀取）：每個字的作答、複習、每個字最近在哪一課練、最近哪一天練
    async classPractice(classId) { if (!actor) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(actor, classId); const L = await store.query('vm_word_skills', [['classId', '==', classId]]), by = f => Object.fromEntries(L.map(d => [d.studentId, f(d)]));
      return { skills: by(d => d.words || {}), review: by(reviewOf), src: by(d => d.src || {}), last: by(d => d.rv?.d || '') }; },
    async classSkills(classId) { if (!actor) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(actor, classId); return Object.fromEntries((await store.query('vm_word_skills', [['classId', '==', classId]])).map(d => [d.studentId, d.words])); },
    // 考試：一場一份（vm_exams），只能新增、不能改；完成時間由資料庫填。學生存、看自己的，老師看自己班的。不加點數
    newExamId: () => newExamId(actor.id),
    async saveExam(id, rec) {
      if (!actor || actor.role !== 'student' || rec?.studentId !== actor.id) throw new AccessError('只有學生能存自己的考試', { reason: 'not-self' });
      if (!actor.classes.includes(rec.classId)) throw new AccessError('不在這一班', { reason: 'other-class' });
      const bad = examRecordProblem(id, rec); if (bad) throw new AccessError('考試紀錄的格式不對', { code: 'invalid-argument', reason: 'bad-exam' });
      try { await store.tx(async t => { t.set('vm_exams', id, { ...rec, completedAt: SERVER_TIME }); }); }
      // 上次其實已經存進去、只是沒收到回應：再存會被擋，查一次就知道
      catch (e) { if (e?.reason !== 'rules' || !(await store.query('vm_exams', [['studentId', '==', actor.id]])).some(x => x.id === id)) throw e; }
    },
    async myExams(classId) { if (!actor || actor.role !== 'student' || !actor.classes.includes(classId)) throw new AccessError('只能看自己的', { reason: 'not-self' }); return (await store.query('vm_exams', [['studentId', '==', actor.id]])).filter(x => x.classId === classId); },
    async classExams(classId) { if (!actor) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(actor, classId); return (await store.query('vm_exams', [['classId', '==', classId]])).sort((a, b) => b.completedAt - a.completedAt); },
    isStaff: () => isStaff(actor), isAdmin: () => isAdmin(actor),
    // 示範用：打開老師確認獎勵的總開關（正式站預設關，要主管同意才開）
    async demoRewardConfirm() { await store.tx(async t => { t.set('vm_settings', 'class_progress_rollout', { rewardConfirm: true }); }); },
    // 只給建立示範資料、測試用：把時間換成 ms，做完換回來
    async at(ms, fn) { const c = clock; clock = () => ms; try { return await fn(); } finally { clock = c; } },
  };
}
