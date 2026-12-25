/**
 * 新平台的資料層介面。畫面和功能只透過這裡讀寫，不直接碰 Firebase 或 localStorage 的資料檔。
 * 資料形狀照 VocabMaster（vm_ 集合），之後換成正式資料層時只換實作，不改畫面。
 *
 * @typedef {Object} ClassInfo    班級（VocabMaster vm_classes）
 * @property {string} id
 * @property {string} level       學部：國小／國中／高中
 * @property {string} grade
 * @property {string} name        顯示用名稱
 *
 * @typedef {Object} Course       課程（vm_courses）
 * @property {string} id
 * @property {string} name
 * @property {string[]} classIds  分派到哪些班
 * @property {number} [sortOrder]
 * @property {{id:string,name:string,lesson?:number,groups?:{rule:string,wordIds:string[]}[]}[]} [units]  選填：這本的單元順序和名稱（lesson＝和自然拼讀第幾堂同一批字）
 *   groups（platform-9，選填）：單元引用單字 ID（多對多）。一個字一筆、家在 word.cid，但可以被好幾個單元（也可以是別門課程的單元）引用；
 *   學生看得到一個字＝分派給自己班的課程裡有一個單元（或課程本身）有它（features/course-words.mjs）。正式版：vm_courses 的 units[].groups，
 *   Firestore 規則要照這個判斷讀取（另開 PR），舊版 VocabMaster 畫面只看 word.cid，看不到引用的字。
 *
 * 課程練習的對應方式：一門 VocabMaster 課程＝一本課本（一個書背）。單元、發音規則組是單字和課程上的選填欄位，
 * 舊資料沒有這些欄位也能用：沒標單元的字放在「全部單字」，沒標規則的字放在「單字」組（features/course-select.mjs）。
 * 同一個字只有一個 ID，今日任務、課程練習、之後的自然拼讀都用同一個 ID；英文、中文、音節都從這裡和 modules/syllables.js 來。
 *
 * @typedef {Object} Word         單字（vm_words）
 * @property {string} id
 * @property {string} cid         課程 id
 * @property {string} en
 * @property {string} zh
 * @property {string} pos
 * @property {string} [ex]        例句
 * @property {string} [phonetic]
 * @property {string} [unit]      選填：課程 units 裡的單元 id
 * @property {string} [rule]      選填：發音規則組，例如 "-at"、"兩拍"
 *
 * @typedef {Object} UserDoc      學生的學習紀錄（vm_users/{學號}）
 * @property {number} score                          正式積分
 * @property {Object<string,Object>} sr              複習排程，key＝班級ID_單字ID：{level,nextDate,grad?,gradDate?}
 * @property {Object<string,Object>} daily_progress  每日任務，key＝班級ID_日期（daily-task.js progressKey）
 * @property {Object<string,{attempts:number,correct:number}>} quiz_stats
 * @property {string[]} notebook                     複習本
 * @property {Object<string,boolean>} known          學過的字
 * @property {string[]} completed_courses
 *
 * @typedef {Object} Account      可以登入的學生（合成資料才有清單；正式版走登入）
 * @property {string} id
 * @property {string} name
 * @property {string[]} classes
 *
 * @typedef {Object} ExamRecord   考試紀錄（一場一份；對應 bhcs-system 草稿規則 PR #4）
 *   文件 ID＝`${studentId}_${16 碼英數}`，開考時產生；只能新增、不能修改，同一個 ID 第二次寫入一律拒絕。
 * @property {string} studentId
 * @property {string} classId
 * @property {string} courseId
 * @property {string} range       範圍文字（120 字以內）
 * @property {number} total       1～50
 * @property {number} correct     第一次作答答對的題數
 * @property {string[]} wrongIds  答錯的單字 ID（不重複，最多 total−correct 個）
 * @property {number} completedAt 資料層補的伺服器時間（正式版 serverTimestamp；合成資料用 Date.now()）
 *   老師只能查自己班、學生只能查自己、主管查全部——這要由 Firestore 規則保證（另開 PR），不是畫面。
 *
 * @typedef {Object} PracticeLog  錯題紀錄和待訂正（每個帳號、每個班一份；正式版存哪裡另案決定，不放進 quiz_stats、notebook、sr）
 * @property {{id:string,from:string,at:string,courseId:string}[]} mistakes  答錯就記，訂正後保留，最多 50 筆
 * @property {Object<string,{n:number,from:string}>} pending                 還沒訂正的字；訂正答對就移出
 * @property {string[]} [ops]                                                已經記過的變更 ID（最近 200 個；commitPracticeLog 重送不再記）
 *
 * @typedef {Object} SkillProgress  拼讀技能（每個帳號、每個班一份；正式版存哪裡另案決定，不放進 score、sr、daily_progress、quiz_stats、notebook）
 * @property {1} v
 * @property {Object<string,Object<string,{first:Object<string,boolean>,retries:Object<string,number>,runs:number,done:boolean,at:string}>>} lessons
 *   lessons[堂次][技能]：first＝每題第一次作答對不對（只記第一次）；retries＝之後又試了幾次；ids＝已經記過的那幾輪（runId，重送不再記）。只記「計分」的題目：
 *   用到還沒確認的字母音（授權錄音沒有 verified）的題目只能練習，不寫進這裡（features/phonics-skills.mjs）。
 *
 * @typedef {Object} PhonicsLessonExtra  自然拼讀每一堂另外的內容：{swap:[{en,zh}], rescue:[{en,zh}]}（換字梯、新字遷移，來自百宏自然拼讀課程）
 *   這一堂「教的字」不放這裡：字放在百宏自然拼讀那 5 本課程（Course.units[].lesson＝堂次）裡，字卡是 data/phonics-lessons.mjs 的必教字（同一批單字 ID）。
 *   正式版：5 本課程、1169 個字要先匯入 VocabMaster（vm_courses／vm_words，主管分派給班級）；字卡、每堂的站、拼字切塊表（spellingChunks）、拆音節的口語音節（skills.syll）、拼字切塊的拼讀規則切法（skills.cut）是靜態的課程資料，跟著程式走。
 *   SkillProgress.lessons[堂次] 的技能 id：name、listen、blend、swap、sort、syll、dict、check（features/phonics-route.mjs SKILLS）。
 *
 * @typedef {Object} DataAdapter
 * @property {string} kind                                          'synthetic' | 'vocabmaster'
 * @property {() => Promise<Account[]>} listAccounts
 * @property {(uid:string) => Promise<Account|null>} getAccount
 * @property {(ids:string[]) => Promise<ClassInfo[]>} getClasses
 * @property {(classId:string) => Promise<Object>} getClassSettings  vm_class_settings（學習計畫、每日新字數…）
 * @property {() => Promise<Course[]>} getCourses                    畫面只顯示 classIds 有目前班級的課程；真正的隔離要靠 Firestore 規則
 * @property {(courseIds:string[]) => Promise<Word[]>} getWords  這些課程的字：家在這些課程，或被這些課程的單元引用（一個字一筆）；學生只能要分派給自己班的課程、老師只能要自己班的，不然丟 AccessError
 * @property {(uid:string) => Promise<UserDoc>} getUser
 * @property {(uid:string, patch:Object) => Promise<void>} updateUser  照 Firestore updateDoc：頂層欄位整個換掉。畫面不再用它寫學習紀錄（見下面的原子提交）。
 *
 * P0（2026-12-24）原子提交：在提交那一刻讀最新的學習紀錄再合併（features/user-commit.mjs），不用畫面記憶體裡的舊快照算整份再覆寫。
 *   回傳 {applied, user＝寫完後最新的整份, ...}；applied＝false 表示不用寫（例如這一天這一班已經完成）。寫不進去就丟錯，不能假裝存好。
 *   合成資料層在同一個同步步驟裡讀 localStorage → 算 → 寫；正式資料層必須用 Firestore runTransaction（data/vocabmaster.mjs）。
 * @property {(uid:string, x:{classId:string,key:string,wordIds:string[],forgot:string[]}) => Promise<Object>} commitStudyDone  背完：只動這一天這一班的 daily_progress；已完成就不動
 * @property {(uid:string, delta:Object) => Promise<Object>} commitDailyTask  完成：以「學生＋班級＋台灣日期」判斷，只加一次分；sr 只改這班這批字；quiz_stats 累加；notebook、known、completed_courses、achievements 取聯集
 * @property {(uid:string, op:{add?:string[],remove?:string[]}) => Promise<Object>} commitNotebook  複習本：在最新的那一份上加入、移出
 * @property {(uid:string, cb:(user:Object)=>void) => (()=>void)} watchUser  別的分頁、裝置寫了這個學生的學習紀錄就通知（合成：storage 事件；正式：onSnapshot）
 * @property {(classId:string, word:string) => Promise<void>} postReadAloudCue  老師朗讀（練習用）：這班的學生送要唸的字。考試絕不送。
 * @property {() => Promise<{word:string,classId:string,at:number}|null>} readAloudCue  只有這班的老師、主管讀得到（學生、別班老師丟 AccessError）
 * @property {() => void} clearReadAloudCue  開考時清掉之前練習留下的字
 * @property {(examId:string, rec:Object) => Promise<ExamRecord>} saveExamRecord  rec 不含 completedAt；ID 已存在時丟 code='already-exists'
 * @property {(examId:string) => Promise<ExamRecord|null>} getExamRecord
 * @property {(uid:string, classId?:string) => Promise<ExamRecord[]>} listExamRecords
 * @property {(uid:string, classId:string) => Promise<PracticeLog>} getPracticeLog
 * @property {(uid:string, classId:string, log:PracticeLog) => Promise<void>} savePracticeLog  整份寫入：只給測試放種子資料，畫面不用
 * @property {(uid:string, classId:string, op:{opId:string,add?:{ids:string[],from:string,at:string,courseId:string,pend:boolean},fixed?:string[]}) => Promise<{applied:boolean,log:PracticeLog}>} commitPracticeLog
 *   platform-7-tab 原子提交：提交那一刻讀最新的一份，只併進這一次的錯字、訂正（features/practice-log.mjs mergePracticeLog）；
 *   同一個 opId 第二次就不動（重送、存進去了但回應掉了、重新整理後補存都只記一次）。寫不進去就丟錯。正式版用 runTransaction。
 * @property {() => Promise<Object<string,PhonicsLessonExtra>>} getPhonicsLessons
 * @property {(uid:string, classId:string) => Promise<SkillProgress>} getSkillProgress   學生不在這班就拒絕（正式版要由規則擋）
 * @property {(uid:string, classId:string, p:SkillProgress) => Promise<void>} saveSkillProgress  整份寫入：只給測試放種子資料，畫面不用
 * @property {(uid:string, classId:string, delta:Object) => Promise<{applied:boolean,progress:SkillProgress}>} commitSkillRun
 *   platform-7-tab 原子提交：delta＝features/phonics-skills.mjs runDelta(這一輪)（runId、堂次、技能、每題第一次對不對和再試次數）；
 *   在最新的一份上併進去，first 只記第一次（別的分頁先做完的那一輪也不會被蓋掉）；同一個 runId 第二次就不動。寫不進去就丟錯。
 *
 * 第 4 批（我的學習、老師端）：
 * @property {(id:string) => Object|null} signIn            現在登入的人（學生或老師、主管）。之後每一次讀寫都檢查這個人能不能讀寫。
 * @property {() => void} signOut
 * @property {() => Object|null} whoami
 * @property {() => Promise<Object[]>} listStaff             合成資料才有清單：{id,name,role:'teacher'|'admin',assignedClasses?,isSuper?}
 * @property {() => Promise<ClassInfo[]>} staffClasses       老師負責的班；主管是全部的班
 * @property {(classId:string) => Promise<Object[]>} listClassStudents                  名單（只有自己負責的班）
 * @property {(classId:string, dates:string[]) => Promise<Object[]>} listClassProgress  每個學生這幾天的每日任務摘要（studyDone、quizDone、finalPct、wrongWords…）和積分
 * @property {(classId?:string) => Promise<ExamRecord[]>} listClassExamRecords         老師只能查自己班；主管不帶班＝全部
 * @property {(classId:string) => Promise<Object[]>} listClassSkills                    每個學生在這個班的拼讀技能
 * @property {(courseId:string, classIds:string[]) => Promise<string[]>} setCourseClasses  課程分派：老師只能改自己的班、別班照舊、至少留一個班；未分派的課程只有主管（features/access.mjs）
 * @property {(mode:'class'|'week'|'school', classId:string) => Promise<Object[]>} listRank 排名摘要（形狀照 vm_rank，名字遮過；features/rank.mjs）
 *   不能讀寫時丟 AccessError（code＝permission-denied、failed-precondition…，reason 給畫面顯示）。
 *   這些檢查只是新平台資料層自己的；正式版真正的保證是 Firestore 規則（bhcs-system 另開 PR），畫面上的隱藏更不算。
 *
 * P2（逾期複習、自由測驗、文法；規則照 VocabMaster，見 features/points.mjs）：
 * @property {(uid:string, delta:Object) => Promise<Object>} commitOverdueReview  {opId,classId,today,intervals,wordIds,st}：第一次答對每題 10 分、只改這批字的排程；
 *   同一個 opId 第二次 applied＝false、reason＝done；這批字已經不是逾期（別的分頁先補過）reason＝stale，不加分不改排程
 * @property {(uid:string, op:Object) => Promise<Object>} commitQuizAnswer  自由測驗一題 {opId,wid,ok,today,classId,courseId}：答對 +10（一天最多 100）、答錯加入複習本
 * @property {(uid:string, op:Object) => Promise<Object>} commitGrammarSet  文法一組 {opId,setId,correct,total,today,classId}：答對每題 5 分，同一組一天只算第一次
 *
 * P2 老師端（每個方法先檢查現在登入的人；不行丟 AccessError）：
 *   帳號 listManagedAccounts、createStudents、updateStudent、createStaff、updateStaff（主管全部；老師只動自己負責班的學生名單；沒有密碼欄位）；
 *   課程 createCourse、updateCourse、saveWord、deleteWord、importWords（canEditCourse：老師只改指派給自己班的課程）；
 *   文法題庫 getGrammarSets（登入就能讀）、createGrammarSet、importGrammarQuestions、deleteGrammarQuestion、deleteGrammarSet（老師、主管）；
 *   報表 studentReport(學號, 班, 日期)（老師只看自己班的學生）、listClassReport(班, 日期)（只有主管：完整成績匯出）。
 *
 * platform-12 資料契約（docs/platform-data-contract.md；兩個資料層同一份 data/contract-methods.mjs）：
 *   課程多 edition、volume、gradeLevel；單元多 roles（每個字五選一：core 必學／contrast 對比／review 複習／exception 例外／challenge 未見挑戰）、
 *   challenge、goal、sounds、rules、activities、pass（features/contract/lesson.mjs）；單字多 confusables、accept（老師設定的可接受答案，core/words.mjs acceptedSpellings）。
 *   老師任務 saveTask、ensureTaskRuns、listTasks、myTaskRuns、commitTaskProgress、listRunProgress（vm_tasks、vm_task_runs、vm_task_progress；features/contract/tasks.mjs）。
 *   每課獎勵 saveRewardSetting、getRewardSetting、claimReward、confirmReward、listRewardLedger、lessonRewards、getRewardTotals
 *   （vm_reward_settings＋凍結的 _v{n}、vm_reward_ledger、vm_reward_totals；學習紀錄 vm_users 完全不動；features/contract/rewards.mjs）。
 *   platform-13：欄位、查詢照 bhcs-system 的規則（audience、unitIds、minAccuracy 0～100、伺服器時間、vm_reward_totals）。
 *   publishBorrowedWords(課程) 重做借字投影 vm_bundles/r_{課程}（正式資料層；合成資料層每次現算）；getWords 讀 w_＋r_。
 *
 * 課程練習、遊戲、單元闖關、考試、自然拼讀都不呼叫 updateUser：不加分，不改 score、sr、daily_progress、quiz_stats、notebook。
 * 錯題紀錄、待訂正、拼讀技能（不是學習紀錄 vm_users）只走 commitPracticeLog、commitSkillRun。
 * 寫學習紀錄的只有：今日任務（commitStudyDone 背完一次、commitDailyTask 完成一次；成就併在完成那一次）和我的學習的複習本（commitNotebook，加入、移出，一次改一次寫）。
 */
