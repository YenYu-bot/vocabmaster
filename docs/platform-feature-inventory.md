# 新平台功能盤點（舊 VocabMaster → 百宏英文學習平台）

2026-12-24，分支 `platform-8-p2`（從 `platform-7-tab` 接著做）；`platform-12-contract` 補上第六節（資料契約）、課程練習的選取。對照的是 `main` 上的舊版 `app.js`（7094 行）、`index.html`、`modules/`；行號是 `main` 的 `app.js`。
舊版完全沒改。新平台只用合成資料，沒碰 Firebase、Firestore、正式資料，沒有部署。

狀態：**已補回**＝新平台有、行為照舊（或照 YenYu 已做的決定）；**部分**＝主要流程有，表格寫了缺哪些；**還沒有**＝新平台沒有，寫原因；**不搬**＝刻意不放進新平台，寫原因。

所有權限檢查（老師只看自己的班、學生只看自己、主管全部）都是新平台資料層自己的檢查（`platform/features/access.mjs`），畫面再藏一次；**正式版真正的班級隔離要由 Firestore 規則保證（bhcs-system 另開 PR），這裡不算。**

## 一、積分政策（照舊版程式碼，不改、不重算）

| 來源 | 舊版在哪裡 | 舊版怎麼給 | 新平台 |
|---|---|---|---|
| 今日任務 | `taskFinish` 2578–2637 | 測驗**第一次作答**答對每題 10 分（`gain=okN*10`），訂正不加分；同一天同一班只完成一次（`daily_progress[班_日期].quizDone`） | 已補回（P0 起就有）：`features/today-task.mjs`、原子提交 `commitDailyTask` |
| 完成課程獎勵 | `taskFinish` 2609 | 一門課的字都學過、第一次完成時 +50（`completed_courses`） | **新平台不給**：YenYu 2026-12-24 決定拿掉，舊版的移除在草稿 PR #73（還沒合併）。所以在 #73 合併前，同一個學生在舊版做完一門課會多 50 分、在新平台不會。已經拿到的 +50 和 `completed_courses` 都不動 |
| 逾期複習（補複習） | `startOverdueReview` 1478、`taskFinish` kind='overdue' | 和今日任務同一套：第一次答對每題 10 分，訂正不加分；只改這批字的排程（`nextSR`）、quiz_stats 累加、答錯加入複習本；**不寫** daily_progress、known、completed_courses，不算成就；一批最多每日上限（`currentPlan().total`）個字 | 已補回：`features/points.mjs` mergeOverdueReview、`views/overdue.mjs` |
| 自由測驗 | `prepareQuizScore` 3156、`FREE_QUIZ_DAILY_CAP` 484 | **每答一題就存**：答對 +10，同一天（台灣日期）自由測驗最多拿 100 分（`practice.pts`）；答錯而且不在複習本就加進去；quiz_stats 每題 +1；不改排程、不改已學會。複習本測驗（`startNotebookQuiz` 1273）也走同一套 | 已補回：mergeQuizAnswer、`views/free-quiz.mjs` |
| 文法練習 | `finishGrammarQuiz` 1982 | 一組做完才存：答對每題 5 分；同一組文法題**一天只算第一次拿到分數的那一次**（`practice.g`）；全錯（0 分）不算拿過；只寫 score、practice | 已補回：mergeGrammarSet、`views/grammar.mjs` |
| 打怪 | `finishDailyTask` 2703 | 不加分（只記答對率、複習本、怪物圖鑑、成就） | 新平台的單元闖關也不加分 |
| 新平台的課程練習、遊戲、單元闖關、考試、自然拼讀 | — | （舊版沒有） | 不加分（YenYu 決定） |

