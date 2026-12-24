# 百宏英文學習平台：共同資料契約（第 ① 步）

2026-12-24，分支 `platform-12-contract`（從 `platform-11-details` 接著做）；**platform-14（`platform-14-p0`）照 YenYu 12/24 18:16 的審查修四個 P0（§10，優先於前面各節的舊寫法）**；**platform-13（`platform-13-align`）把這份契約和 bhcs-system 的規則對齊**（§8 是對齊時每一個不一樣的地方選了哪一種），並在 Firestore Emulator 上用真的規則跑真的資料層（`test/platform-firestore.emu.cjs`，§7）。依據：YenYu 12/24 的七項核心規格、同日核定的規劃修正（順序 ①～⑧、五類單字、每天一個任務實例、獨立獎勵帳本、老師設定的可接受答案）。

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

> platform-14：借字要記從哪一版的家建的（`src`），家的字改了、刪了的同步流程，舊版 app.js 的相容性——**以 §10.4 為準**。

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

> platform-14：實例建立時凍結當時的任務內容（`spec`），改任務只改明天以後的實例、要留修訂紀錄，取消要明寫——**以 §10.1 為準**，下面是 platform-13 的寫法。

- 每日重複：每天一個實例（`dueDate`＝同一天）；單次：一個實例（日期＝開始日，`dueDate`＝截止日）。
- 欄位：`taskId、classId、date、dueDate、audience（抄任務的）、createdBy、createdAt（伺服器時間）`。
- **老師端和任務同一個 transaction 建**（規則用 `getAfter` 讀同一批的任務比對日期範圍、audience）：存任務時先建開始日起 31 天（`INITIAL_RUN_DAYS`），之後 `ensureTaskRuns` 一次最多補 62 天；transaction 先讀「可能還不存在」的實例，有的不動（規則：實例建了不能改、不能刪）。學生不能建。
- 注意：任務改了 audience，已經建好的實例保留建立當時的 audience（實例不能改）；之後補建的才用新的。

### 3.3 `vm_task_progress/{runId}_{studentId}` 學生進度

> platform-14：訂正只能是原錯題、只增不減；「測驗完成」和「任務全部完成」分開——**以 §10.2 為準**。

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

> platform-14：自主練習要有作答證據（`vm_practice_attempts`），老師可以駁回、學生可以用新證據重送，確認要開關——**以 §10.3 為準**。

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

> platform-14：改成一班一份 `{studentId}_{classId}`（老師只讀自己班）＋只有學生本人、主管讀得到的總覽 `{studentId}`；總點數的定義見 §10.3.5——**以 §10.3、§10.4 為準**。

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

## 10. platform-14：四個 P0 修正（YenYu 12/24 18:16 審查；優先於前面各節）

分支 `platform-14-p0`（從 `platform-13-align`）；規則在 bhcs-system `vocab-class-isolation-rules`（PR #5）同一段落。照審查的工作限制：**先改這份契約 → 每一項先寫重現缺陷的失敗測試（另一個 commit）→ 再修到通過**；VocabMaster 程式和 bhcs-system 規則分開 PR，`test/fixtures/bhcs-firestore.rules` 從 bhcs-system 修好的那一個 commit 同步。沒有新畫面、新教材、新遊戲；不進第 ② 步。和靈獸無關。

### 10.1 P0-1：任務實例凍結當時的任務內容

**缺陷**：`vm_task_runs` 只存日期、對象，學生作答、批改、領獎勵都回頭讀「現在的」任務設定；老師一改任務（A 單元 → B 單元、題數、門檻），已經開始、完成、逾期待補的實例跟著變。

**任務設定 `vm_tasks`** 多一個 `version`（整數）：新建＝1，每一次修改＝原本的＋1（規則比對）。修改時 `repeat` 不能改；`startDate` 只有在原本、新的開始日都還沒到（台灣日期 > 今天）時才能改。

**實例 `vm_task_runs/{taskId}_{YYYY-MM-DD}`** 多 `spec`（建立那一刻抄任務、之後不跟著任務變）：

| `spec` 欄位 | 說明 |
|---|---|
| `taskVersion` | 抄的是任務的第幾版（規則：＝任務的 version） |
| `scope`、`lessonId`（選填）、`dailyCount`、`activities`、`pass`、`requireCorrection`、`reward` | 和那一版任務一模一樣（規則逐欄比對同一批的任務 getAfter） |
| `wordIds` | **這一天要練的字（1～dailyCount 個、不重複）**，建立實例時就算好存起來（`features/contract/tasks.mjs dailyWords`）；範圍是部分單字時規則另外檢查都在 `scope.wordIds` 裡 |

