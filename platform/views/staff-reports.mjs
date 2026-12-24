// 報表（#staff-reports）：照 VocabMaster 管理端「學生」的名單、學生詳情（showStudentDetail）和「匯出成績」（exportGrades）。
//   班級報表：每個學生的積分、近幾天每日任務的完成狀態和答對率；可以下載 CSV（欄位、寫法照 buildGradeExport，features/report.mjs），
//   同一份內容也直接列在畫面上（預覽、Claude 的檢視器不能下載檔案時也看得到）。
//   老師只拿得到每日任務摘要（照逐班隔離那一版）；主管另外有完整匯出：已學單字、每門課程進度%（照 buildAdminGradeExport）。
//   學生報表：每日任務近 14 天、這一班的積分紀錄、錯題紀錄和待訂正、考試紀錄、拼讀技能。老師只看得到自己負責的班。
import { esc, toast } from '../core/dom.mjs';
import { dayShift } from '../../modules/daily-task.js';
import { isAdmin } from '../features/access.mjs';
import { teacherCsv, adminCsv, csvText, dayStatus } from '../features/report.mjs';
import { lastDays } from '../features/teacher-data.mjs';
import { LESSONS, lessonSkills } from '../features/phonics-route.mjs';
import { skillSummary } from '../features/phonics-skills.mjs';
import { examTime } from './me-records.mjs';
import { staffPage, staffUI, classChips, bindChips } from './staff.mjs';

export const REPORT_DAYS = Object.freeze([7, 14, 31]);
const refused = e => `<div class="notice warn" id="report-denied" role="alert">${esc(e && e.message || '讀不到這個班的資料')}</div>`;

function download(ctx, rows, name) {
  const U = ctx.win.URL;
  if (!U || !U.createObjectURL) { toast(ctx.doc, '這個瀏覽器不能下載檔案，請用畫面上的表格'); return; }
  const a = ctx.doc.createElement('a'); a.href = U.createObjectURL(new ctx.win.Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' })); a.download = name;
  ctx.doc.body.append(a); a.click(); a.remove(); ctx.win.setTimeout(() => U.revokeObjectURL(a.href), 1000);
}
// CSV 也直接畫成表格（第一列是表頭）
const csvTable = (rows, id) => {
  const cells = r => (r.match(/"(?:[^"]|"")*"/g) || []).map(c => c.slice(1, -1).replace(/""/g, '"').replace(/^'(?=[=+@\-\t\r\n])/, ''));
  const [h, ...b] = rows.map(cells);
  return `<div class="table-wrap" style="overflow-x:auto"><table class="report" id="${id}"><thead><tr>${h.map(x => `<th scope="col">${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
};

export async function viewStaffReports(ctx, rest = []) {
  const { staff, classInfo } = ctx.state, epoch = ctx.state.epoch, ui = staffUI(ctx), admin = isAdmin(staff);
  ui.reportDays ||= 14;
  const dates = lastDays(ctx.today(), ui.reportDays);
  let body = '', rows = null;
  try {
    rows = await ctx.adapter.listClassProgress(classInfo.id, dates);
    if (ctx.state.epoch !== epoch) return;
    const tcsv = teacherCsv(rows, dates, classInfo.name);
    let full = '';
    if (admin) {
      const rep = await ctx.adapter.listClassReport(classInfo.id, dates), courses = ctx.state.allCourses.filter(c => (c.classIds || []).includes(classInfo.id));
      if (ctx.state.epoch !== epoch) return;
      ui.adminCsv = adminCsv(rep, dates, { classId: classInfo.id, classLabel: classInfo.name, courses });
      full = `<div class="card" id="report-admin"><h2>完整成績匯出（主管）</h2><p class="dim">照 VocabMaster 主管匯出：帳號積分、已學單字是整個帳號的（跨班勿加總）；每門課程進度%＝課程裡學過的字。</p>
        <div class="row"><button class="btn ghost small" type="button" id="report-admin-csv">下載 CSV（${rep.length} 人）</button></div>${csvTable(ui.adminCsv, 'report-admin-table')}</div>`;
    }
    ui.teacherCsv = tcsv;
    body = `<div class="card" id="report-class"><h2>${esc(classInfo.name)}・近 ${ui.reportDays} 天</h2>
      <div class="row" role="group" aria-label="天數">${REPORT_DAYS.map(d => `<button class="btn small ${d === ui.reportDays ? '' : 'ghost'}" type="button" data-rdays="${d}" aria-pressed="${d === ui.reportDays}">${d} 天</button>`).join('')}
       <button class="btn ghost small" type="button" id="report-csv">下載 CSV（${rows.length} 人）</button></div>
      <p class="dim">每天兩欄：完成狀態、答對率（照 VocabMaster 匯出成績）。未收到紀錄不代表學生沒有作答。CSV 用 Excel 打開，中文不會亂碼；=、+、-、@ 開頭的格子不會被當成公式。下載不了時，下面的表格就是同一份內容。</p>
      ${csvTable(tcsv, 'report-table')}</div>${full}
      <div class="card" id="report-students"><h2>學生報表</h2><div class="row">${rows.slice().sort((a, b) => a.id.localeCompare(b.id)).map(r => `<button class="btn small ${ui.reportStudent === r.id ? '' : 'ghost'}" type="button" data-rstudent="${esc(r.id)}">${esc(r.name)}</button>`).join('')}</div>
      <div id="report-student">${ui.reportStudent && rows.some(r => r.id === ui.reportStudent) ? await studentHtml(ctx, ui.reportStudent) : '<p class="dim">選一位學生看詳細紀錄。</p>'}</div></div>`;
  } catch (e) { if (ctx.state.epoch !== epoch) return; body = refused(e); rows = null; }
  if (ctx.state.epoch !== epoch) return;
  staffPage(ctx, 'staff-reports', '報表', `${classChips(ctx)}${body}`);
  bindChips(ctx, '#staff-reports');
  const { doc } = ctx;
  doc.querySelectorAll('[data-rdays]').forEach(b => b.onclick = () => { ui.reportDays = +b.dataset.rdays; viewStaffReports(ctx); });
  doc.querySelectorAll('[data-rstudent]').forEach(b => b.onclick = () => { ui.reportStudent = b.dataset.rstudent; viewStaffReports(ctx); });
  const c = doc.getElementById('report-csv'); if (c) c.onclick = () => download(ctx, ui.teacherCsv, `班級進度_${classInfo.id}_${ctx.today()}.csv`);
  const a = doc.getElementById('report-admin-csv'); if (a) a.onclick = () => download(ctx, ui.adminCsv, `成績匯出_${classInfo.id}_${ctx.today()}.csv`);
}

