# 百宏英文學習平台（整合測試版，開發中）

這個資料夾是新的學生端平台，依照已驗收的第 5 版原型重建，和現有的 `index.html`、`app.js` 分開。

- VocabMaster 仍是唯一的帳號、班級、教材、學習紀錄與積分系統；新平台只透過 `platform/data/` 的資料層讀寫。
- 目前只用合成資料，不初始化 Firebase、不讀寫正式資料，也不部署。
- 分批開發，每批一個草稿 PR，合併到整合分支 `platform`；合併到 `main` 或切換正式網站要先經 YenYu 同意。

## 第 1 批（platform-1-core）

- 入口 `index.html` → `main.mjs` → `app.mjs`（組裝；會變的狀態都在 `createApp` 裡，換帳號、換班從乾淨的狀態開始）。
- `data/`：資料層。`adapter.mjs` 是介面說明；`synthetic.mjs` 是合成資料（形狀照 VocabMaster 的 vm_ 集合，存在本機、每個帳號分開存）；`vocabmaster.mjs` 是之後接正式資料層的空殼，呼叫就丟錯。
- `features/`：今日任務的規則（純函式），排程、出題計算直接用 `modules/daily-task.js`、`modules/syllables.js`。
- `ui/`：共用元件——遊戲外框、題目（選意思、打字、拼字積木）、題目號碼（換題後舊語音回呼作廢）、聽完才作答、聲音模組（單字用瀏覽器語音；字母音只用授權真人錄音，`verified` 才計分，目前清單是空的）。
- `views/`：首頁、今日任務、帳號選擇、工具（我的學習在第 4 批做好了）。
- 班級只看得到 `classIds` 有本班的課程，這只是畫面上的篩選；真正的班級隔離要由 Firestore 規則保證（另開 PR）。

## 第 2 批（platform-2-practice）：課程練習

- 流程照第 5 版原型：書背選課本 → 單元卡片和發音規則組（看字表／挑單字、已選面板）→ 先學單字（字卡）→ 練習設定（練習／考試、題數、打亂順序、發音快慢、中文意思何時出現）→ 7 種練習、3 種遊戲、單元闖關或考試。
- 資料對應：一門 VocabMaster 課程＝一本課本；單元（`course.units`）、發音規則組（`word.unit`、`word.rule`）都是選填欄位，舊資料沒有也能用（見 `data/adapter.mjs`）。同一個字只有一個 ID。
- 沒分派給這班的課本顯示成灰色鎖住的書背，打不開、不載入單字。**這只是畫面上的鎖，真正的班級隔離要由 Firestore 規則保證。**
- VocabMaster 沒有圖：原型有圖的地方一律換成「中文＋詞性」卡。
- 不加分、不改複習排程：課程練習、遊戲、單元闖關、考試都不呼叫 `updateUser`。錯題紀錄（保留）、待訂正（訂正對就移出）透過資料層存，每個帳號、每個班一份；複習排程只有今日任務會改。
- 考試：作答時不顯示對錯和答案、沒有看答案、考試中沒有訂正，只算第一次作答；最多 50 題。考完透過 `saveExamRecord` 寫一筆（studentId、classId、courseId、range、total、correct、wrongIds、completedAt），文件 ID＝`學號_16 碼英數`，開考時產生並存在本機接續狀態，存檔失敗重試用同一個 ID；資料層對同一個 ID 第二次寫入一律拒絕（只能新增）。還沒交卷不能開新的一場，可以「提前交卷」（沒答的題算錯）。
- 單元闖關：選的字照每日任務分關（每關 5 題、星星），答錯的字變魔王，打倒才通關；出題、訂正用 `features/today-task.mjs`，地圖和魔王血條用 `modules/word-games.js`。
- 接續：練習、考試、闖關各一格存本機（帳號＋班級），真正重新整理後從中斷處接著做，答過的題不能重答，魔王關打倒的字不會再出現。翻牌配對、單字雨是即時遊戲，不接續。

## 第 3 批（platform-3-phonics）：自然拼讀