- 每日的字：題庫＝範圍的字照課程順序（整門課＝每個單元的字表接起來；單元＝`unitIds` 的順序；部分單字＝`scope.wordIds`；不含未見挑戰字，`features/course-select.mjs courseUnits`），第 n 天（開始日＝第 0 天）從第 `n × dailyCount` 個字開始取 `dailyCount` 個，取到尾端接回開頭（題庫比每日字數少就是全部）。單次任務＝第 0 天。**算好就存進實例**：之後教材改了（加字、刪字、改單元），已經建好的實例的字不變，作答、成績照實例。
- **作答、批改都用實例的 spec**：完成時規則檢查錯題都在 `spec.wordIds` 裡；是否達標 `passed`＝首次答對率 ≥ `spec.pass.minAccuracy`；要不要訂正看 `spec.requireCorrection`；用任務成果領獎勵看 `spec.reward`、`spec.lessonId`（不看現在的任務）。
- **改任務只影響明天以後（台灣日期 > 今天）的實例**：今天、以前的實例（不管有沒有人開始、完成、逾期待補）一律不動——規則：實例日期 ≤ 台灣今天就不能改。明天以後的實例（還不可能有人作答：規則要台灣今天 ≥ 實例日期才能寫進度）用**明寫的修訂**換成新的一版：`spec` 換成新版本、`revisions['v'+舊版本]` 加一筆 `{by, at: 伺服器時間, wasCancelled}`（map，只增不減，規則比對；用 map 是因為 Firestore 陣列裡不能放伺服器時間），不會默默改歷史。
- **取消**：明天以後的實例可以取消——`cancelled: {by, at, reason: 'outOfRange'（改任務以後不在新的日期範圍）| 'teacher'（老師取消這幾天）}`，其他欄位不動。取消過的實例不能寫進度；之後延長日期又用到那一天時，用修訂把它恢復（`wasCancelled: true` 記在修訂紀錄裡）。
- 資料層：`saveTask` 改任務時同一個 transaction 寫任務（version＋1）、修訂明天以後已經建好的實例、取消不在新範圍的、補建新範圍裡還沒有的（新的實例一律用新版本）；`cancelRuns(taskId, dates)` 取消指定的明天以後的實例。學生的今日任務、逾期待補（`myTaskRuns`）改成**讀實例本身**（查 `vm_task_runs` where classId、audience），不再從任務設定推算；取消的不列。
- 台灣時間跨午夜、逾期補做：補做寫在原日期的實例（late），用的是那個實例的 spec。
- 驗收（審查的案例，三層都測）：老師派 A 單元（每日 3 字、門檻 80）→ 學生今天做到一半 → 老師改成 B 單元、每日 2 字、門檻 50 → 學生今天接著做完：字、門檻照 A（首次答對率 60 → 沒達標）；隔天補做昨天的：照 A；明天的實例：B（修訂紀錄有 v1）；新的任務：B。規則直接改今天實例的 spec、取消今天的實例、建一個 spec 和任務對不上的實例都拒絕。

### 10.2 P0-2：訂正紀錄

**缺陷**：規則只檢查 `corrected` 的形狀和「完成後只能改 corrected」，所以可以訂正一個不是錯題的字、把訂正過的字拿掉、整份覆寫；也沒有「要求訂正的任務還沒訂正完」的區分。

| 欄位 | platform-14 的規定（規則擋） |
|---|---|
| `corrected` | 只在完成以後的更新出現；**每個字都在原本的 `wrongIds` 裡**、不重複、至少 1 個；**只能在後面加**（新的 corrected 前面那一段＝原本的 corrected，不能拿掉、換掉、重排） |
| `wrongIds`、`firstTryRate`、`completedAt`、`startedAt`、`late`、`classId`、`taskId`、`runId`、`studentId`、`taskVersion`、`passed` | 完成以後都不能改 |
| `taskVersion` | ＝實例 `spec.taskVersion`（這一份進度照哪一版批改） |
| `passed` | 完成時寫：首次答對率 ≥ 實例的門檻 |
| `fullyDone` | 完成時寫，之後只能 false → true：**＝不要求訂正，或錯題全部訂正過**（規則比對 `spec.requireCorrection`、wrongIds ⊆ corrected） |
| `fullyDoneAt` | `fullyDone` 變成 true 的那一次寫伺服器時間，之後不能改 |

- 「測驗已完成」＝`status: 'done'`；「任務全部完成」＝`fullyDone: true`。要求訂正而錯題還沒訂正完：畫面、老師端的狀態是 `needsCorrection`（`runStatus`），**不算完成老師的要求**；訂正過了截止日照樣記在原實例（`fullyDoneAt` 比截止日晚就是晚訂正）。
- 資料層的 `correct` 事件：不是錯題的字回 `not-wrong`、已經訂正過的回 `nothing`；寫入一律是「原本的 corrected ＋ 新的」。
- 驗收（Emulator，規則本身擋，不只是前端）：錯 cat、bat → 訂正 cat ✓ → 再加 bat ✓（fullyDone 變 true）；換成別的字、拿掉 cat、改原錯題都被拒。

### 10.3 P0-3：獎勵帳本、作答證據、老師確認

**缺陷**：自主練習的 `sourceRef` 是固定的 `'practice'`，老師沒有東西可以核對；沒有駁回；確認沒有開關（試跑會寫正式新積分）；總點數的定義沒寫。

#### 10.3.1 作答證據 `vm_practice_attempts/{studentId}_{attemptId}`

一次符合條件的自主練習存一份，**學生只能建一次、之後誰都不能改、不能刪**（主管也不刪）。

| 欄位 | 說明 |
|---|---|
| `attemptId`（文件 ID 的後半） | `a`＋15～31 個小寫英數，資料層產生，唯一 |
| `studentId`、`classId` | 自己、自己現在在的班 |
| `courseId`、`unitIds`（0～20）、`lessonId` | 練的課程（要分派給這一班，規則查 courses）、單元、算在哪一課 |
| `activityId` | 哪一個活動（1～32 個英數或 -） |
| `questionCount` | 題數 1～200 |
| `firstTryRate` | 首次答對率 0～100 |
| `wrongIds` | 錯題（0～50 個、不重複，不超過題數） |
| `durationSec`（選填） | 作答秒數 0～86400 |
| `submittedAt` | 伺服器時間 |

