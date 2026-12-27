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
  // 共用教材（shared:true）只有主管能改內容、開給哪些班；老師自己的課程照舊
  s = swap(s, '    function vmTeacherCourseOk(b, a, mine) {\n', `    function vuShared(c) { return c != null && c.get('shared', false) == true; }
    function vmTeacherCourseOk(b, a, mine) { return !vuShared(b) && !vuShared(a) && vuTeacherCourseOk(b, a, mine); }
    function vuTeacherCourseOk(b, a, mine) {
`);
  return swap(s, '      allow create: if vmAttemptOk(id);', "      allow create: if vmAttemptOk(id) && (!request.resource.data.activityId.matches('^quiz-.*') || vuQuizEvidence());");
}
module.exports = { unifiedRules };
if (require.main === module) fs.writeFileSync(process.argv[2], unifiedRules());
