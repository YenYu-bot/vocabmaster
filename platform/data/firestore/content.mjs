// 教材和班級（正式資料層）：照 VocabMaster app.js 的打包教材讀法（bundleIndex、loadCourses、loadWordBundle）。
//   vm_bundles/_index   = { c: 課程版本, w: {課程id: 單字版本}, s: {被引用的課程id: [引用它的課程id…]} }  ← 每次先讀這一份（60 秒內不重讀）
//   vm_bundles/courses  = { ver, items: {課程id: 課程} }                ← 版本沒變不重讀
//   vm_bundles/w_{課程id} = { cid, ver, words: {單字id: 單字} }         ← 只讀要用的課程，版本沒變不重讀
// 學生只讀得到分派給自己班的單字包（或被自己班的課程單元引用的課程，_index.s），由 bhcs-system 的 Firestore 規則擋；
// 這裡另外先用 features/access.mjs 檢查一次，畫面才有清楚的原因（AccessError）。
import { clone, rethrow } from './base.mjs';
import { courseClasses, requireReadCourses, isAdmin, isStaff } from '../../features/access.mjs';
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
    k.idx = { c: d.c || 0, w: d.w || {}, s: d.s || {} }; k.idxAt = now();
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
  async function bundle(cid) {
    const idx = await index(), k = c.cache, ver = idx.w[cid] || 0;
    if (k.words[cid] && k.wordVer[cid] === ver) return k.words[cid];
    let words = {};
    if (ver) { const snap = await io.get(io.ref('vm_bundles', 'w_' + cid)).catch(e => rethrow(e, 'words of ' + cid)); words = snap.exists() ? snap.data().words || {} : {}; }
    k.words[cid] = words; k.wordVer[cid] = ver;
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
    // 這些課程看得到的字：家在這些課程，或被這些課程的單元引用（一個字一筆）。被引用的字要讀它家那門課程的單字包（_index.s 登記）。
    async getWords(courseIds) {
      const actor = need();
      const items = await courseItems(), ids = [...new Set(courseIds || [])];
      const list = ids.map(id => (items[id] ? asCourse(id, items[id]) : null));
      requireReadCourses(actor, list);
      const idx = await index(), want = new Set(ids);
      Object.entries(idx.s || {}).forEach(([home, refs]) => { if (Array.isArray(refs) && refs.some(r => want.has(r)) && items[home]) want.add(home); });
      const all = [];
      for (const cid of want) {
        const words = await bundle(cid);
        Object.entries(words).forEach(([id, w]) => all.push({ ...clone(w), id, cid: w.cid || cid }));
      }
      return wordsInCourses(list, all);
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