讀：學生本人（查詢帶 studentId）、該班老師（查詢帶 classId）、主管。**答對率、錯題仍是學生端算的**（伺服器批改之前）：規則只擋形狀、本人、班級、課程分派，所以要老師人工核對。

#### 10.3.2 帳本 `vm_reward_ledger/{studentId}_{classId}_{lessonId}_{conditionId}`

- **穩定的唯一鍵＝學生＋班級＋課＋條件**（文件 ID）。設定版本 `settingsVersion`、實發金額 `amount` 是欄位，不是鍵：改設定版本、換成任務成果、重送、兩個分頁、做了幾百次別的活動，都還是同一筆，**不能再領第二次**（不靠 point_ops：那只留最近 300 筆）。
- `source`＋`sourceRef`：`practice`＋**作答證據 ID**（規則：證據是自己的、同一班、同一課、首次答對率 ≥ 條件的 minAccuracy）；`task`＋自己已完成的任務進度 ID（規則：進度的首次答對率 ≥ 條件、**實例的 spec**：reward＝true、lessonId＝這一課）。
- `usedRefs`：用過的證據（建立時＝[sourceRef]，只增不減）。
- 狀態：`pending`（學生建）→ `confirmed`（該班老師或主管，一次，之後永遠不能再變）或 `rejected`（該班老師或主管：`rejectReason` 1～200 字、`rejectedBy`、`rejectedAt` 伺服器時間）。
- **駁回後重送**：學生用**新的證據**（sourceRef 不在 usedRefs 裡）把 `rejected` 改回 `pending`（update，`createdAt` 不變、駁回欄位拿掉）；被駁回的那一次整筆搬進 `history`（`{source, sourceRef, settingsVersion, amount, rejectedBy, rejectedAt（毫秒）, rejectReason}`，最多 20 筆，只增不減，規則逐欄比對；陣列裡不能放伺服器時間，所以駁回時間存毫秒），金額、版本照現行設定重算，`resubmittedAt`＝伺服器時間。**已確認的不能重送**（鍵一樣，狀態不是 rejected）。
- 上限：建立時資料層擋（待確認＋已確認＋這一筆 > 上限就不給，駁回的不算）；確認時規則擋（這一班這一課已確認的 ≤ 那一版的 cap）。

#### 10.3.3 確認＝同一個 transaction

確認一筆（pending → confirmed）**同一個 transaction**一定要一起寫，規則逐一比對金額：
1. 帳本：`status`、`confirmedBy`、`confirmedAt`；
2. 這一班的累計 `vm_reward_totals/{studentId}_{classId}`：`total`、`byLesson[課]` 各加這一筆的 amount（不能超過那一版的 cap）、`lastLedgerId`＝這一筆；
3. 學生的總覽 `vm_reward_totals/{studentId}`：`total` 加 amount、`lastLedgerId`；
4. 排名摘要 `vm_rank/{studentId}`（有的話）：`rewardTotal`＝總覽的新 total。

**確認要開關**：`vm_settings/class_progress_rollout.rewardConfirm`＝true 才能確認（預設關；這一步不開）。伺服器批改上線前、試跑時開關關著：所有自主獎勵都只有待確認，不寫正式新積分；Emulator 測試裡才打開。

#### 10.3.4 不重算

舊積分（`vm_users.score`、`point_ops`）、歷史資料一律不重算、不搬、不改；獎勵不寫 vm_users。上限改小不回扣。

#### 10.3.5 總點數：一個定義

**英文平台總點數＝舊積分 `vm_users.score`（原樣）＋已確認獎勵 `vm_reward_totals/{學號}.total`。** 顯示、排名都用這一個數：

- 資料層 `pointsOverview(studentId)`（學生本人、主管）回 `{legacy, rewards, total}`。審查的固定案例：原本 200 → 申請 30（待確認）仍是 200 → 確認一次 230。
- 排名摘要 `vm_rank` 多 `rewardTotal`，**永遠等於總覽的 total**（規則：學生寫排名時 rewardTotal 要等於總覽的 total；確認時同一個 transaction 改）；班級排名、全校前 30 的分數＝`score + rewardTotal`（`features/rank.mjs rankRows`）。本週排名照舊只算舊積分本週多的（weekBase 只跟 score）。
- 已知限制：全校前 30 的查詢照舊用 `score` 排序取 30 筆再照總點數排，舊積分剛好在 30 名外、加上獎勵會進前 30 的人不會出現（獎勵有每課上限，差距小；伺服器端排名時再修）。
- 畫面：這一步沒有獎勵的畫面，畫面也確認不了獎勵，所以「我的學習」顯示的正式積分＝舊積分＝總點數；第 ③ 步做獎勵畫面時改用 `pointsOverview`。
- **舊版 app.js** 只顯示 `score`、`syncRank` 整份覆寫 vm_rank（沒有 rewardTotal）：有已確認獎勵的學生，舊版的排名寫入會被規則擋、舊版畫面少算獎勵 → 列為發布前的相容性依賴（§10.5）；在那之前不能有正式的確認（開關關著）。

### 10.4 P0-4：班級權限、共用單字投影

#### 10.4.1 已確認累計分班

`vm_reward_totals/{studentId}`（platform-13）裡有所有班的 `byLesson`，跨班學生的任一班老師單筆讀就看得到別班的明細。改成：

