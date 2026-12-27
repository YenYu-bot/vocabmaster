// 三站整合：成績匯出。只把老師本來就看得到的資料排成表格；資料先由資料契約檢查過班級。
// 開頭是 = + - @ 的字，Excel 會當成公式，前面加一個 '（寫法照 VocabMaster 的 gradeCsvLine）
export const csvLine = row => row.map(v => { const t = String(v ?? ''); return '"' + (/^[=+@\-\t\r\n]/.test(t) ? "'" : '') + t.replace(/"/g, '""') + '"'; }).join(',');
export const toCsv = rows => '\uFEFF' + rows.map(csvLine).join('\r\n');
const ST = { notStarted: '未開始', inProgress: '進行中', needsCorrection: '待訂正', done: '完成', overdue: '逾期' }, rate = v => (v == null ? '未記錄' : v + '%');
const avg = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) + '%' : '未記錄');

// runs：[{id,date,extra,name}]；rows：{runId:[{studentId,status,firstTryRate,late,wrongIds,corrected}]}；word(id)→英文
export function detailRows({ className, students, runs, rows, word }) {
  const nm = Object.fromEntries(students.map(s => [s.id, s.name])), out = [['班級', '日期', '學生', '帳號', '種類', '教材', '狀態', '第一次就答對', '補做', '錯的字', '還沒訂正的字']];
  for (const r of [...runs].sort((a, b) => a.date.localeCompare(b.date) || a.extra - b.extra)) for (const p of rows[r.id] || []) { if (!nm[p.studentId]) continue; const bad = p.wrongIds || [], left = bad.filter(w => !(p.corrected || []).includes(w));
    out.push([className, r.date, nm[p.studentId], p.studentId, r.extra ? '額外練習' : '主教材', r.name, ST[p.status] || p.status, rate(p.firstTryRate), p.late ? '是' : '', bad.map(word).join('、'), left.map(word).join('、')]); }
  return out;
}
// review：{學號:{going,grad,stuck}}；points：{學號:已確認點數}；grammar：[{studentId,first,last,...}]
export function summaryRows({ className, students, runs, rows, review, points, grammar, word, from, to }) {
  const out = [['班級', '學生', '帳號', '任務期間', '派給他的任務', '完成', '還沒完成', '第一次就答對（平均）', '單字複習中', '單字畢業', '一直學不會的字', '點數（全部）', '文法做過幾組（全部）', '文法第一次答對（平均）', '文法最近一次答對（平均）']];
  for (const s of students) { const P = runs.flatMap(r => (rows[r.id] || []).filter(p => p.studentId === s.id)), done = P.filter(p => p.status === 'done').length, v = review[s.id] || { going: 0, grad: 0, stuck: [] }, G = grammar.filter(g => g.studentId === s.id), pc = k => avg(G.map(g => g[k].ok / g[k].n * 100));
    out.push([className, s.name, s.id, `${from}～${to}`, P.length, done, P.length - done, avg(P.map(p => p.firstTryRate).filter(x => x != null)), v.going, v.grad, v.stuck.map(word).join('、'), points[s.id] || 0, G.length, G.length ? pc('first') : '', G.length ? pc('last') : '']); }
  return out;
}
