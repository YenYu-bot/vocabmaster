// 國中、高中教材按學年分本（純函式）：VocabMaster 的課程用分派到的班級（例：國中-國一）決定屬於哪一年，不靠課名猜。
export const GRADES = Object.freeze(['國一', '國二', '國三', '高一', '高二', '高三']);
const gradeOfClass = c => { const s = typeof c === 'string' ? c : [c?.level, c?.grade].filter(Boolean).join('-'); return GRADES.find(g => s === g || s.split('-')[1] === g) || null; };
// courses：[{id,name,classIds|classId,sortOrder}]；classes：{班級ID:{level,grade}}（自訂班級用）
// 回傳 {books:{國一:[課程…],…}, unsorted:[分不出學年、或跨學年共用的課程（交給主管指定）]}
export function gradeBooks(courses, classes = {}) {
  const books = Object.fromEntries(GRADES.map(g => [g, []])), unsorted = [];
  for (const c of [...courses].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))) {
    const ids = Array.isArray(c.classIds) ? c.classIds : c.classId ? [c.classId] : [], gs = [...new Set(ids.map(i => gradeOfClass(classes[i] || i)))];
    if (gs.length === 1 && gs[0]) books[gs[0]].push(c); else if (gs.some(Boolean)) unsorted.push(c);
  }
  return { books, unsorted };
}
