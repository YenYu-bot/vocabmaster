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
- **圖卡與「中文意思何時出現」**（`ui/prompt.mjs`）：設定保留，但只管有自繪圖卡的字——看答案時才出現（預設：作答、翻面以後才補上中文）／一直顯示／不顯示。沒有圖卡的字中文就是題目，一定顯示：提示卡是標明「中文意思」的中文卡（不是 `role="img"`、沒有「圖」字眼），題名改成看中文選字、聽音選意思、中文卡；聽音題要聽的字有圖、而且湊得到另外 3 個有圖的字，才是四個選項都是圖的聽音選圖。一組字全沒圖時練習設定不列「中文何時出現」（寫明為什麼），有圖、沒圖混在一起時練習列表寫兩個名稱（看圖／看中文選字），一題一題照那個字決定題名。先學字卡也一樣：沒有圖的字中文直接顯示。考試作答後不補中文。40 張自繪圖卡不變（`data/pictures.mjs`）。
- **自然拼讀 40 堂完整遷移**：以前只有第 9～12 堂接了合成字。現在 40 堂的字表、規則組、教學目標、必教字、換字梯、新字遷移、拼法分類、音節切法都來自百宏自然拼讀課程本身（YenYu-bot/bhcs-phonics 的 `src/p12/d.json`、`src/p35/data3.js`），由 `node tools/import-phonics.cjs <bhcs-phonics 資料夾>` 產生 `data/phonics/seg1～5.mjs`（每段一檔）和盤點表 `docs/platform-phonics-inventory.md`。**沒有搬任何聲音**（Phonicademy 音檔只留在原課程頁）。
  - 字庫：1169 個字，同一個英文只放在一堂（先放拼讀規則組的字，再放第 1～8 堂的字母圖卡字，最後是對比組、高頻字），ID＝`w-ph-英文`。合成資料把它們放成 5 本課本「百宏自然拼讀 第 N 段」（`ph1`～`ph5`，每堂一個單元 `unit.lesson`，單元裡照原課程的拼法組分組）：第 1～4 段分派給 A、B 班，第 5 段只分派給 A 班。課程練習、今日任務（分派了就會排進新字，排在學校課本後面）、自然拼讀都用同一筆。合成課本（cS、cA1…）不再接自然拼讀的堂次。
  - 每堂的字卡＝原課程 `quest.js` coreOf 挑的必教字（6～8 個），複習堂（24、38、39、40）從複習的那幾堂輪流挑；單元裡其他的字是額外練習，在課程練習選。
  - 挑戰的站照每一堂的目的開（`features/phonics-route.mjs` SKILLS、`features/phonics-items.mjs`）：字母名還是字母音（第 1～8 堂）、字母音辨識（第 1～15 堂選開頭字母；第 25～28 堂選開頭或結尾的子音組合）、拼讀列車（短母音、長母音、子音組合的短字）、換音列車（原課程有換字梯的堂）、拼法分類（原課程有分類的堂：聽字選拼法，或看字選唸法）、拆音節（第 23、29～37、39、40 堂；VocabMaster 和百宏課程的切法都算對）、聽寫（第 9～40 堂）、陌生字救援（新字遷移）。沒有的站在這一堂的頁面寫原因（例：第 1 段先認字母和字母音，拼讀列車從第 9 堂開始）。寫字板、讀句子、過關測驗、聲音卡等沒搬，原因寫在盤點表。
  - 拼字切塊（platform-9 改名，以前叫「切音」）：第 17～40 堂的字用原課程的拼字切塊表（長母音、母音組合、字尾 e 不發音、多音節都切好了）；聲音 ID 分三種——`letter-`、`blend-`（sh、bl、nd…）、`pattern-`（a_e、ee、ar、-ed…），三種都只走授權錄音清單（目前是空的），用到的題目只能練習、不計成績。換音列車、拼法分類、拆音節、聽寫只用整個字（瀏覽器語音），可以計分。字母名用瀏覽器語音唸大寫字母（照原課程）。
  - 我的學習的拼讀技能只列做過的堂；每堂的「n / N 項」只算那一堂有的站。老師投影、老師過關紀錄仍在原課程頁。

