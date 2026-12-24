// 正式資料層（VocabMaster 的 Firebase）。下一批才接；這一批不初始化 Firebase、不讀寫正式資料。
// 第 4 批加的方法（登入的人、老師端、排名）也先列在這裡：呼叫就丟錯，不會偷偷連網路。
//
// P0（2026-12-24）：學習紀錄的寫入一律走原子提交，接正式資料層時必須這樣做：
//   commitStudyDone / commitDailyTask / commitNotebook(uid, …)
//     → runTransaction(db, async tx => {
//          const snap = await tx.get(doc(db, 'vm_users', uid));
//          const r = mergeStudyDone / mergeDailyTask / mergeNotebook(snap.data(), …);   // features/user-commit.mjs，同一套純函式
//          if (r.applied) tx.update(snap.ref, r.patch);
//          return { ...r, user: { ...snap.data(), ...(r.patch || {}) } };
//        })
//   不可以用畫面記憶體裡的舊快照算好整份 score、sr、daily_progress、notebook 再 updateDoc（兩個分頁、兩個班會互相蓋掉）。
//   「這一天這一班已經完成」的判斷（daily_progress[班級ID_日期].quizDone）也要在 transaction 裡做，重送、重試才不會重複加分。
//   錯題紀錄、待訂正（commitPracticeLog）、拼讀技能（commitSkillRun）也一樣（platform-7-tab）：
//     runTransaction → tx.get(那一份) → mergePracticeLog(…, op)／mergeSkillRun(…, delta)（同一套純函式）→ applied 才 tx.set。
//     每一次變更帶自己的 ID（opId、runId），記在文件的 ops／ids 裡，同一個 ID 重送不會再記；first 只記第一次。
//     savePracticeLog、saveSkillProgress（整份寫入）只給測試放種子資料，畫面不用。
//   Firestore 規則另外要擋：score 只能增加這次第一次答對的分數、daily_progress 只能新增或完成自己班今天的 key（bhcs-system 規則 PR）。
// P2：commitOverdueReview / commitQuizAnswer / commitGrammarSet(uid, …) 也一樣：runTransaction → tx.get(vm_users/{學號})
//   → features/points.mjs 的 mergeOverdueReview / mergeQuizAnswer / mergeGrammarSet → applied 才 tx.update。opId 記在 point_ops（積分紀錄），
//   同一個 opId 重送不再加分；Firestore 規則要允許 point_ops、practice 欄位，並限制 score 只能加這一次算出的分數（bhcs-system 規則 PR）。
// P2 帳號管理：正式版建立、重設帳號和密碼都在 Firebase Auth（照 VocabMaster provisionStudent：Auth → vm_accounts → vm_uids → logins），
//   改班級用 runTransaction 一起改 vm_accounts.classes 和 vm_rank.classes（照 saveStudentClassChange）；畫面不顯示、不存明文密碼。
//   課程編輯寫 vm_courses、vm_words；文法題庫寫 vm_grammar_sets、vm_grammar_questions。誰能寫由 Firestore 規則決定（bhcs-system 另開 PR）。
//   報表：老師只讀每日任務摘要（class_progress）；studentReport、listClassReport 的正式讀法要和規則一起定（主管讀整份 vm_users）。
// watchUser：onSnapshot(doc(db,'vm_users',uid))，別的分頁、裝置寫了就更新畫面上的分數。
// 老師朗讀（postReadAloudCue / readAloudCue / clearReadAloudCue）：正式版還沒有安全的跨裝置做法；考試一律不送朗讀字（views/course-run.mjs）。
const METHODS = ['listAccounts', 'getAccount', 'getClasses', 'getClassSettings', 'getCourses', 'getWords', 'getUser', 'updateUser',
  'commitStudyDone', 'commitDailyTask', 'commitNotebook', 'watchUser', 'clearReadAloudCue', 'postReadAloudCue', 'readAloudCue',
  'saveExamRecord', 'getExamRecord', 'listExamRecords', 'getPracticeLog', 'savePracticeLog', 'commitPracticeLog', 'getPhonicsLessons', 'getSkillProgress', 'saveSkillProgress', 'commitSkillRun',
  'signIn', 'signOut', 'whoami', 'listStaff', 'getStaff', 'staffClasses', 'listClassStudents', 'listClassProgress', 'listClassExamRecords', 'listClassSkills',
  'setCourseClasses', 'listRank',
  'commitOverdueReview', 'commitQuizAnswer', 'commitGrammarSet', 'getGrammarSets', 'createGrammarSet', 'importGrammarQuestions', 'deleteGrammarQuestion', 'deleteGrammarSet',
  'listManagedAccounts', 'createStudents', 'updateStudent', 'createStaff', 'updateStaff', 'createCourse', 'updateCourse', 'saveWord', 'deleteWord', 'importWords', 'studentReport', 'listClassReport'];
export function createVocabmasterAdapter() {
  const no = () => { throw new Error('VocabMaster 資料層還沒接上（not connected yet）'); };
  return { kind: 'vocabmaster', ...Object.fromEntries(METHODS.map(m => [m, no])) };
}