| 文件 | 內容 | get | list／查詢 |
|---|---|---|---|
| `{studentId}_{classId}` | `studentId、classId、total、byLesson{課: 點數}、lastLedgerId、updatedAt` | 學生本人、**這一班**的老師、主管 | 學生 where studentId＝自己；老師 where classId＝自己的班；主管 |
| `{studentId}`（總覽） | `studentId、total、lastLedgerId、updatedAt`（沒有分班明細） | **只有學生本人、主管** | 只有主管 |

老師看得到的總數只有排名摘要上的 `score + rewardTotal`（和舊積分一樣是整個帳號的合計，沒有分班明細）。

#### 10.4.2 權限總表（規則；每一格都有 Emulator 測試，`test/vocab-p0-contract-rules.cjs`）

| 集合 | 該班老師 | 別班老師、未分班老師 | 學生本人（在這一班） | 別班學生、同班別人 | 主管 |
|---|---|---|---|---|---|
| vm_tasks | 讀、查（where classId）、建、改（version＋1） | 全拒 | 讀、查派給自己的（classId＋audience） | 拒 | 全部（含刪） |
| vm_task_runs | 讀、查、建、修訂／取消明天以後的 | 全拒 | 讀、查派給自己的；不能寫 | 拒 | 全部 |
| vm_task_progress | 讀、查（classId）；不能寫 | 全拒 | 讀、查自己的；照 §10.2 寫自己的 | 拒 | 讀、查；不能替學生寫 |
| vm_practice_attempts | 讀、查（classId）；不能寫 | 全拒 | 讀、查自己的；建一次 | 拒 | 讀、查 |
| vm_reward_settings | 讀、查、改（版本） | 全拒 | 讀、查自己班的 | 拒 | 全部（不刪） |
| vm_reward_ledger | 讀、查（classId）、確認、駁回 | 全拒 | 讀、查自己的；建、駁回後重送 | 拒 | 讀、查、確認、駁回（不刪） |
| vm_reward_totals 分班 | 讀、查自己班的 | 全拒 | 讀、查自己的 | 拒 | 全部讀 |
| vm_reward_totals 總覽 | 拒 | 拒 | 讀自己的 | 拒 | 讀 |

整個集合不帶條件的列出：只有主管。讀不存在的文件只回答「沒有」（vmNoDoc，照文件 ID 的學號）。移班、改班以後規則每次重讀 vm_accounts：畫面上的身分是舊的也照樣擋。

#### 10.4.3 共用單字投影 `r_` 的完整流程

一個字一筆、家在一門課程（`w_{家}`）；別門課程的單元借它時，借的課程有一份唯讀投影 `r_{課程}`，只有用到的字。

| 文件欄位 | 說明 |
|---|---|
| `r_{課程}.src` | **建這份投影時每個家的單字版本** `{家: _index.w[家]}` |
| `r_{課程}.ver`、`_index.r[課程]` | 投影的版本 |

- **建立**：匯入（`features/bundles.mjs buildBundles`）或 `publishBorrowedWords(課程)`：一個 transaction 讀 courses、_index、這門課程借的每個家的 `w_`，寫 `r_`（含 `src`）、`_index.r` 加版本（主管順便更新 `_index.s` 登記）。
- **家的字改了**：`updateHomeWords(家, {單字ID: 欄位})`（正式資料層）——**同一個 transaction** 寫 `w_{家}`（版本＋1、`_index.w[家]`），並重做 `_index.s[家]` 登記的每一門借的課程裡**這個人有權寫的** `r_`（換成新的中文、拼法，`src[家]`＝新版本、`_index.r` 加版本）。別班的課程（老師沒權寫）不重做 → 那份 `r_` 變成**過期**，回報 `stale: [課程]`，要那一班的老師或主管 `publishBorrowedWords`。
- **家的字刪了**：`deleteHomeWords(家, [單字ID])`——同一個 transaction 從 `w_{家}` 拿掉、從每一門課程的單元（groups.wordIds、roles）拿掉、從每一份借它的 `r_` 拿掉。**老師**只有在借它的課程全都在自己班時才能刪（否則 `shared-in-use` 拒絕，請主管刪）；主管一次全部處理。
- **讀（不會拿到舊的中文、拼法）**：`getWords` 讀 `r_` 時比對 `src[家]` 和 `_index.w[家]`：家的版本比投影新（或投影沒有 src）＝**過期，整份不用**（那幾個借來的字先不出現，`staleBorrowed()` 回報哪幾門課程），不會拿舊的字給學生。`_index` 60 秒內不重讀（重新整理、`clearCache` 就重讀）：家剛改的 60 秒內，已經開著的畫面可能還是舊的——這是快取的已知限制。
- **不會整包外洩**：`w_`、`r_` 都只照「這門課程分派給哪一班」放行；`_index.s` 只是登記，不放行讀取。
- 限制：老師發布借字要讀家的 `w_`；`teacherContentByClass` 開關打開以後，老師讀不到別班課程的 `w_`，借別班的字只能由主管發布（開關現在關著，這一步沒改）。
- **版本同步**：`w_` 的版本只增不減（`_index.w` 不能拿掉鍵）；`r_` 的 `src` 只記建的時候，所以只要家改過、投影沒重做就一定判成過期。

#### 10.4.4 舊版 VocabMaster（app.js，origin/main）的相容性

