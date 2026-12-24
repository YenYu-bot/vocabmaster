# 百宏英文學習平台：共同資料契約（第 ① 步）

2026-12-24，分支 `platform-12-contract`（從 `platform-11-details` 接著做）；**platform-13（`platform-13-align`）把這份契約和 bhcs-system 的規則對齊**（§8 是對齊時每一個不一樣的地方選了哪一種），並在 Firestore Emulator 上用真的規則跑真的資料層（`test/platform-firestore.emu.cjs`，§7）。依據：YenYu 12/24 的七項核心規格、同日核定的規劃修正（順序 ①～⑧、五類單字、每天一個任務實例、獨立獎勵帳本、老師設定的可接受答案）。

這一步只定**資料的形狀、驗證和純邏輯**，並在兩個資料層（合成資料層、正式資料層）實作同一份方法；**沒有新的畫面、沒有新的遊戲**。正式資料層（`platform/data/firestore/`）仍然只在 Firestore Emulator 上用、預設不開；沒有碰正式 Firebase、沒有發布規則、沒有部署。

集合名稱、文件 ID 格式、欄位照這份文件；規則在 bhcs-system 分支 `vocab-class-isolation-rules`（PR #5，`firestore.rules` 的「新平台資料契約」段落），測試用的複本是 `test/fixtures/bhcs-firestore.rules`（`node tools/sync-rules-fixture.cjs <bhcs-system> origin/vocab-class-isolation-rules` 同步、加 `--check` 比對）。英文平台只讀寫 `vm_` 集合，和百宏靈獸無關。

## 0. 誰是誰

| 名稱 | 意思 |
|---|---|
| 學生 | `vm_accounts/{學號}` 的 role＝student；`classes`＝在哪幾班 |
| 該班老師 | `vm_accounts/{老師帳號}.assignedClasses` 有這一班 |
| 未分班老師 | assignedClasses 是空的；對任何班都等於別班老師 |
| 主管 | admin（`admin@bhcs.local` 或 `admins/{uid}`），看全部 |

台灣日期：一律 UTC+8（沒有日光節約），**UTC 16:00 換日**（`features/contract/tasks.mjs` `twDate`）。

## 1. 課程與單元（`vm_courses`；正式版是 `vm_bundles/courses` 的 items）

課程多三個選填欄位（國高中依課本字表）：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `edition` | 文字（30 字內） | 版本：康軒、南一、翰林… |
| `volume` | 文字（30 字內） | 冊次：第 1 冊… |
| `gradeLevel` | 國小／國中／高中 | 學部（之後切換國小、國高中兩種風格用） |

`units[]` 每個單元（課）多這些欄位，舊資料沒有也能用：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `groups` | `[{rule, wordIds, sounds?}]` | 單元內的拼讀規則組（一個單元可以有好幾組）；`wordIds` 引用單字 ID（多對多，一個字一筆） |
| `roles` | `{單字ID: 角色}` | 單元裡**每個字恰好一個角色**（下表五選一）；沒有 roles 的舊單元＝每個字都是必學 |
| `challenge` | `[英文]` | 未見挑戰字：沒教過、符合本課規則的新字；**不是字庫的字、不列在字表**，答完以前不顯示拼法 |
| `goal` | 文字 | 本課學習目標 |
| `sounds` | `[聲音ID]` | 本課的字母音、拼法聲音（`letter-a-short`、`pattern-a_e`、`blend-sh`…；錄音另走授權清單） |
| `rules` | `[文字]` | 本課拼讀規則（必學字那幾組的規則名） |
| `activities` | `[活動ID]` | 這一課的活動（自然拼讀＝`name listen blend swap sort syll cut dict check` 裡這一課有的） |
| `pass` | `{stations, words:'core', minRate}` | 通關：`stations` 都做完；`minRate`（0～1）有值時，**只算必學字**的第一次答對率；目前 40 堂都是 null（原課程沒寫門檻，等老師設定） |

五類角色（`features/contract/lesson.mjs` `ROLES`）：

| 角色 | 中文 | 意思 | 算本課通關？ |
|---|---|---|---|
| `core` | 必學 | 符合本課規則、這一課要學會的字 | 算 |
| `contrast` | 對比 | 和本課規則對照的字（cap 對 cape、後面才教的拼法） | 不算 |
| `review` | 複習 | 前面教過、這一課又用到的字 | 不算 |
| `exception` | 例外 | 拼法像本課規則、唸法或規則不符的字（most、post、host） | 不算 |
| `challenge` | 未見挑戰 | 沒教過、符合本課規則的新字（只在 `challenge`，不在字表） | 不算 |