## 分頁與帳號（platform-7-tab，ChatGPT 複驗 P0 後找到的 P1 問題）

- **班級選擇每個分頁一份**：以前選的班只存在整個瀏覽器共用的 `SESSION_KEY`（localStorage），丙在分頁 1 A 班背誦做到 2/7、分頁 2 切到 B 班，重新整理分頁 1 就讀到 B 班。現在這個分頁選的班存在 sessionStorage（`tabClassKey(帳號)`，每個帳號一格）：重新整理同一個分頁還在、別的分頁看不到。重新整理回到這個分頁的班，今日任務、課程練習、自然拼讀的接續狀態本來就是「帳號＋班級」一格，所以接回的是這個分頁那一班的進度（同一批字、同一題）。新分頁沒選過，就用最後一次自己選的班（`SESSION_KEY` 的 classId），再沒有就用第一個班。重新整理、跟著別的分頁換帳號都不改「最後一次選的班」，只有自己按切班、選帳號才改。老師、主管的班（老師端切班）一樣。
- **帳號整個瀏覽器共用**（選這個的原因：正式版 VocabMaster 用 Firebase Auth，所有分頁同一個登入，Firestore 規則看的是 `request.auth.uid`；分頁各自登入會讓畫面上的人和真正登入的人不一樣，教室共用的裝置上也會讓下一個學生用到上一個學生的分頁）。別的分頁換了帳號（或登出、重設）：這個分頁收到 storage 事件馬上關掉作答畫面、清掉記憶體、作廢舊題目，換成那個帳號（用這個分頁替那個帳號選過的班），畫面上寫「這個瀏覽器在另一個分頁換成…登入了」；每次換畫面前也再比對一次（分頁被凍結過、沒收到事件也一樣）。重新整理照整個瀏覽器的登入。前一個人的作答、答案、班級不會出現在別的帳號底下：接續狀態的 key 都帶帳號 ID，資料層每一次讀寫也檢查登入的人。換回原來的帳號，這個分頁回到它替那個帳號選過的班，接著做。
  - 因此同一個瀏覽器不能一個分頁當學生、另一個分頁當老師同時用（另一個分頁登入老師，學生分頁會跟著變成老師）。合成版的老師朗讀字只存在這個瀏覽器，所以在合成版裡沒辦法再用「同一個瀏覽器兩個分頁」示範練習的老師朗讀（以前可以，因為切帳號要重新整理才生效）；老師在自己的裝置看朗讀字，要等正式資料層安全的跨裝置做法（見 P0）。
  - 同一班兩個分頁仍然共用同一格接續狀態（今日任務、課程練習的練習／考試／闖關、自然拼讀每一站），照 P0 的設計：同一個人同一班同一天只有一份今日任務、一場考試。