看過 `app.js` 的教材寫入：`bundleWrite`／`flushBundles`（改字、刪字、刪課程）和 `saveVocabularyImport`（匯入）**只寫 `w_{課程}`、`courses`、`_index.w`、`_index.c`，完全不知道 `r_`**；學生端只讀自己班課程的 `w_`，讀不到借來的字。所以：

1. 舊版改了家裡的字 → 新平台把借它的 `r_` 判成過期、不顯示（安全，但別班會少了那幾個字，要重新發布）；
2. 舊版刪了字、刪了課程 → 單元裡還引用著、`r_` 還留著舊的字（新平台判過期不用，但沒有清掉）；
3. 舊版 `syncRank` 整份覆寫 `vm_rank`、沒有 `rewardTotal` → 有已確認獎勵的學生寫排名會被拒；舊版只顯示 `score`。

**發布前的必要依賴**（另開 VocabMaster 相容性 PR，這一步沒有改 app.js）：舊版存單字包（改、刪、匯入、刪課程）時照 `_index.s[家]` 同一批重做或清掉借它的 `r_`、刪字時從單元拿掉；`syncRank` 保留 `rewardTotal`（merge 或帶上總覽的值）；舊版顯示的積分改成 §10.3.5 的總點數（或在舊版下線前不開確認）。**在這個相容性 PR 驗收以前，bhcs-system PR #5 的規則不能照現在的樣子發布。**

### 10.5 規則能擋的、擋不住的（platform-14 更新）

| 不變的條件 | 規則？ |
|---|---|
| 實例的 spec 和建立那一版任務一致、今天以前的實例不能改、修訂只增不減、取消只能明天以後 | 擋得住 |
| 每日的字是不是真的照範圍、照順序取（整門課、單元） | **擋不住**（規則讀不到單元的字表；部分單字的範圍有檢查子集）。只有該班老師、主管能建實例 |
| 錯題 ⊆ 實例的字、訂正 ⊆ 錯題、訂正只增不減、完成後欄位不變、fullyDone 的算法 | 擋得住 |
| 自主練習領獎勵要有自己的、同班同課、答對率夠的證據；任務來源照實例 spec；駁回重送要新證據、留歷史；確認一次、要開關、四份文件同一次 | 擋得住 |
| 證據裡的答對率、錯題是真的 | **擋不住**（學生端算）→ 老師人工核對、確認開關關著，等伺服器批改 |
| 跨班老師讀不到別班明細、總覽只有本人和主管 | 擋得住 |
| `r_` 的內容和家一致 | **擋不住**（規則不能逐字比對）→ 資料層用 `src` 版本判過期、不用；舊版 app.js 要相容性 PR |
| 全校前 30 讀得到別班學生的遮名摘要 | 已知限制（照舊，不改產品需求） |
| 正式專案一次 transaction 最多 20 份規則讀取（Emulator 不擋） | **沒驗證**：存任務一次修訂／建 31 個實例（同一份任務、同一個帳號，應只算一次）、確認一次讀 7～9 份不同的文件 |
| 一份文件的規則最多算 1000 個運算式 | Emulator 有擋：確認獎勵的規則一開始超過（重送過的帳本確認被拒），已經把金額比對拆給兩份累計自己的規則；Emulator 對**被拒的**任務寫入仍記錄「超過 1000」（產生說明時），允許的路徑都在限度內。正式專案的計法沒驗證 |

### 10.6 驗證（platform-14）

- 先失敗的測試（另外的 commit，在 platform-13 的程式和規則上跑）：
  - bhcs-system `6592ef0` `test/vocab-p0-contract-rules.cjs`：在 `889dbc9` 的規則上第一個失敗＝`[P0-1 任務實例] expected DENY: 舊形狀：任務沒有 version、實例沒有 spec — Expected request to fail, but it succeeded.`；`REPORT_ALL=1` 列出 79 個和契約不一樣的地方（P0-1 13、P0-2 8、P0-3 34、P0-4 24），例如 `[P0-4 權限] expected DENY: 乙班老師讀跨班生的總覽（含甲班） — … succeeded`。
  - VocabMaster `635da7b`：`test/platform-contract-p0.test.cjs` 8 項全部失敗（`dailyWords is not a function`、`ad.recordPracticeAttempt is not a function`、排名、借字 src 的比對）；`test/platform-firestore.emu.cjs`（`EMU_REPORT_ALL=1`）10 個情境失敗，其中 P0-2 直接是規則的缺陷：`訂正一個不是錯題的字（規則）: expected an error`。
- 修好以後：`node --test test/*.test.cjs` 215 項；jsdom 流程 14 個檔＋單一 HTML 10 項；Emulator（真的資料層對真的規則，複本＝bhcs-system `90ecbea`）31 個情境；bhcs-system `test/*-rules.cjs` 22 個檔全部通過（`vocab-p0-contract-rules.cjs` 76 允許／179 拒絕：P0-1 13／49、P0-2 7／26、P0-3 26／65、P0-4 30／39；`vocab-tasks-rewards-rules.cjs` 改成新欄位，63／146）。
- 沒驗證：正式 Firebase（規則沒發布、沒部署）；正式專案的讀取、運算式上限；畫面（沒有任務、獎勵的畫面）；舊版 app.js 的相容性（要另開 PR，§10.4.4）。


