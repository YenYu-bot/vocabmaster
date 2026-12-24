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

export async function viewStaffReports(ctx) {
  const { staff,classInfo,epoch }=ctx.state,ui=staffUI(ctx),admin=isAdmin(staff),hash=ctx.win.location.hash;
  const seq=ui.reportSeq=(ui.reportSeq||0)+1;
  const active=()=>ctx.state.epoch===epoch&&ctx.win.location.hash===hash&&ui.reportSeq===seq&&(ctx.synthetic||ctx.adapter.whoami()?.id===staff.id);
  ui.reportDays ||=14;
  const dates=lastDays(ctx.today(),ui.reportDays),filenameDate=ctx.today();
  const chips=classChips(ctx),draw=html=>{if(active()){staffPage(ctx,'staff-reports','報表',chips+html);bindChips(ctx,'#staff-reports');}};
  const controls=`<div class="row" role="group" aria-label="天數">${REPORT_DAYS.map(d=>`<button class="btn small ${d===ui.reportDays?'':'ghost'}" type="button" data-rdays="${d}" aria-pressed="${d===ui.reportDays}">${d} 天</button>`).join('')}</div>`;
  const bindDates=()=>ctx.doc.querySelectorAll('[data-rdays]').forEach(b=>b.onclick=()=>{if(active()){ui.reportDays=+b.dataset.rdays;viewStaffReports(ctx);}});
  draw(`<div class="card">${controls}<p role="status">正在讀取 ${esc(classInfo.name)} 班級進度…</p></div>`);bindDates();
  let rows;
  try{rows=await ctx.adapter.listClassProgress(classInfo.id,dates);}
  catch(e){if(active()){draw(`<div class="card">${controls}${refused(e)}<button class="btn" id="report-retry" type="button">重新讀取</button></div>`);bindDates();ctx.doc.getElementById('report-retry').onclick=()=>viewStaffReports(ctx);}return;}
  if(!active())return;
  const tcsv=teacherCsv(rows,dates,classInfo.name);
  const full=admin?`<div class="card" id="report-admin"><h2>完整成績匯出（主管）</h2><p class="dim">按需讀取本班學生的學習紀錄。帳號積分、已學單字是整個帳號的（跨班勿加總）；每門課程進度%＝課程裡學過的字。未記錄不代表零分。</p><button class="btn small" id="report-admin-generate" type="button">產生完整成績</button><div id="report-admin-out" aria-live="polite"></div></div>`:'';
  draw(`<div class="card" id="report-class"><h2>${esc(classInfo.name)}・近 ${ui.reportDays} 天</h2>
    ${controls}<button class="btn ghost small" type="button" id="report-csv">下載 CSV（${rows.length} 人）</button>
    <p class="dim">每天兩欄：完成狀態、答對率。未收到紀錄不代表學生沒有作答；未記錄積分不代表零分。積分為原有積分，不含另列的自主練習確認獎勵。CSV 與畫面使用同一次讀取結果。</p>
    ${csvTable(tcsv,'report-table')}</div>${full}
    <div class="card" id="report-students"><h2>學生報表</h2><div class="row">${rows.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(r=>`<button class="btn ghost small" type="button" data-rstudent="${esc(r.id)}">${esc(r.name)}</button>`).join('')}</div><div id="report-student"><p class="dim">選一位學生看詳細紀錄。</p></div></div>`);
  if(!active())return;
  bindDates();const {doc}=ctx;
  doc.getElementById('report-csv').onclick=()=>{if(active())download(ctx,tcsv,`班級進度_${classInfo.id}_${filenameDate}.csv`);};
  const gen=doc.getElementById('report-admin-generate'),out=doc.getElementById('report-admin-out');
  if(gen)gen.onclick=async()=>{
    if(!active()||gen.disabled)return;gen.disabled=true;out.textContent='正在讀取本班完整成績…';
    try{
      const rep=await ctx.adapter.listClassReport(classInfo.id,dates);if(!active())return;
      const courses=rep.reportCourses||ctx.state.allCourses.filter(c=>(c.classIds||[]).includes(classInfo.id));
      const acsv=adminCsv(rep,dates,{classId:classInfo.id,classLabel:classInfo.name,courses});
      out.innerHTML=`<div class="row"><button class="btn ghost small" type="button" id="report-admin-csv">下載 CSV（${rep.length} 人）</button></div>${csvTable(acsv,'report-admin-table')}`;
      doc.getElementById('report-admin-csv').onclick=()=>{if(active())download(ctx,acsv,`成績匯出_${classInfo.id}_${filenameDate}.csv`);};
    }catch(e){if(active())out.innerHTML=`<p class="notice warn" role="alert" id="report-full-error">${esc(e?.message||'完整成績讀取失敗')}，班級摘要仍可查看。</p>`;}
    finally{if(active())gen.disabled=false;}
  };
  let detailSeq=0;
  doc.querySelectorAll('[data-rstudent]').forEach(b=>b.onclick=async()=>{
    if(!active())return;
    const mine=++detailSeq,detail=doc.getElementById('report-student'),uid=b.dataset.rstudent;
    detail.textContent='正在讀取學生報表…';
    doc.querySelectorAll('[data-rstudent]').forEach(x=>{x.classList.toggle('ghost',x!==b);x.setAttribute('aria-pressed',String(x===b));});
    try{const html=await studentHtml(ctx,uid);if(active()&&mine===detailSeq)detail.innerHTML=html;}
    catch(e){if(active()&&mine===detailSeq)detail.innerHTML=refused(e);}
  });
}