- **錯題紀錄、待訂正、拼讀技能也走原子提交**：以前 `savePracticeLog`、`saveSkillProgress` 是畫面「先讀整份 → 改 → 整份寫回」，兩個分頁同時做完練習（或同一堂兩站），後寫的蓋掉先寫的；拼讀技能存進去了但回應掉了，再存一次就多算一輪、多算再試次數；錯題訂正存不進去被空的 `catch` 吞掉，字還在待訂正、畫面什麼都沒說；合成資料層寫不進去也不報錯。現在：
  - 資料層 `commitPracticeLog(帳號, 班, {opId, add?, fixed?})`、`commitSkillRun(帳號, 班, runDelta(這一輪))`：提交那一刻讀最新的一份，只併進這一次的變更（純函式 `features/practice-log.mjs` mergePracticeLog、`features/phonics-skills.mjs` mergeSkillRun），每一次變更帶自己的 ID（記在 `ops`／`ids`），同一個 ID 重送不再記；`first` 只記第一次（別的分頁先做完的那一輪也不會被蓋掉）。寫不進去一律丟錯。正式資料層要用 runTransaction（`data/vocabmaster.mjs`）。`savePracticeLog`、`saveSkillProgress` 只留給測試放種子資料。
  - 錯字、訂正一筆一筆先放進本機的待送清單（`views/practice-outbox.mjs`，帳號＋班級一格），存好才拿掉：開新的一場練習也不會蓋掉還沒存的紀錄。結果頁存不進去寫「錯題紀錄還沒存起來」＋再存一次；訂正時題目上方寫「有 n 個字的訂正還沒存起來」，最後一個字也存不進去就停在「訂正還沒存起來」＋再存一次，不假裝訂正完成；打開課本頁、錯字本會補送（存不進去會說，錯字本也寫明還沒更新）。
  - 拼讀技能每一輪開站時就有 ID（舊的接續狀態補上）；正在存的時候按「再做一次」會等同一次存檔的結果，不會當作已經存好；回這一堂時存不進去會說，這一輪留在本機下次再存。
  - 其他吞掉的寫入：今日任務「背完」那一筆存不進去會說（完成時 `commitDailyTask` 會補上整筆 daily_progress）；老師朗讀的字送不出去會說；考試紀錄、老師朗讀字、課程指派在合成資料層寫不進去都會丟錯（畫面原本就有再存一次）；本機的接續狀態、待送清單、課程指派草稿存不進去（儲存空間滿了）會說一次（`ctx.saveLocal`）。

## P2（platform-8-p2）：補回舊功能、積分政策（盤點表 `docs/platform-feature-inventory.md`）

- **積分**（`features/points.mjs`，照舊版 app.js，不改、不重算已經拿到的）：今日任務、逾期複習第一次答對每題 10 分（訂正不加分）；自由測驗答對每題 10 分、一天最多 100、答錯加入複習本；文法答對每題 5 分、同一組一天只算第一次。完成課程 +50 照 YenYu 的決定不給（舊版的移除在草稿 #73，還沒合併）。每次提交帶 opId（記在 `point_ops`，也是積分紀錄），資料層提交那一刻讀最新的再合併：重送、兩個分頁、存檔失敗重試都只加一次；每個結果畫面寫規則。
- **逾期複習**（`#today-overdue`，`views/overdue.mjs`）：今日任務排不下的逾期字，一批最多每日上限個；用今日任務同一套背誦 → 測驗 → 訂正（`views/today-run.mjs` 換 mode）；不算今日任務進度；這批字已經被別的分頁補過就不再加分。
- **自由測驗**（`#course-quiz`）、**文法**（`#course-grammar`）：在課程練習頁上方。每題（自由測驗）／每組（文法）存一次，沒存好要說、可以再存；重新整理接著做、做完還是結果。
- **老師端**：報表（`#staff-reports`：班級 CSV 照舊版匯出成績、畫面上也有同一份表格；學生報表；主管完整匯出）、課程編輯（`#staff-edit`：新增課程、改名、單元、單字新增／編輯／刪除、貼上匯入）、文法題庫（`#staff-edit-grammar`）、帳號（`#staff-accounts`：主管管學生和老師帳號，老師只管自己班的名單）。合成版沒有密碼欄位；正式版帳號、密碼由 Firebase Auth 建立和重設。
- `tools/port-old-parsers.cjs`：只當文字讀 app.js，把文法匯入（parseGrammarText）和貼上匯入單字的解析照原樣搬到 `features/old-parsers.mjs`（`--check` 比對，單元測試會跑）。
- **班級隔離**：老師只看得到、改得到自己負責的班，學生只看自己，主管全部——資料層每一次讀寫都檢查（`features/access.mjs`：studentClassChange、newCourseClasses、requireEditCourse、requireAdmin），畫面也只列自己的班。**這仍然只是新平台自己的檢查；正式版真正的隔離由 Firestore 規則保證（bhcs-system 另開 PR），要用 Firestore Emulator 驗。**

## P1 複驗修正（platform-9-p1fix）