## 11. 第①步補強：任務獎勵資格與凍結
- 任務儲存／修訂時，資料層及規則從該班該課的現行獎勵設定取得 `rewardVersion`；未啟用或尚未設定為 null。實例的 spec 必須與其任務版本一致。既有實例的獎勵版號（包含 null）不因後來調整或停用而改變，僅未開始的實例可隨明確的任務修訂更新。
- 自主練習依現行設定申領；任務則只讀凍結的版本副本。原先未配置獎勵的任務不事後補發。已確認不可重發，不回扣舊積分。
- 任務申領必須 `passed === true`、`fullyDone === true`，同時達獎勵條件首次答對率。當 `pass.needAllRequired` 為 true，提交測驗須攜帶與實例活動及題數完全一致的 `completedActivities`；完成後不能改。這些是結構防呆，學生端結果仍未經可信伺服器驗證，不得因此開正式獎勵。
- 班級隔離、已確認的分班明細和永久帳本鍵保留。原有點數、正式 Firebase、三個開關均不修改。

## 12. 全校排名：總分與隱私
- 排名摘要加 `totalPoints = score + rewardTotal`，新資料層在舊積分提交與獎勵確認時同一交易維護。未遷移的舊文件不被當成零分；正式開放前須先另行核對全部既有摘要、修舊版寫入相容性及遷移，不能直接開開關。
- 主管的 `publishSchoolRankSnapshot()` 先用兩個 count 聚合確認 totalPoints 索引覆蓋筆數，再查其降冪前30；拒絕不完整／取回分數不一致。發布 `vm_school_rank/current` 的固定遮罩摘要，僅含學號、遮罩名稱、總積分、已學／完成數及發布時間；不含班級、獎勵明細。人工發布，不聲稱即時排行；畫面標更新時間。學生一個 get，不會回退任意限30的跨班查詢。
- `schoolRankSnapshotOnly` 預設關；開之前確認正式資料與舊版相容、遷移與安全測試。打開後學生 vm_rank list 只能查自己班，不能以 limit 30、另一個班條件或翻頁繞過。正式沒有管理介面前全校榜不開放；試跑只用合成資料。暫時標示本週原有練習積分（不含新獎勵），不改歷史。

## 13. 第②步 Unit 1 試跑操作
- 開新平台 `platform/?pilot=fp1`（也支援單一 HTML 加同一 query），**只有合成資料**才顯示試跑課程與指派介面；一般入口及舊版不改。
- 合成老師 T1 → 指派任務 → 選全班或個人、開始/截止日、每日 1–16 字、單次/每天、首次答對率、必做活動和題數、是否訂正。試跑只接受今天起最多14天，依原書16字順序取字。建立後老師選實際生成的實例看結果，而非從可能改過的任務重算。
- 學生首頁優先列老師指派任務。先學單字、英文找意思／聽音找單字／三音拼字積木／聽寫挑戰／換音列車（僅同日 CVC 字有一音差異才可指定），再依首次作答生成結果並送資料層。聽音及聽寫只在完整單字真正播放後才可作答；沒有成功音訊不能解鎖，孤立字母音仍待授權錄音。字庫不足以出選擇時改為輸入，不用課外單字充數。
- 作答草稿以帳號、班級、實例、版本區分，放在分頁的 sessionStorage。同一分頁重新整理接續，其他分頁不會覆寫草稿；第一個成功提交的完整成果由資料層凍結，另一分頁後交不能改。若裝置存不進去或正式結果存檔失敗，明確提示重試。本試跑未跨裝置同步未完成的逐題草稿，必須正式部署前決定儲存契約。
- 測驗完成與訂正、首次達標分開；逾期後待訂正仍列在原日期，全部做完後列歷史（最近14筆）。沒有達標即使訂正完成也明示未達標，老師看原首次成績；不重算、不寫舊版學習紀錄、不給新正式積分。
- 老師看同班實例歷史與完成、達標、逾期補做/訂正紀錄。試跑查詢全部實例僅限合成小班，正式前需依近期日期窗口分頁降低讀取數。正式資料入口及開關維持未啟用。

## 14. 第③步（A）：自主獎勵設定與審核試跑
- T1 在試跑老師端的「自主練習獎勵」設定該班 Unit1：是否啟用、累計上限、達成點數及首次答對率。固定條件鍵 `unit-complete`，即使設定版本改變，已確認的資格不能再領。第一批只有一個條件，其他已存在的設定不覆蓋。學生顯示上限、已領、待確認、剩餘上限；未開通不假裝已啟用。
- 教師帳本核對同班學生的不可改證據；UI 對試跑的完整課程、單元、學生、活動、16題以及合理的首答百分率、錯字範圍作額外結構檢查，證據不完整則不顯示可確認。可駁回並填理由；重送須有新證據。讀取確認開關，不提供開關寫入按鈕。正常試跑關閉，模擬確認只有合成環境且測試開關已啟用才可操作。不是可信批改，正式確認仍停用。
- 學生的試跑總積分畫面顯示原有積分與已確認獎勵之和；待確認不計分。本批 Playwright 由實際合成資料層建立測試證據，核對「設定→待確認→駁回→新證據重送→合成確認一次」及 200→230，不碰正式開關或資料。下批從學生自主練習實際遊戲畫面產生且重試不重複的證據，再進行完整流程驗收。