檢查：`unitDefProblems(unit, {known, activityIds})`（每個字恰好一個角色、引用的字存在、通關的站都在活動裡、words 只能是 core、有通關條件就要有必學字）；`lessonPassed(unit, {done, first})`。課程練習的字表不列 `challenge` 角色的字（`features/course-select.mjs courseUnits`）。

### 1.1 百宏自然拼讀 40 堂的換算（`tools/import-phonics.cjs`，`node tools/import-phonics.cjs <bhcs-phonics>` 重新產生 `platform/data/phonics/seg1～5.mjs`）

照原課程的標記換算，**不刪任何字**：

| 原課程的標記 | 角色 |
|---|---|
| 這一堂的拼讀規則組（fam，例：-at、a_e、bl cl fl…）、第 1～7 堂的字母圖卡字、這一堂新教的高頻字、「其他」「常用小字」 | 必學 |
| 複習課（第 8、24、38、39、40 堂）的複習字（「字母圖卡複習」「複習第 N 段」） | 必學（這幾堂的規則就是複習；通關只算必學字，標成複習就沒有字能通關）——**請 YenYu 確認** |
| 「對比」 | 對比（第 14 堂除外：這一堂的目標就是五個短母音對比，對比組＝必學） |
| 「本堂活動字」（換音、拼法分類用到、家在別堂的字） | 前面教過＝複習；後面才教＝對比 |
| 前面教過、這一堂又出現的高頻字 | 複習 |
| 陌生字救援的字（新字遷移） | 未見挑戰（放 `challenge`） |
| YenYu 12/24 指定（`ROLE_FIX`） | 第 26 堂 help、milk＝對比（-lp、-lk 不在本課字尾組合），dance＝例外（-nce 是軟 c）；第 29 堂 most、post、host＝例外（-ost 不在本課規則）；第 35 堂 blanket＝對比（前一個音節是 nk） |
| 第 13 堂 fan、fat、hat | 自動成為複習（換音梯用到、家在第 9 堂） |

每堂各角色字數在 `docs/platform-phonics-inventory.md` 的「角色」欄。必學字的拼法檢查（`features/contract/rule-patterns.mjs`，測試 `test/platform-contract-lesson.test.cjs`）：能用拼法檢查的組全部通過；**不能用拼法檢查的組**：第 8 堂（字母圖卡複習）、第 16 堂（高頻字）、第 24 堂（高頻字、複習第 3 段）、第 32、33 堂的高頻字組、第 36 堂（複合字）、第 37 堂（三音節）、第 38～40 堂（複習）。

每一組的目標聲音（`groups[].sounds`）是從字算出來的（這一組六成以上的字都有的母音、母音拼法、子音組合），不是原課程寫的；子音組合各不相同的組（bl cl fl…、st sp sk…）、高頻字、長字算不出來就是空的。

**Fast Phonics Unit 1～12 的對照還沒做**：字表和單元分組 12/24 已經收到，這一步沒有用到（照順序，第 ② 步先做一課、第 ④ 步做全部）；做的時候單元順序照 Fast Phonics、40 堂只作技能補充，角色照這一份契約標，讀音說明、中文、通關條件要 YenYu 看過。

## 2. 單字（`vm_words`；正式版 `vm_bundles/w_{課程}`、`r_{課程}` 的 words）

| 欄位 | 型別 | 說明 |
|---|---|---|
| `pos`、`ex` | 文字 | 詞性、例句（原本就有；例句 300 字內） |
| `confusables` | `[單字ID]`（最多 10） | 易混淆字（形近、義近，老師配對；不能是自己、要存在） |
| `accept` | `[英文 \| {en, inSentence:true}]`（最多 10） | 老師設定的可接受答案；**有這個欄位（可以是空的）＝這個字用契約判分** |

判分（`core/words.mjs acceptedSpellings`，看中文拼英文、聽音拼字都用）：

