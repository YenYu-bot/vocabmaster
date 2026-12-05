# VocabMaster

百宏文教的英文單字學習系統（GitHub Pages 靜態站，無建置步驟）。

## 帳號與資料

和教室日誌、百宏靈獸共用 **bhcs-system** 這個 Firebase 專案，登入用 Firebase Auth，原始碼和資料庫都不存密碼。

| 身分 | 登入帳號 | 來源 |
|---|---|---|
| 主管 | `admin`（或備援主管的 Email） | 教室日誌的主管帳號 |
| 老師 | 教室日誌的老師帳號 | 教室日誌建立，這裡只設定「負責班級」 |
| 學生 | 學號，例 `bhcs00001` | 主管在「帳號管理」建立，初始密碼由主管設定，學生可自己改 |

集合一律 `vm_` 開頭（規則在 bhcs-system repo 的 `firestore.rules`，測試在 `test/vocab-rules.cjs`）：

| 集合 | 內容 | 誰能動 |
|---|---|---|
| `vm_accounts/{帳號}` | 學生：姓名、`nameKey`、班級、`uid`；老師：`assignedClasses` | 主管；老師只能替學生調班 |
| `vm_uids/{uid}` | 登入者 → 學號的對應 | 主管（刪掉即讓該登入失效） |
| `vm_users/{學號}` | 學習紀錄（積分、已學、複習排程、每日進度） | 學生本人；職員 |
| `vm_rank/{學號}` | 排名摘要（姓名、積分、班級、已學數） | 學生本人（姓名、班級須與帳號一致） |
| `vm_classes`、`vm_courses`、`vm_words`、`vm_grammar_*`、`vm_class_settings`、`vm_daily_plan` | 教材與班級設定 | 職員可改，學生唯讀 |
| `vm_custom_classes`、`vm_settings` | 自訂班級、學號流水號 | 主管 |
| `vm_notifications` | 學生背完全部單字的通知 | 學生新增自己的，主管讀取 |

學生重設密碼：Firebase 不允許替別人改密碼，所以主管按「重設密碼」時會換一個新的 Auth 使用者，舊的登入立即失效；學習紀錄以學號為鍵，不受影響。

## 從舊專案搬移

舊版資料在 `english-vocabu` 專案。主管登入後到「帳號管理」最下方按「從舊系統匯入教材」，會複製班級、課程、單字、文法題庫與班級設定；學生帳號與學習紀錄不搬。搬完後請把舊專案的規則全部鎖起來，並可移除 `index.html` 裡的 `LEGACY_CONFIG` 與 `importLegacyContent`。

## 部署

1. 先在 Firebase 主控台發布 bhcs-system repo 的 `firestore.rules`。
2. 合併到 `main`，GitHub Pages 自動更新。

## 測試

`node test/auth.e2e.cjs`：用 Playwright 開真的頁面，Firebase 換成記憶體版，跑完主管建帳號、匯入教材、學生登入與作答、改密碼、重設密碼、刪除帳號、老師權限等流程，並確認資料庫裡不會出現密碼。