- 自由測驗和文法共用 `practice={d:日期, pts:自由測驗今天的分數, g:[今天拿過分的文法題組]}`，換一天從頭算；新平台照舊共用，互相不蓋掉（測試有驗）。
- 新平台只多一層防重複，不改規則：每次提交帶 opId，記在學習紀錄的 `point_ops`（最近 300 筆，也是積分紀錄）。重送、回應掉了再存、重新整理後補存、兩個分頁拿到同一份作答，都只加一次。逾期複習另外檢查「這批字現在還是逾期」：兩個分頁各開一批同樣的字，後存的那一批不加分、不改排程（舊版這種情況會加兩次，這是要修的）。
- 已經拿到的分數、歷史一律不重設、不重算：新平台只在最新的 score 上加這一次的分數；舊的加分沒有逐筆紀錄，「積分紀錄」只列新平台記下來的和每天的今日任務，舊的只在總分裡。
- **正式版要注意**：`point_ops` 是 vm_users 的新欄位，Firestore 規則要允許，而且要限制 score 只能加這一次算出來的分數；排名摘要 vm_rank 的 score（舊版 `syncRank`）要在同一個 transaction 更新。這些在 bhcs-system 規則 PR 和正式資料層 PR 處理，這一批沒做。
- 舊版不清楚的地方照舊沒改：自由測驗同一個字在不同輪可以一直刷到 100 分上限（舊版就是這樣）；文法題組不分班（舊版就是這樣）。

## 二、學生端

| 功能 | 舊版在哪裡 | 新平台 | 狀態 / 說明 |
|---|---|---|---|
| 登入、改密碼、第一次登入要換密碼 | `doLogin` 659、`changeMyPassword` 867、`forcePasswordChange` 909 | 合成帳號選擇畫面（沒有密碼） | 還沒有：要接 Firebase Auth（正式資料層 PR） |
| 多班學生選班、切班 | `selectClass` 800、`renderClassSelector` 831 | 首頁切班、每個分頁自己一份班級 | 已補回（P1） |
| 今日任務（背誦、測驗、訂正、結果） | `taskStart` 2202–`taskResult` 2639 | `#today` | 已補回（第 1 批、P0） |
| 多班今日任務總覽、「接著做另一班」 | `renderMultiClassTasks` 1490 | 首頁切班看各班 | 部分：沒有一頁同時列兩班的任務卡，切班看 |
| 逾期複習（補複習） | `getOverdueReviewWords` 1158、`startOverdueReview` 1478 | `#today-overdue` | 已補回（這一批）：今日任務頁、首頁、今日任務結果頁都有入口；重新整理接著做；做完的結果重新整理還在 |
| 補做沒做的日子 | `getMissedDates` 1577、`renderMissedTasks` 1589 | — | 不搬：舊版已經停用（`renderMissedTasks` 直接隱藏，註解說新字照進度發、沒有「哪一天沒做」） |
| 複習排程說明 | `renderReviewSchedule` 1432 | 我的學習 → 錯字本「複習排程」 | 已補回（第 4 批） |
| 字卡（看課程的字） | `loadSC` 1596、`showSC` 1608 | 課程練習「先學單字」 | 已補回（第 2 批） |
| 自由測驗（選擇、拼字、拼字積木、混合；5/10/20 題） | `loadQC` 3056、`startQuiz` 3084、`showQ` 3108、`saveQuizAnswer` 3184 | `#course-quiz` | 已補回（這一批）：每題存一次、沒存好不能下一題、重試不重複加分；新平台多了重新整理接著做 |
| 複習本測驗 | `startNotebookQuiz` 1273 | `#course-quiz` 選「複習本」 | 已補回，差別：舊版出**所有班**複習本裡的字，新平台只出**這一班看得到的**（新平台每個畫面都只列這一班的字）。答對的複習本字可以「全部移出」（舊版可以一個一個移出） |
| 文法練習 | `renderGrammarSets` 1889–`finishGrammarQuiz` 1982 | `#course-grammar` | 已補回（這一批）：題組、A～D、馬上看解析、結果列答錯的題；新平台多了重新整理接著做 |
| 打怪（自由練習、魔王關、怪物圖鑑） | `startBattlePractice` 2690、`handleBattleAnswer` 2895、`recordMonsterDex` 608 | 課程練習的單元闖關、3 種遊戲 | 部分：有關卡、魔王、星星；**沒有**記怪物圖鑑、沒有寫 quiz_stats 和複習本（新平台的練習都不改學習紀錄，YenYu 決定）。圖鑑只讀舊版打怪留下的紀錄 |
| 單字本搜尋 | `renderStuSearch` 1323 | 我的學習 → 單字本 | 已補回（第 4 批） |
| 複習本（加入、移出、全部移出） | `addToNotebook` 1108、`renderNotebook` 1228、`clearAllNotebook` 3048 | 我的學習 → 複習本 | 已補回（第 4 批、P0 原子提交） |
| 排名（班級、本週、全校） | `renderRank` 3286、`syncRank` 317 | 我的學習 → 排名 | 部分：讀的形狀照 vm_rank；**寫** vm_rank 要在正式資料層做（見積分政策） |
| 成就、長期成就 | `ACHIEVEMENTS` 3340 一帶、`earnAchievements` 3362、`renderBadges` 3389 | 我的學習 → 成就 | 已補回（第 4 批）：只在今日任務完成時算（照舊：逾期複習、自由測驗、文法不算成就） |
| 怪物圖鑑 | `renderDex` 621 | 我的學習 → 成就 | 部分：只讀，不會新增（見打怪） |
| 我的積分、積分來源、積分紀錄 | `stu-score`、`taskResult` | 我的學習 → 積分與考試 | 已補回；積分紀錄是新的（只列新平台記下來的） |
| 課程完成通知（給主管） | `notifyCourseCompleted` 1084 | — | 還沒有：要跟正式資料層的 vm_notifications 一起做 |