import { courseOrderCmp } from '../features/course-order.mjs';
import { createSyntheticAdapter } from './synthetic.mjs';
import { createVocabmasterAdapter } from './vocabmaster.mjs';

export function createAdapter(kind, opts = {}) {
  if (kind === 'synthetic') return createSyntheticAdapter(opts);
  if (kind === 'vocabmaster') return createVocabmasterAdapter(opts);
  throw new Error('unknown adapter: ' + kind);
}

// 這個班看得到的課程（只是畫面上的篩選；正式版另由 Firestore 規則擋讀取）。
export function visibleCourses(courses, classId) {
  return courses
    .filter(c => (c.classIds || (c.classId ? [c.classId] : [])).includes(classId))
    .sort(courseOrderCmp(classId));
}

// 沒分派給這個班的課程：畫面上顯示成灰色、鎖住的書背（主管未分派），只留名字，不載入單字。
// 注意：這只是畫面上的鎖。正式版目前教材的讀取權限比班級分派寬，真正的班級隔離必須由 Firestore 規則擋讀取。
// 還沒分派給任何班的課程（主管還沒指派）學生完全看不到，連書背也不列（照 VocabMaster：未分派的課程在各班底下都不出現）。
export function lockedCourses(courses, classId) {
  const open = new Set(visibleCourses(courses, classId).map(c => c.id));
  return courses.filter(c => !open.has(c.id) && (c.classIds || (c.classId ? [c.classId] : [])).length).map(c => ({ id: c.id, name: c.name, sortOrder: c.sortOrder ?? 0, locked: true }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

// 複習排程的 key：和 VocabMaster getSR 一樣，班級 ID_單字 ID，舊資料可能只有單字 ID。
export const srKey = (classId, wid) => (classId ? classId + '_' + wid : wid);
export const getSR = (user, classId, wid) => user?.sr?.[srKey(classId, wid)] || user?.sr?.[wid] || null;
