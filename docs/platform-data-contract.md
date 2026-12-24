# 百宏英文學習平台：共同資料契約（第 ① 步）

2026-12-24，分支 `platform-12-contract`（從 `platform-11-details` 接著做）。依據：YenYu 12/24 的七項核心規格、同日核定的規劃修正（順序 ①～⑧、五類單字、每天一個任務實例、獨立獎勵帳本、老師設定的可接受答案）。

這一步只定**資料的形狀、驗證和純邏輯**，並在兩個資料層（合成資料層、正式資料層）實作同一份方法；**沒有新的畫面、沒有新的遊戲**。正式資料層（`platform/data/firestore/`）仍然只在 Firestore Emulator 上用、預設不開；沒有碰正式 Firebase、沒有發布規則、沒有部署。

集合名稱、文件 ID 格式照這份文件；bhcs-system 的規則 PR 要用一樣的名稱。英文平台只讀寫 `vm_` 集合，和百宏靈獸無關。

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

## 2. 單字（`vm_words`；正式版 `vm_bundles/w_{課程}` 的 words）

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

## 3. 老師任務

### 3.1 `vm_tasks/{taskId}` 任務設定

taskId＝`t`＋16 個小寫英數（**不能有底線**，實例 ID 用底線接日期）。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `classId` | 班級 ID | 不能有 `_`、`/` |
| `studentIds` | `[學號]`（選填，1～200） | 不給＝全班；給了＝只派給這些學生 |
| `scope` | `{kind:'course'\|'unit'\|'words', courseId, unitIds?, wordIds?}` | 範圍：整門課、單元（1～50）、部分單字（1～500） |
| `dailyCount` | 整數 1～30 | 每日單字量 |
| `activities` | `[{id, count}]`（1～10，不重複） | 指定的活動和題數（1～50） |
| `pass` | `{minFirstTryRate: 0～1}` | 完成標準 |
| `startDate`、`dueDate` | YYYY-MM-DD（台灣日期） | 截止日不能早於開始日，最長一年 |
| `requireCorrection` | true／false | 是否要訂正 |
| `reward` | true／false | 是否計獎勵（這個任務的成果能不能領獎勵，見 §4） |
| `repeat` | `daily` \| `once` | 每日重複、單次 |
| `createdBy`、`createdAt`、`updatedBy`、`updatedAt` | | 資料層補 |

檢查：`taskProblems(task)`。

### 3.2 `vm_task_runs/{taskId}_{YYYY-MM-DD}` 任務實例

- 每日重複：**每天一個實例**（日期＝那一天，`dueDate`＝同一天）；單次：一個實例（日期＝開始日，`dueDate`＝截止日）。
- 欄位：`id、taskId、classId、date、dueDate、createdAt`。由任務設定推得（`runsInRange`），**老師端建**（存任務時先建開始日起 31 天，之後 `ensureTaskRuns` 一次最多補 62 天，已經有的不動）；學生不能建。

### 3.3 `vm_task_progress/{runId}_{studentId}` 學生進度

| 欄位 | 說明 |
|---|---|
| `runId、taskId、classId、studentId、date` | 哪一個實例（date＝實例的日期） |
| `status` | `not-started`／`in-progress`／`done`（**逾期不存**，是算出來的：沒完成而且現在 ≥ 截止日的台灣午夜，`runStatus`） |
| `startedAt` | 第一次開始 |
| `completedAt` | 第一次完成的實際時間 |
| `firstTryRate` | 第一次完成時寫，**之後不能改** |
| `wrongIds` | 錯題（0～100 個不重複的單字 ID） |
| `late` | 截止後才完成＝true；**仍記在原日期的實例**，不算成新的任務 |

純函式：`todayRuns`（學生今天的實例，台灣日期）、`overdueRuns`、`runStatus`、`mergeTaskProgress`（已完成就不動；還沒到的日期不能先做）。一位學生不會用一份紀錄蓋掉所有日期：每一天每一位學生各一份。

