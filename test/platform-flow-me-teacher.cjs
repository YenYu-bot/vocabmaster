// 我的學習、老師端（第 4 批）的完整流程（jsdom）：學生做完今日任務、一場課程考試、一站拼讀以後，紀錄出現在我的學習對的地方（同一筆單字資料）；
// 複習本加入、移出（一次改一次寫，打字搜尋不寫）；換帳號不混用、兩個班的學生每班分開；學生讀不到別人的考試紀錄；
// 老師 T1 只看得到 A 班、看不到 B 班的考試紀錄、改不了 B 班的課程指派，主管看全部；課程指派的草稿重新整理還在；
// 老師朗讀還是不在學生畫面顯示要唸的字；整套沒有 JavaScript 錯誤。
//   NODE_PATH=/path/to/node_modules node test/platform-flow-me-teacher.cjs        （需要 jsdom）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', 'platform');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const NOW = Date.parse('2026-12-23T04:00:00Z'), TODAY = '2026-12-23';
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('  ✓ ' + m); };
const jsErrors = [];
process.on('unhandledRejection', e => jsErrors.push('unhandled: ' + (e && e.stack || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
let M;

async function make({ store = null, hash = '' } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => jsErrors.push('jsdom: ' + (e.detail && e.detail.stack || e.message)));
  vc.on('error', (...a) => jsErrors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, { url: 'https://vm.test/platform/' + hash, pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, t = { dom, w, d: w.document, spoken: [] };
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = () => { throw Error('network used'); }; w.XMLHttpRequest = function () { throw Error('network used'); };
  if (store) for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
  w.SpeechSynthesisUtterance = function (x) { this.text = x; };
  w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }], cancel() {}, speak(u) { t.spoken.push(u.text); w.setTimeout(() => u.onend && u.onend(), 5); } };
  w.AudioContext = class { constructor() { this.destination = {}; } createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {} }; } createGain() { return { gain: {}, connect() {} }; } close() {} };
  t.app = M.app.createApp(w, { now: () => NOW, audioOptions: { toneMs: 5 } });
  await t.app.start(); await sleep(15);
  return t;
}
const dump = t => { const o = {}; for (let i = 0; i < t.w.localStorage.length; i++) { const k = t.w.localStorage.key(i); o[k] = t.w.localStorage.getItem(k); } return o; };
const reload = async t => { const s = dump(t), hash = t.w.location.hash; t.app.stop(); t.w.close(); const n = await make({ store: s, hash }); await sleep(40); return n; };
const click = async (el, ms = 15) => { assert.ok(el, 'missing element'); el.click(); await sleep(ms); };
const go = async (t, h, ms = 40) => { t.w.location.hash = h; await sleep(ms); };
const $ = (t, s) => t.d.querySelector(s);
const $$ = (t, s) => [...t.d.querySelectorAll(s)];
const txt = (t, s) => ($(t, s)?.textContent || '').replace(/\s+/g, ' ');
const J = (t, k, d = null) => { const v = t.w.localStorage.getItem(k); return v == null ? d : JSON.parse(v); };
const userDoc = (t, uid) => J(t, M.store.userDocKey(uid));
const writes = (t, uid) => J(t, M.store.writeLogKey(uid), []);
const gameOn = t => $(t, '#game') && !$(t, '#game').hidden;
const byZh = zh => M.seed.WORDS.find(w => w.zh === zh), byEn = en => M.seed.WORDS.find(w => w.en === en), W = en => byEn(en).id;
const login = async (t, uid) => { await go(t, '#login'); await click($(t, `[data-login="${uid}"]`), 50); };
const staffIn = async (t, id) => { await go(t, '#login'); await click($(t, `[data-staff="${id}"]`), 60); };
const denied = async (p, reason, label) => { await assert.rejects(p, e => e.code === 'permission-denied' && (!reason || e.reason === reason)); pass++; console.log('  ✓ ' + label); };

// 有圖卡、中文還沒出現（看答案時才出現）的題目：畫面上沒有中文，從這一場的接續狀態查這一題的字（只有測試查）
const promptWord = (t, q) => { const b = q.querySelector('[data-prompt] b'); if (b) return byZh(b.textContent.trim());
  const { account, classInfo } = t.app.ctx.state; for (const s of ['exam', 'practice']) { const st = JSON.parse(t.w.localStorage.getItem(M.store.courseRunKey(account.id, classInfo.id, s)) || 'null'); if (st && st.qs && st.phase === 'q') return M.seed.WORDS.find(w => w.id === st.qs[st.ans.length][0]); } return null; };