async function studentHtml(ctx, uid) {
  const { classInfo } = ctx.state, today = ctx.today(), dates = Array.from({ length: 14 }, (_, i) => dayShift(today, i - 13));
  const r = await ctx.adapter.studentReport(uid, classInfo.id, dates);
  const wmap = new Map(ctx.state.words.map(w => [w.id, w])), en = id => esc(wmap.get(id)?.en || '（這班已看不到的字）');
  const wrongDaily = dates.flatMap(d => (r.days[d]?.wrongWords || []).map(id => ({ d, id })));
  const pend = Object.entries(r.pending || {});
  const skillRows = LESSONS.filter(l => r.skills.lessons[String(l.n)]);
  return `<div id="rs-${esc(uid)}" data-report-student="${esc(uid)}"><h3>${esc(r.name)}（${esc(r.id)}）・正式積分 <span id="rs-score">${r.score}</span></h3>
    <h4>每日任務（近 14 天）</h4><ul class="list" id="rs-days">${dates.slice().reverse().map(d => { const [s, acc] = dayStatus(r.days[d]); return `<li><span class="dim">${d}</span><span>${esc(s)}</span><span class="spacer"></span><b>${esc(acc)}</b>${r.days[d]?.quizTotal ? `<span class="dim">第一次答對 ${r.days[d].quizCorrect} / ${r.days[d].quizTotal}</span>` : ''}</li>`; }).join('')}</ul>
    <h4>積分紀錄（這一班）</h4>${r.points.length ? `<ul class="list" id="rs-points">${r.points.map(p => `<li data-src="${p.src}"><span class="dim">${esc(p.day)}</span><b>${esc(p.name)}</b><span class="dim">${esc(p.note || '')}</span><span class="spacer"></span><b>+${p.pts}</b></li>`).join('')}</ul>` : '<p class="dim" id="rs-points-empty">沒有加分紀錄。</p>'}
    <p class="dim">今日任務照每天的完成紀錄算；逾期複習、自由測驗、文法只列新平台有逐筆紀錄的；以前的分數只在總分裡，不重算。</p>
    <h4>錯字</h4><p class="dim">每日任務第一次答錯：${wrongDaily.length ? `<span lang="en" id="rs-daily-wrong">${wrongDaily.map(x => `${en(x.id)}（${x.d.slice(5)}）`).join('、')}</span>` : '沒有'}</p>
    <p class="dim">課程練習、考試的錯題紀錄 ${r.mistakes.length} 筆${pend.length ? `；待訂正：<span lang="en" id="rs-pending">${pend.map(([id, p]) => `${en(id)}（${esc(p.from)}）`).join('、')}</span>` : '；沒有待訂正'}</p>
    <h4>考試紀錄</h4>${r.exams.length ? `<ul class="list" id="rs-exams">${r.exams.map(e => `<li><span class="dim">${esc(examTime(e.completedAt))}</span><span>${esc(e.range)}</span><span class="spacer"></span><b>${e.correct} / ${e.total}</b></li>`).join('')}</ul>` : '<p class="dim" id="rs-exams-empty">沒有考試紀錄。</p>'}
    <h4>拼讀技能</h4>${skillRows.length ? `<ul class="list" id="rs-skills">${skillRows.map(l => { const done = lessonSkills(l.n).filter(s => skillSummary(r.skills, l.n, s.id)?.done).length; return `<li><b>第 ${l.n} 堂</b><span>${esc(l.title)}</span><span class="spacer"></span><span class="pill">${done} / ${lessonSkills(l.n).length} 項</span></li>`; }).join('')}</ul>` : '<p class="dim">還沒做過拼讀技能。</p>'}</div>`;
}