## 4. 每課獎勵

### 4.1 `vm_reward_settings/{classId}_{lessonId}` 設定（一班一課一份）

`classId、lessonId、version、enabled、cap（0～1000，每課最多幾點）、conditions[{id（小寫英數、-）, label, amount（1～1000）, minFirstTryRate}]、updatedBy、updatedAt、versions{舊版本: 那時的設定}`。

改設定＝`version`＋1，舊版放進 `versions`（保留、不刪）；一樣的設定不算新版本（`nextRewardSetting`）。沒設定的課不給獎勵（`no-setting`）。

### 4.2 `vm_reward_ledger/{studentId}_{classId}_{lessonId}_{conditionId}` 帳本（只能新增）

| 欄位 | 說明 |
|---|---|
| `studentId、classId、lessonId、conditionId` | 一個學生一班一課一個條件**最多一筆**（文件 ID 本身擋重複領） |
| `status` | `pending`（學生建）→ `confirmed`（該班老師或主管確認） |
| `amount` | 實發金額：領的時候定（條件的點數，超過上限就只給剩下的），之後不改 |
| `settingVersion` | 領的時候的設定版本 |
| `source` | `{kind:'self'}`（自主練習）或 `{kind:'task', runId}`（任務的成果，那個任務要 `reward:true`、派給這個學生） |
| `resultId` | 這一次的成果 ID |
| `createdAt`、`confirmedBy`、`confirmedAt` | |

- 學生的學習紀錄 `vm_users/{學號}` 只多一個 **`reward_total`**（已確認的累計值），確認那一次同一個 transaction 加上去。**不寫 `point_ops`、不動 `score`**（`point_ops` 只給舊版的積分來源：今日任務、逾期複習、自由測驗、文法）。
- 沒有扣點、刪帳本的動作（不回扣）；上限改小以後，已得的照算，剩餘是 0（不是負的）。
- 同一課同一個條件，任務領過就不能再用自主練習領（同一個帳本鍵）；`source.kind＝self` 卻帶任務實例 ID（任務的成果）一律拒絕（`task-result`）。
- 目前所有獎勵都是「待確認」→ 老師確認才算正式英文積分（伺服器批改上線前，YenYu 12/24 決定）。這一步沒有獎勵的畫面。

## 5. 資料層方法（`platform/data/contract-methods.mjs`，兩個資料層同一份）

| 方法 | 誰能用 | 讀寫 |
|---|---|---|
| `saveTask(task)` | 該班老師、主管 | 寫 vm_tasks、建實例（vm_task_runs）；任務不能換班 |
| `ensureTaskRuns(taskId, from, to)` | 該班老師、主管 | 補建實例（最多 62 天） |
| `listTasks(classId)` | 該班老師、主管（全部）；該班學生（派給自己的） | 讀 vm_tasks（where classId） |
| `myTaskRuns(studentId, classId)` | 學生本人、在這一班 | 今天的實例、逾期的實例，帶狀態 |
| `commitTaskProgress(runId, studentId, event)` | 學生本人、在這一班、任務有派給他 | transaction：讀實例、任務、進度 → mergeTaskProgress → 寫進度 |
| `listRunProgress(runId)` | 該班老師、主管 | 全班（或指定學生）的狀態、完成時間、首次答對率、錯題 |
| `saveRewardSetting(classId, lessonId, s)` | 該班老師、主管 | transaction：新版本 |
| `getRewardSetting(classId, lessonId)` | 該班老師、主管、該班學生 | |
| `claimReward(claim)` | 學生本人、在這一班 | transaction：讀設定、這一課所有條件的帳本、任務 → decideClaim → 新增一筆待確認 |
| `confirmReward(ledgerId)` | 該班老師、主管 | transaction：讀帳本、學習紀錄 → 確認、加 reward_total |
| `listRewardLedger(classId, {lessonId, studentId})` | 該班老師、主管；學生只看自己的 | |
| `lessonRewards(studentId, classId, lessonId)` | 學生本人 | 本課可得、已得、待確認、剩餘 |

