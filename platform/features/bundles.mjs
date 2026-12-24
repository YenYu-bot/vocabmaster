// 教材打包（vm_bundles）：照 VocabMaster app.js 的打包格式，加上 platform-13 的借字投影 r_{課程}（和 bhcs-system 規則對齊）。純函式。
//   _index    = { c: 課程版本, w: {課程id: 單字版本}, r: {課程id: 借字版本}, s: {家的課程id: [引用它的課程id…]} }
//   courses   = { ver, items: {課程id: 課程（不含 id）} }
//   w_{課程}  = { cid, ver, words: {單字id: 單字（不含 id）} }       ← 家在這門課程的字
//   r_{課程}  = { cid: 這門課程, ver, words: {單字id: 單字（cid＝家）} } ← 這門課程的單元從別門課程借來的字（只有用到的那幾個）
// 規則：w_、r_ 都只照「這門課程分派給哪一班」放行讀取，所以乙班的單元借丙班課程的 1 個字，乙班只讀得到那 1 個字。
//   _index.s 只是登記（給工具知道改了家裡的字要重做哪些 r_），不放行任何讀取；只有主管能改。
import { borrowedWords, borrowRegistry } from './course-words.mjs';

const strip = ({ id, ...rest }) => rest;
export const borrowedBundle = (course, all, ver) => ({ cid: course.id, ver, words: Object.fromEntries(Object.entries(borrowedWords(course, all)).map(([id, w]) => [id, { ...strip(w), cid: w.cid }])) });

// 全部教材打包成 vm_bundles 的文件（匯入、Emulator 種子資料用）：{文件ID: 內容}
export function buildBundles({ courses, words, ver }) {
  const out = {}, idx = { c: ver, w: {}, r: {}, s: borrowRegistry(courses, words) };
  out.courses = { ver, items: Object.fromEntries(courses.map(c => [c.id, strip(c)])) };
  for (const c of courses) {
    const home = words.filter(w => w.cid === c.id);
    if (home.length) { out['w_' + c.id] = { cid: c.id, ver, words: Object.fromEntries(home.map(w => [w.id, strip(w)])) }; idx.w[c.id] = ver; }
    const r = borrowedBundle(c, words, ver);
    if (Object.keys(r.words).length) { out['r_' + c.id] = r; idx.r[c.id] = ver; }
  }
  out._index = idx;
  return out;
}
