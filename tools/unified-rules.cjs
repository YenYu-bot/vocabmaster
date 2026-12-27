// 把三站整合新增的規則草稿（platform/unified/rules/unified.rules）併進 bhcs-system 規則的複本，只給本機模擬器和測試用。
//   node tools/unified-rules.cjs <輸出檔>    正式規則不會被這裡改到；要上線時由主管審過，再放進 bhcs-system。
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
function unifiedRules() {
  const swap = (s, a, b) => { if (s.split(a).length !== 2) throw Error('規則複本裡找不到唯一的位置：' + a); return s.replace(a, () => b); };
  let s = fs.readFileSync(path.join(root, 'test/fixtures/bhcs-firestore.rules'), 'utf8').replace(/\r\n/g, '\n');
  const add = fs.readFileSync(path.join(root, 'platform/unified/rules/unified.rules'), 'utf8').replace(/\r\n/g, '\n');
  s = swap(s, '    match /vm_notifications/{id} {', add + '    match /vm_notifications/{id} {');
  // 任務的活動檢查：條件完全一樣，換成比較省的寫法。原本的寫法在 4、5 個活動時會超過 Firestore 一次 1000 個運算式的上限，老師派不出任務
  s = swap(s, /    function vmActivityOk\(a, i\) \{[\s\S]*?\n    \}\n/.exec(s)[0], `    function vmActivityOk(a, i) {
      let x = a[i];
      return x.size() == 2 && x.count is int && (x.id + ':' + string(x.count)).matches('^[A-Za-z0-9-]{1,32}:([1-9]|[1-4][0-9]|50)$');
    }
    function vmActivitiesOk(a) {
      let n = a.size();
      return n >= 1 && n <= 10 && ${Array.from({ length: 10 }, (_, i) => (i ? `(n < ${i + 1} || (` : '') + `vmActivityOk(a, ${i})`).join(' && ')}${'))'.repeat(9)};
    }
`);
  s = swap(s, /v\.activities\.size\(\) >= 1 && v\.activities\.size\(\) <= 10\n[\s\S]*?vmActivityOk\(v\.activities, 9\)/.exec(s)[0], 'vmActivitiesOk(v.activities)');
  // 共用教材只有主管能改內容、開給哪些班；老師自己的課程照舊。共用教材的代號是大寫字母開頭、最多 16 字（和 vm_lesson_packs 一樣），
  // 老師的課程是小寫 c 開頭（更早的是 20 字的亂數）。整份 touched 一次比對：逐門課比對時，老師一次改很多門會超過 1000 個運算式的上限
  s = swap(s, '      return t is list && t.size() <= 10\n        && request.resource.data.diff(old)', `      return t is list && t.size() <= 10 && !t.join('/').matches('(.*/)?[A-Z][A-Za-z0-9]{0,15}(/.*)?')
        && request.resource.data.diff(old)`);
  // 新增、刪除、修改三種情形分開算（條件和原本一樣，多了「不能自己標成共用」），一次改 10 門也不會超過上限
  s = swap(s, /    function vmTeacherCourseOk\(b, a, mine\) \{[\s\S]*?\n    \}\n/.exec(s)[0], `    function vmTeacherCourseOk(b, a, mine) {
      return b == null ? (a != null && !('shared' in a) && vuOnlyMine(vmCourseClasses(a), mine))
        : a == null ? vuOnlyMine(vmCourseClasses(b), mine)
        : !('shared' in a) && vuKeepOthers(vmCourseClasses(b).toSet(), vmCourseClasses(a).toSet(), mine);
    }
    function vuOnlyMine(c, mine) { return c.size() > 0 && mine.hasAll(c); }
    function vuKeepOthers(bc, ac, mine) { return mine.hasAny(bc) && ac.difference(mine) == bc.difference(mine); }
`);
  s = swap(s, /        && vmTouchedOk\(t, 0, before, after, mine\)[\s\S]*?vmTouchedOk\(t, 9, before, after, mine\);/.exec(s)[0],
    `        && ${Array.from({ length: 10 }, (_, i) => `(t.size() <= ${i} || (vmTeacherCourseOk(before.get(t[${i}], null), after.get(t[${i}], null), mine)`).join(' && ')}${'))'.repeat(10)};`);
  s = swap(s, /    function vmTouchedOk\(t, i, before, after, mine\) \{[\s\S]*?\n    \}\n/.exec(s)[0], '');
  return swap(s, '      allow create: if vmAttemptOk(id);', "      allow create: if vmAttemptOk(id) && (!request.resource.data.activityId.matches('^quiz-.*') || vuQuizEvidence());");
}
module.exports = { unifiedRules };
if (require.main === module) fs.writeFileSync(process.argv[2], unifiedRules());
