// 教材和班級（正式資料層）：照 VocabMaster app.js 的打包教材讀法（bundleIndex、loadCourses、loadWordBundle），加上 platform-13 的借字投影。
//   vm_bundles/_index   = { c: 課程版本, w: {課程id: 單字版本}, r: {課程id: 借字版本}, s: {家: [引用它的課程…]} }  ← 每次先讀這一份（60 秒內不重讀）
//   vm_bundles/courses  = { ver, items: {課程id: 課程} }                ← 版本沒變不重讀
//   vm_bundles/w_{課程id} = { cid, ver, words: {單字id: 單字} }         ← 家在這門課程的字
//   vm_bundles/r_{課程id} = { cid, ver, words: {單字id: 單字（cid＝家）} } ← 這門課程的單元借來的字（features/bundles.mjs）
// 一門課程看得到的字＝w_{課程} ＋ r_{課程}。不再照 _index.s 去讀別門課程整份的 w_（bhcs-system 規則 12/24 起不放行，以前會整包外洩）。
// 學生只讀得到分派給自己班的課程的 w_、r_，由 bhcs-system 的 Firestore 規則擋；這裡另外先用 features/access.mjs 檢查一次，畫面才有清楚的原因（AccessError）。
import { clone, rethrow } from './base.mjs';
import { AccessError, courseClasses, requireReadCourses, isAdmin, isStaff } from '../../features/access.mjs';
import { borrowedWords } from '../../features/course-words.mjs';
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
  async function index() {
    const k = c.cache;
    if (k.idx && now() - k.idxAt < INDEX_TTL) return k.idx;
    const snap = await io.get(io.ref('vm_bundles', '_index')).catch(e => rethrow(e, 'course index'));
    const d = snap.exists() ? snap.data() : {};
    k.idx = { c: d.c || 0, w: d.w || {}, r: d.r || {}, s: d.s || {} }; k.idxAt = now();
    return k.idx;
  }
  async function courseItems() {
    const idx = await index(), k = c.cache;
    if (k.courses && k.coursesVer === idx.c) return k.courses;
    let items = {};
    if (idx.c) { const snap = await io.get(io.ref('vm_bundles', 'courses')).catch(e => rethrow(e, 'course list')); items = snap.exists() ? snap.data().items || {} : {}; }
    k.courses = items; k.coursesVer = idx.c;
    return items;
  }
  // kind＝'w'（家在這門課程的字）或 'r'（這門課程借來的字）；版本沒變不重讀
  async function bundle(cid, kind = 'w') {
    const idx = await index(), k = c.cache, ver = idx[kind][cid] || 0, key = kind + '_' + cid;
    if (k.words[key] && k.wordVer[key] === ver) return k.words[key];
    let words = {};
    if (ver) { const snap = await io.get(io.ref('vm_bundles', key)).catch(e => rethrow(e, 'words of ' + key)); words = snap.exists() ? snap.data().words || {} : {}; }
    k.words[key] = words; k.wordVer[key] = ver;
    return words;
  }
  const asCourse = (id, x) => ({ ...clone(x), id, classIds: courseClasses(x).slice() });
  return {
    _index: index, _courseItems: courseItems,
    async getClasses(ids) {
      need();
      const out = [];
      for (const id of [...new Set(ids || [])]) {
        const snap = await io.get(io.ref('vm_classes', id)).catch(e => rethrow(e, 'class ' + id));
        if (!snap.exists()) continue;
        const d = snap.data();
        out.push({ id, level: d.level || '', grade: d.grade || '', name: d.name || [d.level, d.grade].filter(Boolean).join(' ') || id });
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
    async getClassSettings(classId) {
      need();
      const snap = await io.get(io.ref('vm_class_settings', classId)).catch(e => rethrow(e, 'class settings'));
      return snap.exists() ? clone(snap.data()) : {};
    },
    async getCourses() {
      need();
      const items = await courseItems();
      return Object.entries(items).map(([id, x]) => asCourse(id, x));
    },
    // 這些課程看得到的字：家在這些課程（w_），或被這些課程的單元借來（r_；一個字一筆、ID 和家的 cid 不變）。
    async getWords(courseIds) {
      const actor = need();
      const items = await courseItems(), ids = [...new Set(courseIds || [])];
      const list = ids.map(id => (items[id] ? asCourse(id, items[id]) : null));
      requireReadCourses(actor, list);
      const all = new Map();
      for (const cid of ids) {
        for (const kind of ['w', 'r']) {
          const words = await bundle(cid, kind);
          Object.entries(words).forEach(([id, w]) => { if (!all.has(id)) all.set(id, { ...clone(w), id, cid: w.cid || cid }); });
        }
      }
      return wordsInCourses(list, [...all.values()]);
    },
    // 發布借字（匯入、改了單元引用、改了家裡的字以後）：重做這些課程的 vm_bundles/r_{課程}，同一個 transaction 把 _index.r[課程] 加版本。
    //   家裡的字從 _index.s 登記的課程找（主管另外會找全部單字包）；字的 ID、cid（家）不變。主管順便更新 _index.s（只有主管能改）。
    //   老師只能發布自己班的課程（規則：r_ 的 cid 要是自己班的課程）。舊版 VocabMaster 改單字時還不會重做 r_（見 docs/platform-data-contract.md「還沒做」）。
    async publishBorrowedWords(courseIds) {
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
        ids.forEach(h => homes.delete(h));
        const all = [];
        for (const h of homes) {
          if (!(idx.w || {})[h]) continue;
          const snap = await tx.get(io.ref('vm_bundles', 'w_' + h));
          Object.entries(snap.exists() ? snap.data().words || {} : {}).forEach(([id, w]) => all.push({ ...clone(w), id, cid: w.cid || h }));
        }
        const ver = now(), r = {}, counts = {}, s = { ...(idx.s || {}) };
        for (const course of list) {
          const words = Object.fromEntries(Object.entries(borrowedWords(course, all)).map(([id, w]) => { const { id: _, ...rest } = w; return [id, rest]; }));
          tx.set(io.ref('vm_bundles', 'r_' + course.id), { cid: course.id, ver, words });
          r[course.id] = ver; counts[course.id] = Object.keys(words).length;
          Object.values(words).forEach(w => { const l = (s[w.cid] ||= []); if (!l.includes(course.id)) l.push(course.id); });
        }
        tx.set(io.ref('vm_bundles', '_index'), { r, ...(isAdmin(a) ? { s } : {}) }, { merge: true });
        return counts;
      }).catch(e => rethrow(e, 'publish borrowed words'));
      c.cache.idx = null;
      return out;
    },
    async getPhonicsLessons() { return clone(PHONICS_LESSONS); },
    async getGrammarSets() {
      need();
      const [sets, qs] = await Promise.all([io.list(io.col('vm_grammar_sets'), 'vm_grammar_sets'), io.list(io.col('vm_grammar_questions'), 'vm_grammar_questions')]).catch(e => rethrow(e, 'grammar'));
      const bySet = new Map();
      qs.docs.forEach(d => { const q = { id: d.id, ...d.data() }; if (!bySet.has(q.setId)) bySet.set(q.setId, []); bySet.get(q.setId).push(q); });
      return sets.docs.map(d => ({ id: d.id, ...clone(d.data()), questions: (bySet.get(d.id) || []).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)) }));
    },
    // 老師、主管能不能讀這門課程的字（畫面用；規則另外擋）
    canSeeCourse(course) { const a = c.actor; return isAdmin(a) || (isStaff(a) ? courseClasses(course).some(x => (a.assignedClasses || []).includes(x)) : courseClasses(course).some(x => (a?.classes || []).includes(x))); },
  };
}