- 用契約的字：只收這個字（和它的拼法變體 color／colour、ax／axe）＋ `accept`；同一批裡中文一樣的別的字**不算**。accept 不會反過來算（big 收 large，不代表 large 收 big）。
- 舊資料（字上沒有 accept）照舊：同一批裡中文一樣的字也算對（VocabMaster 原本的規則）。**這是暫時的相容**：老師在課程設定 accept 以後就改照契約。
- 題目有顯示例句時（`sentence:true`）：照例句判，只收例句裡的那個字；accept 裡標 `inSentence:true` 的才另外算對（舊資料也一樣只收例句裡的字）。目前沒有畫面會顯示例句作答，這一條先是純邏輯和測試。
- 同音字的規則不變（`features/homophones.mjs`）。

合成資料：C 班的國中課程 `cX` 用契約（edition、volume、gradeLevel、accept、confusables）；C 班沒有合成學生，學生畫面不變。

### 2.1 共用單字：借字投影 `vm_bundles/r_{課程}`（platform-13）

一個字只有一筆、一個 ID，家在一門課程（`cid`）；別門課程的單元可以引用它（多對多）。以前乙班的單元引用丙班課程的 1 個字，乙班就能讀整份 `w_丙`（`_index.s` 放行，**整包外洩**）。現在：

| 文件 | 內容 | 誰讀得到 |
|---|---|---|
| `w_{課程}` | 家在這門課程的字 | 這門課程分派到的班 |
| `r_{課程}` | 這門課程的單元**借來的字**（只有用到的那幾個；字的 ID、`cid`＝家都不變） | 這門課程分派到的班（和 `w_` 同一條規則） |
| `_index` | `c` 課程版本、`w` 單字版本、**`r` 借字版本**、`s` 誰引用誰的登記 | 登入的人 |

- 讀：`getWords(課程)`＝每門課程讀 `w_` ＋ `r_`（`_index.w`、`_index.r` 有版本才讀，版本沒變不重讀）；**不再照 `_index.s` 去讀別門課程的 `w_`**（規則也不放行了）。
- 寫：`features/bundles.mjs`（匯入用：`buildBundles` 把課程、單字打包成全部的 `vm_bundles` 文件，含 `r_` 和 `_index.r`、`_index.s`）；`publishBorrowedWords(課程)`（正式資料層：一個 transaction 讀 courses、_index、家的 `w_`，寫 `r_{課程}`，同一個 transaction 把 `_index.r[課程]` 加版本；主管順便更新 `_index.s`，老師不能改 `s`）。
- 合成資料層用同一個 `borrowedWords`（`features/course-words.mjs`）每次現算，結果和以前「全部的字裡挑看得到的」一模一樣（`test/platform-bundles.test.cjs` 逐門課程比對）；百宏自然拼讀第 5 段（第 33～40 堂）的 `r_ph5` 只有被引用的字，不是第 1～4 段全部的字。
- **還沒做**：舊版 VocabMaster（app.js）改了家裡的字時不會重做引用它的課程的 `r_`（借字會是舊的）；要在 app.js 存單字包時，照 `_index.s[家]` 對那幾門課程呼叫一樣的重做。
## 3. 老師任務（欄位照規則）

### 3.1 `vm_tasks/{taskId}` 任務設定

taskId＝8～64 個英數或 `-`（**不能有底線**，實例 ID 用底線接日期）；新任務用 `t`＋16 個小寫英數。文件裡**不存 id**。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `classId` | 班級 ID | 不能有 `_`、`/`；任務的課程要分派給這一班（規則查 courses） |
| `audience` | `['*']` 或 `[學號]`（1～60） | `['*']`＝全班；否則只派給這些學生（不能混 `*`）。學生查詢一定帶 `classId ==`、`audience array-contains-any ['*', 學號]` |
| `scope` | `{type:'course'\|'unit'\|'words', courseId, unitIds?, wordIds?}` | 整門課（不帶 unitIds、wordIds）；單元（`unitIds` 1～50，一個任務可以好幾個單元）；部分單字（`wordIds` 1～300，`unitIds` 選填） |
| `lessonId` | 1～64 個英數或 `-` | 獎勵算在哪一課；`reward:true` 時必填 |
| `dailyCount` | 整數 1～30 | 每日單字量 |
| `activities` | `[{id, count}]`（1～10，不重複） | id 1～32 個英數或 `-`；題數 1～50 |
| `pass` | `{minAccuracy: 0～100 整數, needAllRequired?}` | 完成標準（首次答對率 %） |
| `startDate`、`dueDate` | YYYY-MM-DD（台灣日期） | 截止日不能早於開始日，最長一年 |
| `requireCorrection`、`reward` | true／false | 是否要訂正、是否計獎勵 |
| `repeat` | `daily` \| `once` | 每日重複、單次 |
| `createdBy`、`createdAt`、`updatedAt` | | 建立者＝老師帳號（主管＝`admin`）；時間是**伺服器時間**（規則 `== request.time`） |

