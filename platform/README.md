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
- `views/`：首頁、今日任務、帳號選擇、工具；課程練習、自然拼讀、我的學習先顯示「下一批開發」。
- 班級只看得到 `classIds` 有本班的課程，這只是畫面上的篩選；真正的班級隔離要由 Firestore 規則保證（另開 PR）。

測試：`node --test test/platform-*.test.cjs`（單元）、`node test/platform-flow.cjs`（jsdom，需要 jsdom）、`node test/platform.e2e.cjs`（Playwright，CI 會跑）。
