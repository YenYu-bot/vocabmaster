import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, deleteField, runTransaction, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, updatePassword, onAuthStateChanged, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

// VocabMaster 與教室日誌、百宏靈獸共用 bhcs-system 這個 Firebase 專案：
// 同一組主管／老師帳號，規則寫在 bhcs-system repo 的 firestore.rules（vm_ 開頭的區段）。
const firebaseConfig = {
  apiKey: "AIzaSyA4l5zcyEVzbLfpeCbDvDjQsw2Rfkfizao",
  authDomain: "bhcs-system.firebaseapp.com",
  projectId: "bhcs-system",
  storageBucket: "bhcs-system.firebasestorage.app",
  messagingSenderId: "920353312937",
  appId: "1:920353312937:web:7517cabddd3aacd83659b8"
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// ── DB helpers ────────────────────────────────────────────────
// VocabMaster 的集合一律加 vm_ 前綴，避免和教室日誌的 classes 等集合撞名。
const C = name => 'vm_' + name;
async function getAll(col) {
  if (col === 'courses') return bundledCourses();
  if (col === 'words') return bundledWords();
  const snap = await getDocs(collection(db, C(col)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function getOne(col, id) {
  const snap = await getDoc(doc(db, C(col), id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}
async function setOne(col, id, data) {
  if (BUNDLED.includes(col)) return bundleWrite(col, id, data);
  await setDoc(doc(db, C(col), id), data);
  if (col === 'users' && typeof data.score === 'number') syncRank(id, data.score);
}
async function updateOne(col, id, data) {
  if (BUNDLED.includes(col)) return bundleWrite(col, id, data);
  await updateDoc(doc(db, C(col), id), data);
  if (col === 'users' && typeof data.score === 'number') syncRank(id, data.score);
}
async function delOne(col, id) {
  if (BUNDLED.includes(col)) return bundleWrite(col, id, null);
  await deleteDoc(doc(db, C(col), id));
  if (col === 'users') deleteDoc(doc(db, C('rank'), id)).catch(() => {});
}

// ── 教材儲存：課程與單字打包成少數幾份文件 ───────────────────
// 一個單字一份文件的話，全校有好幾千份，登入一次就是好幾千次讀取；bhcs-system 是免費方案
// （每天 5 萬次，且和教室日誌共用），所以改成：
//   vm_bundles/_index   = { c: 課程版本, w: { 課程id: 單字版本 } }   ← 登入只讀這一份
//   vm_bundles/courses  = { ver, items: { 課程id: 課程資料 } }       ← 全部課程一份
//   vm_bundles/w_{課程id} = { cid, ver, words: { 單字id: 單字資料 } } ← 一個課程一份
// 瀏覽器用 IndexedDB 存一份，版本相同就不重抓。學生只抓自己班級的課程。
// 程式其他地方照舊呼叫 getAll／setOne／updateOne／delOne('words'|'courses')，由這一層轉換。
const BUNDLED = ['words', 'courses'];
const bundleRef = id => doc(db, C('bundles'), id);
const B = { idx: null, idxAt: 0, idxLoading: null,
            courses: null, coursesVer: null,        // Map 課程id → 資料
            words: {}, wordVer: {}, wordCid: new Map(),   // words[cid] = Map 單字id → 資料
            q: null };
function resetBundles() { B.idx = null; B.idxAt = 0; B.courses = null; B.coursesVer = null; B.words = {}; B.wordVer = {}; B.wordCid = new Map(); }
function idb() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open('vocabmaster-cache', 2);
    rq.onupgradeneeded = () => { const d = rq.result; if (d.objectStoreNames.contains('content')) d.deleteObjectStore('content'); d.createObjectStore('content'); };
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
}
async function idbGet(key) {
  try { const d = await idb(); return await new Promise(res => { const r = d.transaction('content').objectStore('content').get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); }
  catch { return null; }
}
async function idbSet(key, val) {
  try { const d = await idb(); await new Promise(res => { const t = d.transaction('content', 'readwrite'); t.objectStore('content').put(val, key); t.oncomplete = res; t.onerror = res; t.onabort = res; }); }
  catch { /* 無痕模式等存不進去就算了，下次重抓 */ }
}
async function bundleIndex() {
  if (B.idx && Date.now() - B.idxAt < 60000) return B.idx;
  if (!B.idxLoading) B.idxLoading = getDoc(bundleRef('_index')).then(snap => {
    const d = snap.exists() ? snap.data() : {};
    B.idx = { c: d.c || 0, w: d.w || {} }; B.idxAt = Date.now();
    return B.idx;
  }).finally(() => { B.idxLoading = null; });
  return B.idxLoading;
}
async function loadCourses() {
  const idx = await bundleIndex();
  if (B.courses && B.coursesVer === idx.c) return B.courses;
  let items = null;
  const hit = idx.c ? await idbGet('courses') : null;
  if (hit && hit.ver === idx.c) items = hit.items;
  else if (idx.c) {
    const snap = await getDoc(bundleRef('courses'));
    items = snap.exists() ? (snap.data().items || {}) : {};
    idbSet('courses', { ver: idx.c, items });
  }
  B.courses = new Map(Object.entries(items || {})); B.coursesVer = idx.c;
  return B.courses;
}
function courseInClass(c, classId) {
  if (Array.isArray(c.classIds)) return c.classIds.includes(classId);
  return c.classIds === undefined ? c.classId === classId : false;
}
async function loadWordBundle(cid, idx) {
  const ver = idx.w[cid] || 0;
  if (B.words[cid] && B.wordVer[cid] === ver) return;
  let words = {};
  if (ver) {
    const hit = await idbGet('w_' + cid);
    if (hit && hit.ver === ver) words = hit.words;
    else {
      const snap = await getDoc(bundleRef('w_' + cid));
      words = snap.exists() ? (snap.data().words || {}) : {};
      idbSet('w_' + cid, { ver, words });
    }
  }
  B.words[cid] = new Map(Object.entries(words)); B.wordVer[cid] = ver;
  for (const wid of B.words[cid].keys()) B.wordCid.set(wid, cid);
}
async function loadWords() {
  const idx = await bundleIndex(), courses = await loadCourses();
  // 學生只需要自己班級的課程；職員要管理全部
  const wanted = [...courses.entries()]
    .filter(([, c]) => CU?.role !== 'student' || (CU.classes || []).some(cl => courseInClass(c, cl)))
    .map(([cid]) => cid);
  await Promise.all(wanted.map(cid => loadWordBundle(cid, idx)));
  return wanted;
}
async function bundledCourses() {
  const m = await loadCourses();
  return [...m.entries()].map(([id, c]) => ({ ...c, id }));
}
async function bundledWords() {
  const cids = await loadWords(), out = [];
  for (const cid of cids) for (const [id, w] of B.words[cid] || []) out.push({ ...w, id });
  return out;
}
// 寫入：把同一瞬間的多筆改動合併成每份文件一次寫入（匯入一批單字、拖曳排序都會一次送出
// 幾十到幾百筆）。data 為 null 表示刪除。回傳的 Promise 在寫入完成、記憶體也更新後才結束。
async function bundleWrite(col, id, data) {
  if (CU?.role !== 'admin') throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
  const { id: _i, ...clean } = data || {};
  let cid = null;
  if (col === 'words') {
    cid = clean.cid || B.wordCid.get(id);
    if (!cid) { await loadWords(); cid = B.wordCid.get(id); }
    if (!cid) throw new Error('找不到這個單字所屬的課程');
  }
  const q = (B.q ??= { words: {}, courses: {}, dropped: new Set(), waiters: [], timer: null });
  if (col === 'courses') {
    if (data === null) { q.dropped.add(id); delete q.courses[id]; delete q.words[id]; }
    else { q.courses[id] = { ...(q.courses[id] || {}), ...clean }; q.dropped.delete(id); }
  } else if (!q.dropped.has(cid)) {
    const ops = (q.words[cid] ??= {});
    ops[id] = data === null ? null : { ...(ops[id] || {}), ...clean };
  }
  return new Promise((res, rej) => { q.waiters.push([res, rej]); q.timer ??= setTimeout(() => { B.chain = (B.chain || Promise.resolve()).then(flushBundles); }, 40); });
}
async function flushBundles() {
  const q = B.q; B.q = null;
  if (!q) return;
  try {
    // 先確定手上有這些文件的最新內容，改動才能正確疊上去
    const idx = await bundleIndex(); await loadCourses();
    const touched = Object.keys(q.words).filter(cid => !q.dropped.has(cid));
    await Promise.all(touched.map(cid => loadWordBundle(cid, idx)));
    const ver = Date.now(), idxPatch = {}, jobs = [];
    for (const cid of touched) {
      const m = B.words[cid], words = {};
      for (const [wid, d] of Object.entries(q.words[cid])) {
        if (d === null) { words[wid] = deleteField(); m.delete(wid); B.wordCid.delete(wid); }
        else { words[wid] = d; m.set(wid, { ...(m.get(wid) || {}), ...d }); B.wordCid.set(wid, cid); }
      }
      jobs.push(setDoc(bundleRef('w_' + cid), { cid, ver, words }, { merge: true }));
      (idxPatch.w ??= {})[cid] = ver;
    }
    const items = {};
    for (const [cid, d] of Object.entries(q.courses)) { items[cid] = d; B.courses.set(cid, { ...(B.courses.get(cid) || {}), ...d }); }
    for (const cid of q.dropped) {
      items[cid] = deleteField(); B.courses.delete(cid);
      for (const wid of (B.words[cid] || new Map()).keys()) B.wordCid.delete(wid);
      delete B.words[cid]; delete B.wordVer[cid];
      jobs.push(deleteDoc(bundleRef('w_' + cid))); (idxPatch.w ??= {})[cid] = deleteField();
    }
    if (Object.keys(items).length) { jobs.push(setDoc(bundleRef('courses'), { ver, items }, { merge: true })); idxPatch.c = ver; }
    await Promise.all(jobs);
    await setDoc(bundleRef('_index'), idxPatch, { merge: true });
    // 記憶體裡已經是寫入後的內容：把版本與本機快取對齊，就不用再重抓
    if (idxPatch.c) { B.idx.c = ver; B.coursesVer = ver; idbSet('courses', { ver, items: Object.fromEntries(B.courses) }); }
    for (const cid of touched) { B.idx.w[cid] = ver; B.wordVer[cid] = ver; idbSet('w_' + cid, { ver, words: Object.fromEntries(B.words[cid]) }); }
    for (const cid of q.dropped) delete B.idx.w[cid];
    q.waiters.forEach(([res]) => res());
  } catch (e) {
    resetBundles();                      // 寫入失敗：丟掉記憶體裡的改動，下次讀取重新對齊
    q.waiters.forEach(([, rej]) => rej(e));
  }
}

// ── 排名摘要 ──────────────────────────────────────────────────
// 學生讀不到別人的 vm_users（完整學習紀錄），排名只看 vm_rank/{帳號} 這份摘要：
// { name, score, classes, learned, done, updatedAt }。積分一變動就同步。
function syncRank(id, score) {
  if (!CU) return;
  const ref = doc(db, C('rank'), id);
  const p = (CU.role === 'student' && CU.id === id)
    ? setDoc(ref, { name: CU.name || id, score, classes: CU.classes || [],
        learned: Object.keys(CU_DATA?.known || {}).length, done: (CU_DATA?.completed_courses || []).length, updatedAt: Date.now() })
    : updateDoc(ref, { score, updatedAt: Date.now() });   // 老師改學生資料：只動分數，摘要還沒建就略過
  p.catch(() => {});
  clearRankCache();
}
const SCHOOL_RANK_LIMIT = 30;
const rankReads = new Map();
function clearRankCache() { rankReads.clear(); }
function rankClasses(student) { return [...new Set(student.classes || [])].sort(); }
function rankKey(mode, student) { return JSON.stringify([student.id, mode, rankClasses(student)]); }
async function getRankDocs(mode, student) {
  const classes = rankClasses(student), key = rankKey(mode,student);
  const cached = rankReads.get(key);
  if (cached && Date.now() - cached.at < 60000) return cached.promise;
  const ranks = collection(db, C('rank'));
  const lookups = mode === 'school'
    ? [query(ranks, orderBy('score', 'desc'), limit(SCHOOL_RANK_LIMIT))]
    : classes.map(cid => query(ranks, where('classes', 'array-contains', cid)));
  const promise = Promise.all(lookups.map(q => getDocs(q))).then(snaps => {
    const rows = new Map();
    for (const snap of snaps) for (const d of snap.docs) rows.set(d.id, {...d.data(), id:d.id});
    return [...rows.values()].sort((a,b)=>(b.score||0)-(a.score||0)||a.id.localeCompare(b.id));
  });
  rankReads.set(key, {at:Date.now(), promise});
  promise.catch(() => { if (rankReads.get(key)?.promise === promise) rankReads.delete(key); });
  return promise;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch])); }
function normName(s) { return String(s || '').replace(/\s+/g, '').trim(); }   // 與百宏靈獸的 nameKey 同一套寫法

// ── 帳號制度（Firebase Auth）──────────────────────────────────
// 主管：admin@bhcs.local，或 admins/{uid} 列出的備援主管（真實 Email）。
// 老師：教室日誌建立的帳號（teachers/{uid}、logins/{userId}），VocabMaster 不另外建。
// 學生：學號（bhcs00001）對應合成信箱 {學號}@stu.bhcs.local。
//   logins/{學號}          : { authEmail, uid }            ← 登入前查學號 → 信箱（規則只開單筆 get）
//   vm_uids/{uid}          : { accountId, role:'student' } ← 規則用它把登入者對回學號
//   vm_accounts/{學號}     : { role, name, nameKey, classes, uid, authEmail }（不存密碼）
//   vm_accounts/{老師帳號} : { role:'admin', assignedClasses } ← 只記這位老師在 VocabMaster 負責哪些班
const ADMIN_USER = 'admin';
const ADMIN_EMAIL = 'admin@bhcs.local';
const STU_SUFFIX = '@stu.bhcs.local';
const PASS_MIN = 6;   // Firebase Auth 最少 6 碼
function isSuper() { return !!(CU && CU.isSuper); }
// 建立其他使用者時用第二個 app，才不會把目前登入的主管踢掉
async function createAuthUser(email, pass) {
  const name = 'secondary';
  const sApp = getApps().some(a => a.name === name) ? getApp(name) : initializeApp(firebaseConfig, name);
  const sAuth = getAuth(sApp);
  const cred = await createUserWithEmailAndPassword(sAuth, email, pass);
  const uid = cred.user.uid;
  await signOut(sAuth);
  return uid;
}
function authErrMsg(e) {
  const c = e?.code || '';
  if (/wrong-password|invalid-credential|invalid-login-credentials|user-not-found|invalid-email/.test(c)) return '帳號或密碼錯誤';
  if (/email-already-in-use/.test(c)) return '此帳號已存在';
  if (/weak-password/.test(c)) return `密碼至少 ${PASS_MIN} 碼`;
  if (/too-many-requests/.test(c)) return '嘗試次數過多，請稍後再試';
  if (/network-request-failed/.test(c)) return '連線失敗，請檢查網路';
  if (/requires-recent-login/.test(c)) return '請重新登入後再試';
  if (/permission-denied/.test(c)) return '沒有權限執行這個動作';
  if (!c) return '系統發生問題，請重新整理頁面後再試一次。如果一直發生，請告訴老師。';
  return '發生錯誤（' + c + '），請稍後再試。';
}

// ── constants ─────────────────────────────────────────────────
const SR_INTERVALS = [1, 2, 4, 7, 15];
const PASS_THRESHOLD = 0.9;
const FREE_QUIZ_DAILY_CAP = 100;   // 自由測驗一天最多拿幾分
let CLASS_STRUCTURE = {
  '國小': ['D級','C級','B級','A級','S級'],
  '國中': ['國一','國二','國三'],
  '高中': ['高一','高二','高三']
};
// progression order: flat list
let CLASS_PROGRESSION = [
  '國小-D級','國小-C級','國小-B級','國小-A級','國小-S級',
  '國中-國一','國中-國二','國中-國三',
  '高中-高一','高中-高二','高中-高三'
];
// custom classes added by super admin (loaded from Firebase)
let CUSTOM_CLASSES = []; // [{id, level, grade, displayName, isCustom:true}]

function applyCustomClasses(){
  CLASS_STRUCTURE = {
    '國小': ['D級','C級','B級','A級','S級'],
    '國中': ['國一','國二','國三'],
    '高中': ['高一','高二','高三']
  };
  CLASS_PROGRESSION = [
    '國小-D級','國小-C級','國小-B級','國小-A級','國小-S級',
    '國中-國一','國中-國二','國中-國三',
    '高中-高一','高中-高二','高中-高三'
  ];
  CUSTOM_CLASSES.forEach(cc=>{
    if(!CLASS_STRUCTURE[cc.level]) CLASS_STRUCTURE[cc.level]=[];
    if(!CLASS_STRUCTURE[cc.level].includes(cc.grade)){
      CLASS_STRUCTURE[cc.level].push(cc.grade);
    }
    const cid=cc.id||cc.level+'-'+cc.grade;
    if(!CLASS_PROGRESSION.includes(cid)) CLASS_PROGRESSION.push(cid);
  });
}

function getNextClass(cid) {
  const idx = CLASS_PROGRESSION.indexOf(cid);
  if(idx < 0 || idx >= CLASS_PROGRESSION.length-1) return null;
  return CLASS_PROGRESSION[idx+1];
}

// ── state ─────────────────────────────────────────────────────
let CU = null;           // current user account { id, name, role, classes:[] }
let CU_DATA = null;      // current user learning data
let AW = [], AC = [];    // all words, all courses (for current class)
let APP_SETTINGS = { dailyLimit: 20, newWordsPerDay: 20, startDate: todayStr() };
let CURRENT_CLASS = null; // currently selected class id
let ALL_CLASSES = [];    // all class definitions
let CLASS_DATA_CACHE = {}; // { classId: { AC, AW, settings } } for multi-class students

let SW = [], SI = 0;
let dailyMode = false, makeupDate = null;
let dailyWordIds = new Set(), dailyPhase = 'study';
let dailyQuizWords = [], dailyQI = 0, dailyQS = 0, dailyQC = 0;
let wrongWords = [], dailyRetryCount = 0;
let QW = [], QI = 0, QS = 0, QC = 0;
let dailyCorrectIds = []; // track words answered correctly in daily quiz

// ── Battle Mode globals ──────────────────────────────────────
let battleMode = false;          // true = 打怪模式
let battleHP = 3;                // current HP
const BATTLE_MAX_HP = 3;
const BATTLE_PER_STAGE = 5;     // 每關怪物數
let battleStage = 0;            // 當前關卡 index (0-based)
let battleStageWords = [];      // 當前關卡的題目
let battleStageQI = 0;          // 當前關卡題目index
let battleMonsterHP = 0;        // 當前怪物剩餘HP(即剩餘怪數)
let battleTotalStages = 0;
let battleGameOverCount = 0;  // how many times student hit HP zero this task
// img = filename under the repo's monsters/ folder. If the image is missing,
// the UI falls back to the emoji automatically. Upload images named to match.
const BATTLE_MONSTERS = [
  {name:'史萊姆',hp:1,emoji:'🟢',img:'slime.png'},{name:'哥布林',hp:1,emoji:'👺',img:'goblin.png'},
  {name:'骷髏兵',hp:1,emoji:'💀',img:'skeleton.png'},{name:'蝙蝠',hp:1,emoji:'🦇',img:'bat.png'},
  {name:'毒蜘蛛',hp:1,emoji:'🕷️',img:'spider.png'},{name:'石像鬼',hp:1,emoji:'🗿',img:'gargoyle.png'},
  {name:'半獸人',hp:1,emoji:'👹',img:'orc.png'},{name:'幽靈',hp:1,emoji:'👻',img:'ghost.png'},
  {name:'人魚妖',hp:1,emoji:'🧜',img:'mermaid.png'},{name:'火元素',hp:1,emoji:'🔥',img:'fire.png'},
  {name:'冰巨人',hp:1,emoji:'❄️',img:'ice_giant.png'},{name:'雷鳥',hp:1,emoji:'⚡',img:'thunderbird.png'},
  {name:'暗黑騎士',hp:1,emoji:'🖤',img:'dark_knight.png'},{name:'惡龍',hp:1,emoji:'🐉',img:'dragon.png'},
  {name:'魔王',hp:1,emoji:'😈',img:'demon_lord.png'}
];
const MONSTER_IMG_DIR = 'monsters/'; // relative path on GitHub Pages
function getBattleMonster(stageIdx){
  // Final stage = Boss (always 魔王)
  if(typeof battleTotalStages==='number' && battleTotalStages>0 && stageIdx===battleTotalStages-1){
    return {name:'魔王',hp:1,emoji:'😈',img:'demon_lord.png',isBoss:true};
  }
  return BATTLE_MONSTERS[stageIdx % BATTLE_MONSTERS.length];
}
// Build the monster visual: <img> with emoji fallback on error.
// On load failure we call _monsterImgFail which replaces the <img> with an
// emoji <div>, keeping the same id/classes so animations still target it.
window._monsterImgFail = function(imgEl, emoji, cls){
  if(!imgEl) return;
  const div=document.createElement('div');
  div.id='bt-monster-main';
  div.className=cls;
  div.style.fontSize='74px';
  div.textContent=emoji;
  imgEl.replaceWith(div);
};
function monsterVisualHTML(monster, extraClass){
  const cls = 'bt-monster-main '+(extraClass||'');
  if(monster.img){
    const src = MONSTER_IMG_DIR + monster.img;
    const emojiJson = JSON.stringify(monster.emoji).replace(/"/g,'&quot;');   // 放在雙引號屬性裡，引號要跳脫
    const clsJson = JSON.stringify(cls).replace(/"/g,'&quot;');
    return `<img id="bt-monster-main" class="${cls}" src="${src}" alt="${monster.name}" onerror="this.onerror=null;_monsterImgFail(this,${emojiJson},${clsJson})"/>`;
  }
  return `<div id="bt-monster-main" class="${cls}" style="font-size:74px">${monster.emoji}</div>`;
}
// ────────────────────────────────────────────────────────────

function todayStr() {
  // UTC+8
  const d = new Date(Date.now() + 8*3600000);
  return d.toISOString().slice(0,10);
}

// ── account helpers ───────────────────────────────────────────
// 領學號：用交易把流水號往後推 n 號，兩個人同時新增也不會領到同一號
async function reserveStudentIds(n) {
  const ref = doc(db, C('settings'), 'account_counter');
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const next = snap.exists() ? (snap.data().studentNext || 1) : 1;
    if (snap.exists()) tx.update(ref, { studentNext: next + n }); else tx.set(ref, { studentNext: next + n });
    return Array.from({ length: n }, (_, i) => 'bhcs' + String(next + i).padStart(5, '0'));
  });
}
async function getNextAccountId() { return (await reserveStudentIds(1))[0]; }

// ── login ─────────────────────────────────────────────────────
window.doLogin = async function() {
  const accountId = document.getElementById('login-id').value.trim().toLowerCase();
  const password = document.getElementById('login-pw').value;
  const err = document.getElementById('login-err');
  if (!accountId || !password) { showErr(err, '請輸入帳號和密碼'); return; }
  err.style.display='block'; err.style.color='var(--muted)'; err.textContent='登入中...';
  try {
    let email;
    if (accountId.includes('@')) email = accountId;              // 備援主管：直接用真實 Email
    else if (accountId === ADMIN_USER) email = ADMIN_EMAIL;
    else {
      // 學生／老師：先查帳號 → 合成信箱（logins 只允許單筆 get，無法列舉）
      const ls = await getDoc(doc(db, 'logins', accountId));
      if (!ls.exists()) { showErr(err, '帳號或密碼錯誤'); return; }
      email = ls.data().authEmail;
    }
    if (auth.currentUser) { CU = null; await signOut(auth).catch(() => {}); }   // 清掉上一個沒登出乾淨的人
    await signInWithEmailAndPassword(auth, email, password);     // 成功後由 onAuthStateChanged 進入 enterApp
    document.getElementById('login-pw').value = '';
  } catch(e) { showErr(err, authErrMsg(e)); console.error(e); }
};

// 把 Firebase Auth 使用者對回 VocabMaster 的身分；對不到回傳 null
async function resolveAccount(user) {
  const email = user.email || '';
  if (email === ADMIN_EMAIL) return { id: ADMIN_USER, role: 'admin', name: '主管', isSuper: true, uid: user.uid };
  if (email.endsWith(STU_SUFFIX)) {
    const link = await getDoc(doc(db, C('uids'), user.uid));
    if (!link.exists()) return null;                             // 帳號已被刪除或重設密碼（舊登入失效）
    const acct = await getOne('accounts', link.data().accountId);
    if (!acct || acct.role !== 'student') return null;
    return { id: acct.id, role: 'student', name: acct.name || acct.id, classes: acct.classes || [], uid: user.uid };
  }
  // 老師：teachers/{uid} 存在才算（非職員讀這份文件會被規則擋下）
  const t = await getDoc(doc(db, 'teachers', user.uid)).catch(() => null);
  if (t && t.exists()) {
    const td = t.data();
    const acct = await getOne('accounts', td.userId).catch(() => null);
    return { id: td.userId, role: 'admin', name: td.name || td.userId, assignedClasses: acct?.assignedClasses || [], isSuper: false, uid: user.uid };
  }
  const ad = await getDoc(doc(db, 'admins', user.uid)).catch(() => null);
  if (ad && ad.exists()) return { id: ADMIN_USER, role: 'admin', name: '主管', isSuper: true, uid: user.uid };
  return null;
}

// 登入成功（或重新整理後自動恢復登入）→ 依身分進入對應畫面
let _entering = false;
async function enterApp(user) {
  if (_entering) return;
  _entering = true;
  const err = document.getElementById('login-err');
  try {
    const account = await resolveAccount(user);
    if (!account) {
      await signOut(auth);
      showErr(err, '這個帳號無法使用 VocabMaster，請聯絡老師');
      return;
    }
    CU = account;
    if (CU.role === 'student') {
      CU_DATA = await getOne('users', CU.id);
      if (!CU_DATA) {
        const newData = { score:0, known:{}, sr:{}, completed_courses:[], daily_progress:{},
          quiz_stats:{}, achievements:[], joinDate: todayStr(), createdAt: Date.now() };
        await setOne('users', CU.id, newData);
        CU_DATA = { id: CU.id, ...newData };
      } else {
        // ensure required fields exist without overwriting existing data
        const missing = {};
        if (!CU_DATA.known) missing.known = {};
        if (!CU_DATA.sr) missing.sr = {};
        if (!CU_DATA.completed_courses) missing.completed_courses = [];
        if (!CU_DATA.daily_progress) missing.daily_progress = {};
        if (!CU_DATA.quiz_stats) missing.quiz_stats = {};
        if (!CU_DATA.achievements) missing.achievements = [];
        if (!CU_DATA.joinDate) missing.joinDate = todayStr();
        if (Object.keys(missing).length) {
          await updateOne('users', CU.id, missing);
          Object.assign(CU_DATA, missing);
        }
      }
      syncRank(CU.id, CU_DATA.score || 0);                       // 名稱、班級有變動時一併更新排名摘要
    }
    ALL_CLASSES = await getAll('classes');
    err.style.display = 'none';
    if (CU.role === 'admin') {
      const isSA = isSuper();
      document.getElementById('admin-name').textContent = CU.name + ' (' + CU.id + ')';
      document.getElementById('admin-role-tag').textContent = isSA ? '主管' : '老師';
      document.getElementById('admin-role-tag').className = isSA ? 'tag tag-a' : 'tag tag-b';
      await loadAllForAdmin();
      showScreen('s-admin');
      document.getElementById('admin-sub').textContent = isSA ? '主管・可管理所有班級' : '老師';
      // 進來先選好班級：上次看的那一班，沒有就第一個
      const opts = fillAdminClassSelect();
      let last = null; try { last = localStorage.getItem('vm_admin_class'); } catch { /* 忽略 */ }
      const first = opts.find(c => c.id === last) || opts[0];
      CURRENT_CLASS = null;
      if (first) await setAdminClass(first.id, false);
      adminTab(first || !isSA ? 'today' : 'accounts');
    } else {
      await enterStudentView();
    }
  } catch(e) {
    console.error(e);
    // 進不去就整個退回未登入：否則 Firebase 還記著這個人，下一個人登入會卡在「登入中」
    CU = null; CU_DATA = null; CURRENT_CLASS = null;
    await signOut(auth).catch(() => {});
    showScreen('s-login');
    showErr(err, authErrMsg(e));
  } finally { _entering = false; }
}

async function enterStudentView() {
  const classIds = CU.classes || [];
  if (classIds.length === 0) { showScreen('s-no-class'); return; }
  const classes = classIds.map(cid => ALL_CLASSES.find(c => c.id===cid)).filter(Boolean);
  if (classes.length === 0) { showScreen('s-no-class'); return; }
  if (classes.length === 1) {
    await selectClass(classes[0].id);
  } else {
    renderClassSelector(classes);
    showScreen('s-class-select');
  }
}

window.selectClassAndEnter = async function(cid) {
  await selectClass(cid);
};

async function selectClass(cid) {
  CURRENT_CLASS = ALL_CLASSES.find(c => c.id===cid);
  if (!CURRENT_CLASS) return;
  await loadAllForClass(cid);
  // pre-load all other student classes into cache
  const otherClasses = (CU.classes||[]).filter(c=>c!==cid);
  await Promise.all(otherClasses.map(async otherId => {
    if (!CLASS_DATA_CACHE[otherId]) {
      const [cs, ws, sDoc, pDoc] = await Promise.all([
        getAll('courses'), getAll('words'),
        getOne('class_settings', otherId),
        getOne('daily_plan', otherId+'_'+todayStr())
      ]);
      const otherAC = cs.filter(c=>{
        if(Array.isArray(c.classIds)) return c.classIds.includes(otherId);
        if(c.classIds === undefined) return c.classId===otherId;
        return false;
      }).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
      const otherAW = ws.filter(w=>otherAC.some(c=>c.id===w.cid)).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
      const settings = sDoc ? { newWordsPerDay: sDoc.newWordsPerDay||20, startDate: sDoc.startDate||todayStr(), dailyLimit: sDoc.dailyLimit||20, reviewCap: (sDoc.reviewCap===undefined?20:sDoc.reviewCap), quizCount: sDoc.quizCount||0 } : { newWordsPerDay:20, startDate:todayStr(), dailyLimit:20, reviewCap:20, quizCount:0 };
      settings.todayPlan = pDoc||null;
      CLASS_DATA_CACHE[otherId] = { AC: otherAC, AW: otherAW, settings };
    }
  }));
  // also cache current class
  CLASS_DATA_CACHE[cid] = { AC, AW, settings: APP_SETTINGS };
  document.getElementById('stu-name').textContent = CU.name;
  document.getElementById('stu-id').textContent = CU.id;
  document.getElementById('stu-class').textContent = CURRENT_CLASS.level + ' ' + CURRENT_CLASS.grade;
  document.getElementById('stu-avatar').textContent = CU.name[0];
  document.getElementById('stu-score').textContent = CU_DATA.score || 0;
  showScreen('s-student');
  loadSC(); loadQC();
  stuTab('home');
}

function renderClassSelector(classes) {
  const list = document.getElementById('class-select-list');
  list.innerHTML = '';
  classes.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'btn btn-p';
    btn.style.cssText = 'width:100%;margin-bottom:8px;padding:14px';
    btn.innerHTML = `<div><div class="bold">${c.level} ${c.grade}</div><div style="font-size:12px;opacity:0.8;margin-top:2px">${c.name||''}</div></div>`;
    btn.onclick = () => selectClassAndEnter(c.id);
    list.appendChild(btn);
  });
}

function showErr(el, msg) { el.style.display='block'; el.style.color='var(--danger)'; el.textContent=msg; }
window.logout = async function() {
  try { await signOut(auth); } catch(e) { console.warn(e); }
  resetSession();
};
function resetSession() {
  CU=null; CU_DATA=null; CURRENT_CLASS=null; AW=[]; AC=[]; CLASS_DATA_CACHE={}; clearRankCache(); resetBundles();
  taskClose(); ensureStudyTab(true);
  window._cachedAccounts=null; window._cachedUsers=null;   // 管理端快取不留給下一個登入的人
  showScreen('s-login');
}
// 學生自己改密碼：先用目前密碼重新驗證，再換新密碼
window.changeMyPassword = function() {
  if (!auth.currentUser) return;
  const modal = document.createElement('div');
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML = `<div style="background:var(--surface,#fff);color:var(--text);border-radius:12px;padding:20px;width:100%;max-width:340px">
    <div class="bold mb12">🔑 修改密碼</div>
    <label>目前的密碼</label><input id="cp-old" type="password" autocomplete="current-password" class="mb8"/>
    <label>新密碼（至少 ${PASS_MIN} 碼）</label><input id="cp-new" type="password" autocomplete="new-password" class="mb8"/>
    <label>再輸入一次新密碼</label><input id="cp-new2" type="password" autocomplete="new-password" class="mb8"/>
    <div id="cp-msg" style="font-size:13px;min-height:18px;margin-bottom:8px"></div>
    <div class="flex gap8">
      <button class="btn btn-p" style="flex:1" id="cp-save">儲存</button>
      <button class="btn" style="flex:1" id="cp-cancel">取消</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
  const $ = id => modal.querySelector('#' + id);
  const say = (t, ok) => { $('cp-msg').style.color = ok ? 'var(--success)' : 'var(--danger)'; $('cp-msg').textContent = t; };
  $('cp-cancel').onclick = () => modal.remove();
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  $('cp-save').onclick = async () => {
    const oldPw = $('cp-old').value, p1 = $('cp-new').value, p2 = $('cp-new2').value;
    if (!oldPw) return say('請輸入目前的密碼');
    if (p1.length < PASS_MIN) return say(`新密碼至少 ${PASS_MIN} 碼`);
    if (p1 !== p2) return say('兩次輸入的新密碼不一樣');
    if (p1 === oldPw) return say('新密碼不能和目前的一樣');
    $('cp-save').disabled = true;
    try {
      const user = auth.currentUser;
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, oldPw));
      await updatePassword(user, p1);
      say('✓ 密碼已更新', true);
      setTimeout(() => modal.remove(), 900);
    } catch(e) {
      say(/wrong-password|invalid-credential|invalid-login-credentials/.test(e?.code || '') ? '目前的密碼不正確' : authErrMsg(e));
      $('cp-save').disabled = false;
    }
  };
  $('cp-old').focus();
};
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ── load data ─────────────────────────────────────────────────
async function loadAllForClass(cid) {
  const [cs, ws, settingsDoc, planDoc] = await Promise.all([
    getAll('courses'), getAll('words'),
    getOne('class_settings', cid),
    getOne('daily_plan', cid + '_' + todayStr())
  ]);
  AC = cs.filter(c => {
    // classIds（陣列）優先；若欄位不存在或非陣列才 fallback 到舊 classId
    if(Array.isArray(c.classIds)) return c.classIds.includes(cid);
    // classIds 欄位不存在（舊資料）：才用 classId
    if(c.classIds === undefined) return c.classId === cid;
    // classIds 是 null 或其他型別：視為無指派
    return false;
  }).sort((a,b) => (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  // Sort words by: (1) their course's position in AC, then (2) in-course sortOrder.
  // This guarantees a stable course-by-course ordering for progress-based daily words.
  const _acIndex = {}; AC.forEach((c,i)=>{ _acIndex[c.id]=i; });
  AW = ws.filter(w => AC.some(c=>c.id===w.cid)).sort((a,b)=>{
    const ca=_acIndex[a.cid]??9999, cb=_acIndex[b.cid]??9999;
    if(ca!==cb) return ca-cb;
    return (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0);
  });
  if (settingsDoc) {
    APP_SETTINGS = { dailyLimit: settingsDoc.dailyLimit||20, newWordsPerDay: settingsDoc.newWordsPerDay||20, startDate: settingsDoc.startDate||todayStr(), reviewCap: (settingsDoc.reviewCap===undefined?20:settingsDoc.reviewCap), quizCount: settingsDoc.quizCount||0 };
    if (!settingsDoc.startDate && CU.role === 'admin') { const { id: _id, ...rest } = settingsDoc; setOne('class_settings', cid, { ...rest, startDate: todayStr() }).catch(()=>{}); }
  } else {
    const init = { dailyLimit:20, newWordsPerDay:20, startDate:todayStr(), reviewCap:20 };
    if (CU.role === 'admin') setOne('class_settings', cid, init).catch(()=>{});   // 學生端只用預設值，不寫入
    APP_SETTINGS = init;
  }
  APP_SETTINGS.todayPlan = planDoc||null;
}

async function loadAllForAdmin() {
  const [cs, ws, customClassDocs] = await Promise.all([getAll('courses'), getAll('words'), getAll('custom_classes')]);
  CUSTOM_CLASSES = customClassDocs;
  applyCustomClasses();
  // merge custom classes into ALL_CLASSES
  CUSTOM_CLASSES.forEach(cc=>{
    if(!ALL_CLASSES.find(c=>c.id===cc.id)) ALL_CLASSES.push(cc);
  });
  const isSuperAdmin = isSuper();
  if(isSuperAdmin){
    AC = cs.sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  } else {
    // normal admin: only see assigned classes
    const assignedClasses = CU.assignedClasses || [];
    AC = cs.filter(c=>{
      if(Array.isArray(c.classIds)) return c.classIds.some(cid=>assignedClasses.includes(cid));
      return !c.classId||assignedClasses.includes(c.classId);
    }).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  }
  AW = ws.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
}

// ── daily words ───────────────────────────────────────────────
function computeNewWordsForDate(dateStr) {
  const startDate = APP_SETTINGS.startDate||dateStr;
  const perDay = APP_SETTINGS.newWordsPerDay||20;
  const dayIdx = Math.max(0, Math.floor((new Date(dateStr)-new Date(startDate))/86400000));
  const ordered = [];
  const seenEn = new Set();
  AC.forEach(c=>AW.filter(w=>w.cid===c.id).forEach(w=>{
    if(!seenEn.has(w.en)){seenEn.add(w.en);ordered.push(w.id);}
  }));
  return ordered.slice(dayIdx*perDay, (dayIdx+1)*perDay);
}
// New words are now PROGRESS-BASED: give the next `perDay` unlearned words
// in course order, regardless of calendar days. When the assigned word pool
// is exhausted, notify the super admin (once).
function getStudentTodayNewWordIds() {
  const plan = APP_SETTINGS.todayPlan;
  const perDay = APP_SETTINGS.newWordsPerDay||20;
  if (plan?.wordIds?.length) {
    const manualCap = Math.max(perDay * 3, 60);
    return plan.wordIds.slice(0, manualCap);
  }
  const known = CU_DATA?.known || {};
  // Course-ordered, de-duplicated word list for this class
  const ordered = [];
  const seenEn2 = new Set();
  AC.forEach(c=>AW.filter(w=>w.cid===c.id).forEach(w=>{
    if(!seenEn2.has(w.en)){seenEn2.add(w.en);ordered.push(w.id);}
  }));
  // CONTINUE from the furthest-learned position (don't go back to fill earlier gaps).
  // Find the index of the last learned word in course order, then take the next
  // `perDay` unlearned words AFTER it.
  let lastLearnedIdx = -1;
  for(let i=0;i<ordered.length;i++){ if(known[ordered[i]]) lastLearnedIdx=i; }
  const afterTail = ordered.slice(lastLearnedIdx+1).filter(id=>!known[id]);
  if(afterTail.length===0){
    // No more words after the furthest-learned point.
    // If there are also no earlier gaps, the whole pool is done → notify.
    const anyUnlearned = ordered.some(id=>!known[id]);
    if(!anyUnlearned && ordered.length>0){
      notifyCourseCompleted();
    }
    // (If there ARE earlier gaps but nothing after the tail, we intentionally
    //  do NOT serve them as new words — per design "don't go back". They remain
    //  available via review/makeup or manual assignment.)
    return [];
  }
  return afterTail.slice(0, perDay);
}

// Notify super admin when a student finishes all assigned words. Deduped per
// student+class via a flag on the user doc so we don't spam notifications.
async function notifyCourseCompleted(){
  try{
    const u=CU_DATA; if(!u||!CU) return;
    const cid=CURRENT_CLASS?.id||'';
    const flagKey='courseDone_'+cid;
    const flags=u._notifyFlags||{};
    if(flags[flagKey]) return; // already notified for this class
    flags[flagKey]=true; u._notifyFlags=flags;
    const notifId=CU.id+'_'+cid+'_coursedone';
    await setOne('notifications', notifId, {
      type:'course_completed',
      studentId:CU.id,
      studentName:CU.name||CU.id,
      classId:cid,
      className:(CURRENT_CLASS?(CURRENT_CLASS.level+' '+CURRENT_CLASS.grade):cid),
      learnedCount:Object.keys(u.known||{}).length,
      createdAt:Date.now(),
      read:false
    });
    await updateOne('users',CU.id,{_notifyFlags:flags});
  }catch(e){ /* non-critical */ }
}
// ── vocabulary notebook helpers ─────────────────────────────
function getNotebook() { return new Set(CU_DATA?.notebook||[]); }
async function addToNotebook(wid) {
  const nb=new Set(CU_DATA.notebook||[]);
  if(nb.has(wid)) return;
  nb.add(wid); CU_DATA.notebook=[...nb];
  await updateOne('users',CU.id,{notebook:[...nb]});
}
async function removeFromNotebook(wid) {
  const nb=new Set(CU_DATA.notebook||[]);
  nb.delete(wid); CU_DATA.notebook=[...nb];
  await updateOne('users',CU.id,{notebook:[...nb]});
}

function getSR(wid) {
  // support both class-specific sr key and legacy global key
  const sr=CU_DATA?.sr||{};
  const cid=CURRENT_CLASS?.id||'';
  const classKey=cid?cid+'_'+wid:wid;
  return sr[classKey]||sr[wid]||null;
}
// Daily task = new words + reviews due EXACTLY today.
// Reviews overdue (nextDate < today) go to a separate "補複習" area, not daily tasks.
function getDailyWords() {
  const today=todayStr();
  const newIds=getStudentTodayNewWordIds();
  const newWords=newIds.map(id=>AW.find(w=>w.id===id)).filter(Boolean);
  let reviewWords=[];
  AC.forEach(c=>AW.filter(w=>w.cid===c.id).forEach(w=>{
    const srEntry=getSR(w.id);
    // Only reviews due exactly today count toward the daily task
    if(srEntry&&srEntry.nextDate===today&&!newIds.includes(w.id)){
      reviewWords.push({w,nextDate:srEntry.nextDate,level:srEntry.level||0});
    }
  }));
  reviewWords.sort((a,b)=>(a.level||0)-(b.level||0));
  const cap=APP_SETTINGS.reviewCap||0;
  if(cap>0 && reviewWords.length>cap) reviewWords=reviewWords.slice(0,cap);
  return [...newWords,...reviewWords.map(r=>r.w)];
}

// Overdue reviews (nextDate < today) — shown in a separate makeup-review area,
// NOT added to daily progress. Sorted most-overdue first.
function getOverdueReviewWords() {
  const today=todayStr();
  const newIds=getStudentTodayNewWordIds();
  let overdue=[];
  AC.forEach(c=>AW.filter(w=>w.cid===c.id).forEach(w=>{
    const srEntry=getSR(w.id);
    if(srEntry&&srEntry.nextDate&&srEntry.nextDate<today&&!newIds.includes(w.id)){
      overdue.push({w,nextDate:srEntry.nextDate,level:srEntry.level||0});
    }
  }));
  overdue.sort((a,b)=>{
    if(a.nextDate!==b.nextDate) return a.nextDate<b.nextDate?-1:1;
    return (a.level||0)-(b.level||0);
  });
  return overdue.map(r=>r.w);
}

// ── student tabs ──────────────────────────────────────────────
const STU_SECTIONS=['home','practice','study','quiz','grammar','search','notebook','me','rank','badges'];
const STU_GROUP={home:'home',practice:'practice',study:'practice',quiz:'practice',grammar:'practice',search:'book',notebook:'book',me:'me',rank:'me',badges:'me'};
const STU_SUB={study:['練習','字卡'],quiz:['練習','自由測驗'],grammar:['練習','文法'],rank:['我的','排名'],badges:['我的','成就']};
let _stuTab='home', _bookTab='search';
// 底部四個分頁：今日／練習／單字本／我的。其餘畫面是它們底下的子頁（左上角有返回）。
window.stuTab = function(t) {
  if(t==='book') t=_bookTab;
  if(!STU_SECTIONS.includes(t)) t='home';
  if(t==='search'||t==='notebook') _bookTab=t;
  _stuTab=t;
  STU_SECTIONS.forEach(n=>{const e=document.getElementById('t-'+n); if(e) e.style.display=n===t?'block':'none';});
  document.querySelectorAll('#stu-nav button').forEach(b=>b.classList.toggle('active',b.dataset.g===STU_GROUP[t]));
  const sub=STU_SUB[t], subEl=document.getElementById('stu-sub');
  subEl.style.display=sub?'flex':'none';
  if(sub){document.getElementById('stu-sub-back').textContent=sub[0];document.getElementById('stu-sub-title').textContent=sub[1];}
  const seg=document.getElementById('book-seg');
  seg.style.display=STU_GROUP[t]==='book'?'grid':'none';
  seg.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.t===t));
  if(t==='rank') { setRankMode('class'); renderRank(); }
  if(t==='home'){dailyMode=false;refreshHome();}
  if(t==='badges') renderBadges();
  if(t==='search'){renderStuSearch();setTimeout(()=>document.getElementById('stu-search-input')?.focus(),100);}
  if(t==='notebook') renderNotebook();
  if(t==='grammar') renderGrammarSets();
  if(t==='quiz'){loadQC();}
  if(t==='practice') fillBattleCourses();
  if(t==='me') renderReviewSchedule();
  if(t==='study'){
    if(ensureStudyTab()){loadSC();const fb=document.getElementById('forgot-btn');if(fb)fb.style.display='none';}
    else if(document.getElementById('bt-arena')) document.getElementById('stu-sub-title').textContent='打怪';
  }
  window.scrollTo(0,0);
};
window.stuBack = function(){ stuTab(STU_GROUP[_stuTab]||'home'); };
function fillBattleCourses(){
  const sel=document.getElementById('battle-course'); if(!sel) return;
  const keep=sel.value; sel.innerHTML='';
  AC.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name;sel.appendChild(o);});
  if(keep&&AC.some(c=>c.id===keep)) sel.value=keep;
}

function renderNotebook(){
  const nb=getNotebook();
  const countEl=document.getElementById('notebook-count');
  const list=document.getElementById('notebook-list');
  const clearSection=document.getElementById('notebook-clear-section');
  if(countEl) countEl.textContent=nb.size+' 個單字';
  if(!nb.size){
    list.innerHTML='<div style="text-align:center;padding:32px 0"><div style="font-size:40px;margin-bottom:8px">📖</div><p class="text-muted">複習本是空的</p><p class="text-muted text-sm mt8">背誦時按 📌 或測驗答錯時自動加入</p></div>';
    if(clearSection) clearSection.style.display='none';
    return;
  }
  if(clearSection) clearSection.style.display='block';
  list.innerHTML='';
  // gather all words across all classes
  const allWords=[];
  Object.values(CLASS_DATA_CACHE).forEach(cd=>{cd.AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push({...w,_ac:cd.AC});});});
  AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push({...w,_ac:AC});});
  const nbWords=allWords.filter(w=>nb.has(w.id));
  const qs=CU_DATA?.quiz_stats||{};
  nbWords.forEach(w=>{
    const wqs=qs[w.id];
    const acc=wqs&&wqs.attempts?Math.round(wqs.correct/wqs.attempts*100):null;
    const course=(w._ac||AC).find(c=>c.id===w.cid);
    const card=document.createElement('div');
    card.style.cssText='padding:12px 0;border-bottom:1px solid var(--border)';
    card.innerHTML=`<div class="flex gap8 mb8" style="justify-content:space-between;align-items:flex-start">
      <div style="flex:1">
        <div class="flex gap8 mb8">
          <span class="bold" style="font-size:16px">${w.en}</span>
          ${w.phonetic?`<span class="text-muted" style="font-size:12px">[${w.phonetic}]</span>`:''}
          ${w.pos?`<span class="tag tag-a" style="font-size:11px">${w.pos}</span>`:''}
        </div>
        <div style="font-size:14px;color:var(--brand-d);margin-bottom:4px">${w.zh}</div>
        ${w.ex?`<div class="text-muted" style="font-size:12px;line-height:1.5">${w.ex}</div>`:''}
        <div class="flex gap8 mt8">
          ${course?`<span class="text-muted" style="font-size:11px">📚 ${course.name}</span>`:''}
          ${acc!==null?`<span class="text-muted" style="font-size:11px">答題正確率 ${acc}%</span>`:''}
        </div>
      </div>
      <button class="btn btn-sm" onclick="removeFromNotebookUI('${w.id}',this)" style="color:var(--danger);border-color:var(--danger);flex-shrink:0;font-size:12px">移出</button>
    </div>`;
    list.appendChild(card);
  });
}

window.startNotebookQuiz=function(){
  const nb=getNotebook();
  if(!nb.size){alert('複習本是空的！');return;}
  // gather notebook words
  const allWords=[];
  Object.values(CLASS_DATA_CACHE).forEach(cd=>{cd.AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push(w);});});
  AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push(w);});
  const nbWords=allWords.filter(w=>nb.has(w.id));
  if(nbWords.length<2){alert('複習本至少需要 2 個單字才能開始測驗');return;}
  // use free quiz mode with notebook words
  QW=shuffle([...nbWords]);QI=0;QS=0;QC=0;window._quizMode='mixed';
  window._quizSource='notebook'; // mark as notebook quiz
  // switch to quiz tab and start
  stuTab('quiz');
  document.getElementById('quiz-setup').style.display='none';
  document.getElementById('quiz-game').style.display='block';
  document.getElementById('quiz-result').style.display='none';
  showQ();
};

window.jumpToStudyWord=function(wid,cid){
  // switch to study tab, select the course, navigate to word
  const courseEl=document.getElementById('study-course');
  if(courseEl){
    courseEl.value=cid;
    window.loadStudy();
    // find word index
    const idx=SW.findIndex(w=>w.id===wid);
    if(idx>=0){SI=idx;showSC();}
  }
  stuTab('study');
};

window.renderStuSearch=function(){
  const q=(document.getElementById('stu-search-input')?.value||'').toLowerCase().trim();
  const results=document.getElementById('stu-search-results');
  if(!q){results.innerHTML='<p class="text-muted text-sm" style="text-align:center;padding:24px">輸入關鍵字開始搜尋</p>';return;}
  // search across all classes
  const allWords=[];
  Object.values(CLASS_DATA_CACHE).forEach(cd=>{
    cd.AW.forEach(w=>{
      if(!allWords.find(x=>x.id===w.id)) allWords.push({...w,_ac:cd.AC});
    });
  });
  // also include current AW
  AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push({...w,_ac:AC});});
  const matched=allWords.filter(w=>w.en.toLowerCase().includes(q)||w.zh.includes(q)||(w.ex||'').toLowerCase().includes(q));
  if(!matched.length){results.innerHTML='<p class="text-muted text-sm" style="text-align:center;padding:24px">找不到符合的單字</p>';return;}
  const known=CU_DATA?.known||{};const sr=CU_DATA?.sr||{};
  results.innerHTML='';
  const _searchCards=[];
  matched.slice(0,50).forEach(w=>{
    const course=(w._ac||AC).find(c=>c.id===w.cid);
    const isKnown=!!known[w.id];
    const srLv=sr[w.id]?.level;
    let statusTag='';
    if(isKnown){
      if(srLv>=4) statusTag='<span class="tag tag-g" style="font-size:11px">熟練</span>';
      else if(srLv>=2) statusTag='<span class="tag tag-b" style="font-size:11px">複習中</span>';
      else statusTag='<span class="tag tag-a" style="font-size:11px">學習中</span>';
    } else {
      statusTag='<span class="tag" style="background:#f1f5f9;color:#94a3b8;font-size:11px">未學習</span>';
    }
    const card=document.createElement('div');
    card.style.cssText='padding:12px 0;border-bottom:1px solid var(--border)';
    // highlight matching text
    function escRe(s){return s.split('').map(function(c){return '.+*?^${}()|[]\\'.indexOf(c)>=0?'\\'+c:c;}).join('');}
    const hiEn=w.en.replace(new RegExp('('+escRe(q)+')','gi'),'<mark style="background:var(--wl);border-radius:2px">$1</mark>');
    const hiZh=w.zh.replace(new RegExp('('+escRe(q)+')','gi'),'<mark style="background:var(--wl);border-radius:2px">$1</mark>');
    card.innerHTML=`<div class="flex gap8 mb8">
      <div style="flex:1">
        <span class="bold en-syllable" data-word="${w.en.replace(/"/g,'&quot;')}" style="font-size:16px">${hiEn}</span>
        ${w.phonetic?`<span class="text-muted" style="font-size:12px"> [${w.phonetic}]</span>`:''}
        ${w.pos?`<span class="tag tag-a" style="font-size:11px;margin-left:4px">${w.pos}</span>`:''}
      </div>
      ${statusTag}
    </div>
    <div style="font-size:14px;color:var(--brand-d);margin-bottom:4px">${hiZh}</div>
    ${w.ex?`<div class="text-muted" style="font-size:12px;line-height:1.5">${w.ex}</div>`:''}
    <div class="flex gap8 mt8">
      ${course?`<span class="text-muted" style="font-size:11px">📚 ${course.name}</span>`:''}
      <button class="btn btn-sm" style="margin-left:auto;font-size:11px" onclick="jumpToStudyWord('${w.id}','${w.cid}')">背這個單字 →</button>
    </div>`;
    results.appendChild(card);
  });
  colorSyllableSpans(results);
  if(matched.length>50) results.innerHTML+=`<p class="text-muted text-sm" style="text-align:center;padding:8px">還有 ${matched.length-50} 個結果，請輸入更精確的關鍵字</p>`;
};

// 一個班今天的任務狀態（暫時換成那個班的課程／設定來算，算完換回來）
function classTask(cid){
  const cls=ALL_CLASSES.find(c=>c.id===cid), cd=CLASS_DATA_CACHE[cid];
  if(!cls||!cd) return null;
  const prev=[AC,AW,APP_SETTINGS,CURRENT_CLASS];
  AC=cd.AC; AW=cd.AW; APP_SETTINGS=cd.settings; CURRENT_CLASS=cls;
  const daily=getDailyWords();
  const overdue=getOverdueReviewWords().length;
  const reviewCount=daily.filter(w=>getSR(w.id)).length;
  const cap=APP_SETTINGS.reviewCap||20;
  [AC,AW,APP_SETTINGS,CURRENT_CLASS]=prev;
  const dp=(CU_DATA.daily_progress||{})[cid+'_'+todayStr()]||null;
  const state=dp?.quizDone?'done':!daily.length?'none':dp?.studyDone?'quiz':'todo';
  return {cid,cls,label:cls.level+' '+cls.grade,daily,overdue,cap,reviewCount,newCount:daily.length-reviewCount,dp,state};
}
function dayDone(u,ds){const dp=u.daily_progress||{};return Object.keys(dp).some(k=>(k===ds||k.endsWith('_'+ds))&&dp[k]?.quizDone);}
function dayShift(ds,n){const d=new Date(ds+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
// 連續完成幾天（台灣時間；今天還沒做完就從昨天往回算）
function streakDays(u){let ds=todayStr(),n=0;if(!dayDone(u,ds))ds=dayShift(ds,-1);while(n<400&&dayDone(u,ds)){n++;ds=dayShift(ds,-1);}return n;}
function weekDoneDays(u){const t=todayStr();const wd=(new Date(t+'T00:00:00Z').getUTCDay()+6)%7;let n=0;for(let i=0;i<=wd;i++)if(dayDone(u,dayShift(t,-i)))n++;return n;}
const IC={
  flame:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c1 3 4 4.5 4 8a4 4 0 0 1-8 0c0-1.5.6-2.4 1.2-3.2C10 9 11.5 6.5 12 3z"/><path d="M6.5 14a5.5 5.5 0 0 0 11 0"/></svg>',
  clock:'<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  arrow:'<svg class="arrow" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  close:'<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  speak:'<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h3l5 4V6L7 10z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  pin:'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v16l-6-4-6 4z"/></svg>',
  ok:'<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  no:'<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  okBig:'<svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
};
async function refreshHome() {
  const u = CU_DATA; const known=u.known||{};
  const myClasses = CU.classes||[];
  let totalWords=0;
  myClasses.forEach(cid=>{const d=CLASS_DATA_CACHE[cid]; if(d) totalWords+=d.AW.length;});
  const labels=myClasses.map(cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);return c?c.level+' '+c.grade:'';}).filter(Boolean);
  document.getElementById('home-class').textContent=labels.join('、');
  document.getElementById('home-hello').textContent='嗨，'+(CU.name||'');
  const st=streakDays(u), chip=document.getElementById('home-streak');
  chip.style.display=st>0?'flex':'none';
  chip.innerHTML=IC.flame+'連續 '+st+' 天';
  document.getElementById('h-total').textContent=totalWords||AW.length;
  document.getElementById('h-learned').textContent=Object.keys(known).length;
  document.getElementById('h-week').textContent=weekDoneDays(u);
  document.getElementById('stu-score').textContent=u.score||0;
  renderMultiClassTasks(); renderCL();
  const student=CU;
  try{
    const mates=await getRankDocs('class',student);
    if(CU!==student || _stuTab!=='home') return;
    const ri=mates.findIndex(x=>x.id===student.id);
    document.getElementById('h-rank').textContent=ri>=0?ri+1:'-';
    document.getElementById('h-rank-of').textContent=mates.length?'共 '+mates.length+' 人':'';
  }catch(e){ if(CU===student && _stuTab==='home'){ document.getElementById('h-rank').textContent='-'; document.getElementById('h-rank-of').textContent='暫無法查詢'; } }
}

function renderReviewSchedule(){
  const el=document.getElementById('review-schedule-section');
  if(!el)return;
  const u=CU_DATA; const sr=u.sr||{};
  const today=todayStr();
  // Count words by their next review date bucket
  const buckets={dueGrace:0, tomorrow:0, week:0, later:0, mastered:0, oldBacklog:0};
  const tomorrow=new Date(Date.now()+8*3600000+86400000).toISOString().slice(0,10);
  const weekLater=new Date(Date.now()+8*3600000+7*86400000).toISOString().slice(0,10);
  const graceCutoff=new Date(Date.now()+8*3600000);graceCutoff.setDate(graceCutoff.getDate()-7);
  const graceStr=graceCutoff.toISOString().slice(0,10);
  Object.keys(sr).forEach(key=>{
    const e=sr[key]; if(!e||!e.nextDate)return;
    if((e.level||0)>=SR_INTERVALS.length-1 && e.nextDate>weekLater){ buckets.mastered++; return; }
    if(e.nextDate<=today){
      if(e.nextDate>=graceStr) buckets.dueGrace++;   // within grace = student will actually review
      else buckets.oldBacklog++;                      // too old = not forced
    }
    else if(e.nextDate===tomorrow) buckets.tomorrow++;
    else if(e.nextDate<=weekLater) buckets.week++;
    else buckets.later++;
  });
  const totalSR=Object.keys(sr).length;
  if(totalSR===0){ el.innerHTML=''; return; }
  const dueNow=buckets.dueGrace;
  const cap=APP_SETTINGS.reviewCap||0;
  const cappedToday=(cap>0&&dueNow>cap)?cap:dueNow;
  const deferred=dueNow-cappedToday;
  el.innerHTML=`
    <h3 style="margin:4px 0 8px">複習排程</h3>
    <div class="card mb12">
      ${dueNow>0
        ? `<div style="background:var(--wl);border-radius:8px;padding:10px 12px;margin-bottom:10px"><span style="color:var(--warn);font-weight:600;font-size:14px">⏰ 今天要複習 ${cappedToday} 個字</span><div class="text-muted" style="font-size:12px;margin-top:2px">${deferred>0?`另有 ${deferred} 個順延後續幾天（避免一次太多）。`:'已融入今日任務，完成即可複習。'}</div></div>`
        : `<div style="background:var(--sl);border-radius:8px;padding:10px 12px;margin-bottom:10px"><span style="color:var(--success);font-weight:600;font-size:14px">✓ 今天沒有待複習的字</span></div>`}
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${[['⏰ 待複習',dueNow,'var(--warn)'],['📅 明天',buckets.tomorrow,'var(--brand)'],['📆 本週',buckets.week,'var(--brand)'],['🗓️ 之後',buckets.later,'var(--muted)'],['🏆 已熟練',buckets.mastered,'var(--success)']].map(([label,n,color])=>`<div style="flex:1;min-width:56px;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div class="text-muted" style="font-size:10px">${label}</div><div style="font-size:18px;font-weight:700;color:${color};margin-top:2px">${n}</div></div>`).join('')}
      </div>
      <div class="text-muted" style="font-size:11px;margin-top:8px;line-height:1.5">💡 答對的字會依 ${SR_INTERVALS.join('、')} 天間隔安排複習；答錯則重新計算。間隔越拉越長，記得越牢。</div>
    </div>`;
}

function renderOverdueReviews(){ renderMultiClassTasks(); }

function setClassContext(cid){
  const cd=CLASS_DATA_CACHE[cid]; if(!cd) return false;
  CURRENT_CLASS=ALL_CLASSES.find(c=>c.id===cid);
  AC=cd.AC; AW=cd.AW; APP_SETTINGS=cd.settings;
  window.currentTaskClassId=cid;
  return true;
}
// 補複習：之前該複習但沒做的字。不算進每日任務，流程一樣是背誦→測驗→訂正。
window.startOverdueReview=function(cid){
  if(!setClassContext(cid)) return;
  let words=getOverdueReviewWords();
  if(!words.length){ alert('沒有待補複習的字了！'); refreshHome(); return; }
  const cap=APP_SETTINGS.reviewCap||20;
  if(cap>0 && words.length>cap) words=words.slice(0,cap);
  taskStart({kind:'overdue', key:cid+'_od_'+todayStr(), words});
};

// 今日分頁最上面：每個班一張任務卡，底下接「該複習的字」
function renderMultiClassTasks() {
  const box=document.getElementById('daily-tasks-container');
  const od=document.getElementById('overdue-review-section');
  const ids=CU.classes||[];
  box.innerHTML=''; od.innerHTML='';
  if(!ids.length){ box.innerHTML='<div class="hero idle"><div><div class="lbl">今天的任務</div><div style="font-size:17px;font-weight:700;margin-top:4px">還沒有加入班級</div><div class="lbl" style="margin-top:4px">請老師幫你加進班級，就會出現每天的單字</div></div></div>'; return; }
  const multi=ids.length>1;
  ids.forEach(cid=>{
    const t=classTask(cid); if(!t) return;
    const who=multi?'・'+esc(t.label):'';
    let h='';
    if(t.state==='done'){
      const pct=t.dp.finalPct!==undefined?t.dp.finalPct:100;
      h=`<div class="hero done"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div><div class="lbl">今天的任務${who}</div><div style="font-size:22px;font-weight:700;margin-top:4px">今天的任務完成了</div>
        <div class="lbl" style="margin-top:6px">第一次作答答對 ${pct}%・明天再來，連續紀錄就會繼續</div></div>
        <div class="ring">${IC.okBig}</div></div></div>`;
    } else if(t.state==='none'){
      h=`<div class="hero idle"><div><div class="lbl">今天的任務${who}</div><div style="font-size:17px;font-weight:700;margin-top:4px">今天沒有新的單字</div>
        <div class="lbl" style="margin-top:4px">老師還沒排課程，或這個班的單字都背完了。可以到「練習」自己加強。</div></div></div>`;
    } else {
      const n=t.daily.length, quiz=t.state==='quiz';
      // 這台裝置上做到一半的作答：測驗到第幾題、或已經考完只剩訂正
      let sv=null; try{ sv=JSON.parse(localStorage.getItem('vm_task_'+CU.id+'_'+cid+'_'+todayStr())||'null'); }catch(e){}
      const qn=sv?.quiz?.length||0, an=Math.min(sv?.ans?.length||0,qn);
      const fixing=quiz&&qn>0&&an>=qn, midQuiz=quiz&&qn>0&&an>0&&an<qn;
      const wrongN=fixing?new Set(sv.ans.map((a,i)=>a.ok?null:sv.quiz[i][0]).filter(Boolean)).size:0;
      const ring=fixing?'75%':quiz?'50%':'0%';
      const label=fixing?`還有 ${wrongN} 個字要訂正`:midQuiz?`測驗做到第 ${an+1} 題，接著做`:quiz?'字卡背完了，接著測驗':'開始今天的任務';
      h=`<div class="hero"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div><div class="lbl">今天的任務${who}</div>
          <div style="margin-top:4px;display:flex;align-items:baseline;gap:6px"><span class="num big">${n}</span><span style="font-size:16px">個單字</span></div>
          <div class="lbl" style="margin-top:6px">新字 ${t.newCount}・複習 ${t.reviewCount}・大約 ${Math.max(1,Math.round(n*0.4))} 分鐘</div></div>
        <div class="ring num">${ring}</div></div>
        <div class="steps"><div class="${quiz?'ok':''}"><span>1</span>背誦</div><div class="${fixing?'ok':''}"><span>2</span>測驗</div><div><span>3</span>訂正</div></div>
        <button type="button" class="go" onclick="startDailyForClass('${cid}')">${label}</button></div>`;
    }
    box.insertAdjacentHTML('beforeend',h);
    if(t.overdue>0){
      od.insertAdjacentHTML('beforeend',`<button type="button" class="rowcard" onclick="startOverdueReview('${cid}')">
        <span class="ic warm">${IC.clock}</span>
        <span style="flex:1"><div class="t">有 ${t.overdue} 個字該複習了${who}</div><div class="d">不影響今天的任務，有空再補。一次最多 ${t.cap} 個</div></span>${IC.arrow}</button>`);
    }
  });
}

window.startDailyForClass=function(cid){
  if(!setClassContext(cid)) return;
  startDaily();
};

// helper: get daily_progress key for current class+date
function dpKey(dateStr) {
  const cid = CURRENT_CLASS?.id || '';
  return cid ? cid+'_'+dateStr : dateStr;
}

function renderCL() {
  const u=CU_DATA; const known=u.known||{}; const comp=u.completed_courses||[];
  const list=document.getElementById('course-list'); list.innerHTML='';
  const nameEl=document.getElementById('home-course-name'), allEl=document.getElementById('home-course-all');
  const barEl=document.getElementById('home-course-bar'), noteEl=document.getElementById('home-course-note');
  if(!AC.length){ nameEl.textContent='課程進度'; allEl.textContent=''; barEl.style.width='0%'; noteEl.textContent='老師還沒有幫這個班排課程'; return; }
  const rows=AC.map(c=>{const ws=AW.filter(w=>w.cid===c.id);const done=ws.filter(w=>known[w.id]).length;return {c,total:ws.length,done};});
  const cur=rows.find(r=>r.total&&r.done<r.total)||rows[rows.length-1];
  nameEl.textContent='目前進度：'+cur.c.name;
  allEl.textContent=(list.style.display==='none'?'全部 ':'收起 ')+rows.length+' 課';
  barEl.style.width=(cur.total?Math.round(cur.done/cur.total*100):0)+'%';
  noteEl.textContent=cur.done+' / '+cur.total+' 字・已完成 '+rows.filter(r=>r.total&&r.done>=r.total).length+' 課';
  rows.forEach(r=>{
    const pct=r.total?Math.round(r.done/r.total*100):0;
    list.insertAdjacentHTML('beforeend',`<div style="padding:10px 0;border-top:1px solid #EBEEF3"><div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span>${esc(r.c.name)}</span><span style="color:var(--muted);white-space:nowrap">${r.done} / ${r.total}</span></div><div class="bar" style="margin-top:6px;height:6px"><div style="width:${pct}%;height:6px;${pct>=100?'background:var(--success)':''}"></div></div></div>`);
  });
}
window.toggleCourseList=function(){const l=document.getElementById('course-list');l.style.display=l.style.display==='none'?'block':'none';renderCL();};

function getMissedDates() {
  const u=CU_DATA; const dp=u.daily_progress||{};
  const joinDate=u.joinDate||APP_SETTINGS.startDate||todayStr();
  const today=todayStr(); const missed=[];
  let d=new Date(joinDate); const todayD=new Date(today);
  while(d<todayD){
    const ds=d.toISOString().slice(0,10);
    const _classes=CU?.classes||[];
    const _best=dp[ds]||_classes.map(cid=>dp[cid+'_'+ds]).find(v=>v)||Object.keys(dp).filter(k=>k.endsWith('_'+ds)).map(k=>dp[k]).find(v=>v)||null;
    if(!_best?.quizDone&&computeNewWordsForDate(ds).length>0) missed.push(ds);
    d.setDate(d.getDate()+1);
  }
  return missed.reverse();
}

function renderMissedTasks() {
  // 新字是照實際進度發的，沒有「哪一天沒做」的概念；沒背到的字會自動變成隔天的新字。
  const section=document.getElementById('missed-tasks-section');
  if(section) section.style.display='none';
}

// ── study ─────────────────────────────────────────────────────
function loadSC() {
  ensureStudyTab(true);
  const sel=document.getElementById('study-course'); sel.innerHTML='';
  if(!AC.length){
    const o=document.createElement('option');o.value='';o.textContent='（無課程）';sel.appendChild(o);
    const existing=document.getElementById('reload-course-btn');
    if(!existing){
      const debugDiv=document.createElement('div');
      debugDiv.id='reload-course-btn';
      debugDiv.className='card mt8';
      debugDiv.style.cssText='font-size:12px';
      debugDiv.innerHTML='<div class="bold text-sm mb8" style="color:var(--warn)">⚠️ 課程載入失敗</div><div id="debug-info" class="text-muted">診斷中...</div>';
      document.getElementById('t-study').insertBefore(debugDiv, document.getElementById('t-study').children[1]);
      // show debug info
      getAll('courses').then(cs=>{
        const ids=[...new Set(cs.map(c=>c.classId||'(無classId)'))];
        const el=document.getElementById('debug-info');
        if(el) el.textContent='目前班級ID: '+(CURRENT_CLASS?.id||'?')+' | 資料庫classId: '+ids.join(', ');
      });
    }
    return;
  }
  const existing=document.getElementById('reload-course-btn');
  if(existing) existing.remove();
  AC.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name;sel.appendChild(o);});
  dailyMode=false; loadStudy();
}
window.loadStudy=function(){
  dailyMode=false; SW=AW.filter(w=>w.cid===document.getElementById('study-course').value);
  SI=0; showSC();
};
async function showSC(){
  const w=SW[SI];
  if(!w){document.getElementById('study-en').textContent='（此課程無單字）';return;}
  document.getElementById('flip-card').classList.remove('flipped');
  const enEl=document.getElementById('study-en');
  renderSyllableWord(w.en, enEl, '28px');
  document.getElementById('study-pos').textContent=(w.phonetic?'['+w.phonetic+'] ':'')+( w.pos||'');
  document.getElementById('study-zh').textContent=w.zh;
  const exEl=document.getElementById('study-ex');
  const exBtn=document.getElementById('speak-ex-btn');
  exEl.textContent=w.ex||'';
  if(exBtn) exBtn.style.display=w.ex?'inline-block':'none';
  document.getElementById('study-progress').textContent=(SI+1)+'/'+SW.length;
  document.getElementById('study-bar').style.width=Math.round((SI+1)/SW.length*100)+'%';
  // update notebook button state
  const nbBtn=document.getElementById('notebook-btn');
  if(nbBtn){
    const inNb=getNotebook().has(w.id);
    nbBtn.textContent=inNb?'📌 已在複習本':'📌 加入複習本';
    nbBtn.style.background=inNb?'var(--wl)':'';
    nbBtn.style.color=inNb?'var(--warn)':'';
    nbBtn.style.borderColor=inNb?'var(--warn)':'';
  }
  const imgEl=document.getElementById('study-img');
  imgEl.style.display='none'; imgEl.src='';
  const url=await fetchWordImage(w.en);
  if(url){imgEl.src=url;imgEl.style.display='block';}
  // auto-speak if enabled
  if(document.getElementById('auto-speak-toggle')?.checked){
    setTimeout(()=>window.speakWord(w.en), 300);
  }
}

// ── grammar quiz ──────────────────────────────────────────────
let GS = []; // grammar sets
let GQ = []; // grammar questions for current set
let GI = 0, GCorrect = 0, GScore = 0;
let currentGrammarSet = null;
let grammarWrong = [];

async function renderAdminGrammar(){
  const list = document.getElementById('grammar-set-list');
  if(!list) return;
  list.innerHTML = '<p class="text-muted text-sm">載入中...</p>';
  GS = await getAll('grammar_sets');
  GS.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
  if(!GS.length){ list.innerHTML = '<p class="text-muted text-sm">尚無題組，請新增。</p>'; return; }
  list.innerHTML = '';
  for(const gs of GS){
    const qCount = (await getAll('grammar_questions')).filter(q=>q.setId===gs.id).length;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--border)';
    row.innerHTML = `<div style="flex:1">
      <div class="bold text-sm">${gs.name}</div>
      <div class="text-muted" style="font-size:12px">${gs.desc||''} · ${qCount} 題</div>
    </div>
    <button class="btn btn-sm btn-p" onclick="openGrammarImport('${gs.id}','${gs.name.replace(/'/g,"\'")}')">匯入題目</button>
    <button class="btn btn-sm" onclick="previewGrammarSet('${gs.id}')">查看題目</button>
    <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="deleteGrammarSet('${gs.id}')">刪除</button>`;
    list.appendChild(row);
  }
}

window.addGrammarSet = async function(){
  const name = document.getElementById('grammar-set-name').value.trim();
  const desc = document.getElementById('grammar-set-desc').value.trim();
  if(!name){ alert('請輸入題組名稱'); return; }
  const id = 'gs' + Date.now();
  await setOne('grammar_sets', id, {id, name, desc, createdAt: Date.now()});
  document.getElementById('grammar-set-name').value = '';
  document.getElementById('grammar-set-desc').value = '';
  renderAdminGrammar();
};

window.deleteGrammarSet = async function(sid){
  if(!confirm('確定刪除此題組？題目也會一併刪除。')) return;
  const qs = (await getAll('grammar_questions')).filter(q=>q.setId===sid);
  await Promise.all(qs.map(q=>delOne('grammar_questions',q.id)));
  await delOne('grammar_sets', sid);
  renderAdminGrammar();
};

window.openGrammarImport = function(sid, sname){
  currentGrammarSet = sid;
  document.getElementById('grammar-import-title').textContent = '匯入題目 → ' + sname;
  document.getElementById('grammar-import-text').value = '';
  document.getElementById('grammar-import-msg').textContent = '';
  document.getElementById('grammar-preview').innerHTML = '';
  document.getElementById('grammar-import-panel').style.display = 'block';
  document.getElementById('grammar-import-panel').scrollIntoView({behavior:'smooth'});
};

// Parse grammar questions from text (supports the 解析卷 format)
function parseGrammarText(text){
  const questions = [];
  
  // Normalize text: unify spaces, remove zero-width chars
  let t = text.replace(/\r/g,'').replace(/[\u200b\u200c\u200d\ufeff]/g,'');
  
  // Strategy: split by 答案： which reliably marks end of each question
  // Each chunk before 答案： contains the question + options
  // Each chunk after 答案： contains the answer letter + possibly 解析 + 難易度
  
  // First, split the whole text into question blocks
  // A block starts with a line containing ( ) or （ ） at the start (question marker)
  // We use 答案 as the reliable anchor
  
  const answerSplit = t.split(/答案[：:]/);
  // answerSplit[0] = preamble (title etc)
  // answerSplit[1+] = answer + 解析 + 難易度 + next question...
  
  if(answerSplit.length < 2) return questions;
  
  // Collect question texts: question n's text is the LAST paragraph of answerSplit[n]
  // (because after the prev answer comes the next question text)
  for(let i = 0; i < answerSplit.length - 1; i++){
    // The question text for question i+1 is at the END of answerSplit[i]
    // The answer for question i+1 is at the START of answerSplit[i+1]
    
    const chunkBefore = answerSplit[i];
    const chunkAfter = answerSplit[i+1];
    
    // Extract answer letter from start of chunkAfter
    const ansMat = chunkAfter.match(/^\s*[（(]([ＡＢＣＤABCDａｂｃｄabcd])[）)]/);
    if(!ansMat) continue;
    const ansChar = ansMat[1];
    const ansIdx = 'ＡＢＣＤABCDａｂｃｄabcd'.indexOf(ansChar) % 4;
    
    // Extract 解析 from chunkAfter
    const analysisMat = chunkAfter.match(/解析[：:]\s*([^\n難]+)/);
    const analysis = analysisMat ? analysisMat[1].trim() : '';
    
    // Extract 難易度
    const diffMat = chunkAfter.match(/難易度[：:]\s*([易中難]+)/);
    const difficulty = diffMat ? diffMat[1].trim() : '中';
    
    // Extract question+options from END of chunkBefore
    // Find lines that contain question markers or option patterns
    const lines = chunkBefore.split('\n').map(l=>l.trim()).filter(l=>l);
    
    // Find the last block that looks like a question (contains （ ） or ( ) marker, OR contains options)
    // Walk backwards from end to find options line and question line
    let optLine = '', qLines = [];
    for(let j = lines.length-1; j >= 0; j--){
      const l = lines[j];
      if(/[（(][ＡＢＣＤABCDａｂｃｄabcd][）)]/.test(l) && !optLine){
        optLine = l; // this line has options
      } else if(optLine && /[（(][\s　]*[）)]/.test(l)){
        qLines.unshift(l.replace(/^[-－]\s*[（(][\s　]*[）)]\s*/,'').trim());
        break;
      } else if(optLine && l && !/^(解析|難易度|\[)/.test(l)){
        // This might be part of question text
        qLines.unshift(l);
      }
    }
    
    // If we didn't find separate qLine, the question might be in the same line as options
    let qLine = qLines.join(' ').trim();
    if(!qLine && optLine){
      // Try to extract question from beginning of optLine before first option
      const beforeFirst = optLine.replace(/^[-－]?\s*[（(][\s　]*[）)]\s*/,'');
      const firstOptIdx = beforeFirst.search(/[（(][ＡAａa][）)]/);
      if(firstOptIdx > 0) qLine = beforeFirst.slice(0, firstOptIdx).trim();
    }
    
    if(!qLine || !optLine) continue;
    
    // Parse options
    const opts = [];
    const optPattern = /[（(][ＡＢＣＤABCDａｂｃｄabcd][）)]\s*([^（(）)\n]+)/g;
    let m;
    while((m = optPattern.exec(optLine)) !== null){
      const val = m[1].trim().replace(/\s+$/,'');
      if(val) opts.push(val);
    }
    if(opts.length < 2) continue;
    
    qLine = qLine.replace(/^[-－]?\s*[（(][\s　]*[）)]\s*/, '').trim();
    questions.push({ q: qLine, opts, ans: ansIdx, analysis, difficulty });
  }
  
  return questions;
}

window.parseAndImportGrammar = async function(){
  const text = document.getElementById('grammar-import-text').value.trim();
  const msg = document.getElementById('grammar-import-msg');
  const preview = document.getElementById('grammar-preview');
  if(!text){ msg.style.color='var(--danger)'; msg.textContent='請貼上題目文字'; return; }
  if(!currentGrammarSet){ msg.style.color='var(--danger)'; msg.textContent='請先選擇題組'; return; }
  msg.style.color='var(--muted)'; msg.textContent='解析中...';
  const parsed = parseGrammarText(text);
  if(!parsed.length){ msg.style.color='var(--danger)'; msg.textContent='未解析到任何題目，請確認格式'; return; }
  // Preview
  preview.innerHTML = `<div class="notice notice-i mb8">解析到 ${parsed.length} 題，確認後點「確認匯入」</div>` +
    parsed.slice(0,3).map((q,i)=>`<div style="background:var(--bg);border-radius:6px;padding:8px;margin-bottom:6px;font-size:13px">
      <div class="bold mb4">${i+1}. ${q.q}</div>
      ${q.opts.map((o,j)=>`<span style="margin-right:8px;${j===q.ans?'color:var(--success);font-weight:700':''}">（${['Ａ','Ｂ','Ｃ','Ｄ'][j]}）${o}</span>`).join('')}
      ${q.analysis?`<div class="text-muted mt4" style="font-size:11px">解析：${q.analysis}</div>`:''}
    </div>`).join('') +
    (parsed.length>3?`<div class="text-muted text-sm">...還有 ${parsed.length-3} 題</div>`:'') +
    `<button class="btn btn-p mt8" onclick="confirmImportGrammar(${JSON.stringify(parsed).replace(/"/g,'&quot;')})">✓ 確認匯入 ${parsed.length} 題</button>`;
  msg.textContent = '';
};

window.confirmImportGrammar = async function(parsed){
  const msg = document.getElementById('grammar-import-msg');
  msg.style.color='var(--muted)'; msg.textContent='匯入中...';
  try{
    await Promise.all(parsed.map(q=>{
      const id = 'gq' + Date.now() + Math.random().toString(36).slice(2,6);
      return setOne('grammar_questions', id, {...q, id, setId: currentGrammarSet, createdAt: Date.now()});
    }));
    msg.style.color='var(--success)'; msg.textContent=`✓ 成功匯入 ${parsed.length} 題！`;
    document.getElementById('grammar-preview').innerHTML='';
    document.getElementById('grammar-import-text').value='';
    renderAdminGrammar();
  }catch(e){ msg.style.color='var(--danger)'; msg.textContent='匯入失敗：'+e.message; }
};

window.importGrammarDocx = async function(input){
  const file = input.files[0];
  if(!file) return;
  const msg = document.getElementById('grammar-import-msg');
  msg.style.color='var(--muted)'; msg.textContent='讀取 docx 中...';
  try{
    const arrayBuffer = await file.arrayBuffer();
    if(typeof mammoth === 'undefined'){ msg.style.color='var(--danger)'; msg.textContent='無法載入 docx 解析器，請改用貼上文字方式'; return; }
    const result = await mammoth.extractRawText({arrayBuffer});
    document.getElementById('grammar-import-text').value = result.value;
    msg.style.color='var(--success)'; msg.textContent='✓ 已讀取 docx，請確認後點「解析並匯入」';
  }catch(e){ msg.style.color='var(--danger)'; msg.textContent='讀取失敗：'+e.message; }
};

window.previewGrammarSet = async function(sid){
  const qs = (await getAll('grammar_questions')).filter(q=>q.setId===sid);
  if(!qs.length){ alert('此題組尚無題目'); return; }
  const modal = document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;overflow-y:auto;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;max-width:600px;margin:0 auto">
    <div class="flex gap8 mb12"><div class="bold">共 ${qs.length} 題</div><button class="btn btn-sm" style="margin-left:auto" onclick="this.closest('[style*=fixed]').remove()">✕ 關閉</button></div>
    ${qs.map((q,i)=>`<div style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="bold text-sm mb4">${i+1}. ${q.q}</div>
      ${q.opts.map((o,j)=>`<span style="display:inline-block;margin-right:8px;font-size:13px;${j===q.ans?'color:var(--success);font-weight:700':'color:var(--text)'}">（${['Ａ','Ｂ','Ｃ','Ｄ'][j]}）${o}</span>`).join('')}
      ${q.analysis?`<div class="text-muted mt4" style="font-size:11px">解析：${q.analysis}</div>`:''}
      <div class="flex gap8 mt4">
        <span class="tag" style="font-size:10px">${q.difficulty||'中'}</span>
        <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger);font-size:11px;padding:1px 6px" onclick="deleteGrammarQuestion('${q.id}',this)">刪除</button>
      </div>
    </div>`).join('')}
  </div>`;
  document.body.appendChild(modal);
};

window.deleteGrammarQuestion = async function(qid, btn){
  if(!confirm('確定刪除此題？')) return;
  await delOne('grammar_questions', qid);
  btn.closest('[style*="border-bottom"]').remove();
};

// ── student grammar quiz ──────────────────────────────────────
async function renderGrammarSets(){
  const view = document.getElementById('grammar-sets-view');
  const list = document.getElementById('grammar-sets-list');
  if(!list) return;
  document.getElementById('grammar-sets-view').style.display='block';
  document.getElementById('grammar-quiz-view').style.display='none';
  document.getElementById('grammar-result-view').style.display='none';
  list.innerHTML='<p class="text-muted text-sm text-center" style="padding:24px">載入中...</p>';
  const sets = await getAll('grammar_sets');
  sets.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
  if(!sets.length){ list.innerHTML='<p class="text-muted text-sm text-center" style="padding:24px">目前尚無文法題組</p>'; return; }
  list.innerHTML='';
  for(const gs of sets){
    const qCount=(await getAll('grammar_questions')).filter(q=>q.setId===gs.id).length;
    if(!qCount) continue;
    const card=document.createElement('div');
    card.className='card mb8';
    card.style.cssText='cursor:pointer;transition:box-shadow 0.15s';
    card.onmouseenter=()=>card.style.boxShadow='0 2px 12px rgba(37,99,235,0.15)';
    card.onmouseleave=()=>card.style.boxShadow='';
    card.innerHTML=`<div class="flex gap8" style="align-items:center">
      <div style="flex:1">
        <div class="bold">${gs.name}</div>
        ${gs.desc?`<div class="text-muted text-sm">${gs.desc}</div>`:''}
        <div class="text-muted text-sm mt4">共 ${qCount} 題</div>
      </div>
      <button class="btn btn-p">開始測驗 →</button>
    </div>`;
    card.onclick=()=>startGrammarQuiz(gs.id, gs.name);
    list.appendChild(card);
  }
  if(!list.children.length) list.innerHTML='<p class="text-muted text-sm text-center" style="padding:24px">目前尚無文法題組</p>';
}

async function startGrammarQuiz(sid, sname){
  GQ = (await getAll('grammar_questions')).filter(q=>q.setId===sid);
  if(!GQ.length){ alert('此題組尚無題目'); return; }
  GQ = shuffle([...GQ]);
  GI=0; GCorrect=0; GScore=0; grammarWrong=[];
  currentGrammarSet=sid;
  document.getElementById('grammar-quiz-title').textContent=sname;
  document.getElementById('grammar-sets-view').style.display='none';
  document.getElementById('grammar-quiz-view').style.display='block';
  document.getElementById('grammar-result-view').style.display='none';
  showGrammarQuestion();
}

function showGrammarQuestion(){
  const card=document.getElementById('grammar-quiz-card');
  const prog=document.getElementById('grammar-quiz-progress');
  if(GI>=GQ.length){ finishGrammarQuiz(); return; }
  const q=GQ[GI];
  prog.textContent=`${GI+1} / ${GQ.length}`;
  const pct=Math.round(GI/GQ.length*100);
  const labels=['Ａ','Ｂ','Ｃ','Ｄ'];
  card.innerHTML=`
    <div style="height:4px;background:var(--border);border-radius:2px;margin-bottom:16px">
      <div style="height:100%;background:var(--brand);border-radius:2px;width:${pct}%;transition:width 0.3s"></div>
    </div>
    <div class="text-muted text-sm mb8">第 ${GI+1} 題 · ${q.difficulty||'中'}</div>
    <div class="bold mb16" style="font-size:16px;line-height:1.6">${q.q.replace(/　　　/g,'<span style="border-bottom:2px solid var(--brand);padding:0 20px;margin:0 4px">　　</span>')}</div>
    <div id="grammar-opts">
      ${q.opts.map((o,i)=>`
        <button class="btn mb8" style="width:100%;text-align:left;padding:10px 14px;font-size:14px"
          onclick="answerGrammar(${i})">
          <span style="font-weight:700;margin-right:8px">（${labels[i]}）</span>${o}
        </button>`).join('')}
    </div>`;
}

window.answerGrammar = function(idx){
  const q=GQ[GI];
  const correct=idx===q.ans;
  if(correct){ GCorrect++; GScore+=5; }
  else grammarWrong.push({...q, chosen: idx});
  // Show feedback
  const opts=document.getElementById('grammar-opts');
  opts.querySelectorAll('button').forEach((btn,i)=>{
    btn.disabled=true;
    if(i===q.ans) btn.style.cssText='width:100%;text-align:left;padding:10px 14px;font-size:14px;margin-bottom:8px;background:var(--sl);border-color:var(--success);color:var(--success)';
    else if(i===idx&&!correct) btn.style.cssText='width:100%;text-align:left;padding:10px 14px;font-size:14px;margin-bottom:8px;background:var(--dl);border-color:var(--danger);color:var(--danger)';
  });
  const labels=['Ａ','Ｂ','Ｃ','Ｄ'];
  const feedbackDiv=document.createElement('div');
  feedbackDiv.style.cssText='margin-top:12px;padding:12px;background:var(--bg);border-radius:8px;border-left:3px solid '+(correct?'var(--success)':'var(--danger)');
  feedbackDiv.innerHTML=`<div style="font-weight:700;margin-bottom:4px;color:${correct?'var(--success)':'var(--danger)'}">${correct?'✓ 正確！':'✗ 答錯了'}</div>
    ${!correct?`<div class="text-sm mb4">正確答案：（${labels[q.ans]}）${q.opts[q.ans]}</div>`:''}
    ${q.analysis?`<div class="text-muted text-sm">💡 ${q.analysis}</div>`:''}
    <button class="btn btn-p mt8" style="width:100%" onclick="nextGrammarQuestion()">下一題 →</button>`;
  document.getElementById('grammar-quiz-card').appendChild(feedbackDiv);
};

window.nextGrammarQuestion = function(){
  GI++;
  showGrammarQuestion();
};

async function finishGrammarQuiz(){
  const pct=Math.round(GCorrect/GQ.length*100);
  document.getElementById('grammar-quiz-view').style.display='none';
  document.getElementById('grammar-result-view').style.display='block';
  document.getElementById('grammar-result-emoji').textContent=pct>=80?'🎉':pct>=50?'👍':'📖';
  document.getElementById('grammar-result-title').textContent=pct>=80?'太棒了！':pct>=50?'不錯喔！':'繼續加油！';
  document.getElementById('grammar-result-subtitle').textContent=`正確率 ${pct}%，獲得 ${GScore} 積分`;
  document.getElementById('gr-correct').textContent=`${GCorrect}/${GQ.length}`;
  document.getElementById('gr-pct').textContent=pct+'%';
  document.getElementById('gr-pts').textContent='+'+GScore;
  // Show wrong answers
  const wl=document.getElementById('grammar-wrong-list');
  if(grammarWrong.length){
    const labels=['Ａ','Ｂ','Ｃ','Ｄ'];
    wl.innerHTML=`<div class="bold text-sm mb8" style="color:var(--danger);text-align:left">❌ 答錯的題目</div>`+
      grammarWrong.map(q=>`<div style="text-align:left;background:var(--dl);border-radius:6px;padding:10px;margin-bottom:6px;font-size:13px">
        <div class="bold mb4">${q.q}</div>
        <div style="color:var(--danger)">你選：（${labels[q.chosen]}）${q.opts[q.chosen]}</div>
        <div style="color:var(--success)">正解：（${labels[q.ans]}）${q.opts[q.ans]}</div>
        ${q.analysis?`<div class="text-muted mt4" style="font-size:11px">💡 ${q.analysis}</div>`:''}
      </div>`).join('');
  } else { wl.innerHTML=''; }
  // Save score
  if(GScore>0 && CU_DATA){
    const u=CU_DATA;
    u.score=(u.score||0)+GScore;
    await updateOne('users',CU.id,{score:u.score});
    document.getElementById('stu-score').textContent=u.score;
  }
}

window.exitGrammarQuiz = function(){
  document.getElementById('grammar-sets-view').style.display='block';
  document.getElementById('grammar-quiz-view').style.display='none';
  document.getElementById('grammar-result-view').style.display='none';
  renderGrammarSets();
};

// ── speech synthesis ─────────────────────────────────────────
let speechVoice = null;

// ── syllable coloring ─────────────────────────────────────────
const SYLLABLE_COLORS = ['#2563eb','#d97706','#16a34a','#9333ea','#dc2626','#0891b2'];
const syllableCache = {}; // { word: ['syl','la','ble'] } — session cache

// Local syllable splitter based on standard English phonological rules
// Handles: consonant clusters, digraphs, silent-e, vowel pairs, prefixes/suffixes
function splitSyllables(word){
  const w = word.toLowerCase().trim();
  if(!w || w.length <= 2) return [word];

  const EX = {
    'through':'through','though':'though','thought':'thought','brought':'brought',
    'friend':'friend','straight':'straight','clothes':'clothes','rhythm':'rhythm',
    'strength':'strength','laugh':'laugh','bread':'bread','health':'health',
    'wealth':'wealth','breath':'breath','death':'death','rough':'rough',
    'tough':'tough','enough':'enough','cough':'cough',
    'water':'wa-ter','paper':'pa-per','over':'o-ver','open':'o-pen','even':'e-ven',
    'river':'riv-er','never':'nev-er','seven':'sev-en','human':'hu-man',
    'sister':'sis-ter','tiger':'ti-ger','spider':'spi-der','garden':'gar-den',
    'winter':'win-ter','summer':'sum-mer','butter':'but-ter','better':'bet-ter',
    'letter':'let-ter','matter':'mat-ter','pattern':'pat-tern','happen':'hap-pen',
    'chicken':'chick-en','kitchen':'kitch-en','often':'of-ten','listen':'lis-ten',
    'button':'but-ton','cotton':'cot-ton','kitten':'kit-ten','sudden':'sud-den',
    'hidden':'hid-den','modern':'mod-ern','system':'sys-tem','special':'spe-cial',
    'people':'peo-ple','science':'sci-ence','machine':'ma-chine','country':'coun-try',
    'money':'mon-ey','honey':'hon-ey','monkey':'mon-key','turkey':'tur-key',
    'journey':'jour-ney','weather':'weath-er','teacher':'teach-er',
    'mother':'moth-er','father':'fa-ther','brother':'broth-er','enter':'en-ter',
    'table':'ta-ble','cable':'ca-ble','stable':'sta-ble','maple':'ma-ple',
    'fable':'fa-ble','able':'a-ble','apple':'ap-ple','simple':'sim-ple',
    'purple':'pur-ple','circle':'cir-cle','uncle':'un-cle','jungle':'jun-gle',
    'handle':'han-dle','candle':'can-dle','gentle':'gen-tle','little':'lit-tle',
    'bottle':'bot-tle','cattle':'cat-tle','battle':'bat-tle','settle':'set-tle',
    'middle':'mid-dle','riddle':'rid-dle','puzzle':'puz-zle','dazzle':'daz-zle',
    'nature':'na-ture','future':'fu-ture','culture':'cul-ture','picture':'pic-ture',
    'mixture':'mix-ture','texture':'tex-ture','measure':'meas-ure',
    'treasure':'treas-ure','pleasure':'pleas-ure','leisure':'lei-sure',
    'mountain':'moun-tain','captain':'cap-tain','certain':'cer-tain',
    'curtain':'cur-tain','fountain':'foun-tain','lantern':'lan-tern',
    'number':'num-ber','center':'cen-ter','hundred':'hun-dred',
    'student':'stu-dent','problem':'prob-lem','program':'pro-gram',
    'station':'sta-tion','nation':'na-tion','action':'ac-tion','ocean':'o-cean',
    'lesson':'les-son','season':'sea-son','reason':'rea-son','person':'per-son',
    'vision':'vi-sion','fashion':'fash-ion','passion':'pas-sion','mission':'mis-sion',
    'begin':'be-gin','belong':'be-long','beyond':'be-yond','behind':'be-hind',
    'below':'be-low','beside':'be-side','because':'be-cause','create':'cre-ate',
    'ancient':'an-cient',
    'harvest':'har-vest','prosper':'pros-per','master':'mas-ter','faster':'fast-er',
    'basket':'bas-ket','blanket':'blan-ket','market':'mar-ket','pocket':'pock-et',
    'rocket':'rock-et','ticket':'tick-et','jacket':'jack-et','racket':'rack-et',
    'insect':'in-sect','object':'ob-ject','subject':'sub-ject','project':'pro-ject',
    'protect':'pro-tect','perfect':'per-fect','collect':'col-lect','connect':'con-nect',
    'correct':'cor-rect','select':'se-lect','expect':'ex-pect','respect':'re-spect',
    'inspect':'in-spect','district':'dis-trict','instinct':'in-stinct',
    'distinct':'dis-tinct','extinct':'ex-tinct','contract':'con-tract',
    'contrast':'con-trast','construct':'con-struct','abstract':'ab-stract',
    'substance':'sub-stance','constant':'con-stant','content':'con-tent',
    'context':'con-text','contest':'con-test','control':'con-trol',
    'consist':'con-sist','congress':'con-gress','concept':'con-cept',
    'concern':'con-cern','confirm':'con-firm','conflict':'con-flict',
    'conquer':'con-quer','consent':'con-sent','consider':'con-sid-er',
    'consist':'con-sist','contact':'con-tact','contain':'con-tain',
    'continue':'con-tin-ue','contribute':'con-trib-ute','convince':'con-vince',
    'instant':'in-stant','instance':'in-stance','instead':'in-stead',
    'install':'in-stall','inspire':'in-spire','express':'ex-press',
    'explore':'ex-plore','explain':'ex-plain','extreme':'ex-treme',
    'multiply':'mul-ti-ply','satisfy':'sat-is-fy','identify':'i-den-ti-fy',
    'classify':'clas-si-fy','simplify':'sim-pli-fy','justify':'jus-ti-fy',
    'magnify':'mag-ni-fy','qualify':'qual-i-fy','modify':'mod-i-fy',
    'family':'fam-i-ly','animal':'an-i-mal','natural':'nat-u-ral',
    'popular':'pop-u-lar','regular':'reg-u-lar','similar':'sim-i-lar',
    'general':'gen-er-al','camera':'cam-er-a','memory':'mem-o-ry',
    'energy':'en-er-gy','history':'his-to-ry','library':'li-brar-y',
    'mystery':'mys-ter-y','victory':'vic-to-ry','battery':'bat-ter-y',
    'together':'to-geth-er','another':'an-oth-er','computer':'com-pu-ter',
    'tomorrow':'to-mor-row','umbrella':'um-brel-la','remember':'re-mem-ber',
    'important':'im-por-tant','adventure':'ad-ven-ture','fantastic':'fan-tas-tic',
    'example':'ex-am-ple','complete':'com-plete','hospital':'hos-pi-tal',
    'beautiful':'beau-ti-ful','chocolate':'choc-o-late','restaurant':'res-tau-rant',
    'vegetable':'veg-e-ta-ble','comfortable':'com-for-ta-ble',
    'interesting':'in-ter-est-ing','different':'dif-fer-ent',
    'between':'be-tween','before':'be-fore','about':'a-bout','above':'a-bove',
    'across':'a-cross','again':'a-gain','agree':'a-gree','alone':'a-lone',
    'along':'a-long','away':'a-way','enjoy':'en-joy','entire':'en-tire',
    'attention':'at-ten-tion','intention':'in-ten-tion','direction':'di-rec-tion',
    'condition':'con-di-tion','position':'po-si-tion','tradition':'tra-di-tion',
    'suggestion':'sug-ges-tion','question':'ques-tion','permission':'per-mis-sion',
    'extension':'ex-ten-sion','section':'sec-tion','mention':'men-tion',
    'information':'in-for-ma-tion','education':'ed-u-ca-tion',
    'situation':'sit-u-a-tion','population':'pop-u-la-tion',
    'competition':'com-pe-ti-tion','celebration':'cel-e-bra-tion',
    'environment':'en-vi-ron-ment','experiment':'ex-per-i-ment',
    'development':'de-vel-op-ment','government':'gov-ern-ment',
    'communication':'com-mu-ni-ca-tion','imagination':'i-mag-i-na-tion',
    'particular':'par-tic-u-lar','familiar':'fa-mil-iar',
    'classmate':'class-mate','homework':'home-work','birthday':'birth-day',
    'complain':'com-plain','classroom':'class-room','alphabet':'al-pha-bet',
    'although':'al-though','answer':'an-swer','apply':'ap-ply',
    'improve':'im-prove','surprise':'sur-prise','translate':'trans-late',
    'understand':'un-der-stand','supply':'sup-ply','employ':'em-ploy',
    'destroy':'de-stroy','display':'dis-play',
    'explain':'ex-plain','explore':'ex-plore','express':'ex-press',
    'extreme':'ex-treme','exclude':'ex-clude','exchange':'ex-change',
    'everything':'ev-ery-thing','somewhere':'some-where','anywhere':'any-where',
    'every':'ev-ery',
    // -age family
    'damage':'dam-age','manage':'man-age','village':'vil-lage','message':'mes-sage',
    'passage':'pas-sage','cabbage':'cab-bage','garbage':'gar-bage','courage':'cour-age',
    'average':'av-er-age','beverage':'bev-er-age','language':'lan-guage',
    'package':'pack-age','storage':'stor-age','shortage':'short-age',
    'marriage':'mar-riage','carriage':'car-riage','luggage':'lug-gage',
    'baggage':'bag-gage','cottage':'cot-tage','advantage':'ad-van-tage',
    'disadvantage':'dis-ad-van-tage','percentage':'per-cent-age',
    'orange':'or-ange','palace':'pal-ace',
    // -ance/-ence
    'distance':'dis-tance','sentence':'sen-tence','absence':'ab-sence',
    'ambulance':'am-bu-lance','entrance':'en-trance','romance':'ro-mance',
    'advance':'ad-vance','finance':'fi-nance','announce':'an-nounce',
    'pronounce':'pro-nounce','influence':'in-flu-ence','difference':'dif-fer-ence',
    'reference':'ref-er-ence','conference':'con-fer-ence','experience':'ex-pe-ri-ence',
    'evidence':'ev-i-dence','presence':'pres-ence','audience':'au-di-ence',
    'silence':'si-lence','violence':'vi-o-lence','patience':'pa-tience',
    'importance':'im-por-tance','performance':'per-for-mance',
    'appearance':'ap-pear-ance','insurance':'in-sur-ance',
    'tolerance':'tol-er-ance','guidance':'guid-ance',
    'residence':'res-i-dence','confidence':'con-fi-dence',
    'independence':'in-de-pend-ence','dependence':'de-pend-ence',
    'occurrence':'oc-cur-rence','convenience':'con-ven-ience',
    'intelligence':'in-tel-li-gence','significance':'sig-nif-i-cance',
    // -ble/-ple/-cle family
    'possible':'pos-si-ble','responsible':'re-spon-si-ble','impossible':'im-pos-si-ble',
    'flexible':'flex-i-ble','terrible':'ter-ri-ble','horrible':'hor-ri-ble',
    'visible':'vis-i-ble','sensible':'sen-si-ble',
    'capable':'ca-pa-ble','suitable':'suit-a-ble','valuable':'val-u-a-ble',
    'available':'a-vail-a-ble','reliable':'re-li-a-ble','remarkable':'re-mark-a-ble',
    'inevitable':'in-ev-i-ta-ble','accessible':'ac-ces-si-ble',
    'compatible':'com-pat-i-ble','incredible':'in-cred-i-ble',
    'acceptable':'ac-cept-a-ble','favorable':'fa-vor-a-ble',
    'reasonable':'rea-son-a-ble','considerable':'con-sid-er-a-ble',
    'memorable':'mem-o-ra-ble','adorable':'a-dor-a-ble',
    'bicycle':'bi-cy-cle','recycle':'re-cy-cle','article':'ar-ti-cle',
    'particle':'par-ti-cle','obstacle':'ob-sta-cle','spectacle':'spec-ta-cle',
    'miracle':'mir-a-cle','vehicle':'ve-hi-cle','schedule':'sched-ule',
    'module':'mod-ule','capsule':'cap-sule',
    // -ture (additional)
    'temperature':'tem-per-a-ture','literature':'lit-er-a-ture',
    'architecture':'ar-chi-tec-ture','manufacture':'man-u-fac-ture',
    'agriculture':'ag-ri-cul-ture','signature':'sig-na-ture',
    'miniature':'min-i-a-ture','overture':'o-ver-ture',
    // -phone/-sphere
    'telephone':'tel-e-phone','microphone':'mi-cro-phone',
    'atmosphere':'at-mos-phere','hemisphere':'hem-i-sphere',
    'saxophone':'sax-o-phone',
    // -ful
    'helpful':'help-ful','thankful':'thank-ful','successful':'suc-cess-ful',
    'powerful':'pow-er-ful','colorful':'col-or-ful','careful':'care-ful',
    'hopeful':'hope-ful','graceful':'grace-ful','wasteful':'waste-ful',
    'faithful':'faith-ful','peaceful':'peace-ful','useful':'use-ful',
    'wonderful':'won-der-ful','harmful':'harm-ful','fearful':'fear-ful',
    'cheerful':'cheer-ful','skillful':'skill-ful','restful':'rest-ful',
    'playful':'play-ful','joyful':'joy-ful','meaningful':'mean-ing-ful',
    'thoughtful':'thought-ful','truthful':'truth-ful','youthful':'youth-ful',
    'delightful':'de-light-ful','insightful':'in-sight-ful',
    // -ony/-ody patterns
    'colony':'col-o-ny','melody':'mel-o-dy','agony':'ag-o-ny',
    'ceremony':'cer-e-mo-ny','matrimony':'mat-ri-mo-ny',
    'testimony':'tes-ti-mo-ny','comedy':'com-e-dy','tragedy':'trag-e-dy',
    'remedy':'rem-e-dy','strategy':'strat-e-gy',
    'category':'cat-e-go-ry','territory':'ter-ri-to-ry','inventory':'in-ven-to-ry',
    // VCV corrections
    'talent':'tal-ent','present':'pres-ent','resident':'res-i-dent',
    'president':'pres-i-dent','evident':'ev-i-dent','continent':'con-ti-nent',
    'prominent':'prom-i-nent','dominant':'dom-i-nant','permanent':'per-ma-nent',
    'appointment':'ap-point-ment','department':'de-part-ment',
    'convenient':'con-ven-ient','absent':'ab-sent','silent':'si-lent',
    'violent':'vi-o-lent','excellent':'ex-cel-lent','innocent':'in-no-cent',
    'accident':'ac-ci-dent','incident':'in-ci-dent',
    'confident':'con-fi-dent','efficient':'ef-fi-cient',
    'sufficient':'suf-fi-cient','patient':'pa-tient',
    'celebrate':'cel-e-brate','generate':'gen-er-ate','separate':'sep-a-rate',
    'desperate':'des-per-ate','operate':'op-er-ate','tolerate':'tol-er-ate',
  };

  if(EX[w]){
    const parts = EX[w].split('-');
    if(word[0] !== word[0].toLowerCase()) parts[0] = parts[0][0].toUpperCase() + parts[0].slice(1);
    return parts;
  }

  const VOWELS_SET = new Set([...'aeiouy']);
  const DIPHTHONGS = new Set(['ai','ay','ea','ee','ei','eu','ew','ey','ie','oa','oe','oi','oo','ou','ow','oy','ue','ui']);
  const DIGRAPHS   = ['ch','sh','th','wh','ph','gh','ck','ng','qu'];
  // Onset clusters: these start a syllable (keep together with next vowel)
  const ONSET_CL   = ['bl','br','cl','cr','dr','fl','fr','gl','gr','pl','pr','sc','sk','sl','sm','sn','sp','st','sw','tr','tw','wr','str','spr','spl','scr'];

  // Silent-e rule: C+e ending, only 2 vowel letters total = 1 syllable
  const vowelChars = [...w].filter(c => VOWELS_SET.has(c));
  if(w.endsWith('e') && !VOWELS_SET.has(w[w.length-2]) && vowelChars.length <= 2){
    return [word];
  }

  function splitCore(s){
    if(s.length <= 3) return [s];
    const res = []; let i = 0, cur = '';
    while(i < s.length){
      cur += s[i];
      if(VOWELS_SET.has(s[i]) && i + 1 < s.length){
        let j = i + 1, cons = '';
        while(j < s.length && !VOWELS_SET.has(s[j])){ cons += s[j]; j++; }
        const hasNextVowel = j < s.length;
        if(hasNextVowel){
          if(cons.length === 0){
            // VV: split unless diphthong
            if(!DIPHTHONGS.has(s[i] + s[i+1])){ res.push(cur); cur = ''; }
          } else if(cons.length === 1){
            // V-CV: single consonant goes with next syllable
            res.push(cur); cur = '';
          } else {
            // VCC+V: find best split point
            // Strategy: find longest onset cluster or digraph that can start the next syllable,
            // split just before it.
            let splitAfter = 1; // default: split after first consonant (VC-CV)
            // Check if cons[1..] starts with an onset cluster → split before it
            for(const cl of ONSET_CL.sort((a,b)=>b.length-a.length)){
              if(cons.slice(1).startsWith(cl)){
                splitAfter = 1; break;
              }
            }
            // Check if cons starts with a digraph → digraph belongs to LEFT syllable
            const startsDigraph = DIGRAPHS.some(d => cons.startsWith(d));
            if(startsDigraph && cons.length === 2){
              // e.g. "with-draw": digraph+single = keep digraph left
              cur += cons[0] + cons[1]; res.push(cur); cur = ''; i += cons.length; // digraph: skip both chars taken
            } else if(startsDigraph){
              cur += cons[0]; res.push(cur); cur = ''; i += 1;
            } else {
              // Standard VC-CV: split after splitAfter consonants
              cur += cons.slice(0, splitAfter); res.push(cur); cur = ''; i += 1; // skip only the 1 consonant taken
            }
          }
        }
      }
      i++;
    }
    if(cur) res.push(cur);
    const parts = res.filter(x => x.length > 0);
    // Silent-e 後處理：若最後一個 part 是「單一子音 + e」（如 -ce, -ve, -te, -de 等），
    // 合併回前一個音節，避免 practice→prac-ti-ce、private→pri-va-te 的錯誤拆法。
    // 不合併 -ngle, -mble, -tle 等多子音結尾（那些有自己的音節）。
    if(parts.length >= 2){
      const last = parts[parts.length-1];
      const lastNoE = last.slice(0,-1);
      if(last.endsWith('e') && lastNoE.length === 1 && !VOWELS_SET.has(lastNoE)){
        parts[parts.length-2] += last;
        parts.pop();
      }
    }
    return parts;
  }

  let parts = splitCore(w);

  // Lossless guarantee: if parts don't reconstruct original, append missing tail
  const rebuilt = parts.join('');
  if(rebuilt !== w){
    if(w.startsWith(rebuilt)){
      const leftover = w.slice(rebuilt.length);
      if(parts.length > 0) parts[parts.length-1] += leftover;
      else parts = [w];
    } else {
      parts = [w]; // complex mismatch: fall back to whole word
    }
  }

  // Restore original casing
  let pos = 0;
  return parts.map(p => { const orig = word.slice(pos, pos + p.length); pos += p.length; return orig || p; });
}
function getSyllables(word){
  const key = word.toLowerCase().trim();
  if(!syllableCache[key]){
    const parts = splitSyllables(word);
    // Safety check: parts must reconstruct to original word
    const rebuilt = parts.join('');
    if(rebuilt.toLowerCase() !== key){
      syllableCache[key] = [word]; // fallback: no coloring, no data loss
    } else {
      syllableCache[key] = parts;
    }
  }
  return syllableCache[key];
}

// Apply syllable colors to all .en-syllable[data-word] spans in a container (or document)
function colorSyllableSpans(container){
  (container||document).querySelectorAll('.en-syllable[data-word]').forEach(sp=>{
    const parts=getSyllables(sp.dataset.word);
    if(parts.length>1) sp.innerHTML=syllableHTML(parts,'14px');
  });
}

function syllableHTML(parts, fontSize){
  const fs = fontSize ? `font-size:${fontSize};` : '';
  return parts.map((s,i)=>
    `<span style="${fs}color:${SYLLABLE_COLORS[i % SYLLABLE_COLORS.length]};font-weight:700">${s}</span>`
  ).join('');
}

function renderSyllableWord(word, el, fontSize){
  if(!word){ el.textContent=''; return; }
  const parts = getSyllables(word);
  if(parts.length <= 1 || parts.join('').toLowerCase() !== word.toLowerCase()){
    el.textContent = word; return;
  }
  el.innerHTML = syllableHTML(parts, fontSize);
}
function initSpeech(){
  if(!window.speechSynthesis) return;
  const setVoice = () => {
    const voices = window.speechSynthesis.getVoices();
    // prefer US English, then any English
    speechVoice = voices.find(v=>v.lang==='en-US'&&v.localService)
      || voices.find(v=>v.lang==='en-US')
      || voices.find(v=>v.lang.startsWith('en'))
      || null;
  };
  setVoice();
  window.speechSynthesis.onvoiceschanged = setVoice;
}
initSpeech();
// 「背誦」分頁的原始版面。每日測驗、打怪、結果畫面都會整個換掉這個分頁的內容，
// 之後要再顯示字卡（切回背誦、開始下一個任務、重新登入）就用這份還原。
const STUDY_TAB_HTML = document.getElementById('t-study').innerHTML;
function studyTabBusy() {   // 測驗或打怪進行到一半：不能把畫面換掉
  return !!document.getElementById('t-study').querySelector('#dq-question-card,#bt-arena,[onclick^="selectQuizMode"]');
}
function ensureStudyTab(force) {
  if (document.getElementById('study-course')) return true;
  if (!force && studyTabBusy()) return false;
  if (!force) dailyMode = false;          // 從結果畫面切回背誦：上一個任務已經結束
  document.getElementById('t-study').innerHTML = STUDY_TAB_HTML;
  return true;
}
window.ensureStudyTab = ensureStudyTab;

// 重新整理後由 Firebase Auth 自動恢復登入；登出或登入失效時回到登入頁
onAuthStateChanged(auth, user => {
  if (user) { if (!CU || CU.uid !== user.uid) enterApp(user); }
  else if (CU) resetSession();
});

window.speakWord = function(word, btnId){
  if(!window.speechSynthesis||!word) return;
  window.speechSynthesis.cancel(); // stop any ongoing speech
  const utter = new SpeechSynthesisUtterance(word);
  utter.lang = 'en-US';
  utter.rate = 0.85;  // slightly slower for learning
  utter.pitch = 1;
  if(speechVoice) utter.voice = speechVoice;
  window.speechSynthesis.speak(utter);
  // visual feedback on button (default: speak-btn, or custom btnId)
  const targetId = btnId || 'speak-btn';
  const btn = document.getElementById(targetId);
  if(btn){
    const origText=btn.textContent;
    btn.textContent = '🔊';
    btn.style.color = 'var(--brand)';
    btn.style.borderColor = 'var(--brand)';
    utter.onend = () => {
      if(btn){ btn.textContent = origText; btn.style.color = ''; btn.style.borderColor = ''; }
    };
  }
};

window.toggleNotebook=async function(){
  const w=SW[SI]; if(!w) return;
  const nb=getNotebook();
  if(nb.has(w.id)){
    await removeFromNotebook(w.id);
    showSC();
  } else {
    await addToNotebook(w.id);
    showSC();
  }
};
window.flipCard=function(){document.getElementById('flip-card').classList.toggle('flipped');};
window.studyNav=function(d){
  SI=Math.max(0,Math.min(SW.length-1,SI+d)); showSC();
};
// ══════════════════════════════════════════════════════════════
// 每日任務：背誦 → 測驗 → 訂正 → 完成
// 全螢幕、一次只做一件事。規則：
//   ・測驗每題只算第一次作答（積分、答對率都看這一次）
//   ・答錯的字最後只重考那幾個字，全對才算完成，不用整份重考
//   ・背誦按「還不熟」或測驗答錯的字，隔天就會再複習
//   ・整個任務只在「背完」和「完成」各存一次檔
// ══════════════════════════════════════════════════════════════
let T=null;
const taskBox=()=>document.getElementById('s-task');
function taskStoreKey(){ return 'vm_task_'+CU.id+'_'+T.key; }
function taskSave(){ try{ localStorage.setItem(taskStoreKey(),JSON.stringify({quiz:T.quiz.map(q=>[q.w.id,q.type]),ans:T.ans,forgot:[...T.forgot]})); }catch(e){} }
function taskLoad(){ try{ return JSON.parse(localStorage.getItem(taskStoreKey())||'null'); }catch(e){ return null; } }
function taskClear(){ try{ localStorage.removeItem(taskStoreKey()); }catch(e){} }
function taskSweep(){ // 清掉前幾天沒做完留下的作答暫存
  try{ const t=todayStr(); Object.keys(localStorage).filter(k=>k.startsWith('vm_task_')&&!k.endsWith(t)).forEach(k=>localStorage.removeItem(k)); }catch(e){}
}
function taskClose(){
  if(T?.timer) clearTimeout(T.timer);
  T=null; dailyMode=false; makeupDate=null; window._overdueReviewMode=false;
  const b=taskBox(); if(b){ b.style.display='none'; b.innerHTML=''; }
  document.body.style.overflow='';
}
window.taskExit=function(){
  if(!T) return;
  if(T.phase==='study'&&T.si>0&&!T.peek){ if(!confirm('要先離開嗎？\n字卡背到一半不會保留，下次要從第一張開始。')) return; }
  else if(T.phase==='quiz'||T.phase==='fix'){ if(!confirm('要先離開嗎？\n已經作答的題目會留著，下次接著做。')) return; }
  taskClose(); stuTab('home');
};
function taskStart(o){
  taskSweep();
  T={kind:o.kind,key:o.key,words:o.words,cid:CURRENT_CLASS?.id||'',forgot:new Set(o.forgot||[]),quiz:[],ans:[],phase:'study'};
  taskBox().style.display='flex'; document.body.style.overflow='hidden';
  const saved=taskLoad();
  if(saved?.quiz?.length){
    const quiz=saved.quiz.map(([id,type])=>({w:T.words.find(w=>w.id===id),type}));
    if(quiz.every(q=>q.w)){
      T.quiz=quiz; T.ans=(saved.ans||[]).slice(0,quiz.length); (saved.forgot||[]).forEach(id=>T.forgot.add(id));
      taskQuizShow(); return;
    }
    taskClear();
  }
  if(o.studyDone) taskQuizIntro(true); else taskStudyStart();
}
function taskRender(html){ const b=taskBox(); b.innerHTML='<div class="tk">'+html+'</div>'; b.scrollTop=0; }
function taskHead(step,done,total){
  const st=['背誦','測驗','訂正'].map((n,i)=>i+1===step?`<b>${i+1} ${n}</b>`:`<span>${i+1} ${n}</span>`).join('<i>›</i>');
  return `<div class="tk-top"><button type="button" class="tk-x" aria-label="離開任務" onclick="taskExit()">${IC.close}</button>
    <div class="tk-bar"><div style="width:${total?Math.round(done/total*100):0}%"></div></div>
    <div class="tk-cnt num">${Math.min(done+1,total)} / ${total}</div></div><div class="tk-steps">${st}</div>`;
}
function taskSyll(w){ const p=getSyllables(w.en); return p.length>1&&p.join('').toLowerCase()===w.en.toLowerCase()?p.join('・'):''; }

// ── 1 背誦 ──
function taskStudyStart(){ T.phase='study'; T.peek=false; T.queue=[...T.words]; T.si=0; T.again=new Set(); T.revealed=false; taskStudyShow(); }
function taskStudyShow(){
  const w=T.queue[T.si], second=T.si>=T.words.length&&!T.peek, isRev=!!getSR(w.id);
  const open=T.peek||T.revealed||(!isRev&&!second);
  const tag=T.peek?'<div class="tk-tag rev">訂正</div>':second?'<div class="tk-tag rev">再看一次</div>':isRev?'<div class="tk-tag rev">複習</div>':'<div class="tk-tag">新單字</div>';
  const sub=[taskSyll(w),w.phonetic?'['+w.phonetic+']':'',w.pos||''].filter(Boolean).map(esc).join('　');
  const inNb=getNotebook().has(w.id);
  const mean=open?`<div class="tk-mean"><div class="tk-zh">${esc(w.zh)}</div>${w.ex?`<div class="tk-ex">${esc(w.ex)}</div>`:''}</div>`
    :`<button type="button" class="tk-reveal" onclick="taskReveal()">先想一下意思，再點這裡看答案</button>`;
  const last=T.si>=T.queue.length-1;
  const foot=T.peek?`<div class="tk-foot"><button type="button" class="tk-btn" onclick="taskPeekNext()">${last?'看完了，開始訂正':'下一張'}</button></div>`
    :`<div class="tk-two"><button type="button" class="tk-btn line" onclick="taskStudyMark(false)">還不熟</button><button type="button" class="tk-btn" onclick="taskStudyMark(true)">記住了</button></div>
      <div class="tk-note">「還不熟」的字會排到最後再出現一次</div>`;
  taskRender(taskHead(T.peek?3:1,T.si,T.queue.length)+`
    <div class="tk-card">${tag}
      <h1 class="tk-en num">${esc(w.en)}</h1>
      <div class="tk-sub">${sub}</div>
      <button type="button" class="tk-speak" style="margin-top:18px" aria-label="聽發音" onclick="taskSpeak()">${IC.speak}</button>
      ${mean}
      <button type="button" class="tk-ghost${inNb?' on':''}" onclick="taskPin()">${IC.pin}${inNb?'已在複習本':'加入複習本'}</button>
    </div>${foot}`);
}
window.taskSpeak=function(){ const w=T?.cur?.q?.w||T?.queue?.[T.si]; if(w) window.speakWord(w.en); };
window.taskReveal=function(){ if(!T) return; T.revealed=true; taskStudyShow(); };
window.taskPin=async function(){
  const w=T?.queue?.[T.si]; if(!w) return;
  if(getNotebook().has(w.id)) await removeFromNotebook(w.id); else await addToNotebook(w.id);
  if(T&&T.queue?.[T.si]===w&&T.phase!=='quiz') taskStudyShow();
};
window.taskStudyMark=function(ok){
  if(!T||T.phase!=='study') return;
  const w=T.queue[T.si];
  if(!ok){ T.forgot.add(w.id); if(!T.again.has(w.id)){ T.again.add(w.id); T.queue.push(w); } }
  T.si++; T.revealed=false;
  if(T.si<T.queue.length){ taskStudyShow(); return; }
  if(T.kind!=='overdue'){   // 背完存一次：老師那邊看得到「背完、還沒測驗」
    const u=CU_DATA, dp={...(u.daily_progress||{})};
    dp[T.key]={...(dp[T.key]||{}),total:T.words.length,done:T.words.length,doneIds:T.words.map(x=>x.id),studyDone:true,quizDone:false,forgotIds:[...T.forgot]};
    u.daily_progress=dp; updateOne('users',CU.id,{daily_progress:dp}).catch(()=>{});
  }
  taskQuizIntro(false);
};

// ── 2 測驗 ──
function taskBuildQuiz(){
  const n=APP_SETTINGS.quizCount||0; let list;
  if(n>0&&n>T.words.length) list=[...shuffle([...T.words]),...shuffle([...T.words])].slice(0,n);
  else list=shuffle([...T.words]).slice(0,n>0?n:T.words.length);
  T.quiz=list.map((w,i)=>({w,type:i%2===1?'fill':'mc'})); T.ans=[];
}
function taskQuizIntro(resumed){
  T.phase='intro'; taskBuildQuiz();
  const n=T.quiz.length;
  taskRender(taskHead(2,0,n)+`
    <h1 class="tk-h1">${resumed?'字卡已經背完了':'字卡背完了'}<br>接著測驗 ${n} 題</h1>
    <div class="tk-p">一半選意思、一半拼單字。每題只算第一次作答，答錯的字最後只要訂正那幾個，不用整份重考。</div>
    <div class="tk-foot"><button type="button" class="tk-btn" onclick="taskQuizBegin()">開始測驗</button>
    ${resumed?'<button type="button" class="tk-btn text" onclick="taskRestudy()">先再看一次字卡</button>':''}</div>`);
}
window.taskRestudy=function(){ if(T) taskStudyStart(); };
window.taskQuizBegin=function(){ if(!T) return; taskSave(); taskQuizShow(); };
function taskQuizShow(){
  T.phase='quiz';
  const i=T.ans.length;
  if(i>=T.quiz.length){ taskFixIntro(); return; }
  taskAsk(T.quiz[i],{step:2,done:i,total:T.quiz.length,last:i===T.quiz.length-1,
    note:'這個字等一下在「訂正」會再考一次。',
    onAnswer:(ok,given)=>{ T.ans.push({ok,given}); taskSave(); }, next:taskQuizShow});
}
function taskHint(word){
  const len=word.length; if(len<=7) return '';
  const a=len>=11?3:2, b=len>=11?2:1;
  return word.slice(0,a)+' '+'_ '.repeat(len-a-b)+word.slice(-b);
}
// 出一題（測驗和訂正共用）。mc＝看英文選中文；fill＝看中文拼英文
function taskAsk(q,o){
  const w=q.w; T.cur={q,o,done:false};
  let body;
  if(q.type==='mc'){
    const seen=new Set([w.zh]); const others=[];
    for(const x of shuffle(AW.filter(x=>x.id!==w.id))){ if(!seen.has(x.zh)){ seen.add(x.zh); others.push(x.zh); if(others.length>=3) break; } }
    T.cur.opts=shuffle([w.zh,...others]);
    body=`<div class="tk-q">這個字的意思是？</div>
      <div class="tk-qw"><h1 class="num">${esc(w.en)}</h1><button type="button" class="tk-speak sm" aria-label="聽發音" onclick="taskSpeak()">${IC.speak}</button></div>
      <div class="tk-opts">${T.cur.opts.map((z,i)=>`<button type="button" class="tk-opt" onclick="taskPick(${i})"><span>${esc(z)}</span></button>`).join('')}</div>`;
  } else {
    const hint=taskHint(w.en);
    body=`<div class="tk-q">拼出這個英文單字${w.pos?'（'+esc(w.pos)+'）':''}</div>
      <div class="tk-qw"><h1 class="zh">${esc(w.zh)}</h1></div>
      ${hint?`<div class="tk-hint">提示 <b>${esc(hint)}</b> 共 ${w.en.length} 個字母</div>`:''}
      <input id="tk-fill" class="tk-input" type="text" inputmode="text" placeholder="輸入英文" aria-label="輸入英文單字" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" onkeydown="if(event.key==='Enter'){event.preventDefault();taskFill();}">
      <button type="button" class="tk-btn" id="tk-fill-btn" style="margin-top:12px" onclick="taskFill()">確定</button>`;
  }
  taskRender(taskHead(o.step,o.done,o.total)+body+'<div id="tk-sheet"></div>');
  if(q.type==='fill') setTimeout(()=>document.getElementById('tk-fill')?.focus(),60);
}
function taskVerdict(ok,given){
  const c=T.cur, w=c.q.w; c.done=true; c.o.onAnswer(ok,given);
  const sheet=document.getElementById('tk-sheet');
  if(ok){
    sheet.outerHTML=`<div class="tk-sheet ok" id="tk-sheet" role="status"><div class="h">${IC.ok}答對了</div></div>`;
    T.timer=setTimeout(()=>{ if(T&&T.cur===c) c.o.next(); },650);
    return;
  }
  const what=c.q.type==='mc'?`<b>${esc(w.en)}</b> 是「${esc(w.zh)}」。`:`你拼成 <b>${esc(given)}</b>，正確是 <b>${esc(w.en)}</b>（${esc(w.zh)}）。`;
  sheet.outerHTML=`<div class="tk-sheet no" id="tk-sheet" role="alert"><div class="h">${IC.no}答錯了</div>
    <div class="b">${what}${c.o.note||''}</div>
    <button type="button" class="tk-btn red" id="tk-next" onclick="taskNext()">${c.o.last?'知道了，看結果':'知道了，下一題'}</button></div>`;
  const nb=document.getElementById('tk-next'); nb.focus(); nb.scrollIntoView({block:'end'});
}
window.taskPick=function(i){
  const c=T?.cur; if(!c||c.done||c.q.type!=='mc') return;
  const zh=c.q.w.zh, ok=c.opts[i]===zh;
  document.querySelectorAll('#s-task .tk-opt').forEach((b,j)=>{
    b.disabled=true;
    if(c.opts[j]===zh){ b.classList.add('ok'); b.insertAdjacentHTML('beforeend',`<span class="mk">${IC.ok}正確答案</span>`); }
    else if(j===i){ b.classList.add('no'); b.insertAdjacentHTML('beforeend',`<span class="mk">${IC.no}你選的</span>`); }
  });
  taskVerdict(ok,c.opts[i]);
};
window.taskFill=function(){
  const c=T?.cur; if(!c||c.done||c.q.type!=='fill') return;
  const inp=document.getElementById('tk-fill'); const given=inp.value.trim(); if(!given) return;
  const ok=given.toLowerCase()===c.q.w.en.trim().toLowerCase();
  inp.disabled=true; inp.classList.add(ok?'ok':'no'); document.getElementById('tk-fill-btn').style.display='none';
  taskVerdict(ok,given);
};
window.taskNext=function(){ const c=T?.cur; if(c&&c.done) c.o.next(); };

// ── 3 訂正 ──
function taskWrongList(){
  const m=new Map();
  T.ans.forEach((a,i)=>{ const q=T.quiz[i]; if(!a.ok&&q&&!m.has(q.w.id)) m.set(q.w.id,{w:q.w,type:q.type,given:a.given}); });
  return [...m.values()];
}
function taskFixIntro(){
  T.phase='fix'; T.peek=false;
  const wrong=taskWrongList(), total=T.quiz.length, okN=T.ans.filter(a=>a.ok).length, k=wrong.length;
  if(!k){ taskFinish(); return; }
  taskRender(taskHead(3,0,k)+`
    <h1 class="tk-h1">${total} 題答對 ${okN} 題<br>剩 ${k} 個字要訂正</h1>
    <div class="tk-p">只考答錯的這 ${k} 個字，全部答對就完成，不用整份重考。</div>
    <div class="tk-list">${wrong.map(x=>`<div><div style="flex:1;min-width:0"><div class="en num">${esc(x.w.en)}</div><div class="zh">${esc(x.w.zh)}</div></div>
      <div class="miss">${x.type==='mc'?'選成「'+esc(x.given)+'」':'拼成 '+esc(x.given)}</div></div>`).join('')}</div>
    <div class="tk-info">這 ${k} 個字明天會排進複習，其他的字照正常間隔複習。</div>
    <div class="tk-foot"><button type="button" class="tk-btn" onclick="taskFixBegin()">開始訂正（${k} 題）</button>
    <button type="button" class="tk-btn text" onclick="taskFixCards()">先再看一次這 ${k} 張字卡</button></div>`);
}
window.taskFixCards=function(){ if(!T) return; T.peek=true; T.queue=taskWrongList().map(x=>x.w); T.si=0; taskStudyShow(); };
window.taskPeekNext=function(){ if(!T) return; T.si++; if(T.si>=T.queue.length){ T.peek=false; taskFixBegin(); } else taskStudyShow(); };
window.taskFixBegin=function(){
  if(!T) return;
  T.phase='fix'; T.peek=false; T.fixQ=shuffle(taskWrongList().map(x=>({w:x.w,type:x.type}))); T.fixTotal=T.fixQ.length; T.fixMiss=0;
  taskFixShow();
};
function taskFixShow(){
  if(!T.fixQ.length){ taskFinish(); return; }
  const q=T.fixQ[0];
  taskAsk(q,{step:3,done:T.fixTotal-T.fixQ.length,total:T.fixTotal,last:false,note:'這個字等一下會再出現一次。',
    onAnswer:ok=>{ T.fixQ.shift(); if(!ok){ T.fixMiss++; T.fixQ.push(q); } }, next:taskFixShow});
}

// ── 完成：算分、排複習、存檔（一次寫入）──
async function taskFinish(){
  if(!T||T.saving) return; T.saving=true; T.phase='result';
  const u=CU_DATA, total=T.quiz.length, okN=T.ans.filter(a=>a.ok).length;
  const pct=total?Math.round(okN/total*100):100;
  const wrong=taskWrongList();
  const forgot=new Set([...T.forgot,...wrong.map(x=>x.w.id)]);
  const sr={...(u.sr||{})};
  T.words.forEach(w=>{
    const k=T.cid?T.cid+'_'+w.id:w.id, cur=sr[k]||sr[w.id]||{level:-1};
    const lv=forgot.has(w.id)?0:Math.min((cur.level<0?0:cur.level)+1,SR_INTERVALS.length-1);
    sr[k]={level:lv,nextDate:dayShift(todayStr(),SR_INTERVALS[lv])};
  });
  const qs={...(u.quiz_stats||{})};
  T.quiz.forEach((q,i)=>{ const e={attempts:0,correct:0,...(qs[q.w.id]||{})}; e.attempts++; if(T.ans[i].ok) e.correct++; qs[q.w.id]=e; });
  const nbBefore=new Set(u.notebook||[]), nb=new Set(nbBefore);
  wrong.forEach(x=>nb.add(x.w.id));
  let gain=okN*10;
  const patch={sr,quiz_stats:qs,notebook:[...nb]};
  if(T.kind!=='overdue'){
    const dp={...(u.daily_progress||{})};
    dp[T.key]={...(dp[T.key]||{}),total:T.words.length,done:T.words.length,doneIds:T.words.map(w=>w.id),studyDone:true,quizStarted:true,quizDone:true,
      finalPct:pct,retries:wrong.length,totalWords:T.words.length,quizTotal:total,quizCorrect:okN,wrongWords:wrong.map(x=>x.w.id),forgotIds:[...forgot],mode:'normal'};
    if(T.kind==='makeup') dp[T.key].isMakeup=true;
    const known={...(u.known||{})}, comp=[...(u.completed_courses||[])];
    T.words.forEach(w=>{known[w.id]=true;});
    AC.forEach(c=>{ const ws=AW.filter(x=>x.cid===c.id); if(ws.length&&ws.every(x=>known[x.id])&&!comp.includes(c.id)){ comp.push(c.id); gain+=50; T.bonus=(T.bonus||[]).concat(c.name); } });
    Object.assign(patch,{daily_progress:dp,known,completed_courses:comp});
  }
  patch.score=(u.score||0)+gain;
  const backup={...u}; Object.assign(u,patch);   // 排名摘要會讀 CU_DATA，所以先套用；存檔失敗再還原
  taskRender('<div class="tk-p" style="margin:auto;text-align:center">存檔中…</div>');
  // 離線時 Firestore 的寫入會一直等；等 6 秒還沒回應就先顯示結果，連上線後 SDK 會自己補送
  try{ await Promise.race([updateOne('users',CU.id,patch),new Promise(r=>setTimeout(r,6000))]); }
  catch(e){
    Object.keys(patch).forEach(k=>{ if(k in backup) u[k]=backup[k]; else delete u[k]; });
    T.saving=false; T.bonus=null;
    taskRender(`<h1 class="tk-h1">成績還沒存起來</h1><div class="tk-p">可能是網路斷了。作答都還在，連上網路後再按一次就好。</div>
      <div class="tk-foot"><button type="button" class="tk-btn" onclick="taskRetrySave()">再存一次</button></div>`);
    return;
  }
  document.getElementById('stu-score').textContent=u.score;
  taskClear();
  const removable=T.quiz.filter((q,i)=>T.ans[i].ok&&nbBefore.has(q.w.id)&&!forgot.has(q.w.id)).map(q=>q.w);
  T.removable=[...new Map(removable.map(w=>[w.id,w])).values()];
  taskResult({total,okN,gain,forgot});
  if(T.kind!=='overdue') showAchievementToast(checkAchievements(u));
}
window.taskRetrySave=function(){ taskFinish(); };
function taskResult(r){
  const u=CU_DATA, od=T.kind==='overdue', st=streakDays(u);
  const again=T.words.filter(w=>r.forgot.has(w.id));
  const next=(CU.classes||[]).filter(c=>c!==T.cid).map(classTask).find(t=>t&&(t.state==='todo'||t.state==='quiz'));
  const mine=classTask(T.cid);
  let primary, secondary='';
  if(!od&&next){ primary=`<button type="button" class="tk-btn" onclick="taskGo('daily','${next.cid}')">接著做 ${esc(next.label)} 的任務</button>`; secondary='<button type="button" class="tk-btn text" onclick="taskHome()">今天先到這裡</button>'; }
  else if(mine&&mine.overdue>0){ primary=`<button type="button" class="tk-btn" onclick="taskGo('overdue','${T.cid}')">接著補複習（${Math.min(mine.overdue,mine.cap)} 個字）</button>`; secondary='<button type="button" class="tk-btn text" onclick="taskHome()">今天先到這裡</button>'; }
  else primary='<button type="button" class="tk-btn" onclick="taskHome()">回到今日</button>';
  taskRender(`<div class="tk-done">${IC.okBig}</div>
    <h1 class="tk-h1" style="margin-top:18px;text-align:center">${od?'這批複習補完了':'今天的任務完成了'}</h1>
    <div class="tk-p" style="text-align:center;margin-top:6px">${od?'已經照你的作答重新排好複習時間':st>1?'連續第 '+st+' 天':'明天再來，就開始累積連續天數'}</div>
    <div class="trio" style="margin-top:24px;margin-bottom:0;text-align:center">
      <div><div class="k">第一次就答對</div><div class="v num">${r.okN}<small> / ${r.total}</small></div></div>
      <div><div class="k">訂正後</div><div class="v num">${r.total}<small> / ${r.total}</small></div></div>
      <div><div class="k">這次積分</div><div class="v num" style="color:var(--brand-d)">+${r.gain}</div></div>
    </div>
    <div class="tk-note">積分只算第一次作答，訂正不重複加分${T.bonus?.length?'・完成「'+esc(T.bonus.join('、'))+'」多 '+T.bonus.length*50+' 分':''}</div>
    <div class="panel" style="margin-top:18px;margin-bottom:0"><div style="font-size:15px;font-weight:700">明天會複習的字</div>
      ${again.length?`<div class="tk-chips">${again.map(w=>`<span>${esc(w.en)}</span>`).join('')}</div>`:'<div style="margin-top:6px;font-size:13px;color:var(--muted)">沒有。這次的字都記住了，會照間隔慢慢拉長複習。</div>'}</div>
    ${T.removable.length?`<div class="panel" style="margin-top:12px;margin-bottom:0;display:flex;align-items:center;gap:12px"><div style="flex:1;font-size:13px;line-height:1.5">複習本裡有 ${T.removable.length} 個字這次答對了：${T.removable.map(w=>esc(w.en)).join('、')}</div><button type="button" class="btn btn-sm" id="tk-nb-rm" onclick="taskNbRemove()">移出複習本</button></div>`:''}
    <div class="tk-foot">${primary}${secondary}</div>`);
}
window.taskNbRemove=async function(){
  if(!T?.removable?.length) return;
  const nb=new Set(CU_DATA.notebook||[]); T.removable.forEach(w=>nb.delete(w.id));
  CU_DATA.notebook=[...nb]; T.removable=[];
  const b=document.getElementById('tk-nb-rm'); if(b){ b.disabled=true; b.textContent='已移出'; }
  await updateOne('users',CU.id,{notebook:[...nb]}).catch(()=>{});
};
window.taskHome=function(){ taskClose(); stuTab('home'); };
window.taskGo=function(kind,cid){ taskClose(); if(kind==='overdue') startOverdueReview(cid); else startDailyForClass(cid); };

window.__vmTest={ updateScore:(w,c)=>updateScore(w,c), dayShift, todayStr, finishBattle:()=>finishDailyTask(), curWord:()=>T?.cur?.q.w, setCourse:(id,d)=>setOne('courses',id,d), delCourse:id=>delOne('courses',id) };   // 給 test/auth.e2e.cjs 用
window.startDaily=function(){
  const today=todayStr(), u=CU_DATA, key=dpKey(today), cur=(u.daily_progress||{})[key];
  if(cur?.quizDone){ alert('今天的任務已經完成了，明天再來。'); return; }
  let words=getDailyWords();
  // 背完還沒測驗就離開：用當時存下來的那批字接著測驗
  if(cur?.studyDone&&cur.doneIds?.length){ const saved=cur.doneIds.map(id=>AW.find(w=>w.id===id)).filter(Boolean); if(saved.length) words=saved; }
  if(!words.length){ alert('今天沒有新的單字。'); return; }
  taskStart({kind:'daily',key,words,studyDone:!!cur?.studyDone,forgot:cur?.forgotIds});
};

// 打怪：自由練習。不算每日任務、不加積分，只記錄各字的答對率。
window.startBattlePractice=function(){
  const cid=document.getElementById('battle-course')?.value;
  let ws=AW.filter(w=>w.cid===cid);
  if(ws.length<4){ alert('這個課程的單字不到 4 個，沒辦法打怪。'); return; }
  ws=shuffle([...ws]).slice(0,15);
  dailyMode=false; makeupDate=null; window._overdueReviewMode=false; battleMode=true;
  SW=ws; dailyQI=0; dailyQS=0; dailyQC=0; wrongWords=[]; dailyCorrectIds=[]; dailyRetryCount=0;
  stuTab('study');
  startBattleMode(ws,ws.length);
  document.getElementById('stu-sub-title').textContent='打怪';
};
async function finishDailyTask(){   // 打怪通關
  battleMode=false;
  const n=(window._battleAllWords||[]).length;
  try{ await updateOne('users',CU.id,{quiz_stats:CU_DATA.quiz_stats||{}}); }catch(e){}
  document.getElementById('t-study').innerHTML=`<div style="text-align:center;padding:40px 8px">
    <div class="tk-done" style="margin:0 auto">${IC.okBig}</div>
    <h2 style="margin:18px 0 6px">全部打倒了</h2>
    <div class="text-muted" style="font-size:14px">${n} 個字全部答對${battleGameOverCount?'，中途被打倒 '+battleGameOverCount+' 次':''}。打怪是純練習，不加積分。</div>
    <button class="btn btn-p" style="width:100%;margin-top:24px;padding:14px;font-size:16px" onclick="startBattlePractice()">再打一場</button>
    <button class="btn" style="width:100%;margin-top:8px;border:none;color:var(--brand)" onclick="stuTab('practice')">回到練習</button></div>`;
}

// ── spelling hint helper ──────────────────────────────────────
// Returns hint HTML for fill-in-the-blank questions (null if no hint needed)
function getSpellingHint(word, pos){
  const len=word.length;
  if(len<=7) return null; // no hint for short words
  let revealed, blanks;
  if(len>=11){
    // show first 3 + last 2
    const prefix=word.slice(0,3);
    const suffix=word.slice(-2);
    const midLen=len-5;
    blanks=midLen>0?'_ '.repeat(midLen).trim():'';
    revealed=midLen>0?`${prefix} ${blanks} ${suffix}`:`${prefix} ${suffix}`;
  } else {
    // 8–10: show first 2 + last 1
    const prefix=word.slice(0,2);
    const suffix=word.slice(-1);
    const midLen=len-3;
    blanks=midLen>0?'_ '.repeat(midLen).trim():'';
    revealed=midLen>0?`${prefix} ${blanks} ${suffix}`:`${prefix} ${suffix}`;
  }
  const posTag=pos?`<span style="background:var(--brand-l);color:var(--brand-d);padding:1px 7px;border-radius:4px;font-size:11px;font-weight:600">${pos}</span>`:'';
  return `<div style="margin-bottom:10px;padding:8px 12px;background:var(--bg);border-radius:8px;border:1px solid var(--border);display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <span style="font-size:11px;color:var(--muted)">提示</span>
    <span style="font-size:16px;font-family:monospace;letter-spacing:4px;font-weight:700;color:var(--brand)">${revealed}</span>
    <span style="font-size:11px;color:var(--muted)">${len} 個字母</span>
    ${posTag}
  </div>`;
}

// 選擇題答完：除了紅綠色，再用文字講清楚對或錯（色弱的學生只靠顏色分不出來）
function mcVerdict(optsId,correct,answer){
  const box=document.getElementById(optsId); if(!box) return;
  const v=document.createElement('div');
  v.style.cssText='margin-top:10px;font-size:14px;font-weight:600;color:'+(correct?'var(--success)':'var(--danger)');
  v.innerHTML=correct?'✓ 答對了！':'✗ 答錯了，正確答案是：<strong>'+esc(answer||'')+'</strong>';
  box.appendChild(v);
}
function lastQuestionLabel(btnId,isLast){ const b=document.getElementById(btnId); if(b) b.textContent=isLast?'看結果 →':'下一題 →'; }
// ══════════════════════════════════════════════════════════════
// BATTLE MODE ENGINE
// ══════════════════════════════════════════════════════════════
function startBattleMode(words, totalCount){
  battleHP = BATTLE_MAX_HP;
  battleGameOverCount = 0;
  battleStage = 0;
  battleTotalStages = Math.ceil(words.length / BATTLE_PER_STAGE);
  // split words into stages
  window._battleAllWords = words;
  window._battleTotalCount = totalCount;
  startBattleStage();
}

function startBattleStage(){
  const all = window._battleAllWords;
  const start = battleStage * BATTLE_PER_STAGE;
  battleStageWords = all.slice(start, start + BATTLE_PER_STAGE);
  battleStageQI = 0;
  battleMonsterHP = battleStageWords.length;
  window._battleCombo = 0;
  window._battleStageCorrectIds = new Set(); // track correct answers within this stage
  window._battleStageWrongIds = new Set();   // track wrong-this-stage for notebook cleanup
  renderBattleUI();
}

function renderBattleUI(){
  const monster = getBattleMonster(battleStage);
  // ensure CSS is present
  if(!document.getElementById('bt-anim-style')){
    const st=document.createElement('style');st.id='bt-anim-style';
    st.textContent=`
      @keyframes bt-hit{0%{transform:translateX(0) scale(1)}25%{transform:translateX(6px) scale(1.06);filter:brightness(1.8)}50%{transform:translateX(-4px) scale(.96)}100%{transform:translateX(0) scale(1);filter:brightness(1)}}
      @keyframes bt-flash{0%,100%{opacity:1}25%,75%{opacity:.3}}
      @keyframes bt-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
      @keyframes bt-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
      @keyframes bt-boss-pulse{0%,100%{transform:scale(1);filter:drop-shadow(0 0 4px rgba(220,38,38,.4))}50%{transform:scale(1.05);filter:drop-shadow(0 0 16px #dc2626)}}
      @keyframes bt-enter{0%{transform:translateX(60px) scale(.4);opacity:0}100%{transform:translateX(0) scale(1);opacity:1}}
      @keyframes bt-die{0%{transform:scale(1) rotate(0);opacity:1;filter:brightness(1)}30%{filter:brightness(3)}100%{transform:scale(.2) rotate(30deg) translateY(40px);opacity:0}}
      @keyframes bt-knockback{0%{transform:translate(0,0) scale(1)}15%{transform:translate(22px,-6px) scale(1.04) rotate(6deg)}35%{transform:translate(-8px,2px) scale(.95) rotate(-3deg)}60%{transform:translate(5px,0) scale(1.01) rotate(1deg)}100%{transform:translate(0,0) scale(1) rotate(0)}}
      @keyframes bt-damage-flash{0%{filter:none}15%{filter:brightness(0.3) sepia(1) hue-rotate(-30deg) saturate(6)}30%{filter:brightness(3) saturate(0)}45%{filter:brightness(0.3) sepia(1) hue-rotate(-30deg) saturate(6)}60%{filter:brightness(2.5) saturate(0)}100%{filter:none}}
      @keyframes bt-impact{0%{transform:translate(-50%,-50%) scale(.2);opacity:0}25%{transform:translate(-50%,-50%) scale(1.3);opacity:1}100%{transform:translate(-50%,-50%) scale(1.8);opacity:0}}
      @keyframes bt-scene-flash{0%{opacity:0}20%{opacity:.45}100%{opacity:0}}
      .bt-knockback{animation:bt-knockback .5s ease-out}
      .bt-damage-flash{animation:bt-damage-flash .5s ease-out}
      .bt-impact{position:absolute;top:48%;left:50%;font-size:56px;z-index:6;pointer-events:none;animation:bt-impact .5s ease-out forwards;filter:drop-shadow(0 0 8px #fbbf24)}
      .bt-scene-flash-overlay{position:absolute;inset:0;background:radial-gradient(circle at 70% 35%,rgba(255,80,80,.7),transparent 60%);z-index:5;pointer-events:none;animation:bt-scene-flash .5s ease-out forwards}
      /* stronger Pokémon-style hit: knockback + recoil */
      @keyframes bt-knockback{0%{transform:translate(0,0) scale(1)}15%{transform:translate(22px,-6px) scale(1.04) rotate(6deg)}35%{transform:translate(-8px,2px) scale(.95) rotate(-3deg)}60%{transform:translate(5px,0) scale(1.01) rotate(1deg)}100%{transform:translate(0,0) scale(1) rotate(0)}}
      /* flash to solid red/white like classic RPG damage */
      @keyframes bt-damage-flash{0%{filter:none}15%{filter:brightness(0.3) sepia(1) hue-rotate(-30deg) saturate(6)}30%{filter:brightness(3) saturate(0)}45%{filter:brightness(0.3) sepia(1) hue-rotate(-30deg) saturate(6)}60%{filter:brightness(2.5) saturate(0)}100%{filter:none}}
      /* impact burst on the monster */
      @keyframes bt-impact{0%{transform:translate(-50%,-50%) scale(.2);opacity:0}25%{transform:translate(-50%,-50%) scale(1.3);opacity:1}100%{transform:translate(-50%,-50%) scale(1.8);opacity:0}}
      /* full-scene red flash overlay */
      @keyframes bt-scene-flash{0%{opacity:0}20%{opacity:.45}100%{opacity:0}}
      .bt-knockback{animation:bt-knockback .5s ease-out}
      .bt-damage-flash{animation:bt-damage-flash .5s ease-out}
      .bt-impact{position:absolute;top:50%;left:50%;font-size:56px;z-index:6;pointer-events:none;animation:bt-impact .5s ease-out forwards;filter:drop-shadow(0 0 8px #fbbf24)}
      .bt-scene-flash-overlay{position:absolute;inset:0;background:radial-gradient(circle at 70% 35%,rgba(255,80,80,.7),transparent 60%);z-index:5;pointer-events:none;animation:bt-scene-flash .5s ease-out forwards}
      @keyframes bt-dmg{0%{transform:translate(-50%,0) scale(.6);opacity:0}30%{transform:translate(-50%,-20px) scale(1.2);opacity:1}100%{transform:translate(-50%,-54px) scale(1);opacity:0}}
      @keyframes bt-hp-pop{0%{transform:scale(1)}50%{transform:scale(1.4)}100%{transform:scale(1)}}
      @keyframes bt-combo-in{0%{transform:scale(0) rotate(-15deg);opacity:0}60%{transform:scale(1.25) rotate(5deg)}100%{transform:scale(1) rotate(0);opacity:1}}
      @keyframes bt-platform-in{0%{transform:scale(.3);opacity:0}100%{transform:scale(1);opacity:1}}
      @keyframes bt-cursor{0%,100%{opacity:1}50%{opacity:0}}
      .bt-hit{animation:bt-hit .4s ease-out}
      .bt-flash{animation:bt-flash .4s}
      .bt-shake{animation:bt-shake .4s}
      .bt-float{animation:bt-float 2.6s ease-in-out infinite}
      .bt-boss-anim{animation:bt-boss-pulse 1.8s ease-in-out infinite}
      .bt-enter{animation:bt-enter .45s cubic-bezier(.34,1.56,.64,1)}
      .bt-die{animation:bt-die .55s ease-in forwards}

      .bt-wrap{display:flex;flex-direction:column;gap:0;padding-bottom:0;max-width:560px;margin:0 auto}
      /* ===== battle scene (Pokémon-style) ===== */
      .bt-scene{position:relative;width:100%;aspect-ratio:16/10;max-height:320px;border-radius:14px 14px 0 0;overflow:hidden;
        background:linear-gradient(180deg,#aee9ff 0%,#cdf3e0 45%,#bfe89a 75%,#a3d96f 100%)}
      .bt-scene.boss{background:linear-gradient(180deg,#3b2f63 0%,#5b3a8a 45%,#7a2e4e 78%,#6b1f3a 100%)}
      /* decorative clouds */
      .bt-cloud{position:absolute;background:rgba(255,255,255,.7);border-radius:50%;filter:blur(2px)}
      .bt-scene.boss .bt-cloud{background:rgba(120,90,160,.4)}
      /* enemy platform top-right */
      .bt-platform{position:absolute;border-radius:50%;background:radial-gradient(ellipse at center,#8fd36a 0%,#6fb84a 60%,#5a9e3c 100%);box-shadow:0 8px 14px rgba(0,0,0,.12);animation:bt-platform-in .4s ease-out}
      .bt-scene.boss .bt-platform{background:radial-gradient(ellipse at center,#7a4a9a 0%,#5b3478 60%,#42255a 100%)}
      .bt-platform-enemy{top:30%;right:6%;width:46%;height:15%}
      /* enemy monster sprite */
      .bt-enemy-spot{position:absolute;top:6%;right:14%;width:34%;display:flex;flex-direction:column;align-items:center;z-index:3}
      .bt-monster-main{width:100%;max-width:150px;height:auto;object-fit:contain;image-rendering:auto;display:block;margin:0 auto;filter:drop-shadow(0 6px 6px rgba(0,0,0,.25))}
      div.bt-monster-main{font-size:74px;line-height:1;text-align:center}
      /* ===== enemy nameplate (top-left, like Pokémon) ===== */
      .bt-nameplate{position:absolute;top:7%;left:4%;z-index:4;background:#f7f7ef;border:3px solid #3a3a3a;border-radius:6px 16px 6px 6px;padding:6px 14px 7px 10px;min-width:160px;box-shadow:2px 2px 0 rgba(0,0,0,.25)}
      .bt-np-row1{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .bt-np-name{font-weight:800;font-size:14px;color:#2a2a2a;letter-spacing:.5px}
      .bt-np-lv{font-size:12px;font-weight:700;color:#2a2a2a}
      .bt-np-hprow{display:flex;align-items:center;gap:5px;margin-top:3px}
      .bt-np-hplabel{font-size:9px;font-weight:900;color:#d9a300;font-style:italic}
      .bt-np-hptrack{flex:1;height:7px;background:#5a5a5a;border-radius:4px;overflow:hidden;border:1px solid #3a3a3a}
      .bt-np-hpfill{height:100%;width:100%;background:linear-gradient(180deg,#7dE37d,#36c436);transition:width .5s ease,background .3s}
      .bt-np-hpfill.mid{background:linear-gradient(180deg,#ffd95e,#f5b400)}
      .bt-np-hpfill.low{background:linear-gradient(180deg,#ff7a7a,#e23434)}
      .bt-np-count{font-size:10px;color:#555;text-align:right;margin-top:1px;font-weight:700}
      /* wave pips inside nameplate */
      .bt-wave{display:flex;gap:3px;margin-top:3px}
      .bt-wave-pip{width:8px;height:8px;border-radius:2px;background:#cfcfcf;border:1px solid #999}
      .bt-wave-pip.alive{background:#f59e0b;border-color:#b45309}
      .bt-wave-pip.current{background:#fbbf24;box-shadow:0 0 5px #fbbf24}
      /* damage number over enemy */
      .bt-dmg-num{position:absolute;top:18%;left:50%;font-size:30px;font-weight:900;color:#fff;text-shadow:0 0 8px #f59e0b,0 2px 4px rgba(0,0,0,.6);z-index:6;pointer-events:none;animation:bt-dmg .8s ease-out forwards}
      /* combo badge */
      .bt-combo{position:absolute;top:4%;right:calc(4% + 38px);z-index:6;background:linear-gradient(135deg,#f59e0b,#dc2626);color:#fff;font-weight:900;font-size:13px;padding:4px 11px;border-radius:20px;box-shadow:0 2px 8px rgba(0,0,0,.3);animation:bt-combo-in .4s ease-out;transform-origin:center}
      /* HP hearts (player lives) bottom-left of scene */
      .bt-lives{position:absolute;bottom:4%;left:4%;z-index:4;font-size:18px;letter-spacing:2px;background:rgba(0,0,0,.25);padding:3px 10px;border-radius:14px}
      .bt-exit-btn{position:absolute;top:4%;right:4%;z-index:7;background:rgba(0,0,0,.35);border:none;color:#fff;font-size:15px;cursor:pointer;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;line-height:1}
      .bt-exit-btn:hover{background:rgba(0,0,0,.55)}
      /* ===== dialog / question box (bottom) ===== */
      .bt-dialog{background:#f7f7ef;border:3px solid #3a3a3a;border-top:none;border-radius:0 0 14px 14px;padding:14px 16px 12px;min-height:64px}
      .bt-dialog .dq-label{font-size:13px;color:#555;margin-bottom:6px;font-weight:600}
      .bt-dialog .dq-word{font-size:22px;font-weight:800;line-height:1.25;color:#222}
      .bt-dialog .dq-pos{font-size:13px;color:#777;margin-top:2px}
      .bt-typed-cursor{display:inline-block;width:8px;animation:bt-cursor .8s steps(1) infinite}
      .bt-feedback{font-size:14px;text-align:center;min-height:22px;font-weight:700;margin:8px 0}
      .bt-options-wrap{margin-top:10px}
      @media (max-width:480px){ .bt-enemy-spot{right:5%;width:28%} .bt-platform-enemy{right:0;width:40%;top:32%} }
      @media (max-width:380px){
        div.bt-monster-main{font-size:58px}
        .bt-np-name{font-size:13px}
        .bt-nameplate{min-width:140px;padding:5px 10px 6px 8px}
        .bt-dialog .dq-word{font-size:19px}
      }
    `
    document.head.appendChild(st);
  }
  const totalStages = battleTotalStages;
  const stageLabel = `第 ${battleStage+1} / ${totalStages} 關`;
  const hpHearts = '❤️'.repeat(battleHP) + '🖤'.repeat(BATTLE_MAX_HP - battleHP);
  const isBoss = !!monster.isBoss;
  const totalMonsters = battleStageWords.length;
  const wavePips = Array.from({length: totalMonsters}, (_,i)=>{
    const defeated = totalMonsters - battleMonsterHP;
    let cls='bt-wave-pip';
    if(i < defeated) cls+='';
    else if(i === defeated) cls+=' current alive';
    else cls+=' alive';
    return `<div class="${cls}"></div>`;
  }).join('');
  const mhpPct = Math.round(battleMonsterHP/totalMonsters*100);
  const lv = isBoss ? 50 : (battleStage+1)*3 + 5; // flavour level number
  window._battleCombo = window._battleCombo || 0;

  const studyTab = document.getElementById('t-study');
  studyTab.innerHTML = `
    <div class="bt-wrap">
      <div class="bt-scene${isBoss?' boss':''}" id="bt-arena">
        <button class="bt-exit-btn" onclick="battleExit()" title="離開">✕</button>
        <!-- clouds -->
        <div class="bt-cloud" style="top:10%;left:12%;width:60px;height:22px"></div>
        <div class="bt-cloud" style="top:18%;left:40%;width:46px;height:16px"></div>
        <!-- enemy nameplate (top-left) -->
        <div class="bt-nameplate">
          <div class="bt-np-row1">
            <span class="bt-np-name">${monster.name}</span>
            <span class="bt-np-lv">Lv${lv}</span>
          </div>
          <div class="bt-np-hprow">
            <span class="bt-np-hplabel">HP</span>
            <div class="bt-np-hptrack"><div class="bt-np-hpfill" id="bt-mhp-fill" style="width:${mhpPct}%"></div></div>
          </div>
          <div class="bt-np-count" id="bt-mhp-text">${battleMonsterHP} / ${totalMonsters}</div>
          <div class="bt-wave">${wavePips}</div>
        </div>
        <!-- enemy platform + monster (top-right) -->
        <div class="bt-platform bt-platform-enemy"></div>
        <div class="bt-enemy-spot">
          ${monsterVisualHTML(monster, (isBoss?'bt-boss-anim':'bt-float')+' bt-enter')}
        </div>
        <!-- player lives -->
        <div class="bt-lives" id="bt-hp">${hpHearts}</div>
      </div>
      <div class="bt-dialog">
        <div class="dq-label" id="dq-label"></div>
        <div class="dq-word" id="dq-word"></div>
        <div class="dq-pos" id="dq-pos"></div>
        <div class="bt-options-wrap" id="dq-options"></div>
        <div id="bt-feedback" class="bt-feedback"></div>
        <button id="dq-next" class="btn btn-p" style="width:100%;display:none" onclick="battleNext()">下一題 →</button>
      </div>
    </div>`;
  showBattleQuestion();
}

window.battleExit = function(){
  if(!confirm('確定要離開打怪？'))return;
  battleMode=false;dailyMode=false;makeupDate=null;
  ensureStudyTab(true); stuTab('practice');
};

// Typewriter effect for the dialog label (Pokémon-style)
let _btTypeTimer=null;
function btTypewriter(el, text){
  if(!el) return;
  if(_btTypeTimer){ clearInterval(_btTypeTimer); _btTypeTimer=null; }
  el.textContent='';
  let i=0;
  _btTypeTimer=setInterval(()=>{
    el.textContent=text.slice(0,++i);
    if(i>=text.length){ clearInterval(_btTypeTimer); _btTypeTimer=null; }
  },28);
}

function showBattleQuestion(){
  const w = battleStageWords[battleStageQI];
  if(!w){ battleStageQI = 0; showBattleQuestion(); return; }
  document.getElementById('dq-next').style.display = 'none';
  document.getElementById('bt-feedback').textContent = '';
  document.getElementById('dq-options').innerHTML = '';

  const isFill = (battleStage * BATTLE_PER_STAGE + battleStageQI) % 2 === 1;
  if(isFill){
    btTypewriter(document.getElementById('dq-label'), '⚔️ 拼出正確的英文單字！');
    document.getElementById('dq-word').textContent = w.zh;
    const hint = getSpellingHint(w.en, w.pos);
    document.getElementById('dq-pos').textContent = hint ? '' : (w.pos ? '('+w.pos+')' : '');
    document.getElementById('dq-options').innerHTML = `${hint||''}<div style="margin-bottom:10px"><input id="dq-fill" type="text" placeholder="輸入英文單字..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" style="font-size:18px;padding:12px;border-radius:8px;border:2px solid var(--border);width:100%;background:var(--surface);color:var(--text)" onkeydown="if(event.key==='Enter')submitBattleFill()"/></div><button class="btn btn-p" style="width:100%" onclick="submitBattleFill()">⚔️ 攻擊！</button>`;
    setTimeout(()=>{
      const el=document.getElementById('dq-fill');
      if(el){el.focus();el.scrollIntoView({behavior:'smooth',block:'center'});}
    },80);
  } else {
    btTypewriter(document.getElementById('dq-label'), '⚔️ 選出正確的翻譯！');
    document.getElementById('dq-word').textContent = w.en;
    document.getElementById('dq-pos').textContent = w.pos || '';
    const others = shuffle(AW.filter(x=>x.id!==w.id)).slice(0,3);
    const opts = document.getElementById('dq-options');
    shuffle([w,...others]).forEach(c=>{
      const btn = document.createElement('button');
      btn.className = 'quiz-opt';
      btn.textContent = c.zh;
      btn.onclick = ()=>handleBattleAnswer(c.id===w.id, w.id, btn);
      opts.appendChild(btn);
    });
  }
}

window.submitBattleFill = function(){
  const input = document.getElementById('dq-fill');
  if(!input || input.disabled) return;
  const ans = input.value.trim().replace(/\s+/g,' ');
  if(!ans) return;
  const w = battleStageWords[battleStageQI];
  const correct = ans.toLowerCase() === w.en.toLowerCase().replace(/\s+/g,' ');
  input.disabled = true;
  handleBattleAnswer(correct, w.id, null, ans);
};

async function handleBattleAnswer(correct, wid, btn, userAns){
  const w = battleStageWords[battleStageQI];
  document.querySelectorAll('#dq-options button').forEach(b=>b.disabled=true);
  const correctSet = window._battleStageCorrectIds || (window._battleStageCorrectIds = new Set());
  const wrongSet = window._battleStageWrongIds || (window._battleStageWrongIds = new Set());

  if(correct){
    const isFirstInStage = !correctSet.has(wid);
    const isFirstOverall = !dailyCorrectIds.includes(wid);
    correctSet.add(wid);
    // Count score/Firebase only on first-overall-correct (avoid duplicates after game-over retry)
    if(isFirstOverall){
      dailyQC++; dailyQS += 10;
      dailyCorrectIds.push(wid);
    }
    // Monster HP drops on first-correct-in-stage (allows re-clearing after game over)
    if(isFirstInStage){
      battleMonsterHP--;
    }
    if(btn) btn.classList.add('correct');
    if(userAns){ const inp=document.getElementById('dq-fill'); if(inp){inp.style.borderColor='var(--success)';inp.style.background='var(--sl)';}}
    const fb = document.getElementById('bt-feedback');
    fb.style.color = 'var(--success)';

    const monster = getBattleMonster(battleStage);
    const totalMonsters = battleStageWords.length;
    const mainEl = document.getElementById('bt-monster-main');
    const arenaEl = document.getElementById('bt-arena');

    if(isFirstInStage){
      // combo
      window._battleCombo = (window._battleCombo||0) + 1;
      // STRONG hit reaction: knockback + damage-flash (red/white) on the monster
      if(mainEl){
        mainEl.classList.remove('bt-float','bt-boss-anim','bt-knockback','bt-damage-flash');
        // force reflow so re-adding the class restarts the animation
        void mainEl.offsetWidth;
        mainEl.classList.add('bt-knockback','bt-damage-flash');
        setTimeout(()=>{
          mainEl.classList.remove('bt-knockback','bt-damage-flash');
          if(battleMonsterHP>0) mainEl.classList.add(monster.isBoss?'bt-boss-anim':'bt-float');
        },520);
      }
      // impact burst (💥) centered on the monster
      const enemySpot=arenaEl?arenaEl.querySelector('.bt-enemy-spot'):null;
      if(enemySpot){
        const impact=document.createElement('div');
        impact.className='bt-impact';
        impact.textContent='💥';
        enemySpot.appendChild(impact);
        setTimeout(()=>impact.remove(),520);
      }
      // brief full-scene red flash
      if(arenaEl){
        const flash=document.createElement('div');
        flash.className='bt-scene-flash-overlay';
        arenaEl.appendChild(flash);
        setTimeout(()=>flash.remove(),520);
      }
      // floating damage number
      if(arenaEl){
        const dmg=document.createElement('div');
        dmg.className='bt-dmg-num';
        const combo=window._battleCombo;
        dmg.textContent = combo>=3 ? `-1 x${combo}🔥` : '-1';
        arenaEl.appendChild(dmg);
        setTimeout(()=>dmg.remove(),800);
        // combo badge
        if(combo>=2){
          let cb=arenaEl.querySelector('.bt-combo');
          if(cb)cb.remove();
          cb=document.createElement('div');cb.className='bt-combo';cb.textContent=`COMBO ${combo}`;
          arenaEl.appendChild(cb);
        }
      }
      // monster hp bar (Pokémon-style, colour shifts with remaining HP)
      const mhpFill=document.getElementById('bt-mhp-fill');
      const mhpText=document.getElementById('bt-mhp-text');
      const pct=Math.round(battleMonsterHP/totalMonsters*100);
      if(mhpFill){
        mhpFill.style.width=pct+'%';
        mhpFill.classList.remove('mid','low');
        if(pct<=25) mhpFill.classList.add('low');
        else if(pct<=55) mhpFill.classList.add('mid');
      }
      if(mhpText) mhpText.textContent=`${battleMonsterHP} / ${totalMonsters}`;
      // wave pips
      const pips=arenaEl?arenaEl.querySelectorAll('.bt-wave-pip'):[];
      const defeated=totalMonsters-battleMonsterHP;
      pips.forEach((pip,i)=>{
        pip.classList.remove('current');
        if(i<defeated){ pip.classList.remove('alive'); }
        else if(i===defeated){ pip.classList.add('current','alive'); }
      });
    }

    // Clean up notebook if this word was added during a wrong answer earlier
    if(wrongSet.has(wid)){
      try{ await removeFromNotebook(wid); }catch(e){}
      wrongSet.delete(wid);
    }
    if(isFirstOverall){
      recordBattleProgress(wid, true);
    }
    const combo=window._battleCombo||0;
    fb.textContent = isFirstInStage ? (combo>=3?`⚔️ 連擊 x${combo}！漂亮！`:'⚔️ 命中！') : '✓ 答對';

    const dqBar=document.getElementById('dq-bar');
    if(dqBar){
      const stageFrac = (battleStageWords.length - battleMonsterHP) / battleStageWords.length;
      dqBar.style.width = Math.round((battleStage + stageFrac) / battleTotalStages * 100) + '%';
    }

    if(battleMonsterHP <= 0){
      // monster death animation
      if(mainEl) mainEl.classList.add('bt-die');
      fb.textContent = monster.isBoss ? '🏆 BOSS 倒下！' : '🎉 全滅！前進下一關！';
      document.getElementById('dq-next').textContent = battleStage+1 >= battleTotalStages ? '🏆 完成任務！' : '➡️ 進入下一關';
      document.getElementById('dq-next').style.display = 'block';
    } else {
      document.getElementById('dq-next').textContent = '下一擊 →';
      document.getElementById('dq-next').style.display = 'block';
    }
  } else {
    // 答錯：玩家掉HP，但不跳過這個字（會留在佇列裡）
    battleHP--;
    wrongSet.add(wid);
    if(!wrongWords.includes(wid)) wrongWords.push(wid);
    window._dailyForgot = window._dailyForgot || new Set();
    window._dailyForgot.add(wid);
    window._battleCombo = 0; // reset combo on miss
    if(btn){ btn.classList.add('wrong'); document.querySelectorAll('.quiz-opt').forEach(b=>{if(b.textContent===w.zh&&!b.classList.contains('wrong'))b.classList.add('correct');}); }
    if(userAns){ const inp=document.getElementById('dq-fill'); if(inp){inp.style.borderColor='var(--danger)';inp.style.background='var(--dl)';}}
    // monster counter-attacks: shake the whole arena, remove combo badge
    const arenaEl=document.getElementById('bt-arena');
    if(arenaEl){ arenaEl.classList.add('bt-shake'); setTimeout(()=>arenaEl.classList.remove('bt-shake'),420); const cb=arenaEl.querySelector('.bt-combo'); if(cb)cb.remove(); }
    addToNotebook(wid).catch(()=>{});

    const fb = document.getElementById('bt-feedback');
    fb.style.color = 'var(--danger)';
    const hpHearts = '❤️'.repeat(battleHP) + '🖤'.repeat(BATTLE_MAX_HP - battleHP);
    {const hpEl=document.getElementById('bt-hp'); if(hpEl){ hpEl.textContent = hpHearts; hpEl.style.animation='bt-hp-pop .4s'; setTimeout(()=>{hpEl.style.animation='';},420); }}

    if(battleHP <= 0){
      fb.textContent = `💀 正確答案：${w.en}`;
      const nextBtn = document.getElementById('dq-next');
      nextBtn.textContent = '😵 HP 歸零！重新挑戰這關';
      nextBtn.style.display = 'block';
      nextBtn.style.background = 'var(--danger)';
      nextBtn.onclick = battleGameOver;
    } else {
      fb.innerHTML = `💔 答錯！正確答案：<strong>${w.en}</strong>，這個字稍後會再出現`;
      document.getElementById('dq-next').textContent = '繼續 →';
      document.getElementById('dq-next').style.display = 'block';
    }
  }
}

// Lightweight recorder for battle mode - only writes incremental progress
async function recordBattleProgress(wid, correct){
  const u = CU_DATA;
  const qs = u.quiz_stats || {};
  if(!qs[wid]) qs[wid] = {attempts:0, correct:0};
  qs[wid].attempts++;
  if(correct) qs[wid].correct++;
  u.quiz_stats = qs;   // 通關時一次寫回，不逐題寫入
}

window.battleNext = function(){
  if(battleHP <= 0){ battleGameOver(); return; }
  if(battleMonsterHP <= 0){
    // Boss victory ceremony
    const monster = getBattleMonster(battleStage);
    if(monster.isBoss && battleStage + 1 >= battleTotalStages){
      showBossVictory(); return;
    }
    battleStage++;
    if(battleStage >= battleTotalStages){ finishDailyTask(); return; }
    startBattleStage();
  } else {
    // Move to next unanswered word in this stage
    advanceBattleQI();
    showBattleQuestion();
  }
};

function advanceBattleQI(){
  // Find next word in stage that hasn't been answered correctly yet
  const total = battleStageWords.length;
  const correctSet = window._battleStageCorrectIds || new Set();
  for(let step = 1; step <= total; step++){
    const next = (battleStageQI + step) % total;
    const w = battleStageWords[next];
    if(w && !correctSet.has(w.id)){
      battleStageQI = next;
      return;
    }
  }
  // All correct (shouldn't reach here normally since monsterHP would be 0)
  battleStageQI = (battleStageQI + 1) % total;
}

function showBossVictory(){
  const studyTab = document.getElementById('t-study');
  studyTab.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:60vh;padding:24px 16px;text-align:center">
      <div style="font-size:80px;margin-bottom:12px;animation:bt-hit .6s ease-out">🏆</div>
      <h2 style="color:#f59e0b;margin-bottom:6px;font-size:24px">魔王倒下了！</h2>
      <div class="text-muted" style="font-size:13px;margin-bottom:20px">你拯救了世界！</div>
      <div style="background:linear-gradient(135deg,#fffbeb 0%,#fef3c7 100%);border:2px solid #f59e0b;border-radius:14px;padding:20px;margin-bottom:24px;width:100%;max-width:320px">
        <div style="font-size:14px;color:#92400e;line-height:1.6">⚔️ 全 ${battleTotalStages} 關通關<br>📚 共 ${window._battleAllWords?.length || 0} 字征服</div>
      </div>
      <button class="btn btn-p" style="width:100%;max-width:300px;font-size:16px;padding:14px" onclick="finishDailyTask()">看結果</button>
    </div>`;
}

async function battleGameOver(){
  battleGameOverCount++;
  window._battleCombo = 0;
  // Clean up: remove notebook entries added during this failed stage attempt
  const wrongSet = window._battleStageWrongIds || new Set();
  const correctSet = window._battleStageCorrectIds || new Set();
  // Words that were wrong AND never corrected this stage - keep in notebook (genuinely forgot)
  // Words that were wrong THEN corrected - already removed in handler
  // So here we just clear the tracking sets

  // Reset in-memory state
  battleHP = BATTLE_MAX_HP;
  // Note: don't reset dailyQC/dailyQS - they reflect across all stages.
  // Just clear the per-stage state.
  const all = window._battleAllWords;
  const start = battleStage * BATTLE_PER_STAGE;
  battleStageWords = shuffle(all.slice(start, start + BATTLE_PER_STAGE));
  battleStageQI = 0;
  battleMonsterHP = battleStageWords.length;
  window._battleStageCorrectIds = new Set();
  window._battleStageWrongIds = new Set();

  const monster = getBattleMonster(battleStage);
  const stageLabel = monster.isBoss ? '最終 BOSS 戰' : `第 ${battleStage+1} / ${battleTotalStages} 關`;
  const studyTab = document.getElementById('t-study');
  studyTab.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:60vh;padding:24px 16px;text-align:center">
      <div style="font-size:64px;margin-bottom:12px;animation:bt-shake .6s ease-in-out 3">💀</div>
      <h2 style="color:var(--danger);margin-bottom:6px;font-size:22px">HP 歸零！</h2>
      <div class="text-muted" style="font-size:13px;margin-bottom:20px">${stageLabel}</div>
      <div style="background:var(--dl);border-radius:14px;padding:18px 20px;margin-bottom:24px;width:100%;max-width:300px">
        <div style="display:flex;justify-content:center;margin-bottom:6px;max-width:96px;margin-left:auto;margin-right:auto">${monsterVisualHTML(monster,'bt-float')}</div>
        <div style="font-weight:700;color:var(--danger);font-size:15px">${monster.name} 嘲笑著你...</div>
      </div>
      <button class="btn btn-p" style="width:100%;max-width:300px;font-size:16px;padding:14px" onclick="restartBattleStage()">⚔️ 再戰一次</button>
      <button class="btn" style="width:100%;max-width:300px;font-size:12px;margin-top:4px;color:var(--muted);border:none" onclick="battleExit()">放棄並離開</button>
    </div>`;
}

window.restartBattleStage = function(){
  renderBattleUI();
};
// ══════════════════════════════════════════════════════════════

window.removeFromNotebookUI=async function(wid,btn){
  await removeFromNotebook(wid);
  const row=btn.closest('div[style*="display:flex"]');
  if(row){row.style.opacity='0.4';btn.textContent='已移出';btn.disabled=true;}
};
window.removeAllSuggested=async function(wids,btn){
  await Promise.all(wids.map(wid=>removeFromNotebook(wid)));
  btn.textContent='✓ 已全部移出';btn.disabled=true;btn.style.background='var(--sl)';btn.style.color='var(--success)';
  // try multiple selectors to find sibling remove buttons
  const container=btn.closest('[style*="background:var(--sl)"]')||btn.closest('[style*="background"]')||btn.parentElement;
  if(container) container.querySelectorAll('button').forEach(b=>{if(b!==btn&&!b.disabled){b.textContent='已移出';b.disabled=true;}});
};
window.clearAllNotebook=async function(btn){
  const nb=getNotebook();
  if(!nb.size){alert('複習本已是空的');return;}
  if(!confirm('確定要移出複習本的所有單字？')) return;
  btn.textContent='移出中...';btn.disabled=true;
  await Promise.all([...nb].map(wid=>removeFromNotebook(wid)));
  renderNotebook();
};
function loadQC(){
  const sel=document.getElementById('quiz-course');sel.innerHTML='';
  AC.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name;sel.appendChild(o);});
}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
window.startQuiz=function(){
  const cid=document.getElementById('quiz-course').value;
  const cnt=parseInt(document.getElementById('quiz-count').value);
  const mode=document.getElementById('quiz-mode').value;
  const pool=AW.filter(w=>w.cid===cid);
  if(pool.length<4){alert('該課程單字不足 4 個，無法出題');return;}
  QW=shuffle([...pool]).slice(0,Math.min(cnt,pool.length));
  QI=0;QS=0;QC=0;window._quizMode=mode;
  document.getElementById('quiz-setup').style.display='none';
  document.getElementById('quiz-game').style.display='block';
  document.getElementById('quiz-result').style.display='none';
  showQ();
};
function getQType(mode){if(mode==='mc')return 'mc';if(mode==='fill')return 'fill';return Math.random()<0.5?'mc':'fill';}
function showQ(){
  const w=QW[QI];const qtype=getQType(window._quizMode||'mc');QW[QI]._qtype=qtype;
  document.getElementById('q-progress').textContent=(QI+1)+'/'+QW.length;
  document.getElementById('q-score-tag').textContent='積分：'+QS;
  document.getElementById('q-next-btn').style.display='none';
  document.getElementById('q-options').innerHTML='';
  document.getElementById('q-question-label').textContent=qtype==='fill'?'請拼出正確的英文單字：':'以下哪個是正確翻譯？';
  if(qtype==='fill'){
    document.getElementById('q-word').textContent=w.zh;
    const hint=getSpellingHint(w.en,w.pos);
    document.getElementById('q-pos').textContent=hint?'':(w.pos?'('+w.pos+')':''); // pos shown in hint if hint exists
    document.getElementById('q-options').innerHTML=`${hint||''}
      <div style="margin-bottom:12px"><input id="fill-input" type="text" placeholder="輸入英文單字..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" style="font-size:18px;padding:12px 14px;border-radius:8px;border:2px solid var(--border);width:100%;background:var(--surface);color:var(--text)" onkeydown="if(event.key==='Enter')submitFill()"/></div>
      <button class="btn btn-p" style="width:100%" onclick="submitFill()">確認答案</button>
      <div id="fill-result" style="margin-top:10px;font-size:14px;display:none"></div>`;
    setTimeout(()=>{const el=document.getElementById('fill-input');if(el)el.focus();},100);
  } else {
    document.getElementById('q-word').textContent=w.en;
    document.getElementById('q-pos').textContent=w.pos||'';
    const others=shuffle(AW.filter(x=>x.id!==w.id)).slice(0,3);
    const opts=document.getElementById('q-options');
    shuffle([w,...others]).forEach(c=>{const btn=document.createElement('button');btn.className='quiz-opt';btn.textContent=c.zh;btn.onclick=()=>answerMC(btn,c.id===w.id,w.id);opts.appendChild(btn);});
  }
}
window.submitFill=function(){
  const input=document.getElementById('fill-input');if(!input||input.disabled)return;
  const ans=input.value.trim();if(!ans)return;
  const w=QW[QI];const correct=ans.toLowerCase()===w.en.toLowerCase();
  if(QW[QI]) QW[QI]._correct=correct; // track for notebook suggestion
  input.disabled=true;document.querySelectorAll('#q-options button').forEach(b=>b.disabled=true);
  const res=document.getElementById('fill-result');res.style.display='block';
  if(correct){input.style.borderColor='var(--success)';input.style.background='var(--sl)';res.style.color='var(--success)';res.innerHTML='✓ 正確！';updateScore(w.id,true);}
  else{input.style.borderColor='var(--danger)';input.style.background='var(--dl)';res.style.color='var(--danger)';res.innerHTML='✗ 答錯了，正確答案是：<strong>'+esc(w.en)+'</strong>';updateScore(w.id,false);}
  lastQuestionLabel('q-next-btn',QI>=QW.length-1);
  document.getElementById('q-next-btn').style.display='block';
};
async function updateScore(wid,correct=true){
  const u=CU_DATA;const qs={...(u.quiz_stats||{})};
  if(!qs[wid])qs[wid]={attempts:0,correct:0};
  qs[wid].attempts++;if(correct)qs[wid].correct++;
  u.quiz_stats=qs;
  if(!correct){
    // auto-add to notebook if not already
    await addToNotebook(wid);
  }
  if(correct){
    // 自由測驗：不把字標成「已學會」（那會讓每日新字的進度往後跳），積分一天最多 FREE_QUIZ_DAILY_CAP 分
    QC++;
    const today=todayStr(), pr=u.practice?.d===today?u.practice:{d:today,pts:0};
    const add=pr.pts<FREE_QUIZ_DAILY_CAP?10:0;
    const patch={quiz_stats:qs};
    if(add){QS+=add;u.score=(u.score||0)+add;u.practice={d:today,pts:pr.pts+add};patch.score=u.score;patch.practice=u.practice;}
    await updateOne('users',CU.id,patch);document.getElementById('stu-score').textContent=u.score||0;
  }
  else{await updateOne('users',CU.id,{quiz_stats:qs});}
}
async function answerMC(btn,correct,wid){
  document.querySelectorAll('.quiz-opt').forEach(b=>b.onclick=null);
  if(QW[QI]) QW[QI]._correct=correct; // track for notebook suggestion
  const cz=AW.find(w=>w.id===wid)?.zh;
  if(correct){btn.classList.add('correct');}
  else{btn.classList.add('wrong');document.querySelectorAll('.quiz-opt').forEach(b=>{if(b.textContent===cz)b.classList.add('correct');});}
  mcVerdict('q-options',correct,cz);
  lastQuestionLabel('q-next-btn',QI>=QW.length-1);
  await updateScore(wid,correct);          // 分數存好才給下一題，避免連點時兩筆寫入互相蓋掉
  document.getElementById('q-next-btn').style.display='block';
}
window.nextQuestion=function(){QI++;if(QI>=QW.length){showResult();return;}showQ();};
function showResult(){
  document.getElementById('quiz-game').style.display='none';document.getElementById('quiz-result').style.display='block';
  const pct=Math.round(QC/QW.length*100);
  document.getElementById('r-correct').textContent=QC+'/'+QW.length;
  document.getElementById('r-pct').textContent=pct+'%';
  document.getElementById('r-pts').textContent='+'+QS;
  document.getElementById('r-emoji').textContent=pct>=80?'🎉':pct>=50?'👍':'📖';
  document.getElementById('r-title').textContent=pct>=80?'太棒了！':pct>=50?'不錯喔！':'繼續努力！';
  document.getElementById('r-subtitle').textContent='正確率 '+pct+'%，共獲得 '+QS+' 積分';
  // if notebook quiz, show removable suggestions
  if(window._quizSource==='notebook'){
    const nb=getNotebook();
    const allWords=[];
    Object.values(CLASS_DATA_CACHE).forEach(cd=>{cd.AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push(w);});});
    AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push(w);});
    // find notebook words that were answered correctly in this quiz
    const correctInQuiz=QW.filter((_,i)=>QW[i]._correct).map(w=>w.id).filter(wid=>nb.has(wid));
    if(correctInQuiz.length){
      const container=document.getElementById('quiz-result');
      const suggestDiv=document.createElement('div');
      suggestDiv.style.cssText='margin-top:12px;text-align:left';
      const removableWords=correctInQuiz.map(wid=>allWords.find(w=>w.id===wid)).filter(Boolean);
      suggestDiv.innerHTML=`<div style="background:var(--sl);border-radius:8px;padding:14px">
        <div class="bold text-sm mb8" style="color:var(--success)">🎉 這些複習本單字你答對了！</div>
        ${removableWords.map(w=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:5px 8px;background:#fff;border-radius:6px;margin-bottom:5px">
          <span class="bold text-sm en-syllable" data-word="${w.en.replace(/"/g,'&quot;')}">${w.en}</span><span class="text-muted text-sm">${w.zh}</span>
          <button class="btn btn-sm" onclick="removeFromNotebookUI('${w.id}',this)" style="color:var(--success);border-color:var(--success);font-size:12px">移出</button>
        </div>`).join('')}
        <button class="btn mt8" style="width:100%;font-size:13px" onclick="removeAllSuggested(${JSON.stringify(correctInQuiz)},this)">全部移出複習本</button>
      </div>`;
      container.appendChild(suggestDiv);
      colorSyllableSpans(suggestDiv);
    }
    window._quizSource=null;
  }
}
window.resetQuiz=function(){document.getElementById('quiz-setup').style.display='block';document.getElementById('quiz-game').style.display='none';document.getElementById('quiz-result').style.display='none';};

// ── rank ──────────────────────────────────────────────────────
let rankMode = 'class'; // 'class' | 'school'
let rankRenderVersion = 0;
function setRankMode(mode) {
  rankMode=mode;
  document.querySelectorAll('.rank-mode-btn').forEach(b=>{
    const active=b.dataset.rankMode===mode;
    b.classList.toggle('active',active);
    b.setAttribute('aria-pressed', String(active));
  });
}
async function renderRank(){
  const list=document.getElementById('rank-list');
  const student=CU, mode=rankMode, version=++rankRenderVersion;
  const stillHere=()=>CU===student && _stuTab==='rank' && version===rankRenderVersion;
  document.getElementById('rank-scope').textContent = mode==='school'
    ? '只顯示前 '+SCHOOL_RANK_LIMIT+' 名' : '';
  list.innerHTML='<div class="loading">載入中...</div>';
  let allUsers;
  try { allUsers=await getRankDocs(mode,student); }
  catch(e) { if(stillHere()) list.textContent='暫時無法讀取排名，請再點一次排名分頁。'; return; }
  if(!stillHere()) return;
  list.innerHTML='';
  if(!allUsers.length){list.innerHTML='<p class="text-muted text-sm" style="padding:8px">暫無排名資料</p>';return;}
  allUsers.forEach((u,i)=>{
    const isMe=u.id===CU.id;const medal=i===0?'🥇':i===1?'🥈':i===2?'🥉':'';
    const row=document.createElement('div');row.className='rank-row';
    row.innerHTML=`<div style="width:28px;text-align:center;font-size:15px">${medal||'<span style="font-size:13px;color:var(--muted)">#'+(i+1)+'</span>'}</div><div class="avatar" style="${isMe?'background:var(--brand);color:#fff':''}">${esc((u.name||u.id)[0])}</div><div style="flex:1"><div class="bold text-sm">${esc(u.name||u.id)}${isMe?' <span style="color:var(--brand)">(我)</span>':''}</div><div class="text-muted" style="font-size:12px">已學 ${Number(u.learned)||0} 個・完成 ${Number(u.done)||0} 課</div></div><div class="bold" style="color:var(--brand);font-size:16px">${Number(u.score)||0} 分</div>`;
    list.appendChild(row);
  });
  if(mode==='school' && !allUsers.some(u=>u.id===student.id)){
    const scope=document.getElementById('rank-scope');
    scope.textContent='只顯示前 '+SCHOOL_RANK_LIMIT+' 名。你的名次請見班級排名。';
    const cachedClass=rankReads.get(rankKey('class',student));
    if(cachedClass && Date.now()-cachedClass.at<60000){
      const classmates=await cachedClass.promise.catch(()=>[]);
      if(stillHere()){
        const pos=classmates.findIndex(u=>u.id===student.id);
        if(pos>=0) scope.textContent='只顯示前 '+SCHOOL_RANK_LIMIT+' 名。你的班級排名：第 '+(pos+1)+' 名。';
      }
    }
  }
}
window.switchRankMode=function(mode){
  if(_stuTab!=='rank' || !['class','school'].includes(mode)) return;
  setRankMode(mode);
  renderRank();
};

// ── achievements ──────────────────────────────────────────────
const ACHIEVEMENTS=[
  {id:'first_day',icon:'🌱',name:'第一步',desc:'完成第一次每日任務',check:u=>Object.values(u.daily_progress||{}).some(d=>d.quizDone)},
  {id:'three_days',icon:'🔥',name:'三天連續',desc:'連續 3 天完成每日任務',check:u=>checkStreak(u,3)},
  {id:'seven_days',icon:'💪',name:'一週達人',desc:'連續 7 天完成每日任務',check:u=>checkStreak(u,7)},
  {id:'thirty_days',icon:'🏆',name:'月度冠軍',desc:'連續 30 天完成每日任務',check:u=>checkStreak(u,30)},
  {id:'first_course',icon:'📚',name:'課程達成',desc:'完成第一個課程所有單字',check:u=>(u.completed_courses||[]).length>=1},
  {id:'all_courses',icon:'🎓',name:'全科達人',desc:'完成所有課程',check:u=>AC.length>0&&(u.completed_courses||[]).length>=AC.length},
  {id:'words_50',icon:'⭐',name:'初學者',desc:'學習 50 個單字',check:u=>Object.keys(u.known||{}).length>=50},
  {id:'words_200',icon:'🌟',name:'進階學習者',desc:'學習 200 個單字',check:u=>Object.keys(u.known||{}).length>=200},
  {id:'words_500',icon:'💎',name:'單字達人',desc:'學習 500 個單字',check:u=>Object.keys(u.known||{}).length>=500},
  {id:'perfect_quiz',icon:'🎯',name:'完美測驗',desc:'每日測驗全部答對',check:u=>Object.values(u.daily_progress||{}).some(d=>d.quizDone&&d.finalPct===100)},
  {id:'first_try',icon:'🏹',name:'一次過關',desc:'每日測驗一次通過',check:u=>Object.values(u.daily_progress||{}).some(d=>d.quizDone&&(d.retries||0)===0&&(d.finalPct||0)>=90)},
  {id:'score_100',icon:'💰',name:'百分達人',desc:'累積 100 分',check:u=>(u.score||0)>=100},
  {id:'score_500',icon:'🤑',name:'積分高手',desc:'累積 500 分',check:u=>(u.score||0)>=500},
];
function checkStreak(u,days){ return streakDays(u)>=days; }
function checkAchievements(u){
  const earned=new Set(u.achievements||[]);const newBadges=[];
  ACHIEVEMENTS.forEach(a=>{if(!earned.has(a.id)&&a.check(u)){earned.add(a.id);newBadges.push(a);}});
  if(newBadges.length){u.achievements=[...earned];updateOne('users',CU.id,{achievements:u.achievements});}
  return newBadges;
}
function showAchievementToast(badges){
  if(!badges.length)return;
  badges.forEach((b,i)=>{
    setTimeout(()=>{
      const toast=document.createElement('div');
      toast.style.cssText='position:fixed;top:16px;left:50%;transform:translateX(-50%);background:var(--warn);color:#fff;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;z-index:9999;box-shadow:0 4px 16px rgba(0,0,0,0.2);animation:fadeInDown 0.3s ease';
      toast.innerHTML=`🏅 解鎖成就：${b.icon} ${b.name}`;
      document.body.appendChild(toast);
      setTimeout(()=>{toast.style.opacity='0';toast.style.transition='opacity 0.5s';setTimeout(()=>toast.remove(),500);},2500);
    },i*600);
  });
}
function getEarnedAchievements(u){const earned=new Set(u.achievements||[]);return ACHIEVEMENTS.map(a=>({...a,done:earned.has(a.id)||a.check(u)}));}
function renderBadges(){
  const list=document.getElementById('badges-list');const u=CU_DATA;
  const all=getEarnedAchievements(u);const earned=all.filter(a=>a.done).length;
  list.innerHTML=`<div class="bold text-sm mb12">${earned} / ${all.length} 個成就已解鎖</div><div class="progress-bar mb12"><div class="progress-fill" style="width:${Math.round(earned/all.length*100)}%"></div></div>`;
  all.forEach(a=>{const row=document.createElement('div');row.style.cssText=`display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border);opacity:${a.done?1:0.4}`;row.innerHTML=`<div style="font-size:28px;width:36px;text-align:center">${a.icon}</div><div style="flex:1"><div class="bold text-sm">${a.name}${a.done?' <span style="color:var(--success)">✓</span>':''}</div><div class="text-muted" style="font-size:12px">${a.desc}</div></div>`;list.appendChild(row);});
}

// ── image ─────────────────────────────────────────────────────
const imgCache={};
async function fetchWordImage(word){
  const key=word.toLowerCase().split(' ')[0];
  if(imgCache[key]!==undefined)return imgCache[key];
  try{
    const r=await fetch('https://api.unsplash.com/search/photos?query='+encodeURIComponent(key)+'&per_page=1&orientation=landscape&client_id=QPyCknJ_Ep1CbPzqxYIz7Z6pLITJfD4RsZIgL_2GDA0');
    const d=await r.json();const url=d.results?.[0]?.urls?.small||'';imgCache[key]=url;return url;
  }catch{imgCache[key]='';return '';}
}

// ── ADMIN ─────────────────────────────────────────────────────
// 管理端導覽：上面四個主分頁，「教材」「設定」底下再分小頁。班級由最上方的選單決定。
const ADMIN_NAV = {
  today:    { tabs: [['today', '今日']] },
  students: { tabs: [['students', '學生']] },
  content:  { tabs: [['courses', '課程'], ['words', '單字'], ['import', '匯入單字'], ['grammar', '文法題庫']] },
  manage:   { tabs: [['settings', '每日任務'], ['classes', '班級'], ['accounts', '帳號']] },
};
const ADMIN_SECTIONS = ['today','accounts','classes','words','import','courses','students','settings','grammar'];
let ADMIN_TAB = 'today';
function adminGroupOf(t) { return Object.keys(ADMIN_NAV).find(g => ADMIN_NAV[g].tabs.some(([k]) => k === t)) || 'today'; }
function adminTabsOf(g) { return ADMIN_NAV[g].tabs.filter(([k]) => k !== 'accounts' || isSuper()); }
window.adminNav = function(g) {
  // 回到同一組時留在上次看的小頁
  const keep = adminGroupOf(ADMIN_TAB) === g ? ADMIN_TAB : adminTabsOf(g)[0][0];
  adminTab(keep);
};
window.adminTab=function(t){
  if(t==='accounts'&&!isSuper()) t='settings';
  ADMIN_TAB=t;
  const g=adminGroupOf(t), subs=adminTabsOf(g);
  document.querySelectorAll('#admin-tab-bar .tab').forEach(x=>x.classList.toggle('active',x.dataset.group===g));
  const sub=document.getElementById('admin-sub-bar');
  sub.style.display=subs.length>1?'flex':'none';
  sub.innerHTML=subs.length>1?subs.map(([k,label])=>`<div class="seg${k===t?' active':''}" onclick="adminTab('${k}')">${label}</div>`).join(''):'';
  // 帳號頁和班級清單不分班，其餘都跟著上方選的班級
  document.getElementById('admin-class-bar').style.display=(t==='accounts'||t==='classes')?'none':'flex';
  ADMIN_SECTIONS.forEach(n=>{
    const el2=document.getElementById('at-'+n);if(el2)el2.style.display=n===t?'block':'none';
  });
  if(t==='today')renderToday();
  if(t==='grammar') setTimeout(renderAdminGrammar, 50);
  if(t==='accounts')renderAccountList();
  if(t==='classes')renderClassList();
  if(t==='words'){ if(window._wordSelection)window._wordSelection.clear(); renderWords();updateFC();}
  if(t==='courses')renderAdminCourses();
  if(t==='import')updateIC();
  if(t==='students'){
    // set default date range to last 7 days
    const toEl=document.getElementById('filter-date-to');
    const fromEl=document.getElementById('filter-date-from');
    if(toEl&&!toEl.value) toEl.value=todayStr();
    if(fromEl&&!fromEl.value){const d=new Date();d.setDate(d.getDate()-6);fromEl.value=d.toISOString().slice(0,10);}
    window.showStudentList();
    renderStudentList();
  }
  if(t==='settings')loadSettings();
};

// ── 班級選單（管理端所有頁面共用的「目前班級」）────────────────
function classLabel(c) { return c ? (c.level + ' ' + (c.displayName || c.grade)) : ''; }
function adminClassOptions() {
  const order = []; Object.entries(CLASS_STRUCTURE).forEach(([lv, gs]) => gs.forEach(g => order.push(lv + '-' + g)));
  const mine = isSuper() ? ALL_CLASSES.map(c => c.id) : (CU.assignedClasses || []);
  return ALL_CLASSES.filter(c => mine.includes(c.id))
    .sort((a, b) => (order.indexOf(a.id) + 1 || 999) - (order.indexOf(b.id) + 1 || 999));
}
function fillAdminClassSelect() {
  const sel = document.getElementById('admin-class-select'), opts = adminClassOptions();
  sel.innerHTML = opts.map(c => `<option value="${esc(c.id)}">${esc(classLabel(c))}</option>`).join('');
  if (CURRENT_CLASS) sel.value = CURRENT_CLASS.id;
  sel.disabled = opts.length < 2;
  return opts;
}
// 切換目前班級並重畫現在這一頁。rerender=false 時只切換不重畫（登入時用）
window.setAdminClass = async function(cid, rerender = true) {
  const cls = ALL_CLASSES.find(c => c.id === cid);
  if (!cls) return;
  CURRENT_CLASS = cls;
  try { localStorage.setItem('vm_admin_class', cid); } catch { /* 只是記住上次看的班，存不了無妨 */ }
  // 換班要讀資料：先讓選單和內容一起進入「切換中」，不要讓舊班的內容掛在新班名底下
  const sel0 = document.getElementById('admin-class-select'), pane = document.getElementById('at-' + ADMIN_TAB);
  if (sel0) { sel0.value = cid; sel0.disabled = true; }
  if (pane && rerender) { pane.style.opacity = '.35'; pane.style.pointerEvents = 'none'; }
  try { await loadAllForClass(cid); }
  finally {
    if (sel0) sel0.disabled = adminClassOptions().length < 2;
    if (pane) { pane.style.opacity = ''; pane.style.pointerEvents = ''; }
  }
  if (CURRENT_CLASS?.id !== cid) return;        // 載入途中又換了別班
  const lbl = document.getElementById('at-class-label'); if (lbl) lbl.textContent = classLabel(cls);
  const sel = document.getElementById('admin-class-select'); if (sel) sel.value = cid;
  if (rerender) adminTab(ADMIN_TAB);
};

// ── 今日：老師每天第一眼要看的——誰做完了、誰還沒 ──────────────
function classDayStatus(u, cid, day) {
  const d = (u.daily_progress || {})[cid + '_' + day];
  if (d?.quizDone) return 'done';
  if (d?.studyDone) return 'quiz';
  if (d?.doneIds?.length || d?.quizStarted) return 'study';
  return 'none';
}
// 這個班上，連續幾天沒完成（不含今天；最多往回看 14 天，而且只從第一次登入那天算起）
function missedStreak(u, cid) {
  if (!u.joinDate) return 0;               // 還沒登入過：沒有「沒完成」可言
  let n = 0; const d = new Date(todayStr() + 'T00:00:00Z');
  for (let i = 1; i <= 14; i++) {
    d.setUTCDate(d.getUTCDate() - 1);
    const ds = d.toISOString().slice(0, 10);
    if (ds < u.joinDate) break;
    if ((u.daily_progress || {})[cid + '_' + ds]?.quizDone) break;
    n++;
  }
  return n;
}
function yesterdayStr() { const d = new Date(todayStr() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
// 名單上名字底下那行小字
function todayNote(r, cid) {
  if (r.st === 'done') return '積分 ' + (r.u.score || 0);
  if (!r.u.joinDate) return '還沒登入過';
  if (r.missed >= 14) return '已超過兩週沒完成';
  if (r.missed >= 1) return '已連續 ' + r.missed + ' 天沒完成';
  if ((r.u.daily_progress || {})[cid + '_' + yesterdayStr()]?.quizDone) return '昨天有完成';
  return r.u.joinDate === todayStr() ? '今天第一次登入' : '';
}
async function renderToday() {
  const box = document.getElementById('at-today');
  if (!CURRENT_CLASS) {
    box.innerHTML = `<div class="card" style="text-align:center;padding:28px 16px">
      <div style="font-size:32px;margin-bottom:8px">🗂️</div>
      <div class="bold mb8">${isSuper() ? '還沒有任何班級' : '還沒有分派給你的班級'}</div>
      <div class="text-muted text-sm">${isSuper() ? '到「設定 → 班級」建立班級，再到「設定 → 帳號」建立學生。' : '請主管到 VocabMaster 的「設定 → 帳號」替你分派負責班級。'}</div>
    </div>`;
    return;
  }
  const cid = CURRENT_CLASS.id, today = todayStr(), mine = () => ADMIN_TAB === 'today' && CURRENT_CLASS?.id === cid;
  box.innerHTML = '<div class="loading">載入中...</div>';
  const fresh = k => window[k] && Date.now() - window[k + 'Time'] < 60000;
  const [accounts, users] = await Promise.all([
    fresh('_cachedAccounts') ? window._cachedAccounts : getAll('accounts').then(r => { window._cachedAccounts = r; window._cachedAccountsTime = Date.now(); return r; }),
    fresh('_cachedUsers') ? window._cachedUsers : getAll('users').then(r => { window._cachedUsers = r; window._cachedUsersTime = Date.now(); return r; }),
  ]);
  if (!mine()) return;                     // 載入途中已經切到別頁或別班
  const roster = accounts.filter(a => a.role === 'student' && (a.classes || []).includes(cid))
    .map(a => { const u = users.find(x => x.id === a.id) || { id: a.id }; return { a, u, st: classDayStatus(u, cid, today), missed: missedStreak(u, cid) }; });
  const done = roster.filter(r => r.st === 'done'), doing = roster.filter(r => r.st === 'quiz' || r.st === 'study'), none = roster.filter(r => r.st === 'none');
  const todo = [...doing, ...none].sort((x, y) => y.missed - x.missed || x.a.name.localeCompare(y.a.name, 'zh-Hant'));
  const courseCount = AC.length, wordCount = AW.length;
  const TAG = { done: '<span class="tag tag-g">已完成</span>', quiz: '<span class="tag tag-a">背完・待測驗</span>', study: '<span class="tag tag-a">背誦中</span>', none: '<span class="tag" style="background:#f1f5f9;color:#64748b">未開始</span>' };
  const row = r => `<div class="today-row" onclick="openStudentFromToday('${esc(r.a.id)}')">
      <div class="avatar">${esc((r.a.name || r.a.id)[0])}</div>
      <div style="flex:1;min-width:0">
        <div class="bold text-sm">${esc(r.a.name || r.a.id)}</div>
        <div style="font-size:12px;color:${r.missed >= 2 && r.st !== 'done' ? 'var(--danger)' : 'var(--muted)'}">${todayNote(r, cid)}</div>
      </div>
      ${TAG[r.st]}<span style="color:var(--muted)">›</span>
    </div>`;
  if (!roster.length) {
    box.innerHTML = `<div class="card" style="text-align:center;padding:28px 16px">
      <div style="font-size:32px;margin-bottom:8px">🧑‍🎓</div>
      <div class="bold mb8">${esc(classLabel(CURRENT_CLASS))} 還沒有學生</div>
      <div class="text-muted text-sm">${isSuper() ? '到「設定 → 帳號」建立學生帳號並指派到這個班。' : '請主管建立學生帳號並指派到這個班。'}</div>
      <div class="text-muted text-sm mt8">這個班目前有 ${courseCount} 個課程、${wordCount} 個單字。</div>
    </div>`;
    return;
  }
  const pct = n => (n / roster.length * 100).toFixed(1) + '%';
  box.innerHTML = `
    <div class="card mb12">
      <div class="flex gap8" style="justify-content:space-between;align-items:baseline">
        <div class="bold">今日任務</div><div class="text-muted" style="font-size:12px">${today}</div>
      </div>
      <div style="display:flex;align-items:baseline;gap:6px;margin-top:6px">
        <span style="font-size:34px;font-weight:700;color:var(--success)">${done.length}</span>
        <span class="text-muted">/ ${roster.length} 人完成</span>
      </div>
      <div class="today-bar"><i style="width:${pct(done.length)};background:var(--success)"></i><i style="width:${pct(doing.length)};background:var(--warn)"></i></div>
      <div class="text-muted" style="font-size:12px">已完成 ${done.length}　進行中 ${doing.length}　未開始 ${none.length}</div>
    </div>
    ${courseCount ? '' : `<div class="notice notice-e mb12">這個班還沒有指派任何課程，學生今天不會有任務。<a href="#" onclick="adminTab('courses');return false" style="color:inherit;font-weight:600">前往教材 › 課程</a></div>`}
    <div class="card mb12">
      <div class="flex gap8 mb8" style="justify-content:space-between;align-items:center">
        <div class="bold text-sm">還沒完成（${todo.length} 人）</div>
        ${todo.length ? `<button class="btn btn-sm" id="today-copy" onclick="copyTodoNames()">複製名單</button>` : ''}
      </div>
      ${todo.length ? todo.map(row).join('') : '<div class="text-muted text-sm" style="padding:8px 0">🎉 全班都完成了</div>'}
    </div>
    ${done.length ? `<details class="card"${!todo.length || done.length <= 10 ? ' open' : ''}><summary style="cursor:pointer" class="bold text-sm">已完成（${done.length} 人）</summary><div style="margin-top:8px">${done.map(row).join('')}</div></details>` : ''}`;
  window._todayTodo = `${classLabel(CURRENT_CLASS)} 今日單字任務尚未完成（${todo.length} 人）：${todo.map(r => r.a.name || r.a.id).join('、')}`;
}
window.copyTodoNames = async function() {
  const btn = document.getElementById('today-copy');
  try { await navigator.clipboard.writeText(window._todayTodo || ''); if (btn) { btn.textContent = '✓ 已複製'; setTimeout(() => { btn.textContent = '複製名單'; }, 1500); } }
  catch { prompt('複製下面這段文字：', window._todayTodo || ''); }
};
window.openStudentFromToday = async function(id) {
  adminTab('students');
  const u = (window._cachedUsers || []).find(x => x.id === id) || await getOne('users', id);
  if (u) showStudentDetail(u);
};

// ── account management ────────────────────────────────────────
async function renderAdminNotifications(){
  const el=document.getElementById('admin-notifications');
  if(!el)return;
  try{
    const notifs=(await getAll('notifications'))
      .filter(n=>!n.read)
      .sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
    if(!notifs.length){ el.innerHTML=''; return; }
    el.innerHTML=`
      <div class="card mb12" style="border-left:3px solid var(--brand)">
        <div class="flex gap8 mb8" style="align-items:center;justify-content:space-between">
          <span class="bold text-sm">🔔 通知（${notifs.length}）</span>
          <button class="btn btn-sm" onclick="clearAllNotifications()">全部標為已讀</button>
        </div>
        ${notifs.map(n=>{
          let msg='';
          if(n.type==='course_completed'){
            msg=`🎓 <b>${n.studentName}</b>（${n.className}）已學完所有指派單字（共 ${n.learnedCount} 字），請考慮指派新課程或升級。`;
          } else {
            msg=n.message||'（通知）';
          }
          const when=n.createdAt?new Date(n.createdAt).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
          return `<div style="display:flex;align-items:flex-start;gap:8px;padding:10px 12px;background:var(--bg);border-radius:8px;margin-bottom:8px">
            <div style="flex:1;font-size:13px;line-height:1.5">${msg}<div class="text-muted" style="font-size:11px;margin-top:2px">${when}</div></div>
            <button class="btn btn-sm" style="flex-shrink:0" onclick="dismissNotification('${n.id}')">✓</button>
          </div>`;
        }).join('')}
      </div>`;
  }catch(e){ el.innerHTML=''; }
}
window.dismissNotification=async function(id){
  try{ await updateOne('notifications',id,{read:true}); }catch(e){}
  renderAdminNotifications();
};
window.clearAllNotifications=async function(){
  try{
    const notifs=(await getAll('notifications')).filter(n=>!n.read);
    await Promise.all(notifs.map(n=>updateOne('notifications',n.id,{read:true})));
  }catch(e){}
  renderAdminNotifications();
};

async function renderAccountList(){
  if(!isSuper()) return;   // 帳號管理只給主管（也擋掉登出後才觸發的延遲重繪）
  const list=document.getElementById('account-list');
  list.innerHTML='<div class="loading">載入中...</div>';
  const isSuperAdmin = isSuper();
  // 老師名單來自教室日誌（teachers 集合）；vm_accounts 只記老師在這裡負責哪些班
  const [accounts, teacherSnap] = await Promise.all([getAll('accounts'), getDocs(collection(db,'teachers'))]);
  const students=accounts.filter(a=>a.role==='student').sort((a,b)=>a.id.localeCompare(b.id));
  const teacherList=teacherSnap.docs.map(d=>d.data()).filter(t=>t.userId).sort((a,b)=>a.userId.localeCompare(b.userId));
  if(isSuperAdmin) renderAdminNotifications();

  // stats
  const total=students.length;
  list.innerHTML=`<div class="grid3 mb12">
    <div class="stat-card"><div class="stat-label">學生帳號</div><div class="stat-num">${total}</div></div>
    <div class="stat-card"><div class="stat-label">老師帳號</div><div class="stat-num">${teacherList.length}</div></div>
    <div class="stat-card"><div class="stat-label">下一個學號</div><div class="stat-num" id="next-id-preview" style="font-size:14px">載入中</div></div>
  </div>`;
  getOne('settings','account_counter').then(c=>{
    const next='bhcs'+String(c?.studentNext||1).padStart(5,'0');
    const el=document.getElementById('next-id-preview');if(el)el.textContent=next;
  });

  // create new student form
  const form=document.createElement('div');form.className='card mb12';
  form.innerHTML=`<div class="bold text-sm mb8">建立新學生帳號</div>
    <label>顯示名稱</label><input id="new-stu-name" placeholder="例：王小明" class="mb8"/>
    <label>指派班級</label><select id="new-stu-class" class="mb8"><option value="">-- 請選擇 --</option>${ALL_CLASSES.map(c=>`<option value="${c.id}">${c.level} ${c.grade}</option>`).join('')}</select>
    <label>初始密碼（至少 ${PASS_MIN} 碼，學生登入後可自己改）</label><input id="new-stu-pass" type="text" autocomplete="off" placeholder="請設定一組初始密碼" class="mb8"/>
    <button class="btn btn-p" style="width:100%" onclick="createStudent()">建立帳號</button>
    <div id="create-stu-msg" style="margin-top:8px;font-size:13px"></div>`;
  list.appendChild(form);

  // student list
  const tableDiv=document.createElement('div');tableDiv.className='card';
  if(!students.length){tableDiv.innerHTML='<p class="text-muted text-sm" style="padding:8px">尚無學生帳號</p>';}
  else{
    tableDiv.innerHTML='<div class="bold text-sm mb8">學生帳號列表</div>';
    students.forEach(s=>{
      const row=document.createElement('div');
      row.style.cssText='display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)';
      const classes=(s.classes||[]).map(cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);return c?c.level+' '+c.grade:'?';}).join('、');
      row.innerHTML=`<div style="flex:1">
        <div class="flex gap8"><span class="bold text-sm">${esc(s.id)}</span><span class="text-muted text-sm">${esc(s.name||'（無名稱）')}</span></div>
        <div class="text-muted" style="font-size:12px">班級：${esc(classes||'未指派')}</div>
      </div>
      ${isSuperAdmin?`<button class="btn btn-sm" onclick="editAccountName('${s.id}')">改名</button>`:''}
      <button class="btn btn-sm" onclick="manageStudentClass('${s.id}')">班級</button>
      <button class="btn btn-sm" onclick="resetPassword('${s.id}')">重設密碼</button>
      <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="deleteAccount('${s.id}')">刪除</button>`;
      tableDiv.appendChild(row);
    });
  }
  list.appendChild(tableDiv);

  // 老師名單（只給主管看）
  if(isSuperAdmin){
    const adminListDiv=document.createElement('div');adminListDiv.className='card mt12';
    adminListDiv.innerHTML=`<div class="bold text-sm mb4">老師帳號列表</div>
      <div class="text-muted mb8" style="font-size:12px">老師帳號和密碼在「教室日誌」系統管理，這裡只設定每位老師負責哪些班。主管可管理所有班級。</div>`;
    if(!teacherList.length){
      const noAdmin=document.createElement('p');noAdmin.className='text-muted text-sm';noAdmin.style.padding='8px 0';noAdmin.textContent='教室日誌裡還沒有老師帳號';
      adminListDiv.appendChild(noAdmin);
    } else {
      teacherList.forEach(t=>{
        const a=accounts.find(x=>x.id===t.userId);
        const row=document.createElement('div');
        row.style.cssText='display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)';
        const assigned=(a?.assignedClasses||[]).map(cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);return c?c.level+' '+c.grade:cid.split('-').join(' ');}).join('、')||'未分派班級';
        row.innerHTML=`<div style="flex:1">
          <div class="flex gap8"><span class="bold text-sm">${esc(t.userId)}</span><span class="text-muted text-sm">${esc(t.name||'（無名稱）')}</span></div>
          <div class="text-muted" style="font-size:12px">負責班級：${esc(assigned)}</div>
        </div>
        <button class="btn btn-sm" onclick="manageAdminClass('${esc(t.userId)}')">分派班級</button>`;
        adminListDiv.appendChild(row);
      });
    }
    list.appendChild(adminListDiv);

  }

  // ── 學期升降級工具 ──────────────────────────────────────────
  const semesterDiv=document.createElement('div');semesterDiv.className='card mt12';
  semesterDiv.style.cssText='border-left:3px solid #8b5cf6';
  semesterDiv.innerHTML=`<div class="bold text-sm mb4" style="color:#7c3aed">🏫 學期升降級（批次操作）</div>
    <div class="text-muted mb12" style="font-size:13px">學期結束時，依班級批次將學生升級或降級。升降級後可選擇是否重置該班級的學習紀錄。</div>
    <div class="flex gap8 mb8" style="flex-wrap:wrap">
      <div style="flex:1;min-width:160px">
        <label style="font-size:12px;color:var(--muted)">選擇來源班級</label>
        <select id="batch-from-class" style="width:100%;margin-top:4px" onchange="updateBatchTarget()">
          <option value="">-- 請選擇 --</option>
          ${CLASS_PROGRESSION.map(cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);const lbl=c?(c.level+' '+c.grade):cid;return `<option value="${cid}">${lbl}</option>`;}).join('')}
        </select>
      </div>
      <div style="flex:1;min-width:160px">
        <label style="font-size:12px;color:var(--muted)">目標班級</label>
        <select id="batch-to-class" style="width:100%;margin-top:4px">
          <option value="">-- 請先選來源 --</option>
        </select>
      </div>
    </div>
    <div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:8px;padding:10px;margin-bottom:10px">
      <div class="bold text-sm mb6" style="color:#7c3aed;font-size:12px">學習紀錄處理方式</div>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:12px;margin-bottom:5px">
        <input type="radio" name="batch-reset" value="keep" checked style="margin-top:1px;accent-color:#8b5cf6"/>
        <span><b>保留</b>學習紀錄（已背單字、SR進度、完成課程不變）</span>
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:12px">
        <input type="radio" name="batch-reset" value="reset" style="margin-top:1px;accent-color:#8b5cf6"/>
        <span><b>重置</b>來源班級的學習紀錄（積分與成就仍保留）</span>
      </label>
    </div>
    <div id="batch-student-list" style="background:var(--bg);border-radius:8px;padding:10px;margin-bottom:10px;max-height:200px;overflow-y:auto;font-size:13px;display:none"></div>
    <div class="flex gap8">
      <button class="btn" style="flex:1" onclick="previewBatchTransfer()">👀 預覽名單</button>
      <button class="btn" style="flex:1;background:#8b5cf6;color:#fff;border-color:#7c3aed" onclick="execBatchTransfer()">⚡ 執行批次升降級</button>
    </div>
    <div id="batch-transfer-msg" style="margin-top:8px;font-size:13px;white-space:pre-line"></div>`;
  list.appendChild(semesterDiv);
}

window.createStudent=async function(){
  const name=document.getElementById('new-stu-name').value.trim();
  const classId=document.getElementById('new-stu-class').value;
  const pass=document.getElementById('new-stu-pass').value;
  const msg=document.getElementById('create-stu-msg');
  if(!name){msg.style.color='var(--danger)';msg.textContent='請輸入名稱';return;}
  if(pass.length<PASS_MIN){msg.style.color='var(--danger)';msg.textContent=`初始密碼至少 ${PASS_MIN} 碼`;return;}
  msg.style.color='var(--muted)';msg.textContent='建立中...';
  try{
    const id=await getNextAccountId();
    await provisionStudent(id,pass,{role:'student',name,nameKey:normName(name),classes:classId?[classId]:[],createdAt:Date.now()});
    renderAccountList().then(()=>{
      const m=document.getElementById('create-stu-msg');
      if(m){m.style.color='var(--success)';m.textContent=`✓ 帳號 ${id}（${name}）建立完成，請把初始密碼交給學生`;}
    });
  }catch(e){msg.style.color='var(--danger)';msg.textContent='建立失敗：'+authErrMsg(e);console.error(e);}
};

// 建立（或重建）學生的登入：Auth 使用者 + vm_uids/{uid} + vm_accounts/{學號} + logins/{學號}
// 重設密碼時 Firebase 不允許替別人改密碼，所以換一個新的 Auth 使用者，舊的那個從此對不回任何帳號。
async function provisionStudent(id,pass,accountData,oldUid){
  let email=id+STU_SUFFIX, uid;
  try{ uid=await createAuthUser(email,pass); }
  catch(e){
    if(!/email-already-in-use/.test(e?.code||'')) throw e;
    email=id+'.r'+Date.now().toString(36)+STU_SUFFIX;
    uid=await createAuthUser(email,pass);
  }
  // 順序固定：帳號 → 登入者對應 → 登入對照表。規則會拿帳號上登記的 uid 來核對後面兩步。
  await setDoc(doc(db,C('accounts'),id),{...accountData,uid,authEmail:email},{merge:true});
  await setDoc(doc(db,C('uids'),uid),{accountId:id,role:'student'});
  await setDoc(doc(db,'logins',id),{authEmail:email,uid});
  if(oldUid&&oldUid!==uid) await deleteDoc(doc(db,C('uids'),oldUid)).catch(()=>{});
  window._cachedAccounts=null;
  return uid;
}

// ── manage admin class assignment ─────────────────────────────
window.editAccountName=async function(id){
  const account=await getOne('accounts',id);
  if(!account){alert('找不到帳號');return;}
  const newName=prompt(`修改「${id}」的顯示名稱：`,account.name||'');
  if(newName===null)return; // cancelled
  const name=newName.trim();
  if(!name){alert('名稱不能為空');return;}
  try{
    await updateOne('accounts',id,{name,nameKey:normName(name)});
    updateDoc(doc(db,C('rank'),id),{name}).catch(()=>{});
    window._cachedAccounts=null;
    renderAccountList();
  }catch(e){alert('修改失敗：'+authErrMsg(e));}
};
window.manageAdminClass=async function(id){
  const account=await getOne('accounts',id)||{};
  const currentClasses=account.assignedClasses||[];
  const checkboxes=Object.entries(CLASS_STRUCTURE).map(([level,grades])=>
    grades.map(grade=>{
      const cid=level+'-'+grade;
      return `<label style="display:flex;align-items:center;gap:6px;padding:4px 0;font-size:13px;cursor:pointer">
        <input type="checkbox" data-cid="${cid}" ${currentClasses.includes(cid)?'checked':''} style="accent-color:var(--brand);width:16px;height:16px"/>
        ${level} ${grade}
      </label>`;
    }).join('')
  ).join('');
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:360px;max-height:80vh;overflow-y:auto">
    <div class="bold mb8">分派班級給 ${esc(id)}</div>
    <div class="text-muted mb12" style="font-size:13px">勾選此老師負責管理的班級</div>
    <div>${checkboxes}</div>
    <div class="flex gap8 mt12">
      <button class="btn btn-p" style="flex:1" onclick="saveAdminClasses('${id}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="admin-class-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
};

window.saveAdminClasses=async function(id,btn){
  const modal=btn.closest('[style*=fixed]');
  const checked=[...modal.querySelectorAll('input[type=checkbox]:checked')];
  const assignedClasses=checked.map(c=>c.dataset.cid);
  const msg=modal.querySelector('#admin-class-msg');
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    await setDoc(doc(db,C('accounts'),id),{role:'admin',assignedClasses},{merge:true});
    msg.style.color='var(--success)';msg.textContent='✓ 已儲存！';
    setTimeout(()=>{modal.remove();renderAccountList();},800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};

window.resetPassword=async function(id){
  const account=await getOne('accounts',id);
  if(!account||account.role!=='student'){alert('找不到這個學生帳號');return;}
  const pass=prompt(`替 ${id}（${account.name||''}）設定新密碼（至少 ${PASS_MIN} 碼）：`);
  if(pass===null)return;
  if(pass.length<PASS_MIN){alert(`密碼至少 ${PASS_MIN} 碼`);return;}
  try{
    await provisionStudent(id,pass,{},account.uid);
    alert(`✓ ${id} 的密碼已重設，舊密碼和還開著的登入都已失效`);
  }catch(e){alert('重設失敗：'+authErrMsg(e));console.error(e);}
};

window.manageStudentClass=async function(id){
  const account=await getOne('accounts',id);
  if(!account){alert('找不到帳號');return;}
  const currentClasses=account.classes||[];
  const allClassOptions=[];
  Object.entries(CLASS_STRUCTURE).forEach(([level,grades])=>{
    grades.forEach(grade=>allClassOptions.push(level+'-'+grade));
  });
  const checkboxes=allClassOptions.map(cid=>{
    const cls=cid.split('-');
    return `<label style="display:flex;align-items:center;gap:6px;padding:4px 0;font-size:13px;cursor:pointer">
      <input type="checkbox" data-cid="${cid}" ${currentClasses.includes(cid)?'checked':''} style="accent-color:var(--brand);width:16px;height:16px"/>
      ${cls[0]} ${cls[1]}
    </label>`;
  }).join('');
  // create modal
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:360px;max-height:80vh;overflow-y:auto">
    <div class="bold mb12">管理 ${account.name||id} 的班級</div>
    <div>${checkboxes}</div>
    <div class="flex gap8 mt12">
      <button class="btn btn-p" style="flex:1" onclick="saveStudentClasses('${id}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="class-save-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
};

window.saveStudentClasses=async function(id,btn){
  const modal=btn.closest('[style*=fixed]');
  const checked=[...modal.querySelectorAll('input[type=checkbox]:checked')];
  const newClasses=checked.map(c=>c.dataset.cid);
  const msg=modal.querySelector('#class-save-msg');
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    await updateOne('accounts',id,{classes:newClasses});
    // ensure class docs exist
    await Promise.all(newClasses.map(async cid=>{
      const exists=ALL_CLASSES.find(c=>c.id===cid);
      if(!exists){
        const[level,grade]=cid.split('-');
        await setOne('classes',cid,{id:cid,level,grade,createdAt:Date.now()});
        ALL_CLASSES.push({id:cid,level,grade});
      }
    }));
    msg.style.color='var(--success)';msg.textContent='✓ 已儲存！';
    setTimeout(()=>{modal.remove();renderAccountList();},800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};

// 刪除學生：先拔掉登入對應（這個學生就進不來了），再刪學習資料，帳號最後刪（規則要靠它判斷是不是自己班的學生）
async function removeStudentAccount(id){
  const account=await getOne('accounts',id);
  if(account?.uid) await deleteDoc(doc(db,C('uids'),account.uid)).catch(()=>{});
  await deleteDoc(doc(db,'logins',id)).catch(()=>{});
  await delOne('users',id).catch(()=>{});
  await deleteDoc(doc(db,C('rank'),id)).catch(()=>{});
  await delOne('accounts',id);
  window._cachedAccounts=null; window._cachedUsers=null; clearRankCache();
}
window.deleteAccount=async function(id){
  if(!confirm(`確定刪除帳號 ${id}？此操作無法復原，學習資料也會一併刪除。`))return;
  try{ await removeStudentAccount(id); renderAccountList(); }
  catch(e){alert('刪除失敗：'+authErrMsg(e));console.error(e);}
};

// ══ 班級名單：老師和主管都能在「學生」分頁新增、移出、刪除學生 ══
// 老師只能動自己負責的班；刪除帳號限「只在自己班」的學生（跨班的學生只能移出）。
function myClassIds(){ return isSuper()?ALL_CLASSES.map(c=>c.id):(CU.assignedClasses||[]); }
function canDeleteStudent(a){ return isSuper()||((a.classes||[]).length>0&&a.classes.every(c=>myClassIds().includes(c))); }
function rosterClass(){ const cid=CURRENT_CLASS?.id; return cid&&myClassIds().includes(cid)?cid:''; }
function modalShell(html){
  const m=document.createElement('div'); m.className='vm-modal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:480px;max-height:88vh;overflow-y:auto">${html}</div>`;
  document.body.appendChild(m); return m;
}
const ROSTER_MAX=50;
function randomPass(){ const cs='abcdefghjkmnpqrstuvwxyz23456789'; const a=new Uint32Array(PASS_MIN); crypto.getRandomValues(a); return [...a].map(n=>cs[n%cs.length]).join(''); }
// 一行一個名字。從 Excel 貼上多欄時，取第一個不是純數字的欄位（略過座號）
function parseNames(text){
  const seen=new Set(), out=[];
  text.split(/\r?\n/).forEach(line=>{
    const cell=line.split(/[\t,，]/).map(x=>x.trim()).find(x=>x&&!/^\d+$/.test(x));
    if(!cell) return;
    const k=normName(cell); if(seen.has(k)) return; seen.add(k); out.push(cell.slice(0,40));
  });
  return out;
}
window.openAddStudents=function(){
  const cid=rosterClass();
  if(!cid){ alert(isSuper()?'請先在上方選一個班級。':'請先在上方選一個你負責的班級。'); return; }
  const cls=ALL_CLASSES.find(c=>c.id===cid);
  modalShell(`<div class="bold mb8" style="font-size:16px">新增學生到「${esc(classLabel(cls))}」</div>
    <label>學生姓名（一行一位，可以從 Excel 整欄貼上，一次最多 ${ROSTER_MAX} 位）</label>
    <textarea id="roster-names" rows="8" class="mb8" placeholder="王小明&#10;陳怡君&#10;林冠宇" style="width:100%;font-family:inherit;font-size:14px;padding:8px;border:1px solid var(--border);border-radius:8px"></textarea>
    <label>初始密碼</label>
    <label style="display:flex;align-items:center;gap:6px;font-size:13px;padding:4px 0"><input type="radio" name="roster-pw" value="random" checked/> 每人一組隨機密碼（建立後顯示一次，請抄下或匯出）</label>
    <label style="display:flex;align-items:center;gap:6px;font-size:13px;padding:4px 0"><input type="radio" name="roster-pw" value="same"/> 全部用同一組：<input id="roster-pass" type="text" autocomplete="off" placeholder="至少 ${PASS_MIN} 碼" class="mb0" style="flex:1"/></label>
    <div class="text-muted" style="font-size:12px;margin:6px 0 12px">學生登入後可以在「我的 → 修改密碼」自己改。系統不會保存密碼。</div>
    <div class="flex gap8"><button class="btn btn-p" style="flex:1" id="roster-go" onclick="submitAddStudents()">建立帳號</button><button class="btn" style="flex:1" onclick="this.closest('.vm-modal').remove()">取消</button></div>
    <div id="roster-msg" style="margin-top:8px;font-size:13px"></div>`);
};
window.submitAddStudents=async function(){
  const cid=rosterClass(), modal=document.querySelector('.vm-modal'), msg=document.getElementById('roster-msg');
  const say=(t,c)=>{msg.style.color=c||'var(--danger)';msg.textContent=t;};
  let names=parseNames(document.getElementById('roster-names').value);
  if(!names.length){ say('請至少輸入一位學生的姓名'); return; }
  if(names.length>ROSTER_MAX){ say(`一次最多 ${ROSTER_MAX} 位，目前有 ${names.length} 位，請分次建立`); return; }
  const same=document.querySelector('input[name=roster-pw]:checked').value==='same';
  const samePass=document.getElementById('roster-pass').value;
  if(same&&samePass.length<PASS_MIN){ say(`密碼至少 ${PASS_MIN} 碼`); return; }
  document.getElementById('roster-go').disabled=true;
  say('檢查名單…','var(--muted)');
  try{
    const accounts=await getAll('accounts');
    const inClass=new Set(accounts.filter(a=>a.role==='student'&&(a.classes||[]).includes(cid)).map(a=>a.nameKey||normName(a.name)));
    const dup=names.filter(n=>inClass.has(normName(n)));
    names=names.filter(n=>!inClass.has(normName(n)));
    if(!names.length){ say('這些學生都已經在這個班裡了：'+dup.join('、')); document.getElementById('roster-go').disabled=false; return; }
    const ids=await reserveStudentIds(names.length);
    const rows=[]; let stopped='';
    for(let i=0;i<names.length;i++){
      say(`建立中 ${i+1} / ${names.length}…`,'var(--muted)');
      const pass=same?samePass:randomPass();
      try{
        await provisionStudent(ids[i],pass,{role:'student',name:names[i],nameKey:normName(names[i]),classes:[cid],createdAt:Date.now(),createdBy:CU.id});
        rows.push({id:ids[i],name:names[i],pass});
      }catch(e){ console.error(e); stopped=authErrMsg(e); break; }
    }
    window._rosterRows=rows;
    const left=names.slice(rows.length);
    const cls=ALL_CLASSES.find(c=>c.id===cid);
    modal.firstElementChild.innerHTML=`<div class="bold mb8" style="font-size:16px">已建立 ${rows.length} 個帳號（${esc(classLabel(cls))}）</div>
      ${stopped?`<div class="mb8" style="background:var(--dl);color:var(--danger);padding:8px 10px;border-radius:8px;font-size:13px">建到第 ${rows.length+1} 位時停下來：${esc(stopped)}。還沒建立的有：${esc(left.join('、'))}</div>`:''}
      ${dup.length?`<div class="mb8 text-muted" style="font-size:13px">已經在班上、沒有重複建立：${esc(dup.join('、'))}</div>`:''}
      ${rows.length?`<div class="mb8" style="background:var(--wl);padding:8px 10px;border-radius:8px;font-size:13px">密碼只會顯示這一次，關掉就看不到了。請先複製或下載。</div>
      <table id="roster-result" style="width:100%;border-collapse:collapse;font-size:13px"><tr style="text-align:left;color:var(--muted)"><th style="padding:4px 0">學號</th><th>姓名</th><th>初始密碼</th></tr>
      ${rows.map(r=>`<tr style="border-top:1px solid var(--border)"><td style="padding:6px 0">${esc(r.id)}</td><td>${esc(r.name)}</td><td style="font-family:ui-monospace,Menlo,monospace">${esc(r.pass)}</td></tr>`).join('')}</table>
      <div class="flex gap8 mt12"><button class="btn btn-p" style="flex:1" onclick="copyRoster(this)">複製（可貼到 Excel）</button><button class="btn" style="flex:1" onclick="downloadRoster()">下載 CSV</button></div>`:''}
      <button class="btn" style="width:100%;margin-top:8px" onclick="closeRoster()">完成</button>`;
  }catch(e){ console.error(e); say('建立失敗：'+authErrMsg(e)); document.getElementById('roster-go').disabled=false; }
};
window.copyRoster=async function(btn){
  const text='學號\t姓名\t初始密碼\n'+(window._rosterRows||[]).map(r=>[r.id,r.name,r.pass].join('\t')).join('\n');
  try{ await navigator.clipboard.writeText(text); btn.textContent='已複製'; }catch(e){ alert('這個瀏覽器不能自動複製，請直接選取表格複製，或改用下載 CSV。'); }
};
window.downloadRoster=function(){
  const csv='﻿學號,姓名,初始密碼\n'+(window._rosterRows||[]).map(r=>[r.id,r.name,r.pass].map(x=>'"'+String(x).replace(/"/g,'""')+'"').join(',')).join('\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'})); a.download='學生帳號_'+(CURRENT_CLASS?.id||'')+'_'+todayStr()+'.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
window.closeRoster=function(){ window._rosterRows=null; document.querySelector('.vm-modal')?.remove(); renderStudentList(); if(ADMIN_TAB==='today') renderToday(); };

window.openRoster=async function(){
  const cid=rosterClass();
  if(!cid){ alert(isSuper()?'請先在上方選一個班級。':'請先在上方選一個你負責的班級。'); return; }
  const cls=ALL_CLASSES.find(c=>c.id===cid);
  const m=modalShell(`<div class="bold mb8" style="font-size:16px">「${esc(classLabel(cls))}」的名單</div><div id="roster-list"><div class="loading">載入中...</div></div>
    <button class="btn" style="width:100%;margin-top:12px" onclick="closeRoster()">關閉</button>`);
  await drawRoster();
};
async function drawRoster(){
  const cid=rosterClass(), box=document.getElementById('roster-list'); if(!box) return;
  const list=(await getAll('accounts')).filter(a=>a.role==='student'&&(a.classes||[]).includes(cid)).sort((a,b)=>a.id.localeCompare(b.id));
  window._cachedAccounts=null;
  if(!list.length){ box.innerHTML='<p class="text-muted text-sm">這個班還沒有學生。</p>'; return; }
  box.innerHTML=`<div class="text-muted" style="font-size:12px;margin-bottom:6px">共 ${list.length} 位。「移出」只是離開這個班，帳號和紀錄都留著；「刪除」會連學習紀錄一起刪掉，無法復原。</div>`
    +list.map(a=>`<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--border)">
      <div style="flex:1;min-width:0"><div class="bold text-sm">${esc(a.name||'（無名稱）')}</div><div class="text-muted" style="font-size:12px">${esc(a.id)}${(a.classes||[]).length>1?'・另外還在 '+((a.classes.length-1))+' 個班':''}</div></div>
      <button class="btn btn-sm" onclick="rosterRemove('${a.id}')">移出</button>
      ${canDeleteStudent(a)?`<button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="rosterDelete('${a.id}')">刪除</button>`:''}</div>`).join('');
}
window.rosterRemove=async function(id){
  const cid=rosterClass(), a=await getOne('accounts',id); if(!a) return;
  if(!confirm(`把 ${a.name||id} 移出這個班？\n帳號和學習紀錄都會留著。`)) return;
  try{
    const classes=(a.classes||[]).filter(c=>c!==cid);
    await updateOne('accounts',id,{classes});
    updateDoc(doc(db,C('rank'),id),{classes}).catch(()=>{});
    await drawRoster();
  }catch(e){ alert('移出失敗：'+authErrMsg(e)); }
};
window.rosterDelete=async function(id){
  const a=await getOne('accounts',id); if(!a) return;
  if(!confirm(`確定刪除 ${a.name||id}（${id}）？\n帳號和所有學習紀錄都會刪掉，無法復原。`)) return;
  try{ await removeStudentAccount(id); await drawRoster(); }
  catch(e){ alert('刪除失敗：'+authErrMsg(e)); }
};

// ── batch semester transfer ───────────────────────────────────
window.updateBatchTarget=function(){
  const fromCid=document.getElementById('batch-from-class').value;
  const toSel=document.getElementById('batch-to-class');
  toSel.innerHTML='';
  if(!fromCid){toSel.innerHTML='<option value="">-- 請先選來源 --</option>';return;}
  const fromIdx=CLASS_PROGRESSION.indexOf(fromCid);
  // build options: all classes except the source, highlight prev/next
  const opts=CLASS_PROGRESSION.filter(cid=>cid!==fromCid).map(cid=>{
    const c=ALL_CLASSES.find(x=>x.id===cid);
    const lbl=c?(c.level+' '+c.grade):cid;
    const idx=CLASS_PROGRESSION.indexOf(cid);
    const hint=idx===fromIdx+1?' (升一級)':idx===fromIdx-1?' (降一級)':'';
    return `<option value="${cid}"${idx===fromIdx+1?' selected':''}>${lbl}${hint}</option>`;
  });
  toSel.innerHTML='<option value="">-- 請選擇 --</option>'+opts.join('');
  document.getElementById('batch-student-list').style.display='none';
};

window.previewBatchTransfer=async function(){
  const fromCid=document.getElementById('batch-from-class').value;
  const toCid=document.getElementById('batch-to-class').value;
  const listEl=document.getElementById('batch-student-list');
  const msgEl=document.getElementById('batch-transfer-msg');
  if(!fromCid||!toCid){msgEl.style.color='var(--danger)';msgEl.textContent='請選擇來源和目標班級';return;}
  msgEl.textContent='載入中...';msgEl.style.color='var(--muted)';
  const accounts=await getAll('accounts');
  const students=accounts.filter(a=>a.role==='student'&&(a.classes||[]).includes(fromCid));
  msgEl.textContent='';
  listEl.style.display='block';
  if(!students.length){listEl.innerHTML='<span style="color:var(--muted)">此班級目前沒有學生</span>';return;}
  const fromCls=ALL_CLASSES.find(c=>c.id===fromCid)||{level:fromCid.split('-')[0],grade:fromCid.split('-')[1]};
  const toCls=ALL_CLASSES.find(c=>c.id===toCid)||{level:toCid.split('-')[0],grade:toCid.split('-')[1]};
  listEl.innerHTML=`<div class="bold mb6" style="font-size:12px">共 ${students.length} 名學生（${fromCls.level} ${fromCls.grade} → ${toCls.level} ${toCls.grade}）</div>`
    +students.map(s=>`<div style="padding:3px 0;border-bottom:1px solid var(--border);font-size:12px">${s.name||s.id} <span style="color:var(--muted)">${s.id}</span></div>`).join('');
};

window.execBatchTransfer=async function(){
  const fromCid=document.getElementById('batch-from-class').value;
  const toCid=document.getElementById('batch-to-class').value;
  const resetLearning=document.querySelector('input[name=batch-reset]:checked')?.value==='reset';
  const msgEl=document.getElementById('batch-transfer-msg');
  if(!fromCid||!toCid){msgEl.style.color='var(--danger)';msgEl.textContent='請選擇來源和目標班級';return;}
  const fromCls=ALL_CLASSES.find(c=>c.id===fromCid)||{level:fromCid.split('-')[0],grade:fromCid.split('-')[1]};
  const toCls=ALL_CLASSES.find(c=>c.id===toCid)||{level:toCid.split('-')[0],grade:toCid.split('-')[1]};
  const fromLabel=(fromCls.level||'')+' '+(fromCls.grade||fromCid);
  const toLabel=(toCls.level||'')+' '+(toCls.grade||toCid);
  const accounts=await getAll('accounts');
  const students=accounts.filter(a=>a.role==='student'&&(a.classes||[]).includes(fromCid));
  if(!students.length){msgEl.style.color='var(--danger)';msgEl.textContent='此班級沒有學生';return;}
  const confirmMsg=`確定將「${fromLabel}」全部 ${students.length} 名學生移至「${toLabel}」？\n\n${resetLearning?'⚠️ 將重置所有學生在原班級的學習紀錄（積分和成就保留）':'✅ 保留所有學生的學習紀錄'}`;
  if(!confirm(confirmMsg))return;
  msgEl.style.color='var(--muted)';msgEl.textContent='執行中（0/'+students.length+'）...';
  // pre-fetch courses/words once to avoid N repeated reads in batch
  let prefetchedData=null;
  if(resetLearning){
    msgEl.textContent='載入課程資料...';
    const [allCourses,allWords]=await Promise.all([getAll('courses'),getAll('words')]);
    prefetchedData={allCourses,allWords};
  }
  let done=0,failed=[];
  for(const s of students){
    try{
      await execClassTransfer(s.id,fromCid,toCid,resetLearning,prefetchedData);
      done++;
      msgEl.textContent=`執行中（${done}/${students.length}）...`;
    }catch(e){failed.push(s.id+': '+e.message);}
  }
  if(failed.length){
    msgEl.style.color='var(--warn)';
    msgEl.textContent=`完成 ${done} 人，失敗 ${failed.length} 人：\n${failed.join('\n')}`;
  }else{
    msgEl.style.color='var(--success)';
    msgEl.textContent=`✅ 批次完成！共 ${done} 名學生從 ${fromLabel} → ${toLabel}${resetLearning?' （學習紀錄已重置）':''}`;
  }
  document.getElementById('batch-student-list').style.display='none';
  renderAccountList();
};

// ── class management ──────────────────────────────────────────
// ── custom class management (super admin only) ───────────────
function openAddCustomClass(){
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:380px">
    <div class="bold mb12">＋ 新增自訂班級</div>
    <label>所屬程度（分類）</label>
    <div class="flex gap8 mb8">
      <input id="cc-level" class="mb0" placeholder="例：成人英文" style="flex:1"/>
      <span class="text-muted text-sm" style="line-height:36px;white-space:nowrap">或選現有：</span>
      <select id="cc-level-sel" class="mb0" style="width:auto" onchange="document.getElementById('cc-level').value=this.value">
        <option value="">--</option>
        ${Object.keys(CLASS_STRUCTURE).map(l=>`<option value="${l}">${l}</option>`).join('')}
      </select>
    </div>
    <label>班級名稱</label>
    <input id="cc-grade" class="mb8" placeholder="例：初級、A班"/>
    <label>顯示名稱（選填，空白則同班級名稱）</label>
    <input id="cc-display" class="mb12" placeholder="例：成人初級班"/>
    <div class="flex gap8">
      <button class="btn btn-p" style="flex:1" onclick="saveCustomClass(this)">新增</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="cc-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
}

window.saveCustomClass=async function(btn){
  const modal=btn.closest('[style*=fixed]');
  const level=modal.querySelector('#cc-level').value.trim();
  const grade=modal.querySelector('#cc-grade').value.trim();
  const displayName=modal.querySelector('#cc-display').value.trim();
  const msg=modal.querySelector('#cc-msg');
  if(!level||!grade){msg.style.color='var(--danger)';msg.textContent='請填入程度和班級名稱';return;}
  const cid=level+'-'+grade;
  if(CUSTOM_CLASSES.find(c=>c.id===cid)||(CLASS_STRUCTURE[level]||[]).includes(grade)){
    msg.style.color='var(--danger)';msg.textContent='此班級已存在';return;
  }
  msg.style.color='var(--muted)';msg.textContent='新增中...';
  try{
    const cc={id:cid,level,grade,displayName:displayName||grade,isCustom:true,createdAt:Date.now()};
    await setOne('custom_classes',cid,cc);
    await setOne('classes',cid,{id:cid,level,grade,displayName:displayName||grade,createdAt:Date.now()});
    CUSTOM_CLASSES.push(cc);
    if(!ALL_CLASSES.find(c=>c.id===cid)) ALL_CLASSES.push(cc);
    applyCustomClasses();
    msg.style.color='var(--success)';msg.textContent='✓ 已新增「'+cid+'」';
    setTimeout(()=>{modal.remove();renderClassList();},800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};

window.deleteCustomClass=async function(cid){
  const cc=CUSTOM_CLASSES.find(c=>c.id===cid);
  if(!confirm('確定刪除自訂班級「'+(cc?.displayName||cid)+'」？\n注意：不會刪除已指派到此班級的課程，只移除班級定義。'))return;
  try{
    await delOne('custom_classes',cid);
    CUSTOM_CLASSES=CUSTOM_CLASSES.filter(c=>c.id!==cid);
    applyCustomClasses();
    renderClassList();
  }catch(e){alert('刪除失敗：'+e.message);}
};

async function renderClassList(){
  const list=document.getElementById('class-list');list.innerHTML='';
  const hint=document.createElement('p');hint.className='text-muted text-sm mb12';
  hint.textContent=isSuper()?'每個班級有獨立的課程和每日任務設定。要看某一班，按「切換到這班」，或用其他頁面上方的班級選單。':'這是你負責的班級。要看某一班，按「切換到這班」，或用其他頁面上方的班級選單。';
  list.appendChild(hint);
  // super admin: add custom class button
  if(isSuper()){
    const addBtn=document.createElement('button');
    addBtn.className='btn btn-p mb12';addBtn.style.width='100%';
    addBtn.textContent='＋ 新增自訂班級';
    addBtn.onclick=openAddCustomClass;
    list.appendChild(addBtn);
  }
  const repairBox=document.getElementById('repair-box'); if(repairBox) repairBox.style.display=isSuper()?'block':'none';
  const myClasses=isSuper()?null:(CU.assignedClasses||[]);
  if(myClasses&&!myClasses.length){
    const empty=document.createElement('div');empty.className='card';empty.innerHTML='<div class="text-muted text-sm">主管還沒有分派班級給你。</div>';
    list.appendChild(empty);return;
  }
  Object.entries(CLASS_STRUCTURE).forEach(([level,grades])=>{
    if(myClasses) grades=grades.filter(g=>myClasses.includes(level+'-'+g));
    if(!grades.length) return;
    const section=document.createElement('div');section.className='card mb12';
    let html=`<div class="bold mb8">${level}</div>`;
    grades.forEach(grade=>{
      const cid=level+'-'+grade;
      const cls=ALL_CLASSES.find(c=>c.id===cid);
      const isCustom=CUSTOM_CLASSES.some(cc=>cc.id===cid);
      const courseCount=[...(B.courses||new Map()).values()].filter(c=>courseInClass(c,cid)).length;
      const classCid=`${level}-${grade}`;
      html+=`<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1">
          <div class="flex gap8">
            <div class="bold text-sm">${cls?.displayName||grade}</div>
            ${cls?.displayName&&cls.displayName!==grade?`<span class="text-muted" style="font-size:11px">（${grade}）</span>`:''}
            ${isCustom?`<span class="tag" style="background:#fef3c7;color:#d97706;font-size:10px">自訂</span>`:''}
          </div>
          <div class="text-muted" style="font-size:12px">${courseCount} 個課程${cls?.startDate?' · 起始 '+cls.startDate:''}</div>
        </div>
        ${cls?`<span class="tag tag-g">已建立</span>`:`<span class="tag" style="background:#f1f5f9;color:#94a3b8">未建立</span>`}
        ${isSuper()?`<button class="btn btn-sm" onclick="editClassName('${classCid}','${cls?.displayName||grade}')">改名</button>`:''}
        <button class="btn btn-sm" onclick="editClassThreshold('${classCid}')">升級條件</button>
        ${CURRENT_CLASS?.id===cid?`<span class="tag tag-b" style="padding:6px 10px">目前班級</span>`:`<button class="btn btn-sm btn-p" onclick="ensureClass('${level}','${grade}')">切換到這班</button>`}
        ${isCustom&&isSuper()?`<button class="btn btn-sm" style="background:var(--danger);color:#fff;border-color:var(--danger)" onclick="deleteCustomClass('${cid}')">刪除</button>`:''}
      </div>`;
    });
    section.innerHTML=html;list.appendChild(section);
  });
}

window.editClassThreshold=async function(cid){
  const s=await getOne('class_settings',cid)||{};
  const cls=ALL_CLASSES.find(c=>c.id===cid);
  const label=cls?(cls.displayName||cls.level+' '+cls.grade):cid;
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:380px">
    <div class="bold mb8">🎓 ${label} 升級門檻設定</div>
    <div class="text-muted mb12" style="font-size:13px">設為 0 表示不設此條件</div>
    <label>課程完成率門檻（%）</label>
    <input type="number" id="tc-completion" min="0" max="100" value="${s.upgradeCompletion||0}" class="mb8"/>
    <label>測驗平均正確率門檻（%）</label>
    <input type="number" id="tc-accuracy" min="0" max="100" value="${s.upgradeAccuracy||0}" class="mb8"/>
    <label>每日新單字數量</label>
    <select id="tc-new-per-day" class="mb8">
      ${[10,15,20,25,30].map(n=>`<option value="${n}" ${(s.newWordsPerDay||20)===n?'selected':''}>${n} 個</option>`).join('')}
    </select>
    <label>每日測驗題數（0 = 等於新單字數）</label>
    <select id="tc-quiz-count" class="mb8">
      ${[0,10,15,20,30,40,50].map(n=>`<option value="${n}" ${(s.quizCount||0)===n?'selected':''}>${n===0?'等於新單字數':n+' 題'}</option>`).join('')}
    </select>
    <div class="flex gap8 mt8">
      <button class="btn btn-p" style="flex:1" onclick="saveClassThreshold('${cid}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="tc-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
};

window.saveClassThreshold=async function(cid,btn){
  const modal=btn.closest('[style*=fixed]');
  const completion=parseInt(modal.querySelector('#tc-completion').value)||0;
  const accuracy=parseInt(modal.querySelector('#tc-accuracy').value)||0;
  const newPerDay=parseInt(modal.querySelector('#tc-new-per-day').value)||20;
  const quizCount=parseInt(modal.querySelector('#tc-quiz-count').value)||0;
  const msg=modal.querySelector('#tc-msg');
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    const existing=await getOne('class_settings',cid)||{};
    await setOne('class_settings',cid,{...existing,upgradeCompletion:completion,upgradeAccuracy:accuracy,newWordsPerDay:newPerDay,dailyLimit:newPerDay,quizCount});
    // update APP_SETTINGS if this is current class
    if(CURRENT_CLASS?.id===cid){
      APP_SETTINGS.upgradeCompletion=completion;
      APP_SETTINGS.upgradeAccuracy=accuracy;
      APP_SETTINGS.newWordsPerDay=newPerDay;
      APP_SETTINGS.quizCount=quizCount;
    }
    msg.style.color='var(--success)';msg.textContent='✓ 已儲存！';
    setTimeout(()=>modal.remove(),800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};

window.editClassName=async function(cid,currentName){
  const newName=prompt(`修改班級顯示名稱（不影響系統ID）：`,currentName);
  if(newName===null)return;
  const displayName=newName.trim();
  if(!displayName){alert('名稱不能為空');return;}
  try{
    // ensure class doc exists first
    const existing=await getOne('classes',cid);
    if(existing){
      await updateOne('classes',cid,{displayName});
    } else {
      const [level,grade]=cid.split('-');
      await setOne('classes',cid,{id:cid,level,grade,displayName,createdAt:Date.now()});
      ALL_CLASSES.push({id:cid,level,grade,displayName});
    }
    // update local cache
    const cls=ALL_CLASSES.find(c=>c.id===cid);
    if(cls)cls.displayName=displayName;
    else ALL_CLASSES.push({id:cid,level:cid.split('-')[0],grade:cid.split('-')[1],displayName});
    renderClassList();
  }catch(e){alert('修改失敗：'+e.message);}
};

window.ensureClass=async function(level,grade){
  const cid=level+'-'+grade;
  let cls=ALL_CLASSES.find(c=>c.id===cid);
  if(!cls){
    await setOne('classes',cid,{id:cid,level,grade,createdAt:Date.now()});
    ALL_CLASSES.push({id:cid,level,grade,createdAt:Date.now()});
    cls={id:cid,level,grade};
  }
  fillAdminClassSelect();
  await setAdminClass(cid,false);
  adminTab('today');
  window.scrollTo({top:0,behavior:'smooth'});
};

// ── data repair: assign classId to legacy courses/words ───────
window.repairLegacyData = async function() {
  const targetClassId = document.getElementById('repair-target-class').value;
  if (!targetClassId) { alert('請選擇要指派的班級'); return; }
  const msg = document.getElementById('repair-msg');
  msg.style.color = 'var(--muted)'; msg.textContent = '掃描中...';

  // fetch ALL courses and words from Firebase
  const [allCourses, allWords] = await Promise.all([getAll('courses'), getAll('words')]);

  // find legacy courses (no classId or empty classId)
  const legacyCourses = allCourses.filter(c => !c.classId);
  const legacyWords = allWords.filter(w => {
    const course = allCourses.find(c => c.id === w.cid);
    return course && !course.classId;
  });

  if (!legacyCourses.length) {
    msg.style.color = 'var(--success)';
    msg.textContent = '✓ 沒有發現舊格式課程，無需修復！';
    return;
  }

  msg.textContent = `找到 ${legacyCourses.length} 個舊課程、${legacyWords.length} 個單字，指派到「${targetClassId}」中...`;

  // ensure target class exists
  let cls = ALL_CLASSES.find(c => c.id === targetClassId);
  if (!cls) {
    const [level, grade] = targetClassId.split('-');
    await setOne('classes', targetClassId, { id:targetClassId, level, grade, createdAt: Date.now() });
    ALL_CLASSES.push({ id:targetClassId, level, grade });
  }

  // batch update courses
  await Promise.all(legacyCourses.map(c => {
    const existingIds=Array.isArray(c.classIds)?c.classIds:[];
    const newClassIds=[...new Set([...existingIds,targetClassId])];
    return updateOne('courses', c.id, { classId: targetClassId, classIds: newClassIds });
  }));

  // reload AC to reflect changes
  const refreshed = await getAll('courses');
  AC = refreshed.sort((a,b) => (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  AW = allWords.sort((a,b) => (a.createdAt||0)-(b.createdAt||0));

  msg.style.color = 'var(--success)';
  msg.textContent = `✓ 完成！已將 ${legacyCourses.length} 個課程（${legacyWords.length} 個單字）指派到「${targetClassId}」`;

  // refresh class list counts
  renderClassList();
};

// ── words / courses (admin) ───────────────────────────────────
function updateFC(){
  const sel=document.getElementById('filter-course');if(!sel)return;
  const cur=sel.value;sel.innerHTML='<option value="">所有課程</option>';
  AC.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name+(CURRENT_CLASS?'':' ('+( ALL_CLASSES.find(x=>x.id===c.classId)||{level:'?',grade:'?'}).level+')');sel.appendChild(o);});
  sel.value=cur;
}
function updateIC(){
  const sel=document.getElementById('import-course');if(!sel)return;
  sel.innerHTML='';
  AC.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name;sel.appendChild(o);});
}
// Pre-warm syllable cache for a list of words (local, instant)
function prefetchSyllables(words){
  words.forEach(w=>getSyllables(w));
  return Promise.resolve();
}

window._wordGroupCollapsed = window._wordGroupCollapsed || {};
window._wordSelection = window._wordSelection || new Set(); // persistent selection across collapse/expand
window.toggleWordGroup=function(cid){
  const cur = window._wordGroupCollapsed[cid] !== false;
  window._wordGroupCollapsed[cid] = !cur;
  renderWords();
};
window._lastFilteredWords = []; // words currently matching filter (for select-all)
window.renderWords=function(){
  const q=(document.getElementById('search-word')?.value||'').toLowerCase();
  const fc=document.getElementById('filter-course')?.value||'';
  const list=document.getElementById('word-list');list.innerHTML='';
  const f=AW.filter(w=>(!q||w.en.toLowerCase().includes(q)||w.zh.includes(q))&&(!fc||w.cid===fc));
  window._lastFilteredWords = f;
  if(!f.length){list.innerHTML='<p class="text-muted text-sm" style="padding:10px 0">無符合單字</p>';updateBatchBar();return;}
  prefetchSyllables(f.map(w=>w.en));
  const sel=window._wordSelection;
  // Group words by course
  const groups=new Map();
  f.forEach(w=>{ if(!groups.has(w.cid))groups.set(w.cid,[]); groups.get(w.cid).push(w); });
  const orderedCids=AC.map(c=>c.id).filter(cid=>groups.has(cid));
  groups.forEach((_,cid)=>{ if(!orderedCids.includes(cid))orderedCids.push(cid); });
  const forceExpand = !!q || !!fc;

  orderedCids.forEach(cid=>{
    const ws=groups.get(cid);
    const c=AC.find(x=>x.id===cid);
    const cname=c?c.name:'(未分類)';
    const collapsed = forceExpand ? false : (window._wordGroupCollapsed[cid] !== false);
    const groupSelCount = ws.filter(w=>sel.has(w.id)).length;
    const allSel = groupSelCount===ws.length && ws.length>0;
    const someSel = groupSelCount>0 && !allSel;
    const header=document.createElement('div');
    header.style.cssText='display:flex;align-items:center;gap:8px;padding:10px 8px;background:var(--bg);border-radius:8px;margin-top:8px;cursor:pointer;border:1px solid var(--border)';
    header.onclick=(e)=>{ if(e.target.classList.contains('grp-cb'))return; toggleWordGroup(cid); };
    const cb=document.createElement('input');cb.type='checkbox';cb.className='grp-cb';cb.checked=allSel;cb.indeterminate=someSel;cb.dataset.cid=cid;
    cb.style.cssText='width:16px;height:16px;flex-shrink:0;cursor:pointer;accent-color:var(--brand)';
    cb.onclick=(e)=>{e.stopPropagation();toggleGroupSelect(cid,cb.checked);};
    header.appendChild(cb);
    const rest=document.createElement('div');rest.style.cssText='display:flex;align-items:center;gap:8px;flex:1';
    rest.innerHTML=`<span style="flex-shrink:0;font-size:13px;color:var(--muted);transition:transform .15s;transform:rotate(${collapsed?'0':'90'}deg)">▸</span>
      <span class="bold text-sm" style="flex:1">${cname}</span>
      <span class="text-muted" style="font-size:12px">${groupSelCount>0?groupSelCount+'/':''}${ws.length} 字</span>`;
    header.appendChild(rest);
    list.appendChild(header);
    if(collapsed)return;
    ws.forEach(w=>{
      const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:8px;padding:9px 0 9px 24px;border-bottom:1px solid var(--border)';
      const wcb=document.createElement('input');wcb.type='checkbox';wcb.className='word-cb';wcb.checked=sel.has(w.id);
      wcb.dataset.id=w.id;wcb.dataset.cid=w.cid;
      wcb.style.cssText='width:16px;height:16px;flex-shrink:0;cursor:pointer;accent-color:var(--brand)';
      wcb.onchange=()=>{ if(wcb.checked)sel.add(w.id);else sel.delete(w.id); updateBatchBar(); updateGroupHeaderCount(cid); };
      row.appendChild(wcb);
      const body=document.createElement('div');body.style.cssText='flex:1';
      body.innerHTML=`<div class="flex gap8" style="align-items:center"><span class="en-word bold text-sm" data-word="${w.en.replace(/"/g,'&quot;')}">${w.en}</span><span class="tag tag-a" style="font-size:11px">${w.pos||''}</span></div><div class="text-muted" style="font-size:12px">${w.zh}</div>`;
      row.appendChild(body);
      const editBtn=document.createElement('button');editBtn.className='btn btn-sm';editBtn.style.flexShrink='0';editBtn.textContent='編輯';editBtn.onclick=()=>editWord(w.id);
      const delBtn=document.createElement('button');delBtn.className='btn btn-sm';delBtn.style.cssText='color:var(--danger);border-color:var(--danger);flex-shrink:0';delBtn.textContent='刪除';delBtn.onclick=()=>deleteWord(w.id);
      row.appendChild(editBtn);row.appendChild(delBtn);
      list.appendChild(row);
      const sp=row.querySelector('.en-word');
      const parts=getSyllables(w.en);
      if(parts.length>1) sp.innerHTML=syllableHTML(parts,'14px');
    });
  });
  updateBatchBar();
};
function updateGroupHeaderCount(cid){
  // Update the group header checkbox state + count label inline (no full re-render)
  const ws=(window._lastFilteredWords||[]).filter(w=>w.cid===cid);
  const sel=window._wordSelection;
  const count=ws.filter(w=>sel.has(w.id)).length;
  const allSel=count===ws.length&&ws.length>0;
  const grpCb=document.querySelector(`.grp-cb[data-cid="${cid}"]`);
  if(grpCb){ grpCb.checked=allSel; grpCb.indeterminate=count>0&&!allSel; }
}
window.expandAllGroups=function(expand){
  AC.forEach(c=>{ window._wordGroupCollapsed[c.id]=expand?false:true; });
  renderWords();
};
window.toggleGroupSelect=function(cid,checked){
  const sel=window._wordSelection;
  const ws=(window._lastFilteredWords||[]).filter(w=>w.cid===cid);
  ws.forEach(w=>{ if(checked)sel.add(w.id);else sel.delete(w.id); });
  renderWords();
};
window.updateBatchBar=function(){
  const sel=window._wordSelection;
  const total=(window._lastFilteredWords||[]).length;
  const count=sel.size;
  const bar=document.getElementById('batch-bar');
  const allCb=document.getElementById('select-all-cb');
  if(!bar)return;
  bar.style.display=count>0?'flex':'none';
  if(count>0)document.getElementById('batch-count').textContent='已選 '+count+' 個';
  if(allCb){allCb.indeterminate=count>0&&count<total;allCb.checked=total>0&&count===total;}
};
window.toggleSelectAll=function(cb){
  const sel=window._wordSelection;
  const f=window._lastFilteredWords||[];
  if(cb.checked) f.forEach(w=>sel.add(w.id));
  else f.forEach(w=>sel.delete(w.id));
  renderWords();
};
window.deleteWord=async function(id){if(!confirm('確定刪除此單字？'))return;await delOne('words',id);AW=AW.filter(w=>w.id!==id);if(window._wordSelection)window._wordSelection.delete(id);window.renderWords();};

window.editWord=function(id){
  const w=AW.find(x=>x.id===id); if(!w) return;
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:400px">
    <div class="bold mb12">✏️ 編輯單字</div>
    <label>英文</label><input id="edit-en" value="${w.en||''}" class="mb8"/>
    <label>中文</label><input id="edit-zh" value="${w.zh||''}" class="mb8"/>
    <label>詞性</label><input id="edit-pos" value="${w.pos||''}" placeholder="例：n. / vt. / adj." class="mb8"/>
    <label>例句</label><textarea id="edit-ex" rows="2" style="margin-bottom:10px">${w.ex||''}</textarea>
    <label>音標（選填）</label><input id="edit-phonetic" value="${w.phonetic||''}" placeholder="例：ˈæpl" class="mb8"/>
    <div class="flex gap8 mt8">
      <button class="btn btn-p" style="flex:1" onclick="saveEditWord('${id}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="edit-word-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
};

window.saveEditWord=async function(id,btn){
  const modal=btn.closest('[style*=fixed]');
  const en=modal.querySelector('#edit-en').value.trim();
  const zh=modal.querySelector('#edit-zh').value.trim();
  const pos=modal.querySelector('#edit-pos').value.trim();
  const ex=modal.querySelector('#edit-ex').value.trim();
  const phonetic=modal.querySelector('#edit-phonetic').value.trim();
  const msg=modal.querySelector('#edit-word-msg');
  if(!en||!zh){msg.style.color='var(--danger)';msg.textContent='英文和中文為必填';return;}
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    const updated={en,zh,pos,ex,phonetic};
    await updateOne('words',id,updated);
    const w=AW.find(x=>x.id===id);
    if(w) Object.assign(w,updated);
    msg.style.color='var(--success)';msg.textContent='✓ 已儲存！';
    setTimeout(()=>{modal.remove();window.renderWords();},600);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};
window.deleteSelected=async function(){
  const sel=window._wordSelection||new Set();
  // Safety: only delete ids that exist in current AW (avoid cross-class stale ids)
  const validIds=new Set(AW.map(w=>w.id));
  const ids=[...sel].filter(id=>validIds.has(id));
  if(!ids.length)return;
  if(!confirm('確定刪除選取的 '+ids.length+' 個單字？'))return;
  await Promise.all(ids.map(id=>delOne('words',id)));
  AW=AW.filter(w=>!ids.includes(w.id));
  sel.clear();
  window.renderWords();
};
window.importWords=async function(){
  const cid=document.getElementById('import-course').value;
  const text=document.getElementById('import-text').value.trim();
  const msg=document.getElementById('import-msg');
  if(!cid||!text){msg.innerHTML='<div class="notice notice-i">請選擇課程並輸入單字</div>';return;}
  const rows=[];
  const isPipe=text.includes('|');
  const isContinuous=/\d+[a-zA-Z]/.test(text)&&!text.includes('\n');
  if(isContinuous){
    text.split(/(?=\d+[a-zA-Z(（])/).forEach(part=>{
      if(!part.trim())return;
      const noNum=part.replace(/^\d+/,'').trim();
      const posMatch=noNum.match(/((?:vi\.|vt\.|n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|int\.)[^　\u4e00-\u9fff]*)/);
      if(posMatch){const posIdx=noNum.indexOf(posMatch[0]);const en=noNum.slice(0,posIdx).trim();const pos=posMatch[0].trim();const zh=noNum.slice(posIdx+posMatch[0].length).trim();if(en&&zh)rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en,zh,pos,ex:'',cid,createdAt:Date.now()});}
      else{const zhStart=noNum.search(/[\u4e00-\u9fff（(]/);if(zhStart>0){const en=noNum.slice(0,zhStart).trim();const zh=noNum.slice(zhStart).trim();if(en&&zh)rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en,zh,pos:'',ex:'',cid,createdAt:Date.now()});}}
    });
  } else if(isPipe){
    text.split('\n').forEach(line=>{if(!line.trim())return;const p=line.split('|').map(s=>s.trim());if(p.length<2||!p[0])return;rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en:p[0],zh:p[1],pos:p[2]||'',ex:p[3]||'',phonetic:p[4]||'',cid,createdAt:Date.now()});});
  } else {
    text.split('\n').forEach(line=>{const p=line.split(',').map(s=>s.trim());if(p.length<2||!p[0])return;const ex=p.slice(3).join(',').trim();rows.push({id:'w'+Date.now()+Math.random().toString(36).slice(2,7),en:p[0],zh:p[1],pos:p[2]||'',ex,cid,createdAt:Date.now()});});
  }
  if(!rows.length){msg.innerHTML='<div class="notice notice-i">沒有可匯入的資料</div>';return;}
  // 檢查重複：同一課程內已有相同英文單字
  const duplicates=rows.filter(r=>AW.some(w=>w.cid===cid&&w.en.toLowerCase()===r.en.toLowerCase()));
  const newRows=rows.filter(r=>!AW.some(w=>w.cid===cid&&w.en.toLowerCase()===r.en.toLowerCase()));
  if(duplicates.length&&!newRows.length){
    msg.innerHTML=`<div class="notice notice-i">⚠️ 全部 ${duplicates.length} 個單字在此課程中已存在（${duplicates.map(r=>r.en).join('、')}），未匯入任何單字。</div>`;
    return;
  }
  if(duplicates.length){
    const go=confirm(`以下 ${duplicates.length} 個單字在此課程中已存在，將略過不匯入：
${duplicates.map(r=>r.en).join('、')}

繼續匯入其餘 ${newRows.length} 個單字？`);
    if(!go) return;
  }
  try{await Promise.all(newRows.map(r=>setOne('words',r.id,r)));AW=[...AW,...newRows];document.getElementById('import-text').value='';
  msg.innerHTML=`<div class="notice notice-s">✓ 成功匯入 ${newRows.length} 個單字${duplicates.length?' （略過 '+duplicates.length+' 個重複）':''}！</div>`;window.renderWords();}
  catch(e){msg.innerHTML=`<div class="notice notice-e">匯入失敗：${e.message}</div>`;}
};
window.toggleBox=function(id){const b=document.getElementById(id);b.style.display=b.style.display==='none'?'block':'none';};
window.addCourse=async function(inputId){
  const inp=document.getElementById(inputId);const name=inp.value.trim();if(!name)return;
  const classId=CURRENT_CLASS?.id||'';
  const id='c'+Date.now();
  try{
    await setOne('courses',id,{id,name,classId,classIds:classId?[classId]:[],createdAt:Date.now()});
    AC.push({id,name,classId,classIds:classId?[classId]:[],createdAt:Date.now()});inp.value='';
    window.toggleBox(inputId==='nc1-name'?'nc1':'nc2');
    updateIC();updateFC();renderAdminCourses();
  }catch(e){alert('新增失敗：'+e.message);}
};
let courseGroupMode='none'; // 'none' | 'class' | 'category'
let collapsedGroups=new Set();
window.setCourseGroupMode=function(mode){
  courseGroupMode=mode;
  collapsedGroups=new Set();
  renderAdminCourses();
};
window.diagnoseCourseClasses=async function(){
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:520px;max-height:88vh;overflow-y:auto">
    <div class="bold mb4">⚠️ 課程班級指派診斷</div>
    <div class="text-muted mb8" style="font-size:13px">輸入班級 ID（如 <code>高中-高二</code>），列出所有被指派到該班的課程。</div>
    <div class="flex gap8 mb8">
      <input id="diag-class-input" class="mb0" placeholder="輸入班級 ID，例如：高中-高二" style="flex:1;font-size:13px"/>
      <button class="btn btn-p btn-sm" onclick="runDiag()">查詢</button>
    </div>
    <button class="btn btn-sm mb12" style="width:100%;background:#fef3c7;border-color:#fbbf24;color:#92400e" onclick="repairLegacyClassId()">🔧 一鍵修復舊欄位（classId 殘留問題）</button>
    <div id="diag-body"></div>
    <div id="repair-result" style="margin-top:8px;font-size:13px"></div>
    <button class="btn mt12" style="width:100%" onclick="this.closest('[style*=fixed]').remove()">關閉</button>
  </div>`;
  document.body.appendChild(modal);
  const allCourses=await getAll('courses');
  const allClasses=await getAll('classes');
  window.runDiag=async function(){
    const filterCid=(modal.querySelector('#diag-class-input').value||'').trim();
    const body=modal.querySelector('#diag-body');
    body.innerHTML='<div class="loading">掃描中...</div>';
    let matched=[];
    allCourses.forEach(c=>{
      // 分開處理新舊欄位，讓顯示更清楚
      const newIds=Array.isArray(c.classIds)?c.classIds:[];
      const legacyId=typeof c.classId==='string'&&c.classId?c.classId:null;
      // 合併去重
      const allIds=[...new Set([...newIds,...(legacyId?[legacyId]:[])])];
      if(filterCid){
        if(allIds.includes(filterCid)) matched.push({c,newIds,legacyId,allIds});
      } else {
        if(allIds.length) matched.push({c,newIds,legacyId,allIds});
      }
    });
    if(!matched.length){
      body.innerHTML=`<div style="color:var(--success);font-weight:600;padding:8px 0">✅ ${filterCid?'「'+filterCid+'」沒有被指派任何課程。':'所有課程都沒有班級指派。'}</div>`;
      return;
    }
    let html=`<div style="font-size:13px;margin-bottom:10px;color:#374151">找到 <strong>${matched.length}</strong> 個課程被指派到「${filterCid||'（全部）'}」：</div>`;
    matched.forEach(({c,newIds,legacyId,allIds})=>{
      const newLabels=newIds.map(id=>{const cls=allClasses.find(x=>x.id===id);return`<span style="background:#e0f2fe;color:#0369a1;padding:1px 6px;border-radius:4px;font-size:11px;margin-right:3px">${cls?.displayName||id}</span>`;}).join('');
      const legacyBadge=legacyId?`<div style="margin-top:3px"><span style="font-size:10px;color:#6b7280">舊欄位 classId：</span><span style="background:#fef3c7;color:#92400e;padding:1px 6px;border-radius:4px;font-size:11px">${legacyId}</span></div>`:'';
      const hasConflict=legacyId&&!newIds.includes(legacyId);
      html+=`<div style="border:1px solid ${hasConflict?'#fbbf24':'#e5e7eb'};border-radius:8px;padding:10px 12px;margin-bottom:6px;background:${hasConflict?'#fffbeb':'#fff'}">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div style="flex:1">
            <div class="bold text-sm">${c.name}</div>
            <div style="margin-top:4px">${newLabels||'<span style="font-size:11px;color:#9ca3af">（classIds 陣列為空）</span>'}</div>
            ${legacyBadge}
            ${hasConflict?`<div style="color:#dc2626;font-size:11px;margin-top:4px">⚠️ 舊欄位 classId 未同步到 classIds 陣列，可能造成誤顯示</div>`:''}
          </div>
          <button class="btn btn-sm" style="flex-shrink:0;font-size:12px" onclick="manageCourseClasses('${c.id}');this.closest('[style*=fixed]').remove()">✏️ 修改</button>
        </div>
      </div>`;
    });
    body.innerHTML=html;
  };
  window.repairLegacyClassId=async function(){
    const result=modal.querySelector('#repair-result');
    result.style.color='var(--muted)';result.textContent='掃描中...';
    const freshCourses=await getAll('courses'); // 每次修復前重新撈
    let fixed=0,skipped=0;
    for(const c of freshCourses){
      const hasNewIds=Array.isArray(c.classIds)&&c.classIds.length>0;
      const hasLegacy=typeof c.classId==='string'&&c.classId;
      if(hasLegacy&&!hasNewIds){
        await updateOne('courses',c.id,{classIds:[],classId:null});
        fixed++;
      } else if(hasLegacy&&hasNewIds&&!c.classIds.includes(c.classId)){
        await updateOne('courses',c.id,{classId:c.classIds[0]||null});
        fixed++;
      } else {
        skipped++;
      }
    }
    result.style.color='var(--success)';
    result.textContent=`✅ 修復完成：清除 ${fixed} 個課程的舊欄位，${skipped} 個無需修正。請重新整理頁面。`;
  };
  // 自動帶入目前班級
  if(CURRENT_CLASS){
    modal.querySelector('#diag-class-input').value=CURRENT_CLASS.id;
    window.runDiag();
  }
};
// Infer a course category (教材系列) from its name. Used as default when no
// explicit category set. Strategy: take the leading non-numeric prefix.
function inferCourseCategory(name){
  if(!name) return '其他';
  let n=name.trim();
  // Cut at a lesson/unit marker (L4, U44, "Unit 4", "Lesson 1", "第N課").
  // Everything before the marker is the series name.
  const markerMatch=n.match(/\s*(?:[LU]\d|Unit\s*\d|Lesson\s*\d|第\s*\d+\s*課)/i);
  if(markerMatch&&markerMatch.index>0) return n.slice(0,markerMatch.index).trim();
  const m2=n.match(/^[\u4e00-\u9fa5A-Za-z0-9]{2,8}/);
  return m2?m2[0].trim():'其他';
}
// Get effective category: explicit field, else inferred
function getCourseCategory(c){
  return (c.category&&c.category.trim())?c.category.trim():inferCourseCategory(c.name);
}

function makeCourseRow(c,container,dragRef){
  const ws=AW.filter(w=>w.cid===c.id);
  const row=document.createElement('div');row.className='course-row';row.draggable=true;row.dataset.id=c.id;
  const isSA=isSuper();
  const classIds=Array.isArray(c.classIds)?c.classIds:(c.classId?[c.classId]:[]);
  const classLabels=classIds.map(cid=>{const cls=ALL_CLASSES.find(x=>x.id===cid);return cls?(cls.displayName||cls.grade):cid;}).join('、');
  const cat=getCourseCategory(c);
  const catIsCustom=!!(c.category&&c.category.trim());
  row.innerHTML=`<div style="padding:0 8px 0 2px;cursor:grab;color:var(--muted);font-size:18px;user-select:none">☰</div>
    <div class="course-main"><div class="bold text-sm">${esc(c.name)}</div>
    <div class="text-muted" style="font-size:12px">${ws.length} 個單字${classLabels?' · '+esc(classLabels):''} · <span style="color:${catIsCustom?'var(--brand)':'var(--muted)'}">📚 ${esc(cat)}</span></div></div>
    <div class="course-actions">
    ${isSA?`<button class="btn btn-sm" onclick="editCourseCategory('${c.id}')">分類</button>`:''}
    ${isSA?`<button class="btn btn-sm" onclick="editCourseName('${c.id}','${c.name.replace(/'/g,"\\'")}')">改名</button>`:''}
    <button class="btn btn-sm" onclick="manageCourseClasses('${c.id}')">指派班級</button>
    <button class="btn btn-sm" onclick="openWordSort('${c.id}')">排序單字</button>
    <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="deleteCourse('${c.id}')">刪除</button>
    </div>`;
  row.addEventListener('dragstart',e=>{dragRef.v=row;e.dataTransfer.effectAllowed='move';row.style.opacity='0.4';});
  row.addEventListener('dragend',()=>{row.style.opacity='1';document.querySelectorAll('.course-row').forEach(r=>r.style.borderTop='');});
  row.addEventListener('dragover',e=>{e.preventDefault();document.querySelectorAll('.course-row').forEach(r=>r.style.borderTop='');if(row!==dragRef.v)row.style.borderTop='2px solid var(--brand)';});
  row.addEventListener('dragleave',()=>{row.style.borderTop='';});
  row.addEventListener('drop',async e=>{e.preventDefault();row.style.borderTop='';if(!dragRef.v||dragRef.v===row)return;
    const si=AC.findIndex(x=>x.id===dragRef.v.dataset.id);const di=AC.findIndex(x=>x.id===row.dataset.id);
    const[m]=AC.splice(si,1);AC.splice(di,0,m);
    await Promise.all(AC.map((x,i)=>updateOne('courses',x.id,{sortOrder:i})));
    renderAdminCourses();updateFC();updateIC();});
  return row;
}
// 這幾個會被 HTML 上的 onclick／oninput 直接呼叫，模組裡的函式要掛到 window 才叫得到
window.renderAdminCourses=()=>renderAdminCourses();
window.renderNotebook=()=>renderNotebook();
window.finishDailyTask=()=>finishDailyTask();
window.toggleLooseCourses=function(){ window._showLoose=!window._showLoose; renderAdminCourses(); };
window.addCourseToCurrentClass=async function(id,btn){
  const cid=CURRENT_CLASS?.id; if(!cid) return;
  btn.disabled=true; btn.textContent='加入中…';
  try{
    await updateOne('courses',id,{classIds:[cid],classId:cid});
    CLASS_DATA_CACHE={};
    await loadAllForAdmin(); renderAdminCourses();
  }catch(e){ btn.disabled=false; btn.textContent='再試一次'; alert('加入失敗：'+authErrMsg(e)); }
};
async function renderAdminCourses(){
  const list=document.getElementById('admin-course-list');list.innerHTML='';
  const classLabelEl=document.getElementById('at-class-label');
  if(classLabelEl&&CURRENT_CLASS)classLabelEl.textContent=CURRENT_CLASS.level+' '+CURRENT_CLASS.grade;
  const q=(document.getElementById('course-search')?.value||'').toLowerCase().trim();
  // 分組模式：從 Firebase 載入全部課程（跨班級搜尋）
  // 非分組模式：若有選班級，只顯示當前班級的 AC；若未選班級，顯示全部 AC（含全部課程）但搜尋依名稱過濾
  const grouped = courseGroupMode!=='none';
  let baseList;
  if(grouped){
    baseList=await getAll('courses');
  } else if(CURRENT_CLASS){
    const cid=CURRENT_CLASS.id;
    baseList=AC.filter(c=>{
      if(Array.isArray(c.classIds))return c.classIds.includes(cid);
      return c.classId===cid;
    });
  } else {
    baseList=AC;
  }
  const filtered=baseList.filter(c=>!q||c.name.toLowerCase().includes(q));
  // 沒有指派給任何班的課程，在各班底下都不會出現——這裡明講有幾個，並且可以直接加進目前的班
  let loose=[];
  if(!grouped&&CURRENT_CLASS){
    loose=(await getAll('courses')).filter(c=>!(Array.isArray(c.classIds)?c.classIds.length:c.classId)).filter(c=>!q||c.name.toLowerCase().includes(q))
      .sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant',{numeric:true}));
  }
  const looseBox=()=>{
    if(!loose.length) return;
    const box=document.createElement('div'); box.className='card mb12'; box.id='loose-courses'; box.style.cssText='border-color:#fbbf24;background:#fffbeb';
    const lbl=esc(classLabel(CURRENT_CLASS));
    box.innerHTML=`<div class="bold text-sm">還有 ${loose.length} 個課程沒有指派給任何班</div>
      <div class="text-muted" style="font-size:12px;margin:4px 0 8px">教材都還在，只是沒指派的課程在各班底下不會出現，學生也背不到。可以在這裡直接加進「${lbl}」，或用上方的「批次指派課程」一次處理。</div>
      <button class="btn btn-sm" onclick="toggleLooseCourses()">${window._showLoose?'收起':'顯示這 '+loose.length+' 個課程'}</button>
      ${window._showLoose?'<div style="margin-top:8px">'+loose.map(c=>`<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #fde68a"><div style="flex:1;min-width:0;font-size:13px">${esc(c.name)}</div><button class="btn btn-sm" onclick="addCourseToCurrentClass('${c.id}',this)">加到${lbl}</button></div>`).join('')+'</div>':''}`;
    list.appendChild(box);
  };
  if(!filtered.length){
    list.innerHTML=`<p class="text-muted text-sm" style="padding:8px">${q?'找不到「'+esc(q)+'」相關課程':(CURRENT_CLASS&&!grouped?'這個班還沒有指派課程':'尚無課程')}</p>`;
    looseBox(); return;
  }
  looseBox();
  const hint=document.createElement('p');hint.className='text-muted text-sm mb8';
  hint.textContent=`共 ${filtered.length} 個課程${q?' · 搜尋：「'+q+'」':''}`;
  list.appendChild(hint);
  const dragRef={v:null};
  if(grouped){
    const groups={};
    let orderedKeys=[];
    if(courseGroupMode==='class'){
      filtered.forEach(c=>{
        const cids=Array.isArray(c.classIds)?c.classIds:(c.classId?[c.classId]:[]);
        if(!cids.length){(groups['未分類']=groups['未分類']||[]).push(c);}
        else cids.forEach(cid=>{(groups[cid]=groups[cid]||[]).push(c);});
      });
      orderedKeys=[...CLASS_PROGRESSION,'未分類'].filter(k=>groups[k]);
      Object.keys(groups).forEach(k=>{if(!orderedKeys.includes(k))orderedKeys.push(k);});
    } else { // category
      filtered.forEach(c=>{
        const cat=getCourseCategory(c);
        (groups[cat]=groups[cat]||[]).push(c);
      });
      orderedKeys=Object.keys(groups).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
    }
    orderedKeys.forEach(gkey=>{
      const courses=groups[gkey];if(!courses?.length)return;
      let label;
      if(courseGroupMode==='class'){
        const cls=ALL_CLASSES.find(c=>c.id===gkey);
        label=gkey==='未分類'?'📂 未分類':cls?(cls.displayName||cls.level+' '+cls.grade):gkey;
      } else {
        label='📚 '+gkey;
      }
      const isCollapsed=collapsedGroups.has(gkey);
      const hdr=document.createElement('div');
      hdr.style.cssText='display:flex;align-items:center;gap:8px;padding:9px 10px;cursor:pointer;background:var(--bg);border-radius:8px;margin-bottom:4px;user-select:none';
      hdr.innerHTML=`<span style="display:inline-block;transform:rotate(${isCollapsed?'-90deg':'0deg'});transition:transform 0.2s;font-size:13px">▾</span>
        <span class="bold text-sm">${label}</span>
        <span class="tag tag-b" style="font-size:11px">${courses.length} 個</span>
        ${courseGroupMode==='category'?`<button class="btn btn-sm" style="margin-left:auto;flex-shrink:0;font-size:11px" onclick="event.stopPropagation();assignCategoryToClass('${gkey.replace(/'/g,"\\'")}')">整類指派 →</button>`:''}`;
      hdr.onclick=(e)=>{if(e.target.tagName==='BUTTON')return;collapsedGroups.has(gkey)?collapsedGroups.delete(gkey):collapsedGroups.add(gkey);renderAdminCourses();};
      list.appendChild(hdr);
      if(!isCollapsed){
        const grp=document.createElement('div');grp.style.cssText='margin-bottom:10px;padding-left:10px;border-left:3px solid var(--border)';
        courses.forEach(c=>grp.appendChild(makeCourseRow(c,grp,dragRef)));
        list.appendChild(grp);
      }
    });
  } else {
    filtered.forEach(c=>list.appendChild(makeCourseRow(c,list,dragRef)));
  }
}

window.openWordSort=function(cid){
  const course=AC.find(c=>c.id===cid); if(!course) return;
  let words=AW.filter(w=>w.cid===cid).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:420px;max-height:85vh;display:flex;flex-direction:column">
    <div class="flex gap8 mb12" style="justify-content:space-between;align-items:center">
      <div class="bold">📋 ${course.name} 單字排序</div>
      <span class="text-muted text-sm">☰ 拖曳排序</span>
    </div>
    <div id="word-sort-list" style="overflow-y:auto;flex:1;border:1px solid var(--border);border-radius:8px;padding:4px"></div>
    <div class="flex gap8 mt12">
      <button class="btn btn-p" style="flex:1" onclick="saveWordSort('${cid}',this)">儲存順序</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="word-sort-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
  // populate sortable list
  const sortList=modal.querySelector('#word-sort-list');
  let wDragSrc=null;
  words.forEach(w=>{
    const item=document.createElement('div');
    item.style.cssText='display:flex;align-items:center;gap:8px;padding:8px;border-bottom:1px solid var(--border);cursor:default;background:#fff;border-radius:4px';
    item.dataset.id=w.id;item.draggable=true;
    item.innerHTML=`<div style="cursor:grab;color:var(--muted);font-size:16px;user-select:none;flex-shrink:0">☰</div>
      <div style="flex:1"><div class="bold text-sm">${w.en}</div><div class="text-muted" style="font-size:12px">${w.zh}</div></div>
      <span class="tag tag-a" style="font-size:11px;flex-shrink:0">${w.pos||''}</span>`;
    item.addEventListener('dragstart',e=>{wDragSrc=item;e.dataTransfer.effectAllowed='move';item.style.opacity='0.4';});
    item.addEventListener('dragend',()=>{item.style.opacity='1';sortList.querySelectorAll('div[draggable]').forEach(r=>r.style.borderTop='');});
    item.addEventListener('dragover',e=>{e.preventDefault();sortList.querySelectorAll('div[draggable]').forEach(r=>r.style.borderTop='');if(item!==wDragSrc)item.style.borderTop='2px solid var(--brand)';});
    item.addEventListener('dragleave',()=>{item.style.borderTop='';});
    item.addEventListener('drop',e=>{e.preventDefault();item.style.borderTop='';if(!wDragSrc||wDragSrc===item)return;const parent=sortList;const items=[...parent.children];const srcIdx=items.indexOf(wDragSrc);const dstIdx=items.indexOf(item);parent.insertBefore(wDragSrc,dstIdx>srcIdx?item.nextSibling:item);});
    sortList.appendChild(item);
  });
};

window.saveWordSort=async function(cid,btn){
  const modal=btn.closest('[style*=fixed]');
  const items=[...modal.querySelectorAll('#word-sort-list div[draggable]')];
  const msg=modal.querySelector('#word-sort-msg');
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    await Promise.all(items.map((item,i)=>{
      const w=AW.find(x=>x.id===item.dataset.id);
      if(w) w.sortOrder=i;
      return updateOne('words',item.dataset.id,{sortOrder:i});
    }));
    // re-sort AW for this course
    AW.sort((a,b)=>{
      if(a.cid!==b.cid) return 0;
      return (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0);
    });
    msg.style.color='var(--success)';msg.textContent='✓ 順序已儲存！';
    setTimeout(()=>modal.remove(),800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};
window.editCourseCategory=async function(cid){
  const c=AC.find(x=>x.id===cid)||(await getAll('courses')).find(x=>x.id===cid);
  if(!c)return;
  const cur=getCourseCategory(c);
  const inferred=inferCourseCategory(c.name);
  const val=prompt(`設定「${c.name}」的分類\n\n（留空 = 自動推斷為「${inferred}」）`, c.category||'');
  if(val===null)return; // cancelled
  const trimmed=val.trim();
  await updateOne('courses',cid,{category:trimmed});
  const local=AC.find(x=>x.id===cid); if(local)local.category=trimmed;
  renderAdminCourses();
};

// Batch assign: pick ONE class, then check MULTIPLE courses → assign all at once
window.openBatchAssign=async function(){
  const allCourses=await getAll('courses');
  const classOpts=CLASS_PROGRESSION.map(cid=>{
    const c=ALL_CLASSES.find(x=>x.id===cid);
    return `<option value="${cid}">${c?(c.displayName||c.level+' '+c.grade):cid}</option>`;
  }).join('');
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  // group courses by category for easy multi-select
  const byCat={};
  allCourses.forEach(c=>{const cat=getCourseCategory(c);(byCat[cat]=byCat[cat]||[]).push(c);});
  const catKeys=Object.keys(byCat).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:480px;max-height:88vh;display:flex;flex-direction:column">
    <div class="bold mb4">📦 批次指派課程</div>
    <div class="text-muted mb12" style="font-size:13px">選擇目標班級，勾選要指派的課程，一次完成。</div>
    <label style="font-size:13px;font-weight:600">目標班級</label>
    <select id="batch-target-class" class="mb12">${classOpts}</select>
    <div class="flex gap8 mb8">
      <input id="batch-course-search" class="mb0" placeholder="🔍 篩選課程..." style="flex:1;font-size:13px" oninput="filterBatchCourses(this.value)"/>
      <button class="btn btn-sm" onclick="toggleAllBatchCourses(true)">全選</button>
      <button class="btn btn-sm" onclick="toggleAllBatchCourses(false)">清除</button>
    </div>
    <div id="batch-course-list" style="overflow-y:auto;flex:1;border:1px solid var(--border);border-radius:8px;padding:6px;min-height:200px">
      ${catKeys.map(cat=>`
        <div style="margin-bottom:6px">
          <div style="display:flex;align-items:center;gap:6px;padding:6px 8px;background:var(--bg);border-radius:6px">
            <input type="checkbox" class="batch-cat-cb" data-cat="${cat.replace(/"/g,'&quot;')}" style="width:15px;height:15px;accent-color:var(--brand)" onchange="toggleBatchCategory(this)"/>
            <span class="bold text-sm" style="flex:1">📚 ${cat}</span>
            <span class="text-muted" style="font-size:11px">${byCat[cat].length} 課</span>
          </div>
          ${byCat[cat].map(c=>`
            <label class="batch-course-item" data-name="${c.name.toLowerCase().replace(/"/g,'&quot;')}" data-cat="${cat.replace(/"/g,'&quot;')}" style="display:flex;align-items:center;gap:8px;padding:6px 8px 6px 24px;cursor:pointer;font-size:13px">
              <input type="checkbox" class="batch-course-cb" data-id="${c.id}" style="width:15px;height:15px;accent-color:var(--brand)"/>
              <span style="flex:1">${c.name}</span>
              <span class="text-muted" style="font-size:11px">${(c.wordCount!=null?c.wordCount:'')}</span>
            </label>`).join('')}
        </div>`).join('')}
    </div>
    <div id="batch-msg" style="font-size:13px;margin-top:8px"></div>
    <div class="flex gap8 mt8">
      <button class="btn btn-p" style="flex:1" onclick="runBatchAssign(this)">指派選取課程</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
};
window.filterBatchCourses=function(q){
  q=(q||'').toLowerCase().trim();
  document.querySelectorAll('.batch-course-item').forEach(el=>{
    el.style.display=(!q||el.dataset.name.includes(q))?'flex':'none';
  });
};
window.toggleAllBatchCourses=function(checked){
  document.querySelectorAll('.batch-course-cb').forEach(cb=>{
    const item=cb.closest('.batch-course-item');
    if(item&&item.style.display!=='none') cb.checked=checked;
  });
  document.querySelectorAll('.batch-cat-cb').forEach(cb=>cb.checked=checked);
};
window.toggleBatchCategory=function(cb){
  const cat=cb.dataset.cat;
  document.querySelectorAll(`.batch-course-cb`).forEach(c=>{
    const item=c.closest('.batch-course-item');
    if(item&&item.dataset.cat===cat) c.checked=cb.checked;
  });
};
window.runBatchAssign=async function(btn){
  const modal=btn.closest('[style*=fixed]');
  const targetCid=modal.querySelector('#batch-target-class').value;
  const checked=[...modal.querySelectorAll('.batch-course-cb:checked')];
  const msg=modal.querySelector('#batch-msg');
  if(!targetCid){msg.style.color='var(--danger)';msg.textContent='請選擇目標班級';return;}
  if(!checked.length){msg.style.color='var(--danger)';msg.textContent='請至少勾選一個課程';return;}
  msg.style.color='var(--muted)';msg.textContent=`指派中... 0/${checked.length}`;
  const allCourses=await getAll('courses');
  let done=0;
  for(const cb of checked){
    const cid=cb.dataset.id;
    const c=allCourses.find(x=>x.id===cid);
    if(!c)continue;
    const existing=Array.isArray(c.classIds)?c.classIds:(c.classId?[c.classId]:[]);
    if(!existing.includes(targetCid)){
      const newIds=[...existing,targetCid];
      await updateOne('courses',cid,{classIds:newIds,classId:null});
      const local=AC.find(x=>x.id===cid); if(local){local.classIds=newIds;}
    }
    done++; msg.textContent=`指派中... ${done}/${checked.length}`;
  }
  const cls=ALL_CLASSES.find(x=>x.id===targetCid);
  msg.style.color='var(--success)';
  msg.textContent=`✅ 已將 ${checked.length} 個課程指派給「${cls?(cls.displayName||cls.level+' '+cls.grade):targetCid}」`;
  setTimeout(()=>{modal.remove();renderAdminCourses();},1200);
};

// Assign an entire category to a class (from the category group header)
window.assignCategoryToClass=async function(category){
  const allCourses=await getAll('courses');
  const inCat=allCourses.filter(c=>getCourseCategory(c)===category);
  if(!inCat.length){alert('此分類沒有課程');return;}
  const classOpts=CLASS_PROGRESSION.map(cid=>{
    const c=ALL_CLASSES.find(x=>x.id===cid);
    return `${cid} = ${c?(c.displayName||c.level+' '+c.grade):cid}`;
  }).join('\n');
  const targetCid=prompt(`將「${category}」分類的 ${inCat.length} 個課程指派給哪個班級？\n\n請輸入班級 ID：\n${classOpts}`);
  if(!targetCid)return;
  const cls=ALL_CLASSES.find(x=>x.id===targetCid.trim());
  if(!cls&&!CLASS_PROGRESSION.includes(targetCid.trim())){alert('找不到此班級 ID');return;}
  const tid=targetCid.trim();
  let done=0;
  for(const c of inCat){
    const existing=Array.isArray(c.classIds)?c.classIds:(c.classId?[c.classId]:[]);
    if(!existing.includes(tid)){
      const newIds=[...existing,tid];
      await updateOne('courses',c.id,{classIds:newIds,classId:null});
      const local=AC.find(x=>x.id===c.id); if(local){local.classIds=newIds;}
    }
    done++;
  }
  alert(`✅ 已將「${category}」的 ${inCat.length} 個課程指派給「${cls?(cls.displayName||cls.level+' '+cls.grade):tid}」`);
  renderAdminCourses();
};

window.manageCourseClasses=async function(cid){
  const course=AC.find(c=>c.id===cid);if(!course)return;
  // get all existing classes
  const allClasses=await getAll('classes');
  // also add all from CLASS_STRUCTURE that might not exist yet
  const allClassIds=[];
  Object.entries(CLASS_STRUCTURE).forEach(([level,grades])=>{
    grades.forEach(grade=>allClassIds.push({id:level+'-'+grade,label:level+' '+grade}));
  });
  // current assigned classes
  const currentIds=Array.isArray(course.classIds)?course.classIds:(course.classId?[course.classId]:[]);
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  const currentLabels=currentIds.map(id=>{const cls=allClasses.find(c=>c.id===id);return cls?.displayName||id;});
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:380px;max-height:85vh;overflow-y:auto">
    <div class="bold mb8">📚 指派課程到班級</div>
    <div class="text-muted mb12" style="font-size:13px">課程「${course.name}」可同時指派給多個班級</div>
    ${currentIds.length?`<div style="background:#fef3c7;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px"><div class="bold mb4" style="color:#92400e">⚠️ 目前已指派的班級</div><div style="display:flex;flex-wrap:wrap;gap:6px">${currentIds.map((id,i)=>`<span style="display:inline-flex;align-items:center;gap:4px;background:#fff;border:1px solid #fbbf24;border-radius:6px;padding:2px 8px;font-size:12px">${currentLabels[i]}<button onclick="(function(){const cb=document.querySelector('input[data-cid=\\'${id}\\']');if(cb)cb.checked=false;this.closest('span').style.opacity='0.4';this.closest('span').style.textDecoration='line-through';}).call(this)" style="border:none;background:none;color:#dc2626;cursor:pointer;padding:0;font-size:14px;line-height:1">×</button></span>`).join('')}</div></div>`:''}

    <div style="margin-bottom:12px">
      ${Object.entries(CLASS_STRUCTURE).map(([level,grades])=>`
        <div class="bold text-sm mb8" style="color:var(--muted);margin-top:8px">${level}</div>
        ${grades.map(grade=>{
          const id=level+'-'+grade;
          const cls=allClasses.find(c=>c.id===id);
          const label=cls?.displayName||grade;
          return `<label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13px;cursor:pointer">
            <input type="checkbox" data-cid="${id}" ${currentIds.includes(id)?'checked':''} style="accent-color:var(--brand);width:16px;height:16px"/>
            ${label}
          </label>`;
        }).join('')}`).join('')}
    </div>
    <div class="flex gap8">
      <button class="btn btn-p" style="flex:1" onclick="saveCourseClasses('${cid}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="cc-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
};

window.saveCourseClasses=async function(cid,btn){
  const modal=btn.closest('[style*=fixed]');
  const checked=[...modal.querySelectorAll('input[type=checkbox]:checked')];
  const classIds=checked.map(c=>c.dataset.cid);
  const msg=modal.querySelector('#cc-msg');
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    // ensure all selected classes exist in Firebase
    const existingClasses=await getAll('classes');
    await Promise.all(classIds.map(async id=>{
      if(!existingClasses.find(c=>c.id===id)){
        const[level,grade]=id.split('-');
        await setOne('classes',id,{id,level,grade,createdAt:Date.now()});
        if(!ALL_CLASSES.find(c=>c.id===id)) ALL_CLASSES.push({id,level,grade});
      }
    }));
    // classId 舊欄位：有指派時用第一個班，沒有指派時明確設為 null 避免殘留
    const classId=classIds[0]||null;
    await updateOne('courses',cid,{classIds,classId});
    // update local AC
    const c=AC.find(x=>x.id===cid);
    if(c){c.classIds=classIds;c.classId=classId;}
    msg.style.color='var(--success)';msg.textContent=`✓ 已指派到 ${classIds.length} 個班級！`;
    setTimeout(()=>{modal.remove();renderAdminCourses();},800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;}
};

window.editCourseName=async function(id,currentName){
  const newName=prompt(`修改課程名稱：`,currentName);
  if(newName===null)return;
  const name=newName.trim();
  if(!name){alert('名稱不能為空');return;}
  try{
    await updateOne('courses',id,{name});
    const c=AC.find(x=>x.id===id);if(c)c.name=name;
    renderAdminCourses();updateIC();updateFC();
  }catch(e){alert('修改失敗：'+e.message);}
};

window.deleteCourse=async function(id){
  if(!confirm('刪除課程將同時刪除所有相關單字，確定繼續？'))return;
  const ws=AW.filter(w=>w.cid===id);
  await Promise.all([delOne('courses',id),...ws.map(w=>delOne('words',w.id))]);
  AC=AC.filter(c=>c.id!==id);AW=AW.filter(w=>w.cid!==id);
  renderAdminCourses();updateFC();updateIC();window.renderWords();
};

// ── student progress (admin) ──────────────────────────────────
// ── core promote/demote helper (used by individual + batch) ──
// prefetchedData: optional {allCourses, allWords} to avoid repeated getAll in batch mode
async function execClassTransfer(uid, fromCid, toCid, resetLearning, prefetchedData){
  const acct=await getOne('accounts',uid);
  if(!acct) throw new Error('找不到帳號 '+uid);
  const classes=acct.classes||[];
  // Bug fix: deduplicate in case student already belongs to toCid
  const newClasses=[...new Set([...classes.filter(c=>c!==fromCid),toCid])];
  if(!ALL_CLASSES.find(c=>c.id===toCid)){
    const[level,grade]=toCid.split('-');
    await setOne('classes',toCid,{id:toCid,level,grade,createdAt:Date.now()});
    ALL_CLASSES.push({id:toCid,level,grade});
  }
  await updateOne('accounts',uid,{classes:newClasses,upgradedAt:Date.now(),upgradedFrom:fromCid});
  // update user learning data
  const userData=await getOne('users',uid);
  if(userData){
    const type=CLASS_PROGRESSION.indexOf(toCid)>CLASS_PROGRESSION.indexOf(fromCid)?'upgrade':'downgrade';
    const upgradeHistory=[...(userData.upgradeHistory||[]),{from:fromCid,to:toCid,date:todayStr(),type,reset:resetLearning}];
    const updates={upgradeHistory};
    if(resetLearning){
      // use pre-fetched data if available (avoids N*getAll in batch mode)
      const allCourses=prefetchedData?.allCourses||await getAll('courses');
      const allWords=prefetchedData?.allWords||await getAll('words');
      const fromCourses=allCourses.filter(c=>Array.isArray(c.classIds)?c.classIds.includes(fromCid):c.classId===fromCid);
      const fromWordIds=new Set(allWords.filter(w=>fromCourses.some(c=>c.id===w.cid)).map(w=>w.id));
      // remove known entries for those words
      const known={...(userData.known||{})};
      fromWordIds.forEach(wid=>delete known[wid]);
      updates.known=known;
      // remove SR entries for those words (both classId_wid and wid formats)
      const sr={...(userData.sr||{})};
      fromWordIds.forEach(wid=>{delete sr[fromCid+'_'+wid];delete sr[wid];});
      updates.sr=sr;
      // remove completed courses for fromCid
      const comp=(userData.completed_courses||[]).filter(cid=>!fromCourses.some(c=>c.id===cid));
      updates.completed_courses=comp;
    }
    await updateOne('users',uid,updates);
  }
}

window.upgradeStudent=async function(uid,fromCid,toCid,btn){
  openTransferModal(uid,fromCid,toCid,'upgrade',btn);
};

window.demoteStudent=async function(uid,fromCid,toCid,btn){
  openTransferModal(uid,fromCid,toCid,'downgrade',btn);
};

function openTransferModal(uid,fromCid,toCid,type,triggerBtn){
  const fromCls=ALL_CLASSES.find(c=>c.id===fromCid)||{level:fromCid.split('-')[0],grade:fromCid.split('-')[1]};
  const toCls=ALL_CLASSES.find(c=>c.id===toCid)||{level:toCid.split('-')[0],grade:toCid.split('-')[1]};
  const fromLabel=(fromCls.level||'')+' '+(fromCls.grade||fromCid);
  const toLabel=(toCls.level||'')+' '+(toCls.grade||toCid);
  const isUp=type==='upgrade';
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:380px">
    <div class="bold mb4" style="font-size:16px">${isUp?'🎓 升級確認':'⬇️ 降級確認'}</div>
    <div class="text-muted mb12" style="font-size:13px">${fromLabel} → ${toLabel}</div>
    <div style="background:${isUp?'#f0fdf4':'#fff7ed'};border:1px solid ${isUp?'#86efac':'#fdba74'};border-radius:8px;padding:12px;margin-bottom:12px">
      <div class="bold text-sm mb8" style="color:${isUp?'#15803d':'#c2410c'}">重置學習紀錄</div>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:13px;margin-bottom:6px">
        <input type="radio" name="reset-mode" value="keep" checked style="margin-top:2px;accent-color:var(--brand)"/>
        <span><b>保留</b>原有的學習紀錄（已背單字、SR進度、已完成課程）<br><span style="color:var(--muted);font-size:11px">學生在新班級從目前進度繼續，已學單字不需重學</span></span>
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:13px">
        <input type="radio" name="reset-mode" value="reset" style="margin-top:2px;accent-color:var(--brand)"/>
        <span><b>重置</b>原班級的學習紀錄（已背單字、SR、已完成課程將清除）<br><span style="color:var(--muted);font-size:11px">積分、成就、日期紀錄、複習本會完整保留</span></span>
      </label>
    </div>
    <div class="flex gap8">
      <button class="btn btn-p" style="flex:1" id="confirm-transfer-btn">${isUp?'確認升級':'確認降級'}</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="transfer-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal);
  modal.querySelector('#confirm-transfer-btn').onclick=async function(){
    const resetLearning=modal.querySelector('input[name=reset-mode]:checked').value==='reset';
    this.disabled=true;this.textContent='處理中...';
    const msg=modal.querySelector('#transfer-msg');
    msg.style.color='var(--muted)';msg.textContent='更新中...';
    try{
      await execClassTransfer(uid,fromCid,toCid,resetLearning);
      msg.style.color='var(--success)';msg.textContent=`✅ ${isUp?'升級':'降級'}完成！`;
      setTimeout(()=>{modal.remove();window.showStudentList();window.renderStudentList();},900);
    }catch(e){
      msg.style.color='var(--danger)';msg.textContent='失敗：'+e.message;
      this.disabled=false;this.textContent=isUp?'確認升級':'確認降級';
      if(triggerBtn){triggerBtn.disabled=false;triggerBtn.textContent=isUp?'執行升級 →':'執行降級 ↓';}
    }
  };
}

window.showStudentList=function(){
  document.getElementById('stu-panel-title').textContent=CURRENT_CLASS?classLabel(CURRENT_CLASS)+' 的學生':'所有學生';
  document.getElementById('stu-back-btn').style.display='none';
  document.getElementById('stu-list-tools').style.display='block';
  document.getElementById('student-list-view').style.display='block';
  document.getElementById('student-detail-view').style.display='none';
};
window.exportGrades=async function(){
  const days=parseInt(prompt('匯出近幾天的每日任務記錄？（預設14天）','14')||'14');
  if(isNaN(days)||days<1){alert('請輸入有效天數');return;}
  const allUsers=await getAll('users');
  const accounts = window._cachedAccounts && Date.now()-window._cachedAccountsTime<120000
    ? window._cachedAccounts
    : await getAll('accounts').then(r=>{ window._cachedAccounts=r; window._cachedAccountsTime=Date.now(); return r; });
  const allCourses = AC.length ? AC : await getAll('courses');
  const allWords   = AW.length ? AW : await getAll('words');
  const students=accounts.filter(a=>a.role==='student').sort((a,b)=>a.id.localeCompare(b.id));
  // build date headers using UTC+8
  const dateHeaders=[];
  for(let i=days-1;i>=0;i--){
    const d=new Date(Date.now()+8*3600000);d.setDate(d.getDate()-i);
    dateHeaders.push(d.toISOString().slice(0,10));
  }
  // get all unique classes across all students
  const allClassIds=[...new Set(students.flatMap(s=>s.classes||[]))];
  // get all courses across all classes
  const exportCourses=allCourses.filter(c=>
    allClassIds.some(cid=>Array.isArray(c.classIds)?c.classIds.includes(cid):c.classId===cid)
  );
  const headers=['學號','姓名','班級','積分','已學單字',
    ...dateHeaders.map(d=>`${d.slice(5)} 完成率`),
    ...exportCourses.map(c=>c.name+' 進度%')];
  const rows=[headers.join(',')];
  students.forEach(s=>{
    const u=allUsers.find(x=>x.id===s.id)||{};
    const dp=u.daily_progress||{};
    const known=u.known||{};
    const stuClasses=s.classes||[];
    const classLabel=stuClasses.map(cid=>{
      const c=ALL_CLASSES.find(x=>x.id===cid);return c?(c.displayName||c.level+c.grade):'?';
    }).join('/');
    // for each date, check all student's classes for completion
    const dayVals=dateHeaders.map(ds=>{
      // check class-specific key first, then fall back to date-only key
      let best=null;
      for(const cid of stuClasses){
        const d=dp[cid+'_'+ds]||dp[ds];
        if(!best||d?.quizDone) best=d;
      }
      if(!best||(!best.quizDone&&!best.studyDone&&!best.doneIds?.length)) return '—';
      if(best.quizDone) return (best.finalPct??100)+'%';
      if(best.studyDone) return '背誦完';
      if(best.doneIds?.length) return '背誦中';
      return '未開始';
    });
    const courseVals=exportCourses.map(c=>{
      const ws=allWords.filter(w=>w.cid===c.id);
      if(!ws.length) return '0%';
      const done=ws.filter(w=>known[w.id]).length;
      return Math.round(done/ws.length*100)+'%';
    });
    const row=[s.id,s.name||'',classLabel,u.score||0,Object.keys(known).length,...dayVals,...courseVals];
    rows.push(row.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(','));
  });
  const bom='﻿';
  const blob=new Blob([bom+rows.join('\n')],{type:'text/csv;charset=utf-8'});

  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;
  a.download=`成績匯出_${todayStr()}.csv`;
  document.body.appendChild(a);a.click();
  document.body.removeChild(a);URL.revokeObjectURL(url);
};

let _stuSearchTimer=null;
window.debouncedStudentSearch=function(){
  clearTimeout(_stuSearchTimer);
  _stuSearchTimer=setTimeout(()=>renderStudentList(),250);
};
window.renderStudentList=async function(){
  const list=document.getElementById('student-list-view');
  list.innerHTML='<div class="loading">載入中...</div>';
  const today=todayStr();
  // filter controls
  const isSuperAdminView = isSuper();
  const assignedClassesView = CU.assignedClasses || [];
  const filterClass=CURRENT_CLASS?.id||document.getElementById('filter-stu-class')?.value||'';
  const filterFrom=document.getElementById('filter-date-from')?.value||'';
  const filterTo=document.getElementById('filter-date-to')?.value||today;
  const filterIncomplete=document.getElementById('filter-incomplete')?.checked||false;
  const filterSearch=(document.getElementById('filter-stu-search')?.value||'').toLowerCase().trim();
  const filterSort=document.getElementById('filter-stu-sort')?.value||'score';
  // 依選擇的班級計算今日單字（若未選擇班級，用第一個有指派的班）
  const targetCid = filterClass || (CU.assignedClasses?.[0]) || CURRENT_CLASS?.id || '';
  // 若 CLASS_DATA_CACHE 沒有該班，先載入
  if(targetCid && !CLASS_DATA_CACHE[targetCid]){
    const [cs2, ws2, sDoc2, pDoc2] = await Promise.all([
      getAll('courses'), getAll('words'),
      getOne('class_settings', targetCid),
      getOne('daily_plan', targetCid+'_'+today)
    ]);
    const cAC = cs2.filter(c=>{
      if(Array.isArray(c.classIds)) return c.classIds.includes(targetCid);
      if(c.classIds===undefined) return c.classId===targetCid;
      return false;
    }).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
    const cAW = ws2.filter(w=>cAC.some(c=>c.id===w.cid)).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
    const cSettings = sDoc2 ? {newWordsPerDay:sDoc2.newWordsPerDay||20, startDate:sDoc2.startDate||today, dailyLimit:sDoc2.dailyLimit||20} : {newWordsPerDay:20, startDate:today, dailyLimit:20};
    cSettings.todayPlan = pDoc2||null;
    CLASS_DATA_CACHE[targetCid] = {AC:cAC, AW:cAW, settings:cSettings};
  }
  let planIds, planWords, isManualPlan;
  if(targetCid && CLASS_DATA_CACHE[targetCid]){
    const cd = CLASS_DATA_CACHE[targetCid];
    const prevAC=AC,prevAW=AW,prevSettings=APP_SETTINGS;
    AC=cd.AC; AW=cd.AW; APP_SETTINGS=cd.settings;
    planIds = APP_SETTINGS.todayPlan?.wordIds?.length ? APP_SETTINGS.todayPlan.wordIds : computeNewWordsForDate(today);
    planWords = planIds.map(id=>AW.find(w=>w.id===id)).filter(Boolean);
    isManualPlan = !!(APP_SETTINGS.todayPlan?.wordIds?.length);
    AC=prevAC; AW=prevAW; APP_SETTINGS=prevSettings;
  } else {
    planIds = APP_SETTINGS.todayPlan?.wordIds?.length ? APP_SETTINGS.todayPlan.wordIds : computeNewWordsForDate(today);
    planWords = planIds.map(id=>AW.find(w=>w.id===id)).filter(Boolean);
    isManualPlan = !!(APP_SETTINGS.todayPlan?.wordIds?.length);
  }
  let allUsers=(await getAll('users')).filter(u=>u.role!=='admin');
  // use already-loaded accounts from ALL_CLASSES context; only fetch if needed
  const accounts = window._cachedAccounts && Date.now()-window._cachedAccountsTime<120000
    ? window._cachedAccounts
    : await getAll('accounts').then(r=>{ window._cachedAccounts=r; window._cachedAccountsTime=Date.now(); return r; });
  if(!isSuperAdminView&&assignedClassesView.length>0){
    // normal admin: only see students in assigned classes
    const inAssigned=new Set(accounts.filter(a=>(a.classes||[]).some(c=>assignedClassesView.includes(c))).map(a=>a.id));
    allUsers=allUsers.filter(u=>inAssigned.has(u.id));
  }
  // Populate class dropdown with only classes that actually have students
  {
    const classSel=document.getElementById('filter-stu-class');
    if(classSel){
      const activeClasses=new Set();
      accounts.forEach(a=>(a.classes||[]).forEach(c=>{
        if(isSuperAdminView||assignedClassesView.includes(c)) activeClasses.add(c);
      }));
      const sorted=[...activeClasses].sort();
      const cur=classSel.value;
      if(classSel.options.length<=1 || classSel.dataset.count!=String(sorted.length)){
        classSel.innerHTML='<option value="">所有班級</option>'+sorted.map(cid=>{
          const cls=ALL_CLASSES.find(c=>c.id===cid);
          const label=cls?`${cls.level} ${cls.grade}`:cid;
          const count=accounts.filter(a=>(a.classes||[]).includes(cid)).length;
          return `<option value="${cid}">${label}（${count}人）</option>`;
        }).join('');
        classSel.dataset.count=String(sorted.length);
        if(cur)classSel.value=cur;
      }
    }
  }
  if(filterClass){
    const inClass=new Set(accounts.filter(a=>(a.classes||[]).includes(filterClass)).map(a=>a.id));
    allUsers=allUsers.filter(u=>inClass.has(u.id));
  }
  // filter by incomplete
  if(filterIncomplete){
    if(filterFrom){
      // date-range mode
      allUsers=allUsers.filter(u=>{
        const dp=u.daily_progress||{};
        let d=new Date(filterFrom); const toD=new Date(filterTo);
        while(d<=toD){
          const ds=d.toISOString().slice(0,10);
          if(!dp[ds]?.quizDone) return true;
          d.setDate(d.getDate()+1);
        }
        return false;
      });
    } else {
      // today-only mode (uses getStuDp defined below via inline check)
      allUsers=allUsers.filter(u=>{
        const dp=u.daily_progress||{};
        const acct=accounts.find(a=>a.id===u.id);
        const classes=acct?.classes||[];
        let done=dp[today]?.quizDone;
        for(const cid of classes){ if(dp[cid+'_'+today]?.quizDone) done=true; }
        return !done;
      });
    }
  }
  // Search filter (name or id)
  if(filterSearch){
    allUsers=allUsers.filter(u=>{
      const nm=(u.name||'').toLowerCase();
      const id=(u.id||'').toLowerCase();
      return nm.includes(filterSearch)||id.includes(filterSearch);
    });
  }
  const totalStu=allUsers.length;
  // Helper: get best daily progress for a user on a date (checks all class-specific keys + date-only)
  const getStuDp=(u,ds)=>{
    const dp=u.daily_progress||{};
    const acct=(window._cachedAccounts||[]).find(a=>a.id===u.id);
    const classes=acct?.classes||[];
    let best=dp[ds]||null; // date-only key fallback
    for(const cid of classes){
      const d=dp[cid+'_'+ds];
      if(!best||(d?.quizDone&&!best?.quizDone)||(d?.studyDone&&!best?.studyDone)) best=d||best;
    }
    // Also scan all keys that end with _ds
    Object.keys(dp).forEach(k=>{ if(k.endsWith('_'+ds)){ const d=dp[k]; if(!best||(d?.quizDone&&!best?.quizDone)) best=d||best; } });
    return best||null;
  };
  const doneTodayStu=allUsers.filter(u=>getStuDp(u,today)?.quizDone).length;
  const studyDoneStu=allUsers.filter(u=>getStuDp(u,today)?.studyDone&&!getStuDp(u,today)?.quizDone).length;
  // Apply sort
  if(filterSort==='name'){
    allUsers.sort((a,b)=>(a.name||a.id).localeCompare(b.name||b.id,'zh-Hant'));
  } else if(filterSort==='progress'){
    allUsers.sort((a,b)=>(b.completed_courses||[]).length-(a.completed_courses||[]).length);
  } else if(filterSort==='today'){
    // done > studying > not started; within group by score
    const rank=u=>{const d=getStuDp(u,today);if(d?.quizDone)return 2;if(d?.studyDone||d?.doneIds?.length)return 1;return 0;};
    allUsers.sort((a,b)=>{const r=rank(b)-rank(a);return r!==0?r:(b.score||0)-(a.score||0);});
  } else {
    allUsers.sort((a,b)=>(b.score||0)-(a.score||0));
  }
  const all=allUsers;
  list.innerHTML='';
  const summaryEl=document.createElement('div');summaryEl.className='card mb12';
  summaryEl.style.cssText='background:linear-gradient(135deg,#2563eb,#1e40af);color:#fff;border:none';
  summaryEl.innerHTML=`<div style="font-size:13px;opacity:0.85;margin-bottom:8px">📊 今日（${today}）任務概況</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px"><div style="text-align:center"><div style="font-size:22px;font-weight:700">${planWords.length}</div><div style="font-size:11px;opacity:0.8">今日新單字</div></div><div style="text-align:center"><div style="font-size:22px;font-weight:700">${doneTodayStu}</div><div style="font-size:11px;opacity:0.8">全部完成</div></div><div style="text-align:center"><div style="font-size:22px;font-weight:700">${studyDoneStu}</div><div style="font-size:11px;opacity:0.8">背誦完成</div></div></div><div style="height:5px;background:rgba(255,255,255,0.2);border-radius:99px;overflow:hidden"><div style="height:100%;background:#fff;border-radius:99px;width:${totalStu?Math.round(doneTodayStu/totalStu*100):0}%"></div></div>`;
  list.appendChild(summaryEl);
  const planEl=document.createElement('div');planEl.className='card mb12';
  planEl.innerHTML=`<div class="flex gap8 mb8"><span class="bold text-sm">今日新單字（${planWords.length} 個）</span><span class="tag ${isManualPlan?'tag-a':'tag-b'}">${isManualPlan?'手動指定':'系統自動'}</span></div><div style="display:flex;flex-wrap:wrap;gap:4px">${planWords.map(w=>`<span style="background:var(--bg);border:1px solid var(--border);border-radius:4px;padding:2px 8px;font-size:12px">${w.en}</span>`).join('')}</div>`;
  list.appendChild(planEl);
  all.forEach((u,i)=>{
    const todayDp=getStuDp(u,today);
    let dailyTag='';
    if(!todayDp)dailyTag='<span class="tag" style="background:#f1f5f9;color:#64748b">未開始</span>';
    else if(todayDp.quizDone){const pct=todayDp.finalPct??(todayDp.totalWords?Math.round((todayDp.quizCorrect||0)/todayDp.totalWords*100):0);const retries=todayDp.retries||0;dailyTag=`<span class="tag tag-g">✓ ${pct}%${retries>0?' (訂正'+retries+'字)':''}</span>`;}
    else if(todayDp.quizStarted){const done=(todayDp.answeredIds||[]).length;const total=todayDp.totalWords||0;dailyTag=`<span class="tag tag-b">測驗中 ${done}/${total}</span>`;}
    else if(todayDp.studyDone)dailyTag='<span class="tag tag-a">背誦✓ 測驗未做</span>';
    else if(todayDp.doneIds?.length)dailyTag=`<span class="tag tag-a">背誦中 ${todayDp.doneIds.length}/${todayDp.total||'?'}</span>`;
    else dailyTag='<span class="tag" style="background:#f1f5f9;color:#64748b">未開始</span>';
    const medal=i===0?'🥇':i===1?'🥈':i===2?'🥉':'';
    const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border);cursor:pointer';
    const acctInfo=(window._cachedAccounts||[]).find(a=>a.id===u.id);
    const account_name=acctInfo?.name||u.name||u.id;
    row.innerHTML=`<div style="width:22px;text-align:center;font-size:14px">${medal||'<span style="font-size:12px;color:var(--muted)">#'+(i+1)+'</span>'}</div><div class="avatar">${account_name[0]}</div><div style="flex:1"><div class="flex gap8 mb8"><span class="bold text-sm">${account_name}</span><span class="text-muted" style="font-size:11px">${u.id}</span>${dailyTag}</div><div class="text-muted" style="font-size:12px">積分 ${u.score||0} · 已學 ${Object.keys(u.known||{}).length} 個 · 完成 ${(u.completed_courses||[]).length} 課</div></div><span style="color:var(--brand);font-size:18px">›</span>`;
    row.onclick=()=>showStudentDetail(u);
    list.appendChild(row);
  });
};

async function showStudentDetail(u){
  const acctOfU=(window._cachedAccounts||[]).find(a=>a.id===u.id);
  const stuName=acctOfU?.name||u.name||u.id;
  document.getElementById('stu-panel-title').textContent=stuName+'（'+u.id+'）';
  document.getElementById('stu-back-btn').style.display='inline-flex';
  document.getElementById('stu-list-tools').style.display='none';
  document.getElementById('student-list-view').style.display='none';
  const detail=document.getElementById('student-detail-view');
  detail.style.display='flex';detail.style.flexDirection='column';detail.innerHTML='';
  const known=u.known||{};const comp=u.completed_courses||[];const sr=u.sr||{};const dp=u.daily_progress||{};const qs=u.quiz_stats||{};const today=todayStr();
  // 刪除學習紀錄是不可復原的動作：收在頁面最下方的「危險操作」裡，不放在一進來就會按到的位置
  {
    const danger=document.createElement('details');danger.className='card mt12';danger.style.order='99';   // 其他區塊是後面才陸續加進來的，用 order 固定在最後
    danger.innerHTML='<summary style="cursor:pointer;font-size:13px;color:var(--muted)">危險操作</summary><div class="text-muted" style="font-size:12px;margin:10px 0">清空這位學生的積分、已學單字、複習排程與每日紀錄。帳號本身會保留，無法復原。</div>';
    const delBtn=document.createElement('button');delBtn.className='btn btn-sm';delBtn.style.cssText='color:var(--danger);border-color:var(--danger);width:100%';delBtn.textContent='🗑 清空此學生的學習紀錄';
    delBtn.onclick=async()=>{if(!confirm('確定清空「'+stuName+'」的所有學習紀錄？無法復原。'))return;await delOne('users',u.id);window._cachedUsers=null;window.showStudentList();window.renderStudentList();};
    danger.appendChild(delBtn);detail.appendChild(danger);
  }

  // ── admin: reset today's corrupted daily progress ──────────
  const acct=await getOne('accounts',u.id);
  const stuClasses=acct?.classes||[];
  // Filter courses to only those belonging to this student's classes (hide unrelated courses)
  const stuAC = stuClasses.length
    ? AC.filter(c => Array.isArray(c.classIds)
        ? c.classIds.some(cid => stuClasses.includes(cid))
        : stuClasses.includes(c.classId))
    : AC;
  const stuAW = AW.filter(w => stuAC.some(c => c.id === w.cid));
  const todayForReset=todayStr();
  // build all possible today keys for this student's classes
  const todayKeys=[todayForReset,...stuClasses.map(cid=>cid+'_'+todayForReset)];
  const dpForReset=u.daily_progress||{};
  const hasCorruptToday=todayKeys.some(k=>dpForReset[k]?.quizDone&&dpForReset[k]?.finalPct===undefined&&(dpForReset[k]?.totalWords||0)>0);
  const hasTodayProgress=todayKeys.some(k=>dpForReset[k]);
  if(hasTodayProgress){
    const resetDpBtn=document.createElement('button');
    resetDpBtn.className='btn btn-sm mb12';
    resetDpBtn.style.cssText=`width:100%;color:${hasCorruptToday?'var(--danger)':'#92400e'};border-color:${hasCorruptToday?'var(--danger)':'#d97706'};background:${hasCorruptToday?'#fff1f2':'#fffbeb'}`;
    resetDpBtn.innerHTML=hasCorruptToday?'⚠️ 修復今日測驗（偵測到異常，點此重置）':'🔄 重置今日測驗進度';
    resetDpBtn.onclick=async()=>{
      if(!confirm(`重置「${u.name||u.id}」今日（${todayForReset}）的測驗進度？\n學習（背誦）記錄不受影響，只清除測驗狀態。`))return;
      resetDpBtn.disabled=true;resetDpBtn.textContent='處理中...';
      try{
        const freshDp={...(u.daily_progress||{})};
        todayKeys.forEach(k=>{
          if(freshDp[k]){
            freshDp[k].quizDone=false;
            freshDp[k].quizStarted=false;
            freshDp[k].answeredIds=[];
            freshDp[k].quizScore=0;
            freshDp[k].quizCorrect=0;
            delete freshDp[k].finalPct;
            delete freshDp[k].retries;
          }
        });
        await updateOne('users',u.id,{daily_progress:freshDp});
        resetDpBtn.style.color='var(--success)';resetDpBtn.style.borderColor='var(--success)';resetDpBtn.style.background='var(--sl)';
        resetDpBtn.textContent='✅ 已重置，學生重新整理頁面即可測驗';
      }catch(e){resetDpBtn.disabled=false;resetDpBtn.textContent='❌ 失敗：'+e.message;}
    };
    detail.appendChild(resetDpBtn);
  }
  // upgrade/downgrade management
  if(stuClasses.length>0){
    const upgradeDiv=document.createElement('div');upgradeDiv.className='card mb12';
    let upgradeHTML='<div class="bold text-sm mb8">🎓 升降級管理</div>';
    const allCoursesCached=await getAll('courses');
    const allWordsCached=await getAll('words');
    for(const cid of stuClasses){
      const cls=ALL_CLASSES.find(c=>c.id===cid);
      const nextCid=getNextClass(cid);
      const prevIdx=CLASS_PROGRESSION.indexOf(cid)-1;
      const prevCid=prevIdx>=0?CLASS_PROGRESSION[prevIdx]:null;
      const nextCls=nextCid?ALL_CLASSES.find(c=>c.id===nextCid)||{id:nextCid,level:nextCid.split('-')[0],grade:nextCid.split('-')[1]}:null;
      const prevCls=prevCid?ALL_CLASSES.find(c=>c.id===prevCid)||{id:prevCid,level:prevCid.split('-')[0],grade:prevCid.split('-')[1]}:null;
      // get class settings for upgrade threshold
      const clsSettings=await getOne('class_settings',cid);
      const threshold={completion:clsSettings?.upgradeCompletion||0,accuracy:clsSettings?.upgradeAccuracy||0};
      // calculate student's performance in this class
      const clsAC=allCoursesCached.filter(c=>Array.isArray(c.classIds)?c.classIds.includes(cid):c.classId===cid);
      const clsAW=allWordsCached.filter(w=>clsAC.some(c=>c.id===w.cid));
      const totalWords=clsAW.length;
      const learnedWords=clsAW.filter(w=>known[w.id]).length;
      const completionPct=totalWords?Math.round(learnedWords/totalWords*100):0;
      const totalAttempts=Object.values(qs).reduce((s,v)=>s+(v.attempts||0),0);
      const totalCorrect=Object.values(qs).reduce((s,v)=>s+(v.correct||0),0);
      const accuracyPct=totalAttempts?Math.round(totalCorrect/totalAttempts*100):0;
      const meetsCompletion=threshold.completion===0||completionPct>=threshold.completion;
      const meetsAccuracy=threshold.accuracy===0||accuracyPct>=threshold.accuracy;
      const canUpgrade=meetsCompletion&&meetsAccuracy&&nextCid;
      upgradeHTML+=`<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div class="flex gap8 mb8">
          <span class="bold text-sm">${cls?cls.level+' '+cls.grade:cid}</span>
          ${canUpgrade?'<span class="tag tag-g">✅ 達標可升級</span>':'<span class="tag" style="background:#f1f5f9;color:#94a3b8">未達標</span>'}
        </div>
        <div class="text-muted mb8" style="font-size:12px">
          課程完成率：${completionPct}%${threshold.completion>0?' (門檻 '+threshold.completion+'%)':' (無門檻)'} ・
          測驗正確率：${accuracyPct}%${threshold.accuracy>0?' (門檻 '+threshold.accuracy+'%)':' (無門檻)'}
        </div>
        <div class="flex gap8" style="flex-wrap:wrap">
          ${nextCid?`<button class="btn btn-sm ${canUpgrade?'btn-p':''}" onclick="upgradeStudent('${u.id}','${cid}','${nextCid}',this)">升級 → ${nextCls?nextCls.level+' '+nextCls.grade:nextCid}</button>`:'<span class="text-muted" style="font-size:12px">（已是最高班級）</span>'}
          ${prevCid?`<button class="btn btn-sm" style="color:#b45309;border-color:#d97706" onclick="demoteStudent('${u.id}','${cid}','${prevCid}',this)">降級 ↓ ${prevCls?prevCls.level+' '+prevCls.grade:prevCid}</button>`:''}
        </div>
      </div>`;
    }
    // show transfer history
    const hist=(u.upgradeHistory||[]).slice().reverse().slice(0,5);
    if(hist.length){
      upgradeHTML+=`<div style="margin-top:10px"><div class="text-muted" style="font-size:12px;margin-bottom:6px">異動記錄（最近5筆）</div>`;
      hist.forEach(h=>{
        const typeLabel=h.type==='downgrade'?'⬇️ 降級':'🎓 升級';
        const resetBadge=h.reset?'<span style="background:#fef3c7;color:#92400e;padding:1px 5px;border-radius:4px;font-size:10px;margin-left:4px">重置紀錄</span>':'';
        upgradeHTML+=`<div style="font-size:12px;padding:3px 0;color:var(--muted)">${typeLabel} ${h.from} → ${h.to} <span style="opacity:0.7">${h.date}</span>${resetBadge}</div>`;
      });
      upgradeHTML+=`</div>`;
    }
    upgradeDiv.innerHTML=upgradeHTML;
    detail.appendChild(upgradeDiv);
  }
  const totalAttempts=Object.values(qs).reduce((s,v)=>s+(v.attempts||0),0);
  const totalCorrect=Object.values(qs).reduce((s,v)=>s+(v.correct||0),0);
  const quizPct=totalAttempts?Math.round(totalCorrect/totalAttempts*100):0;
  const topEl=document.createElement('div');topEl.className='mb12';topEl.style.cssText='display:grid;grid-template-columns:repeat(2,1fr);gap:8px';
  topEl.innerHTML=`<div class="stat-card"><div class="stat-label">總積分</div><div class="stat-num" style="color:var(--brand)">${u.score||0}</div></div><div class="stat-card"><div class="stat-label">已學單字</div><div class="stat-num">${stuAW.filter(w=>known[w.id]).length} / ${stuAW.length}</div></div><div class="stat-card"><div class="stat-label">測驗總答題</div><div class="stat-num">${totalAttempts}</div></div><div class="stat-card"><div class="stat-label">測驗正確率</div><div class="stat-num" style="color:${quizPct>=70?'var(--success)':'var(--warn)'}">${totalAttempts?quizPct+'%':'—'}</div></div>`;
  detail.appendChild(topEl);

  // ── 課程完成總覽（一眼看完成哪些課）──────────────────────
  {
    const compList = Array.isArray(comp) ? comp : [];
    const totalCourses = stuAC.length;
    const doneCourses = stuAC.filter(c => compList.includes(c.id)).length;
    const overviewEl = document.createElement('div');
    overviewEl.className = 'card mb12';
    const courseChips = stuAC.map(c => {
      const ws = stuAW.filter(w => w.cid === c.id);
      const learned = ws.filter(w => known[w.id]).length;
      const isComp = compList.includes(c.id);
      const pct = ws.length ? Math.round(learned/ws.length*100) : 0;
      if(isComp){
        return `<div style="display:inline-flex;align-items:center;gap:4px;background:var(--sl);color:var(--success);border:1px solid var(--success);border-radius:8px;padding:5px 10px;font-size:12px;font-weight:600">✓ ${c.name}</div>`;
      } else if(learned > 0){
        return `<div style="display:inline-flex;align-items:center;gap:4px;background:var(--wl);color:var(--warn);border:1px solid #fcd34d;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:500" title="${learned}/${ws.length}">◐ ${c.name} <span style="opacity:.7">${pct}%</span></div>`;
      } else {
        return `<div style="display:inline-flex;align-items:center;gap:4px;background:#f8fafc;color:#94a3b8;border:1px solid var(--border);border-radius:8px;padding:5px 10px;font-size:12px">○ ${c.name}</div>`;
      }
    }).join('');
    const ringPct = totalCourses ? Math.round(doneCourses/totalCourses*100) : 0;
    overviewEl.innerHTML = `
      <div class="flex gap8 mb12" style="align-items:center;justify-content:space-between">
        <div class="bold text-sm">🎓 課程完成總覽</div>
        <div style="font-size:13px;font-weight:700;color:var(--success)">${doneCourses} / ${totalCourses} 課完成</div>
      </div>
      <div class="progress-bar mb12" style="height:10px"><div class="progress-fill" style="width:${ringPct}%;background:var(--success)"></div></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">${courseChips || '<span class="text-muted text-sm">尚無課程</span>'}</div>
      <div style="display:flex;gap:12px;margin-top:10px;font-size:11px;color:var(--muted)">
        <span>✓ 已完成</span><span>◐ 學習中</span><span>○ 未開始</span>
      </div>`;
    detail.appendChild(overviewEl);
  }
  // 14-day completion rate chart
  const chartEl=document.createElement('div');chartEl.className='card mb12';
  const chartDays=14;const chartDates=[];
  for(let i=chartDays-1;i>=0;i--){const d=new Date(Date.now()+8*3600000);d.setDate(d.getDate()-i);chartDates.push(d.toISOString().slice(0,10));}
  const chartVals=chartDates.map(ds=>{
    // check all student classes
    const stuClassIds=[];
    for(const cls of ALL_CLASSES){if(stuClassIds.length===0)stuClassIds.push(cls.id);}
    for(const cid of (Object.keys(dp).filter(k=>k.includes('_')).map(k=>k.split('_').slice(0,-1).join('_')))){
      if(!stuClassIds.includes(cid))stuClassIds.push(cid);
    }
    let best=null;
    [...stuClassIds,''].forEach(cid=>{
      const key=cid?cid+'_'+ds:ds;
      const d2=dp[key];if(d2&&(!best||d2.quizDone))best=d2;
    });
    if(!best)return 0;
    if(best.quizDone)return best.finalPct??100;
    if(best.studyDone)return 50;
    if(best.doneIds?.length)return 25;
    return 0;
  });
  const maxVal=100;const chartH=60;const barW=Math.floor(220/chartDays);
  const bars=chartVals.map((v,i)=>{
    const h=Math.round(v/maxVal*chartH);
    const color=v>=90?'var(--success)':v>=50?'var(--warn)':v>0?'var(--brand)':'var(--border)';
    const ds=chartDates[i];const label=(new Date(ds).getDate());
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:2px;flex:1">
      <div style="font-size:9px;color:var(--muted)">${v>0?v+'%':''}</div>
      <div style="height:${h}px;min-height:${v>0?2:0}px;background:${color};border-radius:2px;width:${Math.max(barW-2,4)}px;transition:height 0.3s"></div>
      <div style="font-size:9px;color:var(--muted)">${label}</div>
    </div>`;
  }).join('');
  chartEl.innerHTML=`<div class="bold text-sm mb8">📊 近 14 天完成率趨勢</div>
    <div style="display:flex;align-items:flex-end;height:${chartH+40}px;gap:1px;padding:0 4px">
      ${bars}
    </div>
    <div style="display:flex;gap:8px;margin-top:6px;font-size:11px">
      <span style="color:var(--success)">■ ≥90% 通過</span>
      <span style="color:var(--warn)">■ 背誦完</span>
      <span style="color:var(--brand)">■ 進行中</span>
      <span style="color:var(--border)">■ 未開始</span>
    </div>`;
  detail.appendChild(chartEl);

  const _getBestDp=(dp,ds,classes)=>{let best=dp[ds]||null;(classes||[]).forEach(cid=>{const d=dp[cid+'_'+ds];if(!best||(d?.quizDone&&!best?.quizDone)) best=d||best;});Object.keys(dp).forEach(k=>{if(k.endsWith('_'+ds)){const d=dp[k];if(!best||(d?.quizDone&&!best?.quizDone)) best=d||best;}});return best;};

  // ── 闖關模式統計（近 14 天）──────────────────────────────
  let battleDays=0, battleClearNoDeath=0, totalGameOvers=0;
  for(let i=13;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const ds=d.toISOString().slice(0,10);const dd=_getBestDp(dp,ds,stuClasses);if(dd?.quizDone&&dd?.mode==='battle'){battleDays++;totalGameOvers+=(dd.battleGameOvers||0);if((dd.battleGameOvers||0)===0)battleClearNoDeath++;}}
  if(battleDays>0){
    const battleStatEl=document.createElement('div');battleStatEl.className='card mb12';
    battleStatEl.innerHTML=`<div class="bold text-sm mb8">⚔️ 闖關模式統計（近 14 天）</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
        <div class="stat-card"><div class="stat-label">闖關天數</div><div class="stat-num" style="color:var(--brand)">${battleDays}</div></div>
        <div class="stat-card"><div class="stat-label">一次通關</div><div class="stat-num" style="color:var(--success)">${battleClearNoDeath}</div></div>
        <div class="stat-card"><div class="stat-label">總失敗次數</div><div class="stat-num" style="color:${totalGameOvers>battleDays?'var(--warn)':'var(--muted)'}">${totalGameOvers}</div></div>
      </div>
      <div class="text-muted" style="font-size:11px;margin-top:8px">「一次通關」表示該日未曾 HP 歸零，直接過關。失敗次數高代表該批單字較吃力。</div>`;
    detail.appendChild(battleStatEl);
  }

  const histEl=document.createElement('div');histEl.className='card mb12';let histHTML='<div class="bold text-sm mb8">📅 近 14 天每日任務</div><div style="display:flex;gap:4px;flex-wrap:wrap">';
  for(let i=13;i>=0;i--){
    const d=new Date();d.setDate(d.getDate()-i);const ds=d.toISOString().slice(0,10);
    const dpDay=_getBestDp(dp,ds,stuClasses);
    const label=i===0?'今':(d.getMonth()+1)+'/'+(d.getDate());
    let bg,color,icon,modeMark='';
    if(!dpDay||dpDay.total===0){bg='#f1f5f9';color='#94a3b8';icon='—';}
    else if(dpDay.quizDone){
      bg=dpDay.isMakeup?'#e0f2fe':'var(--sl)';
      color=dpDay.isMakeup?'#0369a1':'var(--success)';
      icon=(dpDay.finalPct||'✓')+(dpDay.finalPct?'%':'')+(dpDay.isMakeup?'📋':'');
      // battle mode marker
      if(dpDay.mode==='battle'){
        const go=dpDay.battleGameOvers||0;
        modeMark=go===0?'<div style="font-size:10px;margin-top:1px">⚔️</div>':`<div style="font-size:9px;margin-top:1px" title="失敗 ${go} 次">⚔️💔${go}</div>`;
      }
    }
    else{bg='var(--wl)';color='var(--warn)';icon=dpDay.doneIds?.length?dpDay.doneIds.length+'...':'進行中';}
    histHTML+=`<div style="background:${bg};color:${color};border-radius:6px;padding:5px 7px;text-align:center;font-size:11px;font-weight:500;min-width:36px"><div>${label}</div><div style="margin-top:1px">${icon}</div>${modeMark}</div>`;
  }
  histHTML+='</div><div style="display:flex;gap:10px;margin-top:8px;font-size:11px;color:var(--muted);flex-wrap:wrap"><span style="color:var(--success)">■ 通過</span><span style="color:#0369a1">■ 補做📋</span><span style="color:var(--warn)">■ 進行中</span><span>⚔️ 闖關模式</span></div>';histEl.innerHTML=histHTML;detail.appendChild(histEl);
  // incomplete days analysis (when filter applied)
  const filterFrom=document.getElementById('filter-date-from')?.value||'';
  const filterTo=document.getElementById('filter-date-to')?.value||today;
  if(filterFrom){
    const incEl=document.createElement('div');incEl.className='card mb12';
    incEl.style.cssText='border-left:3px solid var(--warn)';
    let incDays=[];
    let d=new Date(filterFrom); const toD=new Date(filterTo);
    while(d<=toD){
      const ds=d.toISOString().slice(0,10);
      if(!_getBestDp(dp,ds,stuClasses)?.quizDone) incDays.push(ds);
      d.setDate(d.getDate()+1);
    }
    if(incDays.length){
      incEl.innerHTML=`<div class="bold text-sm mb8" style="color:var(--warn)">⚠️ 未完成日期（${filterFrom} ～ ${filterTo}）</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px">
          ${incDays.map(ds=>{
            const dd=new Date(ds);
            const dayDp=_getBestDp(dp,ds,stuClasses);
            let status='未開始',bg='#f1f5f9',color='#94a3b8';
            if(dayDp?.studyDone){status='測驗未做';bg='var(--wl)';color='var(--warn)';}
            else if(dayDp?.doneIds?.length){status='背誦中';bg='var(--wl)';color='var(--warn)';}
            return `<div style="background:${bg};color:${color};border-radius:6px;padding:5px 9px;font-size:12px;font-weight:500">
              <div>${(dd.getMonth()+1)}/${dd.getDate()}（${'日一二三四五六'[dd.getDay()]}）</div>
              <div style="font-size:10px;margin-top:1px">${status}</div>
            </div>`;
          }).join('')}
        </div>`;
    } else {
      incEl.innerHTML=`<div class="bold text-sm" style="color:var(--success)">✓ 此日期範圍內全部完成！</div>`;
    }
    detail.appendChild(incEl);
  }

  const srLevels=[0,0,0,0,0];
  let dueNowCount=0;
  const todayDs=todayStr();
  Object.keys(sr).forEach(wid=>{
    srLevels[Math.min(sr[wid]?.level||0,4)]++;
    if(sr[wid]?.nextDate&&sr[wid].nextDate<=todayDs) dueNowCount++;
  });
  const srEl=document.createElement('div');srEl.className='card mb12';
  const intervalLabels=['初學','第2次','第3次','第4次','熟練'];
  srEl.innerHTML=`<div class="flex gap8 mb8" style="align-items:center;justify-content:space-between">
      <span class="bold text-sm">🧠 遺忘曲線進度</span>
      <span class="text-muted" style="font-size:12px">${Object.keys(sr).length} 字複習中${dueNowCount>0?` · <span style="color:var(--warn);font-weight:600">${dueNowCount} 待複習</span>`:''}</span>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${intervalLabels.map((label,i)=>`<div style="flex:1;min-width:52px;background:var(--bg);border-radius:8px;padding:8px;text-align:center;border:1px solid var(--border)"><div class="text-muted" style="font-size:10px">${label}</div><div style="font-size:18px;font-weight:700;color:var(--brand);margin-top:2px">${srLevels[i]}</div><div style="font-size:9px;color:var(--muted);margin-top:1px">${i<SR_INTERVALS.length?'+'+SR_INTERVALS[i]+'天':''}</div></div>`).join('')}</div>
    <div class="text-muted" style="font-size:11px;margin-top:8px">答對升級、間隔拉長（${SR_INTERVALS.join('/')} 天）；答錯則退回初學重來。階段越右代表記得越牢。</div>`;
  detail.appendChild(srEl);
  // notebook section
  const nbWords=(u.notebook||[]).map(wid=>AW.find(w=>w.id===wid)).filter(Boolean);
  if(nbWords.length){
    const nbEl=document.createElement('div');nbEl.className='card mb12';
    nbEl.innerHTML=`<div class="bold text-sm mb8">📌 複習本（${nbWords.length} 個單字）</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">
        ${nbWords.map(w=>`<div style="background:var(--wl);color:var(--warn);border-radius:4px;padding:3px 8px;font-size:12px;font-weight:500">${w.en}</div>`).join('')}
      </div>`;
    detail.appendChild(nbEl);
  }

  const courseEl=document.createElement('div');courseEl.className='card';
  const cdId='cd-'+Math.random().toString(36).slice(2,8);
  let courseHTML=`<div class="flex gap8 mb8" style="align-items:center;cursor:pointer;justify-content:space-between" onclick="(function(el){var b=el.parentElement.querySelector('#${cdId}');b.style.display=b.style.display==='none'?'block':'none';el.querySelector('.cd-arrow').textContent=b.style.display==='none'?'▸':'▾';})(this)"><span class="bold text-sm">📚 課程單字詳情（逐字）</span><span class="cd-arrow text-muted">▸</span></div><div id="${cdId}" style="display:none">`;
  if(!stuAC.length){courseHTML+='<p class="text-muted text-sm">尚無課程</p>';}
  else{stuAC.forEach(c=>{const ws=stuAW.filter(w=>w.cid===c.id);const done=ws.filter(w=>known[w.id]).length;const pct=ws.length?Math.round(done/ws.length*100):0;const isComp=comp.includes?.(c.id)||false;courseHTML+=`<div style="padding:10px 0;border-bottom:1px solid var(--border)"><div class="flex gap8 mb8"><span class="bold text-sm">${c.name}</span><span class="tag ${isComp?'tag-g':'tag-a'}" style="font-size:11px">${isComp?'✓ 完成':'進行中'}</span><span class="text-muted" style="font-size:12px;margin-left:auto">${done}/${ws.length} (${pct}%)</span></div><div class="progress-bar mb8"><div class="progress-fill" style="width:${pct}%"></div></div><div style="display:flex;flex-wrap:wrap;gap:4px">${ws.map(w=>{const isKnown=!!known[w.id];const wqs=qs[w.id];const srLv=sr[w.id]?.level;let bg,color;if(!isKnown){bg='#f1f5f9';color='#94a3b8';}else if(srLv>=4){bg='var(--sl)';color='var(--success)';}else if(srLv>=2){bg='var(--brand-l)';color='var(--brand-d)';}else{bg='var(--wl)';color='var(--warn)';}const acc=wqs&&wqs.attempts?Math.round(wqs.correct/wqs.attempts*100)+'%':'';return`<div title="${w.en}${wqs?' (答題'+wqs.attempts+'次 正確'+wqs.correct+'次)':''}" style="background:${bg};color:${color};border-radius:4px;padding:3px 7px;font-size:11px;font-weight:500;cursor:default">${w.en}${acc?'<span style="opacity:0.7;font-size:10px"> '+acc+'</span>':''}</div>`;}).join('')}</div></div>`;});}
  courseHTML+='</div>';
  courseEl.innerHTML=courseHTML;detail.appendChild(courseEl);
}

// ── settings (admin) ──────────────────────────────────────────
window.loadSettings=async function(){
  const cid=CURRENT_CLASS?.id;
  const s=cid?await getOne('class_settings',cid):null;
  const sel=document.getElementById('setting-new-per-day');
  const sd=document.getElementById('setting-start-date');
  const qc=document.getElementById('setting-quiz-count');
  const uc=document.getElementById('setting-upgrade-completion');
  const ua=document.getElementById('setting-upgrade-accuracy');
  const rc=document.getElementById('setting-review-cap');
  if(s){
    if(sel)sel.value=s.newWordsPerDay||20;
    if(sd)sd.value=s.startDate||todayStr();
    if(qc)qc.value=s.quizCount||0;
    if(uc)uc.value=s.upgradeCompletion||0;
    if(ua)ua.value=s.upgradeAccuracy||0;
    if(rc)rc.value=(s.reviewCap===undefined?20:s.reviewCap);
  } else {
    if(sel)sel.value=20;if(sd)sd.value=todayStr();
    if(qc)qc.value=0;if(uc)uc.value=0;if(ua)ua.value=0;if(rc)rc.value=20;
  }
  const dayIdx=Math.max(0,Math.floor((new Date(todayStr())-new Date(APP_SETTINGS.startDate||todayStr()))/86400000));
  const perDay=APP_SETTINGS.newWordsPerDay||20;
  const infoEl=document.getElementById('settings-day-info');
  if(infoEl)infoEl.textContent=`目前第 ${dayIdx+1} 天，今日為第 ${dayIdx*perDay+1}～${(dayIdx+1)*perDay} 個單字${CURRENT_CLASS?' ('+CURRENT_CLASS.level+' '+CURRENT_CLASS.grade+')':''}`;
  renderTodayPlanPreview();renderManualWordPicker();
};
window.saveSettings=async function(){
  const perDay=parseInt(document.getElementById('setting-new-per-day').value);
  const startDate=document.getElementById('setting-start-date').value||todayStr();
  const quizCount=parseInt(document.getElementById('setting-quiz-count')?.value||'0');
  const upgradeCompletion=parseInt(document.getElementById('setting-upgrade-completion')?.value||'0');
  const upgradeAccuracy=parseInt(document.getElementById('setting-upgrade-accuracy')?.value||'0');
  const reviewCap=parseInt(document.getElementById('setting-review-cap')?.value??'20');
  const cid=CURRENT_CLASS?.id||'global';
  const settingsData={newWordsPerDay:perDay,startDate,dailyLimit:perDay,quizCount,upgradeCompletion,upgradeAccuracy,reviewCap};
  await setOne('class_settings',cid,settingsData);
  APP_SETTINGS.newWordsPerDay=perDay;APP_SETTINGS.dailyLimit=perDay;APP_SETTINGS.startDate=startDate;
  APP_SETTINGS.quizCount=quizCount;APP_SETTINGS.upgradeCompletion=upgradeCompletion;APP_SETTINGS.upgradeAccuracy=upgradeAccuracy;APP_SETTINGS.reviewCap=reviewCap;
  const msg=document.getElementById('settings-msg');msg.style.color='var(--success)';msg.textContent='✓ 設定已儲存！';
  setTimeout(()=>{msg.textContent='';renderTodayPlanPreview();},1500);
};
function renderTodayPlanPreview(){
  const el=document.getElementById('today-plan-preview');if(!el)return;
  const today=todayStr();const plan=APP_SETTINGS.todayPlan;
  const ids=plan?.wordIds?.length?plan.wordIds:computeNewWordsForDate(today);
  const words=ids.map(id=>AW.find(w=>w.id===id)).filter(Boolean);
  const isManual=!!(plan?.wordIds?.length);
  const perDay=APP_SETTINGS.newWordsPerDay||20;
  const isExcessive=isManual&&plan.wordIds.length>perDay*2;
  el.innerHTML=`<div class="flex gap8 mb8"><span class="bold text-sm">今日（${today}）新單字</span><span class="tag ${isManual?'tag-a':'tag-b'}">${isManual?'手動指定':'系統自動'}</span><span class="text-muted" style="font-size:12px;margin-left:auto">${words.length} 個</span></div>${isExcessive?`<div class="mb8" style="font-size:12px;background:var(--wl);border:1px solid #fcd34d;border-radius:8px;padding:10px 12px;color:#92400e">⚠️ 手動指定了 ${plan.wordIds.length} 個單字，遠超過每日 ${perDay} 個的設定。學生會一次面對大量單字。<button class="btn btn-sm mt8" style="width:100%" onclick="clearTodayPlan()">清除手動指定，恢復自動排程</button></div>`:''}<div style="display:flex;flex-wrap:wrap;gap:4px">${words.slice(0,80).map(w=>`<span style="background:var(--bg);border:1px solid var(--border);border-radius:4px;padding:2px 8px;font-size:12px">${w.en}</span>`).join('')}${words.length>80?`<span style="font-size:12px;color:var(--muted)">...等 ${words.length} 個</span>`:''}</div>`;
}
function renderManualWordPicker(){
  const el=document.getElementById('manual-word-picker');if(!el)return;
  const plan=APP_SETTINGS.todayPlan;const selected=new Set(plan?.wordIds||[]);el.innerHTML='';
  AC.forEach(c=>{const ws=AW.filter(w=>w.cid===c.id);if(!ws.length)return;
    const header=document.createElement('div');header.style.cssText='font-size:12px;font-weight:600;color:var(--muted);padding:4px 0 2px';header.textContent=c.name;el.appendChild(header);
    ws.forEach(w=>{const row=document.createElement('label');row.style.cssText='display:flex;align-items:center;gap:6px;padding:3px 0;font-size:13px;cursor:pointer';row.innerHTML=`<input type="checkbox" data-wid="${w.id}" ${selected.has(w.id)?'checked':''} style="accent-color:var(--brand)"/> ${w.en} <span style="color:var(--muted);font-size:11px">${w.zh}</span>`;el.appendChild(row);});
  });
}
window.diagnoseStudentLoad=async function(){
  const sid=(document.getElementById('diag-stu-id').value||'').trim();
  const out=document.getElementById('diag-result');
  if(!sid){out.innerHTML='<span style="color:var(--danger)">請輸入學生帳號</span>';return;}
  out.innerHTML='<div class="loading">診斷中...</div>';
  try{
    const [user, acct] = await Promise.all([getOne('users',sid), getOne('accounts',sid)]);
    if(!user){out.innerHTML='<span style="color:var(--danger)">找不到此學生資料</span>';return;}
    const classes=acct?.classes||[];
    const today=todayStr();
    const sr=user.sr||{};
    const known=user.known||{};
    // Per-class breakdown
    let html=`<div style="background:var(--bg);border-radius:8px;padding:10px 12px;line-height:1.8">`;
    html+=`<div class="bold">${user.name||sid}（${classes.join(', ')||'無班級'}）</div>`;
    html+=`<div>已學單字：${Object.keys(known).length}　SR 複習項目：${Object.keys(sr).length}</div>`;
    // Count SR by due status, split by grace window (matches getDailyWords logic)
    const graceCutoff=new Date(Date.now()+8*3600000);graceCutoff.setDate(graceCutoff.getDate()-7);
    const graceStr=graceCutoff.toISOString().slice(0,10);
    let inGrace=0, oldBacklog=0, future=0, noDate=0;
    const dueDates={};
    Object.keys(sr).forEach(k=>{
      const e=sr[k];
      if(!e||!e.nextDate){noDate++;return;}
      if(e.nextDate<=today){
        dueDates[e.nextDate]=(dueDates[e.nextDate]||0)+1;
        if(e.nextDate>=graceStr) inGrace++; else oldBacklog++;
      } else future++;
    });
    html+=`<div style="margin-top:6px"><b style="color:${inGrace>50?'var(--warn)':'var(--success)'}">近 7 天待複習：${inGrace}</b>（學生實際會做的）　未到期：${future}</div>`;
    html+=`<div style="margin-top:2px;font-size:12px;color:var(--muted)">超過 7 天的舊積欠：${oldBacklog}（已不強迫複習）　無日期：${noDate}</div>`;
    // Show the date distribution of overdue items
    const sortedDates=Object.keys(dueDates).sort();
    if(sortedDates.length){
      html+=`<div style="margin-top:6px;font-size:12px;color:var(--muted)">到期日分布：${sortedDates.slice(0,10).map(d=>`${d}(${dueDates[d]})`).join('、')}${sortedDates.length>10?' …':''}</div>`;
    }
    // Check today's daily_plan for each class
    html+=`<div style="margin-top:8px;border-top:1px solid var(--border);padding-top:8px"><b>各班今日計畫：</b></div>`;
    for(const cid of classes){
      const planDoc=await getOne('daily_plan', cid+'_'+today);
      const settingsDoc=await getOne('class_settings', cid);
      const perDay=settingsDoc?.newWordsPerDay||20;
      const reviewCap=settingsDoc?.reviewCap||0;
      const startDate=settingsDoc?.startDate||'(未設)';
      html+=`<div style="font-size:12px;margin-top:4px">・${cid}：每日新字 ${perDay}、複習上限 ${reviewCap===0?'不限':reviewCap}、起始日 ${startDate}`;
      if(planDoc?.wordIds?.length) html+=`　<span style="color:var(--danger)">手動計畫 ${planDoc.wordIds.length} 字</span>`;
      else html+='　(自動排程)';
      html+='</div>';
    }
    html+=`</div>`;
    // Verdict
    let verdict='';
    const reviewCapSet = (await getOne('class_settings', classes[0]))?.reviewCap;
    if(inGrace>50){
      verdict=`<div style="margin-top:8px;color:var(--warn);font-weight:600">⚠️ 近 7 天有 ${inGrace} 個字待複習，超過合理量。確認「每日複習上限」已設為 20。</div>`;
    } else {
      verdict=`<div style="margin-top:8px;color:var(--success);font-weight:600">✓ 學生每天實際面對的複習量正常（受每日上限控制）。</div>`;
    }
    out.innerHTML=html+verdict;
  }catch(e){
    out.innerHTML='<span style="color:var(--danger)">診斷失敗：'+e.message+'</span>';
  }
};
window.saveTodayPlan=async function(){
  const checked=[...document.querySelectorAll('#manual-word-picker input[type=checkbox]:checked')];
  const ids=checked.map(c=>c.dataset.wid);if(!ids.length){alert('請至少勾選一個單字');return;}
  const perDay=APP_SETTINGS.newWordsPerDay||20;
  if(ids.length>perDay*2 && !confirm(`你指定了 ${ids.length} 個單字，遠超過每日設定的 ${perDay} 個。\n學生今天會一次要學這麼多字，確定嗎？`))return;
  const today=todayStr();const cid=CURRENT_CLASS?.id||'global';
  await setOne('daily_plan',cid+'_'+today,{wordIds:ids,date:today,setBy:CU.id,setAt:Date.now()});
  APP_SETTINGS.todayPlan={wordIds:ids};
  const msg=document.getElementById('plan-msg');msg.style.color='var(--success)';msg.textContent='✓ 今日任務已指定！';
  setTimeout(()=>{msg.textContent='';renderTodayPlanPreview();},1500);
};
window.clearTodayPlan=async function(){
  if(!confirm('確定清除手動指定，恢復系統自動排程？'))return;
  const today=todayStr();const cid=CURRENT_CLASS?.id||'global';
  await delOne('daily_plan',cid+'_'+today);
  APP_SETTINGS.todayPlan=null;
  const msg=document.getElementById('plan-msg');msg.style.color='var(--success)';msg.textContent='✓ 已恢復自動排程';
  setTimeout(()=>{msg.textContent='';renderTodayPlanPreview();},1500);
};