改任務：只 `update` 會改的欄位（建立者、建立時間、班級規則不准改；拿掉 lessonId 用 deleteField）。不能刪（主管例外）。檢查：`taskProblems(task)`。

### 3.2 `vm_task_runs/{taskId}_{YYYY-MM-DD}` 任務實例

- 每日重複：每天一個實例（`dueDate`＝同一天）；單次：一個實例（日期＝開始日，`dueDate`＝截止日）。
- 欄位：`taskId、classId、date、dueDate、audience（抄任務的）、createdBy、createdAt（伺服器時間）`。
- **老師端和任務同一個 transaction 建**（規則用 `getAfter` 讀同一批的任務比對日期範圍、audience）：存任務時先建開始日起 31 天（`INITIAL_RUN_DAYS`），之後 `ensureTaskRuns` 一次最多補 62 天；transaction 先讀「可能還不存在」的實例，有的不動（規則：實例建了不能改、不能刪）。學生不能建。
- 注意：任務改了 audience，已經建好的實例保留建立當時的 audience（實例不能改）；之後補建的才用新的。

### 3.3 `vm_task_progress/{runId}_{studentId}` 學生進度

| 欄位 | 說明 |
|---|---|
| `runId、taskId、classId、studentId` | 哪一個實例（日期不另外存，從 runId 拆：`progressView`） |
| `status` | `notStarted`→`inProgress`→`done` 只能往前；**逾期不存**，是算出來的（`runStatus`：沒完成而且現在 ≥ 截止日隔天台灣 00:00） |
| `startedAt`、`completedAt`、`updatedAt` | **伺服器時間**；開始、完成時間寫了就不能改 |
| `firstTryRate` | 0～100 整數，完成那一次寫，**之後不能改** |
| `wrongIds` | 錯題（0～50 個） |
| `late` | 完成那一刻台灣今天 > 實例的 dueDate（規則用 request.time 算、比對）；**仍記在原日期的實例** |
| `corrected` | 完成後訂正過的字（只能是錯題裡的字，只增不減） |

事件：`{type:'start'}`、`{type:'complete', firstTryRate, wrongIds}`、`{type:'correct', ids}`。`mergeTaskProgress` 回傳要寫的形狀：第一次 `set` 整份，之後只 `update` 變的欄位（規則要開始時間和原本的一樣）。實例的日期還沒到不能寫（`not-open`）。一位學生、一天、一個任務各一份，不會用一份紀錄蓋掉所有日期。

## 4. 每課獎勵（欄位照規則）

### 4.1 `vm_reward_settings/{classId}_{lessonId}` 現行設定、`…_v{n}` 凍結副本

`classId、lessonId、version、enabled、cap（0～1000）、conditions{條件ID: {points（1～cap）, rule（說明，60 字內）, minAccuracy（0～100）}}（1～5 個）、updatedBy、updatedAt（伺服器時間）`。

- 改設定＝`version`＋1，**同一批**寫現行版本和內容一模一樣的 `_v{新版本}`（規則比對兩份相等）；舊版本副本都留著，誰都不能改、不能刪。一樣的設定不算新版本。
- lessonId 是 1～64 個英數或 `-`，不能長得像版本號（`v1`）；條件 ID 是小寫英數或 `-`。
- 該班老師、主管能改；該班學生讀得到（畫面顯示可得、已得、剩餘）。沒設定的課不給獎勵（`no-setting`）。

### 4.2 `vm_reward_ledger/{studentId}_{classId}_{lessonId}_{conditionId}` 帳本（只能新增）

| 欄位 | 說明 |
|---|---|
| `studentId、classId、lessonId、conditionId` | 一個學生一班一課一個條件**最多一筆**（文件 ID 本身擋重複領；已經有就是 update，學生不准） |
| `source`、`sourceRef` | `practice`＋`'practice'`（自主練習），或 `task`＋自己**已完成**的任務進度 ID（那個任務 `reward:true`、`lessonId` 是這一課、同一班） |
| `settingsVersion` | 領的時候的現行設定版本 |
| `amount` | ＝那一版這個條件的 `points`（規則要求一樣）；加上這一課已有的（待確認＋已確認）會超過上限就不給（`cap`），**不會只給剩下的** |
| `status` | `pending`（學生建）→ `confirmed`（該班老師或主管確認一次） |
| `createdAt`、`confirmedBy`、`confirmedAt` | 伺服器時間 |