async function studentHtml(ctx, uid) {
  const { classInfo } = ctx.state, today = ctx.today(), dates = Array.from({ length: 14 }, (_, i) => dayShift(today, i - 13));
  const r = await ctx.adapter.studentReport(uid, classInfo.id, dates);
  const wmap = new Map(ctx.state.words.map(w => [w.id, w])), en = id => esc(wmap.get(id)?.en || '（這班已看不到的字）');
  const wrongDaily = dates.flatMap(d => (r.days[d]?.wrongWords || []).map(id => ({ d, id })));
  const unknownWrong=dates.filter(d=>r.days[d]?.quizDone&&!Array.isArray(r.days[d]?.wrongWords)).length;
  const hasCompleted=dates.some(d=>r.days[d]?.quizDone);
  const pend = Object.entries(r.pending || {});
  const skillRows = LESSONS.filter(l => r.skills.lessons[String(l.n)]);
  return `<div id="rs-${esc(uid)}" data-report-student="${esc(uid)}"><h3>${esc(r.name)}（${esc(r.id)}）・正式積分 <span id="rs-score">${esc(r.score ?? '未記錄')}</span></h3>
    <h4>每日任務（近 14 天）</h4><ul class="list" id="rs-days">${dates.slice().reverse().map(d => { const [s, acc] = dayStatus(r.days[d],r.legacy?.[d]); return `<li><span class="dim">${d}</span><span>${esc(s)}</span><span class="spacer"></span><b>${esc(acc)}</b>${r.days[d]?.quizTotal ? `<span class="dim">第一次答對 ${r.days[d].quizCorrect} / ${r.days[d].quizTotal}</span>` : ''}</li>`; }).join('')}</ul>
    <h4>積分紀錄（這一班）</h4>${r.pointsNote ? `<p class="dim" id="rs-points-note">${esc(r.pointsNote)}</p>` : r.points.length ? `<ul class="list" id="rs-points">${r.points.map(p => `<li data-src="${p.src}"><span class="dim">${esc(p.day)}</span><b>${esc(p.name)}</b><span class="dim">${esc(p.note || '')}</span><span class="spacer"></span><b>+${p.pts}</b></li>`).join('')}</ul>` : '<p class="dim" id="rs-points-empty">沒有加分紀錄。</p>'}
    <p class="dim">今日任務照每天的完成紀錄算；逾期複習、自由測驗、文法只列新平台有逐筆紀錄的；以前的分數只在總分裡，不重算。</p>
    <h4>錯字</h4><p class="dim">每日任務第一次答錯：${wrongDaily.length ? `<span lang="en" id="rs-daily-wrong">${wrongDaily.map(x => `${en(x.id)}（${x.d.slice(5)}）`).join('、')}</span>` : unknownWrong?'未記錄':hasCompleted?'沒有':'未收到完成紀錄'}${unknownWrong&&wrongDaily.length?`（另有 ${unknownWrong} 天未記錄錯字）`:''}</p>
    <p class="dim">${r.practiceUnavailable?'課程練習錯題：未收到紀錄或暫時無法讀取。':`課程練習、考試的錯題紀錄 ${r.mistakes.length} 筆${pend.length ? `；待訂正：<span lang="en" id="rs-pending">${pend.map(([id, p]) => `${en(id)}（${esc(p.from)}）`).join('、')}</span>` : '；沒有待訂正'}`}</p>
    <h4>考試紀錄</h4>${r.exams.length ? `<ul class="list" id="rs-exams">${r.exams.map(e => `<li><span class="dim">${esc(examTime(e.completedAt))}</span><span>${esc(e.range)}</span><span class="spacer"></span><b>${e.correct} / ${e.total}</b></li>`).join('')}</ul>` : '<p class="dim" id="rs-exams-empty">沒有考試紀錄。</p>'}
    <h4>拼讀技能</h4>${r.skillsUnavailable ? '<p class="dim">拼讀技能：未收到紀錄或暫時無法讀取。</p>' : skillRows.length ? `<ul class="list" id="rs-skills">${skillRows.map(l => { const done = lessonSkills(l.n).filter(s => skillSummary(r.skills, l.n, s.id)?.done).length; return `<li><b>第 ${l.n} 堂</b><span>${esc(l.title)}</span><span class="spacer"></span><span class="pill">${done} / ${lessonSkills(l.n).length} 項</span></li>`; }).join('')}</ul>` : '<p class="dim">還沒做過拼讀技能。</p>'}</div>`;
}