合成資料層：每個集合一格本機儲存（`data/synthetic-collections.mjs`），transaction 讀過的文件被別的分頁改了就整個重跑。正式資料層：`data/firestore/contract.mjs`（getDoc、`where(欄位 == 值)`、runTransaction），測試用假的 Firestore SDK（`test/platform-fake-firestore-sdk.mjs`，**沒有規則**）。

**權限的快取**：登入的人（含學生的 classes、老師的 assignedClasses）是登入那一刻讀的。老師改班、學生移班以後，要重新登入才會照新的班檢查（測試有驗）；還沒重新登入之前，真正擋住的只能是 Firestore 規則（規則每次讀 vm_accounts）。

## 6. 規則能擋的、要等伺服器批改的

| 不變的條件 | Firestore 規則擋得住？ |
|---|---|
| 集合名稱、文件 ID 格式（任務 ID、`{taskId}_{日期}`、`{runId}_{學號}`、`{classId}_{lessonId}`、`{學號}_{班}_{課}_{條件}`） | 擋得住（比對 ID 和欄位） |
| 只有該班老師、主管能寫 vm_tasks、vm_task_runs、vm_reward_settings；學生不能建實例 | 擋得住（讀 vm_accounts 的 assignedClasses） |
| 學生只讀派給自己的任務、只寫自己的進度、只讀自己的帳本 | 擋得住（`request.auth` → vm_uids → 學號；任務的 studentIds） |
| 進度：done 以後不能改、firstTryRate 只寫一次、只能寫原日期的實例 | 擋得住（比對 resource.data） |
| `late` 和 `completedAt` 是真的時間 | 部分：規則可以要求 `completedAt == request.time`、`late == request.time >= 截止`；目前資料層用裝置時間，要改成 serverTimestamp |
| 帳本：學生只能新增 pending、同一個 ID 只能一次（create 不能覆蓋）、amount 和 settingVersion 要和設定一致、不超過上限 | 大部分擋得住（get 設定文件、比對金額）；上限要讀這一課其他條件的帳本（每個條件一次 get，條件最多 10 個） |
| 確認只能一次、只有該班老師、同一次加 reward_total 而且加的就是這一筆的 amount | 擋得住（`getAfter` 比對兩份文件） |
| 不能改 point_ops、score（獎勵不走舊積分） | 擋得住（vm_users 的欄位白名單） |
| 單元角色、通關、accept 的資料形狀 | 擋得住寫入形狀（主管、老師寫教材時）；學生讀不到別班的教材要另外修 vm_bundles 的 list（第 ① 步權限，bhcs-system 另一個 PR） |
| **答對率、錯題、通關、領獎勵的條件真的達成** | **擋不住**：批改在學生的瀏覽器，學生可以傳假的 firstTryRate。要等伺服器出題、批改（第 ⑦ 步，Emulator 先做、量成本，YenYu 再決定 Blaze）；在那之前獎勵一律待確認、老師確認才算 |
| 一天一個實例、逾期補做歸原日期 | 擋得住 ID 格式；「該不該有這一天的實例」要比對任務的日期範圍（規則可以做） |

## 7. 沒做、沒驗證

- 沒有任務、獎勵的畫面（第 ②、③ 步）；首頁還沒有「老師交辦的今日任務」。
- `test/fixtures/bhcs-firestore.rules`（規則複本）沒有這幾個集合，所以正式資料層的這些方法在 Emulator 上會被規則擋；邏輯只在假的 SDK 上測過。
- 實例的字（每天練哪幾個字）還沒定：要照 scope、dailyCount 排，第 ② 步和今日任務一起做。
- 40 堂的 `pass.minRate` 都是 null；國高中課程還沒有真的字表（只有合成的 cX）。