- 任務的成果：答對率用**進度裡存的 firstTryRate**，不用畫面傳的；自主練習帶任務實例＝`task-result`（拒絕）。自主練習和任務共用同一個帳本鍵：同一個條件任務領過，自主練習就不能再領，反過來也一樣。
- 規則在建立時**不算上限**（要讀這一課其他條件的帳本）；確認時算（`byLesson[班_課]` 加上這一筆不能超過那一版的 cap）。

### 4.3 `vm_reward_totals/{studentId}` 已確認的累計

`studentId、total、byLesson{班_課: 點數}、lastLedgerId、updatedAt`。只能跟著帳本的確認一起寫（同一個 transaction：帳本 pending→confirmed、累計加上這一筆的 amount），只增不減。學生讀自己的、老師單筆讀自己班學生的。**學生的學習紀錄 `vm_users` 完全不動**（不寫 `point_ops`、`score`、`reward_total`）。沒有扣點、刪帳本的動作（不回扣）；上限改小以後，已得的照算，剩餘是 0。

目前所有獎勵都是「待確認」→ 老師確認才算正式英文積分（伺服器批改上線前，YenYu 12/24 決定）。這一步沒有獎勵的畫面。

## 5. 資料層方法（`platform/data/contract-methods.mjs`，兩個資料層同一份）

| 方法 | 誰能用 | 讀寫（正式資料層） |
|---|---|---|
| `saveTask(task)` | 該班老師、主管 | transaction：讀任務（可能不存在）、要建的實例 → 寫任務＋31 天內還沒有的實例 |
| `ensureTaskRuns(taskId, from, to)` | 該班老師、主管 | transaction：讀任務、實例 → 補建（最多 62 天） |
| `listTasks(classId)` | 該班老師、主管（where classId）；該班學生（where classId＋audience） | 查 vm_tasks |
| `myTaskRuns(studentId, classId)` | 學生本人、在這一班 | 查自己的任務、自己的進度（where studentId） |
| `commitTaskProgress(runId, studentId, event)` | 學生本人、實例派給他 | transaction：讀實例、進度 → mergeTaskProgress → set／update |
| `listRunProgress(runId)` | 該班老師、主管 | 讀實例；查進度（where classId＋runId）；全班名單 |
| `saveRewardSetting(classId, lessonId, s)` | 該班老師、主管 | transaction：讀現行 → 寫現行＋`_v{n}` |
| `getRewardSetting(classId, lessonId, version?)` | 該班老師、主管、該班學生 | 讀現行或某一版 |
| `claimReward(claim)` | 學生本人、在這一班 | 查自己的帳本；transaction：讀設定、這一課每個條件的帳本、（任務）進度＋任務 → decideClaim → 建一筆待確認 |
| `confirmReward(ledgerId)` | 該班老師、主管 | transaction：讀帳本、那一版的副本（上限）、累計 → 帳本 update＋累計 set |
| `listRewardLedger(classId, {lessonId, studentId})` | 老師、主管（where classId）；學生只看自己的（where studentId） | |
| `lessonRewards(studentId, classId, lessonId)` | 學生本人 | 本課可得、已得、待確認、剩餘 |
| `getRewardTotals(studentId)` | 學生本人；老師、主管 | 讀 vm_reward_totals |
| `publishBorrowedWords(courseIds)` | 老師（自己班的課程）、主管 | §2.1 |

store 介面：`get`、`query(集合, [[欄位, '=='｜'array-contains-any', 值]…])`、`tx`（`t.get/set/update`，**先讀完才能寫**，合成資料層和測試用的假 SDK 也照這個擋）。寫入的 `SERVER_TIME`、`DELETE_FIELD`（`features/contract/server-time.mjs`）由 store 換成 serverTimestamp()／deleteField()（合成資料層＝那一刻的 now()／拿掉鍵）；讀回來的時間一律是毫秒。

