import {wordEditVersion} from '../../features/word-authoring.mjs';
// 教材和班級（正式資料層）：照 VocabMaster app.js 的打包教材讀法（bundleIndex、loadCourses、loadWordBundle），加上 platform-13 的借字投影。
//   vm_bundles/_index   = { c: 課程版本, w: {課程id: 單字版本}, r: {課程id: 借字版本}, s: {家: [引用它的課程…]} }  ← 每次先讀這一份（60 秒內不重讀）
//   vm_bundles/courses  = { ver, items: {課程id: 課程} }                ← 版本沒變不重讀
//   vm_bundles/w_{課程id} = { cid, ver, words: {單字id: 單字} }         ← 家在這門課程的字
//   vm_bundles/r_{課程id} = { cid, ver, words: {單字id: 單字（cid＝家）} } ← 這門課程的單元借來的字（features/bundles.mjs）
// 一門課程看得到的字＝w_{課程} ＋ r_{課程}。不再照 _index.s 去讀別門課程整份的 w_（bhcs-system 規則 12/24 起不放行，以前會整包外洩）。
// 學生只讀得到分派給自己班的課程的 w_、r_，由 bhcs-system 的 Firestore 規則擋；這裡另外先用 features/access.mjs 檢查一次，畫面才有清楚的原因（AccessError）。
import { authorOne, planWordImport } from '../../features/formal-word-authoring.mjs';
import { courseVersion } from './course-admin.mjs';
import { wordKey } from '../../../modules/vocab-import.js?v=81dec7316b';
import { clone, rethrow } from './base.mjs';
import { AccessError, courseClasses, requireReadCourses, isAdmin, isStaff } from '../../features/access.mjs';
import { borrowedWords } from '../../features/course-words.mjs';
import { borrowedFresh } from '../../features/bundles.mjs';
import { wordsInCourses } from '../../features/course-words.mjs';
import { PHONICS_DATA } from '../phonics-lessons.mjs';
import { ZH_SUPPLEMENT } from '../phonics/zh-supplement.mjs';

const INDEX_TTL = 60000;
const X = (en, zh) => ({ en, zh });
// 自然拼讀每一堂另外的內容（換字梯、新字遷移）是跟著程式走的靜態課程資料，和合成資料層用同一份來源（synthetic-seed.mjs PHONICS_LESSONS）
const PHONICS_LESSONS = Object.fromEntries(PHONICS_DATA.map(L => [L.n, {
  swap: (L.skills.swap || []).map(([en, zh]) => X(en, zh)),
  rescue: (L.skills.check || []).map(([en, zh]) => (zh ? X(en, zh) : ZH_SUPPLEMENT[en] ? { ...X(en, ZH_SUPPLEMENT[en]), zhBy: 'supplement' } : X(en, ''))),
}]));