function current(t) {
  const q = $(t, '#q');
  if (q.querySelector('#sb-pool')) return { type: 'blocks', w: byZh(q.querySelector('.zh-line').textContent.trim()) };
  if (q.querySelector('#ty') && q.querySelector('[data-prompt]')) return { type: 'type', w: promptWord(t, q) };
  if (q.querySelector('#ty')) return { type: 'spell', w: byZh(q.querySelector('.prompt.zh').textContent.trim()) };
  if (q.querySelector('.opt-zh')) return { type: 'listen', w: null };
  if (q.querySelector('.opt')) return { type: 'mc', w: byEn(q.querySelector('.prompt').textContent.trim()) };
  throw Error('unknown question: ' + q.innerHTML.slice(0, 300));
}
async function answer(t, right, { exam = false } = {}) {
  const q = $(t, '#q'), c = current(t);
  const speak = () => click(q.querySelector('[data-speak]'), 40);
  if (c.type === 'listen') { await speak(); c.w = byEn(t.spoken.at(-1)); }
  if (c.type === 'mc' || c.type === 'listen') await click([...q.querySelectorAll('.opt')].find(b => (b.dataset.v === c.w.id) === right));
  else if (c.type === 'spell' || c.type === 'type') { if (c.type === 'type') await speak(); q.querySelector('#ty').value = right ? c.w.en : c.w.en + 'x'; await click($(t, '#ty-ok')); }
  else {
    await speak();
    const parts = M.syl.teachingSpellingBlocks(c.w.en), order = right ? parts : parts.slice().reverse();
    for (const p of order) await click([...q.querySelectorAll('#sb-pool .sb-chip')].find(b => b.textContent === p && !b.disabled), 3);
    await click($(t, '#sb-ok'));
  }
  if (!exam) assert.ok(q.querySelector('.feedback').className.includes(right ? 'ok' : 'bad'), 'feedback ' + c.w.en);
  await click($(t, '#g-next'), 20);
  return c;
}
// 今日任務做到完：測驗第 wrongAt 題答錯，訂正答對
async function doTask(t, wrongAt = 1) {
  await go(t, '#today'); await click($(t, '#go'));
  for (let k = 0; k < 30 && $(t, '#know'); k++) await click($(t, '#know'));
  const wrong = [];
  for (let k = 0; k < 30 && gameOn(t) && /測驗/.test(txt(t, '.g-title')); k++) { const c = await answer(t, k !== wrongAt); if (k === wrongAt) wrong.push(c.w); }
  if ($(t, '#fix-card')) { await click($(t, '#go')); for (let k = 0; k < 10 && gameOn(t); k++) await answer(t, true); }
  await sleep(40);
  assert.ok($(t, '#today-result'), 'daily task finished');
  return wrong;
}
// 課程考試：第 wrongAt 題答錯
async function doExam(t, courseId, wrongAt = 0) {
  await go(t, '#course-' + courseId); await click($(t, '#all-on')); await click($(t, '[data-mode="考試"]')); await click($(t, '#sb-go'));
  const wrong = [];
  for (let k = 0; k < 60 && gameOn(t) && !$(t, '#course-result'); k++) { const c = await answer(t, k !== wrongAt, { exam: true }); if (k === wrongAt) wrong.push(c.w); }
  await sleep(40);
  assert.ok($(t, '#course-result'), 'exam finished');
  await click($(t, '#menu')); await click($(t, '[data-mode="練習"]'));
  return wrong;
}
// 換音列車（只用整個字，可以計分）第 9 堂做完：第 1 題先錯再對
async function doSwap(t, uid, cid, n) {
  await go(t, `#phonics-${n}-swap`);
  for (let k = 0; k < 4; k++) {
    const run = J(t, M.store.phonicsRunKey(uid, cid, n, 'swap')), key = run.keys[run.att.findIndex(a => !a.done)], i = +key.slice(1), ch = M.seed.PHONICS_LESSONS[n].swap;
    const from = ch[i - 1].en, to = ch[i].en, j = [...from].findIndex((c, x) => c !== to[x]);
    await click($(t, '#q [data-speak]'), 40);
    await click($$(t, '#q .car')[j]);
    if (k === 0) await click($$(t, '#q .tile').find(b => b.dataset.l !== to[j] && b.dataset.l !== from[j]));
    await click($$(t, '#q .tile').find(b => b.dataset.l === to[j]));
    await click($(t, '#g-next'), 30);
  }
  await sleep(30); await click($(t, '#menu'), 40);
}
const typeSearch = async (t, q) => { const i = $(t, '#book-q'); i.value = q; i.dispatchEvent(new t.w.Event('input')); await sleep(220); };