**讀不存在的文件**：transaction 先讀後寫，常常讀到還沒有的實例、進度、設定、帳本。規則對不存在的文件只回答「沒有」（`vmNoDoc`）：任務＝有班的老師、主管；實例、設定＝也包括學生；進度、帳本＝文件 ID 裡的學號是自己的學生。

**權限的快取**：登入的人（學生的 classes、老師的 assignedClasses）是登入那一刻讀的。老師改班、學生移班以後，畫面上的身分是舊的，資料層的檢查會過，**規則照樣擋**（規則每次讀 vm_accounts；Emulator 測過：移出甲班後寫進度、領獎勵、查任務，老師改到乙班後看甲班進度、改獎勵，都是 permission-denied → AccessError reason＝rules）。

## 6. 規則能擋的、要等伺服器批改的

| 不變的條件 | Firestore 規則擋得住？ |
|---|---|
| 集合名稱、文件 ID 格式、欄位白名單 | 擋得住（Emulator 測過） |
| 只有該班老師、主管能寫任務、實例、設定；學生不能建實例；未分班老師什麼都不能做 | 擋得住 |
| 學生只讀派給自己的任務、只寫自己的進度、只讀自己的帳本、累計 | 擋得住（查詢要帶班級／學號，整個集合不能列） |
| 進度只能往前、完成後首次答對率、錯題、時間不能改、只能寫原日期的實例、日期到了才能寫 | 擋得住 |
| `late`、`completedAt`、`startedAt`、`createdAt` 是真的時間 | 擋得住（伺服器時間＋規則算 late） |
| 帳本：只能建 pending 一次、金額＝那一版的點數、用現行版本、任務來源要是自己完成的計獎勵任務 | 擋得住 |
| 每課上限 | 確認時擋得住（累計 ≤ 那一版的 cap）；建立時不擋（學生可以硬建一筆超過上限的待確認，老師確認不了） |
| 確認只能一次、只有該班老師、主管，同一次加累計而且就是這一筆的金額；不回扣 | 擋得住 |
| 不能改 point_ops、score（獎勵不走舊積分） | 擋得住 |
| 共用單字只拿到用到的字 | 擋得住（r_、w_ 只照課程的班放行；_index.s 不放行） |
| **答對率、錯題、通關、領獎勵的條件真的達成** | **擋不住**：批改在學生的瀏覽器，學生可以傳假的 firstTryRate。要等伺服器出題、批改（Emulator 先做、量成本，YenYu 再決定 Blaze）；在那之前獎勵一律待確認、老師確認才算 |

## 7. 驗證（platform-13）

- `node --test test/*.test.cjs`：207 項（新增 `platform-bundles.test.cjs`、任務文件的形狀；任務、獎勵、資料層的測試改成新欄位）。
- `test/platform-firestore.emu.cjs`：Firestore＋Auth Emulator，**真的資料層對真的規則**（複本＝bhcs-system `vocab-class-isolation-rules` 的 commit），25 個情境：原本 15 個（登入、讀取次數、P0 200＋70＋50＝320、同時交卷、存檔失敗、同時寫、文法、考試一次、跨班、換帳號、watchUser、老師只讀自己班、排名、嚴格模式關著的 P0）＋任務（建任務＋實例、學生讀自己的、進度只能往前、逾期補做、同時完成、老師看全班）、獎勵（設定＋副本、領一次、同時領、任務／自主練習不重複、確認一次、偽造累計、上限、不回扣、學習紀錄不動）、借字 r_、列出／查詢的拒絕、移班改班以後。
- bhcs-system：`test/*-rules.cjs` 21 個全部通過（`vocab-tasks-rewards-rules.cjs` 60 允許、142 拒絕）。

## 8. 對齊時選了哪一種（platform-12 資料層 ↔ bhcs-system 規則）