- **自然拼讀的字沒有全部進課程練習**（第 1 堂 19→6、第 8 堂 26→0、第 24 堂 17→10、第 38 堂 13→0…共 12 堂）：以前一個字只放在它第一次出現那一堂的單元（`word.unit`），第 1～8 堂的字母圖卡字大多先出現在後面的拼法組、複習堂的字都是前幾堂的字，所以那幾堂的單元少字或是空的。現在單元引用單字 ID（多對多，`unit.groups＝[{rule, wordIds}]`，`tools/import-phonics.cjs` 產生 `unitWords`）：每一堂的單元有這一堂全部的字，一個字還是一筆、同一個 ID（複習排程、複習本、錯字、積分都一樣），不複製單字。
  - 誰看得到：分派給這一班的課程裡，有一個單元（或課程本身）有這個字（`features/course-words.mjs`）。資料層 `getWords` 只給這些字，學生、老師要沒分派給自己班的課程一律拒絕（`requireReadCourses`）；不放寬班級權限。
  - 一個字不算兩次：今日任務、逾期複習用 `placeWords`（每個字只放一次）；課程完成、報表進度用 `courseWordIds`（含引用的字、不重複）；課程練習選字、全選這冊、單元闖關、自由測驗的字都不重複；選第 9 堂的字只算 1 課（`chosenUnits`）。
  - 課程編輯：引用的字列在「單元引用的字」，不能在引用它的課程改、刪（要到它的家那門課程改）。
- **聽寫同音字誤判**（第 24 堂播 one、打 won 被判錯）：同音字表 `data/homophones.mjs` 由 `node tools/find-homophones.mjs <cmu-pronouncing-dictionary/index.js>` 產生——CMU Pronouncing Dictionary（公有領域，北美發音）找出發音完全一樣的字，再人工核對（只收字庫裡的字和一般英文字；人名、縮寫、字母名、外文、弱讀不算，見工具裡的 KEEP、DROP_PAIRS）。字庫 1323 字裡 168 字有同音字。規則（`features/homophones.mjs`）：
  - 聽了再拼、聽了再選的題目（聽寫、拼讀列車、換音列車、字母音辨識、課程練習的打字拼字）：這個字有同音字，作答前就顯示中文語境（「中文意思 一（有同音字，照這個意思拼）」；打字拼字不管「中文意思何時出現」一定顯示），只收原本的拼法，照常計分。
  - 沒有語境可以分：陌生字救援答完才給中文，所以有同音字的陌生字先不出（沒有同音字的先出），不夠才出，出了就不計分、同音而且一樣長的拼法也算對；字沒有中文的聽寫也一樣。結果頁另外寫「有 n 題是有同音字…不計成績」。
  - 聽音選意思、聽音選圖、看英文選中文、看中文選字：選項裡不會有兩個同音字（`meaningChoices`）。同一個字的美式、英式拼法（ax／axe、gray／grey、cozy／cosy）兩種都算對，不算同音字。
- **陌生字沒有中文**：百宏自然拼讀課程本身沒給中文的 150 個陌生字（171 題）用 `data/phonics/zh-supplement.mjs` 補上——Claude 初稿，**YenYu 12/24 審定**（platform-11 換成審定版，見下面）；課程本身的資料不動，答完顯示的中文帶 `zhBy: 'supplement'`。這些字只在陌生字救援出現（不在字庫、單元、換音、拼法分類）。
- **拼字切塊和口語音節分開**：
  - 口語音節（唸音節）＝照唸的拍子切（VocabMaster 的唸音切法 ap・ple、fa・mi・ly）：資料 `skills.syll＝[{en, spokenSyllables}]`（platform-11 起拆音節只考幾拍，拼讀規則切法另外一站，見下面）、畫面 `spokenSyllableLine`／`spokenSyllableHtml`；字卡、答案那一行一律標「唸音節」，拆音節那一站寫「口語音節」。拼字積木的積木就是照唸音節切的，畫面寫明。
  - 拼字切塊＝一塊一塊的拼法和它的音（c｜a_e｜k、sh｜i｜p、r｜ai｜n，字尾 e 不發音不算一塊）：資料 `L.spellingChunks`（以前叫 `sounds`）、`spellingChunksOf`（以前 `soundsOf`）、`features/phonics-sounds.mjs spellingChunks`（以前 `segments`）；拼讀列車、陌生字救援寫「拼字切塊」、不提音節。拼讀列車播一塊亮那一塊的車廂（`chunkCars`：a_e 亮 a 和字尾 e、sh 亮兩節；以前只亮第 k 個字母）。
  - 測試 `test/platform-chunks-syllables.test.cjs` 檢查欄位名稱、站名說明，掃畫面字串：沒有一個字串同時把同一個東西叫成拼字切塊和音節；jsdom 流程 `test/platform-flow-p1fix.cjs` 檢查拼讀列車、拆音節、字卡的畫面用字。