## 三、老師、主管端

| 功能 | 舊版在哪裡 | 新平台 | 狀態 / 說明 |
|---|---|---|---|
| 老師今日工作台（誰要跟進、近 7 天） | `renderTeacherToday` 3782、`paintTeacherToday` 3816 | `#staff` 學生進度 | 已補回（第 4 批） |
| 複製待追蹤名單、家長訊息、班級週報 | `copyTodoNames` 3614、`parentText` 4052、`copyClassWeek` 4114 | — | 還沒有：文字範本要 YenYu 確認後再搬 |
| 全班易錯字 | `openTeacherWrongReport` 3889、`tallyClassWrongWords` 3911 | `#staff-wrong` | 已補回（第 4 批） |
| 學生名單、學生詳情 | `renderStudentList` 6380、`showStudentDetail` 6588 | `#staff-reports` 學生報表 | 部分（這一批）：每日任務近 14 天、這一班的積分紀錄、錯字（每日任務第一次答錯、課程練習錯題、待訂正）、考試紀錄、拼讀技能。沒有：排序／篩選（分數、進度）、清空學生紀錄（舊版只有能管理全部班籍的人能做；**YenYu 12/24 決定暫留舊版 VocabMaster**，等正式資料層穩定後再安全搬到新平台） |
| 匯出成績 CSV | `exportGrades` 6233、`buildGradeExport` 6311、`buildAdminGradeExport` 6277、`gradeCsvLine` 6259 | `#staff-reports` | 已補回（這一批）：老師版照逐班隔離那一版（學號、姓名、班級、每天完成狀態／答對率）多一欄積分；主管版照主管匯出（帳號積分、已學單字、每天兩欄、每門課程進度%）。寫法照舊（BOM、雙引號、公式開頭加 '）。7／14／31 天（舊版自己輸入天數，老師最多 31）。下載不了時畫面上有同一份表格 |
| 考試紀錄（新的）＋ CSV | — | `#staff-exams` | 新平台才有（第 4 批） |
| 課程指派到班級 | `manageCourseClasses` 5906、`saveCourseClasses` 5953 | `#staff-courses` | 已補回（第 4 批） |
| 批次指派、依分類指派 | `openBatchAssign` 5781、`assignCategoryToClass` 5878 | — | 還沒有：課程分類還沒搬 |
| 新增課程、改課程名稱 | `addCourse` 5432、`editCourseName` 5987 | `#staff-edit` | 已補回（這一批）：老師新增的放在自己的班；主管新增的是未分派 |
| 新增單元 | （舊版沒有單元編輯；單元是新平台的選填欄位） | `#staff-edit` | 新的：可以新增單元、單字可以選單元 |
| 單字新增、編輯、刪除、批次刪除 | `editWord` 5327、`saveEditWord` 5347、`deleteWord` 5325、`deleteSelected` 5367 | `#staff-edit` | 部分：新增、編輯、一個一個刪；**沒有**批次勾選刪除。刪字不動學生的排程和積分 |
| 貼上匯入單字 | `importWords` 5381 | `#staff-edit` 貼上匯入 | 已補回：解析那一段由 `tools/port-old-parsers.cjs` 照原樣從 app.js 搬過來（`features/old-parsers.mjs`，測試檢查一致）；重複的英文略過、不覆蓋 |
| 從 PDF／Word 選檔匯入單字 | `modules/vocab-import*.js`、`vocab-file-readers.js` | — | 還沒有：要載外部解析器（pdf.js、mammoth），等正式資料層一起做 |
| 單字排序、課程排序、課程分類、課程回收站、診斷 | `openWordSort` 5714、`moveCourse` 5583、`editCourseCategory` 5767、`deleteCourse` 6021／`restoreCourse` 6059、`diagnoseCourseClasses` 5452 | — | 還沒有 |
| 列印單字卷、登入單 | `openCoursePrint` 4609、`printLoginSlips` 4554、`modules/vocab-print.js` | — | 還沒有 |
| 文法題庫（題組、匯入、查看、刪除） | `renderAdminGrammar` 1649、`addGrammarSet` 1676、`parseGrammarText` 1706、`confirmImportGrammar` 1819、`deleteGrammarQuestion` 1881、`deleteGrammarSet` 1687 | `#staff-edit-grammar` | 部分：新增題組、貼上解析卷匯入（`parseGrammarText` 照原樣搬）、查看題目、刪題目、刪題組。**沒有** docx 匯入（`importGrammarDocx` 要從 CDN 載 mammoth）。正式的文法題目在 Firestore，不在 app.js，所以合成版是自編的 3 個題組。發現：舊解析器遇到「題目和選項寫在同一行」時，第 2 題起會把上一題的答案「（A）」誤當題目——照舊不改，說明寫在合成題庫檔頭 |
| 帳號管理：學生帳號（新增、改姓名、改班級） | `renderAccountList` 4198、`openAddStudents` 4632、`submitAddStudents` 4663、`editAccountName` 4361、`manageStudentClass` 4453 | `#staff-accounts` | 部分（這一批）：主管新增（貼姓名、選班，學號依序編）、改姓名、改班級。合成版沒有密碼欄位；正式版帳號和密碼由 Firebase Auth 建立（`provisionStudent` 4342），畫面不顯示、不存明文 |
| 老師的班級名單（新增、移出） | `openRoster` 4726、`rosterRemove` 4767、`canTransferStudent` 4527 | `#staff-accounts`（老師登入） | 部分：老師只看自己班的學生；可以在自己的班新增、移到自己的另一班或移出（別班照舊）。**沒有**刪除帳號（`rosterDelete`、`deleteAccount`：會刪學習紀錄；**YenYu 12/24 決定暫留舊版 VocabMaster**，等正式資料層穩定後再搬，正式版要連 Auth 一起處理） |
| 老師帳號、負責的班 | `manageAdminClass` 4375、`saveAdminClasses` 4402（老師名單來自教室日誌 teachers 集合） | `#staff-accounts`（主管） | 部分：新增老師、改姓名、改負責的班。正式版的老師名單在教室日誌（bhcs-system），要一起決定 |
| 重設密碼、密碼政策 | `resetPassword` 4415、`setPasswordPolicy` 4543 | — | 還沒有：要 Firebase Auth |
| 學期升班、批次轉班、升降班 | `previewBatchTransfer` 4804、`execBatchTransfer` 4822、`upgradeStudent` 6129、`demoteStudent` 6133、`execClassTransfer` 6090 | — | 暫留舊版：YenYu 12/24 決定先在舊版 VocabMaster 做，等正式資料層穩定後再安全搬到新平台（最後統一到新平台） |
| 班級清單、自訂班級、改班名 | `renderClassList` 4929、`saveCustomClass` 4893、`deleteCustomClass` 4918、`editClassName` 5074 | — | 還沒有（合成版的班級固定 A、B、C） |
| 每日任務設定（每日字數、新字上限、開始日、測驗題數、升級門檻） | `loadSettings` 6933、`saveSettings` 6959、`editClassThreshold` 5007 | — | 還沒有：新平台只讀 vm_class_settings；老師端寫明「在 VocabMaster 調整」 |
| 手動指定今天的字 | `renderManualWordPicker` 6999、`saveTodayPlan` 7075 | — | 還沒有 |
| 主管通知（課程完成） | `renderAdminNotifications` 4155 | — | 還沒有 |
| 修復舊資料、診斷學生載入 | `repairLegacyData` 5113、`diagnoseStudentLoad` 7007、`fixRankNames` 1033 | — | 不搬：維護工具，留在舊版 |
| 老師朗讀 | （新平台才有） | `#teacher` | 新的（P0） |
| 自然拼讀老師投影、過關紀錄 | bhcs-phonics | 老師端連結 | 不搬：留在原課程頁（YenYu 決定） |