| 不一樣的地方 | 選了 | 為什麼 |
|---|---|---|
| 派給誰：`studentIds`（1～200）↔ `audience`（`['*']` 或 1～60） | **audience**（規則） | 學生查詢可以用 `array-contains-any ['*', 學號]` 讓規則擋，studentIds 沒有「全班」的值就查不了 |
| 範圍：`scope.kind`＋`unitIds` ↔ `scope.type`＋`unitId`（一個） | **type**（規則的名字）＋**unitIds**（改規則） | 一個任務要能同時指定好幾個單元（例：第 38、40 堂一起），規則照樣擋得住（清單 1～50、不重複） |
| 部分單字上限 500 ↔ 300 | **300**（規則） | |
| 完成標準 `minFirstTryRate` 0～1 ↔ `minAccuracy` 0～100 整數 | **minAccuracy**（規則） | 整數規則好比對，不會有小數誤差 |
| 任務 ID `t`＋16 ↔ 8～64 個英數或 - | **規則的格式**；新任務照舊產生 `t`＋16（是它的子集） | |
| `lessonId`：資料層沒有 ↔ 規則要（計獎勵時） | **lessonId**（規則） | 任務成果領獎勵時要知道算在哪一課 |
| 文件裡的 `id`、`updatedBy`、進度的 `date` | **不存**（規則白名單沒有） | id 是文件 ID；date 從 runId 拆 |
| 實例：資料層另外建 ↔ 規則要和任務同一批（getAfter） | **同一個 transaction**（規則）；實例多存 `audience`、`createdBy` | 學生讀實例時規則只看實例本身 |
| 進度狀態 `not-started`／`in-progress` ↔ `notStarted`／`inProgress` | **camelCase**（規則） | |
| 時間：裝置時間 ↔ 伺服器時間 | **伺服器時間**（規則） | 學生改不了完成時間、late |
| 首次答對率 0～1 ↔ 0～100 整數；錯題上限 100 ↔ 50 | **0～100、50**（規則） | |
| 訂正：資料層沒有 ↔ 規則有 `corrected` | **corrected**（規則），資料層加 `correct` 事件 | 任務可以要求訂正 |
| 獎勵設定：`conditions[{id,label,amount,minFirstTryRate}]`（1～10）＋文件裡的 `versions` ↔ `conditions{id:{points,rule}}`（1～5）＋凍結副本 `_v{n}` | **map＋points＋rule＋`_v{n}`**（規則）；**加 `minAccuracy`（改規則）** | 副本規則擋得住「舊版本不能改」；沒有門檻學生端不知道什麼時候可以領，門檻要跟著版本走 |
| 帳本：`source{kind:self/task, runId}`、`resultId`、`settingVersion`、裝置時間 ↔ `source`＋`sourceRef`、`settingsVersion`、伺服器時間 | **規則的欄位**；不存 resultId | 規則要用 sourceRef 讀那一份進度確認是自己完成的 |
| 金額：超過上限只給剩下的 ↔ 金額＝那一版的 points | **＝points**（規則）；會超過上限就不給 | 規則才能比對金額；只給剩下的要讀整課的帳本 |
| 已確認累計：`vm_users.reward_total` ↔ `vm_reward_totals/{學號}` | **vm_reward_totals**（規則） | 學生的學習紀錄完全不動；規則能比對同一次確認加的金額 |
| 讀不存在的文件：資料層的 transaction 要讀 ↔ 規則用 resource.data 會出錯被拒 | **改規則（vmNoDoc）** | 先讀後寫才能擋重複、補實例；只回答「沒有」，誰能問照文件 ID |
| 共用單字：照 `_index.s` 讀別門課程整份 `w_` ↔ 規則只放行 `w_`／`r_` 自己課程的 | **r_**（規則） | 整包外洩（P0） |

## 9. 沒做、沒驗證

- 沒有任務、獎勵的畫面（第 ②、③ 步）；首頁還沒有「老師交辦的今日任務」。實例的字（每天練哪幾個字）還沒定，第 ② 步和今日任務一起做。
- 舊版 VocabMaster（app.js）改單字時不會重做 `r_`（§2.1）；正式資料層的課程編輯本來就還沒有（unimplemented）。
- 正式 Firestore 的規則一次最多讀 20 份文件（batch、transaction）：Emulator 不擋這個上限。存任務時一個 transaction 建 31 個實例，每個實例的規則都讀老師帳號、任務（同一份文件應該只算一次，**正式專案沒驗證**）；不行的話把 `INITIAL_RUN_DAYS` 調小、分批補。
- 裝置時鐘和伺服器差很多時，剛過台灣午夜完成的 `late` 可能算錯 → 規則擋下來（不會存錯），等時鐘對上再存就過；沒有在畫面上處理。
- 40 堂的 `pass.minRate` 都是 null；國高中課程還沒有真的字表（只有合成的 cX）；Fast Phonics Unit 1～12 的對照還沒做。
- 全校前 30 名的排名查詢（`vm_rank` limit 30）還是讀得到別班學生的遮名摘要（bhcs-system 測試列為「NOT FIXED」）。