(async () => {
  M = { app: await imp('app.mjs'), seed: await imp('data/synthetic-seed.mjs'), store: await imp('data/store.mjs'), rank: await imp('features/rank.mjs'), syl: await import(pathToFileURL(path.join(__dirname, '..', 'modules', 'syllables.js')).href) };
  let t = await make();

  console.log('學生甲（A 班）：先做今日任務、一場課程考試、一站拼讀');
  await login(t, 'demo-s1');
  const taskWrong = await doTask(t, 1);
  ok(userDoc(t, 'demo-s1').score === 190 && userDoc(t, 'demo-s1').daily_progress['demo-A_' + TODAY].quizDone, `今日任務完成：7 / 8 第一次答對，積分 120 → 190（錯 ${taskWrong[0].en}）`);
  ok(userDoc(t, 'demo-s1').achievements.includes('first_day') && writes(t, 'demo-s1').length === 2 && writes(t, 'demo-s1')[1].fields.includes('achievements'), '新達成的成就（第一步）併在完成那一次寫入：今日任務總共還是寫 2 次');
  const w0 = writes(t, 'demo-s1').length, score0 = userDoc(t, 'demo-s1').score;
  const examWrong = await doExam(t, 'cA1', 0);
  await doSwap(t, 'demo-s1', 'demo-A', 9);
  ok(writes(t, 'demo-s1').length === w0 && userDoc(t, 'demo-s1').score === score0, '考試、拼讀不加分、不寫學生資料');

  console.log('我的學習：紀錄出現在對的地方');
  await go(t, '#me-points', 60);
  ok($(t, '#me[data-tab="points"]') && txt(t, '#me-score') === '正式積分 190', '積分與考試：正式積分 190');
  ok(/今日任務.*計入/.test(txt(t, '#score-sources')) && /逾期複習.*計入/.test(txt(t, '#score-sources')) && /自由測驗.*一天最多 100 分.*計入/.test(txt(t, '#score-sources')) && /文法練習.*5 分.*計入/.test(txt(t, '#score-sources')), '積分來源：今日任務、逾期複習、自由測驗、文法照 VocabMaster 計入');
  ok(/課程練習、遊戲、單元闖關、考試.*不計入/.test(txt(t, '#score-sources')) && /自然拼讀.*不計入/.test(txt(t, '#score-sources')) && !/只有「今日任務」|唯一會加正式積分/.test(txt(t, '#me')), '新的練習、闖關、考試、拼讀不計入；沒有宣稱只有今日任務加分');
  const myExams = Object.keys(J(t, M.store.examsKey('demo-s1'), {}));
  ok($$(t, '#me-exams li').length === 1 && $(t, `#me-exams [data-exam="${myExams[0]}"]`) && /合成 A 課本 1/.test(txt(t, '#me-exams')) && txt(t, '#me-exams').includes(examWrong[0].en), '考試紀錄：只有自己這一場（合成 A 課本 1），列出答錯的字');
  ok(!/SeedExam/.test(t.d.body.innerHTML), '看不到同班丁的考試紀錄');
  await go(t, '#me-wrong', 60);
  const misT = txt(t, '#mistakes');
  ok(/今日任務/.test(misT) && misT.includes(taskWrong[0].en) && /課程考試/.test(misT) && misT.includes(examWrong[0].en), '錯題紀錄：今日任務的錯字和課程考試的錯字都在');
  ok($$(t, '#pending li').map(li => li.dataset.word).join() === examWrong[0].en && /課程考試・錯 1 次/.test(txt(t, '#pending')), '待訂正：只有考試答錯的字（今日任務的錯字當天就訂正了，不放進來）');
  ok($(t, '#review-buckets') && +txt(t, '[data-bucket="due"]') >= 0 && /今日任務第一次作答決定/.test(txt(t, '#me-body')), '複習排程：照 VocabMaster 分桶，說明只有今日任務改排程');
  { const li = $(t, `#mistakes li[data-word="${examWrong[0].en}"]`), w = t.app.ctx.state.words.find(x => x.id === examWrong[0].id);
    ok(li && li.textContent.includes(w.zh), '同一筆單字資料：錯題紀錄的中文和課程練習用的是同一個字'); }
  await click($(t, '#fix-all'), 30);
  ok(gameOn(t) && /錯題訂正/.test(txt(t, '.g-title')), '錯字本「訂正全部」：用課程練習的錯題訂正');
  for (let k = 0; k < 5 && gameOn(t); k++) await answer(t, true);
  await sleep(40);
  ok(t.w.location.hash === '#me-wrong' && $(t, '#pending-empty'), '訂正完回錯字本：待訂正清空');
  ok(txt(t, '#mistakes').includes(examWrong[0].en), '錯題紀錄訂正後還保留');
  await go(t, '#me-skills', 60);
  ok(/完成・第一次就答對 3 \/ 4/.test(txt(t, '#me-skills [data-lesson="9"] [data-skill="swap"]')) && /1 \/ 5 項/.test(txt(t, '#me-skills [data-lesson="9"]')), '拼讀技能：第 9 堂換音列車完成、第一次就答對 3 / 4');
  await go(t, '#me-badges', 40);
  ok($(t, '[data-badge="first_day"].done') && $(t, '[data-badge="score_100"].done') && !$(t, '[data-badge="score_500"].done') && /0 \/ 15 種/.test(txt(t, '#dex-title')), '成就：第一步、百分達人已解鎖；積分高手還沒；怪物圖鑑 0 / 15');

  console.log('排名：名字遮過，自己顯示全名');
  await go(t, '#me-rank', 60);
  const rk = txt(t, '#rank-list');
  ok(/合成同學甲（我）/.test(rk) && /合○丙/.test(rk) && /合○丁/.test(rk) && !/合成同學丙|合成同學丁/.test(rk) && !/乙|戊/.test(rk), '班級排名：自己全名，同學只留頭尾字；看不到別班');
  ok($$(t, '#rank-list li').map(li => li.dataset.rankId).join() === 'other,me,other' && /200 分/.test(txt(t, '#rank-list li:first-child')), '照積分排：丙 200、甲 190、丁 150');
  await click($(t, '[data-rank-mode="week"]'), 60);
  ok($(t, '#rank-list[data-mode="week"]') && /\+70 分/.test(txt(t, '#rank-list li.me')) && /\+30 分/.test(txt(t, '#rank-list')), '本週：甲多拿 70 分、丁 30 分（score − weekBase）');
  await click($(t, '[data-rank-mode="school"]'), 60);
  ok($$(t, '#rank-list li').length === 5 && /合○乙/.test(txt(t, '#rank-list')) && /合○戊/.test(txt(t, '#rank-list')), '全校前 30：5 個人，名字都遮過');
  ok(M.rank.rankName('王小明') === '王○明' && M.rank.rankName('王明') === '王○' && M.rank.rankName('王') === '王', 'rankName 和 VocabMaster 一樣');

  console.log('單字本、複習本：打字不寫，加入／移出一次寫一次');
  await go(t, '#me', 40);
  ok($(t, '#me[data-tab="book"]') && /已學 \d+ 字/.test(txt(t, '#book-title')) && !$(t, '#book-list [data-word="robot"]') && $(t, '#book-list [data-word="cat"]'), '單字本：沒輸入時列已學的字');
  let wn = writes(t, 'demo-s1').length;
  await typeSearch(t, 'ca'); await typeSearch(t, 'cat');
  ok($(t, '#book-list [data-word="cat"]') && !$(t, '#book-list [data-word="hat"]') && writes(t, 'demo-s1').length === wn, '搜尋 cat：只重畫結果，打字沒有寫入');
  await typeSearch(t, '貓');
  ok($(t, '#book-list [data-word="cat"]') && $(t, '#book-list [data-word="panda"]') && /未學習/.test(txt(t, '#book-list [data-word="panda"]')), '搜中文「貓」：cat 和 panda（還沒學，標未學習）');
  await typeSearch(t, 'melon');
  ok($(t, '#book-none'), '別班的字（melon，只在 B 課本 1）搜不到');
  await typeSearch(t, 'hat');
  const nb0 = userDoc(t, 'demo-s1').notebook.slice();
  const addHat = $(t, '#book-list [data-word="hat"] [data-nb="add"]');
  addHat.click(); addHat.click(); await sleep(40);
  ok(writes(t, 'demo-s1').length === wn + 1 && writes(t, 'demo-s1').at(-1).fields.join() === 'notebook' && userDoc(t, 'demo-s1').notebook.includes(W('hat')), '加入複習本：連按兩次只寫一次，只改 notebook');
  ok($(t, '#book-q').value === 'hat' && $(t, '#book-list [data-word="hat"] [data-nb="del"]'), '寫完畫面還留在剛才的搜尋，按鈕變成移出');
  await go(t, '#me-notebook', 40);
  const nbIds = userDoc(t, 'demo-s1').notebook;
  ok($$(t, '#nb-list li').length === nbIds.length && $(t, '#nb-list [data-word="hat"]'), `複習本：${nbIds.length} 個字（今日任務答錯自動加入的、剛加入的 hat）`);
  wn = writes(t, 'demo-s1').length;
  await click($(t, '#nb-list [data-word="hat"] [data-nb="del"]'), 40);
  ok(writes(t, 'demo-s1').length === wn + 1 && !userDoc(t, 'demo-s1').notebook.includes(W('hat')) && !$(t, '#nb-list [data-word="hat"]'), '移出 hat：寫一次');
  t = await reload(t);
  ok($(t, '#me[data-tab="notebook"]') && !$(t, '#nb-list [data-word="hat"]') && $$(t, '#nb-list li').length === userDoc(t, 'demo-s1').notebook.length, '重新整理：停在複習本，hat 不在');
  wn = writes(t, 'demo-s1').length;
  await click($(t, '#nb-clear')); await click($(t, '#nb-clear-ok'), 50);
  ok(writes(t, 'demo-s1').length === wn + 1 && userDoc(t, 'demo-s1').notebook.length === 0 && $(t, '#nb-empty'), '全部移出：確認後只寫一次');
  ok(nb0.length > 0, '（開始前複習本有字）');

  console.log('換帳號：乙看不到甲的東西；資料層拒絕讀別人的');
  await login(t, 'demo-s2');
  await go(t, '#me-points', 60);
  ok(txt(t, '#me-score') === '正式積分 80' && $(t, '#me-exams-empty') && !t.d.body.innerHTML.includes(myExams[0]), '乙：積分 80，沒有考試紀錄（看不到甲的）');
  await go(t, '#me-wrong', 60);
  ok($(t, '#pending-empty') && $(t, '#mistakes-empty'), '乙的錯字本是空的（沒有甲的錯題、待訂正）');
  await go(t, '#me-rank', 60);
  ok(!/甲/.test(txt(t, '#rank-list')) && /合成同學乙（我）/.test(txt(t, '#rank-list')), '乙的班級排名（B 班）沒有甲');
  const ad = t.app.ctx.adapter;
  await denied(ad.listExamRecords('demo-s1', 'demo-A'), 'not-self', '資料層：乙讀甲的考試紀錄被拒絕');
  await denied(ad.getExamRecord(myExams[0]), 'not-self', '資料層：乙用考試 ID 讀甲的那一場也被拒絕');
  await denied(ad.getUser('demo-s1'), 'not-self', '資料層：乙讀甲的學習紀錄被拒絕');
  await denied(ad.updateUser('demo-s1', { notebook: [] }), 'not-self', '資料層：乙改甲的複習本被拒絕');
  await denied(ad.commitNotebook('demo-s1', { remove: ['w-cA1-map'] }), 'not-self', '資料層：乙用原子提交改甲的複習本也被拒絕');
  await denied(ad.commitDailyTask('demo-s1', { key: 'demo-A_' + TODAY, classId: 'demo-A', today: TODAY, st: { quiz: [], ans: [] }, wordIds: [] }), 'not-self', '資料層：乙替甲提交今日任務被拒絕');
  await denied(ad.getPracticeLog('demo-s1', 'demo-A'), 'not-self', '資料層：乙讀甲的錯題紀錄被拒絕');
  await denied(ad.listRank('class', 'demo-A'), 'other-class', '資料層：乙讀 A 班的班級排名被拒絕');
  await denied(ad.listClassProgress('demo-B', [TODAY]), 'not-staff', '資料層：學生讀班級進度被拒絕');
  await go(t, '#staff', 40);
  ok($(t, '#staff-refused') && !$(t, '#staff-roster'), '學生打開 #staff：只看到「這是老師端」，沒有名單');

  console.log('兩個班的學生（丙）：每個班分開');
  await login(t, 'demo-s3');
  await doTask(t, 2);
  await doExam(t, 'cS', 0);
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-B"]'), 50);
  await doExam(t, 'cB1', 1);
  await go(t, '#me', 40); await typeSearch(t, 'dog');
  await click($(t, '#book-list [data-word="dog"] [data-nb="add"]'), 40);
  await go(t, '#me-points', 60);
  const s3B = $$(t, '#me-exams li');
  ok(s3B.length === 1 && /合成 B 課本 1/.test(txt(t, '#me-exams')), '丙在 B 班：考試紀錄只有 B 班那一場');
  await go(t, '#me-notebook', 40);
  ok($(t, '#nb-list [data-word="dog"]'), '丙在 B 班：複習本有 dog');
  await go(t, '#home'); await click($(t, '#class-switch [data-class="demo-A"]'), 50);
  await go(t, '#me-points', 60);
  ok($$(t, '#me-exams li').length === 1 && /合成共用課本/.test(txt(t, '#me-exams')) && !/合成 B 課本 1/.test(txt(t, '#me-exams')), '丙切到 A 班：只看到 A 班那一場（共用課本）');
  await go(t, '#me-notebook', 40);
  ok(!$(t, '#nb-list [data-word="dog"]') && /另有 1 個字在別班的課程/.test(txt(t, '#nb-elsewhere')), '丙在 A 班：複習本不列 B 班的 dog，只說別班還有 1 個字');
  await go(t, '#me-skills', 60);
  ok(!/完成・/.test(txt(t, '#me-skills')), '丙在 A 班：拼讀技能是丙自己的（沒有甲的紀錄）');

  console.log('老師 T1（A 班）');
  await staffIn(t, 'demo-t1');
  ok($(t, '#staff[data-page="staff"]') && $$(t, '#staff-classes [data-staff-class]').map(b => b.dataset.staffClass).join() === 'demo-A', '老師端：導覽換成老師的，班級只有 A 班');
  ok($$(t, '#topnav a').map(a => a.getAttribute('href')).join() === '#staff,#staff-wrong,#staff-exams,#staff-courses,#staff-skills,#staff-reports,#staff-edit,#staff-accounts', '老師的導覽：學生進度、易錯字、考試紀錄、課程指派、拼讀技能，P2 加報表、課程編輯、帳號（沒有學生入口）');
  const roster = $$(t, '#staff-roster li[data-student]').map(li => li.dataset.student);
  await click($$(t, '[data-filter]').find(b => b.dataset.filter === 'all'), 40);
  const all = $$(t, '#staff-roster li[data-student]').map(li => [li.dataset.student, li.dataset.status]);
  ok(all.map(x => x[0]).sort().join() === 'demo-s1,demo-s3,demo-s4' && Object.fromEntries(all)['demo-s1'] === 'done' && Object.fromEntries(all)['demo-s4'] === 'waiting', '全班：甲、丙、丁；甲今天已完成、丁未收到紀錄（看不到乙、戊）');
  ok(roster.join() === 'demo-s4' && /第一次答對 7 \/ 8/.test(txt(t, '[data-student="demo-s1"]')), '待追蹤只有丁；甲顯示第一次答對 7 / 8');
  ok(!/合成同學乙|合成同學戊/.test(t.d.body.textContent), '畫面上沒有 B 班學生的名字');
  await go(t, '#staff');
  ok($(t, '#staff-read').getAttribute('href') === '#teacher' && /百宏自然拼讀/.test(txt(t, '#staff-phonics-note')) && /不搬進學生平台/.test(txt(t, '#staff-phonics-note')), '老師朗讀從老師端打得開；自然拼讀投影、過關紀錄留在原本的課程頁');
  await go(t, '#staff-wrong', 60);
  ok(/至少要有 3 名學生/.test(txt(t, '#staff-wrong')), '易錯字（今天）：只有 2 名學生有錯字資料，不排名');
  await click($(t, '[data-wrong-days="7"]'), 60);
  ok($(t, '#staff-wrong[data-days="7"]') && $(t, '#wrong-list') && txt(t, '#wrong-list').includes('map') && /3 名學生/.test(txt(t, '#wrong-sample')), '易錯字（近 7 天）：3 名學生，列出 map 等易錯字');
  ok(!$$(t, '#wrong-list li').some(li => /dog|frog|box/.test(li.textContent)), '易錯字沒有 B 班的字');
  await go(t, '#staff-exams', 60);
  const ex = $$(t, '#staff-exams li').map(li => [li.dataset.exam.split('_')[0], li.dataset.class]);
  ok(ex.length === 3 && ex.every(([, c]) => c === 'demo-A') && ex.map(x => x[0]).sort().join() === 'demo-s1,demo-s3,demo-s4', 'T1 的考試紀錄：A 班甲、丙、丁各一場；沒有 B 班的（丙在 B 班那場、戊的）');
  ok($(t, '#exam-csv') && !$(t, '#staff-all'), '可以下載 CSV；老師沒有「全部班級」');
  const tad = t.app.ctx.adapter;
  await denied(tad.listClassExamRecords('demo-B'), 'other-class', '資料層：T1 讀 B 班考試紀錄被拒絕');
  await denied(tad.listClassExamRecords(), 'other-class', '資料層：T1 不帶班讀全部考試紀錄被拒絕');
  await denied(tad.getExamRecord('demo-s5_SeedExamB1bbbbbb'), 'not-self', '資料層：T1 用考試 ID 讀 B 班戊的那一場被拒絕');
  await denied(tad.listClassProgress('demo-B', [TODAY]), 'other-class', '資料層：T1 讀 B 班每日任務被拒絕');
  await denied(tad.listClassStudents('demo-B'), 'other-class', '資料層：T1 讀 B 班名單被拒絕');
  await denied(tad.listClassSkills('demo-B'), 'other-class', '資料層：T1 讀 B 班拼讀技能被拒絕');
  await denied(tad.getUser('demo-s1'), 'not-self', '資料層：老師讀學生整份學習紀錄被拒絕（只給班級摘要）');
  await go(t, '#staff-skills', 60);
  ok(/換音列車 1 \/ 3 人完成・第一次就答對 3 \/ 4/.test(txt(t, '#staff-skills [data-lesson="9"]')), '拼讀技能（全班）：第 9 堂換音列車 1 / 3 人完成');

  console.log('課程指派：T1 只能改自己的班');
  await go(t, '#staff-courses', 60);
  ok($$(t, '#assign-list [data-course]').map(li => li.dataset.course).join() === 'cS,cA1,cA2,ph1,ph2,ph3,ph4,ph5' && $$(t, '#assign-others [data-course]').map(li => li.dataset.course).join() === 'cB1,cX' && $(t, '#assign-loose [data-course="cU"]'), '可以指派：cS、cA1、cA2、百宏自然拼讀 5 本；別班的（cB1、cX）、未分派的（cU）鎖住');
  ok($$(t, '[data-assign="cS"]').map(b => b.value).join() === 'demo-A' && /別班：合成 B 班/.test(txt(t, '[data-course="cS"]')), '共用課本：T1 只有 A 班可以勾，B 班寫「只有主管能改」');
  { const b = $(t, '[data-assign="cA1"]'); b.checked = false; b.dispatchEvent(new t.w.Event('change')); await sleep(40); }
  ok($(t, '[data-course="cA1"] [data-draft]') && J(t, M.store.assignDraftKey('demo-t1', 'cA1')).classIds.length === 0, '取消 cA1 的 A 班：只存草稿，還沒寫');
  t = await reload(t);
  ok($(t, '#staff[data-page="staff-courses"]') && $(t, '[data-course="cA1"] [data-draft]') && !$(t, '[data-assign="cA1"]').checked, '重新整理：草稿還在');
  await click($(t, '[data-save="cA1"]'), 40);
  ok(/至少要留一個班/.test(txt(t, '[data-msg="cA1"]')) && (await t.app.ctx.adapter.getCourses()).find(c => c.id === 'cA1').classIds.join() === 'demo-A', '儲存被拒絕：至少要留一個班，課程沒變');
  await click($(t, '[data-undo="cA1"]'), 40);
  { const b = $(t, '[data-assign="cS"]'); b.checked = false; b.dispatchEvent(new t.w.Event('change')); await sleep(40); }
  await click($(t, '[data-save="cS"]'), 60);
  ok((await t.app.ctx.adapter.getCourses()).find(c => c.id === 'cS').classIds.join() === 'demo-B' && $(t, '#assign-others [data-course="cS"]'), '取消共用課本的 A 班：存好了，B 班照舊；現在 cS 只在 B 班，T1 不能再改');
  const t1 = t.app.ctx.adapter;
  await assert.rejects(t1.setCourseClasses('cB1', ['demo-B', 'demo-A']), e => e.reason === 'not-your-course'); pass++; console.log('  ✓ 資料層：T1 把 B 班的課程加到 A 班被拒絕');
  await assert.rejects(t1.setCourseClasses('cA2', ['demo-A', 'demo-B']), e => e.reason === 'other-class'); pass++; console.log('  ✓ 資料層：T1 把自己的課程加到 B 班被拒絕');
  await assert.rejects(t1.setCourseClasses('cU', ['demo-A']), e => e.reason === 'admin-only'); pass++; console.log('  ✓ 資料層：T1 指派未分派的課程被拒絕（只有主管）');

  console.log('主管：看全部，可以指派任何班');
  await staffIn(t, 'demo-admin');
  ok($$(t, '#staff-classes [data-staff-class]').length === 3, '主管看得到 A、B、C 三班');
  await go(t, '#staff-exams-all', 60);
  ok($$(t, '#staff-exams li').length === 5 && $$(t, '#staff-exams li').some(li => li.dataset.class === 'demo-B'), '主管：全部班級的考試紀錄（A 班 3 場、B 班 2 場）');
  await go(t, '#staff-courses', 60);
  for (const id of ['demo-A', 'demo-B']) { const b = $$(t, '[data-assign="cS"]').find(x => x.value === id); if (!b.checked) { b.checked = true; b.dispatchEvent(new t.w.Event('change')); await sleep(40); } }
  await click($(t, '[data-save="cS"]'), 60);
  { const b = $$(t, '[data-assign="cU"]').find(x => x.value === 'demo-A'); b.checked = true; b.dispatchEvent(new t.w.Event('change')); await sleep(40); }
  await click($(t, '[data-save="cU"]'), 60);
  const cs = await t.app.ctx.adapter.getCourses();
  ok(cs.find(c => c.id === 'cS').classIds.sort().join() === 'demo-A,demo-B' && cs.find(c => c.id === 'cU').classIds.join() === 'demo-A', '主管把共用課本改回 A、B 兩班，把未分派的課本指派給 A 班');
  await login(t, 'demo-s1');
  await go(t, '#course');
  ok($$(t, '#spines .spine:not(.locked)').some(s => /合成未分派課本/.test(s.textContent)), '學生甲現在打得開剛指派的課本');

  console.log('老師朗讀：學生畫面不顯示要唸的字');
  t.app.ctx.audio.teacher = true;
  await go(t, '#course-cA1'); await click($(t, '#all-on'));
  await click($(t, '#sel-panel [data-game="p:listen"]'), 30);
  { const cue = () => J(t, M.store.CUE_KEY);
    await click($(t, '#q [data-speak]'), 20);
    const word = cue() && cue().word;
    ok(word && !txt(t, '#game').includes(word) && /請聽老師唸/.test(txt(t, '#game')), `學生畫面看不到要唸的字（${word} 只送到老師端）`);
    t.app.ctx.courseRun.clear('practice'); t.app.ctx.frame.close();
    await staffIn(t, 'demo-t1'); await go(t, '#teacher');
    ok(txt(t, '#cue-word') === word, '老師登入後從老師端開老師朗讀畫面：看得到要唸的字'); }

  ok(jsErrors.length === 0, '整套流程沒有 JavaScript 錯誤' + (jsErrors.length ? '：' + jsErrors.join(' | ') : ''));
  console.log(`\n全部通過：${pass} 項`);
  t.app.stop(); t.w.close();
  process.exit(0);
})().catch(e => { console.error(e); console.error(jsErrors); process.exit(1); });