export function contentMethods(c) {
  const { io, now } = c;
  const need = () => { if (!c.actor) throw Object.assign(new Error('還沒登入'), { code: 'unauthenticated' }); return c.actor; };
  // 每個查詢沿用起始的登入及快取物件，跨分頁換帳號時不能把舊資料寫進新快取。
  const current=(a,k)=>{if(c.actor!==a||c.cache!==k||!a||c.auth.currentUser?.uid!==a.uid)throw new AccessError('登入已切換',{reason:'session-changed'});};
  async function index() {
    const a=need(),k=c.cache;current(a,k);
    if (k.idx && now() - k.idxAt < INDEX_TTL) return k.idx;
    const snap = await io.get(io.ref('vm_bundles', '_index')).catch(e => rethrow(e, 'course index'));
    current(a,k);const d = snap.exists() ? snap.data() : {};
    k.idx = { c: d.c || 0, w: d.w || {}, r: d.r || {}, s: d.s || {} }; k.idxAt = now();
    return k.idx;
  }
  async function courseItems() {
    const a=need(),k=c.cache,idx=await index();current(a,k);
    if (k.courses && k.coursesVer === idx.c) return k.courses;
    let items = {};
    if (idx.c) { const snap = await io.get(io.ref('vm_bundles', 'courses')).catch(e => rethrow(e, 'course list')); items = snap.exists() ? snap.data().items || {} : {}; }
    current(a,k);k.courses = items; k.coursesVer = idx.c;
    return items;
  }
  // kind＝'w'（家在這門課程的字）或 'r'（這門課程借來的字）；版本沒變不重讀
  //   platform-14：r_ 過期（家的版本比 r_ 的 src 新）就整份不用，記在 c.cache.stale（staleBorrowed() 回報），不會拿到舊的中文、拼法
  async function bundle(cid, kind = 'w') {
    const a=need(),k=c.cache,idx=await index();current(a,k);const ver = idx[kind][cid] || 0, key = kind + '_' + cid;
    let doc = k.words[key] && k.wordVer[key] === ver ? k.words[key] : null;
    if (!doc) {
      doc = { words: {}, src: null };
      if (ver) { const snap = await io.get(io.ref('vm_bundles', key)).catch(e => rethrow(e, 'words of ' + key)); if (snap.exists()) doc = { words: snap.data().words || {}, src: snap.data().src || null }; }
      current(a,k);k.words[key] = doc; k.wordVer[key] = ver;
    }
    if (kind === 'r' && Object.keys(doc.words).length) {
      k.stale ||= new Set();
      if (!borrowedFresh(doc, idx.w)) { k.stale.add(cid); return {}; }
      k.stale.delete(cid);
    }
    return doc.words;
  }
  const asCourse = (id, x) => ({ ...clone(x), id, classIds: courseClasses(x).slice() });
  const mineCourse = (a, x) => isAdmin(a) || courseClasses(x).some(k => (a.assignedClasses || []).includes(k));
  // updateHomeWords／deleteHomeWords 共用：一個 transaction 讀 courses、_index、w_{家}、借它的每一份 r_，寫回去
  async function homeWordsTx(home, { patches = null, remove = null, authored = null, expectedWord = null }) {
    const a = need();
    if (!isStaff(a)) throw new AccessError('只有老師和主管能改教材', { reason: 'not-staff' });
    const out = await io.tx(async tx => {
      const cs = await tx.get(io.ref('vm_bundles', 'courses')), is = await tx.get(io.ref('vm_bundles', '_index'));
      const items = cs.exists() ? cs.data().items || {} : {}, idx = is.exists() ? is.data() : {};
      if (!items[home]) throw new AccessError('沒有這門課程', { code: 'not-found', reason: 'no-course' });
      if (!mineCourse(a, items[home])) throw new AccessError('這門課程不在你負責的班', { reason: 'not-your-course' });
      const ws = await tx.get(io.ref('vm_bundles', 'w_' + home)), words = ws.exists() ? ws.data().words || {} : {};
      if(expectedWord&&(wordEditVersion(words[expectedWord.id])!==expectedWord.version||!words[expectedWord.id]))throw new AccessError('單字已變更，請關閉並重新讀取',{code:'aborted',reason:'stale-word'});
      let authorResult=null, creates=new Set();
      if(authored){
        const course=asCourse(home,items[home]),existing=Object.entries(words).map(([id,w])=>({...w,id}));
        // This editor cannot add arbitrary words to a source-pinned lesson plan.
        const pinned=/^(ph[1-5]|fp-pilot)$/.test(home)||(course.units||[]).some(u=>u.lesson||u.roles&&Object.keys(u.roles).length);
        if(authored.kind==='import'){
          if(pinned)throw new AccessError('原始拼讀課程不可由一般匯入添加單字',{code:'failed-precondition',reason:'pinned-lesson'});
          authorResult=planWordImport(course,authored.rows,existing,authored.ids);
          patches=authorResult.patches;creates=new Set(authorResult.added);
          if(!creates.size)return {rebuilt:[],stale:[],authorResult:{added:[],duplicates:authorResult.duplicates}};
        }else{
          const id=authored.id,w=authored.word,old=words[id];
          if(w.id&&!old)throw new AccessError('家裡沒有這個字',{code:'not-found',reason:'no-word'});
          if(!w.id&&pinned)throw new AccessError('原始拼讀課程不可由一般編輯添加單字',{code:'failed-precondition',reason:'pinned-lesson'});
          if(!w.id&&old)throw new AccessError('單字ID重複',{code:'already-exists',reason:'word-exists'});
          const next=authorOne(course,w,old||null);
          if(existing.some(x=>x.id!==id&&wordKey(x.en)===wordKey(next.en))&&(!old||wordKey(old.en)!==wordKey(next.en)))throw new AccessError('課程已有這個英文，請編輯原字',{code:'invalid-argument',reason:'meaning-conflict'});
          patches={[id]:next};if(!old)creates.add(id);
          authorResult={word:{...next,id}};
        }
      }
      const ids = remove ? remove.slice() : Object.keys(patches || {});
      if([...creates].some(id=>words[id]))throw new AccessError('單字ID重複，請重試',{code:'already-exists',reason:'word-exists'});
      if (!ids.length || ids.some(id => !words[id]&&!creates.has(id))) throw new AccessError('家裡沒有這個字', { code: 'not-found', reason: 'no-word' });
      if (!authored&&patches && Object.values(patches).some(p => !p || typeof p !== 'object' || 'cid' in p || 'id' in p)) throw new AccessError('不能改字的 cid、id', { code: 'invalid-argument', reason: 'bad-patch' });
      const refs = ((idx.s || {})[home] || []).filter(r => r !== home && items[r]);
      const writable = refs.filter(r => mineCourse(a, items[r])), others = refs.filter(r => !writable.includes(r));
      // 刪字：別班的課程還在借它 → 老師不能刪（不然別班的單元、r_ 會留著不存在的字）
      if (remove && others.length) throw new AccessError('別班的課程還在用這個字（' + others.join('、') + '），請主管刪', { code: 'failed-precondition', reason: 'shared-in-use' });
      if(writable.length>10)throw new AccessError('借字課程過多，需由主管分批確認更新',{code:'failed-precondition',reason:'too-many-references'});
      const rdocs = Object.fromEntries(await Promise.all(writable.map(async r => [r, await tx.get(io.ref('vm_bundles', 'r_' + r))])));
      const ver = Math.max(now(), Number(ws.exists() ? ws.data().ver || 0 : 0) + 1, Number((idx.w || {})[home] || 0) + 1);
      const fsx = c.fs;
      const wPatch = Object.fromEntries(ids.map(id => [id, remove ? fsx.deleteField() : { ...words[id], ...patches[id] }]));
      // 來源版本代表整份來源。若舊投影早就過期，不能只更新本次修改的字便標為有效。
      // 先在 transaction 的來源快照套入修改，再依目前單元引用重建這個來源的所有借字。
      const nextHome = { ...words };
      for (const id of ids) {
        if (remove) delete nextHome[id];
        else nextHome[id] = { ...words[id], ...patches[id] };
      }
      const sourceWords = Object.entries(nextHome).map(([id, w]) => ({ ...w, id, cid: home }));
      if(c.actor!==a||c.auth.currentUser?.uid!==a.uid)throw new AccessError('帳號已切換',{code:'aborted',reason:'session-changed'});
      tx.set(io.ref('vm_bundles', 'w_' + home), { cid: home, ver, words: wPatch }, { merge: true });
      const idxPatch = { w: { [home]: ver } }, rebuilt = [], missing = [];
      for (const r of writable) {
        const snap = rdocs[r], d = snap.exists() ? snap.data() : null;
        // 不完整的投影必須完整發布，不能只建立這個來源就假裝已包含其他來源。
        if (!d) { missing.push(r); continue; }
        const nw = Object.fromEntries(Object.entries(d.words || {}).filter(([, w]) => w.cid !== home));
        for (const [id, w] of Object.entries(borrowedWords({ ...items[r], id: r }, sourceWords))) {
          const { id: _id, ...rest } = w;
          nw[id] = rest;
        }
        const src = { ...(d.src || {}) };
        if (Object.values(nw).some(w => w.cid === home)) src[home] = ver;
        else delete src[home];
        const rver = Math.max(ver, Number(d.ver || 0) + 1, Number((idx.r || {})[r] || 0) + 1);
        tx.set(io.ref('vm_bundles', 'r_' + r), { cid: r, ver: rver, src, words: nw });
        (idxPatch.r ||= {})[r] = rver; rebuilt.push(r);
      }
      // 刪字：每一門課程（家和借的）的單元也拿掉（老師寫 courses 要附 touched，最多 10 個）
      if (remove) {
        const touched = [home, ...writable].filter(x => { const u = JSON.stringify(items[x].units || []); return ids.some(id => u.includes('"' + id + '"')); });
        if (touched.length > 10) throw new AccessError('一次最多改 10 門課程的單元', { code: 'invalid-argument', reason: 'too-many' });
        if (touched.length) {
          const strip = u => ({ ...u, ...(u.groups ? { groups: u.groups.map(g => ({ ...g, wordIds: (g.wordIds || []).filter(id => !ids.includes(id)) })) } : {}),
            ...(u.roles ? { roles: Object.fromEntries(Object.entries(u.roles).filter(([id]) => !ids.includes(id))) } : {}) });
          const changed = Object.fromEntries(touched.map(x => [x, { ...items[x], units: (items[x].units || []).map(strip) }]));
          const cver=courseVersion(now,cs.exists()?cs.data():{},idx);
          tx.set(io.ref('vm_bundles', 'courses'), { ver:cver, items: changed, ...(isAdmin(a) ? {} : { touched }) }, { merge: true });
          idxPatch.c = cver;
        }
      }
      tx.set(io.ref('vm_bundles', '_index'), idxPatch, { merge: true });
      return { rebuilt, stale: [...new Set([...others, ...missing])].sort(),...(authorResult?{authorResult}: {}) };
    }).catch(e => rethrow(e, remove ? 'delete home words' : 'update home words'));
    c.cache.idx = null; c.cache.courses = null;
    return out;
  }
  return {
    _index: index, _courseItems: courseItems,
    async getClasses(ids) {
      need();
      const out = [];
      for (const id of [...new Set(ids || [])]) {
        const snap = await io.get(io.ref('vm_classes', id)).catch(e => rethrow(e, 'class ' + id));
        if (!snap.exists()) continue;
        const d = snap.data();
        out.push({ id, level: d.level || '', grade: d.grade || '', ...(d.displayName ? { displayName: d.displayName } : {}), name: d.name || [d.level, d.displayName || d.grade].filter(Boolean).join(' ') || id });
      }
      return out;
    },
    // 全部的班（老師端指派課程時要知道有哪些班）；登入的人都讀得到 vm_classes
    async allClassIds() {
      if (c.cache.classIds) return c.cache.classIds;
      const snap = await io.list(io.col('vm_classes'), 'vm_classes').catch(e => rethrow(e, 'class list'));
      c.cache.classIds = snap.docs.map(d => d.id);
      return c.cache.classIds;
    },
    async getCourses() {
      need();
      const items = await courseItems();
      return Object.entries(items).map(([id, x]) => asCourse(id, x));
    },
    // 這些課程看得到的字：家在這些課程（w_），或被這些課程的單元借來（r_；一個字一筆、ID 和家的 cid 不變）。
    async getWords(courseIds) {
      const actor = need(),k=c.cache;current(actor,k);
      const items = await courseItems(), ids = [...new Set(courseIds || [])];
      const list = ids.map(id => (items[id] ? asCourse(id, items[id]) : null));
      current(actor,k);requireReadCourses(actor, list);
      const all = new Map();
      for (const cid of ids) {
        for (const kind of ['w', 'r']) {
          current(actor,k);const words = await bundle(cid, kind);current(actor,k);
          Object.entries(words).forEach(([id, w]) => { if (!all.has(id)) all.set(id, { ...clone(w), id, cid: w.cid || cid }); });
        }
      }
      return wordsInCourses(list, [...all.values()]);
    },
    // 發布借字（匯入、改了單元引用、改了家裡的字以後）：重做這些課程的 vm_bundles/r_{課程}，同一個 transaction 把 _index.r[課程] 加版本。
    //   家裡的字從 _index.s 登記的課程找（主管另外會找全部單字包）；字的 ID、cid（家）不變。主管順便更新 _index.s（只有主管能改）。
    //   老師只能發布自己班的課程（規則：r_ 的 cid 要是自己班的課程）。舊版 VocabMaster 改單字時還不會重做 r_（見 docs/platform-data-contract.md「還沒做」）。
    async publishBorrowedWords(courseIds) {
      // platform-14：r_ 多記 src{家: 建的時候 _index.w[家]}（讀的人用來判斷過期）
      const a = need();
      if (!isStaff(a)) throw new AccessError('只有老師和主管能發布教材', { reason: 'not-staff' });
      const ids = [...new Set(courseIds || [])];
      const out = await io.tx(async tx => {
        const cs = await tx.get(io.ref('vm_bundles', 'courses')), is = await tx.get(io.ref('vm_bundles', '_index'));
        const items = cs.exists() ? cs.data().items || {} : {}, idx = is.exists() ? is.data() : {};
        const list = ids.map(id => (items[id] ? asCourse(id, items[id]) : null));
        if (list.some(x => !x)) throw new AccessError('沒有這門課程', { code: 'not-found', reason: 'no-course' });
        const homes = new Set(Object.entries(idx.s || {}).filter(([, refs]) => Array.isArray(refs) && refs.some(r => ids.includes(r))).map(([h]) => h));
        if (isAdmin(a)) Object.keys(idx.w || {}).forEach(h => homes.add(h));
        // platform-14：一起發布的課程也可能是別門課程的家（甲借乙、乙借甲），不從 homes 拿掉；自己家的字 borrowedWords 本來就不算借
        const all = [];
        for (const h of homes) {
          if (!(idx.w || {})[h]) continue;
          const snap = await tx.get(io.ref('vm_bundles', 'w_' + h));
          Object.entries(snap.exists() ? snap.data().words || {} : {}).forEach(([id, w]) => all.push({ ...clone(w), id, cid: w.cid || h }));
        }
        const ver = now(), r = {}, counts = {}, s = { ...(idx.s || {}) };
        for (const course of list) {
          const words = Object.fromEntries(Object.entries(borrowedWords(course, all)).map(([id, w]) => { const { id: _, ...rest } = w; return [id, rest]; }));
          const src = Object.fromEntries([...new Set(Object.values(words).map(w => w.cid))].sort().map(h => [h, (idx.w || {})[h] || 0]));
          tx.set(io.ref('vm_bundles', 'r_' + course.id), { cid: course.id, ver, src, words });
          r[course.id] = ver; counts[course.id] = Object.keys(words).length;
          Object.values(words).forEach(w => { const l = (s[w.cid] ||= []); if (!l.includes(course.id)) l.push(course.id); });
        }
        tx.set(io.ref('vm_bundles', '_index'), { r, ...(isAdmin(a) ? { s } : {}) }, { merge: true });
        return counts;
      }).catch(e => rethrow(e, 'publish borrowed words'));
      c.cache.idx = null;
      return out;
    },
    // 哪幾門課程的借字過期（家改過、r_ 還沒重做）：getWords 時整份不用
    staleBorrowed() { return [...(c.cache.stale || [])].sort(); },
    // platform-14：改家裡的字（正式資料層；主管，或家這門課程在自己班的老師）。同一個 transaction：寫 w_{家}（版本＋1、_index.w），
    //   重做 _index.s[家] 登記的借字課程裡這個人有權寫的 r_（換成新的字、src[家]＝新版本、_index.r 加版本）；別班的 r_ 不動 → 過期（回報 stale），
    //   那一班的老師或主管 publishBorrowedWords 才會恢復。patches＝{單字ID: 要改的欄位}（不能改 cid）。
    async saveWord(home, word, expectedVersion) {
      const id=word?.id||'w-'+globalThis.crypto.randomUUID().replace(/-/g,'').slice(0,24);
      const result=await homeWordsTx(home,{authored:{kind:'one',id,word},expectedWord:expectedVersion!==undefined?{id,version:expectedVersion}:null});
      return result.authorResult.word;
    },
    async importWords(home,rows) {
      if(!Array.isArray(rows)||!rows.length||rows.length>300)throw new AccessError('一次請匯入1～300筆',{code:'invalid-argument',reason:'bad-batch'});
      // Firestore 讀回來照 ID 排：ID 前面放時間和第幾個，才會是老師貼上的順序（教材順序）
      const at=now().toString(36).padStart(9,'0'),ids=rows.map((_,i)=>'w-'+at+i.toString(36).padStart(3,'0')+globalThis.crypto.randomUUID().replace(/-/g,'').slice(0,12));
      const result=await homeWordsTx(home,{authored:{kind:'import',ids,rows}});
      return {added:result.authorResult.added,duplicates:result.authorResult.duplicates};
    },
    async deleteWord(id,home,expectedVersion){
      if(!home)throw new AccessError('請由該單字所在的課程刪除',{code:'invalid-argument',reason:'no-course'});
      await homeWordsTx(home,{remove:[id],expectedWord:expectedVersion!==undefined?{id,version:expectedVersion}:null});return true;
    },
    async updateHomeWords(home, patches) { return homeWordsTx(home, { patches }); },
    // 刪家裡的字：同一個 transaction 從 w_{家}、每一門課程的單元（groups.wordIds、roles）、每一份借它的 r_ 拿掉。
    //   老師：借它的課程都要在自己班（否則 shared-in-use，請主管刪）；主管一次全部處理。
    async deleteHomeWords(home, ids) { return homeWordsTx(home, { remove: ids }); },
    async getPhonicsLessons() { return clone(PHONICS_LESSONS); },
    async getGrammarSets() {
      const a=need(),k=c.cache;current(a,k);
      const [sets, qs] = await Promise.all([io.list(io.col('vm_grammar_sets'), 'vm_grammar_sets'), io.list(io.col('vm_grammar_questions'), 'vm_grammar_questions')]).catch(e => rethrow(e, 'grammar'));
      current(a,k);const bySet = new Map();
      qs.docs.forEach(d => { const q = { ...d.data(), id: d.id }; if (!bySet.has(q.setId)) bySet.set(q.setId, []); bySet.get(q.setId).push(q); });
      return sets.docs.map(d => ({ ...clone(d.data()), id: d.id, questions: (bySet.get(d.id) || []).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)) }));
    },
    // 老師、主管能不能讀這門課程的字（畫面用；規則另外擋）
    canSeeCourse(course) { const a = c.actor; return isAdmin(a) || (isStaff(a) ? courseClasses(course).some(x => (a.assignedClasses || []).includes(x)) : courseClasses(course).some(x => (a?.classes || []).includes(x))); },
  };
}