## 複驗細節（platform-11-details，YenYu 12/24 複驗）

- **第 37 堂 banana 把 ba｜nan｜a 和 ba｜na｜na 都標成口語音節**：原因是匯入工具把原課程的「拼讀規則切法」（`SYL3`／`SPLIT`：ba|nan|a、fam|i|ly、cam|el，原課程用來判斷母音唸長還是短）當成口語音節，拆音節那一站又把 VocabMaster 的唸音切法當第二個答案。現在：
  - 拆音節（`syll`，口語音節）只考聽到幾拍：作答前畫面上沒有這個字，聽完才能選「n 拍」，答完才顯示字和一種唸法（ba・na・na，3 拍）。口語音節照原課程的聽音拍節（bhcs-phonics `src/shared/beats.json`，照字典，和字卡的唸音節一樣）；題目 `{beats, spoken, options}`（`spokenBeatItem`），key 改 `b-`。
  - 拼讀規則切法另外一站「拼字切塊」（`cut`，照拼讀規則切）：資料 `skills.cut＝[{en, ruleChunks}]`，點字母中間的縫切開，只收拼讀規則的切法，答完另外寫「唸的時候，口語音節是 ba・na・na」；key `k-`。有拆音節的 12 堂（23、29～37、39、40）都有這一站，站數 163 → 175。
  - 以前兩種都叫口語音節、站裡真的出到的字：第 32 堂 camel、lemon、seven、salad，第 34 堂 landed，第 37 堂 banana，第 39 堂 camel（資料裡另外還有第 32 堂 planet、wagon、comet、medal，第 34 堂 dishes、glasses、wishes，第 37 堂 animal、family，第 39 堂 lemon，沒排進前 4 題）。字卡、答案那一行、拼字積木本來就只用一種唸音切法，沒有混。字卡（VocabMaster 唸音切法）和原課程拍節不一樣的只有 buses（VocabMaster 當一拍）、weekend（wee-kend）——是 VocabMaster 已知切錯、YenYu 決定不改的字；拆音節照原課程拍節（buses 2 拍）。
- **第 40 堂跳到課程練習顯示「已選 2 課」**：單元引用單字（多對多）以後，「已選幾課」用「整課的字都選到了」來猜，第 38 堂的 13 個字都在第 40 堂裡，所以第 38 堂也被算成選了，範圍文字（考試紀錄的 range）也多一課。現在課程練習記住來源單元（`courseUI.src`：點整課、勾一組字、挑單字打勾都記那一課），`chosenUnits`／`rangeLabel`／`rangeChip` 帶 src 時只算點過的課；取消一課（`dropUnit`）時還在別的選了的課裡的字留著。自然拼讀跳轉只選那一堂；一場練習記 `units＝{單字: 來源單元}`（`sourceUnits`），錯題紀錄、待訂正多記 `unitId`（不是字的家那一課）。40 堂逐堂跳都只選 1 課（單元測試）。考試紀錄的欄位不變（規則只准那幾個欄位），只有 range 文字變對。
- **陌生字中文換成 YenYu 審定版**：`data/phonics/zh-supplement.mjs` 照 YenYu 回傳 CSV 的最後一欄：150 個字裡 108 個照 Claude 初稿、42 個改寫或補充（原本列為不確定的 20 個字：18 個改寫，vice、grub 照初稿），全形標點、彎引號照寫。檔頭標「Claude 初稿，YenYu 12/24 審定」，`ZH_SUPPLEMENT_UNSURE` 拿掉，改列 `ZH_SUPPLEMENT_CHANGED`（改過的 42 個字）。仍然另外放一個檔，課程本身的資料不動。
- **管理功能暫留舊版**（YenYu 12/24 決定）：刪帳號、清空學生紀錄、學期升班、批次轉班涉及歷史資料，先留在舊版 VocabMaster，等正式資料層穩定後再安全搬到新平台，最後統一到新平台（`docs/platform-feature-inventory.md`）。
- 測試：`test/platform-spoken-beats.test.cjs`、`test/platform-source-unit.test.cjs`、`test/platform-zh-supplement.test.cjs`（單元），`test/platform-flow-details.cjs`（jsdom）。