## 四、統計

- 積分來源：今日任務、逾期複習、自由測驗、文法 4 種照舊；完成課程 +50 照 YenYu 的決定不給（舊版 #73 未合併）。
- 學生端 19 項：已補回 12、部分 4（多班總覽、打怪、排名寫入、怪物圖鑑）、還沒有 2（登入與改密碼、課程完成通知）、不搬 1（補做沒做的日子，舊版已停用）。
- 老師、主管端 28 項：已補回 6、部分 6、還沒有 11（其中學期升班、批次轉班 YenYu 12/24 決定暫留舊版）、不搬 2；另有 3 項是新平台才有的（考試紀錄、新增單元、老師朗讀）。
- 這一批（P2）新補回或部分補回的：逾期複習、自由測驗、複習本測驗、文法練習（學生端 4 項）；成績匯出、學生報表、新增課程與改名、單字編輯、貼上匯入、文法題庫、學生帳號、老師名單、老師帳號（老師端 9 項）。

（逐項狀態以上面表格為準。）

## 五、還沒有做的原因（摘要）

1. **要接 Firebase Auth 或正式資料層才做得了**：登入、改密碼、重設密碼、密碼政策、刪除帳號、課程完成通知、主管通知、排名寫入 vm_rank。這一批不碰 Firebase。
2. **要外部解析器**：PDF／Word 匯入單字、docx 匯入文法（舊版從 CDN 載 mammoth、pdf.js）。
3. **會刪學習紀錄或大量改班**：刪除帳號、清空學生紀錄、學期升班、批次轉班。**YenYu 12/24 決定：這 4 項暫留舊版 VocabMaster**（涉及歷史資料），等正式資料層穩定後再安全搬到新平台，最後統一到新平台。「不得重置歷史紀錄」。
4. **還沒排到**：班級設定、手動指定今天的字、課程排序／分類／回收站、批次指派、列印、老師的複製文字範本。

