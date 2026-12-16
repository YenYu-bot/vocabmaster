import {bindVocabularyImport} from './modules/vocab-import-ui.js?v=29514b8ed1';
import {planRows as planVocabularyRows} from './modules/vocab-import.js?v=8f8c4c85fd';
import {makeQuiz,quizzable,wordListHtml,quizHtml,answerHtml,PRINT_DIRS} from './modules/vocab-print.js?v=7fd3ba798c';
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, collection, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, setDoc, updateDoc, deleteDoc, deleteField, runTransaction, writeBatch, serverTimestamp, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, updatePassword, onAuthStateChanged, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { todayStr, dayShift, yesterdayStr, progressKey, dailyTaskState, streakDays, weekDoneDays, doneDayCount, calendarNewWordIds, progressNewWords, pickReviewWords, studyPlan, planDailyWords, nextSR, PLAN_LIMITS, LEVEL_PLANS } from "./modules/daily-task.js?v=736533889d";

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
  const owner = CU;
  await setDoc(doc(db, C(col), id), data);
  if (col === 'accounts' || col === 'users') clearTeacherClassRead();
  if (CU === owner && col === 'users' && typeof data.score === 'number') syncRank(id, data.score);
}
async function updateOne(col, id, data) {
  if (BUNDLED.includes(col)) return bundleWrite(col, id, data);
  const owner = CU;
  await updateDoc(doc(db, C(col), id), data);
  if (col === 'accounts' || col === 'users') clearTeacherClassRead();
  if (CU === owner && col === 'users' && typeof data.score === 'number') syncRank(id, data.score);
}
async function delOne(col, id) {
  if (BUNDLED.includes(col)) return bundleWrite(col, id, null);
  await deleteDoc(doc(db, C(col), id));
  if (col === 'accounts' || col === 'users') clearTeacherClassRead();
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
// Staff import targets are the selected class and, for supervisors only, unassigned courses.
function vocabularyImportScope(c, owner, cls) {
  if(!c||owner?.role!=='admin')return '';
  const classes=courseClassIds(c);
  if(cls&&classes.includes(cls.id)&&(owner.isSuper||(owner.assignedClasses||[]).includes(cls.id)))return 'class';
  return owner.isSuper&&!classes.length?'prep':'';
}
function vocabularyImportCourses(owner=CU,cls=CURRENT_CLASS){
  const assigned=AC.filter(c=>vocabularyImportScope(c,owner,cls)==='class');
  const prep=owner?.isSuper?[...(B.courses||[])].filter(([,c])=>vocabularyImportScope(c,owner,cls)==='prep')
    .map(([id,c])=>({...c,id,unassigned:true})).sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant',{numeric:true})):[];
  return [...assigned,...prep];
}
function importExistingWords(cid){
  const cached=B.words[cid];
  return cached?[...cached.values()]:AW.filter(w=>w.cid===cid);
}
async function saveVocabularyImport(cid,rows,{paste=false}={}){
  const owner=CU, currentClass=CURRENT_CLASS;
  const mode=vocabularyImportScope(vocabularyImportCourses(owner,currentClass).find(c=>c.id===cid),owner,currentClass);
  const canWrite=()=>!!mode&&owner===CU&&currentClass===CURRENT_CLASS&&ADMIN_TAB==='import'
    &&vocabularyImportScope(vocabularyImportCourses(owner,currentClass).find(c=>c.id===cid),owner,currentClass)===mode;
  if(!canWrite())throw new Error('課程或帳號已切換');
  const ids=rows.map(()=> 'wi'+crypto.randomUUID().replaceAll('-',''));
  const job=(B.chain||Promise.resolve()).then(()=>runTransaction(db,async tx=>{
    if(!canWrite())throw new Error('課程或帳號已切換');
    const cr=bundleRef('courses'), wr=bundleRef('w_'+cid), ir=bundleRef('_index');
    const cs=await tx.get(cr), ws=await tx.get(wr), ix=await tx.get(ir);
    if(!canWrite()||vocabularyImportScope(cs.data()?.items?.[cid],owner,currentClass)!==mode)
      throw new Error('課程已被移除或變更指派，請重新選擇。');
    const existing=ws.data()?.words||{};
    let plan;
    if(paste){
      const seen=new Set(Object.values(existing).map(w=>w.en?.trim().toLowerCase()));
      const added=rows.filter(r=>{const key=r.en.trim().toLowerCase();if(seen.has(key))return false;seen.add(key);return true;});
      plan={added,duplicates:rows.length-added.length,conflicts:0};
    }else plan=planVocabularyRows(rows,Object.values(existing));
    if(!plan.added.length)return plan;
    const ver=Math.max(Date.now(),(ws.data()?.ver||0)+1,(ix.data()?.w?.[cid]||0)+1);
    const words=Object.fromEntries(plan.added.map(({en,zh,pos='',ex='',phonetic},i)=>[ids[i],{
      en,zh,cid,pos,ex,...(phonetic===undefined?{}:{phonetic}),createdAt:Date.now()
    }]));
    tx.set(wr,{cid,ver,words},{merge:true});
    tx.set(ir,{w:{[cid]:ver}},{merge:true});
    return {...plan,words:{...existing,...words},ver};
  }));
  B.chain=job.catch(()=>{});
  const result=await job;
  if(result.words&&owner===CU){
    B.idx=null;B.idxAt=0;
    B.words[cid]=new Map(Object.entries(result.words));B.wordVer[cid]=result.ver;
    for(const id of B.words[cid].keys())B.wordCid.set(id,cid);
    if(CURRENT_CLASS&&AC.some(c=>c.id===cid&&courseClassIds(c).includes(CURRENT_CLASS.id))){
      AW=[...AW.filter(w=>w.cid!==cid),...Object.entries(result.words).map(([id,w])=>({...w,id}))];
    }
  }
  return result;
}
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
async function bundledWordsForClass(cid) {
  const idx = await bundleIndex(), courses = await loadCourses();
  const cids = [...courses].filter(([, c]) => courseInClass(c, cid)).map(([id]) => id);
  await Promise.all(cids.map(id => loadWordBundle(id, idx)));
  return wordsFromBundles(cids);
}
function wordsFromBundles(cids) {
  const out = [];
  for (const cid of cids) for (const [id, w] of B.words[cid] || []) out.push({ ...w, id });
  return out;
}
async function bundledWords() { return wordsFromBundles(await loadWords()); }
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
      jobs.push(() => setDoc(bundleRef('w_' + cid), { cid, ver, words }, { merge: true }));
      (idxPatch.w ??= {})[cid] = ver;
    }
    const items = {}, teacher = !isSuper();
    for (const [cid, d] of Object.entries(q.courses)) { items[cid] = d; B.courses.set(cid, { ...(B.courses.get(cid) || {}), ...d }); }
    for (const cid of q.dropped) {
      items[cid] = deleteField(); B.courses.delete(cid);
      for (const wid of (B.words[cid] || new Map()).keys()) B.wordCid.delete(wid);
      delete B.words[cid]; delete B.wordVer[cid];
      jobs.push(() => deleteDoc(bundleRef('w_' + cid)));
      // 老師不能從索引拿掉課程（規則擋）；留著舊版本號無妨，課程不在就不會讀
      if (!teacher) (idxPatch.w ??= {})[cid] = deleteField();
    }
    // 課程先寫：規則看「課程現在在哪些班」決定能不能寫單字包，新增或還原的課程要先存在，刪掉的要先消失
    // 老師寫課程要附 touched（這次改的課程 id），規則一次最多查 10 個，所以分批寫
    const ids = Object.keys(items);
    if (ids.length) {
      const size = teacher ? 10 : ids.length;
      for (let i = 0; i < ids.length; i += size) {
        const part = ids.slice(i, i + size);
        await setDoc(bundleRef('courses'), { ver, items: Object.fromEntries(part.map(id => [id, items[id]])), ...(teacher ? { touched: part } : {}) }, { merge: true });
      }
      idxPatch.c = ver;
    }
    await Promise.all(jobs.map(j => j()));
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
// { name, score, classes, learned, done, updatedAt, week, weekBase }。積分一變動就同步。
// name 只放遮過的名字（王小明 → 王○明），全校榜才不會洩漏全名；規則 vmRankName() 用同樣的算法檢查。
// week／weekBase：第幾週（台灣時間週一換週）和本週起點分數，本週排名＝score − weekBase。規則 vmRankWeekOk() 檢查。
const SCHOOL_RANK_LIMIT = 30;
function rankName(n) { const c=[...String(n||'')]; return c.length<=1 ? c.join('') : c.length===2 ? c[0]+'○' : c[0]+'○'+c.at(-1); }
function rankWeek(t=Date.now()) { return Math.floor((t - 316800000) / 604800000); }
function weekGain(r, w=rankWeek()) { return r.week===w && typeof r.weekBase==='number' ? Math.max(0,(Number(r.score)||0)-r.weekBase) : 0; }
let ownRankStored = null;   // 自己這份摘要上次存進去的 {id, week, weekBase, score}；none 表示還沒有
async function addRankWeek(id, data, ref) {
  if (ownRankStored?.id !== id) {
    const snap = await getDoc(ref).catch(() => null);
    if (!snap) return;                       // 讀不到就先不帶本週欄位，下次再補
    const d = snap.exists() ? snap.data() : null;
    ownRankStored = d ? { id, week:d.week, weekBase:d.weekBase, score:d.score } : { id, none:true };
  }
  const st = ownRankStored, w = rankWeek();
  data.week = w;
  data.weekBase = st.none ? data.score : st.week === w && typeof st.weekBase === 'number' ? st.weekBase : (Number(st.score) || 0);
}
const RANK_TTL_MS = 60_000;
const rankReads = new Map();
let pendingOwnRank = null;
function clearRankCache() { rankReads.clear(); pendingOwnRank = null; ownRankStored = null; }
function rankClasses(student) { return [...new Set(student.classes || [])].sort(); }
function rankKey(mode, student) { return JSON.stringify([student.id, mode, rankClasses(student)]); }
function rankFresh(entry) { return entry && Date.now() - entry.at < RANK_TTL_MS; }
function rankSort(rows) { return rows.sort((a,b)=>(b.score||0)-(a.score||0)||a.id.localeCompare(b.id)); }
function syncRank(id, score) {
  const owner = CU;
  if (!owner) return;
  const ref = doc(db, C('rank'), id);
  if (owner.role !== 'student' || owner.id !== id) {
    updateDoc(ref, { score, updatedAt: Date.now() }).catch(() => {});
    clearRankCache();
    return;
  }

  const classKey = rankKey('class',owner), schoolKey = rankKey('school',owner);
  const data = { name:owner.name ? rankName(owner.name) : id, score, classes:[...(owner.classes || [])],
    learned:Object.keys(CU_DATA?.known || {}).length, done:(CU_DATA?.completed_courses || []).length, updatedAt:Date.now() };
  // 全校前 30 的邊界可能改變；不推算，也不從首頁背景讀取。
  rankReads.delete(schoolKey);
  const write = { owner, classKey, settled:null };
  pendingOwnRank = write;
  const settle = (saved) => {
    if (CU !== owner || pendingOwnRank !== write) return;
    pendingOwnRank = null;
    if (!saved || rankKey('class',owner) !== classKey) {
      rankReads.delete(classKey);
      return;
    }
    const cached = rankReads.get(classKey);
    if (!rankFresh(cached) || !data.classes.length) return;
    // 只在伺服器確認摘要後更新自己，不延長同班同學資料的有效期。
    cached.promise = cached.promise.then(rows => rankSort([...rows.filter(row=>row.id!==id), {...data,id}]));
    const patched = cached.promise;
    patched.catch(() => { if (rankReads.get(classKey)?.promise === patched) rankReads.delete(classKey); });
    if (!document.getElementById('s-student').classList.contains('active')) return;
    if (_stuTab === 'home') renderHomeRank(owner);
    if (_stuTab === 'rank' && (rankMode === 'class' || rankMode === 'week')) renderRank();
  };
  write.settled = addRankWeek(id, data, ref).then(() => setDoc(ref, data)).then(() => {
    if (CU === owner) ownRankStored = 'week' in data ? { id, week:data.week, weekBase:data.weekBase, score } : null;
    settle(true);
  }, () => { if (CU === owner) ownRankStored = null; settle(false); });
}
async function getRankDocs(mode, student) {
  const classes = rankClasses(student), key = rankKey(mode,student);
  const cached = rankReads.get(key);
  if (rankFresh(cached)) return cached.promise;
  const write = pendingOwnRank;
  if (write?.owner === student) {
    // 無快取才等寫入，避免查詢讀到 SDK 尚未確認的本機分數。
    await write.settled;
    if (CU !== student) return [];
    return getRankDocs(mode,student);
  }
  const ranks = collection(db, C('rank'));
  const lookups = mode === 'school'
    ? [query(ranks, orderBy('score', 'desc'), limit(SCHOOL_RANK_LIMIT))]
    : classes.map(cid => query(ranks, where('classes', 'array-contains', cid)));
  const promise = Promise.all(lookups.map(q => getDocs(q))).then(snaps => {
    const rows = new Map();
    for (const snap of snaps) for (const d of snap.docs) {
      // 查詢先送出、寫入後開始時，SDK 仍可能在查詢快照疊入本機變更。
      if (d.id === student.id && d.metadata?.hasPendingWrites) continue;
      rows.set(d.id, {...d.data(), id:d.id});
    }
    return rankSort([...rows.values()]);
  });
  rankReads.set(key, {at:Date.now(), promise});
  promise.catch(() => { if (rankReads.get(key)?.promise === promise) rankReads.delete(key); });
  return promise;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch])); }
// 搜尋字標黃：先在原文找、各段各自 esc 再包 <mark>，搜「amp」「<」不會切到 &amp; 之類的實體
function escMark(s, q) {
  s = String(s ?? ''); if (!q) return esc(s);
  return s.split(new RegExp('(' + String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi')).map((t, i) => i % 2 ? '<mark style="background:var(--wl);border-radius:2px">' + esc(t) + '</mark>' : esc(t)).join('');
}
// ── 跳窗：和老師「今日」名單的明細一樣用 <dialog>。Esc 可以關、Tab 不會跑到後面、關掉後回到原本按的按鈕 ──
// uiAlert／uiConfirm／uiPrompt 取代瀏覽器的 alert／confirm／prompt（手機上那種跳窗字小、按鈕難按，也不能統一樣式）。
function uiDialog({message='',title='',input=null,okText='確定',cancelText=null,danger=false}){
  return new Promise(resolve=>{
    const back=document.activeElement, type=input?'prompt':cancelText?'confirm':'alert';
    const d=document.createElement('dialog'); d.className='ui-dialog'; d.dataset.type=type;
    const mid='ui-dlg-'+Math.random().toString(36).slice(2,8);
    d.setAttribute(title?'aria-labelledby':'aria-label',title?mid+'-t':(type==='alert'?'通知':'確認'));
    d.setAttribute('aria-describedby',mid);
    const field=!input?'':input.multiline
      ?`<textarea class="ui-input" rows="6" ${input.readonly?'readonly':''} aria-label="${esc(input.label||'內容')}">${esc(input.value??'')}</textarea>`
      :`<input class="ui-input" type="${input.type||'text'}" value="${esc(input.value??'')}" aria-label="${esc(input.label||message.split('\n')[0]||'輸入')}" autocomplete="off">`;
    d.innerHTML=`${title?`<h2 id="${mid}-t">${esc(title)}</h2>`:''}<p class="ui-msg" id="${mid}">${esc(message)}</p>${field}
      <div class="ui-actions">${cancelText?`<button type="button" data-cancel>${esc(cancelText)}</button>`:''}<button type="button" data-ok class="${danger?'danger':'primary'}">${esc(okText)}</button></div>`;
    let result;   // undefined＝按 Esc 或關掉
    const box=d.querySelector('.ui-input');
    d.querySelector('[data-ok]').onclick=()=>{ result=input?box.value:true; d.close(); };
    d.querySelector('[data-cancel]')?.addEventListener('click',()=>{ result=input?null:false; d.close(); });
    if(box&&!input.multiline) box.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); d.querySelector('[data-ok]').click(); } });
    d.addEventListener('close',()=>{
      d.remove();
      if(back?.isConnected&&typeof back.focus==='function') back.focus();
      resolve(result!==undefined?result:input?null:type==='confirm'?false:true);
    });
    document.body.appendChild(d); d.showModal();
    if(box){ box.focus(); box.select?.(); }
    else (danger?d.querySelector('[data-cancel]'):d.querySelector('[data-ok]'))?.focus();
  });
}
const uiAlert=(message,o={})=>uiDialog({message,...o});
const uiConfirm=(message,o={})=>uiDialog({message,cancelText:'取消',danger:/刪除|刪掉|無法復原|清空|清除/.test(message),...o});
const uiPrompt=(message,value='',o={})=>uiDialog({cancelText:'取消',...o,message,input:{value,...(o.input||{})}});
const uiCopyBox=text=>uiDialog({message:'沒辦法直接複製，請長按下面的文字自己複製。',input:{value:text,multiline:true,readonly:true,label:'要複製的文字'},okText:'關閉'});
window.uiAlert=uiAlert; window.uiConfirm=uiConfirm;
// 舊的自訂跳窗（position:fixed 的遮罩）：補上對話框角色、Esc 關閉、Tab 留在跳窗裡、關掉後焦點回到原來的按鈕
const OPEN_MODALS=new Map();
function modalA11y(m,label){
  const back=document.activeElement;
  m.setAttribute('role','dialog'); m.setAttribute('aria-modal','true'); if(label) m.setAttribute('aria-label',label);
  OPEN_MODALS.set(m,back);
  const focusables=()=>[...m.querySelectorAll('button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')].filter(x=>x.offsetParent!==null);
  m.addEventListener('keydown',e=>{
    if(e.key==='Escape'){ e.stopPropagation(); m.remove(); return; }
    if(e.key!=='Tab') return;
    const f=focusables(); if(!f.length) return;
    const first=f[0], last=f[f.length-1];
    if(e.shiftKey&&document.activeElement===first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey&&document.activeElement===last){ e.preventDefault(); first.focus(); }
  });
  (focusables().find(x=>x.matches('input,select,textarea'))||focusables()[0])?.focus();
}
new MutationObserver(()=>{
  for(const [m,back] of OPEN_MODALS) if(!m.isConnected){ OPEN_MODALS.delete(m); if(back?.isConnected&&!document.querySelector('[aria-modal="true"]')) back.focus?.(); }
}).observe(document.body,{childList:true});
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
let pendingQuizAnswer=null;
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
const BATTLE_MONSTERS = [
  {name:'史萊姆',hp:1,img:'slime.webp'},{name:'哥布林',hp:1,img:'goblin.webp'},
  {name:'骷髏兵',hp:1,img:'skeleton.webp'},{name:'蝙蝠',hp:1,img:'bat.webp'},
  {name:'毒蜘蛛',hp:1,img:'spider.webp'},{name:'石像鬼',hp:1,img:'gargoyle.webp'},
  {name:'半獸人',hp:1,img:'orc.webp'},{name:'幽靈',hp:1,img:'ghost.webp'},
  {name:'人魚妖',hp:1,img:'mermaid.webp'},{name:'火元素',hp:1,img:'fire.webp'},
  {name:'冰巨人',hp:1,img:'ice_giant.webp'},{name:'雷鳥',hp:1,img:'thunderbird.webp'},
  {name:'暗黑騎士',hp:1,img:'dark_knight.webp'},{name:'惡龍',hp:1,img:'dragon.webp'},
  {name:'魔王',hp:1,img:'demon_lord.webp'}
];
const MONSTER_IMG_DIR = 'monsters/'; // relative path on GitHub Pages
let battleLineup = [];          // 這一場前面幾關的怪（最後一關固定魔王）
function getBattleMonster(stageIdx){
  // Final stage = Boss (always 魔王)
  if(typeof battleTotalStages==='number' && battleTotalStages>0 && stageIdx===battleTotalStages-1){
    return {name:'魔王',hp:1,img:'demon_lord.webp',isBoss:true};
  }
  const lineup=battleLineup.length?battleLineup:BATTLE_MONSTERS;
  return lineup[stageIdx % lineup.length];
}
// 還沒打倒過的怪先出場，圖鑑才收得齊；全收過了就派打倒次數最少的。
function pickBattleLineup(){
  const dex=monsterDex(CU_DATA);
  battleLineup=BATTLE_MONSTERS.filter(m=>m.img!=='demon_lord.webp').sort((a,b)=>(dex[monsterKey(a)]?.n||0)-(dex[monsterKey(b)]?.n||0));
}
// The vector silhouette remains visible if the illustrated monster fails to load.
const MONSTER_SILHOUETTE=`<svg class="bt-fallback" viewBox="0 0 84 74" fill="none">
      <path d="M16 33 9 13l20 9a34 34 0 0 1 26 0l20-9-7 20c18 29-2 35-26 35S-2 62 16 33Z" fill="currentColor"/>
      <path d="M27 45h7m16 0h7" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
    </svg>`;
function monsterVisualHTML(monster){
  return `<div class="bt-enemy-spot" aria-hidden="true">
    ${MONSTER_SILHOUETTE}
    <img id="bt-monster-main" src="${MONSTER_IMG_DIR + monster.img}" alt="" onerror="this.hidden=true"/>
  </div>`;
}

// ── 怪物圖鑑 ──
// 學生只能寫入既有欄位，所以圖鑑放在 achievements 陣列裡，一種怪一筆：'dex:<圖檔名>:<第一次打倒的日期>:<打倒次數>'
const DEX_PREFIX='dex:';
const monsterKey=m=>m.img.replace(/\.webp$/,'');
const isDexEntry=a=>typeof a==='string'&&a.startsWith(DEX_PREFIX);
function monsterDex(u){
  const dex={};
  (u?.achievements||[]).filter(isDexEntry).forEach(a=>{
    const [,key,first,n]=a.split(':');
    if(key) dex[key]={first:first||'',n:Math.max(1,parseInt(n,10)||1)};
  });
  return dex;
}
const dexKinds=u=>{ const dex=monsterDex(u); return BATTLE_MONSTERS.filter(m=>dex[monsterKey(m)]).length; };
const dexDefeats=u=>Object.values(monsterDex(u)).reduce((n,e)=>n+e.n,0);
// 通關時記下這一場打倒的怪，回傳第一次收進圖鑑的
function recordMonsterDex(u,monsters){
  const dex=monsterDex(u), today=todayStr(), fresh=[];
  monsters.forEach(m=>{
    const k=monsterKey(m);
    if(!dex[k]){ dex[k]={first:today,n:0}; fresh.push(m); }
    dex[k].n++;
  });
  u.achievements=(u.achievements||[]).filter(a=>!isDexEntry(a)).concat(Object.entries(dex).map(([k,e])=>DEX_PREFIX+k+':'+e.first+':'+e.n));
  return fresh;
}
function dexArtHTML(m){
  return `<span class="dex-art" aria-hidden="true">${MONSTER_SILHOUETTE}${m?`<img src="${MONSTER_IMG_DIR+m.img}" alt="" onerror="this.hidden=true"/>`:''}</span>`;
}
function renderDex(){
  const box=document.getElementById('dex-list'), dex=monsterDex(CU_DATA);
  box.innerHTML=`<div class="bold text-sm mb8">已收集 ${dexKinds(CU_DATA)} / ${BATTLE_MONSTERS.length} 種怪物</div>
    <p class="text-muted" style="font-size:12px;margin:0 0 12px">到「練習」打怪，全部通關後，這一場打倒的怪物會收進圖鑑。</p>
    <ul class="dex-grid">${BATTLE_MONSTERS.map(m=>{
      const e=dex[monsterKey(m)];
      return e?`<li class="dex-card">${dexArtHTML(m)}<b>${m.name}</b><span>打倒 ${e.n} 次</span>${e.first?`<small>${esc(e.first.slice(5).replace('-','/'))} 第一次打倒</small>`:''}</li>`
        :`<li class="dex-card dex-locked">${dexArtHTML(null)}<b>？？？</b><span>還沒打倒</span></li>`;
    }).join('')}</ul>`;
}
// ────────────────────────────────────────────────────────────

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
window.toggleLoginPassword=function(){
  const input=document.getElementById('login-pw'), button=document.getElementById('login-pw-toggle');
  const visible=input.type==='password';
  input.type=visible?'text':'password';
  button.textContent=visible?'隱藏密碼':'顯示密碼';
};
function resetLoginPasswordVisibility(){
  const input=document.getElementById('login-pw'), button=document.getElementById('login-pw-toggle');
  if(input) input.type='password';
  if(button) button.textContent='顯示密碼';
}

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
    resetLoginPasswordVisibility();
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
    return { id: acct.id, role: 'student', name: acct.name || acct.id, classes: acct.classes || [], uid: user.uid, mustChangePassword: acct.mustChangePassword === true };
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
    clearRankCache();
    clearTeacherClassRead();
    CU = account;
    // 共用密碼或被重設的密碼：先換一組自己的才能進去
    if (CU.role === 'student' && CU.mustChangePassword && !(await forcePasswordChange())) {
      CU = null;
      await signOut(auth).catch(() => {});
      showScreen('s-login');
      err.style.display = 'none';
      return;
    }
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
      await loadAllForAdmin({preloadWords:isSA});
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
  if(!CURRENT_CLASS || !CU?.classes?.includes(cid)) return;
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
      const {AC:otherAC, AW:otherAW} = classCoursesWords(cs, ws, otherId);
      const settings = sDoc ? { newWordsPerDay: sDoc.newWordsPerDay||20, startDate: sDoc.startDate||todayStr(), dailyLimit: sDoc.dailyLimit||20, reviewCap: (sDoc.reviewCap===undefined?20:sDoc.reviewCap), quizCount: sDoc.quizCount||0, ...planFields(sDoc) } : { newWordsPerDay:20, startDate:todayStr(), dailyLimit:20, reviewCap:20, quizCount:0 };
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
    btn.innerHTML = `<div><div class="bold">${esc(c.level)} ${esc(c.grade)}</div><div style="font-size:12px;opacity:0.8;margin-top:2px">${esc(c.name||'')}</div></div>`;
    btn.onclick = () => selectClassAndEnter(c.id);
    list.appendChild(btn);
  });
}

function showErr(el, msg) { el.style.display='block'; el.style.color='var(--danger)'; el.textContent=msg; }
window.logout = async function() {
  resetLoginPasswordVisibility();
  closeTeacherWrongReport();
  cancelGradeExport();
  await saveBattleProgress();   // 打怪中登出：先把答錯的字存起來
  try { await signOut(auth); } catch(e) { console.warn(e); }
  resetSession();
};
function resetSession() {
  closeTeacherWrongReport();
  cancelGradeExport();
  vocabularyFileImport?.clear();
  clearTeacherClassRead();
  studentListRequest++;
  teacherTodayView=null; teacherTodaySwitching=null; document.getElementById('teacher-today-detail')?.close();
  battleMode=false; clearAchievementToast(); CU=null; CU_DATA=null; CURRENT_CLASS=null; AW=[]; AC=[]; CLASS_DATA_CACHE={}; clearRankCache(); resetBundles();
  pendingQuizAnswer=null; resetQuiz();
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
  document.body.appendChild(modal); modalA11y(modal);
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
// 第一次登入（老師給的是共用密碼或剛重設的密碼）：一定要換一組自己的密碼才能進入，不能按 Esc 關掉。
// 剛登入通常不必再輸入舊密碼；如果 Firebase 要求重新驗證，才請學生再輸入一次老師給的密碼。
function forcePasswordChange() {
  return new Promise(resolve => {
    const m = document.createElement('div');
    m.className = 'vm-force-pw';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'fp-title');
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = `<div style="background:var(--surface,#fff);color:var(--text);border-radius:12px;padding:20px;width:100%;max-width:360px">
      <h2 id="fp-title" class="bold mb8" style="font-size:17px;margin:0 0 8px">先換一組你自己的密碼</h2>
      <p class="text-muted mb12" style="font-size:13px">老師給的是臨時密碼。換好之後，下次就用新密碼登入。</p>
      <div id="fp-old-box" hidden><label for="fp-old">老師給的密碼</label><input id="fp-old" type="password" autocomplete="current-password" class="mb8"/></div>
      <label for="fp-new">新密碼（至少 ${PASS_MIN} 碼）</label><input id="fp-new" type="password" autocomplete="new-password" class="mb8"/>
      <label for="fp-new2">再輸入一次新密碼</label><input id="fp-new2" type="password" autocomplete="new-password" class="mb8"/>
      <div id="fp-msg" role="alert" style="font-size:13px;min-height:18px;margin-bottom:8px;color:var(--danger)"></div>
      <div class="flex gap8">
        <button type="button" class="btn btn-p" style="flex:1" id="fp-save">換好了，進入</button>
        <button type="button" class="btn" style="flex:1" id="fp-out">先登出</button>
      </div>
    </div>`;
    document.body.appendChild(m);
    const $ = id => m.querySelector('#' + id);
    const say = t => { $('fp-msg').textContent = t; };
    const done = ok => { m.remove(); resolve(ok); };
    $('fp-out').onclick = () => done(false);
    m.addEventListener('keydown', e => {
      if (e.key === 'Escape') e.preventDefault();
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('fp-save').click(); }
      if (e.key === 'Tab') {   // 焦點留在視窗裡
        const f = [...m.querySelectorAll('input,button')].filter(x => !x.closest('[hidden]'));
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });
    $('fp-save').onclick = async () => {
      const p1 = $('fp-new').value, p2 = $('fp-new2').value, needOld = !$('fp-old-box').hidden, oldPw = $('fp-old').value;
      if (needOld && !oldPw) { say('請再輸入一次老師給的密碼'); $('fp-old').focus(); return; }
      if (p1.length < PASS_MIN) { say(`新密碼至少 ${PASS_MIN} 碼`); $('fp-new').focus(); return; }
      if (p1 !== p2) { say('兩次輸入的新密碼不一樣'); $('fp-new2').focus(); return; }
      $('fp-save').disabled = true; say('');
      const user = auth.currentUser;
      try {
        if (needOld) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, oldPw));
        // 新密碼能直接驗證成功，就代表和老師給的一樣
        const same = await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, p1)).then(() => true, () => false);
        if (same) { say('新密碼不能和老師給的一樣'); $('fp-save').disabled = false; $('fp-new').focus(); return; }
        await updatePassword(user, p1);
      } catch (e) {
        $('fp-save').disabled = false;
        if (/requires-recent-login/.test(e?.code || '')) { $('fp-old-box').hidden = false; say('請再輸入一次老師給的密碼'); $('fp-old').focus(); return; }
        say(/wrong-password|invalid-credential|invalid-login-credentials/.test(e?.code || '') ? '老師給的密碼不正確' : authErrMsg(e));
        return;
      }
      // 密碼已經換好；標記清不掉也先讓學生進去，下次登入會再請他換一次
      await updateOne('accounts', CU.id, { mustChangePassword: false }).catch(e => console.warn('清除改密碼標記失敗', e?.code || e));
      CU.mustChangePassword = false;
      done(true);
    };
    $('fp-new').focus();
  });
}
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ── load data ─────────────────────────────────────────────────
// 台灣日期 from 到 to（含）的每一天，用字串算，不受瀏覽器時區或早上 8 點前影響。
function dayRange(from, to){
  const out=[]; if(!from||!to) return out;
  for(let ds=from; ds<=to && out.length<3700; ds=dayShift(ds,1)) out.push(ds);
  return out;
}
// 課程在某個班的順序：老師在這個班排過就照 classOrder[班]，沒排過的接在後面照舊的 sortOrder。
// 每個班各排各的，老師調自己班的順序不會動到別班。
function courseOrderCmp(cid){
  return (a,b)=>{
    const x=a.classOrder?.[cid], y=b.classOrder?.[cid];
    if(x!=null&&y!=null) return x-y;
    if(x!=null) return -1;
    if(y!=null) return 1;
    return (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0);
  };
}
const courseClassIds=c=>Array.isArray(c?.classIds)?c.classIds:(c?.classId?[c.classId]:[]);
// 一個班的課程和單字：課程照老師排的順序，單字先照課程順序、再照課程內的順序。
// 目前的班和多班學生預先載入的其他班都用這一套，每日新字才會照老師排的順序出。
function classCoursesWords(cs, ws, cid) {
  const ac = cs.filter(c => {
    // classIds（陣列）優先；若欄位不存在或非陣列才 fallback 到舊 classId
    if(Array.isArray(c.classIds)) return c.classIds.includes(cid);
    if(c.classIds === undefined) return c.classId === cid;
    return false;
  }).sort(courseOrderCmp(cid));
  const order = new Map(ac.map((c,i)=>[c.id,i]));
  const aw = ws.filter(w => order.has(w.cid)).sort((a,b)=>{
    const ca=order.get(a.cid), cb=order.get(b.cid);
    if(ca!==cb) return ca-cb;
    return (a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0);
  });
  return {AC: ac, AW: aw};
}
async function loadAllForClass(cid, initializeSettings=true) {
  const planDay=todayStr();
  const teacher=CU?.role==='admin'&&!isSuper();
  const [cs, ws, settingsDoc, planDoc] = await Promise.all([
    getAll('courses'), teacher ? bundledWordsForClass(cid) : getAll('words'),
    getOne('class_settings', cid),
    getOne('daily_plan', cid + '_' + planDay)
  ]);
  ({AC, AW} = classCoursesWords(cs, ws, cid));
  if (settingsDoc) {
    APP_SETTINGS = { dailyLimit: settingsDoc.dailyLimit||20, newWordsPerDay: settingsDoc.newWordsPerDay||20, startDate: settingsDoc.startDate||todayStr(), reviewCap: (settingsDoc.reviewCap===undefined?20:settingsDoc.reviewCap), quizCount: settingsDoc.quizCount||0, ...planFields(settingsDoc) };
    if (initializeSettings && !settingsDoc.startDate && CU.role === 'admin') { const { id: _id, ...rest } = settingsDoc; setOne('class_settings', cid, { ...rest, startDate: todayStr() }).catch(()=>{}); }
  } else {
    const init = { dailyLimit:20, newWordsPerDay:20, startDate:todayStr(), reviewCap:20 };
    if (initializeSettings && CU.role === 'admin') setOne('class_settings', cid, init).catch(()=>{});   // 學生端只用預設值，不寫入
    APP_SETTINGS = init;
  }
  APP_SETTINGS.todayPlan = planDoc||null;
  APP_SETTINGS.todayPlanDay=planDay;
}

// 舊的排名摘要存的是全名：主管第一次在這台裝置進後台時，把還沒遮的名字一次改成遮過的。
const RANK_NAMES_KEY='vmRankNamesMasked';
async function fixRankNames(){
  const [accts, ranks]=await Promise.all([getAll('accounts'), getDocs(collection(db,C('rank')))]);
  const byId=new Map(accts.map(a=>[a.id,a])), jobs=[];
  for(const d of ranks.docs){
    const a=byId.get(d.id), want=a?.name?rankName(a.name):d.id;
    if(d.data().name!==want) jobs.push(updateDoc(doc(db,C('rank'),d.id),{name:want}));
  }
  await Promise.all(jobs);
  try{localStorage.setItem(RANK_NAMES_KEY,'1');}catch{}
  return jobs.length;
}
async function loadAllForAdmin({preloadWords=true}={}) {
  if(isSuper()){ let done=false; try{done=localStorage.getItem(RANK_NAMES_KEY)==='1';}catch{} if(!done) fixRankNames().catch(()=>{}); }
  // 老師登入會接著選班，再讀該班教材；主管及需全庫的維護流程照舊。
  const [cs, ws, customClassDocs] = await Promise.all([getAll('courses'), preloadWords ? getAll('words') : [], getAll('custom_classes')]);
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
    // 未分類（沒有任何班）的課程不算老師的，只有主管能改
    AC = cs.filter(c=>courseClassIds(c).some(cid=>assignedClasses.includes(cid))).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  }
  AW = ws.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
}

// ── daily words ───────────────────────────────────────────────
// 學習計畫：學部預設＋班級設定（老師填的蓋過預設）。複習間隔、畢業、每日總量都看這個。
const PLAN_KEYS=['planTotal','planNewMax','planGrad','planSpots'];
function planFields(d){ const o={}; PLAN_KEYS.forEach(k=>{ if(d&&d[k]!=null&&d[k]!=='') o[k]=d[k]; }); return o; }
function currentPlan(){ return studyPlan(APP_SETTINGS||{}, CURRENT_CLASS?.level||''); }
function computeNewWordsForDate(dateStr) {
  return calendarNewWordIds(dateStr, APP_SETTINGS, AC, AW);
}