## 正式資料層（platform-10-firestore，只在 Firestore Emulator 上測過，還沒接到正式專案）

- `data/firestore/`（每個檔 500 行以內）：和合成資料層同一個介面（`data/adapter.mjs`）的正式版，讀寫 VocabMaster 原本的集合和形狀（`vm_uids`、`vm_accounts`、`vm_users`、`vm_rank`、`vm_bundles` 的 `_index`／`courses`／`w_{課程}`、`vm_classes`、`vm_class_settings`、`vm_class_progress`、`vm_exams`），新加兩個集合：`vm_practice/{學號}_{班}`（錯題紀錄、待訂正）、`vm_skills/{學號}_{班}`（拼讀技能）。
  - 登入：`signInWithPassword(學號或 Email, 密碼)` 是使用者自己在登入畫面的步驟（照 app.js `doLogin`、`resolveAccount`），密碼不存、不記；`restoreSession()` 重新整理後對回身分。
  - 每一次寫入都是 Firestore transaction：transaction 裡讀最新的那一份 → 用和合成資料層同一套純函式合併（`features/user-commit.mjs`、`points.mjs`、`practice-log.mjs`、`phonics-skills.mjs`）→ 寫回；op id（`point_ops`＋`point_op_ids`、`ops`、`runIds`）防重送。今日任務同一次 transaction 另外寫班級日摘要（`vm_class_progress`＋`classProgressReceipt`）；分數變了同一次寫排名摘要（`vm_rank`）。寫不進去一律丟錯（規則擋的轉成 `AccessError`）。
  - 兩個分頁同時交卷時，晚到的那一個被規則拿最新的那一份比對、回 permission-denied（不是衝突），SDK 不會自己重跑：`base.mjs` 的 `io.tx` 遇到 permission-denied 重讀重算最多 2 次，真的被規則擋的照樣丟錯。
  - 考試紀錄：只能新增；同一個 ID 再寫被規則擋，讀讀看有就丟 `ExamExistsError`（already-exists）。老師朗讀在正式資料層不送、不讀（還沒有安全的跨裝置做法）。
  - 還沒做（呼叫丟 code＝unimplemented，請在 VocabMaster 做）：帳號建立／修改、課程編輯、文法題庫編輯、完整成績匯出、老師朗讀。老師端的學生報表沒有積分紀錄（老師只讀班級日摘要）。
- **只有明確選用才會用**：`createFirestoreAdapter({ sdk, db, auth, emulator: true })`（`data/firestore/index.mjs`；瀏覽器用 `data/firestore/sdk.mjs` 載入 Firebase JS SDK 10.12.0，和 app.js 同一版、同一種 gstatic 載法），再 `createApp(window, { adapterKind: 'vocabmaster', adapterOptions: { firestore: … } })`。沒寫 `emulator: true` 就要寫 `production: true`，否則拒絕建立；這裡沒有放正式專案的設定。平台預設（`main.mjs`）和驗收用的單一 HTML 都不 import `data/firestore/`（單元測試檢查），所以不會載入 Firebase。
- 規則在 bhcs-system 分支 `vocab-class-isolation-rules`（另一個 PR）；這裡的 `test/fixtures/bhcs-firestore.rules` 是測試用的複本（正式規則以 bhcs-system 為準，`node tools/sync-rules-fixture.cjs <bhcs-system 資料夾>` 同步、加 `--check` 比對）。
- 測試：`npx firebase emulators:exec --config test/fixtures/firebase.platform-emulator.json --only firestore,auth --project demo-bhcs-platform "node test/platform-firestore.emu.cjs"`（需要 firebase-tools、firebase@10.12.0、@firebase/rules-unit-testing@3；CI 的 firestore-emulator job）。測試帳號由測試在 Auth Emulator 建立，密碼每次隨機、只放在記憶體。