## 15. 第③步（B）：從自主練習產生獎勵證據
- 學生由 Unit1 自主獎勵區進入，選五種活動之一。共用指派任務的同一個出題及遊戲畫面，各輪依原書16個字與活動規則出16題，不借課外字作題目，不更新原有學習積分／今日任務。
- 開始前產生固定 `attemptId`，保存在分頁作答草稿中。活動完成後實際從所有首次作答計算題數、答對率、去重錯字，再建不可變的作答證據；同輪送出相同內容重試回既有證據，內容不同拒絕，不改舊資料。即便寫入成功但回應遺失，重新整理後仍用原識別碼，不會複製證據。原作答與首答率不因申領或訂正變更。
- 本輪符合老師現行獎勵設定時，學生可「送交老師確認」；重整讀實際帳本，已待確認／確認不能再送，被駁回的同一輪證據不可再用；必須重新完成新一輪，永久資格鍵仍不變。正常試跑確認開關關閉，教師不能發正式點數。
- 新增瀏覽器端到端（原始頁／打包單檔、390/1280）：從實際遊戲完成16題、刷新續做、證據已寫入但模擬回應遺失→固定 ID 重試一次、待確認，老師駁回→新一輪才可重新申領；僅測試合成環境開關驗證 200→230，正式開關及資料不動。

### 舊版排名過渡（正式切換前）

- 舊 `app.js` 已改成交易重讀自己的排名及 `class_progress_rollout`。程式先上線也可維持現行舊規則的欄位（沒有 `rewardTotal` / `totalPoints`）；每次同步約兩份文件讀取，尚未包含規則內依賴查詢及交易重試。已有確認獎勵時不得再整份清掉；缺排名或獎勵欄位時，準備模式才讀自己的獎勵總覽。`vm_users.score` 不寫入獎勵。
- 班級榜顯示舊積分＋確認獎勵；舊積分的本週增量仍維持原算法。舊版頂端積分標為原有練習積分。全校榜在過渡期仍按舊 `score` 取前 30，清楚標註未含確認獎勵，並非總點數榜。每次進全校榜才從伺服器查開關，啟用 `schoolRankSnapshotOnly` 後只看發布的 `vm_school_rank/current`，摘要不存在／讀取失敗不退回直接查全校。快取不跨兩種模式。
- 部署仍有獨立關卡：先部署相容程式、更新/停用舊分頁，再驗證及發布新版規則；規則確定生效後，由主管另行授權開 `rankTotalsWrite` 準備總點數，確認新舊資料層和全部排名摘要回填一致，發布首份全校摘要，才切 `schoolRankSnapshotOnly`。在全部前置條件與隔離／可信度驗收完成前不要開正式獎勵、也不要改旗標。排名同步本身不代表舊 `vm_users.score` 寫入已符合嚴格積分規則；待另外做使用者進度與排名同交易或停用舊寫入途徑。此批不部署、不發布規則、不回填正式資料。

### 舊教材編輯過渡保護

- 舊版只理解 `word.cid`，不能正確顯示新版群組引用、活動角色或 `r_` 投影。學生只要被指派這類教材，舊入口會清楚提示而不是少算單字或開始不完整任務。原始來源課若沒有新版單元或借入字，仍可照舊練習；教師一般教材查詢只載入自己負責班級。
- 舊版寫入前比對最新 `courses`、`_index` 及 `w_`：有新版單元、借入投影、反向引用，或實際單元引用任何來源字（即使反向索引缺漏），拒絕編輯、匯入、刪除與還原。已開的舊分頁並不受此客戶端防呆保護；不能把它當作安全規則。
- 普通教材仍能編輯。既有字包及 `_index.w` 同交易單調更新；課程與 `_index.c` 同交易。老師 touched ≤10，新建／還原的課程先建立課程、再寫字包（相容現行規則讀取課程的寫入前狀態）；若字包寫入失敗，還原備份保留。課程刪除使用伺服器最新課程及字包版本確認，交易內完成備份、索引、課程及字包刪除，版本不符或已有索引備份不覆寫。多課操作仍可能按批次提交，遇錯誤需重新核對成功的批次，不宣稱跨全部教材的全域原子性。
- 此批只做相容前置草稿；尚未啟用新版正式資料、共享教材遷移、班級教材規則旗標或正式入口，完整權限仍需規則及新資料層配合。老師端普通課本編輯與備課匯入保持原功能，舊版不可操作的新版教材需由新平台編輯器管理。

### 指派任務教材指紋（P0 相容補強）

