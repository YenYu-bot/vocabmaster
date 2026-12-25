# 新平台教材管理（草稿驗收）
- 教師／主管都可操作原本僅合成試跑開放的「教材資料」「列印字表／小考卷」。教師僅能編自己負責班的課程；主管新增空課程保持未分派。沿用既有課程文件、字包、索引和規則；不新增正式集合、不切換入口。
- 年級、版本、冊次、分類沿用現有 metadata CAS。單字編輯和刪除從畫面送出原欄位快照，transaction 發現別頁更改即拒絕；舊 ID、學習紀錄、積分均不動。畫面確認按鈕避免重送，切換頁面、班級或帳號關閉舊編輯窗；已送出的交易仍由既有 Firestore 規則與原子讀寫檢查，不宣稱可以取消已提交的操作。
- PDF／DOC／DOCX 檔案本機解析，確認前不寫資料；不識別、同英文不同中文需核對，不覆蓋舊字，分批最多 300 筆。掃描 PDF 不做 OCR。真解析器 SHA-384 固定，初次網頁版需下載解析元件，離線 HTML 只支援貼上文字。
- 列印先重新讀所選課程與可讀字包；共用字版本過期或引用已缺不能印不完整教材。正式 adapter 版預覽標「教材列印」，合成版仍標「合成資料試跑」。條件改變需重產，小考與答案同一抽題順序；只印已預覽快照，不是保密考試。
- 驗收全使用合成資料：276 Node、44 P2 原始檔／單 HTML；Firestore/Auth Emulator adapter 49 情境；真 SDK 390/1280 老師編輯、主管空課程、列印 PDF、檔案預覽及儲存。常規 CI 檔案成功辨識使用固定解析輸出 fixture，錯誤簽章走真解析器。獨立真解析器以自編三筆「apple＝蘋果、banana＝香蕉、orange＝橘子」生成 DOCX、Word 97 DOC、PDF，每種三筆完全一致，三個 CDN 元件 SHA-384 均核對相同。
- 重現實際檔案測試：`python test/fixtures/make-synthetic-vocabulary-files.py /tmp/material-parser`（python-docx、LibreOffice），將 modules/vocab-file-readers.js 指定的三個固定 CDN 檔下載至該目錄（pdf.min.mjs、pdf.worker.min.mjs、docstream.js）；`PARSER_FIXTURES=/tmp/material-parser NODE_PATH=... CHROME_PATH=... node test/platform-file-parser-local.cjs`。另外用同一目錄搭配 `MATERIAL_ONLY=1 PARSER_FIXTURES=/tmp/material-parser` 執行 test/platform-firestore-ui.emu.cjs，在 390 與 1280 實際選檔、逐筆核對、確認寫入 localhost emulator；每種三筆吻合，第二與第三種格式相同內容均跳過重複。測試瀏覽器拒絕所有外部網路，僅攔截回放已固定的 CDN bytes。
- 此批不含文法題庫編輯、單字排序／回收站、跨裝置老師朗讀、可信伺服器考試批改與正式資料部署。不得宣稱已正式上線。
