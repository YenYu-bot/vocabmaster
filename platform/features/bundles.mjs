// 教材打包（vm_bundles）：照 VocabMaster app.js 的打包格式，加上 platform-13 的借字投影 r_{課程}（和 bhcs-system 規則對齊）。純函式。
//   _index    = { c: 課程版本, w: {課程id: 單字版本}, r: {課程id: 借字版本}, s: {家的課程id: [引用它的課程id…]} }
//   courses   = { ver, items: {課程id: 課程（不含 id）} }
//   w_{課程}  = { cid, ver, words: {單字id: 單字（不含 id）} }       ← 家在這門課程的字
//   r_{課程}  = { cid: 這門課程, ver, words: {單字id: 單字（cid＝家）} } ← 這門課程的單元從別門課程借來的字（只有用到的那幾個）
// 規則：w_、r_ 都只照「這門課程分派給哪一班」放行讀取，所以乙班的單元借丙班課程的 1 個字，乙班只讀得到那 1 個字。
//   _index.s 只是登記（給工具知道改了家裡的字要重做哪些 r_），不放行任何讀取；只有主管能改。
import { borrowedWords, borrowRegistry } from './course-words.mjs';

const strip = ({ id, ...rest }) => rest;
// platform-14（docs/platform-data-contract.md §10.4.3）：r_ 記建的時候每個家的單字版本 src{家: _index.w[家]}；
//   家的版本比 src 新（或沒有 src、借的字的家不在 src 裡）＝過期，讀的人整份不用（不會拿到舊的中文、拼法）
export const borrowedBundle = (course, all, ver, homeVers = {}) => {
  const words = Object.fromEntries(Object.entries(borrowedWords(course, all)).map(([id, w]) => [id, { ...strip(w), cid: w.cid }]));
  const src = Object.fromEntries([...new Set(Object.values(words).map(w => w.cid))].sort().map(h => [h, homeVers[h] ?? ver]));
  return { cid: course.id, ver, src, words };
};
export function borrowedFresh(rdoc, idxW = {}) {
  if (!rdoc || !rdoc.src || typeof rdoc.src !== 'object') return false;
  const homes = new Set(Object.values(rdoc.words || {}).map(w => w.cid));
  for (const h of homes) if (!(h in rdoc.src)) return false;
  return Object.entries(rdoc.src).every(([h, v]) => Number.isFinite(v) && v > 0 && Number(idxW[h]) === v);
}

// 全部教材打包成 vm_bundles 的文件（匯入、Emulator 種子資料用）：{文件ID: 內容}
export function buildBundles({ courses, words, ver }) {
  const out = {}, idx = { c: ver, w: {}, r: {}, s: borrowRegistry(courses, words) };
  out.courses = { ver, items: Object.fromEntries(courses.map(c => [c.id, strip(c)])) };
  for (const c of courses) {
    const home = words.filter(w => w.cid === c.id);
    if (home.length) { out['w_' + c.id] = { cid: c.id, ver, words: Object.fromEntries(home.map(w => [w.id, strip(w)])) }; idx.w[c.id] = ver; }
    const r = borrowedBundle(c, words, ver, idx.w);
    if (Object.keys(r.words).length) { out['r_' + c.id] = r; idx.r[c.id] = ver; }
  }
  out._index = idx;
  return out;
}