- 流程照第 5 版原型：書背（5 段）→ 每段 8 堂（堂次、名稱照百宏自然拼讀課程）→ 這一堂：① 先學單字（課程練習的字卡）→ ② 練習（課程練習的 7 種練習、3 種遊戲，用這一堂的字）→ ③ 挑戰四個拼讀技能：字母音辨識、拼讀列車、換音列車、陌生字救援。
- 一個字庫：這一堂教的字＝課程單元 `unit.lesson` 接過來的那批單字（同一個 ID、同一筆資料）。這個班看不到的課程不會接進來；沒有接到單元的堂次照樣列出，寫「單字還沒載入」。課程單元的「＝自然拼讀第 N 堂」可以跳到那一堂，這一堂也可以回課程練習（同一批字已選好）。換音列車的字串、陌生字救援的字是每一堂另外的內容（`getPhonicsLessons`）。
- 聲音：整個字用瀏覽器語音；字母音、子音組合只走授權錄音清單（`ui/audio.mjs`，目前是空的）。一題只要用到還沒有人聽過確認（verified）的音，就只能練習、不計成績，畫面寫「這個音還沒確認，不計成績」；合成資料下沒有錄音的音用替代音（短提示音）練習。絕不用瀏覽器語音唸字母音，也不用 Phonicademy 的音檔。所以這一版只有換音列車（只用整個字）會計分。
- 陌生字救援：答完以前不顯示拼法、中文、圖，也不唸整個字，只播一個一個的字母音；題目物件只有代號和字母數，答案另外放（`rescueSecret`）。
- 拼讀技能（`getSkillProgress`／`saveSkillProgress`）：每個帳號、每個班一份，每站每題記第一次作答對不對（只記一次），再試次數另外記；只記計分的題目，一站做完（或中途重來）寫一次。不加分，不改 score、sr、daily_progress、quiz_stats、複習本。
- 接續：每一站每作答一次就存本機（帳號＋班級＋堂次＋技能），重新整理停在同一站、同一題，第一次作答的結果不能重來。
- 圖卡：`data/pictures.mjs` 是唯一的圖卡來源（英文 → 自繪 SVG，40 張），來自百宏自然拼讀課程自己畫的 SVG；emoji 和草稿預覽圖不收（見檔頭）。今日任務、課程練習（中文＋詞性卡有圖就放圖）、自然拼讀都用同一張圖；沒有圖的字照舊是中文卡。

## 第 4 批（platform-4-me-teacher）：我的學習、老師端

- 我的學習（`views/me.mjs`、`views/me-records.mjs`，資料整理在 `features/me-data.mjs`）：單字本（搜尋這個班看得到的字，狀態標籤照 VocabMaster renderStuSearch）、複習本、錯字本（待訂正、複習排程、錯題紀錄三件事分開）、積分與考試、排名、成就、拼讀技能。全部「每個帳號、目前這一班」：兩個班的學生切班就看到另一班的；複習本是帳號一份，畫面只列這班看得到的字，另外說別班還有幾個。
- 寫入只有複習本的加入、移出（VocabMaster 原本就有的寫入）：一次改一次 `updateUser({notebook})`，全部移出也只寫一次；寫的時候按鈕鎖住，連按不會寫兩次。搜尋打字不寫任何東西。
- 積分：只顯示分數和來源。今日任務、逾期複習第一次答對每題 10 分，自由測驗每題 10 分（一天最多 100），文法每題 5 分（同一組一天只算第一次）——這些照 VocabMaster；新平台的課程練習、遊戲、單元闖關、考試、自然拼讀都不加分。新平台目前沒有自由測驗、文法、補複習，畫面寫「在 VocabMaster 做」。
- 成就：定義照 VocabMaster `ACHIEVEMENTS`（app.js 的 ACHIEVEMENTS、goalBadge、earnAchievements、getEarnedAchievements；圖鑑照 monsterDex），搬到 `features/achievements.mjs`。新達成的成就併在今日任務完成那一次寫入（VocabMaster 是另外再寫一次）。怪物圖鑑只讀 VocabMaster 打怪的紀錄。
- 排名（`features/rank.mjs`）：讀排名摘要（形狀照 vm_rank，名字照 rankName 遮成「王○明」，自己那一列換回全名）；班級、本週（score − weekBase）、全校前 30。
- 老師端（`views/staff*.mjs`）：合成老師 T1（A 班）、T2（B 班）、合成主管（全部）在帳號選擇畫面。學生進度／每日任務（照 VocabMaster 老師工作台的狀態和用字，近 7 天）、全班易錯字（只算完成的每日任務、第一次作答的錯字，每人每天同一個字算 1 次，至少 3 名學生才排名）、考試紀錄（可下載 CSV，防公式注入）、課程指派、拼讀技能（全班）。老師端用自己的導覽，學生帳號打開 `#staff` 只看到「這是老師端」。
- 課程指派照 bhcs-system 規則 `vmTeacherCourseOk` 和 VocabMaster `saveCourseClasses`：老師只能勾、取消自己負責的班；別班照舊；至少留一個班；未分派或只在別班的課程只有主管能改。勾選先存本機草稿（重新整理還在），按儲存才寫一次。未分派的課程學生完全看不到（連鎖住的書背也不列）。
- 隔離：資料層 `signIn(帳號)` 記下現在登入的人，每一次讀寫用 `features/access.mjs` 檢查：學生只能讀寫自己的資料、只看自己的考試紀錄；老師只能讀自己負責班的名單、每日任務摘要（不給整份學習紀錄）、考試紀錄、拼讀技能，只能改自己班的課程指派；主管看全部。不行就丟 `AccessError`（code＝permission-denied 等，reason 給畫面顯示）。畫面另外只列自己的班。**這兩層都只是新平台自己的檢查，正式版真正的保證是 Firestore 規則（bhcs-system 另開 PR）。**
- 老師朗讀（`#teacher`）從老師端的學生進度頁打得開（另開分頁）。**自然拼讀的老師投影和老師過關紀錄留在原本的百宏自然拼讀課程頁（bhcs-phonics），不搬進、不連進、不嵌進學生平台**；只有老師端放了連結。
- 合成資料多了：丁（A 班）、戊（B 班）兩個學生（有前幾天的每日任務、一場考試，讓每班有 3 人，易錯字才會排名）、老師和主管帳號、一門沒分派給任何班的課程。