測試：`node --test test/platform-*.test.cjs`（單元）、`node test/platform-flow.cjs`、`node test/platform-flow-practice.cjs`、`node test/platform-flow-phonics.cjs`、`node test/platform-flow-me-teacher.cjs`（jsdom，需要 jsdom）、`node test/platform-flow-p0.cjs`、`node test/platform-flow-p1.cjs`、`node test/platform-flow-tab.cjs`、`node test/platform-flow-log.cjs`、`node test/platform-flow-overdue.cjs`、`node test/platform-flow-quiz.cjs`、`node test/platform-flow-staff.cjs`、`node test/platform-flow-p1fix.cjs`、`node test/platform-flow-details.cjs`、`node test/platform-single-flow.cjs dist/platform-single.html`（jsdom），`node test/platform.e2e.cjs`、`node test/platform-p0.e2e.cjs`、`node test/platform-tab.e2e.cjs`、`node test/platform-p2.e2e.cjs`（Playwright，CI 會跑；後三個先建單一 HTML）。

## 第 ① 步：共用單字的選取、資料契約（platform-12-contract，YenYu 12/24 核定的順序 ①）

- **共用單字的選取只有一份**（`features/course-picks.mjs`）：以前課程練習有兩份——選到的字（sel）和來源單元（src），共用的字對不起來：第 38、40 堂都選了，在第 40 堂取消 cake，第 38 堂還有同一個字，總數不變；取消第 38 堂的一組，是從整份選取刪字，連第 40 堂的同一批 6 個字也一起拿掉。現在選取＝`picks＝[[單元, 單字]]`（哪一課選了哪個字）：
  - 看得到的字＝聯集；每個字的來源單元＝課本順序裡第一個選了它的課（錯題紀錄、待訂正的 unitId 記這個）。
  - 字表（看字表／挑單字）取消一個字＝這次練習不練這個字（每一課都拿掉），畫面寫「cake 從第 38 堂…、第 40 堂…一起拿掉（已選 19 → 18 個字）」；勾回來算勾的那一課。
  - 取消一組或一課＝只拿掉那一課選的；別的選了的課也有的字留著，畫面寫字數怎麼變（不變也寫）。
  - 字數、已選的課、範圍文字、卡片和每一組的勾、練習的字、錯題紀錄的 unitId 都從同一份算；選取存本機（帳號＋班級一格，`coursePicksKey`），重新整理還在；自然拼讀跳轉也寫同一份。
- **資料契約**（`docs/platform-data-contract.md`，沒有新畫面、新遊戲）：單元裡每個字的角色（必學、對比、複習、例外、未見挑戰，只有必學字算通關；40 堂由匯入工具從原課程的標記換算，不刪字）、課的定義（目標、聲音、規則、單元內分組、活動、通關）、國高中課程欄位（版本、冊次、學部；詞性、例句、易混淆字、老師設定的可接受答案）、老師任務（每天一個實例、逾期補做歸原日期、台灣時間）、每課獎勵（設定版本＋凍結副本、只能新增的帳本、待確認 → 確認一次、已確認的累計另存 vm_reward_totals，學習紀錄不動）、共用單字的借字投影 r_{課程}。platform-13 起欄位、查詢照 bhcs-system 規則，`test/platform-firestore.emu.cjs` 用真的規則跑。純函式在 `features/contract/`，資料層方法在 `data/contract-methods.mjs`（合成資料層、正式資料層同一份）。
- **判分改了一條**：字上有 `accept`（老師設定的可接受答案，可以是空的）就只收這個字＋accept，同一批中文一樣的別的字不算；舊資料（沒有 accept）照舊。目前只有合成的 C 班國中課程用契約，學生畫面看不出差別。

