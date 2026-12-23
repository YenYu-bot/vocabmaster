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
- `views/`：首頁、今日任務、帳號選擇、工具；自然拼讀、我的學習先顯示「下一批開發」。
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

測試：`node --test test/platform-*.test.cjs`（單元）、`node test/platform-flow.cjs`、`node test/platform-flow-practice.cjs`（jsdom，需要 jsdom）、`node test/platform.e2e.cjs`（Playwright，CI 會跑）。