## 六、資料契約（platform-12-contract，第 ① 步）

新的資料形狀和資料層方法，細節在 `docs/platform-data-contract.md`。這一步**只有資料層**，沒有畫面；舊版 VocabMaster 沒有這些功能。

| 功能（規格） | 新平台 | 狀態 / 說明 |
|---|---|---|
| 課程練習的共用單字選取 | `features/course-picks.mjs`、`views/course.mjs` | 已修：一份選取（哪一課選了哪個字）；字表取消一個字＝每一課都拿掉、畫面說；取消一組或一課只拿掉別課沒有的字；重新整理還在 |
| 單元裡每個字的角色（規格 1） | `features/contract/lesson.mjs`、`tools/import-phonics.cjs` | 資料有：40 堂每個字五選一；只有必學字算通關。畫面還沒顯示角色（字表照舊列出必學、對比、複習、例外的字；未見挑戰字不列） |
| 課的定義（目標、聲音、規則、分組、活動、通關） | 同上 | 資料有：40 堂都有；通關門檻 minRate 等老師設定。Fast Phonics 字表已收到，對照在第 ②、④ 步 |
| 國高中課程（規格 2） | `features/contract/answers.mjs`、`core/words.mjs` | 資料、判分有：版本、冊次、學部、易混淆字、老師設定的可接受答案；照例句判是純邏輯。沒有國高中的字表、沒有老師設定 accept 的畫面（合成資料層 saveWord 可以存） |
| 老師自訂任務（規格 7） | `features/contract/tasks.mjs`、`data/contract-methods.mjs` | 資料層有：任務設定（audience、多個單元）、每天一個實例（和任務同一個 transaction 建）、學生進度（伺服器時間、訂正）、逾期補做歸原日期、老師看全班；Emulator 上用真的規則測過。沒有派任務、首頁今日任務、老師追蹤的畫面（第 ② 步） |
| 每課自主練習獎勵（規格 6） | `features/contract/rewards.mjs`、`data/contract-methods.mjs` | 資料層有：設定版本（凍結副本 _v{n}）、帳本、待確認 → 確認、上限、不回扣、已確認累計在 vm_reward_totals（學習紀錄不動）；Emulator 上用真的規則測過。沒有畫面（第 ③ 步）；答對率要等伺服器批改才可信，所以一律待確認 |
| 正式資料層 | `data/firestore/contract.mjs` | 寫了、預設不開；規則複本沒有這些集合，所以 Emulator 上會被擋，邏輯用假的 Firestore SDK 測。規則在 bhcs-system 另一個 PR |

