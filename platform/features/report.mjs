// 老師端、主管端的報表（純函式）。CSV 的寫法和欄位照 VocabMaster app.js 的 exportGrades／buildGradeExport／buildAdminGradeExport：
//   gradeCsvLine：每格加雙引號，= + @ - 開頭的格子前面加 '（試算表不會當公式執行）。
//   每天兩欄「完成狀態」「答對率」；完成狀態照 adminGradeDay：已完成／已背完，待測驗／已有部分進度／舊紀錄未標班級／未收到本班紀錄。沒有答對率寫「未記錄」，不會印成 100%。
//   老師：學號、姓名、班級、積分、每天兩欄（老師只拿得到每日任務摘要，照 teacherUsesSummaries 那一版，多一欄積分）。
//   主管：學號、姓名、班級、班級代碼、帳號積分（跨班勿加總）、帳號已學單字（跨班勿加總）、每天兩欄、每門課程進度%（照 buildAdminGradeExport）。
// 檔案開頭加 BOM（\uFEFF），Excel 打開中文不會亂碼（照 saveGradeCsv）。

export function csvLine(row) {
  return row.map(v => { const t = String(v ?? ''); return '"' + (/^[=+@\-\t\r\n]/.test(t) ? "'" : '') + t.replace(/"/g, '""') + '"'; }).join(',');
}
export const csvText = rows => '\uFEFF' + rows.join('\n');

// d：listClassProgress 的每日摘要（studyDone、quizDone、finalPct、started）或主管拿到的整筆 daily_progress；legacy：舊資料沒有標班級的那一天
export function dayStatus(d, legacy = null) {
  if (d?.quizDone) { const a = d.finalPct; return ['已完成', Number.isFinite(a) && a >= 0 && a <= 100 ? a + '%' : '未記錄']; }
  if (d?.studyDone) return ['已背完，待測驗', ''];
  if (d?.started || d?.quizStarted || d?.doneIds?.length) return ['已有部分進度', ''];
  if (legacy?.quizDone || legacy?.studyDone || legacy?.quizStarted || legacy?.doneIds?.length) return ['舊紀錄未標班級', ''];
  return ['未收到本班紀錄', ''];
}

// 老師：rows＝listClassProgress(班, dates)
export function teacherCsv(rows, dates, classLabel) {
  const head = ['學號', '姓名', '班級', '積分', ...dates.flatMap(d => [d + ' 完成狀態', d + ' 答對率'])];
  const lines = rows.slice().sort((a, b) => a.id.localeCompare(b.id)).map(r => csvLine([r.id, r.name || '', classLabel, r.score ?? '未記錄', ...dates.flatMap(d => dayStatus(r.days[d]))]));
  return [csvLine(head), ...lines];
}

// 主管：rows＝listClassReport(班, dates)：{id,name,score,learned,courses:{課程ID:進度%或''},days:{日期:整筆},legacy:{日期:整筆}}
export function adminCsv(rows, dates, { classId, classLabel, courses }) {
  const head = ['學號', '姓名', '班級', '班級代碼', '帳號積分（跨班勿加總）', '帳號已學單字（跨班勿加總）', ...dates.flatMap(d => [d + ' 完成狀態', d + ' 答對率']), ...courses.map(c => c.name + ' 進度%')];
  const lines = rows.slice().sort((a, b) => a.id.localeCompare(b.id)).map(r => csvLine([r.id, r.name || '', classLabel, classId, r.score ?? '未記錄', r.learned ?? '未記錄',
    ...dates.flatMap(d => dayStatus(r.days[d], r.legacy?.[d])), ...courses.map(c => r.courses?.[c.id] ?? '')]));
  return [csvLine(head), ...lines];
}

// 每門課程學了幾 %（照 buildAdminGradeExport：課程裡 known 的字數 ÷ 課程字數）
export function courseProgress(known, words) {
  if (!words.length) return '';
  return Math.round(words.filter(w => known?.[w]).length / words.length * 100) + '%';
}