- 以前 `run.spec` 凍結任務版本、字 ID、活動等，但同 ID 的英文／中譯／例句／答案別名被改時，舊題仍可能使用新內容。新實例在建立／合法修訂明日以後實例時加入 `materialStamp`：同一範圍的實際字表及單元定義做穩定 SHA-256（`m1-…`）。字 ID 順序已由實例凍結，純時間或字的排序欄位不造成失效。題型演算法不相容變更須同步升級指紋契約。
- 正式資料層每次派發、開始、續做、完成與訂正的交易內重讀 `_index`、`courses`、本課 `w_` 及存在的 `r_`，核對版本／借字 src，不讀其他班完整來源。額外 3–4 份文件讀取（規則內依賴及重試另計）。缺失或過期投影、範圍失效、字 ID 不在現有教材、指紋不一致，全部拒絕；已經有作答草稿/成績不自動清除或重算。UI 顯示清楚原因。學生可在恢復完全相同原教材後接續；若無法恢復，老師另行派發。這不是永久保存原始字文的不可變快照；內容不一致就暫停，不會偷偷換題。
- 無指紋的舊任務，新的客戶端不允許新增進度、訂正或申領任務獎勵；已完成歷史仍保留（原教材不一致時僅顯示原成績，不提供新文字訂正）。新一版規則預設相容舊形狀，待確認舊入口停用／遷移後才另行批准 `taskMaterialsRequired=true`；開後拒絕無指紋新實例、寫入任務進度、新申領任務獎勵。帶指紋的實例驗證格式及本課 w/r 的 ID 成員，部分單字範圍也驗成員，不代表規則能驗算 SHA、逐單元所有引用或可信批改。學生仍可用客戶端偽造成績，正式獎勵維持待老師確認，不自動發分。規則草稿 PR [bhcs-system #9](https://github.com/YenYu-bot/bhcs-system/pull/9) 未發布或開旗標。

### 班級次日學習計畫（正式資料層）

- 同一份 `vm_class_settings/{classId}` 中保存 `platformPlan:{revision,current,pending:{effectiveDate,settings}}`，原有頂層欄位、開始日、複習上限及手動日計畫不改（缺開始日才初始化）。管理欄位 1–30 新字、總字數／畢業標準／抽查、測驗題數、升級門檻，次一個台灣日生效；不重排當天已開始的任務，升級門檻只儲存。revision 比對使舊預覽不得覆蓋新版設定。師生新舊讀取同一份有效值，不增加日常設定文件讀取；老師儲存讀班級＋設定兩份，未含規則依賴。
- 舊版每日設定與升級對話框儲存前以 transaction 重新讀檔；有 `platformPlan` 就明確提示改用新版，不覆蓋。配套 [bhcs-system #10](https://github.com/YenYu-bot/bhcs-system/pull/10) 規則：新版寫入限當班老師／主管、次日及欄位範圍和 revision 檢核，今日 current 完整承接昨日資料（含明確 null），禁止舊開啟分頁直接覆寫或刪除已排程設定。普通舊設定維持既有規則；舊班級隔離未開時的其他歷史權限不因本 PR 自動收緊。正式規則、資料與入口都未啟用。

### 正式名冊管理（待合併、只在 Emulator 驗證）

- 老師的帳號管理清單每次先確認實際分派班，再逐班 `classes array-contains` 查學生帳號；跨班學生依學號去重，只回傳可管理的班級與其他班數，不回傳 UID、登入 Email。Firestore 仍回傳匹配帳號的整份文件，這不是欄位級隔離。
- 主管可列出全部學生與教室日誌既有老師，及其 VocabMaster 班級；沒有從這裡建立 Auth 帳號，也沒有寫入教室日誌教師文件。
- 變更班籍時交易內讀取最新授權、帳號與既有排名，兩份班籍同步。老師只送自己班的勾選、其他班原樣保留；主管可改姓名並同步遮罩名；上一份畫面已過期時拒絕寫入。最後一班移出仍保留帳號與歷史。沒有排名摘要不強制建一份。
- 無班級隔離旗標時，既有規則可能仍允許職員較廣的讀取；本 PR 沒有改規則或開旗標。25 人單班清單讀回 25 份帳號與 1 份老師授權帳號（規則依賴讀取另計；不等於正式計費）。搜尋使用已載入名單，零額外查詢。
- 新增與重設 Auth 帳號、更新老師指派、正式登入入口仍待後續，正式資料及歷史成績沒有變動。

### 既有教師的英文平台指派

- 主管從既有 `teachers` 依帳號 `userId` 找唯一身分，交易內重讀該文件與 `vm_accounts`，不存在、重複、非教師用途的帳號一律拒絕。
- 只寫 `vm_accounts/{教師帳號}` 的 `role: 'admin'`（沿用 VocabMaster 舊結構，並不是共用系統管理員）、`assignedClasses` 及選填英文平台顯示名 `name`。共用教師、登入 Email、Auth 與教室日誌維持原樣。舊平台仍顯示共用教師名字；新平台重登／恢復登入後顯示英文平台名稱。
- 可為原先未指派的既有教師初始化英文平台帳號，或取消全部指派；新班必須存在，舊畫面比對原指派／名稱後才寫入。新建教師 Auth 帳號仍非此批範圍。

### 真實 Auth／Firestore 介面驗收（僅本機 demo 模擬器）

- 新平台的資料層現在可以由真 Firebase Auth 驅動畫面，登入／登出／恢復與跨分頁換人以 Auth 通知為準，不信任本機帳號選擇或 SESSION_KEY。切班只重載班級，不登出。更換身分時清除上一人的畫面、工具及對話框，延遲回應不能覆蓋新身份的教材快取。
- 未指派班級的學生或必須先改密碼的帳號不會建立學習紀錄；改密碼先用原 VocabMaster。老師、學生仍各由既有 Firestore 規則限制。這不是取代正式登入入口，也不是後端可信批改或保密考試。未送出的本機練習草稿仍是瀏覽器資料，並非防止本機使用者檢查的保密儲存。
- `test/platform-firestore-ui.emu.cjs` 在 loopback 啟動測試伺服器，固定使用 demo-bhcs-platform 的 8086/9099 Emulators，無正式配置或資料；以真瀏覽器輸入隨機合成帳號的密碼，沒有將密碼存檔或輸出。390/1280 各驗證錯密碼、登入、刷新、雙分頁切班、換身份、登出、拒學生入教師區、未分班／首次改密碼阻擋、教師只查本班、關閉前一帳號對話框與偽造 localStorage 不能登入。
- 預設 `platform/main.mjs` 仍是原合成版，尚未發布、尚未接正式 Firebase；接下來才做實際任務與獎勵、教師管理全流程及帳號開通等相容驗收。