## P0 修正（platform-5-p0，ChatGPT 獨立驗收找到的兩個阻擋上線問題）

- **跨分頁、跨班學習紀錄覆寫**：以前今日任務完成、背完、複習本加入移出，都是用這個分頁開頁時讀的舊快照算好整份 score、sr、daily_progress、notebook 再整欄覆寫，雙班學生開兩個分頁時後存的蓋掉先存的（200 → A 班 +70、B 班 +50，結果 250 分、A 班完成紀錄消失）。現在資料層提供原子提交 `commitStudyDone`、`commitDailyTask`、`commitNotebook`（純函式在 `features/user-commit.mjs`）：提交那一刻讀最新的那一份再合併增量，以「學生＋班級＋台灣日期」判斷是否已完成，重送、重新整理、同班兩個分頁、存檔失敗重試都只加一次分；寫不進去會丟錯，不會假裝存好。合成資料層在同一個同步步驟裡讀寫；**正式資料層必須用 Firestore transaction**（`data/vocabmaster.mjs` 有寫法說明）。別的分頁存了紀錄，這個分頁用 `watchUser` 換成最新的（分數馬上對）。
- **考試答案從老師朗讀外洩**：考試題目不走老師朗讀（`ui/audio-gate.mjs` 的 `examAudio`：老師朗讀永遠關、一定用裝置語音），不送朗讀字，開考時清掉之前練習留下的字；還沒交卷時工具裡的開關按不了。`#teacher` 要老師或主管帳號，而且朗讀字只給這班的老師、主管（資料層 `readAloudCue` 檢查），學生、沒登入、別班老師一律拒絕。考試中語音失敗：提示「考試中不能用老師朗讀」，作答繼續鎖住。練習的老師朗讀照舊（合成版的朗讀字放在這台瀏覽器的共用儲存，學生讀得到，所以只能放練習的字）。
- 單一 HTML：`node tools/build-platform-single.cjs [輸出]`（先 `npm install --no-save esbuild`）把 `platform/` 打包成一個檔案，下載後直接開（file://）也能用。

## P1 修正（platform-6-p1，ChatGPT 獨立驗收的教學完整性項目）

- **拼讀技能做完、重新整理回到第 1 題**：以前這一堂的頁面在畫站名的時候（`phonicsRun.load`）會把「做完、已記好」的那一輪刪掉，回這一堂（`#menu`）也會刪；重新整理 `#phonics-9-swap` 時路由先畫這一堂的頁面，就把結果刪了，接著開站就變成新的一輪。現在做完的那一輪一直留在本機（帳號＋班級＋堂次＋技能），重新整理、回這一堂再點進來都是同一個結果畫面；只有學生按「再做一次」才清掉、開新的一輪。四個技能共用同一段流程。結果畫面分開寫「這一輪第一次就答對」和「拼讀技能紀錄（第一次做這一站）」——後者是 `applyRun` 只記一次的 `first`，之後再做、就算全對也不會改。

測試：`node --test test/platform-*.test.cjs`（單元）、`node test/platform-flow.cjs`、`node test/platform-flow-practice.cjs`、`node test/platform-flow-phonics.cjs`、`node test/platform-flow-me-teacher.cjs`（jsdom，需要 jsdom）、`node test/platform-flow-p0.cjs`、`node test/platform-flow-p1.cjs`、`node test/platform-single-flow.cjs dist/platform-single.html`（jsdom），`node test/platform.e2e.cjs`、`node test/platform-p0.e2e.cjs`（Playwright，CI 會跑；後者先建單一 HTML）。