// Keep notification and class state in the app; the module only decides which words to assign.
function getStudentTodayNewWordIds(pick=todayPlanPick()) {
  const {ids, exhausted} = progressNewWords(APP_SETTINGS, AC, AW, CU_DATA?.known || {}, pick.newCount);
  if (exhausted) notifyCourseCompleted();
  return ids;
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
// 今天的任務＝新字＋要複習的字。到期與之前漏掉（逾期）的複習一起排，最早到期的先上，
// 總數照班級的複習上限；排不下的明天繼續排在最前面（pickReviewWords）。
// 抽查（畢業滿 60 天的字）和複習先排，剩下的位置給新字；新字數量照學習計畫（planDailyWords）。
function todayPlanPick(){
  const entries=[];
  AC.forEach(c=>AW.filter(w=>w.cid===c.id).forEach(w=>{
    const srEntry=getSR(w.id);
    if(srEntry&&srEntry.nextDate) entries.push({w,nextDate:srEntry.nextDate,level:srEntry.level||0,grad:!!srEntry.grad});
  }));
  return planDailyWords(entries,todayStr(),currentPlan());
}
function getDailyWords() {
  const pick=todayPlanPick();
  const newIds=getStudentTodayNewWordIds(pick);
  const newWords=newIds.map(id=>AW.find(w=>w.id===id)).filter(Boolean);
  const seen=new Set(newIds);
  const rest=[...pick.reviews,...pick.spots].map(r=>r.w).filter(w=>!seen.has(w.id)&&seen.add(w.id));
  return [...newWords,...rest];
}

// 今天任務裡的字：已完成就沒有（那批字已重新排好複習日）；背完還沒測驗用當時存下的那批。
function todayTaskWordIds(){
  const dp=(CU_DATA?.daily_progress||{})[dpKey(todayStr())];
  if(dp?.quizDone) return new Set();
  if(dp?.studyDone&&dp.doneIds?.length) return new Set(dp.doneIds);
  return new Set(getDailyWords().map(w=>w.id));
}

// 今天任務排不下的逾期複習（nextDate < today）。之後幾天會依序排進每日任務；
// 想先複習可以走「補複習」，不算每日進度。最早逾期的先。
function getOverdueReviewWords() {
  const today=todayStr();
  const newIds=getStudentTodayNewWordIds();
  const inTask=todayTaskWordIds();
  let overdue=[];
  AC.forEach(c=>AW.filter(w=>w.cid===c.id).forEach(w=>{
    const srEntry=getSR(w.id);
    if(srEntry&&srEntry.nextDate&&!srEntry.grad&&srEntry.nextDate<today&&!newIds.includes(w.id)&&!inTask.has(w.id)){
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
const STU_SECTIONS=['home','practice','study','quiz','grammar','search','notebook','me','rank','badges','dex'];
const STU_GROUP={home:'home',practice:'practice',study:'practice',quiz:'practice',grammar:'practice',search:'book',notebook:'book',me:'me',rank:'me',badges:'me',dex:'me'};
const STU_SUB={study:['練習','字卡'],quiz:['練習','自由測驗'],grammar:['練習','文法'],rank:['我的','排名'],badges:['我的','成就'],dex:['我的','怪物圖鑑']};
let _stuTab='home', _bookTab='search';
// 底部四個分頁：今日／練習／單字本／我的。其餘畫面是它們底下的子頁（左上角有返回）。
window.stuTab = function(t) {
  if(pendingQuizAnswer && t!=='quiz'){document.getElementById('quiz-save-status').focus();return;}
  if(t==='book') t=_bookTab;
  if(!STU_SECTIONS.includes(t)) t='home';
  if(t==='search'||t==='notebook') _bookTab=t;
  _stuTab=t;
  document.getElementById('s-student').classList.toggle('atlas-home-active',t==='home');
  STU_SECTIONS.forEach(n=>{const e=document.getElementById('t-'+n); if(e) e.style.display=n===t?'block':'none';});
  document.querySelectorAll('#stu-nav button').forEach(b=>{
    const active=b.dataset.g===STU_GROUP[t];
    b.classList.toggle('active',active);
    if(active) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  const sub=STU_SUB[t], subEl=document.getElementById('stu-sub');
  subEl.style.display=sub?'flex':'none';
  if(sub){document.getElementById('stu-sub-back').textContent=sub[0];document.getElementById('stu-sub-title').textContent=sub[1];}
  const seg=document.getElementById('book-seg');
  seg.style.display=STU_GROUP[t]==='book'?'grid':'none';
  seg.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.t===t));
  if(t==='rank') { setRankMode('class'); renderRank(); }
  if(t==='home'){dailyMode=false;refreshHome();}
  if(t==='badges') renderBadges();
  if(t==='dex') renderDex();
  if(t==='search'){renderStuSearch();setTimeout(()=>document.getElementById('stu-search-input')?.focus(),100);}
  if(t==='notebook') renderNotebook();
  if(t==='grammar') renderGrammarSets();
  if(t==='quiz'){loadQC();}
  if(t==='practice') fillBattleCourses();
  if(t==='me') renderReviewSchedule();
  if(t==='study'){
    if(ensureStudyTab()){loadSC();const fb=document.getElementById('forgot-btn');if(fb)fb.style.display='none';}
    else if(document.querySelector('#t-study .bt-wrap,#bt-arena')) document.getElementById('stu-sub-title').textContent='打怪';
  }
  window.scrollTo(0,0);
};
window.stuBack = function(){
  if(_stuTab==='study' && document.querySelector('#t-study .bt-wrap')){ battleExit(); return; }
  stuTab(STU_GROUP[_stuTab]||'home');
};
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
          <span class="bold" style="font-size:16px">${esc(w.en)}</span>
          ${w.phonetic?`<span class="text-muted" style="font-size:12px">[${esc(w.phonetic)}]</span>`:''}
          ${w.pos?`<span class="tag tag-a" style="font-size:11px">${esc(w.pos)}</span>`:''}
        </div>
        <div style="font-size:14px;color:var(--brand-d);margin-bottom:4px">${esc(w.zh)}</div>
        ${w.ex?`<div class="text-muted" style="font-size:12px;line-height:1.5">${esc(w.ex)}</div>`:''}
        <div class="flex gap8 mt8">
          ${course?`<span class="text-muted" style="font-size:11px">📚 ${esc(course.name)}</span>`:''}
          ${acc!==null?`<span class="text-muted" style="font-size:11px">答題正確率 ${acc}%</span>`:''}
        </div>
      </div>
      <button class="btn btn-sm" onclick="removeFromNotebookUI('${w.id}',this)" style="color:var(--danger);border-color:var(--danger);flex-shrink:0;font-size:12px">移出</button>
    </div>`;
    list.appendChild(card);
  });
}

window.startNotebookQuiz=function(){
  if(pendingQuizAnswer) return;
  const nb=getNotebook();
  if(!nb.size){uiAlert('複習本是空的！');return;}
  // gather notebook words
  const allWords=[];
  Object.values(CLASS_DATA_CACHE).forEach(cd=>{cd.AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push(w);});});
  AW.forEach(w=>{if(!allWords.find(x=>x.id===w.id))allWords.push(w);});
  const nbWords=allWords.filter(w=>nb.has(w.id));
  if(nbWords.length<2){uiAlert('複習本至少需要 2 個單字才能開始測驗');return;}
  // use free quiz mode with notebook words
  QW=shuffle([...nbWords]);QI=0;QS=0;QC=0;window._quizMode='mixed';
  window._quizSource='notebook'; // mark as notebook quiz
  // switch to quiz tab and start
  stuTab('quiz');
  document.getElementById('quiz-setup').style.display='none';
  document.getElementById('quiz-game').style.display='grid';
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

// 複習紀錄存在「班級_單字」底下（舊資料是單字本身）。依序找這些班，找到就用。
function srOf(sr, wid, cids){
  for(const cid of cids||[]) if(cid&&sr[cid+'_'+wid]) return sr[cid+'_'+wid];
  return sr[wid]||null;
}
// 每個班的單字只整理一次（班級資料重新載入才重做），打字搜尋時不用每次重建。
let stuSearchIndex=null, stuSearchTimer=null;
function stuSearchWords(){
  const sources=[...Object.entries(CLASS_DATA_CACHE).map(([cid,cd])=>[cid,cd]),[CURRENT_CLASS?.id||'',{AC,AW}]];
  if(stuSearchIndex&&stuSearchIndex.sources.length===sources.length&&stuSearchIndex.sources.every((x,i)=>x[1].AW===sources[i][1].AW)) return stuSearchIndex.words;
  const byId=new Map();
  sources.forEach(([cid,cd])=>cd.AW.forEach(w=>{ if(!byId.has(w.id)) byId.set(w.id,{...w,_ac:cd.AC,_cid:cid}); }));
  stuSearchIndex={sources,words:[...byId.values()]};
  return stuSearchIndex.words;
}
window.queueStuSearch=function(){ clearTimeout(stuSearchTimer); stuSearchTimer=setTimeout(()=>window.renderStuSearch(),150); };
window.renderStuSearch=function(){
  clearTimeout(stuSearchTimer);
  const q=(document.getElementById('stu-search-input')?.value||'').toLowerCase().trim();
  const results=document.getElementById('stu-search-results');
  if(!q){results.innerHTML='<p class="text-muted text-sm" style="text-align:center;padding:24px">輸入關鍵字開始搜尋</p>';return;}
  // search across all classes
  const allWords=stuSearchWords();
  const matched=allWords.filter(w=>w.en.toLowerCase().includes(q)||w.zh.includes(q)||(w.ex||'').toLowerCase().includes(q));
  if(!matched.length){results.innerHTML='<p class="text-muted text-sm" style="text-align:center;padding:24px">找不到符合的單字</p>';return;}
  const known=CU_DATA?.known||{};const sr=CU_DATA?.sr||{};
  results.innerHTML='';
  matched.slice(0,50).forEach(w=>{
    const course=(w._ac||AC).find(c=>c.id===w.cid);
    const isKnown=!!known[w.id];
    const srw=srOf(sr,w.id,[w._cid,CURRENT_CLASS?.id,...(CU?.classes||[])]);
    const srLv=srw?.level;
    let statusTag='';
    if(isKnown){
      if(srw?.grad) statusTag='<span class="tag tag-g" style="font-size:11px">畢業</span>';
      else if(srLv>=4) statusTag='<span class="tag tag-g" style="font-size:11px">熟練</span>';
      else if(srLv>=2) statusTag='<span class="tag tag-b" style="font-size:11px">複習中</span>';
      else statusTag='<span class="tag tag-a" style="font-size:11px">學習中</span>';
    } else {
      statusTag='<span class="tag" style="background:#f1f5f9;color:#94a3b8;font-size:11px">未學習</span>';
    }
    const card=document.createElement('div');
    card.style.cssText='padding:12px 0;border-bottom:1px solid var(--border)';
    // highlight matching text
    const hiEn=escMark(w.en,q), hiZh=escMark(w.zh,q);
    card.innerHTML=`<div class="flex gap8 mb8">
      <div style="flex:1">
        <span class="bold en-syllable" data-word="${esc(w.en)}" style="font-size:16px">${hiEn}</span>
        ${w.phonetic?`<span class="text-muted" style="font-size:12px"> [${esc(w.phonetic)}]</span>`:''}
        ${w.pos?`<span class="tag tag-a" style="font-size:11px;margin-left:4px">${esc(w.pos)}</span>`:''}
      </div>
      ${statusTag}
    </div>
    <div style="font-size:14px;color:var(--brand-d);margin-bottom:4px">${hiZh}</div>
    ${w.ex?`<div class="text-muted" style="font-size:12px;line-height:1.5">${esc(w.ex)}</div>`:''}
    <div class="flex gap8 mt8">
      ${course?`<span class="text-muted" style="font-size:11px">📚 ${esc(course.name)}</span>`:''}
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
  const cap=currentPlan().total;
  [AC,AW,APP_SETTINGS,CURRENT_CLASS]=prev;
  const dp=(CU_DATA.daily_progress||{})[cid+'_'+todayStr()]||null;
  const state=dailyTaskState(dp,daily.length);
  return {cid,cls,label:cls.level+' '+cls.grade,daily,overdue,cap,reviewCount,newCount:daily.length-reviewCount,dp,state};
}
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
  document.getElementById('home-hello').textContent=CU.name?CU.name+'，今天學點新單字':'今天學點新單字';
  const st=streakDays(u), chip=document.getElementById('home-streak');
  chip.style.display=st>0?'flex':'none';
  chip.innerHTML=IC.flame+'連續 '+st+' 天';
  document.getElementById('h-total').textContent=totalWords||AW.length;
  document.getElementById('h-learned').textContent=Object.keys(known).length;
  document.getElementById('h-week').textContent=weekDoneDays(u);
  document.getElementById('stu-score').textContent=u.score||0;
  renderMultiClassTasks(); renderCL();
  return renderHomeRank(CU);
}

let homeRankVersion=0;
async function renderHomeRank(student) {
  const version=++homeRankVersion;
  const stillHere=()=>CU===student && _stuTab==='home' && version===homeRankVersion;
  document.getElementById('h-rank').textContent='-';
  document.getElementById('h-rank-of').textContent='查詢中';
  try{
    const mates=await getRankDocs('class',student);
    if(!stillHere()) return;
    const ri=mates.findIndex(x=>x.id===student.id);
    document.getElementById('h-rank').textContent=ri>=0?ri+1:'-';
    document.getElementById('h-rank-of').textContent=mates.length?'共 '+mates.length+' 人':'';
  }catch(e){ if(stillHere()){ document.getElementById('h-rank').textContent='-'; document.getElementById('h-rank-of').textContent='暫無法查詢'; } }
}

function renderReviewSchedule(){
  const el=document.getElementById('review-schedule-section');
  if(!el)return;
  const u=CU_DATA; const sr=u.sr||{};
  const today=todayStr();
  // Count words by their next review date bucket
  const buckets={due:0, tomorrow:0, week:0, later:0, graduated:0};
  const tomorrow=new Date(Date.now()+8*3600000+86400000).toISOString().slice(0,10);
  const weekLater=new Date(Date.now()+8*3600000+7*86400000).toISOString().slice(0,10);
  Object.keys(sr).forEach(key=>{
    const e=sr[key]; if(!e||!e.nextDate)return;
    if(e.grad){ buckets.graduated++; return; }   // 畢業的字不再排進每日任務，只會偶爾抽查
    if(e.nextDate<=today) buckets.due++;   // 今天到期與逾期的都會依序排進每日任務
    else if(e.nextDate===tomorrow) buckets.tomorrow++;
    else if(e.nextDate<=weekLater) buckets.week++;
    else buckets.later++;
  });
  const totalSR=Object.keys(sr).length;
  if(totalSR===0){ el.innerHTML=''; return; }
  const dueNow=buckets.due;
  const plan=currentPlan(), cap=plan.total;
  const cappedToday=(cap>0&&dueNow>cap)?cap:dueNow;
  const deferred=dueNow-cappedToday;
  el.innerHTML=`
    <h3 style="margin:4px 0 8px">複習排程</h3>
    <div class="card mb12">
      ${dueNow>0
        ? `<div style="background:var(--wl);border-radius:8px;padding:10px 12px;margin-bottom:10px"><span style="color:var(--warn);font-weight:600;font-size:14px">⏰ 今天要複習 ${cappedToday} 個字</span><div class="text-muted" style="font-size:12px;margin-top:2px">${deferred>0?`另有 ${deferred} 個順延後續幾天（避免一次太多）。`:'已融入今日任務，完成即可複習。'}</div></div>`
        : `<div style="background:var(--sl);border-radius:8px;padding:10px 12px;margin-bottom:10px"><span style="color:var(--success);font-weight:600;font-size:14px">✓ 今天沒有待複習的字</span></div>`}
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${[['⏰ 待複習',dueNow,'var(--warn)'],['📅 明天',buckets.tomorrow,'var(--brand)'],['📆 本週',buckets.week,'var(--brand)'],['🗓️ 之後',buckets.later,'var(--muted)'],['🎓 畢業',buckets.graduated,'var(--success)']].map(([label,n,color])=>`<div style="flex:1;min-width:56px;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center"><div class="text-muted" style="font-size:10px">${label}</div><div style="font-size:18px;font-weight:700;color:${color};margin-top:2px">${n}</div></div>`).join('')}
      </div>
      <div class="text-muted" style="font-size:11px;margin-top:8px;line-height:1.5">💡 答對的字會依 ${plan.intervals.join('、')} 天間隔安排複習，${plan.intervals.at(-1)} 天那次也答對就畢業，不再排進每日任務，之後偶爾抽查。答錯會回到 2 天後再複習。</div>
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
// 補複習：今天任務排不下的逾期字，想先做可以從這裡開始。不算進每日進度，流程一樣是背誦→測驗→訂正。
window.startOverdueReview=function(cid){
  if(!setClassContext(cid)) return;
  let words=getOverdueReviewWords();
  if(!words.length){ uiAlert('沒有待補複習的字了！'); refreshHome(); return; }
  const cap=currentPlan().total;
  if(cap>0 && words.length>cap) words=words.slice(0,cap);
  taskStart({kind:'overdue', key:cid+'_od_'+todayStr(), words});
};

// 大概要幾分鐘：字卡一張約 10 秒、測驗一題約 8 秒、訂正一個字約 15 秒，至少 1 分鐘
function taskMinutes(cards,questions,fixes=0){ return Math.max(1,Math.round((cards*10+questions*8+fixes*15)/60)); }
// 今日分頁最上面：每個班一張任務卡，底下接「該複習的字」
function renderMultiClassTasks() {
  const box=document.getElementById('daily-tasks-container');
  const od=document.getElementById('overdue-review-section');
  const ids=CU.classes||[];
  box.innerHTML=''; od.innerHTML='';
  if(!ids.length){box.innerHTML='<section class="atlas-quest atlas-idle"><p class="atlas-kicker">今天的任務</p><h2>還沒有加入班級</h2><p>請老師幫你加入班級，就會看到每天的單字。</p></section>';return;}
  let first=true;
  ids.forEach(cid=>{
    const t=classTask(cid); if(!t) return;
    const who=' · '+esc(t.label);
    const cover=first?'<img class="atlas-quest-art" src="assets/atlas-cover.svg" alt="" width="450" height="330">':'';
    first=false;
    const title=`<p class="atlas-kicker">今天的任務${who}</p>`;
    let h='';
    if(t.state==='done'){
      const pct=Number.isFinite(t.dp?.finalPct)?`這次紀錄的答對率是 ${t.dp.finalPct}%。`:'';
      h=`<section class="atlas-quest atlas-done"><div class="atlas-quest-copy">${title}<h2>今天的任務完成了</h2>
        <p>${pct}想再練習也可以，明天再來做新的任務。</p>
        <ol class="atlas-steps" aria-label="已完成的步驟"><li class="checked">背誦</li><li class="checked">測驗</li><li class="checked">訂正</li></ol></div>${cover}</section>`;
    } else if(t.state==='none'){
      h=`<section class="atlas-quest atlas-idle"><div class="atlas-quest-copy">${title}<h2>今天沒有新的任務</h2>
        <p>可以翻字卡，或到練習區加強還不熟的字。</p>
        <button type="button" class="btn atlas-cta" onclick="stuTab('practice')">到練習區</button></div>${cover}</section>`;
    } else {
      const n=t.daily.length, quiz=t.state==='quiz';
      let sv=null;try{sv=JSON.parse(localStorage.getItem('vm_task_'+CU.id+'_'+cid+'_'+todayStr())||'null');}catch{}
      const qn=Array.isArray(sv?.quiz)?sv.quiz.length:0, answers=Array.isArray(sv?.ans)?sv.ans:[];
      const an=Math.min(answers.length,qn);
      const scored=quiz&&qn>0&&an===qn;
      const wrongN=scored?new Set(answers.slice(0,qn).flatMap((a,i)=>a?.ok===false&&sv.quiz[i]?.[0]?[sv.quiz[i][0]]:[])).size:0;
      const fixing=scored&&wrongN>0,midQuiz=quiz&&an>0&&an<qn;
      const sq=!quiz&&Array.isArray(sv?.study?.q)?sv.study.q.length:0, si=sq?Math.min(sv.study.si|0,sq):0, midStudy=si>0&&si<sq;
      const phase=fixing?2:quiz?1:0;
      const quizTotal=APP_SETTINGS.quizCount>0?APP_SETTINGS.quizCount:n;
      const mins=fixing?taskMinutes(0,0,wrongN):scored?0:quiz?taskMinutes(0,qn?qn-an:quizTotal):taskMinutes(midStudy?sq-si:n,quizTotal);
      const heading=fixing?'還差一點，來訂正':quiz?'接著完成測驗':midStudy?'接著背單字':'今天的單字任務';
      const label=fixing?`繼續訂正 ${wrongN} 個字`:scored?'繼續看結果':midQuiz?`繼續第 ${an+1} 題`:quiz?'接著測驗':midStudy?`接著背第 ${si+1} 張`:'開始今天的任務';
      const detail=(quiz?`已背完 ${t.dp?.doneIds?.length||t.dp?.total||n} 個單字`:midStudy?`字卡背到 ${si} / ${sq}`:`新字 ${t.newCount}・複習 ${t.reviewCount}`)+(mins?`・大約 ${mins} 分鐘`:'');
      h=`<section class="atlas-quest"><div class="atlas-quest-copy">${title}
        <h2>${heading}</h2>${quiz?'':`<p class="atlas-count"><strong class="num">${n}</strong> 個單字</p>`}
        <p>${detail}</p>
        <ol class="atlas-steps" aria-label="任務步驟">${['背誦','測驗','訂正'].map((name,i)=>`<li${i===phase?' aria-current="step"':i<phase?' class="checked"':''}>${name}</li>`).join('')}</ol>
        <button type="button" class="btn atlas-cta go" data-class-id="${esc(cid)}">${label}</button>
      </div>${cover}</section>`;
    }
    box.insertAdjacentHTML('beforeend',h);
    const action=box.lastElementChild.querySelector('.go');
    if(action) action.onclick=()=>startDailyForClass(cid);
    if(t.overdue>0){
      od.insertAdjacentHTML('beforeend',`<button type="button" class="rowcard">
        <span class="ic warm">${IC.clock}</span>
        <span style="flex:1"><div class="t">還有 ${t.overdue} 個字今天排不下${who}</div><div class="d">之後幾天會依序排進每日任務，想先複習也可以。一次最多 ${t.cap} 個</div></span>${IC.arrow}</button>`);
      od.lastElementChild.onclick=()=>startOverdueReview(cid);
    }
  });
}

window.startDailyForClass=function(cid){
  if(!setClassContext(cid)) return;
  startDaily();
};

// helper: get daily_progress key for current class+date
function dpKey(dateStr) {
  return progressKey(CURRENT_CLASS?.id || '', dateStr);
}

function renderCL() {
  const u=CU_DATA; const known=u.known||{}; const comp=u.completed_courses||[];
  const list=document.getElementById('course-list'); list.innerHTML='';
  const nameEl=document.getElementById('home-course-name'), allEl=document.getElementById('home-course-all');
  const barEl=document.getElementById('home-course-bar'), noteEl=document.getElementById('home-course-note');
  allEl.hidden=!AC.length;allEl.setAttribute('aria-expanded',String(list.style.display!=='none'));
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
  for(const ds of dayRange(joinDate,dayShift(today,-1))){
    const _classes=CU?.classes||[];
    const _best=dp[ds]||_classes.map(cid=>dp[cid+'_'+ds]).find(v=>v)||Object.keys(dp).filter(k=>k.endsWith('_'+ds)).map(k=>dp[k]).find(v=>v)||null;
    if(!_best?.quizDone&&computeNewWordsForDate(ds).length>0) missed.push(ds);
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
  sel.disabled=!AC.length;
  if(!AC.length) sel.append(new Option('尚未有課程',''));
  AC.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.name;sel.appendChild(o);});
  dailyMode=false; loadStudy();
}
window.loadStudy=function(){
  dailyMode=false; SW=AW.filter(w=>w.cid===document.getElementById('study-course').value);
  SI=0; showSC();
};
async function showSC(){
  const w=SW[SI];
  const enEl=document.getElementById('study-en');
  const imgEl=document.getElementById('study-img');
  const flip=document.getElementById('study-flip');
  if(!enEl || !imgEl || !flip) return;
  const sid=CU?.id;
  setStudyCardSide(false);
  document.getElementById('study-prev').disabled=SI<=0;
  document.getElementById('study-next').disabled=!w || SI>=SW.length-1;
  document.getElementById('study-progress').textContent=w?`${SI+1} / ${SW.length}`:'0 / 0';
  document.getElementById('study-bar').style.width=w?Math.round((SI+1)/SW.length*100)+'%':'0%';
  document.getElementById('study-pos').textContent=w?[(w.phonetic?'['+w.phonetic+']':''),w.pos].filter(Boolean).join(' '):'';
  document.getElementById('study-zh').textContent=w?.zh||'';
  document.getElementById('study-ex').textContent=w?.ex||'';
  document.getElementById('speak-ex-btn').hidden=!w?.ex;
  const nbBtn=document.getElementById('notebook-btn');
  const inNb=!!w && getNotebook().has(w.id);
  nbBtn.textContent=inNb?'移出複習本':'加入複習本';
  nbBtn.setAttribute('aria-pressed',String(inNb));
  for(const el of [flip,nbBtn,document.getElementById('speak-btn'),document.getElementById('auto-speak-toggle')]) el.disabled=!w;
  imgEl.hidden=true; imgEl.removeAttribute('src');
  if(!w){enEl.textContent=AC.length?'這個課程還沒有單字':'還沒有可練習的課程'; return;}
  renderSyllableWord(w.en,enEl,'28px');
  const current=()=>CU?.id===sid && _stuTab==='study' && imgEl.isConnected && SW[SI]===w;
  if(document.getElementById('auto-speak-toggle').checked)
    setTimeout(()=>{if(current() && document.getElementById('auto-speak-toggle')?.checked) window.speakWord(w.en);},300);
  const url=await fetchWordImage(w.en);
  if(current() && url){imgEl.onerror=()=>{imgEl.hidden=true;};imgEl.src=url;imgEl.hidden=false;}
}
function setStudyCardSide(back){
  document.getElementById('study-front').hidden=back;
  document.getElementById('study-back').hidden=!back;
  const b=document.getElementById('study-flip');
  b.setAttribute('aria-pressed',String(back));
  b.textContent=back?'回到英文':'顯示中文';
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
  // 整個題庫只讀一次，再依題組算題數（以前每個題組都重讀一次全部題目）
  const counts = {};
  (await getAll('grammar_questions')).forEach(q=>{ counts[q.setId]=(counts[q.setId]||0)+1; });
  list.innerHTML = '';
  for(const gs of GS){
    const qCount = counts[gs.id]||0;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--border)';
    row.innerHTML = `<div style="flex:1">
      <div class="bold text-sm">${esc(gs.name)}</div>
      <div class="text-muted" style="font-size:12px">${esc(gs.desc||'')} · ${qCount} 題</div>
    </div>
    <button class="btn btn-sm btn-p" data-gs-import>匯入題目</button>
    <button class="btn btn-sm" onclick="previewGrammarSet('${gs.id}')">查看題目</button>
    <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="deleteGrammarSet('${gs.id}')">刪除</button>`;
    row.querySelector('[data-gs-import]').onclick=()=>openGrammarImport(gs.id,gs.name);
    list.appendChild(row);
  }
}

window.addGrammarSet = async function(){
  const name = document.getElementById('grammar-set-name').value.trim();
  const desc = document.getElementById('grammar-set-desc').value.trim();
  if(!name){ uiAlert('請輸入題組名稱'); return; }
  const id = 'gs' + Date.now();
  await setOne('grammar_sets', id, {id, name, desc, createdAt: Date.now()});
  document.getElementById('grammar-set-name').value = '';
  document.getElementById('grammar-set-desc').value = '';
  renderAdminGrammar();
};

window.deleteGrammarSet = async function(sid){
  if(!await uiConfirm('確定刪除此題組？題目也會一併刪除。')) return;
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
      <div class="bold mb4">${i+1}. ${esc(q.q)}</div>
      ${q.opts.map((o,j)=>`<span style="margin-right:8px;${j===q.ans?'color:var(--success);font-weight:700':''}">（${['Ａ','Ｂ','Ｃ','Ｄ'][j]}）${esc(o)}</span>`).join('')}
      ${q.analysis?`<div class="text-muted mt4" style="font-size:11px">解析：${esc(q.analysis)}</div>`:''}
    </div>`).join('') +
    (parsed.length>3?`<div class="text-muted text-sm">...還有 ${parsed.length-3} 題</div>`:'') +
    `<button class="btn btn-p mt8" data-gq-confirm>✓ 確認匯入 ${parsed.length} 題</button>`;
  preview.querySelector('[data-gq-confirm]').onclick=()=>confirmImportGrammar(parsed);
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

// docx 解析器只有主管匯入文法時才用到，按下去才載入，學生開頁不用多下載。
let mammothLoading=null;
function loadMammoth(){
  if(typeof mammoth!=='undefined') return Promise.resolve(true);
  mammothLoading??=new Promise(resolve=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js';
    sc.onload=()=>resolve(typeof mammoth!=='undefined');
    sc.onerror=()=>{ mammothLoading=null; sc.remove(); resolve(false); };
    document.head.appendChild(sc);
  });
  return mammothLoading.then(ok=>{ if(!ok) mammothLoading=null; return ok; });
}
window.importGrammarDocx = async function(input){
  const file = input.files[0];
  if(!file) return;
  const msg = document.getElementById('grammar-import-msg');
  msg.style.color='var(--muted)'; msg.textContent='讀取 docx 中...';
  try{
    const arrayBuffer = await file.arrayBuffer();
    if(!await loadMammoth()){ msg.style.color='var(--danger)'; msg.textContent='無法載入 docx 解析器，請改用貼上文字方式'; return; }
    const result = await mammoth.extractRawText({arrayBuffer});
    document.getElementById('grammar-import-text').value = result.value;
    msg.style.color='var(--success)'; msg.textContent='✓ 已讀取 docx，請確認後點「解析並匯入」';
  }catch(e){ msg.style.color='var(--danger)'; msg.textContent='讀取失敗：'+e.message; }
};

window.previewGrammarSet = async function(sid){
  const qs = (await getAll('grammar_questions')).filter(q=>q.setId===sid);
  if(!qs.length){ uiAlert('此題組尚無題目'); return; }
  const modal = document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;overflow-y:auto;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;max-width:600px;margin:0 auto">
    <div class="flex gap8 mb12"><div class="bold">共 ${qs.length} 題</div><button class="btn btn-sm" style="margin-left:auto" onclick="this.closest('[style*=fixed]').remove()">✕ 關閉</button></div>
    ${qs.map((q,i)=>`<div style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="bold text-sm mb4">${i+1}. ${esc(q.q)}</div>
      ${q.opts.map((o,j)=>`<span style="display:inline-block;margin-right:8px;font-size:13px;${j===q.ans?'color:var(--success);font-weight:700':'color:var(--text)'}">（${['Ａ','Ｂ','Ｃ','Ｄ'][j]}）${esc(o)}</span>`).join('')}
      ${q.analysis?`<div class="text-muted mt4" style="font-size:11px">解析：${esc(q.analysis)}</div>`:''}
      <div class="flex gap8 mt4">
        <span class="tag" style="font-size:10px">${esc(q.difficulty||'中')}</span>
        <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger);font-size:11px;padding:1px 6px" onclick="deleteGrammarQuestion('${q.id}',this)">刪除</button>
      </div>
    </div>`).join('')}
  </div>`;
  document.body.appendChild(modal); modalA11y(modal);
};

window.deleteGrammarQuestion = async function(qid, btn){
  if(!await uiConfirm('確定刪除此題？')) return;
  await delOne('grammar_questions', qid);
  btn.closest('[style*="border-bottom"]').remove();
};

// ── student grammar quiz ──────────────────────────────────────
let grammarViewRevision=0;
async function renderGrammarSets(){
  const list=document.getElementById('grammar-sets-list');
  if(!list) return;
  const rev=++grammarViewRevision, sid=CU?.id;
  const current=()=>rev===grammarViewRevision && CU?.id===sid && _stuTab==='grammar';
  document.getElementById('grammar-sets-view').style.display='grid';
  document.getElementById('grammar-quiz-view').style.display='none';
  document.getElementById('grammar-result-view').style.display='none';
  list.setAttribute('aria-busy','true');
  list.innerHTML='<p class="panel pr-meta">正在載入題組…</p>';
  try{
    const sets=await getAll('grammar_sets');
    if(!current()) return;
    const bySet=new Map();
    const qs=sets.length?await getAll('grammar_questions'):[];
    if(!current()) return;
    for(const q of qs){
      if(!bySet.has(q.setId)) bySet.set(q.setId,[]);
      bySet.get(q.setId).push(q);
    }
    list.replaceChildren();
    sets.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
    for(const gs of sets){
      const questions=bySet.get(gs.id);
      if(!questions?.length) continue;
      const card=document.createElement('button');
      card.type='button'; card.className='rowcard pr-set';
      card.innerHTML=`<span><strong>${esc(gs.name)}</strong>${gs.desc?`<small>${esc(gs.desc)}</small>`:''}</span><span class="pr-pill">${questions.length} 題</span>`;
      card.onclick=()=>{if(current()) startGrammarQuiz(gs.id,gs.name,questions);};
      list.append(card);
    }
    if(!list.children.length) list.innerHTML='<p class="panel pr-meta">目前還沒有可以練習的文法題組。</p>';
  }catch{
    if(current()){
      list.innerHTML='<div class="panel"><p>目前讀不到題組，請再試一次。</p><button type="button" class="btn pr-soft">重新載入</button></div>';
      list.querySelector('button').onclick=renderGrammarSets;
    }
  }finally{if(current()) list.setAttribute('aria-busy','false');}
}
function startGrammarQuiz(sid,sname,questions){
  GQ=shuffle([...questions]); GI=0; GCorrect=0; GScore=0; grammarWrong=[];
  currentGrammarSet=sid;
  document.getElementById('grammar-quiz-title').textContent=sname;
  document.getElementById('grammar-sets-view').style.display='none';
  document.getElementById('grammar-quiz-view').style.display='grid';
  document.getElementById('grammar-result-view').style.display='none';
  showGrammarQuestion();
}

function showGrammarQuestion(){
  if(GI>=GQ.length){finishGrammarQuiz();return;}
  const card=document.getElementById('grammar-quiz-card');
  const q=GQ[GI];
  document.getElementById('grammar-quiz-progress').textContent=`第 ${GI+1} / ${GQ.length} 題`;
  document.getElementById('grammar-quiz-bar').style.width=`${Math.round((GI+1)/GQ.length*100)}%`;
  const labels=['A','B','C','D'];
  card.innerHTML=`
    <p class="pr-eyebrow">選出正確答案 · 難度 ${esc(q.difficulty||'中')}</p>
    <h3 class="pr-sentence" tabindex="-1">${esc(q.q).replace(/　　　/g,'<span class="pr-blank">＿＿</span>')}</h3>
    <div id="grammar-opts" class="pr-options">
      ${q.opts.map((o,i)=>`<button type="button" class="quiz-opt" onclick="answerGrammar(${i})"><strong>${labels[i]||i+1}</strong> ${esc(o)}</button>`).join('')}
    </div>`;
  card.querySelector('h3').focus();
}

window.answerGrammar = function(idx){
  const opts=document.getElementById('grammar-opts');
  const q=GQ[GI];
  if(!q || !opts || opts.dataset.answered) return;
  opts.dataset.answered='true';
  const correct=idx===q.ans;
  if(correct){ GCorrect++; GScore+=5; }
  else grammarWrong.push({...q, chosen: idx});
  opts.querySelectorAll('button').forEach((btn,i)=>{
    btn.disabled=true;
    if(i===q.ans) btn.classList.add('correct');
    else if(i===idx) btn.classList.add('wrong');
  });
  opts.insertAdjacentHTML('afterend',`<div class="pr-grammar-feedback">
    <div role="status" class="pr-feedback ${correct?'correct':'wrong'}">
      <strong>${correct?'答對了！':'答錯了。正確答案：'+esc(q.opts[q.ans])}</strong>
      ${q.analysis?`<p>解析：${esc(q.analysis)}</p>`:''}
    </div>
    <button type="button" class="btn btn-p pr-wide" onclick="nextGrammarQuestion()">${GI+1>=GQ.length?'看結果':'下一題'}</button>
  </div>`);
  opts.nextElementSibling.querySelector('button').focus();
};

window.nextGrammarQuestion = function(){
  GI++;
  showGrammarQuestion();
};

async function finishGrammarQuiz(){
  const pct=Math.round(GCorrect/GQ.length*100);
  document.getElementById('grammar-quiz-view').style.display='none';
  document.getElementById('grammar-result-view').style.display='grid';
  document.getElementById('grammar-result-title').focus();
  // 同一組文法題一天只算第一次的積分，重做是練習，不能靠刷同一組衝排行。
  const today=todayStr(), pr=CU_DATA?.practice?.d===today?CU_DATA.practice:{d:today,pts:0};
  const scoredSets=Array.isArray(pr.g)?pr.g:[];
  const already=!!currentGrammarSet&&scoredSets.includes(currentGrammarSet);
  const earned=already?0:GScore;
  document.getElementById('grammar-result-subtitle').textContent=already
    ?`正確率 ${pct}%。這組今天已經拿過積分，這次當練習，不再加分`
    :`正確率 ${pct}%，獲得 ${earned} 積分`;
  document.getElementById('gr-correct').textContent=`${GCorrect}/${GQ.length}`;
  document.getElementById('gr-pct').textContent=pct+'%';
  document.getElementById('gr-pts').textContent='+'+earned;
  // Show wrong answers
  const wl=document.getElementById('grammar-wrong-list');
  if(grammarWrong.length){
    wl.innerHTML='<h3>看看答錯的題目</h3>'+grammarWrong.map(q=>`<article class="panel pr-review">
      <strong>${esc(q.q)}</strong>
      <p class="wrong">你的答案：${esc(q.opts[q.chosen])}</p>
      <p class="correct">正確答案：${esc(q.opts[q.ans])}</p>
      ${q.analysis?`<p class="pr-meta">解析：${esc(q.analysis)}</p>`:''}
    </article>`).join('');
  } else { wl.innerHTML=''; }
  // Save score
  if(earned>0 && CU_DATA){
    const u=CU_DATA;
    const practice={...pr,d:today,g:currentGrammarSet?[...scoredSets,currentGrammarSet]:scoredSets};
    const score=(u.score||0)+earned;
    await updateOne('users',CU.id,{score,practice});
    u.score=score; u.practice=practice;
    document.getElementById('stu-score').textContent=u.score;
  }
}

window.exitGrammarQuiz = function(){
  document.getElementById('grammar-sets-view').style.display='grid';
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
    `<span style="${fs}color:${SYLLABLE_COLORS[i % SYLLABLE_COLORS.length]};font-weight:700">${esc(s)}</span>`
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
  return !!document.getElementById('t-study').querySelector('#dq-question-card,#bt-arena,.bt-wrap[data-in-progress],[onclick^="selectQuizMode"]');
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
  // color / colour 念成「color, colour」，不念出斜線
  const utter = new SpeechSynthesisUtterance(String(word).replace(/\s*\/\s*/g,', '));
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
    if(targetId==='speak-btn' || targetId==='speak-ex-btn') btn.textContent='播放中…';
    else btn.textContent='🔊';
    btn.style.color = 'var(--brand)';
    btn.style.borderColor = 'var(--brand)';
    utter.onend = utter.onerror = () => {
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
window.flipCard=function(){ if(SW[SI]) setStudyCardSide(document.getElementById('study-back').hidden); };
window.studyNav=function(d){
  SI=Math.max(0,Math.min(SW.length-1,SI+d)); showSC();
};
// ══════════════════════════════════════════════════════════════
// 每日任務：背誦 → 測驗 → 訂正 → 完成
// 全螢幕、一次只做一件事。規則：
//   ・測驗每題只算第一次作答（積分、答對率都看這一次）
//   ・答錯的字最後只重考那幾個字，全對才算完成，不用整份重考
//   ・背誦按「還不熟」或測驗答錯的字很快再複習（新字隔天、複習字 2 天後）；只有考到的字會升級，30 天那格答對就畢業
//   ・整個任務只在「背完」和「完成」各存一次檔
// ══════════════════════════════════════════════════════════════
let T=null;
const taskStudyWrites=new Map();
const taskBox=()=>document.getElementById('s-task');
function taskStoreKey(){ return 'vm_task_'+CU.id+'_'+T.key; }
function taskSave(){
  const o={quiz:T.phase==='intro'?[]:T.quiz.map(q=>[q.w.id,q.type]),ans:T.phase==='intro'?[]:T.ans,forgot:[...T.forgot]};
  // 字卡背到一半：記下這一輪的順序、背到第幾張、哪些字按了「還不熟」，下次接著背
  if(T.phase==='study'&&!T.peek&&T.queue) o.study={q:T.queue.map(w=>w.id),si:T.si,again:[...(T.again||[])]};
  else if(T.studied) o.studied=true;
  try{ localStorage.setItem(taskStoreKey(),JSON.stringify(o)); }catch(e){}
}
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
window.taskExit=async function(){
  if(!T) return;
  if(T.phase==='study'&&T.si>0&&!T.peek){ if(!await uiConfirm(`要先離開嗎？\n背到第 ${T.si+1} 張，下次在這台裝置打開會接著背。`)) return; }
  else if(T.phase==='quiz'||T.phase==='fix'){ if(!await uiConfirm('要先離開嗎？\n已經作答的題目會留著，下次接著做。')) return; }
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
  } else if(saved?.study?.q?.length){
    const queue=saved.study.q.map(id=>T.words.find(w=>w.id===id));
    const si=saved.study.si|0;
    if(queue.every(Boolean)&&si>=0&&si<queue.length){
      (saved.forgot||[]).forEach(id=>T.forgot.add(id));
      T.phase='study'; T.peek=false; T.queue=queue; T.si=si; T.again=new Set(saved.study.again||[]); T.revealed=false;
      taskStudyShow(); return;
    }
    taskClear();
  } else if(saved?.studied&&!o.studyDone){ (saved.forgot||[]).forEach(id=>T.forgot.add(id)); T.studied=true; taskQuizIntro(true); return; }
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
  const w=T.queue[T.si], second=T.si>=T.words.length&&!T.peek, srNow=getSR(w.id), isRev=!!srNow, isSpot=!!srNow?.grad;
  const open=T.peek||T.revealed||(!isRev&&!second);
  const tag=T.peek?'<div class="tk-tag rev">訂正</div>':second?'<div class="tk-tag rev">再看一次</div>':isSpot?'<div class="tk-tag rev">抽查</div>':isRev?'<div class="tk-tag rev">複習</div>':'<div class="tk-tag">新單字</div>';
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
  if(T.si<T.queue.length){ taskSave(); taskStudyShow(); return; }
  T.studied=true;
  if(T.kind!=='overdue'){   // 背完存一次：老師那邊看得到「背完、還沒測驗」
    const u=CU_DATA, dp={...(u.daily_progress||{})};
    dp[T.key]={...(dp[T.key]||{}),total:T.words.length,done:T.words.length,doneIds:T.words.map(x=>x.id),studyDone:true,quizDone:false,forgotIds:[...T.forgot]};
    u.daily_progress=dp;
    // 完成提交會等這筆背誦寫入結束，避免晚到的背誦結果蓋掉完成。
    const owner=CU, task=T, id=owner.id+'|'+task.key;
    const pending=(taskStudyWrites.get(id)||Promise.resolve()).then(()=>writeTaskProgress(owner,task,{daily_progress:dp})).catch(()=>{});
    taskStudyWrites.set(id,pending);
    void pending.finally(()=>{if(taskStudyWrites.get(id)===pending) taskStudyWrites.delete(id);});
  }
  taskQuizIntro(false);
};

// ── 2 測驗 ──
function taskBuildQuiz(){
  const n=APP_SETTINGS.quizCount||0; let list;
  if(n>0&&n>T.words.length) list=[...shuffle([...T.words]),...shuffle([...T.words])].slice(0,n);
  else list=shuffle([...T.words]).slice(0,n>0?n:T.words.length);
  // 新字（還沒複習答對過）只考選意思；複習過的字才輪流考拼字，國小生不會第一天就要拼。
  let k=0;
  T.quiz=list.map(w=>({w,type:(getSR(w.id)?.level??-1)>=1&&k++%2===1?'fill':'mc'})); T.ans=[];
}
function taskQuizIntro(resumed){
  T.phase='intro'; taskBuildQuiz(); taskSave();
  const n=T.quiz.length;
  taskRender(taskHead(2,0,n)+`
    <h1 class="tk-h1">${resumed?'字卡已經背完了':'字卡背完了'}<br>接著測驗 ${n} 題</h1>
    <div class="tk-p">${T.quiz.some(q=>q.type==='fill')?'選意思和拼單字都有，新字只考選意思':'都是選意思'}。每題只算第一次作答，答錯的字最後只要訂正那幾個，不用整份重考。</div>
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
function spellingKey(value){
  return String(value??'').normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
}
function glossKey(value){
  return String(value??'').normalize('NFKC').replace(/\s+/gu,'');
}
// 「color / colour」這種匯入時選了「同一題接受這些拼法」的字，拼出其中任一種都算對；整串照打也算對。
function spellingVariants(value){
  const key=spellingKey(value);
  if(!key) return [];
  const parts=key.includes('/')?key.split('/').map(p=>p.trim()).filter(Boolean):[];
  return [key,...parts];
}
function spellingOptions(target,batch){
  const meaning=glossKey(target.zh);
  const keys=new Set(spellingVariants(target.en));
  if(meaning) for(const word of batch){
    if(glossKey(word.zh)===meaning) spellingVariants(word.en).forEach(k=>keys.add(k));
  }
  return keys;
}
function meaningChoices(target,pool){
  const meaning=glossKey(target.zh), used=new Set([meaning]), others=[];
  for(const word of shuffle(pool.filter(w=>w.id!==target.id))){
    const key=glossKey(word.zh);
    if(!key||used.has(key)) continue;
    used.add(key);others.push(word);
    if(others.length===3) break;
  }
  return shuffle([target,...others]);
}
function maskedExample(word){
  const en=spellingKey(word.en);
  const example=String(word.ex??'').normalize('NFKC').trim().replace(/\s+/gu,' ');
  if(!en||!example) return '';
  const escaped=en.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const boundary=new RegExp('(^|[^\\p{L}\\p{N}_])'+escaped+'(?=$|[^\\p{L}\\p{N}_])','giu');
  let masked=0;
  const hint=example.replace(boundary,(_,before)=>{masked++;return before+'＿＿＿';});
  // If only an inflected/embedded form was found, or the spelling is still visible, omit the example.
  if(!masked||spellingKey(hint).includes(en)) return '';
  return hint;
}
function questionExample(word,keys){
  if(spellingKey(word.en).includes('/')) return '<p class="quiz-cloze">這題有幾種拼法，拼出其中一種就算對。</p>';
  if(keys.size>1) return '<p class="quiz-cloze">這輪有中文意思相同的單字，符合題意的拼法都接受。</p>';
  const example=maskedExample(word);
  return example?`<p class="quiz-cloze"><strong>例句</strong><span lang="en">${esc(example)}</span></p>`:'';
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
    T.cur.opts=meaningChoices(w,AW).map(choice=>choice.zh);
    body=`<div class="tk-q">這個字的意思是？</div>
      <div class="tk-qw"><h1 class="num">${esc(w.en)}</h1><button type="button" class="tk-speak sm" aria-label="聽發音" onclick="taskSpeak()">${IC.speak}</button></div>
      <div class="tk-opts">${T.cur.opts.map((z,i)=>`<button type="button" class="tk-opt" onclick="taskPick(${i})"><span>${esc(z)}</span></button>`).join('')}</div>`;
  } else {
    const keys=spellingOptions(w,T.quiz.map(q=>q.w)); T.cur.spellings=keys;
    const hint=keys.size===1?taskHint(w.en):'';
    body=`<div class="tk-q">拼出這個英文單字${keys.size===1&&w.pos?'（'+esc(w.pos)+'）':''}</div>
      <div class="tk-qw"><h1 class="zh">${esc(w.zh)}</h1></div>
      ${hint?`<div class="tk-hint">提示 <b>${esc(hint)}</b> 共 ${w.en.length} 個字母</div>`:''}
      ${questionExample(w,keys)}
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
  const what=c.q.type==='mc'?`<b>${esc(w.en)}</b> 是「${esc(w.zh)}」。`:`你拼成 <b>${esc(given)}</b>。可用的答案：<b>${esc(w.en)}</b>（${esc(w.zh)}）。`;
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
  const ok=c.spellings.has(spellingKey(given));
  inp.disabled=true; inp.classList.add(ok?'ok':'no'); document.getElementById('tk-fill-btn').style.display='none';
  taskVerdict(ok,given);
};
window.taskNext=function(){ const c=T?.cur; if(c&&c.done) c.o.next(); };

// ── 3 訂正 ──
// 前置部署：沒有開啟摘要寫入時，維持原本資料路徑。不在登入時多查一次。
async function writeTaskProgress(owner, task, patch) {
  if (!owner || CU !== owner) throw new Error('登入已切換');
  const cls=task.cid, key=task.key, day=key.slice(-10), d=patch.daily_progress?.[key];
  if(!d || !cls || key!==cls+'_'+day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !owner.classes?.includes(cls)){
    return updateOne('users',owner.id,patch);
  }
  let roll;
  try {
    const snap=await getDocFromServer(doc(db,C('settings'),'class_progress_rollout'));
    roll=snap.exists()?snap.data():null;
  } catch(e){
    if(e?.code!=='permission-denied') throw e;
    // 舊規則沒有放行學生讀取開關，先上線的程式仍可用。
  }
  if(CU!==owner) throw new Error('登入已切換');
  if(roll?.writeClassSummaries!==true && roll?.teacherSummariesOnly!==true) return updateOne('users',owner.id,patch);
  const summary={status:d.quizDone===true?'completed':d.studyDone===true?'studied':'study',updatedAt:serverTimestamp()};
  if(summary.status==='completed' && Number.isInteger(d.finalPct) && d.finalPct>=0 && d.finalPct<=100) summary.accuracy=d.finalPct;
  if(summary.status==='completed' && roll?.teacherSummariesOnly===true && roll.writeClassWrongIds===true && validClassWrongIds(d.wrongWords)) {
    summary.wrongIds=d.wrongWords;
  }
  const batch=writeBatch(db);
  batch.update(doc(db,C('users'),owner.id),{...patch,classProgressReceipt:{classId:cls,day}});
  batch.set(doc(db,C('class_progress'),cls,'days',day,'students',owner.id),summary);
  await batch.commit();
  if(CU===owner && typeof patch.score==='number') syncRank(owner.id,patch.score);
}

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
    <div class="tk-info">這 ${k} 個字很快會再排進複習，其他的字照正常間隔複習。</div>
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
  const task=T, owner=CU;
  const u=CU_DATA, total=T.quiz.length, okN=T.ans.filter(a=>a.ok).length;
  const pct=total?Math.round(okN/total*100):100;
  const wrong=taskWrongList();
  const forgot=new Set([...T.forgot,...wrong.map(x=>x.w.id)]);
  const sr={...(u.sr||{})}, today=todayStr(), intervals=currentPlan().intervals;
  // 只有考到的字會升級；答錯或按了「還不熟」算沒記住；考到 30 天那格答對就畢業。
  const quizzed=new Set(T.quiz.map(q=>q.w.id));
  T.graduated=[]; T.spotMissed=[];
  T.words.forEach(w=>{
    const k=T.cid?T.cid+'_'+w.id:w.id, cur=sr[k]||sr[w.id]||null;
    const outcome=forgot.has(w.id)?'miss':quizzed.has(w.id)?'ok':'skip';
    const next=nextSR(cur,outcome,today,intervals);
    if(next.grad&&!cur?.grad) T.graduated.push(w);
    if(cur?.grad&&!next.grad) T.spotMissed.push(w);
    sr[k]=next;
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
  // 只在伺服器確認提交後顯示完成；等待較久時保留目前畫面與作答。
  const slow=setTimeout(()=>{if(T===task && CU===owner && task.saving) taskRender('<div class="tk-p" style="margin:auto;text-align:center">還在同步成績，請稍候；目前尚未確認完成。</div>');},6000);
  try{
    await taskStudyWrites.get(owner.id+'|'+task.key);
    if(T!==task || CU!==owner) return;
    await writeTaskProgress(owner,task,patch);
  }catch(e){
    if(T!==task || CU!==owner) return;
    Object.keys(patch).forEach(k=>{ if(k in backup) u[k]=backup[k]; else delete u[k]; });
    T.saving=false; T.bonus=null;
    taskRender(`<h1 class="tk-h1">成績還沒存起來</h1><div class="tk-p">可能是網路斷了。作答都還在，連上網路後再按一次就好。</div>
      <div class="tk-foot"><button type="button" class="tk-btn" onclick="taskRetrySave()">再存一次</button></div>`);
    return;
  }finally{clearTimeout(slow);}
  if(T!==task || CU!==owner) return;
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
  let primary, secondary='', go=null;   // 班級 ID 可能是自訂的文字，不塞進 onclick 字串
  if(!od&&next){ go=()=>taskGo('daily',next.cid); primary=`<button type="button" class="tk-btn" data-task-go>接著做 ${esc(next.label)} 的任務</button>`; secondary='<button type="button" class="tk-btn text" onclick="taskHome()">今天先到這裡</button>'; }
  else if(mine&&mine.overdue>0){ const cid=T.cid; go=()=>taskGo('overdue',cid); primary=`<button type="button" class="tk-btn" data-task-go>接著補複習（${Math.min(mine.overdue,mine.cap)} 個字）</button>`; secondary='<button type="button" class="tk-btn text" onclick="taskHome()">今天先到這裡</button>'; }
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
    <div class="panel" style="margin-top:18px;margin-bottom:0"><div style="font-size:15px;font-weight:700">很快會再複習的字</div>
      ${again.length?`<div class="tk-chips">${again.map(w=>`<span>${esc(w.en)}</span>`).join('')}</div>`:'<div style="margin-top:6px;font-size:13px;color:var(--muted)">沒有。這次的字都記住了，會照間隔慢慢拉長複習。</div>'}</div>
    ${T.graduated?.length?`<div class="panel" style="margin-top:12px;margin-bottom:0"><div style="font-size:15px;font-weight:700">🎓 ${T.graduated.length===1?'這個字畢業了':'這 '+T.graduated.length+' 個字畢業了'}</div><div class="tk-chips ok">${T.graduated.map(w=>`<span>${esc(w.en)}</span>`).join('')}</div><div style="margin-top:6px;font-size:13px;color:var(--muted)">隔 30 天還記得，之後不會再排進每日任務，只會偶爾抽查。</div></div>`:''}
    ${T.spotMissed?.length?`<div class="panel" style="margin-top:12px;margin-bottom:0;font-size:13px;line-height:1.5">抽查沒記住的字回到複習：${T.spotMissed.map(w=>esc(w.en)).join('、')}</div>`:''}
    ${T.removable.length?`<div class="panel" style="margin-top:12px;margin-bottom:0;display:flex;align-items:center;gap:12px"><div style="flex:1;font-size:13px;line-height:1.5">複習本裡有 ${T.removable.length} 個字這次答對了：${T.removable.map(w=>esc(w.en)).join('、')}</div><button type="button" class="btn btn-sm" id="tk-nb-rm" onclick="taskNbRemove()">移出複習本</button></div>`:''}
    <div class="tk-foot">${primary}${secondary}</div>`);
  const gb=taskBox().querySelector('[data-task-go]'); if(gb) gb.onclick=go;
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

window.__vmTest={ updateScore:(w,c)=>updateScore(w,c), dayShift, todayStr, finishBattle:()=>finishDailyTask(), curWord:()=>T?.cur?.q.w, setCourse:(id,d)=>setOne('courses',id,d), delCourse:id=>delOne('courses',id), setWord:(id,d)=>setOne('words',id,d), reloadAdmin:()=>loadAllForAdmin(), fixRankNames:()=>fixRankNames(), rankName, rankWeek };   // 給 test/auth.e2e.cjs 用
window.startDaily=function(){
  const today=todayStr(), u=CU_DATA, key=dpKey(today), cur=(u.daily_progress||{})[key];
  if(cur?.quizDone){ uiAlert('今天的任務已經完成了，明天再來。'); return; }
  let words=getDailyWords();
  // 背完還沒測驗就離開：用當時存下來的那批字接著測驗
  if(cur?.studyDone&&cur.doneIds?.length){ const saved=cur.doneIds.map(id=>AW.find(w=>w.id===id)).filter(Boolean); if(saved.length) words=saved; }
  if(!words.length){ uiAlert('今天沒有新的單字。'); return; }
  taskStart({kind:'daily',key,words,studyDone:!!cur?.studyDone,forgot:cur?.forgotIds});
};

// 打怪：自由練習。不算每日任務、不加積分，只記錄各字的答對率。
window.startBattlePractice=function(){
  const cid=document.getElementById('battle-course')?.value;
  let ws=AW.filter(w=>w.cid===cid);
  if(ws.length<4){ uiAlert('這個課程的單字不到 4 個，沒辦法打怪。'); return; }
  ws=shuffle([...ws]).slice(0,15);
  dailyMode=false; makeupDate=null; window._overdueReviewMode=false; battleMode=true;
  SW=ws; dailyQI=0; dailyQS=0; dailyQC=0; wrongWords=[]; dailyCorrectIds=[]; dailyRetryCount=0; battleDirty=false;
  stuTab('study');
  startBattleMode(ws,ws.length);
  document.getElementById('stu-sub-title').textContent='打怪';
};
function finishDailyTask(){   // 打怪通關
  if(!battleMode || !CU) return;
  battleMode=false;
  const n=(window._battleAllWords||[]).length;
  // Save practice accuracy, the wordbook and the monster collection only. Do not add points or change today's task.
  const fresh=recordMonsterDex(CU_DATA,Array.from({length:battleTotalStages},(_,i)=>getBattleMonster(i)));
  const badges=earnAchievements(CU_DATA);
  battleDirty=true; battleDexDirty=true; saveBattleProgress();
  renderBattleResult('win','全部打倒了',`魔王倒下了！全 ${battleTotalStages} 關通關，${n} 個字全部答對${battleGameOverCount?'，重試 '+battleGameOverCount+' 次':''}。打怪是純練習，不加積分。${fresh.length?'<br>圖鑑新收集：'+fresh.map(m=>m.name).join('、')+'。':''}`);
  showAchievementToast(badges);
}
function renderBattleResult(kind,title,description){
  const failed=kind==='retry';
  document.getElementById('t-study').innerHTML=`<section class="bt-wrap">
    <div class="bt-result panel">
      <span class="bt-result-art" aria-hidden="true">${failed?monsterVisualHTML(getBattleMonster(battleStage)):IC.okBig}</span>
      <p class="bt-kicker">${failed?'第 '+(battleStage+1)+' / '+battleTotalStages+' 關':'練習結束'}</p>
      <h2 tabindex="-1">${title}</h2>
      <p>${description}</p>
      <button type="button" class="btn btn-p" onclick="${failed?'restartBattleStage()':'startBattlePractice()'}">再打一場</button>
      <button type="button" class="btn bt-secondary" onclick="battleBackToPractice()">回到練習</button>
    </div>
  </section>`;
  const result=document.querySelector('#t-study .bt-wrap');
  if(failed) result.dataset.inProgress='';
  result.querySelector('h2').focus();
}

// ── spelling hint helper ──────────────────────────────────────
// Returns hint HTML for fill-in-the-blank questions (null if no hint needed)
function getSpellingHint(word, pos, battle=false){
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
  if(battle) return `<div class="bt-hint"><strong>提示</strong> <span>${esc(revealed)}</span> <small>${len} 個字母${pos?' · '+esc(pos):''}</small></div>`;
  const posTag=pos?`<span style="background:var(--brand-l);color:var(--brand-d);padding:1px 7px;border-radius:4px;font-size:11px;font-weight:600">${esc(pos)}</span>`:'';
  return `<div style="margin-bottom:10px;padding:8px 12px;background:var(--bg);border-radius:8px;border:1px solid var(--border);display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <span style="font-size:11px;color:var(--muted)">提示</span>
    <span style="font-size:16px;font-family:monospace;letter-spacing:4px;font-weight:700;color:var(--brand)">${esc(revealed)}</span>
    <span style="font-size:11px;color:var(--muted)">${len} 個字母</span>
    ${posTag}
  </div>`;
}

// 選擇題答完：除了紅綠色，再用文字講清楚對或錯（色弱的學生只靠顏色分不出來）
function mcVerdict(optsId,correct,answer){
  const box=document.getElementById(optsId); if(!box) return;
  const v=document.createElement('div');
  v.className='pr-feedback '+(correct?'correct':'wrong');
  v.setAttribute('role','status');
  v.innerHTML=correct?'答對了！':'答錯了，正確答案是：<strong>'+esc(answer||'')+'</strong>';
  box.appendChild(v);
}
function lastQuestionLabel(btnId,isLast){ const b=document.getElementById(btnId); if(b) b.textContent=isLast?'看結果':'下一題'; }
// ══════════════════════════════════════════════════════════════
// BATTLE MODE ENGINE
// ══════════════════════════════════════════════════════════════
function startBattleMode(words, totalCount){
  battleHP = BATTLE_MAX_HP;
  battleGameOverCount = 0;
  battleStage = 0;
  battleTotalStages = Math.ceil(words.length / BATTLE_PER_STAGE);
  pickBattleLineup();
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
  document.getElementById('t-study').innerHTML = `
    <section class="bt-wrap" data-in-progress aria-label="打怪練習">
      <div class="bt-arena${monster.isBoss?' bt-boss':''}" id="bt-arena">
        <div class="bt-arena-info">
          <p class="bt-kicker">第 ${battleStage+1} / ${battleTotalStages} 關${monster.isBoss?' · 最終關':''}</p>
          <h2>${monster.name}</h2>
          <div class="bt-vital"><label for="bt-mhp">怪物體力</label><span id="bt-mhp-text"></span></div>
          <progress id="bt-mhp" max="${battleStageWords.length}" value="${battleMonsterHP}"></progress>
          <div class="bt-vital"><label for="bt-hp-bar">你的體力</label><span id="bt-hp"></span></div>
          <progress id="bt-hp-bar" max="${BATTLE_MAX_HP}" value="${battleHP}"></progress>
        </div>
        ${monsterVisualHTML(monster)}
      </div>
      <div class="bt-dialog panel">
        <p class="bt-kicker" id="dq-label"></p>
        <h3 class="bt-prompt" id="dq-word" tabindex="-1"></h3>
        <p class="bt-pos" id="dq-pos"></p>
        <div class="bt-options" id="dq-options"></div>
        <p id="bt-feedback" class="bt-feedback" role="status" aria-atomic="true"></p>
        <button type="button" id="dq-next" class="btn btn-p" hidden onclick="battleNext()">下一題</button>
      </div>
    </section>`;
  updateBattleMeters();
  showBattleQuestion();
}

function updateBattleMeters(){
  document.getElementById('bt-mhp').value=battleMonsterHP;
  document.getElementById('bt-mhp-text').textContent=`${battleMonsterHP} / ${battleStageWords.length}`;
  document.getElementById('bt-hp-bar').value=battleHP;
  document.getElementById('bt-hp').textContent=`${battleHP} / ${BATTLE_MAX_HP}`;
}
window.battleBackToPractice = function(){
  saveBattleProgress();
  battleMode=false; dailyMode=false; makeupDate=null;
  ensureStudyTab(true); stuTab('practice'); document.getElementById('battle-course')?.focus();
};
window.battleExit = async function(){
  if(document.getElementById('bt-arena') && !await uiConfirm('離開後，本場闖關進度不會保留。確定要離開？')) return;
  battleBackToPractice();
};

function showBattleQuestion(){
  const w = battleStageWords[battleStageQI];
  if(!w) return;
  document.getElementById('dq-next').hidden = true;
  const fb=document.getElementById('bt-feedback'); fb.textContent=''; fb.className='bt-feedback';
  const opts=document.getElementById('dq-options'); opts.replaceChildren(); delete opts.dataset.answered;
  const label=document.getElementById('dq-label'), prompt=document.getElementById('dq-word');
  const pos=document.getElementById('dq-pos');
  const isFill = (battleStage * BATTLE_PER_STAGE + battleStageQI) % 2 === 1;
  label.textContent=isFill?'拼出英文單字':'選出正確的中文意思';
  prompt.textContent=isFill?w.zh:w.en;
  const keys=isFill?spellingOptions(w,window._battleAllWords):null;
  const hint=keys?.size===1?getSpellingHint(w.en,w.pos,true):null;
  pos.textContent=hint||keys?.size>1?'':w.pos||'';
  if(isFill){
    opts.innerHTML=`${hint||''}${questionExample(w,keys)}<form class="bt-spell">
      <input id="dq-fill" type="text" aria-label="英文拼字" placeholder="輸入英文單字" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"/>
      <button type="submit" class="btn btn-p">送出答案</button>
    </form>`;
    opts.querySelector('form').addEventListener('submit',e=>{ e.preventDefault(); if(!e.isComposing) submitBattleFill(); });
  } else {
    meaningChoices(w,AW).forEach(c=>{
      const btn=document.createElement('button');
      btn.type='button'; btn.className='quiz-opt'; btn.textContent=c.zh;
      btn.onclick=()=>handleBattleAnswer(c.id===w.id, w.id, btn);
      opts.appendChild(btn);
    });
  }
  prompt.focus();
}

window.submitBattleFill = function(){
  const input = document.getElementById('dq-fill');
  if(!input || input.disabled) return;
  const ans = input.value.trim().replace(/\s+/g,' ');
  if(!ans) return;
  const w = battleStageWords[battleStageQI];
  const correct=spellingOptions(w,window._battleAllWords).has(spellingKey(ans));
  input.disabled = true;
  handleBattleAnswer(correct, w.id, null, ans);
};

async function handleBattleAnswer(correct, wid, btn, userAns){
  const w = battleStageWords[battleStageQI];
  const opts = document.getElementById('dq-options');
  if(!battleMode || !opts || opts.dataset.answered === String(battleStageQI)) return;
  opts.dataset.answered=String(battleStageQI);
  opts.querySelectorAll('button').forEach(b=>b.disabled=true);
  const correctSet = window._battleStageCorrectIds;
  const wrongSet = window._battleStageWrongIds;
  const fb = document.getElementById('bt-feedback');
  const next = document.getElementById('dq-next');
  const arena = document.getElementById('bt-arena');
  const inp=userAns?document.getElementById('dq-fill'):null;

  if(correct){
    const isFirstInStage = !correctSet.has(wid);
    const isFirstOverall = !dailyCorrectIds.includes(wid);
    correctSet.add(wid);
    if(isFirstOverall){
      dailyQC++; dailyQS += 10;
      dailyCorrectIds.push(wid);
      recordBattleProgress(wid,true);
    }
    if(isFirstInStage){ battleMonsterHP--; window._battleCombo++; }
    if(btn) btn.classList.add('correct');
    if(inp) inp.classList.add('correct');
    fb.classList.add('correct');
    const combo=window._battleCombo;
    const art=arena.querySelector('.bt-enemy-spot');
    art.classList.add('bt-hit');
    setTimeout(()=>art.classList.remove('bt-hit'),280);
    fb.textContent=battleMonsterHP<=0
      ? (getBattleMonster(battleStage).isBoss?'答對了，魔王倒下了！':'答對了，這一關通過了！')
      : combo>=3?`答對了！連續命中 ${combo} 次。`:'答對了！怪物少 1 點體力。';
    next.textContent=battleMonsterHP<=0
      ? (battleStage+1>=battleTotalStages?'看結果':'進入下一關') : '下一題';
    if(wrongSet.has(wid)){
      wrongSet.delete(wid);
      battleNotebook(wid,false);
    }
  } else {
    battleHP--;
    wrongSet.add(wid);
    if(!wrongWords.includes(wid)) wrongWords.push(wid);
    window._dailyForgot = window._dailyForgot || new Set();
    window._dailyForgot.add(wid);
    window._battleCombo=0;
    if(btn){
      btn.classList.add('wrong');
      opts.querySelectorAll('.quiz-opt').forEach(b=>{if(b!==btn && b.textContent===w.zh)b.classList.add('correct');});
    }
    if(inp) inp.classList.add('wrong');
    recordBattleProgress(wid,false);
    battleNotebook(wid,true);
    fb.classList.add('wrong');
    // 選中文意思的題目要給中文答案，拼字題才給英文。
    const answer=userAns!=null?w.en:w.zh;
    fb.textContent=battleHP<=0
      ? `答錯了。正確答案：${answer}。你的體力用完了。`
      : `答錯了。正確答案：${answer}。這個字稍後還會出現。`;
    next.textContent=battleHP<=0?'看結果':'下一題';
  }
  updateBattleMeters();
  next.hidden=false;
  next.focus();
}

// 打怪的答題紀錄和複習本先記在記憶體，通關、體力用完或離開時才一次寫回，不逐題寫入。
let battleDirty=false, battleDexDirty=false;
function recordBattleProgress(wid, correct){
  const u = CU_DATA;
  const qs = u.quiz_stats || {};
  if(!qs[wid]) qs[wid] = {attempts:0, correct:0};
  qs[wid].attempts++;
  if(correct) qs[wid].correct++;
  u.quiz_stats = qs;
  battleDirty=true;
}
function battleNotebook(wid, add){
  const nb=new Set(CU_DATA.notebook||[]);
  if(add===nb.has(wid)) return;
  if(add) nb.add(wid); else nb.delete(wid);
  CU_DATA.notebook=[...nb];
  battleDirty=true;
}
function saveBattleProgress(){
  if(!battleDirty||!CU||!CU_DATA) return;
  const dex=battleDexDirty; battleDirty=false; battleDexDirty=false;
  return updateOne('users',CU.id,{quiz_stats:CU_DATA.quiz_stats||{},notebook:CU_DATA.notebook||[],...(dex?{achievements:CU_DATA.achievements||[]}:{})}).catch(()=>{ battleDirty=true; battleDexDirty||=dex; });
}

window.battleNext = function(){
  if(battleHP <= 0){ battleGameOver(); return; }
  if(battleMonsterHP <= 0){
    if(battleStage+1 >= battleTotalStages){ finishDailyTask(); return; }
    battleStage++;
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

function battleGameOver(){
  battleGameOverCount++;
  window._battleCombo=0;
  saveBattleProgress();   // 體力用完也把答錯的字記下來，就算學生不再打也留得住

  // Keep the existing retry rule: restore health and replay this stage, not the whole game.
  battleHP=BATTLE_MAX_HP;
  const start=battleStage*BATTLE_PER_STAGE;
  battleStageWords=shuffle(window._battleAllWords.slice(start,start+BATTLE_PER_STAGE));
  battleStageQI=0;
  battleMonsterHP=battleStageWords.length;
  window._battleStageCorrectIds=new Set();
  window._battleStageWrongIds=new Set();
  renderBattleResult('retry','這關再試一次',
    '再打一場會從這一關開始，你的體力會回到 3 點。');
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
  if(!nb.size){uiAlert('複習本已是空的');return;}
  if(!await uiConfirm('確定要移出複習本的所有單字？')) return;
  btn.textContent='移出中...';btn.disabled=true;
  await Promise.all([...nb].map(wid=>removeFromNotebook(wid)));
  renderNotebook();
};
function loadQC(){
  const sel=document.getElementById('quiz-course'), prev=sel.value;
  sel.replaceChildren();
  if(!AC.length) sel.append(new Option('尚未有課程',''));
  AC.forEach(c=>sel.append(new Option(c.name,c.id)));
  if(AC.some(c=>c.id===prev)) sel.value=prev;
  sel.disabled=!AC.length;
  const onChange=()=>{
    const n=AW.filter(w=>w.cid===sel.value).length;
    const mode=document.getElementById('quiz-mode').value;
    document.getElementById('quiz-start').disabled=n<4;
    document.getElementById('quiz-setup-note').textContent=n<4
      ? (AC.length?'此課程至少要有 4 個單字才能出題。':'有課程後，就可以在這裡開始測驗。')
      : mode==='mc'?'看英文，選出中文意思。':mode==='fill'?'看中文，拼出英文單字。':'選擇題和拼字題隨機出現。';
  };
  sel.onchange=document.getElementById('quiz-mode').onchange=onChange;onChange();
}
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
window.startQuiz=function(){
  if(pendingQuizAnswer) return;
  const cid=document.getElementById('quiz-course').value;
  const cnt=parseInt(document.getElementById('quiz-count').value);
  const mode=document.getElementById('quiz-mode').value;
  const pool=AW.filter(w=>w.cid===cid);
  if(pool.length<4){uiAlert('該課程單字不足 4 個，無法出題');return;}
  QW=shuffle([...pool]).slice(0,Math.min(cnt,pool.length));
  QI=0;QS=0;QC=0;window._quizMode=mode;window._quizSource=null;
  document.getElementById('quiz-setup').style.display='none';
  document.getElementById('quiz-game').style.display='grid';
  document.getElementById('quiz-result').style.display='none';
  showQ();
};
function getQType(mode){if(mode==='mc')return 'mc';if(mode==='fill')return 'fill';return Math.random()<0.5?'mc':'fill';}
function showQ(){
  const w=QW[QI];const qtype=getQType(window._quizMode||'mc');QW[QI]._qtype=qtype;
  document.getElementById('q-progress').textContent='第 '+(QI+1)+' / '+QW.length+' 題';
  document.getElementById('q-bar').style.width=Math.round((QI+1)/QW.length*100)+'%';
  document.getElementById('q-score-tag').textContent='積分：'+QS;
  document.getElementById('q-next-btn').style.display='none';
  document.getElementById('q-options').innerHTML='';
  document.getElementById('q-question-label').textContent=qtype==='fill'?'拼出英文單字':'選出正確的中文意思';
  if(qtype==='fill'){
    document.getElementById('q-word').textContent=w.zh;
    const keys=spellingOptions(w,QW);
    const hint=keys.size===1?getSpellingHint(w.en,w.pos,true):null;
    document.getElementById('q-pos').textContent=hint||keys.size>1?'':(w.pos||'');
    const opts=document.getElementById('q-options');
    opts.innerHTML=`${hint||''}${questionExample(w,keys)}<form class="pr-spell">
      <input id="fill-input" type="text" aria-label="英文拼字" placeholder="輸入英文單字" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"/>
      <button type="submit" class="btn btn-p">送出答案</button>
    </form><p id="fill-result" role="status" class="pr-feedback" hidden></p>`;
    opts.querySelector('form').onsubmit=e=>{e.preventDefault();submitFill();};
  } else {
    document.getElementById('q-word').textContent=w.en;
    document.getElementById('q-pos').textContent=w.pos||'';
    const opts=document.getElementById('q-options');
    meaningChoices(w,AW).forEach(c=>{const btn=document.createElement('button');btn.className='quiz-opt';btn.textContent=c.zh;btn.onclick=()=>answerMC(btn,c.id===w.id,w.id);opts.appendChild(btn);});
  }
  document.getElementById('q-word').focus();
}
window.submitFill=async function(){
  const input=document.getElementById('fill-input');if(!input||input.disabled||pendingQuizAnswer)return;
  const ans=input.value.trim();if(!ans)return;
  const w=QW[QI];const correct=spellingOptions(w,QW).has(spellingKey(ans));
  if(QW[QI]) QW[QI]._correct=correct; // track for notebook suggestion
  input.disabled=true;document.querySelectorAll('#q-options button').forEach(b=>b.disabled=true);
  const res=document.getElementById('fill-result');res.hidden=false;
  input.classList.add(correct?'correct':'wrong');res.classList.add(correct?'correct':'wrong');
  res.textContent=correct?'答對了！':'答錯了。可用的答案：'+w.en;
  await saveQuizAnswer(w.id,correct);
};
function prepareQuizScore(wid,correct){
  const u=CU_DATA, id=CU.id, stats=u.quiz_stats||{};
  const previous=stats[wid]||{attempts:0,correct:0};
  const patch={quiz_stats:{...stats,[wid]:{attempts:previous.attempts+1,correct:previous.correct+(correct?1:0)}}};
  let add=0;
  if(correct){
    // 自由測驗不改已學會，同一天最多拿 100 分。
    const today=todayStr(), pr=u.practice?.d===today?u.practice:{d:today,pts:0};
    add=(pr.pts||0)<FREE_QUIZ_DAILY_CAP?10:0;
    if(add){patch.score=(u.score||0)+add;patch.practice={...pr,d:today,pts:(pr.pts||0)+add};}
  } else if(!getNotebook().has(wid)) {
    patch.notebook=[...getNotebook(),wid];
  }
  return {u,id,patch,correct,add};
}
async function commitQuizScore(entry){
  // 答題統計、積分和錯字一次寫入；重試使用同一份數值，不重新加分或計次。
  await updateOne('users',entry.id,entry.patch);
  if(CU?.id!==entry.id || CU_DATA!==entry.u) return false;
  Object.assign(entry.u,entry.patch);
  if(entry.correct){QC++; QS+=entry.add;}
  document.getElementById('stu-score').textContent=entry.u.score||0;
  document.getElementById('q-score-tag').textContent='積分：'+QS;
  return true;
}
async function updateScore(wid,correct=true){
  return commitQuizScore(prepareQuizScore(wid,correct));
}
async function saveQuizAnswer(wid,correct){
  if(pendingQuizAnswer) return;
  const entry=prepareQuizScore(wid,correct);
  pendingQuizAnswer=entry;
  document.getElementById('quiz-change').disabled=true;
  await sendQuizAnswer(entry);
}
async function sendQuizAnswer(entry){
  if(entry!==pendingQuizAnswer || entry.sending) return;
  entry.sending=true;
  const status=document.getElementById('quiz-save-status'), retry=document.getElementById('quiz-save-retry');
  retry.hidden=true;
  status.hidden=false;status.textContent='正在儲存這題，請稍候…';
  const timer=setTimeout(()=>{if(pendingQuizAnswer===entry) status.textContent='連線較慢，還在儲存。請先不要關閉或重新整理。';},5000);
  try {
    if(!await commitQuizScore(entry)||pendingQuizAnswer!==entry) return;
    pendingQuizAnswer=null;
    status.hidden=true;
    document.getElementById('quiz-change').disabled=false;
    const next=document.getElementById('q-next-btn');
    lastQuestionLabel('q-next-btn',QI>=QW.length-1);
    next.style.display='block';
    next.focus();
  } catch {
    if(pendingQuizAnswer!==entry) return;
    status.textContent='這題還沒確認儲存，請重試。重試不會重複加分。';
    retry.hidden=false;
    retry.focus();
  } finally {
    clearTimeout(timer);
    entry.sending=false;
  }
}
window.retryQuizSave=function(){
  if(pendingQuizAnswer) sendQuizAnswer(pendingQuizAnswer);
};
async function answerMC(btn,correct,wid){
  if(pendingQuizAnswer) return;
  document.querySelectorAll('#q-options .quiz-opt').forEach(b=>b.disabled=true);
  if(QW[QI]) QW[QI]._correct=correct; // track for notebook suggestion
  const cz=AW.find(w=>w.id===wid)?.zh;
  if(correct){btn.classList.add('correct');}
  else{btn.classList.add('wrong');document.querySelectorAll('#q-options .quiz-opt').forEach(b=>{if(b!==btn&&b.textContent===cz)b.classList.add('correct');});}
  mcVerdict('q-options',correct,cz);
  await saveQuizAnswer(wid,correct);
}
window.nextQuestion=function(){if(pendingQuizAnswer)return;QI++;if(QI>=QW.length){showResult();return;}showQ();};
function showResult(){
  document.getElementById('quiz-game').style.display='none';document.getElementById('quiz-result').style.display='grid';
  const pct=Math.round(QC/QW.length*100);
  document.getElementById('r-correct').textContent=QC+'/'+QW.length;
  document.getElementById('r-pct').textContent=pct+'%';
  document.getElementById('r-pts').textContent='+'+QS;
  document.getElementById('r-title').focus();
  document.getElementById('quiz-suggestions').replaceChildren();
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
      const container=document.getElementById('quiz-suggestions');
      const suggestDiv=document.createElement('div');
      suggestDiv.style.cssText='margin-top:12px;text-align:left';
      const removableWords=correctInQuiz.map(wid=>allWords.find(w=>w.id===wid)).filter(Boolean);
      suggestDiv.innerHTML=`<div style="background:var(--sl);border-radius:8px;padding:14px">
        <div class="bold text-sm mb8" style="color:var(--success)">這些複習本單字你答對了！</div>
        ${removableWords.map(w=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:5px 8px;background:#fff;border-radius:6px;margin-bottom:5px">
          <span class="bold text-sm en-syllable" data-word="${esc(w.en)}">${esc(w.en)}</span><span class="text-muted text-sm">${esc(w.zh)}</span>
          <button class="btn btn-sm" onclick="removeFromNotebookUI('${w.id}',this)" style="color:var(--success);border-color:var(--success);font-size:12px">移出</button>
        </div>`).join('')}
        <button class="btn mt8" style="width:100%;font-size:13px" data-remove-all>全部移出複習本</button>
      </div>`;
      suggestDiv.querySelector('[data-remove-all]').onclick=function(){ removeAllSuggested(correctInQuiz,this); };
      container.appendChild(suggestDiv);
      colorSyllableSpans(suggestDiv);
    }
    window._quizSource=null;
  }
}
window.resetQuiz=function(){if(pendingQuizAnswer)return; document.getElementById('quiz-change').disabled=false; document.getElementById('quiz-save-status').hidden=true; document.getElementById('quiz-save-retry').hidden=true;document.getElementById('quiz-setup').style.display='grid';document.getElementById('quiz-game').style.display='none';document.getElementById('quiz-result').style.display='none';if(_stuTab==='quiz') document.getElementById('quiz-course').focus();};

window.changeQuizSetup=async function(){
  if(pendingQuizAnswer)return;
  if(await uiConfirm('重新選題會結束這一輪，已獲得的積分會保留。要繼續嗎？')) resetQuiz();
};

// ── rank ──────────────────────────────────────────────────────
let rankMode = 'class'; // 'class' | 'week'（本週班級）| 'school'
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
    ? '只顯示前 '+SCHOOL_RANK_LIMIT+' 名' : mode==='week' ? '這週一起，班上每個人多拿的分數' : '';
  list.innerHTML='<div class="loading">載入中...</div>';
  let allUsers;
  const w=rankWeek();
  try {
    allUsers=await getRankDocs(mode==='week'?'class':mode,student);
    if(mode==='week') allUsers=[...allUsers].sort((a,b)=>weekGain(b,w)-weekGain(a,w)||(b.score||0)-(a.score||0)||a.id.localeCompare(b.id));
  }
  catch(e) { if(stillHere()) list.textContent='暫時無法讀取排名，請再點一次排名分頁。'; return; }
  if(!stillHere()) return;
  list.innerHTML='';
  if(!allUsers.length){list.innerHTML='<p class="text-muted text-sm" style="padding:8px">暫無排名資料</p>';return;}
  allUsers.forEach((u,i)=>{
    const isMe=u.id===CU.id;const medal=i===0?'🥇':i===1?'🥈':i===2?'🥉':'';
    const row=document.createElement('div');row.className='rank-row';
    const name=isMe?(CU.name||u.name||u.id):(u.name||u.id), pts=mode==='week'?'+'+weekGain(u,w):(Number(u.score)||0);
    row.innerHTML=`<div style="width:28px;text-align:center;font-size:15px">${medal||'<span style="font-size:13px;color:var(--muted)">#'+(i+1)+'</span>'}</div><div class="avatar" style="${isMe?'background:var(--brand);color:#fff':''}">${esc([...name][0]||'')}</div><div style="flex:1"><div class="bold text-sm">${esc(name)}${isMe?' <span style="color:var(--brand)">(我)</span>':''}</div><div class="text-muted" style="font-size:12px">已學 ${Number(u.learned)||0} 個・完成 ${Number(u.done)||0} 課</div></div><div class="bold" style="color:var(--brand);font-size:16px">${pts} 分</div>`;
    list.appendChild(row);
  });
  if(mode==='school' && !allUsers.some(u=>u.id===student.id)){
    const scope=document.getElementById('rank-scope');
    scope.textContent='只顯示前 '+SCHOOL_RANK_LIMIT+' 名。你的名次請見班級排名。';
    const cachedClass=rankReads.get(rankKey('class',student));
    if(rankFresh(cachedClass)){
      const classmates=await cachedClass.promise.catch(()=>[]);
      if(stillHere()){
        const pos=classmates.findIndex(u=>u.id===student.id);
        if(pos>=0) scope.textContent='只顯示前 '+SCHOOL_RANK_LIMIT+' 名。你的班級排名：第 '+(pos+1)+' 名。';
      }
    }
  }
}
window.switchRankMode=function(mode){
  if(_stuTab!=='rank' || !['class','week','school'].includes(mode)) return;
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
  // 一次過關＝某一天第一次作答就全對（不用訂正）；完美測驗＝累積 5 天這樣。舊的 id 不變，已拿到的人照樣保留。
  {id:'first_try',icon:'🏹',name:'一次過關',desc:'每日測驗第一次作答就全部答對，不用訂正',check:u=>doneDayCount(u,true)>=1},
  goalBadge({id:'perfect_quiz',icon:'🎯',name:'完美測驗',desc:'累積 5 天每日測驗第一次就全部答對',goal:5,label:'已完成',unit:'天',prog:u=>doneDayCount(u,true)}),
  {id:'score_100',icon:'💰',name:'百分達人',desc:'累積 100 分',check:u=>(u.score||0)>=100},
  {id:'score_500',icon:'🤑',name:'積分高手',desc:'累積 500 分',check:u=>(u.score||0)>=500},
  // 長期成就：都從已存的資料算，成就頁顯示進度
  ...[
    {id:'days_100',icon:'📅',name:'百日修行',desc:'累積 100 天完成每日任務',goal:100,label:'已完成',unit:'天',prog:u=>doneDayCount(u)},
    {id:'streak_60',icon:'⚡',name:'六十天不間斷',desc:'連續 60 天完成每日任務',goal:60,label:'目前連續',unit:'天',prog:u=>streakDays(u)},
    {id:'streak_100',icon:'👑',name:'百日連勝',desc:'連續 100 天完成每日任務',goal:100,label:'目前連續',unit:'天',prog:u=>streakDays(u)},
    {id:'words_1000',icon:'🚀',name:'千字達人',desc:'學習 1000 個單字',goal:1000,label:'已學',unit:'個字',prog:u=>Object.keys(u.known||{}).length},
    {id:'words_2000',icon:'🏰',name:'兩千字大師',desc:'學習 2000 個單字',goal:2000,label:'已學',unit:'個字',prog:u=>Object.keys(u.known||{}).length},
    {id:'grad_100',icon:'🧠',name:'百字畢業',desc:'100 個字複習到畢業',goal:100,label:'已畢業',unit:'個字',prog:u=>Object.values(u.sr||{}).filter(e=>e?.grad).length},
    {id:'score_1000',icon:'💵',name:'千分富翁',desc:'累積 1000 分',goal:1000,label:'已累積',unit:'分',prog:u=>u.score||0},
    {id:'score_3000',icon:'🏦',name:'積分大亨',desc:'累積 3000 分',goal:3000,label:'已累積',unit:'分',prog:u=>u.score||0},
    {id:'monsters_50',icon:'⚔️',name:'怪物獵人',desc:'打怪通關，累積打倒 50 隻怪物',goal:50,label:'已打倒',unit:'隻',prog:dexDefeats},
    {id:'dex_all',icon:'📖',name:'圖鑑全收集',desc:`打倒全部 ${BATTLE_MONSTERS.length} 種怪物`,goal:BATTLE_MONSTERS.length,label:'已收集',unit:'種',prog:dexKinds},
  ].map(a=>goalBadge({...a,long:true})),
];
function goalBadge(a){ return {...a,check:u=>a.prog(u)>=a.goal}; }
function checkStreak(u,days){ return streakDays(u)>=days; }
// 新達成的成就加進 u.achievements（只改記憶體），回傳新解鎖的
function earnAchievements(u){
  const earned=new Set(u.achievements||[]);const newBadges=[];
  ACHIEVEMENTS.forEach(a=>{if(!earned.has(a.id)&&a.check(u)){earned.add(a.id);newBadges.push(a);}});
  if(newBadges.length) u.achievements=[...earned];
  return newBadges;
}
function checkAchievements(u){
  const newBadges=earnAchievements(u);
  if(newBadges.length) updateOne('users',CU.id,{achievements:u.achievements});
  return newBadges;
}
let achievementToastTimer;
function clearAchievementToast(){
  clearTimeout(achievementToastTimer);
  const toast=document.getElementById('achievement-toast');
  toast.textContent='';
  toast.classList.remove('is-visible');
}
function showAchievementToast(badges){
  if(!badges.length)return;
  const toast=document.getElementById('achievement-toast');
  clearAchievementToast();
  toast.textContent=`解鎖 ${badges.length} 個成就：${badges.map(b=>b.name).join('、')}`;
  toast.classList.add('is-visible');
  achievementToastTimer=setTimeout(clearAchievementToast,4500);
}
function getEarnedAchievements(u){const earned=new Set(u.achievements||[]);return ACHIEVEMENTS.map(a=>({...a,done:earned.has(a.id)||a.check(u)}));}
function renderBadges(){
  const list=document.getElementById('badges-list');const u=CU_DATA;
  const all=getEarnedAchievements(u);const earned=all.filter(a=>a.done).length;
  const row=a=>{
    const n=a.goal&&!a.done?Math.min(a.prog(u),a.goal):null;
    return `<div class="bdg-row${a.done?'':' locked'}"><div class="bdg-ic" aria-hidden="true">${a.icon}</div><div style="flex:1;min-width:0"><div class="bold text-sm">${a.name}${a.done?' <span style="color:var(--success)">✓</span>':''}</div><div class="text-muted" style="font-size:12px">${a.desc}</div>
      ${n===null?'':`<div class="bdg-prog"><progress max="${a.goal}" value="${n}" aria-label="${a.name}進度"></progress><span>${a.label} ${n} / ${a.goal} ${a.unit}</span></div>`}</div></div>`;
  };
  list.innerHTML=`<div class="bold text-sm mb12">${earned} / ${all.length} 個成就已解鎖</div><div class="progress-bar mb12"><div class="progress-fill" style="width:${Math.round(earned/all.length*100)}%"></div></div>
    ${all.filter(a=>!a.long).map(row).join('')}
    <h3 class="bdg-h">長期成就</h3><p class="text-muted" style="font-size:12px;margin:0 0 4px">要花好幾個月慢慢累積的目標。</p>
    ${all.filter(a=>a.long).map(row).join('')}`;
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
  if(teacherTodaySwitching) return;
  if(t==='accounts'&&!isSuper()) t='settings';
  if(ADMIN_TAB==='students'&&t!=='students') cancelGradeExport();
  if(ADMIN_TAB==='import'&&t!=='import')vocabularyFileImport?.clear();
  ADMIN_TAB=t;
  const teacherToday=t==='today'&&!isSuper();
  document.getElementById('s-admin').classList.toggle('teacher-today-active',teacherToday);
  if(!teacherToday){ document.getElementById('teacher-today-detail')?.close(); closeTeacherWrongReport(); }
  const g=adminGroupOf(t), subs=adminTabsOf(g);
  document.querySelectorAll('#admin-tab-bar .tab').forEach(x=>{
    const active=x.dataset.group===g;
    x.classList.toggle('active',active);
    if(active) x.setAttribute('aria-current','page'); else x.removeAttribute('aria-current');
  });
  const sub=document.getElementById('admin-sub-bar');
  sub.style.display=subs.length>1?'flex':'none';
  sub.innerHTML=subs.length>1?subs.map(([k,label])=>`<button type="button" class="seg${k===t?' active':''}"${k===t?' aria-current="page"':''} onclick="adminTab('${k}')">${label}</button>`).join(''):'';
  // 帳號頁和班級清單不分班，其餘都跟著上方選的班級
  document.getElementById('admin-class-bar').style.display=(t==='accounts'||t==='classes'||teacherToday)?'none':'flex';
  ADMIN_SECTIONS.forEach(n=>{
    const el2=document.getElementById('at-'+n);if(el2)el2.style.display=n===t?'block':'none';
  });
  if(t==='today')renderToday();
  if(t==='grammar') setTimeout(renderAdminGrammar, 50);
  if(t==='accounts')renderAccountList();
  if(t==='classes')renderClassList();
  if(t==='words'){ if(window._wordSelection)window._wordSelection.clear(); updateFC();renderWords();}
  if(t==='courses'){document.getElementById('course-create-hint').hidden=!isSuper();document.getElementById('batch-assign-btn').hidden=!isSuper();renderAdminCourses();}
  if(t==='import')updateIC();
  if(t==='students'){
    // set default date range to last 7 days
    const toEl=document.getElementById('filter-date-to');
    const fromEl=document.getElementById('filter-date-from');
    if(toEl&&!toEl.value) toEl.value=todayStr();
    if(fromEl&&!fromEl.value) fromEl.value=dayShift(todayStr(),-6);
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
  const cls=adminClassOptions().find(c=>c.id===cid);
  if(!cls) return;
  const previous=CURRENT_CLASS;
  CURRENT_CLASS=cls;
  if(previous!==cls){
    if(ADMIN_TAB==='import'){
      vocabularyFileImport?.prepareClassChange();
      const paste=document.getElementById('import-course');
      paste.value='';paste.disabled=true;
      document.getElementById('import-msg').textContent='';
    }
    else vocabularyFileImport?.clear();
    closeTeacherWrongReport();cancelGradeExport();clearTeacherClassRead();
  }
  // 換班要讀資料：先讓選單和內容一起進入「切換中」，不要讓舊班的內容掛在新班名底下
  const sel0 = document.getElementById('admin-class-select'), pane = document.getElementById('at-' + ADMIN_TAB);
  if (sel0) { sel0.value = cid; sel0.disabled = true; }
  if (pane && rerender) { pane.style.opacity = '.35'; pane.style.pointerEvents = 'none'; }
  try { await loadAllForClass(cid,isSuper()); }
  catch(e){
    if(CURRENT_CLASS===cls){
      CURRENT_CLASS=previous;
      if(sel0) sel0.value=previous?.id||'';
      if(ADMIN_TAB==='import')updateIC();
    }
    throw e;
  }
  finally {
    if (sel0 && CU) sel0.disabled = adminClassOptions().length < 2;
    if (pane) { pane.style.opacity = ''; pane.style.pointerEvents = ''; }
  }
  if (CURRENT_CLASS?.id !== cid) return;        // 載入途中又換了別班
  try { localStorage.setItem('vm_admin_class',cid); } catch {}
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
  if(!isSuper()) return renderTeacherToday();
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
      <div class="text-muted text-sm">貼上學生名單就能一次建立帳號，建立後學生用帳號密碼登入。</div>
      <button type="button" class="btn btn-p mt8" onclick="adminTab('students');openAddStudents()">新增學生</button>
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
  const original=btn?.textContent||'複製名單';
  try { await navigator.clipboard.writeText(window._todayTodo || ''); if (btn) { btn.textContent = '已複製'; setTimeout(() => { btn.textContent = original; }, 1500); } }
  catch { uiCopyBox(window._todayTodo || ''); }
};
window.openStudentFromToday = async function(id) {
  if(!isSuper()) return;
  const owner=CU, cls=CURRENT_CLASS;
  adminTab('students');
  const u = (window._cachedUsers || []).find(x => x.id === id) || await getOne('users', id);
  if (u && CU===owner && CURRENT_CLASS===cls && ADMIN_TAB==='students') showStudentDetail(u);
};

// 老師工作台只呈現目前班級；導覽不讀排名，也不要求變更規則。
let teacherTodayView=null, teacherTodaySwitching=null;
let teacherClassRead=null, studentListRequest=0;
const teacherHistoryReads=new Map();
const TEACHER_HISTORY_TTL=30_000, TEACHER_HISTORY_CACHE_MAX=32;
let historyViewRequest=0;
let teacherExportCache=null, teacherExportGeneration=0;
const TEACHER_EXPORT_TTL=30_000;
function clearTeacherExports(){ teacherExportCache=null; teacherExportGeneration++; }
function clearTeacherClassRead(){ teacherClassRead=null; teacherHistoryReads.clear(); clearTeacherExports(); }
async function teacherUsesSummaries(){
  if(isSuper()) return false;
  const snap=await getDocFromServer(doc(db,C('settings'),'class_progress_rollout'));
  return snap.exists() && snap.data().teacherSummariesOnly===true;
}
const classSummaryRows=(cid,day)=>getDocsFromServer(collection(db,C('class_progress'),cid,'days',day,'students'));
function summaryDays(count){
  return Array.from({length:count},(_,i)=>dayShift(todayStr(),i-count+1));
}
// 台灣時間正式啟用逐班隔離的日期；只用於顯示說明，不影響資料讀取及分類。
const CLASS_SUMMARY_START_DAY='2026-12-10';
const NO_PROGRESS_RECEIVED='未收到紀錄';
function summaryLabel(d,date){
  if(d?.status==='completed') return '已完成';
  if(d?.status==='studied') return '已背完，待測驗';
  if(d?.status==='study') return '已收到部分進度';
  return !d&&date&&date<CLASS_SUMMARY_START_DAY?'啟用前，未補登':NO_PROGRESS_RECEIVED;
}
function summaryAccuracy(d){
  return d?.status==='completed'&&Number.isInteger(d?.accuracy)?d.accuracy+'%':d?.status==='completed'?'未記錄答對率':'';
}
const canReadTeacherClass=(owner,cid)=>!!cid && CU===owner && !isSuper() && owner?.assignedClasses?.includes(cid);
// 只暫存在本次登入的記憶體；換班、登出、重新讀取名冊時清除。
function readScopedHistory(owner,cid,id,day,{fresh=false}={}){
  if(CURRENT_CLASS?.id!==cid||!canReadTeacherClass(owner,cid)) return Promise.reject(new Error('沒有這個班的讀取權限'));
  const key=JSON.stringify([owner.id,cid,id,day]), old=teacherHistoryReads.get(key);
  if(!fresh&&old?.owner===owner&&(!old.at||Date.now()-old.at<TEACHER_HISTORY_TTL)) return old.promise;
  const entry={owner,at:0};
  teacherHistoryReads.delete(key);
  teacherHistoryReads.set(key,entry);
  if(teacherHistoryReads.size>TEACHER_HISTORY_CACHE_MAX) teacherHistoryReads.delete(teacherHistoryReads.keys().next().value);
  const check=()=>{
    if(teacherHistoryReads.get(key)!==entry||CURRENT_CLASS?.id!==cid||!canReadTeacherClass(owner,cid))
      throw new Error('讀取期間班級或登入已變更');
  };
  entry.promise=(async()=>{
    const rows=[], days=Array.from({length:14},(_,i)=>dayShift(day,i-13));
    for(let i=0;i<days.length;i+=7){
      check();
      rows.push(...await Promise.all(days.slice(i,i+7).map(async date=>{
        const snap=await getDocFromServer(doc(db,C('class_progress'),cid,'days',date,'students',id));
        return {date,data:snap.exists()?snap.data():null};
      })));
    }
    check();
    entry.at=Date.now();
    return rows;
  })().catch(e=>{
    if(teacherHistoryReads.get(key)===entry) teacherHistoryReads.delete(key);
    throw e;
  });
  return entry.promise;
}

async function showScopedStudent(id,cid,name,{fresh=false}={}){
  const owner=CU, detail=document.getElementById('student-detail-view'), title=document.getElementById('stu-panel-title');
  if(ADMIN_TAB!=='students'||CURRENT_CLASS?.id!==cid||!canReadTeacherClass(owner,cid)) return;
  const view=++historyViewRequest, listRequest=studentListRequest, day=todayStr();
  title.textContent=name+'（'+id+'）';
  document.getElementById('stu-back-btn').style.display='inline-flex';
  cancelGradeExport();
  document.getElementById('stu-list-tools').style.display='none';
  document.getElementById('student-list-view').style.display='none';
  detail.style.display='block';
  detail.textContent='正在讀取本班近 14 天的進度…';
  const current=()=>view===historyViewRequest&&listRequest===studentListRequest&&canReadTeacherClass(owner,cid)
    &&CURRENT_CLASS?.id===cid&&ADMIN_TAB==='students'&&detail.style.display!=='none';
  try{
    const rows=await readScopedHistory(owner,cid,id,day,{fresh});
    if(!current()) return;
    detail.innerHTML='<div class="card"><div class="flex gap8 mb8" style="flex-wrap:wrap;justify-content:space-between;align-items:center">'
      +'<div class="bold">本班近 14 天的紀錄</div><button type="button" class="btn btn-sm" data-history-reload>重新讀取</button></div>'
      +'<p class="text-muted text-sm">全份紀錄需要由主管查看或重置。未收到紀錄不代表學生沒有開始。</p>'
      +'<p class="text-muted text-sm">班級摘要自 '+CLASS_SUMMARY_START_DAY+' 起啟用；啟用前沒有摘要的日期標為「啟用前，未補登」。</p>'
      +rows.map(({date,data})=>'<div class="today-row"><span>'+date+'</span><strong>'+summaryLabel(data,date)+'</strong><span>'+summaryAccuracy(data)+'</span></div>').join('')+'</div>';
    detail.querySelector('[data-history-reload]').onclick=()=>{if(current()) showScopedStudent(id,cid,name,{fresh:true});};
  }catch{if(current()) detail.textContent='無法讀取本班紀錄，請回到名單再試。';}
}
async function readClassRoster(cid){
  const snap=await getDocsFromServer(query(collection(db,C('accounts')),where('classes','array-contains',cid)));
  return snap.docs.filter(d=>d.data().role==='student').map(d=>({...d.data(),id:d.id}));
}
// 帳號名冊是班級歸屬的來源；進度文件不用補存班級。單次最多同時讀 8 個學生。
function readTeacherClass(cid,{fresh=false}={}){
  const owner=CU;
  if(CURRENT_CLASS?.id!==cid || !canReadTeacherClass(owner,cid)) return Promise.reject(new Error('沒有這個班的讀取權限'));
  if(fresh){ teacherHistoryReads.clear(); clearTeacherExports(); }
  const day=todayStr(), old=teacherClassRead;
  if(!fresh && old?.owner===owner && old.cid===cid && old.day===day && (!old.at || Date.now()-old.at<30000)) return old.promise;
  const entry={owner,cid,day,at:0};
  teacherClassRead=entry;
  const check=()=>{
    if(CU!==owner || CURRENT_CLASS?.id!==cid || teacherClassRead!==entry) throw new Error('讀取期間班級或登入已變更');
  };
  entry.promise=(async()=>{
    const [accounts,isolated]=await Promise.all([readClassRoster(cid),teacherUsesSummaries()]), users=[];
    check();
    if(isolated){
      const rows=await classSummaryRows(cid,day);
      check();
      const keep=new Set(accounts.map(a=>a.id)), key=cid+'_'+day;
      for(const d of rows.docs){
        if(!keep.has(d.id)) continue;
        const x=d.data();
        users.push({id:d.id,summary:{status:x.status,accuracy:x.accuracy},daily_progress:{[key]:{quizDone:x.status==='completed',studyDone:x.status==='studied'||x.status==='completed',quizStarted:x.status==='study',finalPct:x.accuracy}}});
      }
      entry.at=Date.now();
      return {accounts,users,isolated:true};
    }
    for(let i=0;i<accounts.length;i+=8){
      const docs=await Promise.all(accounts.slice(i,i+8).map(a=>getDocFromServer(doc(db,C('users'),a.id))));
      check();
      for(const d of docs) if(d.exists()) users.push({...d.data(),id:d.id});
    }
    entry.at=Date.now();
    return {accounts,users};
  })().catch(e=>{if(teacherClassRead===entry) clearTeacherClassRead();throw e;});
  return entry.promise;
}
const TEACHER_BADGES={
  done:'今日任務已完成',
  studied:'已背完，待測驗',
  partial:'已收到部分進度',
  unseen:NO_PROGRESS_RECEIVED,
  waiting:NO_PROGRESS_RECEIVED,
  none:'今日無任務',
};
function teacherTaskEvidence(u,dp,today,validIds,ordered,cid,settings){
  if(dp?.quizDone) return 'done';   // 0% 仍可能完成訂正，不可當成未完成
  if(dp?.studyDone) return 'studied';
  if(dp?.doneIds?.length||dp?.quizStarted) return 'partial';
  if(!validIds.size) return 'none';
  if(!u) return 'unseen';
  // 學生可能已用完新字。只在有完整基礎資料、沒有到期或逾期複習、也沒有手動指定時判定無任務。
  if(u.known && u.sr && !Array.isArray(u.known) && typeof u.known==='object' && !Array.isArray(u.sr) && typeof u.sr==='object'){
    const plan=settings.todayPlan?.wordIds;
    const cap=Math.max((settings.newWordsPerDay||20)*3,60);
    const manual=Array.isArray(plan)&&plan.length>0;
    const hasReview=[...validIds].some(w=>{const d=(u.sr[cid+'_'+w]||u.sr[w])?.nextDate;return typeof d==='string'&&!!d&&d<=today;});   // 逾期複習也會排進今天的任務
    const hasNew=manual ? plan.slice(0,cap).some(w=>validIds.has(w)) : !u.known[ordered.at(-1)];
    if(!hasReview && !hasNew) return 'none';
  }
  return 'waiting';
}
async function renderTeacherToday(reload=false){
  const box=document.getElementById('at-today');
  const owner=CU, cls=CURRENT_CLASS, today=todayStr(), settings=APP_SETTINGS;
  document.getElementById('teacher-today-detail').close();
  closeTeacherWrongReport();
  window._todayTodo='';
  const v={owner,cls,today,filter:'todo',rows:null,loading:true};
  teacherTodayView=v; paintTeacherToday(v);
  if(!cls){v.loading=false;paintTeacherToday(v);return;}
  const current=()=>teacherTodayView===v && CU===owner && CURRENT_CLASS===cls && APP_SETTINGS===settings && ADMIN_TAB==='today';
  try{
    const needsPlan=reload||settings.todayPlanDay!==today;
    const readPlan=async()=>{
      if(!needsPlan) return settings.todayPlan;
      // An explicit update must check the current class/day's live assignment, not a stale offline plan.
      const snapshot=await getDocFromServer(doc(db,C('daily_plan'),cls.id+'_'+today));
      return snapshot.exists()?snapshot.data():null;
    };
    const [{accounts,users,isolated},plan]=await Promise.all([readTeacherClass(cls.id,{fresh:reload}),readPlan()]);
    if(!current()) return;
    settings.todayPlan=plan; settings.todayPlanDay=today;
    v.isolated=isolated;
    const byId=new Map(users.map(u=>[u.id,u])), validIds=new Set(AW.map(w=>w.id));
    const seen=new Set(), ordered=[];
    for(const w of AW){if(!seen.has(w.en)){seen.add(w.en);ordered.push(w.id);}}
    v.rows=accounts.filter(a=>a.role==='student' && Array.isArray(a.classes) && a.classes.includes(cls.id)).map(a=>{
      const u=byId.get(a.id),dp=u?.daily_progress?.[cls.id+'_'+today];
      return {id:a.id, name:a.name||a.id, u, dp, status:teacherTaskEvidence(u,dp,today,validIds,ordered,cls.id,settings)};
    });
    v.rows.sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));
    v.courses=AC.length;v.words=AW.length;v.newWordCount=settings.newWordsPerDay||20;
  }catch{if(current()) v.error=true;}
  if(current()){v.loading=false;paintTeacherToday(v);}
}
function paintTeacherToday(v){
  const box=document.getElementById('at-today'), cls=v.cls, rows=v.rows||[];
  const opts=adminClassOptions();
  const chips=opts.map((c,i)=>`<button type="button" data-class="${i}" aria-pressed="${c.id===cls?.id}">${esc(classLabel(c))}</button>`).join('');
  const todo=rows.filter(r=>r.status!=='done'&&r.status!=='none');
  const done=rows.filter(r=>r.status==='done');
  const noTask=rows.length-todo.length-done.length;
  const inProgress=todo.filter(r=>r.status==='studied'||r.status==='partial').length;
  const missing=todo.length-inProgress;
  const shown=v.filter==='all'?rows:v.filter==='done'?done:todo;
  window._todayTodo=todo.length?[
    `${classLabel(cls)} ${v.today} 待追蹤（${todo.length} 人）`,
    ...todo.map(r=>`${r.name}：${TEACHER_BADGES[r.status]}`),
    ...(missing?['未收到紀錄不代表未作答，請先確認是否已同步。']:[]),
  ].join('\n'):'';
  box.innerHTML=`<section class="tw">
    <header class="tw-heading"><p>老師工作台 · ${v.today}</p><h1>今天，哪些學生需要跟進？</h1><div>選班後看名單，點學生就能查看已同步的紀錄。</div></header>
    <div class="tw-grid">
      <aside class="tw-panel tw-classes"><h2>我的班級</h2><div class="tw-class-list" aria-label="班級">${chips||'<p>尚未分派班級</p>'}</div><p>未收到紀錄不代表學生沒有作答。未安排任務不算未完成。</p></aside>
      <section class="tw-content" aria-label="班級工作台">
      ${v.switchError?'<div class="tw-panel" role="status">切換失敗，仍顯示原班級。請再點一次要看的班。</div>':''}
      ${!cls?'<div class="tw-panel"><h2>還沒有分派給你的班級</h2><p>請主管到「設定 → 帳號」分派負責的班級。</p></div>':
        v.loading?'<div class="tw-panel" role="status">正在讀取班級名單…</div>':
        v.error?'<div class="tw-panel" role="status">無法確認這個班的名單、今日任務或進度，請重試。<button type="button" data-refresh>重新讀取</button></div>':
        `<div class="tw-cover"><p>${esc(classLabel(cls))} · 今日概況</p>
        <h2>${!rows.length?'這班還沒有學生':noTask===rows.length?'今天沒有待完成的任務':'今日進度一覽'}</h2>
        <div class="tw-stats"><div><strong>${done.length}</strong><span>已收到完成紀錄</span></div><div><strong>${inProgress}</strong><span>已有部分進度</span></div><div><strong>${missing}</strong><span>未收到紀錄</span></div><div><strong>${noTask}</strong><span>今日無任務</span></div></div>
        <div class="atlas-work-setup"><p class="tw-meta">${v.courses} 個課程 · ${v.words} 個教材單字</p>
        <button type="button" class="btn" onclick="adminTab('settings')">每日新字 ${v.newWordCount} 個 · 調整</button></div></div>
        ${v.courses?'':'<div class="tw-panel" role="note"><h2>這個班還沒有課程</h2><p>學生今天不會有任務。先把現有課程指派給這班，或新增、匯入一個課程。</p><button type="button" class="btn btn-p" onclick="adminTab(\'courses\')">前往教材 › 課程</button></div>'}
        ${v.isolated?'<div class="tw-panel tw-wrong-entry"><div><h2>全班易錯字</h2><p>依學生第一次作答的錯字，挑下堂課要複習的單字。</p></div><div class="tw-wrong-actions"><button type="button" data-wrong-report>查看全班易錯字</button><button type="button" data-class-week>複製班級週報</button></div></div>':''}
        <div class="tw-panel"><div class="tw-roster-head"><h2>學生名單</h2><button type="button" data-refresh>更新進度</button></div>
          <div class="tw-filters" aria-label="篩選名單">${[['todo','待追蹤',todo.length],['done','已完成',done.length],['all','全班',rows.length]].map(([key,n,count])=>`<button type="button" data-filter="${key}" aria-pressed="${v.filter===key}">${n} ${count}</button>`).join('')}</div>
          ${v.filter==='todo'&&todo.length?'<button type="button" id="today-copy" class="tw-copy" onclick="copyTodoNames()">複製待追蹤名單</button>':''}
          <div class="tw-list">${shown.length?shown.map(r=>`<button type="button" class="tw-row" data-row="${rows.indexOf(r)}"><span class="tw-avatar" aria-hidden="true">${esc(r.name[0])}</span><strong>${esc(r.name)}</strong><span class="tw-tag ${r.status}">${TEACHER_BADGES[r.status]}</span></button>`).join(''):`<p class="tw-meta">${!rows.length?'這班還沒有學生。<button type="button" class="btn btn-p" onclick="adminTab(\'students\');openAddStudents()">新增學生</button>':v.filter==='done'?'還沒有完成紀錄。':'目前沒有待追蹤的學生。可切到「全班」查看。'}</p>`}</div>
        </div>`}
      </section>
    </div></section>`;
  box.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{v.filter=b.dataset.filter;paintTeacherToday(v);box.querySelector('[data-filter][aria-pressed="true"]')?.focus();});
  box.querySelectorAll('[data-row]').forEach(b=>b.onclick=()=>openTeacherTodayDetail(v,rows[Number(b.dataset.row)],b));
  box.querySelector('[data-wrong-report]')?.addEventListener('click',e=>openTeacherWrongReport(v,e.currentTarget));
  box.querySelector('[data-class-week]')?.addEventListener('click',e=>copyClassWeek(v,e.currentTarget));
  box.querySelectorAll('[data-refresh]').forEach(b=>b.onclick=()=>renderTeacherToday(true));
  box.querySelectorAll('[data-class]').forEach(b=>b.onclick=async()=>{
    const choice=opts[Number(b.dataset.class)];
    if(!choice||choice===cls||teacherTodayView!==v||teacherTodaySwitching) return;
    teacherTodaySwitching=v;
    box.querySelectorAll('button').forEach(el=>el.disabled=true);
    box.querySelector('.tw-content').innerHTML='<div class="tw-panel" role="status">正在切換班級…</div>';
    try{await setAdminClass(choice.id,false);}
    catch{v.switchError=true;}
    finally{
      if(teacherTodaySwitching===v) teacherTodaySwitching=null;
    }
    if(teacherTodayView!==v||CU!==v.owner||ADMIN_TAB!=='today') return;
    if(v.switchError && CURRENT_CLASS===cls){paintTeacherToday(v);return;}
    adminTab('today');
  });
}
// Wrong-word evidence comes only from the first scored attempt of a finished daily task.
const CLASS_WRONG_ID_CAP=50, CLASS_WRONG_DAY_CAP=100, CLASS_WRONG_SAMPLE_MIN=3;
function validClassWrongIds(ids){
  return Array.isArray(ids)&&ids.length<=CLASS_WRONG_ID_CAP&&new Set(ids).size===ids.length
    &&ids.every(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id));
}
let teacherWrongView=null;
function closeTeacherWrongReport(restore=false){
  const r=teacherWrongView, d=document.getElementById('teacher-wrong-report');
  teacherWrongView=null;
  if(d?.open) d.close();
  if(d) d.replaceChildren();
  if(restore&&r?.button.isConnected) r.button.focus();
}
function openTeacherWrongReport(v,button){
  const d=document.getElementById('teacher-wrong-report');
  if(d.open||!v.isolated||teacherTodayView!==v||CURRENT_CLASS!==v.cls||ADMIN_TAB!=='today'
      ||!canReadTeacherClass(v.owner,v.cls?.id)) return;
  const report={v,button,dialog:d,request:0};
  teacherWrongView=report;
  d.innerHTML=`<div class="tw-detail-top"><div><p>${esc(classLabel(v.cls))} · 課堂複習</p>
    <h2 id="teacher-wrong-title" tabindex="-1">全班易錯字</h2></div>
    <button type="button" data-wrong-close>關閉</button></div>
    <p>只統計已完成的每日任務。每名學生同一天答錯同一個字，算 1 次；訂正不重複計，也不是錯誤率。</p>
    <div class="tw-wrong-filters" role="group" aria-label="統計日期">
      <button type="button" data-wrong-days="1" aria-pressed="true">今天</button>
      <button type="button" data-wrong-days="7" aria-pressed="false">近 7 天</button>
    </div>
    <div class="tw-wrong-output" data-wrong-output aria-live="polite"></div>`;
  d.querySelector('[data-wrong-close]').onclick=()=>closeTeacherWrongReport(true);
  d.oncancel=e=>{e.preventDefault();closeTeacherWrongReport(true);};
  d.querySelectorAll('[data-wrong-days]').forEach(b=>b.onclick=()=>readTeacherWrongReport(report,Number(b.dataset.wrongDays)));
  d.showModal();
  d.querySelector('h2').focus();
  void readTeacherWrongReport(report,1);
}
function tallyClassWrongWords(snapshots,roster,catalog) {
  const counts=new Map(), students=new Set();
  let complete=0,evidence=0,unavailable=0;
  for(const snap of snapshots){
    for(const d of snap.docs){
      if(!roster.has(d.id)) continue;
      const row=d.data();
      if(row.status!=='completed') continue;
      complete++;
      if(!validClassWrongIds(row.wrongIds)) continue;
      evidence++; students.add(d.id);
      for(const id of row.wrongIds){
        if(!catalog.has(id)){ unavailable++; continue; }
        counts.set(id,(counts.get(id)||0)+1);
      }
    }
  }
  const rows=[...counts].map(([id,n])=>({...catalog.get(id),id,n}));
  rows.sort((a,b)=>b.n-a.n||a.en.localeCompare(b.en,'en')||a.id.localeCompare(b.id,'en'));
  return {complete,evidence,participants:students.size,unavailable,rows};
}
async function readTeacherWrongReport(report,count){
  if(teacherWrongView!==report||!report.dialog.open||![1,7].includes(count)||report.busy) return;
  const {v,dialog:d}=report, owner=v.owner, cid=v.cls.id;
  const results=d.querySelector('[data-wrong-output]'), days=summaryDays(count), req=++report.request;
  const current=()=>teacherWrongView===report&&report.request===req&&d.open&&teacherTodayView===v
    &&ADMIN_TAB==='today'&&CURRENT_CLASS===v.cls&&canReadTeacherClass(owner,cid);
  const controls=[...d.querySelectorAll('[data-wrong-days]')];
  const period=`${days[0]}${count>1?' 至 '+days.at(-1):''}（台灣時間）`;
  report.busy=true;
  controls.forEach(b=>{ b.disabled=true; b.setAttribute('aria-pressed',String(Number(b.dataset.wrongDays)===count)); });
  results.setAttribute('aria-busy','true');
  results.textContent='正在讀取本班統計…';
  const show=html=>{results.innerHTML=`<p class="tw-wrong-period">${period}</p>`+html;};
  try {
    const flag=await getDocFromServer(doc(db,C('settings'),'class_progress_rollout'));
    if(!current()) return;
    if(!flag.exists()||flag.data().teacherSummariesOnly!==true||flag.data().writeClassWrongIds!==true){
      show('<p>目前還未啟用錯字摘要。啟用前的任務不會補登。</p>');
      return;
    }
    const tooLarge=()=>show('<p>本班的紀錄超過報表上限，不顯示不完整的排名。</p>');
    const accounts=await getDocsFromServer(query(collection(db,C('accounts')),
      where('classes','array-contains',cid),limit(CLASS_WRONG_DAY_CAP+1)));
    if(!current()) return;
    if(accounts.docs.length>CLASS_WRONG_DAY_CAP){tooLarge();return;}
    const roster=new Set(accounts.docs.filter(a=>a.data().role==='student').map(a=>a.id));
    if(!roster.size){ show('<p>這個班目前沒有學生。</p>'); return; }
    const queries=days.map(day=>getDocsFromServer(query(
      collection(db,C('class_progress'),cid,'days',day,'students'),limit(CLASS_WRONG_DAY_CAP+1))));
    const snapshots=await Promise.all(queries);
    if(!current()) return;
    if(snapshots.some(s=>s.docs.length>CLASS_WRONG_DAY_CAP)){tooLarge();return;}
    const courseIds=new Set(AC.filter(c=>Array.isArray(c.classIds)?c.classIds.includes(cid)
      :c.classIds===undefined&&c.classId===cid).map(c=>c.id));
    const catalog=new Map(AW.filter(w=>courseIds.has(w.cid)&&typeof w.en==='string'&&w.en.trim())
      .map(w=>[w.id,{en:w.en,zh:w.zh||''}]));
    const {complete,evidence,participants,unavailable,rows}=tallyClassWrongWords(snapshots,roster,catalog);
    const coverage=`<p class="tw-wrong-sample">已記錄首次錯字的任務（含全對） <strong>${evidence} 筆</strong>／已收到的完成紀錄 ${complete} 筆（${participants} 名學生）。</p>`;
    const missing=complete>evidence?`<p>${complete-evidence} 筆完成紀錄沒有錯字資料，不當成答錯 0 次。</p>`:'';
    const gaps=unavailable?`<p>有 ${unavailable} 次錯字無法對應目前教材，不列入排名。</p>`:'';
    const list=rows.slice(0,20).map(({en,zh,n})=>`<li><span><strong lang="en">${esc(en)}</strong><small>${esc(zh)}</small></span><b>${n} 次</b></li>`).join('');
    const body=!complete?'<p>這段期間未收到完成紀錄。</p>':!evidence?'<p>這段期間的完成紀錄都還沒有錯字資料。</p>'
      :participants<CLASS_WRONG_SAMPLE_MIN?'<p>至少要有 3 名學生提供錯字資料，才顯示單字排名。</p>'
      :rows.length?`<ol class="tw-wrong-list" aria-label="易錯單字">${list}</ol>${rows.length>20?'<p>僅列前 20 個。</p>':''}
        <p><button type="button" data-wrong-quiz>用這 ${Math.min(rows.length,20)} 個字出考卷</button></p>`
      :unavailable?'<p>沒有可以顯示的易錯字。</p>':'<p>有錯字資料的任務中，第一次作答沒有答錯的單字。</p>';
    show(coverage+missing+gaps+body);
    const quiz=results.querySelector('[data-wrong-quiz]');
    if(quiz){
      const byId=new Map(AW.map(w=>[w.id,w])), words=rows.slice(0,20).map(r=>byId.get(r.id)||r);
      quiz.onclick=()=>openPrintDialog({title:`${classLabel(v.cls)} 全班易錯字`,words,list:false,sub:days[0]+(count>1?' 至 '+days.at(-1):'')});
    }
  } catch {
    if(current()) show('<p>這次無法讀完本班紀錄，未顯示部分排名。請再選一次日期重試。</p>');
  } finally {
    if(current()){
      report.busy=false;
      results.removeAttribute('aria-busy');
      controls.forEach(b=>b.disabled=false);
    }
  }
}
// ── 學生近況卡與家長文字：只用本班每日摘要（舊模式用老師手上同一班的進度），只複製文字，不寄送 ──
const RECENT_DAYS=7, NO_DATA_BEFORE='9999-12-31';
const shortDay=ds=>ds.slice(5).replace('-','/');
async function copyText(text,button,done='已複製'){
  const original=button?.textContent;
  try{
    await navigator.clipboard.writeText(text);
    if(button){ button.textContent=done; setTimeout(()=>{ if(button.isConnected) button.textContent=original; },1500); }
  }catch{ uiCopyBox(text); }
}
// 老師看得到的本班單字（含中文），錯字只對應這份清單；對不上的字不列出。
function teacherWordCatalog(cid){
  const courseIds=new Set(AC.filter(c=>Array.isArray(c.classIds)?c.classIds.includes(cid)
    :c.classIds===undefined&&c.classId===cid).map(c=>c.id));
  return new Map(AW.filter(w=>courseIds.has(w.cid)&&typeof w.en==='string'&&w.en.trim())
    .map(w=>[w.id,{en:w.en,zh:w.zh||''}]));
}
// 舊模式（未逐班隔離）：老師已讀到完整進度，換成和每日摘要一樣的格式，不另外讀取。
function recentFromProgress(u,cid,today){
  return Array.from({length:14},(_,i)=>{
    const date=dayShift(today,i-13), dp=u?.daily_progress?.[cid+'_'+date];
    const status=dp?.quizDone?'completed':dp?.studyDone?'studied':(dp?.doneIds?.length||dp?.quizStarted)?'study':null;
    if(!status) return {date,data:null};
    const data={status};
    if(status==='completed'&&Number.isInteger(dp.finalPct)&&dp.finalPct>=0&&dp.finalPct<=100) data.accuracy=dp.finalPct;
    if(status==='completed'&&validClassWrongIds(dp.wrongWords)) data.wrongIds=dp.wrongWords;
    return {date,data};
  });
}
// rows：近 14 天，舊到新，最後一天是今天。since 以前沒有可看的紀錄，不算未完成。
// 統計到昨天為止；今天已完成才把今天算進去，免得白天還在進行的任務被當成沒做。
function studentRecent(rows,since){
  const end=rows.at(-1)?.data?.status==='completed'?rows.length:rows.length-1;
  const week=rows.slice(Math.max(0,end-RECENT_DAYS),end), counted=week.filter(x=>x.date>=since);
  const done=counted.filter(x=>x.data?.status==='completed');
  const acc=done.map(x=>x.data.accuracy).filter(n=>Number.isInteger(n));
  const tally=new Map(); let evidence=0;
  for(const x of done){
    if(!validClassWrongIds(x.data.wrongIds)) continue;
    evidence++;
    for(const id of x.data.wrongIds) tally.set(id,(tally.get(id)||0)+1);
  }
  let missed=0;
  for(let i=rows.length-2;i>=0;i--){   // 不含今天
    if(rows[i].date<since||rows[i].data?.status==='completed') break;
    missed++;
  }
  return {week,counted,done:done.length,evidence,tally,missed,since,
    accuracy:acc.length?Math.round(acc.reduce((a,b)=>a+b,0)/acc.length):null};
}
function weakWords(tally,catalog){
  return [...tally].filter(([id])=>catalog.has(id)).map(([id,n])=>({...catalog.get(id),id,n}))
    .sort((a,b)=>b.n-a.n||a.en.localeCompare(b.en,'en')||a.id.localeCompare(b.id,'en'));
}
const wordWithZh=w=>w.zh?`${w.en}（${w.zh}）`:w.en;
function recentRange(rec){
  return rec.counted.length?`${shortDay(rec.counted[0].date)} 至 ${shortDay(rec.counted.at(-1).date)}`:'';
}
function parentText(name,rec,weak){
  if(!rec.counted.length) return `${name} 家長您好，系統還沒有收到 ${name} 這幾天的單字練習紀錄，麻煩提醒孩子每天登入完成單字任務，謝謝！`;
  const lines=[`${name} 家長您好，這是 ${name} 近 ${rec.counted.length} 天（${recentRange(rec)}）的單字練習情形：`,
    `・完成每日單字任務：${rec.done}／${rec.counted.length} 天`];
  if(rec.accuracy!==null) lines.push(`・第一次作答平均答對率：${rec.accuracy}%`);
  if(weak.length) lines.push(`・建議多練習：${weak.slice(0,3).map(wordWithZh).join('、')}`);
  else if(rec.evidence) lines.push('・這幾天第一次作答沒有答錯的字，表現很穩定！');
  lines.push(rec.done===rec.counted.length?'謝謝您的支持！'
    :rec.done?'有幾天沒有收到完成紀錄，麻煩提醒孩子每天完成單字任務，謝謝！'
    :'這幾天還沒有收到完成紀錄，麻煩提醒孩子每天完成單字任務，謝謝！');
  return lines.join('\n');
}
const RECENT_DAY_LABEL={completed:['done','已完成'],studied:['part','已背完'],study:['part','部分']};
function recentHtml(rec,weak){
  const cells=rec.week.map(x=>{
    const [kind,text]=x.date<rec.since?['na','無資料']:RECENT_DAY_LABEL[x.data?.status]||['none','未收到'];
    return `<li class="tw-day ${kind}"><span>${shortDay(x.date)}</span><b>${text}</b></li>`;
  }).join('');
  const stats=rec.counted.length
    ?`完成 ${rec.done}／${rec.counted.length} 天${rec.accuracy!==null?` · 第一次作答平均答對率 ${rec.accuracy}%`:''}`:'這段期間沒有可看的紀錄';
  const gap=rec.week.length&&rec.week[0].date<rec.since&&rec.since!==NO_DATA_BEFORE
    ?`<p class="tw-meta">${shortDay(rec.since)} 以前沒有本班紀錄，不列入計算。</p>`:'';
  const missed=rec.missed>=13?'<p class="tw-missed">近兩週都沒有收到完成紀錄</p>'
    :rec.missed?`<p class="tw-missed">已連續 ${rec.missed} 天沒有收到完成紀錄</p>`:'';
  const words=!rec.done?'<p class="tw-meta">這段期間沒有完成紀錄。</p>'
    :!rec.evidence?'<p class="tw-meta">這幾天的完成紀錄還沒有錯字資料。</p>'
    :weak.length?`<ol class="tw-wrong-list" aria-label="易錯字">${weak.slice(0,5).map(w=>`<li><span><strong lang="en">${esc(w.en)}</strong><small>${esc(w.zh)}</small></span><b>${w.n} 次</b></li>`).join('')}</ol>`
    :'<p class="tw-meta">第一次作答沒有答錯的字。</p>';
  return `<h3>近 7 天</h3><ol class="tw-week" aria-label="近 7 天每日紀錄">${cells}</ol>
    <p>${stats}</p>${gap}${missed}
    <h3>易錯字（第一次作答）</h3>${words}
    <button type="button" data-parent-copy>複製給家長</button>
    <p class="tw-meta">只會複製文字，貼到 LINE 前可以先修改。</p>`;
}
function openTeacherTodayDetail(v,r,button){
  if(!r||teacherTodayView!==v||CU!==v.owner||CURRENT_CLASS!==v.cls) return;
  const d=document.getElementById('teacher-today-detail');
  const done=r.status==='done', studied=done||r.status==='studied';
  const score=done&&typeof r.dp?.finalPct==='number'&&Number.isFinite(r.dp.finalPct)?` · 紀錄答對率 ${r.dp.finalPct}%`:done&&v.isolated?' · 未記錄答對率':'';
  d.innerHTML=`<div class="tw-detail-top"><div><p>${esc(classLabel(v.cls))} · ${v.today}</p><h2 id="tw-detail-name" tabindex="-1">${esc(r.name)}</h2></div><button type="button" data-close>關閉</button></div>
   <p><span class="tw-tag ${r.status}">${TEACHER_BADGES[r.status]}</span></p>
   <dl><div><dt>背誦</dt><dd>${studied?'已完成':r.status==='none'?'今日無任務':r.dp?.doneIds?.length?'收到部分紀錄':'尚未收到完成紀錄'}</dd></div>
   <div><dt>測驗與訂正</dt><dd>${done?'任務已完成'+score:r.status==='none'?'今日無任務':'尚未收到完成紀錄'}</dd></div></dl>
   <section class="tw-recent" data-recent aria-live="polite"><p class="tw-meta">正在讀取近 7 天的紀錄…</p></section>
   <button type="button" data-back>回到名單</button>`;
  d.onclose=()=>{if(button.isConnected) button.focus();};
  d.querySelectorAll('[data-close],[data-back]').forEach(b=>b.onclick=()=>d.close());
  const token={}; d._recent=token;
  const cid=v.cls.id, box=d.querySelector('[data-recent]');
  const current=()=>d._recent===token&&d.open&&teacherTodayView===v&&CU===v.owner&&CURRENT_CLASS===v.cls;
  const since=v.isolated?CLASS_SUMMARY_START_DAY:(r.u?.joinDate||NO_DATA_BEFORE);
  const load=v.isolated?readScopedHistory(v.owner,cid,r.id,v.today):Promise.resolve(recentFromProgress(r.u,cid,v.today));
  d.showModal(); d.querySelector('h2').focus();
  load.then(rows=>{
    if(!current()) return;
    const rec=studentRecent(rows,since), weak=weakWords(rec.tally,teacherWordCatalog(cid));
    box.innerHTML=recentHtml(rec,weak);
    const copy=box.querySelector('[data-parent-copy]');
    copy.onclick=()=>copyText(parentText(r.name,rec,weak),copy,'已複製，可貼到 LINE');
  }).catch(()=>{ if(current()) box.innerHTML='<p class="tw-meta">無法讀取近 7 天的紀錄，請關閉後再開一次。</p>'; });
}
// 班級週報：給班群的文字，只有全班的完成人數與常錯字，不列個人姓名或分數。統計到昨天為止。
async function copyClassWeek(v,button){
  const cid=v.cls?.id;
  if(button.disabled||!v.isolated||teacherTodayView!==v||CURRENT_CLASS!==v.cls||ADMIN_TAB!=='today'||!canReadTeacherClass(v.owner,cid)) return;
  const original=button.textContent;
  const current=()=>teacherTodayView===v&&CURRENT_CLASS===v.cls&&ADMIN_TAB==='today'&&canReadTeacherClass(v.owner,cid)&&button.isConnected;
  button.disabled=true; button.textContent='正在整理…';
  let text=null, problem='讀取失敗，請再試一次';
  try{
    const days=summaryDays(RECENT_DAYS+1).slice(0,RECENT_DAYS).filter(d=>d>=CLASS_SUMMARY_START_DAY);
    const [flag,accounts,...snaps]=await Promise.all([
      getDocFromServer(doc(db,C('settings'),'class_progress_rollout')),
      getDocsFromServer(query(collection(db,C('accounts')),where('classes','array-contains',cid),limit(CLASS_WRONG_DAY_CAP+1))),
      ...days.map(day=>getDocsFromServer(query(collection(db,C('class_progress'),cid,'days',day,'students'),limit(CLASS_WRONG_DAY_CAP+1))))]);
    const roster=new Set(accounts.docs.filter(a=>a.data().role==='student').map(a=>a.id));
    if(accounts.docs.length>CLASS_WRONG_DAY_CAP||snaps.some(s=>s.docs.length>CLASS_WRONG_DAY_CAP)) problem='這班紀錄超過週報上限';
    else if(!roster.size) problem='這班目前沒有學生';
    else if(!days.length) problem='昨天以前還沒有本班紀錄';
    else{
      const doneBy=new Map();
      for(const s of snaps) for(const d of s.docs)
        if(roster.has(d.id)&&d.data().status==='completed') doneBy.set(d.id,(doneBy.get(d.id)||0)+1);
      const total=[...doneBy.values()].reduce((a,b)=>a+b,0);
      const allDays=[...doneBy.values()].filter(n=>n===days.length).length;
      const lines=[`${classLabel(v.cls)} 近 ${days.length} 天單字練習（${shortDay(days[0])} 至 ${shortDay(days.at(-1))}）`,
        `・全班 ${roster.size} 人，平均每人完成 ${Math.round(total/roster.size*10)/10}／${days.length} 天`,
        `・${days.length} 天都完成：${allDays} 人`];
      if(flag.exists()&&flag.data().writeClassWrongIds===true){
        const {participants,rows}=tallyClassWrongWords(snaps,roster,teacherWordCatalog(cid));
        if(participants>=CLASS_WRONG_SAMPLE_MIN&&rows.length) lines.push(`・全班較常答錯：${rows.slice(0,5).map(wordWithZh).join('、')}`);
      }
      lines.push('請家長提醒孩子每天上線完成單字任務，謝謝！');
      text=lines.join('\n');
    }
  }catch{}
  button.disabled=false; button.textContent=original;
  if(!current()) return;
  if(text) await copyText(text,button,'已複製班級週報');
  else{ button.textContent=problem; setTimeout(()=>{ if(button.isConnected) button.textContent=original; },2500); }
}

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
          // 通知由學生端寫入，內容一律當純文字；只認得 course_completed 這一種
          let msg='（通知）';
          if(n.type==='course_completed'){
            const learned=Number.isFinite(n.learnedCount)?n.learnedCount:0;
            msg=`🎓 <b>${esc(n.studentName||n.studentId)}</b>（${esc(n.className)}）已學完所有指派單字（共 ${learned} 字），請考慮指派新課程或升級。`;
          }
          const when=Number.isFinite(n.createdAt)?new Date(n.createdAt).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
          return `<div style="display:flex;align-items:flex-start;gap:8px;padding:10px 12px;background:var(--bg);border-radius:8px;margin-bottom:8px">
            <div style="flex:1;font-size:13px;line-height:1.5">${msg}<div class="text-muted" style="font-size:11px;margin-top:2px">${when}</div></div>
            <button class="btn btn-sm" style="flex-shrink:0" data-notif-id="${esc(n.id)}" aria-label="標為已讀">✓</button>
          </div>`;
        }).join('')}
      </div>`;
    el.querySelectorAll('[data-notif-id]').forEach(b=>{ b.onclick=()=>window.dismissNotification(b.dataset.notifId); });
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

  // 新增學生：一位或多位都走同一個流程（貼姓名、選班級、選密碼方式）
  const form=document.createElement('div');form.className='card mb12';
  form.innerHTML=`<div class="bold text-sm mb4">新增學生帳號</div>
    <p class="text-muted mb8" style="font-size:13px">一位或一整班都一樣：貼上姓名、選班級，帳號會依序編號。</p>
    <button type="button" class="btn btn-p" style="width:100%" onclick="openAddStudents({pickClass:true})">新增學生</button>`;
  list.appendChild(form);

  // 共用密碼和重設的密碼：學生第一次登入要不要先換密碼（主管設定，預設關閉）
  const policy=document.createElement('div');policy.className='card mb12';policy.id='pw-policy';
  policy.innerHTML=`<label class="flex gap8" style="align-items:flex-start;cursor:pointer"><input type="checkbox" id="pw-force" style="width:18px;height:18px;margin-top:2px;flex:none" onchange="setPasswordPolicy(this)" disabled/>
    <span><span class="bold text-sm">共用密碼、重設的密碼：第一次登入要先換密碼</span><br>
    <span class="text-muted" style="font-size:12px">打開後，用「全部同一組密碼」建立，或被重設密碼的學生，登入時要先換一組自己的密碼才能進去。需要先發布新版資料庫規則。</span></span></label>
    <div id="pw-policy-msg" role="status" style="font-size:12px;min-height:16px;margin-top:4px"></div>`;
  list.appendChild(policy);
  passwordPolicy().then(on=>{ const cb=document.getElementById('pw-force'); if(cb){ cb.checked=on; cb.disabled=false; } });

  // student list（可以用姓名、學號或班級搜尋）
  const tableDiv=document.createElement('div');tableDiv.className='card';
  if(!students.length){tableDiv.innerHTML='<p class="text-muted text-sm" style="padding:8px">尚無學生帳號</p>';}
  else{
    tableDiv.innerHTML=`<div class="bold text-sm mb8">學生帳號列表</div>
      <input id="acct-search" type="search" class="mb8" placeholder="輸入姓名、學號或班級" autocomplete="off" aria-label="搜尋學生帳號" aria-describedby="acct-search-count"/>
      <p id="acct-search-count" class="text-muted" role="status" style="font-size:12px;margin:0 0 4px">共 ${students.length} 位</p>
      <p id="acct-search-empty" class="text-muted text-sm" style="padding:8px 0" hidden>找不到符合的學生</p>`;
    const search=tableDiv.querySelector('#acct-search');
    search.value=window._acctSearch||'';
    const filterRows=()=>{
      const q=normName(search.value).toLowerCase(); window._acctSearch=search.value;
      let n=0;
      tableDiv.querySelectorAll('[data-acct]').forEach(r=>{ const hit=!q||r.dataset.acct.includes(q); r.hidden=!hit; if(hit) n++; });
      tableDiv.querySelector('#acct-search-count').textContent=q?`符合 ${n} / ${students.length} 位`:`共 ${students.length} 位`;
      tableDiv.querySelector('#acct-search-empty').hidden=n>0;
    };
    search.addEventListener('input',filterRows);
    students.forEach(s=>{
      const row=document.createElement('div');
      row.style.cssText='display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)';
      const classes=(s.classes||[]).map(cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);return c?c.level+' '+c.grade:'?';}).join('、');
      row.dataset.acct=normName([s.id,s.name||'',classes,(s.classes||[]).join(' ')].join(' ')).toLowerCase();
      row.innerHTML=`<div style="flex:1">
        <div class="flex gap8"><span class="bold text-sm">${esc(s.id)}</span><span class="text-muted text-sm">${esc(s.name||'（無名稱）')}</span>${s.mustChangePassword?'<span class="tag tag-b" style="font-size:11px">還沒換密碼</span>':''}</div>
        <div class="text-muted" style="font-size:12px">班級：${esc(classes||'未指派')}</div>
      </div>
      ${isSuperAdmin?`<button class="btn btn-sm" onclick="editAccountName('${s.id}')">改名</button>`:''}
      <button class="btn btn-sm" onclick="manageStudentClass('${s.id}')">班級</button>
      <button class="btn btn-sm" onclick="resetPassword('${s.id}')">重設密碼</button>
      <button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="deleteAccount('${s.id}')">刪除</button>`;
      tableDiv.appendChild(row);
    });
    filterRows();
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
          ${CLASS_PROGRESSION.map(cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);const lbl=c?(c.level+' '+c.grade):cid;return `<option value="${esc(cid)}">${esc(lbl)}</option>`;}).join('')}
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
  clearTeacherClassRead();
  await setDoc(doc(db,C('uids'),uid),{accountId:id,role:'student'});
  await setDoc(doc(db,'logins',id),{authEmail:email,uid});
  if(oldUid&&oldUid!==uid) await deleteDoc(doc(db,C('uids'),oldUid)).catch(()=>{});
  window._cachedAccounts=null;
  return uid;
}

// ── manage admin class assignment ─────────────────────────────
window.editAccountName=async function(id){
  const account=await getOne('accounts',id);
  if(!account){uiAlert('找不到帳號');return;}
  const newName=await uiPrompt(`修改「${id}」的顯示名稱：`,account.name||'');
  if(newName===null)return; // cancelled
  const name=newName.trim();
  if(!name){uiAlert('名稱不能為空');return;}
  try{
    await updateOne('accounts',id,{name,nameKey:normName(name)});
    updateDoc(doc(db,C('rank'),id),{name:rankName(name)}).catch(()=>{});
    window._cachedAccounts=null;
    renderAccountList();
  }catch(e){uiAlert('修改失敗：'+authErrMsg(e));}
};
window.manageAdminClass=async function(id){
  const account=await getOne('accounts',id)||{};
  const currentClasses=account.assignedClasses||[];
  const checkboxes=Object.entries(CLASS_STRUCTURE).map(([level,grades])=>
    grades.map(grade=>{
      const cid=level+'-'+grade;
      return `<label style="display:flex;align-items:center;gap:6px;padding:4px 0;font-size:13px;cursor:pointer">
        <input type="checkbox" data-cid="${esc(cid)}" ${currentClasses.includes(cid)?'checked':''} style="accent-color:var(--brand);width:16px;height:16px"/>
        ${esc(level)} ${esc(grade)}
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
  document.body.appendChild(modal); modalA11y(modal);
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
  if(!account||account.role!=='student'){uiAlert('找不到這個學生帳號');return;}
  const m=modalShell(`<h2 class="bold mb8" style="font-size:16px;margin:0 0 8px">重設 ${esc(id)}（${esc(account.name||'')}）的密碼</h2>
    <fieldset class="roster-password-options">
      <legend>新密碼</legend>
      <label class="roster-password-option"><input type="radio" name="reset-pw" value="random" checked/><span>產生一組隨機密碼</span></label>
      <label class="roster-password-option"><input type="radio" name="reset-pw" value="own" aria-controls="reset-own"/><span>自己設定一組</span></label>
    </fieldset>
    <div id="reset-own" hidden><label for="reset-pass">新密碼</label><input id="reset-pass" type="password" autocomplete="new-password" minlength="${PASS_MIN}" placeholder="至少 ${PASS_MIN} 碼" class="mb8" disabled/></div>
    <p class="text-muted mb8" style="font-size:13px">舊密碼和還開著的登入會馬上失效，學習紀錄不受影響。</p>
    <div class="flex gap8"><button type="button" class="btn btn-p" style="flex:1" id="reset-go">重設密碼</button><button type="button" class="btn" style="flex:1" id="reset-cancel">取消</button></div>
    <div id="reset-msg" role="status" class="mt8 text-sm"></div>`);
  m.classList.add('vm-reset-pw');
  const $=x=>m.querySelector('#'+x), say=(t,c)=>{ $('reset-msg').style.color=c||'var(--danger)'; $('reset-msg').textContent=t; };
  const close=()=>{ m.remove(); window._rosterRows=null; document.getElementById('print-slips')?.remove(); };
  $('reset-cancel').onclick=close;
  m.querySelectorAll('input[name=reset-pw]').forEach(r=>r.addEventListener('change',()=>{ const own=r.value==='own'; $('reset-own').hidden=!own; $('reset-pass').disabled=!own; if(own) $('reset-pass').focus(); }));
  $('reset-go').onclick=async()=>{
    const own=m.querySelector('input[name=reset-pw]:checked').value==='own';
    const pass=own?$('reset-pass').value:randomPass();
    if(pass.length<PASS_MIN){ say(`密碼至少 ${PASS_MIN} 碼`); $('reset-pass').focus(); return; }
    $('reset-go').disabled=true; say('重設中…','var(--muted)');
    try{
      const force=await passwordPolicy();
      await provisionStudent(id,pass,force?{mustChangePassword:true}:{},account.uid);
      window._rosterRows=[{id,name:account.name||'',pass,force}];
      m.firstElementChild.innerHTML=`<h2 class="bold mb8" style="font-size:16px;margin:0 0 8px">✓ ${esc(id)} 的密碼已重設</h2>
        <p class="text-muted mb8" style="font-size:13px">舊密碼和還開著的登入都已失效。${force?'學生登入後要先換一組自己的密碼。':''}</p>
        <div class="mb8" style="background:var(--wl);padding:8px 10px;border-radius:8px;font-size:13px">新密碼只會顯示這一次：<span id="reset-new" style="font-family:ui-monospace,Menlo,monospace;font-weight:700">${esc(pass)}</span></div>
        <div class="flex gap8"><button type="button" class="btn btn-p" style="flex:1" onclick="printLoginSlips()">列印登入單</button><button type="button" class="btn" style="flex:1" id="reset-done">完成</button></div>`;
      m.querySelector('#reset-done').onclick=close;
      m.querySelector('#reset-done').focus();
    }catch(e){ console.error(e); say('重設失敗：'+authErrMsg(e)); $('reset-go').disabled=false; }
  };
  $('reset-go').focus();
};

window.manageStudentClass=async function(id){
  const account=await getOne('accounts',id);
  if(!account){uiAlert('找不到帳號');return;}
  const currentClasses=account.classes||[];
  const allClassOptions=[];
  Object.entries(CLASS_STRUCTURE).forEach(([level,grades])=>{
    grades.forEach(grade=>allClassOptions.push(level+'-'+grade));
  });
  const checkboxes=allClassOptions.map(cid=>{
    const cls=cid.split('-');
    return `<label style="display:flex;align-items:center;gap:6px;padding:4px 0;font-size:13px;cursor:pointer">
      <input type="checkbox" data-cid="${esc(cid)}" ${currentClasses.includes(cid)?'checked':''} style="accent-color:var(--brand);width:16px;height:16px"/>
      ${esc(cls[0])} ${esc(cls[1])}
    </label>`;
  }).join('');
  // create modal
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:360px;max-height:80vh;overflow-y:auto">
    <div class="bold mb12">管理 ${esc(account.name||id)} 的班級</div>
    <div>${checkboxes}</div>
    <div class="flex gap8 mt12">
      <button class="btn btn-p" style="flex:1" onclick="saveStudentClasses('${id}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="class-save-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal); modalA11y(modal);
};

window.saveStudentClasses=async function(id,btn){
  if(!isSuper())return;
  const owner=CU;
  const modal=btn.closest('[style*=fixed]');
  const checked=[...modal.querySelectorAll('input[type=checkbox]:checked')];
  const newClasses=checked.map(c=>c.dataset.cid);
  const msg=modal.querySelector('#class-save-msg');
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    await saveStudentClassChange(id,owner,null,()=>newClasses);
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
  if(!await uiConfirm(`確定刪除帳號 ${id}？此操作無法復原，學習資料也會一併刪除。`))return;
  try{ await removeStudentAccount(id); renderAccountList(); }
  catch(e){uiAlert('刪除失敗：'+authErrMsg(e));console.error(e);}
};

// ══ 班級名單：老師和主管都能在「學生」分頁新增、移出、刪除學生 ══
// 老師只能動自己負責的班；刪除帳號限「只在自己班」的學生（跨班的學生只能移出）。
function myClassIds(){ return isSuper()?ALL_CLASSES.map(c=>c.id):(CU.assignedClasses||[]); }
function canDeleteStudent(a){ return isSuper()||(a?.role==='student'&&(a.classes||[]).length>0&&a.classes.every(c=>myClassIds().includes(c))); }
function canTransferStudent(a,from,to){
  return !!a?.classes?.includes(from) && (isSuper() || (canDeleteStudent(a) && myClassIds().includes(to)));
}
function rosterClass(){ const cid=CURRENT_CLASS?.id; return cid&&myClassIds().includes(cid)?cid:''; }
function modalShell(html){
  const m=document.createElement('div'); m.className='vm-modal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:480px;max-height:88vh;overflow-y:auto">${html}</div>`;
  document.body.appendChild(m); modalA11y(m); return m;
}
const ROSTER_MAX=50;
// 主管在帳號頁打開後（vm_settings/password_policy.forceChange），共用密碼和重設的密碼都會要求學生第一次登入時換掉
async function passwordPolicy(){
  try{ const snap=await getDocFromServer(doc(db,C('settings'),'password_policy')); return snap.exists()&&snap.data().forceChange===true; }
  catch(e){ return false; }
}
window.setPasswordPolicy=async function(cb){
  const on=cb.checked, msg=document.getElementById('pw-policy-msg');
  if(on&&!await uiConfirm('打開之後，用共用密碼建立或被重設密碼的學生，第一次登入要先換一組自己的密碼。確定要打開嗎？')){ cb.checked=false; return; }
  cb.disabled=true; msg.style.color='var(--muted)'; msg.textContent='儲存中…';
  try{
    await setDoc(doc(db,C('settings'),'password_policy'),{forceChange:on,updatedAt:Date.now(),updatedBy:CU.id},{merge:true});
    msg.style.color='var(--success)'; msg.textContent=on?'已打開：之後的共用密碼和重設密碼都要先換。':'已關閉。';
  }catch(e){ cb.checked=!on; msg.style.color='var(--danger)'; msg.textContent='儲存失敗：'+authErrMsg(e); }
  cb.disabled=false;
};
// 登入單：一人一張，印出來剪開發給學生。不另外存成檔案，密碼不會留在電腦裡。
window.printLoginSlips=function(){
  const rows=window._rosterRows||[]; if(!rows.length) return;
  document.getElementById('print-slips')?.remove();
  const url=location.origin+location.pathname;
  const box=document.createElement('div'); box.id='print-slips';
  box.innerHTML=rows.map(r=>`<section class="login-slip">
    <div class="login-slip-title">VocabMaster 登入單</div>
    <table><tr><th>姓名</th><td>${esc(r.name)}</td></tr><tr><th>學號</th><td>${esc(r.id)}</td></tr><tr><th>密碼</th><td class="login-slip-pass">${esc(r.pass)}</td></tr></table>
    <p>網址：${esc(url)}</p>
    <p>${r.force?'第一次登入時，系統會請你換一組自己的新密碼。':'登入後可以到「我的 → 修改密碼」換成自己的密碼。'}這張單子請收好，不要給別人看。</p>
  </section>`).join('');
  document.body.appendChild(box); document.body.classList.add('printing-slips');
  const done=()=>{ document.body.classList.remove('printing-slips'); box.remove(); window.removeEventListener('afterprint',done); };
  window.addEventListener('afterprint',done);
  window.print();
};
// ── 列印：單字表、小考卷、答案卷。印在同一頁的隱藏區塊（#print-sheet），列印時只印這一塊 ──
function printSheets(html){
  document.getElementById('print-sheet')?.remove();
  const box=document.createElement('div'); box.id='print-sheet'; box.innerHTML=html;
  document.body.appendChild(box); document.body.classList.add('printing-sheet');
  const done=()=>{ document.body.classList.remove('printing-sheet'); box.remove(); window.removeEventListener('afterprint',done); };
  window.addEventListener('afterprint',done);
  window.print();
}
// 用 <dialog>：全班易錯字的報表本身是 showModal 的 dialog，這個要能疊在它上面
function openPrintDialog({title,words,list=true,sub=''}){
  if(!words.length){ uiAlert('這裡還沒有單字可以印。'); return; }
  const back=document.activeElement, n=quizzable(words).length, hasEx=list&&words.some(w=>String(w.ex||'').trim());
  const id='print-dlg-'+Math.random().toString(36).slice(2,8);
  const d=document.createElement('dialog'); d.className='print-dialog'; d.setAttribute('aria-labelledby',id+'-t');
  const opt=(k,label,on)=>`<label class="print-opt"><input type="checkbox" data-p="${k}"${on?' checked':''}>${label}</label>`;
  d.innerHTML=`<h2 id="${id}-t">列印「${esc(title)}」</h2>
    <fieldset><legend>要印哪些</legend>
      ${opt('list',`單字表（${words.length} 個字）`,list)}${hasEx?opt('ex','單字表附例句',false):''}
      ${opt('quiz','小考卷',n>0)}${opt('answer','答案卷（和小考卷同一個順序）',n>0)}
    </fieldset>
    <div class="print-row"><label for="${id}-dir">題型</label><select id="${id}-dir">${Object.entries(PRINT_DIRS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
    <div class="print-row"><label for="${id}-n">題數</label><input id="${id}-n" type="number" min="1" max="${n}" inputmode="numeric" placeholder="全部 ${n} 題"></div>
    <p class="print-msg" role="status"></p>
    <div class="ui-actions"><button type="button" data-cancel>取消</button><button type="button" data-ok class="primary">列印</button></div>`;
  const on=k=>!!d.querySelector(`[data-p="${k}"]`)?.checked, msg=d.querySelector('.print-msg');
  d.querySelector('[data-cancel]').onclick=()=>d.close();
  d.querySelector('[data-ok]').onclick=()=>{
    const dir=d.querySelector('select').value, raw=d.querySelector('input[type=number]').value.trim(), count=raw?Number(raw):0;
    if(!on('list')&&!on('quiz')&&!on('answer')){ msg.textContent='請至少勾一種。'; return; }
    if((on('quiz')||on('answer'))&&!n){ msg.textContent='這些字沒有同時有英文和中文的，出不了考卷。'; return; }
    if(raw&&!(Number.isInteger(count)&&count>=1)){ msg.textContent='題數請填 1 以上的整數，或留空印全部。'; return; }
    const items=makeQuiz(words,{dir,count}), o={dir,sub};
    const html=(on('list')?wordListHtml(title,words,{ex:on('ex'),sub}):'')+(on('quiz')?quizHtml(title,items,o):'')+(on('answer')?answerHtml(title,items,o):'');
    d.close(); printSheets(html);
  };
  d.addEventListener('close',()=>{ d.remove(); if(back?.isConnected&&typeof back.focus==='function') back.focus(); });
  document.body.appendChild(d); d.showModal(); d.querySelector('[data-ok]').focus();
}
window.openCoursePrint=function(cid){
  const course=AC.find(c=>c.id===cid);
  const words=AW.filter(w=>w.cid===cid).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  openPrintDialog({title:course?.name||'單字',words});
};
function randomPass(){ const cs='abcdefghjkmnpqrstuvwxyz23456789'; const a=new Uint32Array(PASS_MIN); crypto.getRandomValues(a); return [...a].map(n=>cs[n%cs.length]).join(''); }
// 一行一個名字。從 Excel 貼上多欄時，取第一個不是純數字的欄位（略過座號）。
// 主管可以在同一行加上百宏雲端學院的學號（bhcs 加四位數字），這位學生就沿用那個學號，不另外編號。
const CLOUD_ID_RE=/(^|[^a-z0-9])(bhcs[0-9]{4})(?![0-9a-z])/i;
function parseRoster(text){
  const seen=new Set(), ids=new Set(), out=[];
  text.split(/\r?\n/).forEach(line=>{
    const m=line.match(CLOUD_ID_RE), id=m?m[2].toLowerCase():'';
    const rest=m?line.slice(0,m.index)+m[1]+line.slice(m.index+m[0].length):line;
    const cell=rest.split(/[\t,，]/).map(x=>x.trim()).find(x=>x&&!/^\d+$/.test(x));
    if(!cell) return;
    const k=normName(cell); if(seen.has(k)||(id&&ids.has(id))) return; seen.add(k); if(id) ids.add(id);
    out.push({name:cell.slice(0,40),id});
  });
  return out;
}
function parseNames(text){ return parseRoster(text).map(r=>r.name); }
// 新增學生只有這一個流程：學生分頁從目前的班開；帳號頁（主管）可以在視窗裡選班級
window.openAddStudents=function(o={}){
  const pick=!!o.pickClass&&isSuper();
  const cid=pick?(rosterClass()||''):rosterClass();
  if(!cid&&!pick){ uiAlert(isSuper()?'請先在上方選一個班級。':'請先在上方選一個你負責的班級。'); return; }
  const cls=ALL_CLASSES.find(c=>c.id===cid);
  const modal=modalShell(`<div class="bold mb8" style="font-size:16px">${pick?'新增學生':`新增學生到「${esc(classLabel(cls))}」`}</div>
    ${pick?`<label for="roster-class">班級</label><select id="roster-class" class="mb8"><option value="">先不指派班級</option>${ALL_CLASSES.map(c=>`<option value="${esc(c.id)}"${c.id===cid?' selected':''}>${esc(classLabel(c))}</option>`).join('')}</select>`:''}
    <label for="roster-names">學生姓名（一行一位，可以從 Excel 整欄貼上，一次最多 ${ROSTER_MAX} 位）</label>
    ${isSuper()?`<p id="roster-cloud-help" class="text-muted" style="font-size:12px;margin:0 0 6px">已經有百宏雲端學院帳號的學生，可以在名字後面加上雲端學號（例如「王小明 bhcs0012」），就會沿用同一個學號。</p>`:''}
    <textarea id="roster-names" rows="8" class="mb8" placeholder="王小明&#10;陳怡君&#10;林冠宇"${isSuper()?' aria-describedby="roster-cloud-help"':''}></textarea>
    <fieldset class="roster-password-options">
      <legend>初始密碼</legend>
      <label class="roster-password-option"><input type="radio" name="roster-pw" value="random" checked/><span>每人一組隨機密碼 <small>建立後顯示一次，可以下載。</small></span></label>
      <label class="roster-password-option"><input type="radio" name="roster-pw" value="same" aria-controls="roster-shared-password"/><span>全部用同一組密碼</span></label>
    </fieldset>
    <div id="roster-shared-password" class="roster-shared-password" hidden>
      <label for="roster-pass">共用初始密碼</label>
      <input id="roster-pass" type="password" autocomplete="new-password" minlength="${PASS_MIN}" aria-describedby="roster-pass-help" placeholder="至少 ${PASS_MIN} 碼" disabled/>
      <p id="roster-pass-help" class="text-muted">請用臨時密碼，學生登入後可到「我的 → 修改密碼」。</p>
    </div>
    <div class="flex gap8"><button type="button" class="btn btn-p" style="flex:1" id="roster-go" onclick="submitAddStudents()">建立帳號</button><button type="button" class="btn" style="flex:1" onclick="this.closest('.vm-modal').remove()">取消</button></div>
    <div id="roster-msg" role="status" class="mt8 text-sm"></div>`);
  modal.classList.add('vm-roster-enroll');
  const field=modal.querySelector('#roster-shared-password'), pass=modal.querySelector('#roster-pass');
  modal.querySelectorAll('input[name=roster-pw]').forEach(radio=>radio.addEventListener('change',()=>{
    const shared=radio.value==='same';
    field.hidden=!shared;
    pass.disabled=!shared;
    if(shared) pass.focus();
  }));
};
window.submitAddStudents=async function(){
  const modal=document.querySelector('.vm-modal'), msg=document.getElementById('roster-msg');
  const picker=modal.querySelector('#roster-class'), cid=picker?picker.value:rosterClass();
  const say=(t,c)=>{msg.style.color=c||'var(--danger)';msg.textContent=t;};
  let entries=parseRoster(document.getElementById('roster-names').value);
  if(!entries.length){ say('請至少輸入一位學生的姓名'); return; }
  if(entries.length>ROSTER_MAX){ say(`一次最多 ${ROSTER_MAX} 位，目前有 ${entries.length} 位，請分次建立`); return; }
  if(!isSuper()&&entries.some(r=>r.id)){ say('只有主管可以指定雲端學院的學號，請把名單裡的學號拿掉'); return; }
  const same=document.querySelector('input[name=roster-pw]:checked').value==='same';
  const samePass=document.getElementById('roster-pass').value;
  if(same&&samePass.length<PASS_MIN){ say(`共用密碼至少 ${PASS_MIN} 碼`); modal.querySelector('#roster-pass').focus(); return; }
  document.getElementById('roster-go').disabled=true;
  say('檢查名單…','var(--muted)');
  try{
    const force=same&&await passwordPolicy();
    const accounts=cid?await readClassRoster(cid):[];
    const inClass=new Set(accounts.filter(a=>a.role==='student'&&(a.classes||[]).includes(cid)).map(a=>a.nameKey||normName(a.name)));
    if(picker) picker.disabled=true;
    const dup=entries.filter(r=>inClass.has(normName(r.name))).map(r=>r.name);
    entries=entries.filter(r=>!inClass.has(normName(r.name)));
    // 指定的雲端學號：登入對照表或帳號已經有這個學號，就不建立（不會蓋掉別人的帳號）
    const taken=[];
    for(const r of entries.filter(x=>x.id)){
      const [l,a]=await Promise.all([getDoc(doc(db,'logins',r.id)),getDoc(doc(db,C('accounts'),r.id))]);
      if(l.exists()||a.exists()) taken.push(r);
    }
    entries=entries.filter(r=>!taken.includes(r));
    const takenMsg=taken.length?'這些學號已經有帳號，沒有建立：'+taken.map(r=>`${r.name}（${r.id}）`).join('、'):'';
    if(!entries.length){ say([dup.length?'這些學生都已經在這個班裡了：'+dup.join('、'):'',takenMsg].filter(Boolean).join('。')); document.getElementById('roster-go').disabled=false; if(picker) picker.disabled=false; return; }
    const autoN=entries.filter(r=>!r.id).length;
    const auto=autoN?await reserveStudentIds(autoN):[];
    const ids=entries.map(r=>r.id||auto.shift());
    const names=entries.map(r=>r.name);
    const rows=[]; let stopped='';
    for(let i=0;i<names.length;i++){
      say(`建立中 ${i+1} / ${names.length}…`,'var(--muted)');
      const pass=same?samePass:randomPass();
      try{
        await provisionStudent(ids[i],pass,{role:'student',name:names[i],nameKey:normName(names[i]),classes:cid?[cid]:[],createdAt:Date.now(),createdBy:CU.id,...(force?{mustChangePassword:true}:{})});
        rows.push({id:ids[i],name:names[i],pass,force});
      }catch(e){ console.error(e); stopped=authErrMsg(e); break; }
    }
    window._rosterRows=rows;
    const left=names.slice(rows.length);
    const cls=ALL_CLASSES.find(c=>c.id===cid);
    modal.firstElementChild.innerHTML=`<div class="bold mb8" style="font-size:16px">已建立 ${rows.length} 個帳號（${cls?esc(classLabel(cls)):'未指派班級'}）</div>
      ${stopped?`<div class="mb8" style="background:var(--dl);color:var(--danger);padding:8px 10px;border-radius:8px;font-size:13px">建到第 ${rows.length+1} 位時停下來：${esc(stopped)}。還沒建立的有：${esc(left.join('、'))}</div>`:''}
      ${dup.length?`<div class="mb8 text-muted" style="font-size:13px">已經在班上、沒有重複建立：${esc(dup.join('、'))}</div>`:''}
      ${takenMsg?`<div class="mb8" style="background:var(--dl);color:var(--danger);padding:8px 10px;border-radius:8px;font-size:13px">${esc(takenMsg)}</div>`:''}
      ${rows.length?`<div class="mb8" style="background:var(--wl);padding:8px 10px;border-radius:8px;font-size:13px">密碼只會顯示這一次，關掉就看不到了。請先列印登入單發給學生。${force?'學生第一次登入時要先換一組自己的密碼。':''}</div>
      <table id="roster-result" style="width:100%;border-collapse:collapse;font-size:13px"><tr style="text-align:left;color:var(--muted)"><th style="padding:4px 0">學號</th><th>姓名</th><th>初始密碼</th></tr>
      ${rows.map(r=>`<tr style="border-top:1px solid var(--border)"><td style="padding:6px 0">${esc(r.id)}</td><td>${esc(r.name)}</td><td style="font-family:ui-monospace,Menlo,monospace">${esc(r.pass)}</td></tr>`).join('')}</table>
      <div class="flex gap8 mt12"><button class="btn btn-p" style="flex:1" onclick="printLoginSlips()">列印登入單</button><button class="btn" style="flex:1" onclick="copyRoster(this)">複製學號和姓名</button></div>`:''}
      <button class="btn" style="width:100%;margin-top:8px" onclick="closeRoster()">完成</button>`;
  }catch(e){ console.error(e); say('建立失敗：'+authErrMsg(e)); document.getElementById('roster-go').disabled=false; if(picker) picker.disabled=false; }
};
// 只複製學號和姓名（可貼到 Excel 當名冊）；密碼不進剪貼簿、不存成檔案
window.copyRoster=async function(btn){
  const text='學號\t姓名\n'+(window._rosterRows||[]).map(r=>[r.id,r.name].join('\t')).join('\n');
  try{ await navigator.clipboard.writeText(text); btn.textContent='已複製學號和姓名'; }catch(e){ uiAlert('這個瀏覽器不能自動複製，請直接選取表格的學號和姓名。'); }
};
window.closeRoster=function(){ window._rosterRows=null; document.getElementById('print-slips')?.remove(); document.querySelector('.vm-modal')?.remove(); if(ADMIN_TAB==='accounts') renderAccountList(); else renderStudentList(); if(ADMIN_TAB==='today') renderToday(); };

window.openRoster=async function(){
  const cid=rosterClass();
  if(!cid){ uiAlert(isSuper()?'請先在上方選一個班級。':'請先在上方選一個你負責的班級。'); return; }
  const cls=ALL_CLASSES.find(c=>c.id===cid);
  const m=modalShell(`<div class="bold mb8" style="font-size:16px">「${esc(classLabel(cls))}」的名單</div><div id="roster-list"><div class="loading">載入中...</div></div>
    <button class="btn" style="width:100%;margin-top:12px" onclick="closeRoster()">關閉</button>`);
  await drawRoster();
};
async function drawRoster(){
  const cid=rosterClass(), box=document.getElementById('roster-list'); if(!box) return;
  const owner=CU;
  let list, summariesOnly;
  try{[list,summariesOnly]=await Promise.all([readClassRoster(cid),teacherUsesSummaries()]);list.sort((a,b)=>a.id.localeCompare(b.id));}
  catch{if(box.isConnected && CU===owner) box.textContent='無法讀取班級名單，請關閉後再試。';return;}
  if(!box.isConnected || CU!==owner || rosterClass()!==cid) return;
  window._cachedAccounts=null;
  if(!list.length){ box.innerHTML='<p class="text-muted text-sm">這個班還沒有學生。</p>'; return; }
  box.innerHTML=`<div class="text-muted" style="font-size:12px;margin-bottom:6px">共 ${list.length} 位。「移出」只是離開這個班，帳號和紀錄都留著；「刪除」會連學習紀錄一起刪掉，無法復原。</div>`
    +list.map(a=>`<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--border)">
      <div style="flex:1;min-width:0"><div class="bold text-sm">${esc(a.name||'（無名稱）')}</div><div class="text-muted" style="font-size:12px">${esc(a.id)}${(a.classes||[]).length>1?'・另外還在 '+((a.classes.length-1))+' 個班':''}</div></div>
      <button class="btn btn-sm" onclick="rosterRemove('${a.id}')">移出</button>
      ${!summariesOnly&&canDeleteStudent(a)?`<button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="rosterDelete('${a.id}')">刪除</button>`:''}</div>`).join('');
}
async function saveStudentClassChange(id, owner, formerClass, transform, details={}){
  const acctRef=doc(db,C('accounts'),id), rankRef=doc(db,C('rank'),id);
  const classes=await runTransaction(db,async tx=>{
    if(!owner || CU!==owner) throw new Error('登入已切換，請重新操作。');
    const acct=await tx.get(acctRef);
    if(!acct.exists() || acct.data().role!=='student')throw new Error('學生名單已更新，請重新操作。');
    const before=acct.data().classes||[];
    if(formerClass!==null && !before.includes(formerClass))throw new Error('學生已不在原班，請重新載入。');
    const rank=await tx.get(rankRef);
    if(CU!==owner)throw new Error('登入已切換，請重新操作。');
    const after=transform(before);
    tx.update(acctRef,{...details,classes:after});
    if(rank.exists())tx.update(rankRef,{classes:after});
    return after;
  });
  clearTeacherClassRead(); clearRankCache(); window._cachedAccounts=null;
  return classes;
}
window.rosterRemove=async function(id){
  const cid=rosterClass(), owner=CU, a=await getOne('accounts',id); if(!a || CU!==owner) return;
  if(!await uiConfirm(`把 ${a.name||id} 移出這個班？\n帳號和學習紀錄都會留著。`)) return;
  try{
    await saveStudentClassChange(id,owner,cid,classes=>classes.filter(c=>c!==cid));
    await drawRoster();
  }catch(e){ uiAlert('移出失敗：'+authErrMsg(e)); }
};
window.rosterDelete=async function(id){
  try{
    if(await teacherUsesSummaries()){uiAlert('逐班隔離已啟用。刪除學生帳號和完整紀錄請由主管處理。');return;}
    const a=await getOne('accounts',id); if(!a||!canDeleteStudent(a)) return;
    if(!await uiConfirm(`確定刪除 ${a.name||id}（${id}）？\n帳號和所有學習紀錄都會刪掉，無法復原。`)) return;
    await removeStudentAccount(id); await drawRoster();
  }
  catch(e){ uiAlert('刪除失敗：'+authErrMsg(e)); }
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
    return `<option value="${esc(cid)}"${idx===fromIdx+1?' selected':''}>${esc(lbl)}${hint}</option>`;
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
  listEl.innerHTML=`<div class="bold mb6" style="font-size:12px">共 ${students.length} 名學生（${esc(fromCls.level)} ${esc(fromCls.grade)} → ${esc(toCls.level)} ${esc(toCls.grade)}）</div>`
    +students.map(s=>`<div style="padding:3px 0;border-bottom:1px solid var(--border);font-size:12px">${esc(s.name||s.id)} <span style="color:var(--muted)">${esc(s.id)}</span></div>`).join('');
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
  if(!await uiConfirm(confirmMsg))return;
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
        ${Object.keys(CLASS_STRUCTURE).map(l=>`<option value="${esc(l)}">${esc(l)}</option>`).join('')}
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
  document.body.appendChild(modal); modalA11y(modal);
}

window.saveCustomClass=async function(btn){
  if(!isSuper())return;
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
  if(!await uiConfirm('確定刪除自訂班級「'+(cc?.displayName||cid)+'」？\n注意：不會刪除已指派到此班級的課程，只移除班級定義。'))return;
  try{
    await delOne('custom_classes',cid);
    CUSTOM_CLASSES=CUSTOM_CLASSES.filter(c=>c.id!==cid);
    applyCustomClasses();
    renderClassList();
  }catch(e){uiAlert('刪除失敗：'+e.message);}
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
    let html=`<div class="bold mb8">${esc(level)}</div>`;
    grades.forEach((grade,gi)=>{
      const cid=level+'-'+grade;
      const cls=ALL_CLASSES.find(c=>c.id===cid);
      const isCustom=CUSTOM_CLASSES.some(cc=>cc.id===cid);
      const courseCount=[...(B.courses||new Map()).values()].filter(c=>courseInClass(c,cid)).length;
      html+=`<div data-grade="${gi}" style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1">
          <div class="flex gap8">
            <div class="bold text-sm">${esc(cls?.displayName||grade)}</div>
            ${cls?.displayName&&cls.displayName!==grade?`<span class="text-muted" style="font-size:11px">（${esc(grade)}）</span>`:''}
            ${isCustom?`<span class="tag" style="background:#fef3c7;color:#d97706;font-size:10px">自訂</span>`:''}
          </div>
          <div class="text-muted" style="font-size:12px">${courseCount} 個課程${cls?.startDate?' · 起始 '+esc(cls.startDate):''}</div>
        </div>
        ${cls?`<span class="tag tag-g">已建立</span>`:`<span class="tag" style="background:#f1f5f9;color:#94a3b8">未建立</span>`}
        ${isSuper()?`<button class="btn btn-sm" data-act="rename">改名</button>`:''}
        <button class="btn btn-sm" data-act="threshold">升級條件</button>
        ${CURRENT_CLASS?.id===cid?`<span class="tag tag-b" style="padding:6px 10px">目前班級</span>`:`<button class="btn btn-sm btn-p" data-act="switch">切換到這班</button>`}
        ${isCustom&&isSuper()?`<button class="btn btn-sm" style="background:var(--danger);color:#fff;border-color:var(--danger)" data-act="delete">刪除</button>`:''}
      </div>`;
    });
    section.innerHTML=html;list.appendChild(section);
    // 班級名稱可能有引號，不塞進 onclick 字串；按下去再依列找回班級
    section.querySelectorAll('[data-act]').forEach(b=>{
      const grade=grades[b.closest('[data-grade]').dataset.grade], cid=level+'-'+grade;
      b.onclick={rename:()=>editClassName(cid,ALL_CLASSES.find(c=>c.id===cid)?.displayName||grade),threshold:()=>editClassThreshold(cid),
        switch:()=>ensureClass(level,grade),delete:()=>deleteCustomClass(cid)}[b.dataset.act];
    });
  });
}

const validDailyWordCount=n=>Number.isInteger(n)&&n>=1&&n<=30;
// 學習計畫的班級設定欄位（每日總量、畢業標準、抽查）。選「依學部」存 null，之後跟著學部預設走。
function planSettingsHTML(prefix,s,level){
  const base=LEVEL_PLANS[level]||LEVEL_PLANS['國中'], lv=LEVEL_PLANS[level]?level:'國中';
  const opt=(v,label,cur)=>`<option value="${v}" ${String(cur??'')===String(v)?'selected':''}>${label}</option>`;
  const totals=[10,15,20,25,30,35,40,50,60].filter(n=>n>=PLAN_LIMITS.total[0]&&n<=PLAN_LIMITS.total[1]);
  return `<label for="${prefix}-plan-total">每日任務總字數（複習＋新字）</label>
    <select id="${prefix}-plan-total" class="mb8">${opt('',`依學部（${lv} ${base.total} 個）`,s.planTotal)}${totals.map(n=>opt(n,n+' 個',s.planTotal)).join('')}</select>
    <label for="${prefix}-plan-grad">畢業標準</label>
    <select id="${prefix}-plan-grad" class="mb8">${opt('standard','標準：隔 30 天答對就畢業',s.planGrad==='strict'?'':'standard')}${opt('strict','嚴格：隔 60 天也答對才畢業',s.planGrad)}</select>
    <label for="${prefix}-plan-spots">每天抽查畢業的字</label>
    <select id="${prefix}-plan-spots" class="mb8">${opt('',`依學部（${lv} ${base.spots} 個）`,s.planSpots)}${[0,1,2,3,4,5].map(n=>opt(n,n?n+' 個':'不抽查',s.planSpots)).join('')}</select>
    <div class="text-muted mb12" style="font-size:12px;line-height:1.5">每天先排該複習的字，剩下的位置才給新字；複習很多時新字會自動變少，最少 ${base.newMin} 個，積太多時先暫停新字。</div>`;
}
function readPlanSettings(root,prefix){
  const v=id=>root.querySelector('#'+prefix+'-plan-'+id)?.value??'';
  const num=x=>x===''?null:Number(x);
  return {planTotal:num(v('total')),planGrad:v('grad')==='strict'?'strict':'standard',planSpots:num(v('spots'))};
}
const dailyWordCountError='每日新單字請填 1～30 的整數。';
const canEditDailySettings=(owner,cid)=>!!cid&&CU===owner&&owner?.role==='admin'
  &&(isSuper()||owner.assignedClasses?.includes(cid));

window.editClassThreshold=async function(cid){
  const owner=CU;
  if(!canEditDailySettings(owner,cid)) return;
  let s;
  try{s=await getOne('class_settings',cid)||{};}
  catch{if(CU===owner) uiAlert('無法讀取班級設定，請再試一次。');return;}
  if(!canEditDailySettings(owner,cid)||ADMIN_TAB!=='classes') return;
  const cls=ALL_CLASSES.find(c=>c.id===cid);
  const label=cls?(cls.displayName||cls.level+' '+cls.grade):cid;
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.dataset.newMax=String(studyPlan({...s,newWordsPerDay:s.newWordsPerDay??20},cls?.level).newMax);
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:380px;max-height:calc(100vh - 32px);overflow-y:auto">
    <div class="bold mb8">🎓 ${esc(label)} 升級門檻設定</div>
    <div class="text-muted mb12" style="font-size:13px">設為 0 表示不設此條件</div>
    <label>課程完成率門檻（%）</label>
    <input type="number" id="tc-completion" min="0" max="100" value="${s.upgradeCompletion||0}" class="mb8"/>
    <label>測驗平均正確率門檻（%）</label>
    <input type="number" id="tc-accuracy" min="0" max="100" value="${s.upgradeAccuracy||0}" class="mb8"/>
    <label for="tc-new-per-day">每日新單字數量（1～30 個）</label>
    <input type="number" id="tc-new-per-day" min="1" max="30" step="1" inputmode="numeric" required value="${esc(studyPlan({...s,newWordsPerDay:s.newWordsPerDay??20},cls?.level).newMax)}" class="mb8" aria-describedby="tc-msg"/>
    ${planSettingsHTML('tc',s,cls?.level)}
    <label>每日測驗題數（0 = 等於新單字數）</label>
    <select id="tc-quiz-count" class="mb8">
      ${[0,10,15,20,30,40,50].map(n=>`<option value="${n}" ${(s.quizCount||0)===n?'selected':''}>${n===0?'等於新單字數':n+' 題'}</option>`).join('')}
    </select>
    <div class="flex gap8 mt8">
      <button class="btn btn-p" style="flex:1" data-tc-save>儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="tc-msg" role="status" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  modal.querySelector('[data-tc-save]').onclick=function(){ saveClassThreshold(cid,this); };
  document.body.appendChild(modal); modalA11y(modal);
};

window.saveClassThreshold=async function(cid,btn){
  const owner=CU, modal=btn.closest('[style*=fixed]');
  if(!canEditDailySettings(owner,cid)||!modal||btn.disabled) return;
  const completion=parseInt(modal.querySelector('#tc-completion').value)||0;
  const accuracy=parseInt(modal.querySelector('#tc-accuracy').value)||0;
  const input=modal.querySelector('#tc-new-per-day'), newPerDay=input.valueAsNumber;
  const quizCount=parseInt(modal.querySelector('#tc-quiz-count').value)||0;
  const msg=modal.querySelector('#tc-msg');
  if(!validDailyWordCount(newPerDay)){msg.style.color='var(--danger)';msg.textContent=dailyWordCountError;input.focus();return;}
  btn.disabled=true;
  msg.style.color='var(--muted)';msg.textContent='儲存中…';
  try{
    const plan=readPlanSettings(modal,'tc');
    // 新字數有改才存成這個班自己的上限；沒改就繼續跟著學部預設
    if(String(newPerDay)!==modal.dataset.newMax) plan.planNewMax=newPerDay;
    await setDoc(doc(db,C('class_settings'),cid),{upgradeCompletion:completion,upgradeAccuracy:accuracy,
      newWordsPerDay:newPerDay,dailyLimit:newPerDay,quizCount,...plan},{merge:true});
    if(!canEditDailySettings(owner,cid)||!modal.isConnected) return;
    // update APP_SETTINGS if this is current class
    if(CURRENT_CLASS?.id===cid){
      APP_SETTINGS.upgradeCompletion=completion;
      APP_SETTINGS.upgradeAccuracy=accuracy;
      APP_SETTINGS.newWordsPerDay=newPerDay;APP_SETTINGS.dailyLimit=newPerDay;
      APP_SETTINGS.quizCount=quizCount;
      Object.assign(APP_SETTINGS,planFields(plan)); PLAN_KEYS.forEach(k=>{ if(plan[k]===null) delete APP_SETTINGS[k]; });
    }
    msg.style.color='var(--success)';msg.textContent='✓ 已儲存！';
    setTimeout(()=>modal.remove(),800);
  }catch(e){msg.style.color='var(--danger)';msg.textContent='沒有儲存，請再試一次。';btn.disabled=false;}
};

window.editClassName=async function(cid,currentName){
  if(!isSuper())return;
  const newName=await uiPrompt(`修改班級顯示名稱（不影響系統ID）：`,currentName);
  if(newName===null)return;
  const displayName=newName.trim();
  if(!displayName){uiAlert('名稱不能為空');return;}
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
  }catch(e){uiAlert('修改失敗：'+e.message);}
};

window.ensureClass=async function(level,grade){
  const cid=level+'-'+grade;
  let cls=ALL_CLASSES.find(c=>c.id===cid);
  if(!cls && isSuper()){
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
  if(!isSuper())return;
  const targetClassId = document.getElementById('repair-target-class').value;
  if (!targetClassId) { uiAlert('請選擇要指派的班級'); return; }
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
  const prep=vocabularyImportCourses().filter(c=>c.unassigned);
  if(prep.length){
    const group=document.createElement('optgroup');group.label='未指派課程（備課用）';
    for(const c of prep)group.append(new Option(c.name,c.id));
    sel.append(group);
  }
  sel.value=[...sel.options].some(o=>o.value===cur)?cur:'';
}
function selectedPrepCourse(){
  const id=document.getElementById('filter-course')?.value;
  const c=id&&B.courses?.get(id);
  return vocabularyImportScope(c,CU,CURRENT_CLASS)==='prep'?{...c,id}:null;
}
function staffWordView(){
  const c=selectedPrepCourse();
  return c?[...(B.words[c.id]||[])].map(([id,w])=>({...w,id})):AW;
}
let vocabularyFileImport;
function fillPasteCourses(selected){
  const sel=document.getElementById('import-course');
  const prev=selected??sel.value, courses=vocabularyImportCourses();
  sel.replaceChildren(new Option('請選擇課程',''));
  for(const [label, entries] of [['未指派課程（備課用）',courses.filter(c=>c.unassigned)],
    ['目前班級的課程',courses.filter(c=>!c.unassigned)]]){
    if(!entries.length)continue;
    const group=document.createElement('optgroup');group.label=label;
    for(const c of entries)group.append(new Option(c.name,c.id));
    sel.append(group);
  }
  sel.value=courses.some(c=>c.id===prev)?prev:'';
  sel.disabled=!courses.length;
}
function updateIC(){
  if(!vocabularyFileImport)vocabularyFileImport=bindVocabularyImport(document.getElementById('vm-file-panel'),
    importExistingWords,saveVocabularyImport);
  const owner=CU, cls=CURRENT_CLASS, prep=isSuper();
  const scoped=!!cls&&owner?.role==='admin'&&(prep||(owner.assignedClasses||[]).includes(cls.id));
  document.getElementById('import-create-toggle').textContent=prep?'新增未指派課程':'+ 新課程';
  vocabularyFileImport.syncCourses(vocabularyImportCourses(owner,cls),{
    label:scoped?classLabel(cls):'', prep,
    create:(prep||scoped)?async name=>{
      const current=()=>owner===CU&&cls===CURRENT_CLASS&&ADMIN_TAB==='import';
      if(!current())throw new Error('班級已切換');
      const c=await createNamedCourse(name,prep?null:cls.id);
      if(!current())throw new Error('班級已切換');
      if(!prep){AC=[...AC,c];updateFC();}
      fillPasteCourses();
      return {...c,unassigned:prep};
    }:null
  });
  fillPasteCourses();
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
  const f=staffWordView().filter(w=>(!q||w.en.toLowerCase().includes(q)||w.zh.includes(q))&&(!fc||w.cid===fc));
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
    const c=AC.find(x=>x.id===cid)||B.courses?.get(cid);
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
      <span class="bold text-sm" style="flex:1">${esc(cname)}</span>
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
      body.innerHTML=`<div class="flex gap8" style="align-items:center"><span class="en-word bold text-sm" data-word="${esc(w.en)}">${esc(w.en)}</span><span class="tag tag-a" style="font-size:11px">${esc(w.pos||'')}</span></div><div class="text-muted" style="font-size:12px">${esc(w.zh)}</div>`;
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
window.deleteWord=async function(id){if(!staffWordView().some(w=>w.id===id)||!await uiConfirm('確定刪除此單字？')||!staffWordView().some(w=>w.id===id))return;await delOne('words',id);AW=AW.filter(w=>w.id!==id);if(window._wordSelection)window._wordSelection.delete(id);window.renderWords();};

window.editWord=function(id){
  const w=staffWordView().find(x=>x.id===id); if(!w) return;
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:400px">
    <div class="bold mb12">✏️ 編輯單字</div>
    <label>英文</label><input id="edit-en" value="${esc(w.en)}" class="mb8"/>
    <label>中文</label><input id="edit-zh" value="${esc(w.zh)}" class="mb8"/>
    <label>詞性</label><input id="edit-pos" value="${esc(w.pos)}" placeholder="例：n. / vt. / adj." class="mb8"/>
    <label>例句</label><textarea id="edit-ex" rows="2" style="margin-bottom:10px">${esc(w.ex)}</textarea>
    <label>音標（選填）</label><input id="edit-phonetic" value="${esc(w.phonetic)}" placeholder="例：ˈæpl" class="mb8"/>
    <div class="flex gap8 mt8">
      <button class="btn btn-p" style="flex:1" onclick="saveEditWord('${id}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="edit-word-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal); modalA11y(modal);
};

window.saveEditWord=async function(id,btn){
  const modal=btn.closest('[style*=fixed]');
  const en=modal.querySelector('#edit-en').value.trim();
  const zh=modal.querySelector('#edit-zh').value.trim();
  const pos=modal.querySelector('#edit-pos').value.trim();
  const ex=modal.querySelector('#edit-ex').value.trim();
  const phonetic=modal.querySelector('#edit-phonetic').value.trim();
  const msg=modal.querySelector('#edit-word-msg');
  if(!staffWordView().some(w=>w.id===id)){msg.textContent='單字不在目前課程，請重新開啟。';return;}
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
  // Safety: never delete a selection belonging to a previous class or prep course.
  const validIds=new Set(staffWordView().map(w=>w.id));
  const ids=[...sel].filter(id=>validIds.has(id));
  if(!ids.length)return;
  if(!await uiConfirm('確定刪除選取的 '+ids.length+' 個單字？'))return;
  const current=new Set(staffWordView().map(w=>w.id));
  if(!ids.every(id=>current.has(id)))return;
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
  const submit=document.getElementById('vm-paste-commit');
  if(submit.disabled)return;
  submit.disabled=true;
  msg.textContent='正在匯入，請稍候。';
  const owner=CU, cls=CURRENT_CLASS, input=document.getElementById('import-text');
  const current=()=>owner===CU&&cls===CURRENT_CLASS&&ADMIN_TAB==='import'
    &&document.getElementById('import-course').value===cid;
  try{
    const existing=new Set(importExistingWords(cid).map(w=>w.en?.trim().toLowerCase()));
    const duplicates=rows.filter(r=>existing.has(r.en.toLowerCase()));
    if(duplicates.length&&duplicates.length<rows.length){
      const ok=await uiConfirm('這個課程已有 '+duplicates.length+' 筆相同的英文，會略過且不覆蓋。要繼續匯入其餘單字嗎？');
      if(!current())return;
      if(!ok){msg.textContent='已取消，沒有匯入。';return;}
    }
    const saved=await saveVocabularyImport(cid,rows,{paste:true});
    if(!current())return;
    if(saved.added.length&&input.value.trim()===text)input.value='';
    msg.textContent='已新增 '+saved.added.length+' 筆，略過重複 '+saved.duplicates+' 筆。';
  }catch{if(current())msg.textContent='無法確認匯入。請確認課程仍在清單上，再試一次；不會重複新增。';}
  finally{submit.disabled=false;}
};
window.toggleBox=function(id){const b=document.getElementById(id);b.style.display=b.style.display==='none'?'block':'none';};
async function createNamedCourse(name,classId){
  const id='c'+crypto.randomUUID().replaceAll('-','');
  const c={id,name,classId,classIds:classId?[classId]:[],createdAt:Date.now()};
  await setOne('courses',id,c);
  return c;
}
window.addCourse=async function(inputId){
  const inp=document.getElementById(inputId);const name=inp.value.trim();if(!name)return;
  const owner=CU, cls=CURRENT_CLASS, prep=isSuper();
  if(!owner||(!prep&&!cls))return;
  try{
    const c=await createNamedCourse(name,prep?null:cls.id);
    if(CU!==owner||CURRENT_CLASS!==cls)return;
    if(!prep)AC.push(c);else window._showLoose=true;
    inp.value='';
    window.toggleBox(inputId==='nc1-name'?'nc1':'nc2');
    updateIC();if(inputId==='nc1-name')fillPasteCourses(c.id);updateFC();renderAdminCourses();
  }catch(e){uiAlert('新增失敗：'+e.message);}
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
    <button class="btn btn-sm mb12" ${isSuper()?'':'hidden'} style="width:100%;background:#fef3c7;border-color:#fbbf24;color:#92400e" onclick="repairLegacyClassId()">🔧 一鍵修復舊欄位（classId 殘留問題）</button>
    <div id="diag-body"></div>
    <div id="repair-result" style="margin-top:8px;font-size:13px"></div>
    <button class="btn mt12" style="width:100%" onclick="this.closest('[style*=fixed]').remove()">關閉</button>
  </div>`;
  document.body.appendChild(modal); modalA11y(modal);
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
      body.innerHTML=`<div style="color:var(--success);font-weight:600;padding:8px 0">✅ ${filterCid?'「'+esc(filterCid)+'」沒有被指派任何課程。':'所有課程都沒有班級指派。'}</div>`;
      return;
    }
    let html=`<div style="font-size:13px;margin-bottom:10px;color:#374151">找到 <strong>${matched.length}</strong> 個課程被指派到「${esc(filterCid||'（全部）')}」：</div>`;
    matched.forEach(({c,newIds,legacyId,allIds})=>{
      const newLabels=newIds.map(id=>{const cls=allClasses.find(x=>x.id===id);return`<span style="background:#e0f2fe;color:#0369a1;padding:1px 6px;border-radius:4px;font-size:11px;margin-right:3px">${esc(cls?.displayName||id)}</span>`;}).join('');
      const legacyBadge=legacyId?`<div style="margin-top:3px"><span style="font-size:10px;color:#6b7280">舊欄位 classId：</span><span style="background:#fef3c7;color:#92400e;padding:1px 6px;border-radius:4px;font-size:11px">${esc(legacyId)}</span></div>`:'';
      const hasConflict=legacyId&&!newIds.includes(legacyId);
      html+=`<div style="border:1px solid ${hasConflict?'#fbbf24':'#e5e7eb'};border-radius:8px;padding:10px 12px;margin-bottom:6px;background:${hasConflict?'#fffbeb':'#fff'}">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div style="flex:1">
            <div class="bold text-sm">${esc(c.name)}</div>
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
    if(!isSuper()) return;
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

function makeCourseRow(c,container,orderCid,pos){
  const ws=AW.filter(w=>w.cid===c.id);
  const row=document.createElement('div');row.className='course-row';row.dataset.id=c.id;
  const isSA=isSuper(), editable=canEditCourse(c);
  const classIds=Array.isArray(c.classIds)?c.classIds:(c.classId?[c.classId]:[]);
  const classLabels=classIds.map(cid=>{const cls=ALL_CLASSES.find(x=>x.id===cid);return cls?(cls.displayName||cls.grade):cid;}).join('、');
  const cat=getCourseCategory(c);
  const catIsCustom=!!(c.category&&c.category.trim());
  const name=esc(c.name);
  const mover=orderCid&&pos&&editable?`<div class="course-move"><button type="button" class="btn btn-sm" aria-label="${name} 往上移" ${pos.i===0?'disabled':''} data-move="-1">↑</button><button type="button" class="btn btn-sm" aria-label="${name} 往下移" ${pos.i===pos.n-1?'disabled':''} data-move="1">↓</button></div>`:'';
  row.innerHTML=`${mover}
    <div class="course-main"><div class="bold text-sm">${esc(c.name)}</div>
    <div class="text-muted" style="font-size:12px">${ws.length} 個單字${classLabels?' · '+esc(classLabels):''} · <span style="color:${catIsCustom?'var(--brand)':'var(--muted)'}">📚 ${esc(cat)}</span></div></div>
    <div class="course-actions">
    ${isSA?`<button class="btn btn-sm" onclick="editCourseCategory('${c.id}')">分類</button>`:''}
    ${isSA?`<button class="btn btn-sm" data-rename>改名</button>`:''}
    ${editable?`<button class="btn btn-sm" onclick="manageCourseClasses('${c.id}')">指派班級</button>
    <button class="btn btn-sm" onclick="openWordSort('${c.id}')">排序單字</button>`:''}
    <button class="btn btn-sm" onclick="openCoursePrint('${c.id}')">列印</button>
    ${editable?`<button class="btn btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="deleteCourse('${c.id}')">${courseClassIds(c).length>1?'刪除（'+courseClassIds(c).length+' 個班在用）':'刪除'}</button>`
      :`<span class="text-muted" style="font-size:12px">${classIds.length?'別班的課程，只有主管能改':'未分類，只有主管能指派或刪除'}</span>`}
    </div>`;
  // 課程名、班級 ID 可能有引號，不塞進 onclick 字串；改名時拿最新的名稱
  row.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>moveCourse(c.id,orderCid,Number(b.dataset.move)));
  const rn=row.querySelector('[data-rename]'); if(rn) rn.onclick=()=>editCourseName(c.id,(AC.find(x=>x.id===c.id)||c).name);
  return row;
}
// 在某個班裡把課程往上或往下移一格：只寫這個班的順序（classOrder[班]），別班不受影響
window.moveCourse=async function(id,cid,dir){
  const list=AC.filter(c=>courseClassIds(c).includes(cid)).sort(courseOrderCmp(cid));
  const i=list.findIndex(c=>c.id===id), j=i+dir;
  if(i<0||j<0||j>=list.length) return;
  [list[i],list[j]]=[list[j],list[i]];
  const jobs=[];
  list.forEach((c,k)=>{
    if(c.classOrder?.[cid]===k) return;
    c.classOrder={...(c.classOrder||{}),[cid]:k};
    jobs.push(updateOne('courses',c.id,{classOrder:c.classOrder}));
  });
  CLASS_DATA_CACHE={};
  document.querySelectorAll('.course-move button').forEach(b=>b.disabled=true);
  try{ await Promise.all(jobs); }
  catch(e){ uiAlert('順序沒有存起來：'+authErrMsg(e)); await loadAllForAdmin(); }
  await renderAdminCourses(); updateFC(); updateIC();
  document.querySelector(`.course-row[data-id="${CSS.escape(id)}"] .course-move button:not([disabled])`)?.focus();
};
// 這幾個會被 HTML 上的 onclick／oninput 直接呼叫，模組裡的函式要掛到 window 才叫得到
window.renderAdminCourses=()=>renderAdminCourses();
window.renderNotebook=()=>renderNotebook();
window.finishDailyTask=()=>finishDailyTask();
window.toggleLooseCourses=function(){ window._showLoose=!window._showLoose; renderAdminCourses(); };
window.addCourseToCurrentClass=async function(id,btn){
  const cid=CURRENT_CLASS?.id; if(!cid||!isSuper()) return;
  btn.disabled=true; btn.textContent='加入中…';
  try{
    await updateOne('courses',id,{classIds:[cid],classId:cid});
    CLASS_DATA_CACHE={};
    await loadAllForAdmin(); renderAdminCourses();
  }catch(e){ btn.disabled=false; btn.textContent='再試一次'; uiAlert('加入失敗：'+authErrMsg(e)); }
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
    }).sort(courseOrderCmp(cid));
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
      <div class="text-muted" style="font-size:12px;margin:4px 0 8px">${isSuper()?`教材都還在，只是沒指派的課程在各班底下不會出現，學生也背不到。可以在這裡直接加進「${lbl}」，或用上方的「批次指派課程」一次處理。`:`教材都還在，只是沒指派的課程在各班底下不會出現，學生也背不到。未分類課程由主管指派到班級；要用哪一個，請告訴主管。`}</div>
      <button class="btn btn-sm" onclick="toggleLooseCourses()">${window._showLoose?'收起':'顯示這 '+loose.length+' 個課程'}</button>
      ${window._showLoose?'<div style="margin-top:8px">'+loose.map(c=>`<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #fde68a"><div style="flex:1;min-width:0;font-size:13px">${esc(c.name)}</div>${isSuper()?`<button class="btn btn-sm" onclick="addCourseToCurrentClass('${c.id}',this)">加到${lbl}</button>`:''}</div>`).join('')+'</div>':''}`;
    list.appendChild(box);
  };
  if(!filtered.length){
    list.innerHTML=`<p class="text-muted text-sm" style="padding:8px">${q?'找不到「'+esc(q)+'」相關課程':(CURRENT_CLASS&&!grouped?(isSuper()?'這個班還沒有指派課程。要用現有課程，按上方「批次指派課程」選這個班；要新的課程，按「新增課程」或到「匯入單字」從教用檔建立。':'這個班還沒有指派課程。要用現有課程，請主管指派到這個班；要新的課程，按「新增課程」或到「匯入單字」從教用檔建立。'):'尚無課程')}</p>`;
    looseBox(); await renderCourseTrash(list); return;
  }
  looseBox();
  const hint=document.createElement('p');hint.className='text-muted text-sm mb8';
  hint.textContent=`共 ${filtered.length} 個課程${q?' · 搜尋：「'+q+'」':''}`;
  list.appendChild(hint);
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
        <span class="bold text-sm">${esc(label)}</span>
        <span class="tag tag-b" style="font-size:11px">${courses.length} 個</span>
        ${courseGroupMode==='category'&&isSuper()?`<button class="btn btn-sm" style="margin-left:auto;flex-shrink:0;font-size:11px" data-assign-cat>整類指派 →</button>`:''}`;
      const ab=hdr.querySelector('[data-assign-cat]'); if(ab) ab.onclick=e=>{e.stopPropagation();assignCategoryToClass(gkey);};
      hdr.onclick=(e)=>{if(e.target.tagName==='BUTTON')return;collapsedGroups.has(gkey)?collapsedGroups.delete(gkey):collapsedGroups.add(gkey);renderAdminCourses();};
      list.appendChild(hdr);
      if(!isCollapsed){
        const grp=document.createElement('div');grp.style.cssText='margin-bottom:10px;padding-left:10px;border-left:3px solid var(--border)';
        const orderCid=courseGroupMode==='class'&&gkey!=='未分類'&&!q&&(isSuper()||(CU.assignedClasses||[]).includes(gkey))?gkey:null;
        if(orderCid) courses.sort(courseOrderCmp(orderCid));
        courses.forEach((c,i)=>grp.appendChild(makeCourseRow(c,grp,orderCid,{i,n:courses.length})));
        list.appendChild(grp);
      }
    });
  } else {
    // 排順序要看到整個班的課程，搜尋時先不給移動
    const orderCid=CURRENT_CLASS&&!q?CURRENT_CLASS.id:null;
    filtered.forEach((c,i)=>list.appendChild(makeCourseRow(c,list,orderCid,{i,n:filtered.length})));
    if(!orderCid&&!q&&filtered.length>1){ const p=document.createElement('p');p.className='text-muted text-sm';p.style.marginTop='8px';p.textContent='課程順序是各班分開排的：先在上方選一個班，就能調整那個班的順序。';list.appendChild(p); }
  }
  await renderCourseTrash(list);
}

window.openWordSort=function(cid){
  const course=AC.find(c=>c.id===cid); if(!course) return;
  let words=AW.filter(w=>w.cid===cid).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
  const modal=document.createElement('div');
  modal.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:#fff;border-radius:12px;padding:20px;width:100%;max-width:420px;max-height:85vh;display:flex;flex-direction:column">
    <div class="flex gap8 mb12" style="justify-content:space-between;align-items:center">
      <div class="bold">📋 ${esc(course.name)} 單字排序</div>
      <span class="text-muted text-sm">用 ↑ ↓ 調整順序</span>
    </div>
    <div id="word-sort-list" style="overflow-y:auto;flex:1;border:1px solid var(--border);border-radius:8px;padding:4px"></div>
    <div class="flex gap8 mt12">
      <button class="btn btn-p" style="flex:1" onclick="saveWordSort('${cid}',this)">儲存順序</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="word-sort-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  document.body.appendChild(modal); modalA11y(modal);
  // 每個字右邊有 ↑ ↓：手機也能按，鍵盤移動後焦點跟著那個字
  const sortList=modal.querySelector('#word-sort-list');
  const refresh=()=>{ const items=[...sortList.children]; items.forEach((it,i)=>{ it.querySelector('[data-up]').disabled=i===0; it.querySelector('[data-down]').disabled=i===items.length-1; }); };
  words.forEach(w=>{
    const item=document.createElement('div'); item.className='ws-item'; item.dataset.id=w.id;
    item.innerHTML=`<div style="flex:1;min-width:0"><div class="bold text-sm">${esc(w.en)}</div><div class="text-muted" style="font-size:12px">${esc(w.zh)}</div></div>
      <span class="tag tag-a" style="font-size:11px;flex-shrink:0">${esc(w.pos||'')}</span>
      <button type="button" class="btn btn-sm" data-up aria-label="${esc(w.en)} 往上移">↑</button><button type="button" class="btn btn-sm" data-down aria-label="${esc(w.en)} 往下移">↓</button>`;
    item.querySelector('[data-up]').onclick=e=>{ const prev=item.previousElementSibling; if(prev){ sortList.insertBefore(item,prev); refresh(); (e.currentTarget.disabled?item.querySelector('[data-down]'):e.currentTarget).focus(); } };
    item.querySelector('[data-down]').onclick=e=>{ const next=item.nextElementSibling; if(next){ sortList.insertBefore(next,item); refresh(); (e.currentTarget.disabled?item.querySelector('[data-up]'):e.currentTarget).focus(); } };
    sortList.appendChild(item);
  });
  refresh();
};

window.saveWordSort=async function(cid,btn){
  const modal=btn.closest('[style*=fixed]');
  const items=[...modal.querySelectorAll('#word-sort-list .ws-item')];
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
  const val=await uiPrompt(`設定「${c.name}」的分類\n\n（留空 = 自動推斷為「${inferred}」）`, c.category||'');
  if(val===null)return; // cancelled
  const trimmed=val.trim();
  await updateOne('courses',cid,{category:trimmed});
  const local=AC.find(x=>x.id===cid); if(local)local.category=trimmed;
  renderAdminCourses();
};

// Batch assign: pick ONE class, then check MULTIPLE courses → assign all at once
window.openBatchAssign=async function(){
  if(!isSuper()) return;   // 批次指派會動到別班和未分類的課程，只給主管
  const allCourses=await getAll('courses');
  const classOpts=CLASS_PROGRESSION.map(cid=>{
    const c=ALL_CLASSES.find(x=>x.id===cid);
    return `<option value="${esc(cid)}">${esc(c?(c.displayName||c.level+' '+c.grade):cid)}</option>`;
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
            <input type="checkbox" class="batch-cat-cb" data-cat="${esc(cat)}" style="width:15px;height:15px;accent-color:var(--brand)" onchange="toggleBatchCategory(this)"/>
            <span class="bold text-sm" style="flex:1">📚 ${esc(cat)}</span>
            <span class="text-muted" style="font-size:11px">${byCat[cat].length} 課</span>
          </div>
          ${byCat[cat].map(c=>`
            <label class="batch-course-item" data-name="${esc(c.name.toLowerCase())}" data-cat="${esc(cat)}" style="display:flex;align-items:center;gap:8px;padding:6px 8px 6px 24px;cursor:pointer;font-size:13px">
              <input type="checkbox" class="batch-course-cb" data-id="${c.id}" style="width:15px;height:15px;accent-color:var(--brand)"/>
              <span style="flex:1">${esc(c.name)}</span>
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
  document.body.appendChild(modal); modalA11y(modal);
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
  if(!isSuper()) return;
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
  if(!isSuper()) return;
  const allCourses=await getAll('courses');
  const inCat=allCourses.filter(c=>getCourseCategory(c)===category);
  if(!inCat.length){uiAlert('此分類沒有課程');return;}
  const classOpts=CLASS_PROGRESSION.map(cid=>{
    const c=ALL_CLASSES.find(x=>x.id===cid);
    return `${cid} = ${c?(c.displayName||c.level+' '+c.grade):cid}`;
  }).join('\n');
  const targetCid=await uiPrompt(`將「${category}」分類的 ${inCat.length} 個課程指派給哪個班級？\n\n請輸入班級 ID：\n${classOpts}`);
  if(!targetCid)return;
  const cls=ALL_CLASSES.find(x=>x.id===targetCid.trim());
  if(!cls&&!CLASS_PROGRESSION.includes(targetCid.trim())){uiAlert('找不到此班級 ID');return;}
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
  uiAlert(`✅ 已將「${category}」的 ${inCat.length} 個課程指派給「${cls?(cls.displayName||cls.level+' '+cls.grade):tid}」`);
  renderAdminCourses();
};

window.manageCourseClasses=async function(cid){
  const course=AC.find(c=>c.id===cid);if(!course||!canEditCourse(course))return;
  // 老師只能勾選、取消自己負責的班；別班的指派保持原樣
  const mine=isSuper()?null:(CU.assignedClasses||[]), canPick=id=>!mine||mine.includes(id);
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
    <div class="text-muted mb12" style="font-size:13px">課程「${esc(course.name)}」可同時指派給多個班級</div>
    ${currentIds.length?`<div style="background:#fef3c7;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px"><div class="bold mb4" style="color:#92400e">⚠️ 目前已指派的班級</div><div style="display:flex;flex-wrap:wrap;gap:6px">${currentIds.map((id,i)=>`<span style="display:inline-flex;align-items:center;gap:4px;background:#fff;border:1px solid #fbbf24;border-radius:6px;padding:2px 8px;font-size:12px">${esc(currentLabels[i])}${canPick(id)?`<button type="button" data-unassign="${i}" style="border:none;background:none;color:#dc2626;cursor:pointer;padding:0;font-size:14px;line-height:1">×</button>`:''}</span>`).join('')}</div>${mine?'<div style="margin-top:6px;color:#92400e">別班的指派只有主管能改。</div>':''}</div>`:''}

    <div style="margin-bottom:12px">
      ${Object.entries(CLASS_STRUCTURE).map(([level,grades])=>`
        <div class="bold text-sm mb8" style="color:var(--muted);margin-top:8px">${esc(level)}</div>
        ${grades.map(grade=>{
          const id=level+'-'+grade;
          const cls=allClasses.find(c=>c.id===id);
          const label=cls?.displayName||grade;
          return `<label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13px;cursor:pointer">
            <input type="checkbox" data-cid="${esc(id)}" ${currentIds.includes(id)?'checked':''} ${canPick(id)?'':'disabled'} style="accent-color:var(--brand);width:16px;height:16px"/>
            ${esc(label)}
          </label>`;
        }).join('')}`).join('')}
    </div>
    <div class="flex gap8">
      <button class="btn btn-p" style="flex:1" onclick="saveCourseClasses('${cid}',this)">儲存</button>
      <button class="btn" style="flex:1" onclick="this.closest('[style*=fixed]').remove()">取消</button>
    </div>
    <div id="cc-msg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
  modal.querySelectorAll('[data-unassign]').forEach(b=>b.onclick=()=>{
    const id=currentIds[b.dataset.unassign], cb=[...modal.querySelectorAll('input[data-cid]')].find(x=>x.dataset.cid===id);
    if(cb) cb.checked=false; const s=b.closest('span'); s.style.opacity='0.4'; s.style.textDecoration='line-through';
  });
  document.body.appendChild(modal); modalA11y(modal);
};

window.saveCourseClasses=async function(cid,btn){
  const modal=btn.closest('[style*=fixed]');
  const checked=[...modal.querySelectorAll('input[type=checkbox]:checked')];
  let classIds=checked.map(c=>c.dataset.cid);
  const msg=modal.querySelector('#cc-msg');
  if(!isSuper()){
    // 老師：別班的指派照舊（包含清單裡沒有的自訂班），只換自己負責的班
    const mine=CU.assignedClasses||[], course=AC.find(x=>x.id===cid);
    if(!course||!canEditCourse(course)){msg.style.color='var(--danger)';msg.textContent='這個課程只有主管能改。';return;}
    classIds=[...new Set([...courseClassIds(course).filter(id=>!mine.includes(id)),...classIds.filter(id=>mine.includes(id))])];
    if(!classIds.length){msg.style.color='var(--danger)';msg.textContent='至少要留一個班。這個課程不用了，請按「刪除」。';return;}
  }
  msg.style.color='var(--muted)';msg.textContent='儲存中...';
  try{
    // 老師可指派教材，不需建立或修改班級主檔。
    const existingClasses=isSuper()?await getAll('classes'):[];
    if(isSuper()) await Promise.all(classIds.map(async id=>{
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
  const newName=await uiPrompt(`修改課程名稱：`,currentName);
  if(newName===null)return;
  const name=newName.trim();
  if(!name){uiAlert('名稱不能為空');return;}
  try{
    await updateOne('courses',id,{name});
    const c=AC.find(x=>x.id===id);if(c)c.name=name;
    renderAdminCourses();updateIC();updateFC();
  }catch(e){uiAlert('修改失敗：'+e.message);}
};

// ── 刪課程 ──
// 一個課程可以指派給好幾個班。老師只能刪「只在自己班用」的課程；別的班也在用，就只能從自己的班移除。
// 刪之前先把課程和全部單字備份到 vm_bundles/trash_{課程id}，「最近刪除的課程」可以還原。
const classNameOf=cid=>{const c=ALL_CLASSES.find(x=>x.id===cid);return c?(c.displayName||c.level+' '+c.grade):cid.split('-').join(' ');};
function canDeleteCourse(c){
  if(isSuper()) return true;
  const mine=CU.assignedClasses||[], used=courseClassIds(c);
  return used.length>0&&used.every(cid=>mine.includes(cid));   // 未分類課程只有主管能刪
}
// 老師能改的課程：至少指派給一個自己負責的班。未分類或只在別班的課程只有主管能改。
function canEditCourse(c){
  if(isSuper()) return true;
  const mine=CU?.assignedClasses||[];
  return courseClassIds(c).some(cid=>mine.includes(cid));
}
let COURSE_TRASH=null;   // vm_bundles/trash 的 items：課程id → {name,n,classIds,deletedAt,by}
async function loadCourseTrash(force){
  if(COURSE_TRASH&&!force) return COURSE_TRASH;
  const snap=await getDoc(bundleRef('trash')).catch(()=>null);
  COURSE_TRASH=snap?.exists()?(snap.data().items||{}):{};
  return COURSE_TRASH;
}
window.deleteCourse=async function(id){
  const c=AC.find(x=>x.id===id)||(await getAll('courses')).find(x=>x.id===id); if(!c) return;
  const used=courseClassIds(c);
  let ws=AW.filter(w=>w.cid===id);
  if(isSuper()&&!used.length){
    // Prep words are deliberately excluded from the class feed. Back up the full course before deleting.
    try{
      const snap=await getDocFromServer(bundleRef('w_'+id));
      ws=Object.entries(snap.data()?.words||{}).map(([wid,w])=>({...w,id:wid}));
    }catch{uiAlert('讀不到完整課程，沒有刪除。請稍後再試。');return;}
  }
  if(!canDeleteCourse(c)){
    const mine=used.filter(cid=>(CU.assignedClasses||[]).includes(cid)), others=used.filter(cid=>!mine.includes(cid));
    if(!mine.length){ uiAlert(used.length?`「${c.name}」不在你負責的班，只有主管能處理。`:`「${c.name}」還沒指派給任何班（未分類），只有主管能刪除。`); return; }
    if(!await uiConfirm(`「${c.name}」還有 ${others.length} 個別的班在用（${others.map(classNameOf).join('、')}），只有主管能整個刪除。\n\n要把它從你的班（${mine.map(classNameOf).join('、')}）移除嗎？單字和別班都不受影響。`)) return;
    const left=used.filter(cid=>!mine.includes(cid));
    try{
      await updateOne('courses',id,{classIds:left,classId:left[0]||null});
      CLASS_DATA_CACHE={}; await loadAllForAdmin(); renderAdminCourses(); updateFC(); updateIC();
    }catch(e){ uiAlert('移除失敗：'+authErrMsg(e)); }
    return;
  }
  const usedText=used.length?`${used.length} 個班在用：${used.map(classNameOf).join('、')}。`:'目前沒有指派給任何班。';
  if(!await uiConfirm(`要刪除「${c.name}」和裡面 ${ws.length} 個單字嗎？\n${usedText}\n\n刪除前會先備份，之後可以在教材頁最下面「最近刪除的課程」還原。`)) return;
  // 先備份，備份寫不進去就不刪
  const {id:_c,...course}=c, now=Date.now();
  const words=Object.fromEntries(ws.map(({id:wid,...w})=>[wid,w]));
  const meta={name:c.name||'',n:ws.length,classIds:used,deletedAt:now,by:CU.name||CU.id};
  try{
    await setDoc(bundleRef('trash_'+id),{course,words,...meta});
    await setDoc(bundleRef('trash'),{items:{[id]:meta},touched:[id]},{merge:true});
  }catch(e){ uiAlert('備份失敗，課程沒有刪除：'+authErrMsg(e)); return; }
  if(COURSE_TRASH) COURSE_TRASH[id]=meta;
  await Promise.all([delOne('courses',id),...ws.map(w=>delOne('words',w.id))]);
  AC=AC.filter(x=>x.id!==id);AW=AW.filter(w=>w.cid!==id);
  CLASS_DATA_CACHE={};
  renderAdminCourses();updateFC();updateIC();window.renderWords();
};
window.restoreCourse=async function(id,btn){
  if(btn){btn.disabled=true;btn.textContent='還原中…';}
  try{
    const snap=await getDoc(bundleRef('trash_'+id));
    if(!snap.exists()) throw new Error('找不到備份');
    const t=snap.data();
    if(AC.some(c=>c.id===id)||(await getAll('courses')).some(c=>c.id===id)) throw new Error('同一個課程已經在教材裡了');
    await Promise.all([setOne('courses',id,t.course||{name:t.name}),...Object.entries(t.words||{}).map(([wid,w])=>setOne('words',wid,{...w,cid:id}))]);
    await Promise.all([deleteDoc(bundleRef('trash_'+id)),setDoc(bundleRef('trash'),{items:{[id]:deleteField()},touched:[id]},{merge:true})]);
    if(COURSE_TRASH) delete COURSE_TRASH[id];
    CLASS_DATA_CACHE={}; await loadAllForAdmin(); renderAdminCourses(); updateFC(); updateIC(); window.renderWords?.();
  }catch(e){ if(btn){btn.disabled=false;btn.textContent='還原';} uiAlert('還原失敗：'+(e.code?authErrMsg(e):e.message)); }
};
// 教材頁最下面：最近刪除、自己看得到的課程（老師只看跟自己班有關的）
async function renderCourseTrash(list){
  const items=await loadCourseTrash();
  const mine=CU.assignedClasses||[];
  const rows=Object.entries(items).filter(([,m])=>isSuper()||((m.classIds||[]).length>0&&m.classIds.every(cid=>mine.includes(cid))))
    .sort((a,b)=>(b[1].deletedAt||0)-(a[1].deletedAt||0)).slice(0,10);
  if(!rows.length||!list.isConnected) return;
  const box=document.createElement('details'); box.className='card'; box.id='course-trash'; box.style.marginTop='12px';
  box.innerHTML=`<summary class="bold text-sm" style="cursor:pointer">最近刪除的課程（${rows.length}）</summary>`+rows.map(([id,m])=>`<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--border)">
    <div style="flex:1;min-width:0;font-size:13px"><div class="bold">${esc(m.name)}</div><div class="text-muted" style="font-size:12px">${m.n} 個單字・${new Date(m.deletedAt).toLocaleDateString('zh-TW')} ${esc(m.by||'')} 刪除</div></div>
    <button type="button" class="btn btn-sm" onclick="restoreCourse('${esc(id)}',this)">還原</button></div>`).join('');
  list.querySelector('#course-trash')?.remove();
  list.appendChild(box);
}

// ── student progress (admin) ──────────────────────────────────
// ── core promote/demote helper (used by individual + batch) ──
// prefetchedData: optional {allCourses, allWords} to avoid repeated getAll in batch mode
async function execClassTransfer(uid, fromCid, toCid, resetLearning, prefetchedData){
  if(await teacherUsesSummaries()) throw new Error('逐班隔離已啟用，完整升降級與重置由主管處理。');
  const acct=await getOne('accounts',uid);
  if(!acct) throw new Error('找不到帳號 '+uid);
  if(!canTransferStudent(acct,fromCid,toCid)) throw new Error('跨到未負責的班級，或學生同時在其他老師的班，請由主管處理。');
  if(isSuper()&&!ALL_CLASSES.find(c=>c.id===toCid)){
    const[level,grade]=toCid.split('-');
    await setOne('classes',toCid,{id:toCid,level,grade,createdAt:Date.now()});
    ALL_CLASSES.push({id:toCid,level,grade});
  }
  await saveStudentClassChange(uid,CU,fromCid,classes=>[...new Set([...classes.filter(c=>c!==fromCid),toCid])],{upgradedAt:Date.now(),upgradedFrom:fromCid});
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
    <div class="text-muted mb12" style="font-size:13px">${esc(fromLabel)} → ${esc(toLabel)}</div>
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
  document.body.appendChild(modal); modalA11y(modal);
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

window.showStudentList=function(focus=false){
  document.getElementById('stu-panel-title').textContent=CURRENT_CLASS?classLabel(CURRENT_CLASS)+' 的學生':'所有學生';
  document.getElementById('stu-back-btn').style.display='none';
  document.getElementById('stu-list-tools').style.display='block';
  document.getElementById('student-list-view').style.display='block';
  document.getElementById('student-detail-view').style.display='none';
  if(focus) document.getElementById('stu-panel-title').focus();
};
// 每次都向伺服器確認名冊與今天進度。只有同一班、同一名冊的過去日期能短暫重用。
async function readTeacherExport(owner,cls,dates,day,current){
  const list=(await readClassRoster(cls.id)).sort((a,b)=>a.id.localeCompare(b.id));
  if(!current()) return null;
  const rosterKey=JSON.stringify(list.map(a=>a.id)), keep=new Set(list.map(a=>a.id));
  const old=teacherExportCache, prior=old?.owner===owner&&old.cls===cls&&old.day===day&&old.rosterKey===rosterKey?old.entries:new Map();
  const entries=new Map([...prior].filter(([,x])=>Date.now()-x.at<TEACHER_EXPORT_TTL));
  const misses=dates.filter(date=>date===day||!entries.has(date));
  const rowsByDay=new Map([...entries].map(([date,x])=>[date,x.rows]));
  for(let i=0;i<misses.length;i+=5){
    if(!current()) return null;
    const read=await Promise.all(misses.slice(i,i+5).map(async date=>{
      const snap=await classSummaryRows(cls.id,date);
      const rows=new Map(snap.docs.filter(d=>keep.has(d.id)).map(d=>[d.id,d.data()]));
      return {date,rows,at:Date.now()};
    }));
    if(!current()) return null;
    for(const {date,rows,at} of read){
      rowsByDay.set(date,rows);
      if(date!==day) entries.set(date,{rows,at});
    }
  }
  // 任一天失敗或途中離開就不下載、不保存這次查到的片段。
  if(!current()) return null;
  teacherExportCache={owner,cls,day,rosterKey,entries};
  return {list,byDay:dates.map(date=>rowsByDay.get(date))};
}

// One export at a time. Leaving the list invalidates this token even if the same data is reopened.
let gradeExportRun=null;
function setGradeExportBusy(busy){
  const button=document.getElementById('grade-export-btn');
  if(!button) return;
  button.disabled=busy;
  button.textContent=busy?'正在匯出，請稍候':'匯出成績 CSV';
  button.setAttribute('aria-busy',String(busy));
}
function cancelGradeExport(){
  if(!gradeExportRun) return;
  gradeExportRun=null;
  setGradeExportBusy(false);
}
window.exportGrades=async function(){
  if(gradeExportRun||ADMIN_TAB!=='students'||document.getElementById('stu-list-tools').style.display==='none') return;
  const owner=CU, cls=CURRENT_CLASS, superView=isSuper();
  if(!owner||(!superView&&!canReadTeacherClass(owner,cls?.id))){uiAlert('請先選一個你負責的班級。');return;}
  if(window._gradeExportAsking) return;
  window._gradeExportAsking=true;
  let raw;
  try{ raw=await uiPrompt('匯出近幾天的每日任務記錄？（預設14天）','14',{input:{type:'number'}}); }
  finally{ window._gradeExportAsking=false; }
  if(raw===null||gradeExportRun) return;
  const days=parseInt(raw||'14');
  if(isNaN(days)||days<1){uiAlert('請輸入有效天數');return;}
  const run={};
  gradeExportRun=run;
  setGradeExportBusy(true);
  const atExportView=()=>gradeExportRun===run&&CU===owner&&CURRENT_CLASS===cls&&ADMIN_TAB==='students';
  try{
    await buildGradeExport(owner,cls,superView,days,atExportView);
  }catch{
    if(atExportView()) uiAlert('無法確認班級名單或進度，這次沒有匯出。請再試一次。');
  }finally{
    // An older request must not unlock a newer export in the same tab.
    if(gradeExportRun===run) cancelGradeExport();
  }
};
// Quote sheet cells, and keep leading formula characters as plain text.
function gradeCsvLine(row){
  return row.map(v=>{
    const t=String(v??'');
    return '"'+(/^[=+@\-\t\r\n]/.test(t)?"'":"")+t.replace(/"/g,'""')+'"';
  }).join(',');
}
function adminGradeDay(dp,cid,date){
  const record=cid?dp[cid+'_'+date]:null;
  if(record?.quizDone){
    const accuracy=record.finalPct;
    return ['已完成',Number.isFinite(accuracy)&&accuracy>=0&&accuracy<=100?accuracy+'%':'未記錄'];
  }
  if(record?.studyDone) return ['已背完，待測驗',''];
  if(record?.quizStarted||record?.doneIds?.length) return ['已有部分進度',''];
  const legacy=dp[date];
  if(legacy?.quizDone||legacy?.studyDone||legacy?.quizStarted||legacy?.doneIds?.length) return ['舊紀錄未標班級',''];
  return [cid?'未收到本班紀錄':'未分班',''];
}
async function buildAdminGradeExport(days,atExportView){
  const [accounts,users,courses,words]=await Promise.all([getAll('accounts'),getAll('users'),getAll('courses'),getAll('words')]);
  if(!atExportView()) return;
  const day=todayStr(), dates=Array.from({length:days},(_,i)=>dayShift(day,i-days+1));
  const students=accounts.filter(a=>a.role==='student').sort((a,b)=>a.id.localeCompare(b.id));
  const memberships=a=>[...new Set((Array.isArray(a.classes)?a.classes:[]).filter(x=>typeof x==='string'&&x))].sort();
  const classIds=new Set(students.flatMap(memberships)), classById=new Map(ALL_CLASSES.map(c=>[c.id,c]));
  const userById=new Map(users.map(u=>[u.id,u]));
  const reportCourses=courses.filter(c=>[...classIds].some(cid=>courseInClass(c,cid)));
  const wordsByCourse=new Map();
  for(const w of words){
    if(!wordsByCourse.has(w.cid)) wordsByCourse.set(w.cid,[]);
    wordsByCourse.get(w.cid).push(w.id);
  }
  const header=['學號','姓名','班級','班級代碼','帳號積分（跨班勿加總）','帳號已學單字（跨班勿加總）',
    ...dates.flatMap(date=>[date+' 完成狀態',date+' 答對率']),
    ...reportCourses.map(c=>c.name+' 進度%')];
  const rows=[gradeCsvLine(header)];
  for(const a of students){
    const u=userById.get(a.id), dp=u?.daily_progress||{}, known=u?.known||{}, enrolled=memberships(a);
    for(const cid of enrolled.length?enrolled:['']){
      const c=classById.get(cid), label=c?classLabel(c):cid||'未分班';
      const courseValues=reportCourses.map(course=>{
        if(!cid||!courseInClass(course,cid)||!u) return '';
        const ws=wordsByCourse.get(course.id);
        if(!ws?.length) return '';
        return Math.round(ws.filter(w=>known[w]).length/ws.length*100)+'%';
      });
      rows.push(gradeCsvLine([a.id,a.name||'',label,cid,u?.score??0,Object.keys(known).length,
        ...dates.flatMap(date=>adminGradeDay(dp,cid,date)),...courseValues]));
    }
  }
  saveGradeCsv(rows,'成績匯出_'+day+'.csv');
}
async function buildGradeExport(owner,cls,superView,days,atExportView){
  if(superView) return buildAdminGradeExport(days,atExportView);
  const generation=teacherExportGeneration;
  const isolatedCurrent=()=>atExportView()&&generation===teacherExportGeneration&&canReadTeacherClass(owner,cls.id);
  if(await teacherUsesSummaries()){
    if(!isolatedCurrent()) return;
    if(days>31){uiAlert('每次最多匯出 31 天，請縮短日期範圍。');return;}
    const day=todayStr(), dates=Array.from({length:days},(_,i)=>dayShift(day,i-days+1));
    const result=await readTeacherExport(owner,cls,dates,day,isolatedCurrent);
    if(!result||!isolatedCurrent()) return;
    const {list,byDay}=result;
    const header=['學號','姓名','班級',...dates.flatMap(date=>[date+' 完成狀態',date+' 答對率'])];
    const values=list.map(a=>[a.id,a.name||'',classLabel(cls),...byDay.flatMap((m,i)=>{const d=m.get(a.id);return [summaryLabel(d,dates[i]),summaryAccuracy(d)];})]);
    saveGradeCsv([header,...values].map(gradeCsvLine),'班級進度_'+cls.id+'_'+day+'.csv');
    return;
  }
  if(!atExportView()) return;
  const {accounts,users:allUsers}=await readTeacherClass(cls.id);
  if(!atExportView()) return;
  const allCourses = AC.length ? AC : await getAll('courses');
  const allWords   = AW.length ? AW : await getAll('words');
  const students=accounts.filter(a=>a.role==='student').sort((a,b)=>a.id.localeCompare(b.id));
  if(!atExportView()) return;
  // build date headers using UTC+8
  const dateHeaders=[];
  for(let i=days-1;i>=0;i--){
    dateHeaders.push(dayShift(todayStr(),-i));
  }
  // get all unique classes across all students
  const allClassIds=[cls.id];
  // get all courses across all classes
  const exportCourses=allCourses.filter(c=>
    allClassIds.some(cid=>Array.isArray(c.classIds)?c.classIds.includes(cid):c.classId===cid)
  );
  // 和主管匯出同一套欄位與寫法：每天分「完成狀態」和「答對率」，沒有答對率就寫「未記錄」，不會印成 100%。
  const label=classLabel(cls);
  const wordsByCourse=new Map(exportCourses.map(c=>[c.id,allWords.filter(w=>w.cid===c.id)]));
  const rows=[gradeCsvLine(['學號','姓名','班級','積分','已學單字',
    ...dateHeaders.flatMap(d=>[d+' 完成狀態',d+' 答對率']),
    ...exportCourses.map(c=>c.name+' 進度%')])];
  students.forEach(s=>{
    const u=allUsers.find(x=>x.id===s.id)||{};
    const dp=u.daily_progress||{};
    const known=u.known||{};
    const courseVals=exportCourses.map(c=>{
      const ws=wordsByCourse.get(c.id);
      if(!ws.length) return '';
      return Math.round(ws.filter(w=>known[w.id]).length/ws.length*100)+'%';
    });
    rows.push(gradeCsvLine([s.id,s.name||'',label,u.score||0,Object.keys(known).length,
      ...dateHeaders.flatMap(ds=>adminGradeDay(dp,cls.id,ds)),...courseVals]));
  });
  saveGradeCsv(rows,'成績匯出_'+cls.id+'_'+todayStr()+'.csv');
}
function saveGradeCsv(rows,filename){
  const blob=new Blob(['\uFEFF'+rows.join('\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url;a.download=filename;
  document.body.appendChild(a);a.click();
  document.body.removeChild(a);URL.revokeObjectURL(url);
}

let _stuSearchTimer=null;
window.debouncedStudentSearch=function(){
  clearTimeout(_stuSearchTimer);
  _stuSearchTimer=setTimeout(()=>renderStudentList({useCache:true}),250);
};
// 搜尋、排序、篩選只在記憶體裡重排；切到這頁、按「重新讀取」或改了名單才重讀全校／全班。
let studentListData=null;
window.renderStudentList=async function(opts){
  const useCache=opts?.useCache===true;
  if(!CU || ADMIN_TAB!=='students') return;
  const owner=CU, cls=CURRENT_CLASS, request=++studentListRequest;
  const mine=()=>CU===owner && CURRENT_CLASS===cls && ADMIN_TAB==='students' && request===studentListRequest;
  const list=document.getElementById('student-list-view');
  list.innerHTML='<div class="loading" role="status">正在讀取學生名單…</div>';
  const today=todayStr();
  // filter controls
  const isSuperAdminView = isSuper();
  const filterClass=cls?.id||(isSuperAdminView?document.getElementById('filter-stu-class')?.value:'')||'';
  if(!isSuperAdminView && !canReadTeacherClass(owner,filterClass)){
    list.innerHTML='<div class="atlas-empty"><h2>還沒有分派給你的班級</h2><p>請聯絡主管。分派後就能看到學生名單和進度。</p></div>';return;
  }
  try{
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
    }).sort(courseOrderCmp(targetCid));
    const cAW = ws2.filter(w=>cAC.some(c=>c.id===w.cid)).sort((a,b)=>(a.sortOrder??a.createdAt??0)-(b.sortOrder??b.createdAt??0));
    const cSettings = sDoc2 ? {newWordsPerDay:sDoc2.newWordsPerDay||20, startDate:sDoc2.startDate||today, dailyLimit:sDoc2.dailyLimit||20, ...planFields(sDoc2)} : {newWordsPerDay:20, startDate:today, dailyLimit:20};
    cSettings.todayPlan = pDoc2||null;
    if(!mine()) return;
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
  let accounts,allUsers,isolated=false;
  const cacheKey=owner.id+'|'+(isSuperAdminView?'*':filterClass);
  if(useCache&&studentListData?.key===cacheKey){
    ({accounts,isolated}=studentListData); allUsers=[...studentListData.allUsers];
  }else{
    studentListData=null;
    if(isSuperAdminView){
      [accounts,allUsers]=await Promise.all([getAll('accounts'),getAll('users')]);
      allUsers=allUsers.filter(u=>u.role!=='admin');
    }else{
      const data=await readTeacherClass(filterClass);
      accounts=data.accounts; isolated=data.isolated===true;
      const users=new Map(data.users.map(u=>[u.id,u]));
      allUsers=accounts.map(a=>({...users.get(a.id),id:a.id,name:a.name||a.id,missingProgress:!users.has(a.id)}));
    }
    if(!mine()) return;
    studentListData={key:cacheKey,accounts,allUsers:[...allUsers],isolated};
  }
  if(!mine()) return;
  for(const id of ['filter-date-from','filter-date-to']){
    const input=document.getElementById(id);
    if(input){input.disabled=isolated;input.title=isolated?'日期明細請點學生或匯出 CSV':'';}
  }
  const dateFilter=document.getElementById('stu-date-filter');
  dateFilter.hidden=isolated;
  if(isolated) dateFilter.open=false;
  const sortSelect=document.getElementById('filter-stu-sort');
  if(sortSelect) for(const option of sortSelect.options){
    option.disabled=isolated && ['score','progress'].includes(option.value);
  }
  if(isolated && sortSelect?.selectedOptions[0]?.disabled) sortSelect.value='name';
  const accountById=new Map(accounts.map(a=>[a.id,a]));
  if(filterClass){
    const inClass=new Set(accounts.filter(a=>(a.classes||[]).includes(filterClass)).map(a=>a.id));
    allUsers=allUsers.filter(u=>inClass.has(u.id));
  }
  // filter by incomplete
  if(filterIncomplete){
    if(isolated) allUsers=allUsers.filter(u=>u.summary?.status!=='completed');
    else if(filterFrom){
      // date-range mode
      allUsers=allUsers.filter(u=>{
        const dp=u.daily_progress||{};
        for(const ds of dayRange(filterFrom,filterTo)){
          if(!(isSuperAdminView?dp[ds]:dp[filterClass+'_'+ds])?.quizDone) return true;
        }
        return false;
      });
    } else {
      // today-only mode (uses getStuDp defined below via inline check)
      allUsers=allUsers.filter(u=>{
        const dp=u.daily_progress||{};
        if(!isSuperAdminView) return !dp[filterClass+'_'+today]?.quizDone;
        const acct=accountById.get(u.id);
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
      const nm=(accountById.get(u.id)?.name||u.name||'').toLowerCase();
      const id=(u.id||'').toLowerCase();
      return nm.includes(filterSearch)||id.includes(filterSearch);
    });
  }
  const totalStu=allUsers.length;
  // Helper: get best daily progress for a user on a date (checks all class-specific keys + date-only)
  const getStuDp=(u,ds)=>{
    const dp=u.daily_progress||{};
    if(!isSuperAdminView) return dp[filterClass+'_'+ds]||null;
    const acct=accountById.get(u.id);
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
  if(filterSort==='name'||(isolated&&['score','progress'].includes(filterSort))){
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
  const layout=document.createElement('div');layout.className='atlas-roster-results';
  const listing=document.createElement('section');listing.className='atlas-roster-main';
  const side=document.createElement('aside');side.className='atlas-roster-aside';
  list.appendChild(layout);layout.append(listing,side);
  const summaryEl=document.createElement('section');summaryEl.className='atlas-roster-summary';
  summaryEl.innerHTML=`<header><div><p class="atlas-kicker">台灣時間 ${today}</p><h2>今天收到的紀錄</h2></div>
      <span class="atlas-summary-context">依目前篩選結果</span></header>
     <dl><div><dt>目前顯示</dt><dd>${totalStu}<small>人</small></dd></div>
      <div><dt>已收到完成紀錄</dt><dd>${doneTodayStu}<small>人</small></dd></div>
      <div><dt>已背完，待測驗</dt><dd>${studyDoneStu}<small>人</small></dd></div></dl>`;
  side.appendChild(summaryEl);
  const planEl=document.createElement('details');planEl.className='card atlas-disclosure atlas-roster-plan';
  planEl.innerHTML=`<summary>今日排程參考 <span class="tag ${isManualPlan?'tag-a':'tag-b'}">${isManualPlan?'手動指定':'系統排程'}</span></summary>
    <p>${planWords.length?`排程參考有 ${planWords.length} 個新字。`:'目前排程參考沒有列出新字。'}學生實際收到的單字會依個人進度安排。要調整班級的新字量，請到每日任務設定。</p>
    <div class="atlas-plan-words">${planWords.map(w=>`<span lang="en">${esc(w.en)}</span>`).join('')}</div>
    ${CURRENT_CLASS?'<button type="button" class="btn" data-plan-settings>前往每日任務設定</button>':''}`;
  side.appendChild(planEl);
  planEl.querySelector('[data-plan-settings]')?.addEventListener('click',()=>adminTab('settings'));
  listing.insertAdjacentHTML('beforeend',`<div class="atlas-roster-count"><h2>學生名單</h2><span>顯示 ${totalStu} 位</span></div>`);
  const rowsEl=document.createElement('div');rowsEl.className='atlas-roster-list';
  listing.appendChild(rowsEl);
  if(isolated) listing.insertAdjacentHTML('beforeend','<p class="atlas-roster-note">名單只顯示今天。「未收到紀錄」不代表學生沒作答。點學生可看近 14 天，匯出 CSV 可查選定期間。</p>');
  all.forEach(u=>{
    const todayDp=getStuDp(u,today);
    let dailyTag='';
    if(!todayDp)dailyTag='<span class="tag" style="background:#f1f5f9;color:#64748b">未開始</span>';
    else if(todayDp.quizDone){const pct=Number.isInteger(todayDp.finalPct)&&todayDp.finalPct>=0&&todayDp.finalPct<=100?todayDp.finalPct:null;
      const retries=todayDp.retries||0;dailyTag=`<span class="tag tag-g">已完成 · ${pct===null?'未記錄答對率':pct+'%'}${retries>0?'（訂正 '+retries+' 字）':''}</span>`;}
    else if(todayDp.quizStarted){const done=(todayDp.answeredIds||[]).length;const total=todayDp.totalWords||0;dailyTag=`<span class="tag tag-b">測驗中 ${done}/${total}</span>`;}
    else if(todayDp.studyDone)dailyTag='<span class="tag tag-a">背誦✓ 測驗未做</span>';
    else if(todayDp.doneIds?.length)dailyTag=`<span class="tag tag-a">背誦中 ${todayDp.doneIds.length}/${todayDp.total||'?'}</span>`;
    else dailyTag='<span class="tag" style="background:#f1f5f9;color:#64748b">未開始</span>';
    const acctInfo=accountById.get(u.id);
    if(u.missingProgress) dailyTag='<span class="tag">尚無學生紀錄</span>';
    if(isolated) dailyTag='<span class="tag">'+summaryLabel(u.summary)+(summaryAccuracy(u.summary)?' · '+summaryAccuracy(u.summary):'')+'</span>';
    const account_name=acctInfo?.name||u.name||u.id, actionable=isolated||!u.missingProgress;
    const row=document.createElement(actionable?'button':'div');row.className='atlas-roster-row';
    if(actionable) row.type='button';
    row.innerHTML=`<span class="avatar" aria-hidden="true">${esc(account_name[0])}</span>
      <span class="atlas-person-copy"><strong>${esc(account_name)}</strong><small>${esc(u.id)}</small>
      ${isolated?'':`<small>積分 ${u.score||0} · 已學 ${Object.keys(u.known||{}).length} 個 · 完成 ${(u.completed_courses||[]).length} 課</small>`}</span>
      <span class="atlas-person-status">${dailyTag}</span>${actionable?'<span class="atlas-person-more" aria-hidden="true">›</span>':''}`;
    if(isolated) row.onclick=()=>{if(mine()) showScopedStudent(u.id,filterClass,account_name);};
    else if(actionable) row.onclick=()=>{if(mine()) showStudentDetail(u,acctInfo);};
    rowsEl.appendChild(row);
  });
  if(!all.length) rowsEl.insertAdjacentHTML('beforeend','<div class="atlas-empty"><h2>沒有符合條件的學生</h2><p>試著清除搜尋或篩選。還沒有學生的班級，可以用上方的「新增學生／批次貼上」。</p></div>');
  }catch{
    if(!mine()) return;
    list.innerHTML='<div class="atlas-empty" role="status"><h2>無法確認這個班的名單或進度</h2><p>這次不顯示先前的名單，請重新讀取。</p> <button type="button" class="btn btn-sm" onclick="renderStudentList()">重新讀取</button></div>';
  }
};

async function showStudentDetail(u,account){
  const owner=CU, cls=CURRENT_CLASS;
  const acctOfU=account||(window._cachedAccounts||[]).find(a=>a.id===u.id);
  const stuName=acctOfU?.name||u.name||u.id;
  document.getElementById('stu-panel-title').textContent=stuName+'（'+u.id+'）';
  document.getElementById('stu-back-btn').style.display='inline-flex';
  cancelGradeExport();
  document.getElementById('stu-list-tools').style.display='none';
  document.getElementById('student-list-view').style.display='none';
  const detail=document.getElementById('student-detail-view');
  detail.style.display='flex';detail.style.flexDirection='column';detail.innerHTML='';
  const known=u.known||{};const comp=u.completed_courses||[];const sr=u.sr||{};const dp=u.daily_progress||{};const qs=u.quiz_stats||{};const today=todayStr();
  // 共同學生仍可看，清空整份紀錄由可管理全部班籍的人操作。
  if(canDeleteStudent(acctOfU)){
    const danger=document.createElement('details');danger.className='card mt12';danger.style.order='99';   // 其他區塊是後面才陸續加進來的，用 order 固定在最後
    danger.innerHTML='<summary style="cursor:pointer;font-size:13px;color:var(--muted)">危險操作</summary><div class="text-muted" style="font-size:12px;margin:10px 0">清空這位學生的積分、已學單字、複習排程與每日紀錄。帳號本身會保留，無法復原。</div>';
    const delBtn=document.createElement('button');delBtn.className='btn btn-sm';delBtn.style.cssText='color:var(--danger);border-color:var(--danger);width:100%';delBtn.textContent='🗑 清空此學生的學習紀錄';
    delBtn.onclick=async()=>{if(!await uiConfirm('確定清空「'+stuName+'」的所有學習紀錄？無法復原。'))return;try{await delOne('users',u.id);window._cachedUsers=null;window.showStudentList();window.renderStudentList();}catch(e){uiAlert('無法清空學習紀錄：'+authErrMsg(e));}};
    danger.appendChild(delBtn);detail.appendChild(danger);
  }

  // ── admin: reset today's corrupted daily progress ──────────
  const acct=account||await getOne('accounts',u.id);
  const stillOpen=()=>CU===owner&&CURRENT_CLASS===cls&&ADMIN_TAB==='students'&&document.getElementById('stu-panel-title').textContent===stuName+'（'+u.id+'）';
  if(!stillOpen()) return;
  const stuClasses=(acct?.classes||[]).filter(c=>isSuper()||CU?.assignedClasses?.includes(c));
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
  if(hasTodayProgress&&canDeleteStudent(acct)){
    const resetDpBtn=document.createElement('button');
    resetDpBtn.className='btn btn-sm mb12';
    resetDpBtn.style.cssText=`width:100%;color:${hasCorruptToday?'var(--danger)':'#92400e'};border-color:${hasCorruptToday?'var(--danger)':'#d97706'};background:${hasCorruptToday?'#fff1f2':'#fffbeb'}`;
    resetDpBtn.innerHTML=hasCorruptToday?'⚠️ 修復今日測驗（偵測到異常，點此重置）':'🔄 重置今日測驗進度';
    resetDpBtn.onclick=async()=>{
      if(!await uiConfirm(`重置「${u.name||u.id}」今日（${todayForReset}）的測驗進度？\n學習（背誦）記錄不受影響，只清除測驗狀態。`))return;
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
      if(!stillOpen()) return;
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
      const showUpgrade=nextCid && canTransferStudent(acct,cid,nextCid);
      const showDemote=prevCid && canTransferStudent(acct,cid,prevCid);
      const canUpgrade=meetsCompletion&&meetsAccuracy&&showUpgrade;
      upgradeHTML+=`<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div class="flex gap8 mb8">
          <span class="bold text-sm">${esc(cls?cls.level+' '+cls.grade:cid)}</span>
          ${canUpgrade?'<span class="tag tag-g">✅ 達標可升級</span>':'<span class="tag" style="background:#f1f5f9;color:#94a3b8">未達標</span>'}
        </div>
        <div class="text-muted mb8" style="font-size:12px">
          課程完成率：${completionPct}%${threshold.completion>0?' (門檻 '+threshold.completion+'%)':' (無門檻)'} ・
          測驗正確率：${accuracyPct}%${threshold.accuracy>0?' (門檻 '+threshold.accuracy+'%)':' (無門檻)'}
        </div>
        <div class="flex gap8" style="flex-wrap:wrap">
          ${showUpgrade?`<button class="btn btn-sm ${canUpgrade?'btn-p':''}" data-dir="up" data-from="${esc(cid)}" data-to="${esc(nextCid)}">升級 → ${esc(nextCls?nextCls.level+' '+nextCls.grade:nextCid)}</button>`:'<span class="text-muted" style="font-size:12px">跨班異動請由主管處理；沒有下一班時不用調整。</span>'}
          ${showDemote?`<button class="btn btn-sm" style="color:#b45309;border-color:#d97706" data-dir="down" data-from="${esc(cid)}" data-to="${esc(prevCid)}">降級 ↓ ${esc(prevCls?prevCls.level+' '+prevCls.grade:prevCid)}</button>`:''}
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
        upgradeHTML+=`<div style="font-size:12px;padding:3px 0;color:var(--muted)">${typeLabel} ${esc(h.from)} → ${esc(h.to)} <span style="opacity:0.7">${esc(h.date)}</span>${resetBadge}</div>`;
      });
      upgradeHTML+=`</div>`;
    }
    upgradeDiv.innerHTML=upgradeHTML;
    upgradeDiv.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>(b.dataset.dir==='up'?upgradeStudent:demoteStudent)(u.id,b.dataset.from,b.dataset.to,b));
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
        return `<div style="display:inline-flex;align-items:center;gap:4px;background:var(--sl);color:var(--success);border:1px solid var(--success);border-radius:8px;padding:5px 10px;font-size:12px;font-weight:600">✓ ${esc(c.name)}</div>`;
      } else if(learned > 0){
        return `<div style="display:inline-flex;align-items:center;gap:4px;background:var(--wl);color:var(--warn);border:1px solid #fcd34d;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:500" title="${learned}/${ws.length}">◐ ${esc(c.name)} <span style="opacity:.7">${pct}%</span></div>`;
      } else {
        return `<div style="display:inline-flex;align-items:center;gap:4px;background:#f8fafc;color:#94a3b8;border:1px solid var(--border);border-radius:8px;padding:5px 10px;font-size:12px">○ ${esc(c.name)}</div>`;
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
  for(let i=chartDays-1;i>=0;i--) chartDates.push(dayShift(todayStr(),-i));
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
  for(let i=13;i>=0;i--){const ds=dayShift(todayStr(),-i);const dd=_getBestDp(dp,ds,stuClasses);if(dd?.quizDone&&dd?.mode==='battle'){battleDays++;totalGameOvers+=(dd.battleGameOvers||0);if((dd.battleGameOvers||0)===0)battleClearNoDeath++;}}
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
    const ds=dayShift(todayStr(),-i);
    const dpDay=_getBestDp(dp,ds,stuClasses);
    const label=i===0?'今':(+ds.slice(5,7))+'/'+(+ds.slice(8,10));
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
    for(const ds of dayRange(filterFrom,filterTo)){
      if(!_getBestDp(dp,ds,stuClasses)?.quizDone) incDays.push(ds);
    }
    if(incDays.length){
      incEl.innerHTML=`<div class="bold text-sm mb8" style="color:var(--warn)">⚠️ 未完成日期（${esc(filterFrom)} ～ ${esc(filterTo)}）</div>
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

  // 每個字現在在哪一格（1、2、4…天），畢業的另外算一欄
  const srIntervals=[1,2,4,7,15,30,60], srLevels=srIntervals.map(()=>0);
  let dueNowCount=0, gradCount=0;
  const todayDs=todayStr();
  Object.keys(sr).forEach(wid=>{
    const e=sr[wid]; if(!e) return;
    if(e.grad){ gradCount++; return; }
    srLevels[Math.max(0,Math.min(e.level||0,srIntervals.length-1))]++;
    if(e.nextDate&&e.nextDate<=todayDs) dueNowCount++;
  });
  const srCols=srIntervals.map((d,i)=>[d+' 天',srLevels[i],'var(--brand)']).filter((c,i)=>i<6||c[1]>0).concat([['🎓 畢業',gradCount,'var(--success)']]);
  const srEl=document.createElement('div');srEl.className='card mb12';
  srEl.innerHTML=`<div class="flex gap8 mb8" style="align-items:center;justify-content:space-between">
      <span class="bold text-sm">🧠 遺忘曲線進度</span>
      <span class="text-muted" style="font-size:12px">${Object.keys(sr).length-gradCount} 字複習中${gradCount?' · '+gradCount+' 字畢業':''}${dueNowCount>0?` · <span style="color:var(--warn);font-weight:600">${dueNowCount} 待複習</span>`:''}</span>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${srCols.map(([label,n,color])=>`<div style="flex:1;min-width:44px;background:var(--bg);border-radius:8px;padding:8px;text-align:center;border:1px solid var(--border)"><div class="text-muted" style="font-size:10px">${label}</div><div style="font-size:18px;font-weight:700;color:${color};margin-top:2px">${n}</div></div>`).join('')}</div>
    <div class="text-muted" style="font-size:11px;margin-top:8px">「幾天」是下一次複習隔多久，越右記得越牢。${currentPlan().intervals.at(-1)} 天那次答對就畢業，不再排進每日任務，之後偶爾抽查；答錯會回到 2 天。</div>`;
  detail.appendChild(srEl);
  // notebook section
  const nbWords=(u.notebook||[]).map(wid=>AW.find(w=>w.id===wid)).filter(Boolean);
  if(nbWords.length){
    const nbEl=document.createElement('div');nbEl.className='card mb12';
    nbEl.innerHTML=`<div class="bold text-sm mb8">📌 複習本（${nbWords.length} 個單字）</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">
        ${nbWords.map(w=>`<div style="background:var(--wl);color:var(--warn);border-radius:4px;padding:3px 8px;font-size:12px;font-weight:500">${esc(w.en)}</div>`).join('')}
      </div>`;
    detail.appendChild(nbEl);
  }

  const courseEl=document.createElement('div');courseEl.className='card';
  const cdId='cd-'+Math.random().toString(36).slice(2,8);
  let courseHTML=`<div class="flex gap8 mb8" style="align-items:center;cursor:pointer;justify-content:space-between" onclick="(function(el){var b=el.parentElement.querySelector('#${cdId}');b.style.display=b.style.display==='none'?'block':'none';el.querySelector('.cd-arrow').textContent=b.style.display==='none'?'▸':'▾';})(this)"><span class="bold text-sm">📚 課程單字詳情（逐字）</span><span class="cd-arrow text-muted">▸</span></div><div id="${cdId}" style="display:none">`;
  if(!stuAC.length){courseHTML+='<p class="text-muted text-sm">尚無課程</p>';}
  else{stuAC.forEach(c=>{const ws=stuAW.filter(w=>w.cid===c.id);const done=ws.filter(w=>known[w.id]).length;const pct=ws.length?Math.round(done/ws.length*100):0;const isComp=comp.includes?.(c.id)||false;courseHTML+=`<div style="padding:10px 0;border-bottom:1px solid var(--border)"><div class="flex gap8 mb8"><span class="bold text-sm">${esc(c.name)}</span><span class="tag ${isComp?'tag-g':'tag-a'}" style="font-size:11px">${isComp?'✓ 完成':'進行中'}</span><span class="text-muted" style="font-size:12px;margin-left:auto">${done}/${ws.length} (${pct}%)</span></div><div class="progress-bar mb8"><div class="progress-fill" style="width:${pct}%"></div></div><div style="display:flex;flex-wrap:wrap;gap:4px">${ws.map(w=>{const isKnown=!!known[w.id];const wqs=qs[w.id];const srLv=srOf(sr,w.id,stuClasses)?.level;let bg,color;if(!isKnown){bg='#f1f5f9';color='#94a3b8';}else if(srLv>=4){bg='var(--sl)';color='var(--success)';}else if(srLv>=2){bg='var(--brand-l)';color='var(--brand-d)';}else{bg='var(--wl)';color='var(--warn)';}const acc=wqs&&wqs.attempts?Math.round(wqs.correct/wqs.attempts*100)+'%':'';return`<div title="${esc(w.en)}${wqs?' (答題'+wqs.attempts+'次 正確'+wqs.correct+'次)':''}" style="background:${bg};color:${color};border-radius:4px;padding:3px 7px;font-size:11px;font-weight:500;cursor:default">${esc(w.en)}${acc?'<span style="opacity:0.7;font-size:10px"> '+acc+'</span>':''}</div>`;}).join('')}</div></div>`;});}
  courseHTML+='</div>';
  courseEl.innerHTML=courseHTML;detail.appendChild(courseEl);
}

// ── settings (admin) ──────────────────────────────────────────
let dailySettingsView=null;
const dailySettingsButtons=()=>document.querySelectorAll('[data-save-daily-settings]');
const extraDailySettingsInputs={
  startDate:'setting-start-date',
  quizCount:'setting-quiz-count',
  upgradeCompletion:'setting-upgrade-completion',
  upgradeAccuracy:'setting-upgrade-accuracy',
};
function readExtraDailySettingsInputs(){
  return Object.fromEntries(Object.entries(extraDailySettingsInputs).map(([key,id])=>[key,document.getElementById(id).value]));
}
const currentDailySettings=view=>dailySettingsView===view&&ADMIN_TAB==='settings'
  &&CURRENT_CLASS?.id===view.cid&&canEditDailySettings(view.owner,view.cid);
function showDailySettingsMessage(text,tone='muted'){
  const msg=document.getElementById('settings-msg');
  msg.textContent=text;msg.style.color='var(--'+tone+')';
}
function refreshSettingsDayInfo(){
  const dayIdx=Math.max(0,Math.floor((new Date(todayStr())-new Date(APP_SETTINGS.startDate||todayStr()))/86400000));
  const perDay=APP_SETTINGS.newWordsPerDay||20;
  const infoEl=document.getElementById('settings-day-info');
  if(infoEl)infoEl.textContent=`目前第 ${dayIdx+1} 天，今日為第 ${dayIdx*perDay+1}～${(dayIdx+1)*perDay} 個單字${CURRENT_CLASS?' ('+CURRENT_CLASS.level+' '+CURRENT_CLASS.grade+')':''}`;
}
window.loadSettings=async function(){
  const owner=CU,cid=CURRENT_CLASS?.id,view={owner,cid,ready:false,busy:false};
  dailySettingsView=view;
  dailySettingsButtons().forEach(b=>b.disabled=true);
  if(!canEditDailySettings(owner,cid)){showDailySettingsMessage('請先選擇你負責的班級。');return;}
  showDailySettingsMessage('正在讀取這個班的設定…');
  let s;
  try{s=await getOne('class_settings',cid)||{};}
  catch{if(currentDailySettings(view)) showDailySettingsMessage('無法讀取班級設定，請重新開啟每日任務。','danger');return;}
  if(!currentDailySettings(view)) return;
  const newMax=studyPlan({...s,newWordsPerDay:s.newWordsPerDay??20},CURRENT_CLASS?.level).newMax;
  document.getElementById('setting-new-per-day').value=newMax;
  document.getElementById('setting-plan-fields').innerHTML=planSettingsHTML('setting',s,CURRENT_CLASS?.level);
  view.newMax=String(newMax);
  document.getElementById('setting-start-date').value=s.startDate||todayStr();
  document.getElementById('setting-quiz-count').value=s.quizCount||0;
  document.getElementById('setting-upgrade-completion').value=s.upgradeCompletion||0;
  document.getElementById('setting-upgrade-accuracy').value=s.upgradeAccuracy||0;
  view.extraInputs=readExtraDailySettingsInputs();
  view.needsStartDate=!s.startDate;
  view.ready=true;
  dailySettingsButtons().forEach(b=>b.disabled=false);
  showDailySettingsMessage('');
  refreshSettingsDayInfo();
  renderTodayPlanPreview();renderManualWordPicker();
};
window.saveSettings=async function(){
  const view=dailySettingsView;
  if(!view?.ready||view.busy||!currentDailySettings(view)) return;
  const input=document.getElementById('setting-new-per-day'), perDay=input.valueAsNumber;
  if(!validDailyWordCount(perDay)){showDailySettingsMessage(dailyWordCountError,'danger');input.focus();return;}
  const extra=readExtraDailySettingsInputs();
  const settingsData={newWordsPerDay:perDay,dailyLimit:perDay,...readPlanSettings(document,'setting')};
  if(String(perDay)!==view.newMax) settingsData.planNewMax=perDay;   // 有改才變成這個班自己的新字上限
  for(const [key,value] of Object.entries(extra)){
    if(value===view.extraInputs[key] && !(key==='startDate'&&view.needsStartDate)) continue;
    settingsData[key]=key==='startDate'?(value||todayStr()):Number(value);
  }
  view.busy=true;
  dailySettingsButtons().forEach(b=>b.disabled=true);
  showDailySettingsMessage('正在儲存班級設定…');
  try {
    await setDoc(doc(db,C('class_settings'),view.cid),settingsData,{merge:true});
    if(!currentDailySettings(view)) return;
    Object.assign(APP_SETTINGS,settingsData);
    if(settingsData.planNewMax!=null) view.newMax=String(perDay);
    view.extraInputs=extra;view.needsStartDate=false;
    showDailySettingsMessage('已儲存。每日新單字 '+perDay+' 個，學生重新進站後套用；今天已背完的任務照原本那批字繼續。','success');
    refreshSettingsDayInfo();renderTodayPlanPreview();
  } catch {
    if(currentDailySettings(view)) showDailySettingsMessage('沒有儲存，請再試一次。','danger');
  } finally {
    view.busy=false;
    if(currentDailySettings(view)) dailySettingsButtons().forEach(b=>b.disabled=false);
  }
};
function renderTodayPlanPreview(){
  const el=document.getElementById('today-plan-preview');if(!el)return;
  const today=todayStr();const plan=APP_SETTINGS.todayPlan;
  const ids=plan?.wordIds?.length?plan.wordIds:computeNewWordsForDate(today);
  const words=ids.map(id=>AW.find(w=>w.id===id)).filter(Boolean);
  const isManual=!!(plan?.wordIds?.length);
  const perDay=APP_SETTINGS.newWordsPerDay||20;
  const isExcessive=isManual&&plan.wordIds.length>perDay*2;
  el.innerHTML=`<div class="flex gap8 mb8"><span class="bold text-sm">今日（${today}）新單字</span><span class="tag ${isManual?'tag-a':'tag-b'}">${isManual?'手動指定':'系統自動'}</span><span class="text-muted" style="font-size:12px;margin-left:auto">${words.length} 個</span></div>${isExcessive?`<div class="mb8" style="font-size:12px;background:var(--wl);border:1px solid #fcd34d;border-radius:8px;padding:10px 12px;color:#92400e">⚠️ 手動指定了 ${plan.wordIds.length} 個單字，遠超過每日 ${perDay} 個的設定。學生會一次面對大量單字。<button class="btn btn-sm mt8" style="width:100%" onclick="clearTodayPlan()">清除手動指定，恢復自動排程</button></div>`:''}<div style="display:flex;flex-wrap:wrap;gap:4px">${words.slice(0,80).map(w=>`<span style="background:var(--bg);border:1px solid var(--border);border-radius:4px;padding:2px 8px;font-size:12px">${esc(w.en)}</span>`).join('')}${words.length>80?`<span style="font-size:12px;color:var(--muted)">...等 ${words.length} 個</span>`:''}</div>`;
}
function renderManualWordPicker(){
  const el=document.getElementById('manual-word-picker');if(!el)return;
  const plan=APP_SETTINGS.todayPlan;const selected=new Set(plan?.wordIds||[]);el.innerHTML='';
  AC.forEach(c=>{const ws=AW.filter(w=>w.cid===c.id);if(!ws.length)return;
    const header=document.createElement('div');header.style.cssText='font-size:12px;font-weight:600;color:var(--muted);padding:4px 0 2px';header.textContent=c.name;el.appendChild(header);
    ws.forEach(w=>{const row=document.createElement('label');row.style.cssText='display:flex;align-items:center;gap:6px;padding:3px 0;font-size:13px;cursor:pointer';row.innerHTML=`<input type="checkbox" data-wid="${w.id}" ${selected.has(w.id)?'checked':''} style="accent-color:var(--brand)"/> ${esc(w.en)} <span style="color:var(--muted);font-size:11px">${esc(w.zh)}</span>`;el.appendChild(row);});
  });
}
window.diagnoseStudentLoad=async function(){
  const sid=(document.getElementById('diag-stu-id').value||'').trim();
  const out=document.getElementById('diag-result');
  if(!sid){out.innerHTML='<span style="color:var(--danger)">請輸入學生帳號</span>';return;}
  out.innerHTML='<div class="loading">診斷中...</div>';
  try{
    const owner=CU;
    if(await teacherUsesSummaries()){out.textContent='逐班隔離已啟用，請由主管執行完整進度診斷。';return;}
    const acct=await getOne('accounts',sid);
    if(CU!==owner) return;
    if(!isSuper() && (acct?.role!=='student' || !acct.classes?.some(c=>owner?.assignedClasses?.includes(c)))){
      out.textContent='這個學生不在你負責的班級。';return;
    }
    const user=await getOne('users',sid);
    if(CU!==owner) return;
    if(!user){out.innerHTML='<span style="color:var(--danger)">找不到此學生資料</span>';return;}
    const classes=(acct?.classes||[]).filter(c=>isSuper()||owner?.assignedClasses?.includes(c));
    const today=todayStr();
    const sr=user.sr||{};
    const known=user.known||{};
    // Per-class breakdown
    let html=`<div style="background:var(--bg);border-radius:8px;padding:10px 12px;line-height:1.8">`;
    html+=`<div class="bold">${esc(user.name||sid)}（${esc(classes.join(', ')||'無班級')}）</div>`;
    html+=`<div>已學單字：${Object.keys(known).length}　SR 複習項目：${Object.keys(sr).length}</div>`;
    // Count SR by due status; getDailyWords schedules every due/overdue review, oldest first
    const graceStr=dayShift(todayStr(),-7);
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
    html+=`<div style="margin-top:6px"><b style="color:${inGrace+oldBacklog>50?'var(--warn)':'var(--success)'}">待複習（到期＋逾期）：${inGrace+oldBacklog}</b>　未到期：${future}</div>`;
    html+=`<div style="margin-top:2px;font-size:12px;color:var(--muted)">其中逾期超過 7 天：${oldBacklog}　無日期：${noDate}。每日任務從最早到期的排起，每天最多到班級的複習上限。</div>`;
    // Show the date distribution of overdue items
    const sortedDates=Object.keys(dueDates).sort();
    if(sortedDates.length){
      html+=`<div style="margin-top:6px;font-size:12px;color:var(--muted)">到期日分布：${esc(sortedDates.slice(0,10).map(d=>`${d}(${dueDates[d]})`).join('、'))}${sortedDates.length>10?' …':''}</div>`;
    }
    // Check today's daily_plan for each class
    html+=`<div style="margin-top:8px;border-top:1px solid var(--border);padding-top:8px"><b>各班今日計畫：</b></div>`;
    for(const cid of classes){
      const planDoc=await getOne('daily_plan', cid+'_'+today);
      const settingsDoc=await getOne('class_settings', cid);
      const plan=studyPlan(settingsDoc||{},ALL_CLASSES.find(c=>c.id===cid)?.level);
      const startDate=settingsDoc?.startDate||'(未設)';
      html+=`<div style="font-size:12px;margin-top:4px">・${esc(cid)}：每日 ${plan.total} 字、新字 ${plan.newMin}～${plan.newMax}、抽查 ${plan.spots}、${plan.graduation==='strict'?'60':'30'} 天畢業、起始日 ${esc(startDate)}`;
      if(planDoc?.wordIds?.length) html+=`　<span style="color:var(--danger)">手動計畫 ${planDoc.wordIds.length} 字</span>`;
      else html+='　(自動排程)';
      html+='</div>';
    }
    html+=`</div>`;
    // Verdict
    let verdict='';
    if(inGrace>50){
      verdict=`<div style="margin-top:8px;color:var(--warn);font-weight:600">⚠️ 近 7 天有 ${inGrace} 個字待複習，超過合理量。確認「每日複習上限」已設為 20。</div>`;
    } else {
      verdict=`<div style="margin-top:8px;color:var(--success);font-weight:600">✓ 學生每天實際面對的複習量正常（受每日上限控制）。</div>`;
    }
    out.innerHTML=html+verdict;
  }catch(e){
    out.innerHTML='<span style="color:var(--danger)">診斷失敗：'+esc(e.message)+'</span>';
  }
};
window.saveTodayPlan=async function(){
  const checked=[...document.querySelectorAll('#manual-word-picker input[type=checkbox]:checked')];
  const ids=checked.map(c=>c.dataset.wid);if(!ids.length){uiAlert('請至少勾選一個單字');return;}
  const perDay=APP_SETTINGS.newWordsPerDay||20;
  if(ids.length>perDay*2 && !await uiConfirm(`你指定了 ${ids.length} 個單字，遠超過每日設定的 ${perDay} 個。\n學生今天會一次要學這麼多字，確定嗎？`))return;
  const today=todayStr();const cid=CURRENT_CLASS?.id||'global';
  await setOne('daily_plan',cid+'_'+today,{wordIds:ids,date:today,setBy:CU.id,setAt:Date.now()});
  APP_SETTINGS.todayPlan={wordIds:ids};
  const msg=document.getElementById('plan-msg');msg.style.color='var(--success)';msg.textContent='✓ 今日任務已指定！';
  setTimeout(()=>{msg.textContent='';renderTodayPlanPreview();},1500);
};
window.clearTodayPlan=async function(){
  if(!await uiConfirm('確定清除手動指定，恢復系統自動排程？'))return;
  const today=todayStr();const cid=CURRENT_CLASS?.id||'global';
  await delOne('daily_plan',cid+'_'+today);
  APP_SETTINGS.todayPlan=null;
  const msg=document.getElementById('plan-msg');msg.style.color='var(--success)';msg.textContent='✓ 已恢復自動排程';
  setTimeout(()=>{msg.textContent='';renderTodayPlanPreview();},1500);
};

