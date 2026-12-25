// 課程、單元和單字的對應（純函式）。一個字只有一筆紀錄、一個 ID；它的「家」是 word.cid（＋選填的 word.unit），
// 但一個字可以屬於好幾個單元：單元可以引用單字 ID（unit.groups＝[{rule, wordIds}]，多對多），例如百宏自然拼讀第 1 堂的 apple（家在第 9 堂）、
// 第 38 堂複習前幾段的字。沒有 groups 的單元照舊：家在這門課程、word.unit＝這個單元的字。
// 誰看得到一個字：分派給這一班的課程裡，有一個單元（或課程本身）有這個字。不是看 word.cid——家在沒分派的課程、但被分派的單元引用的字也看得到；
//   只在沒分派的課程裡的字看不到。今日任務、逾期複習、自由測驗、報表、課程完成都用這裡算，一個字不會因為在兩個單元就算兩次。

const groupIds = u => (Array.isArray(u?.groups) ? u.groups.flatMap(g => (Array.isArray(g.wordIds) ? g.wordIds : [])) : []);

// 這門課程的全部字（ID，照單元順序，不重複）：單元引用的字，再加上家在這門課程的字
export function courseWordIds(course, words) {
  if (!course) return [];
  const have = new Set(words.map(w => w.id)), out = [], seen = new Set();
  const add = id => { if (have.has(id) && !seen.has(id)) { seen.add(id); out.push(id); } };
  for (const u of course.units || []) {
    groupIds(u).forEach(add);
    words.forEach(w => { if (w.cid === course.id && w.unit === u.id) add(w.id); });
  }
  words.forEach(w => { if (w.cid === course.id) add(w.id); });
  return out;
}

// 課程 ID 清單裡（例如分派給這一班的課程）有的全部字：不重複
export function memberIds(courses, words) {
  const s = new Set();
  courses.forEach(c => courseWordIds(c, words).forEach(id => s.add(id)));
  return s;
}

// 資料層用：這些課程看得到的字（家在這些課程，或被這些課程的單元引用），一個字一筆
export function wordsInCourses(courses, all) {
  const ids = new Set(), byId = new Map(all.map(w => [w.id, w])), cids = new Set(courses.map(c => c.id));
  all.forEach(w => { if (cids.has(w.cid)) ids.add(w.id); });
  courses.forEach(c => (c.units || []).forEach(u => groupIds(u).forEach(id => { if (byId.has(id)) ids.add(id); })));
  return all.filter(w => ids.has(w.id));
}

// 給照「一個字一門課程」算的舊函式（modules/daily-task.js 的 orderedWordIds、planDailyWords）用：
//   每個字只放一次，放在這些課程裡第一個有它的那一門（cid 換成那一門，其他欄位不變），順序照課程、單元。原本的字物件不改。
export function placeWords(courses, words) {
  const byId = new Map(words.map(w => [w.id, w])), seen = new Set(), out = [];
  courses.forEach(c => courseWordIds(c, words).forEach(id => { if (!seen.has(id)) { seen.add(id); const w = byId.get(id); out.push(w.cid === c.id ? w : { ...w, cid: c.id }); } }));
  return out;
}

// 畫面用：這個字要顯示在哪一門課程（家在看得到的課程就是家，不然是第一門引用它的課程）
export function shownCourseId(courses, words, w) {
  if (!w) return null;
  if (courses.some(c => c.id === w.cid)) return w.cid;
  const c = courses.find(x => (x.units || []).some(u => groupIds(u).includes(w.id)));
  return c ? c.id : w.cid;
}

export const unitRefIds = groupIds;

// 借字（platform-13，和 bhcs-system 規則的 vm_bundles/r_{課程} 對齊）：這門課程的單元引用、但家在別門課程的字。
//   字的 ID、cid（家）都不變——只是多一份唯讀的投影給這門課程用。讀的人只拿得到自己課程用到的那幾個字，不是整份別班的單字包。
//   回傳 {單字ID: 單字}（照單元順序，不重複）。合成資料層的 getWords、正式資料層的發布（publishBorrowedWords）都用這一個。
export function borrowedWords(course, all) {
  const byId = new Map(all.map(w => [w.id, w])), out = {};
  for (const u of course?.units || []) for (const id of groupIds(u)) { const w = byId.get(id); if (w && w.cid !== course.id && !out[id]) out[id] = w; }
  return out;
}
// 誰引用誰（vm_bundles/_index.s：{家的課程: [引用它的課程…]}）：改了家裡的字，要重做哪些課程的借字
export function borrowRegistry(courses, all) {
  const s = {};
  for (const c of courses) for (const w of Object.values(borrowedWords(c, all))) { const list = (s[w.cid] ||= []); if (!list.includes(c.id)) list.push(c.id); }
  return s;
}
