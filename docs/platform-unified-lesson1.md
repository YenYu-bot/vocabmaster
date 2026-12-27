# 三站整合第一課（短母音 a）

把英文單字練習的書架和練習、自然拼讀第 9 堂的五關、VocabMaster 的任務資料契約放在同一頁。草稿：不是正式入口，沒有接 Firebase，不影響現有網站。

## 分工
| 檔案（`platform/unified/`） | 內容 |
|---|---|
| `app.js`、`app.css` | 原版英文單字練習，只改接點（教材來源、圖片、帳號分開存） |
| `core.js` | 示範帳號、班級、教材來源標示 |
| `adventure.js` | 聽音辨識、字母列車、換音列車、聽寫、單字救援、路線圖 |
| `ui.js` | 登入、今日任務、訂正、錯字本、示範資料 |
| `staff.js` | 老師派任務、看成果 |
| `data-entry.mjs` | 接 `platform/data/contract-methods.mjs`，任務規則沒有另寫一套 |
| `demo/` | 公開測試教材：自編字組、表情符號圖、測試音（不是單字發音） |

## 規則
- 同一規則的字合成一課，每個字標出自哪幾本教材；可以只選某一本。
- 救援字不放在字表，答完才看到圖、意思和出處，也不算進首次答對率和錯字。
- 換音列車每題只差一個字母；字母庫固定是這一課的全部字母，不會透露答案。
- 首次答對率＝聽音辨識、字母列車、換音列車、聽寫第一次就答對的比例；圖卡自評不算。
- 任務的字、關卡、題數照派出那一天的設定；老師改任務從明天開始。
- 沒有錄音的字不出題。

## 教材不可公開
出版社字表、圖片、錄音不可放進這個公開 repo。真教材只在本機打包：`node tools/build-unified.cjs <輸出.html> <教材.js>`。

## 測試
```
node --test test/unified.test.cjs
node tools/build-unified.cjs dist/unified-demo.html
node test/unified.e2e.cjs dist/unified-demo.html 390
node test/unified.e2e.cjs dist/unified-demo.html 1280
```

## 還沒做
- 正式登入、Firestore 儲存、規則發布。現在的帳號隔離只在同一個瀏覽器裡示範，不是資安保證；正式版要靠 Firestore 規則。
- 答對率由學生的瀏覽器算出，伺服器批改之前不能拿來發獎勵。
- 一個學生在多個班時只顯示第一個班；自由練習的紀錄老師還看不到。
- 真的手機還沒驗收。
