import { examCourseLabel } from '../features/exam-record.mjs';
// 老師端：易錯字、考試紀錄、拼讀技能（只讀）。資料都從資料層的班級方法來；不是自己負責的班，資料層直接拒絕（AccessError）。
import { esc, toast } from '../core/dom.mjs';
import { tallyWrong, lastDays, examCsv, skillOverview, WRONG_SAMPLE_MIN, WRONG_TOP } from '../features/teacher-data.mjs';
import { lessonOf } from '../features/phonics-route.mjs';
import { examTime } from './me-records.mjs';
import { staffUI, staffPage, classChips, bindChips } from './staff.mjs';
import { memberIds } from '../features/course-words.mjs';

const refused = e => `<div class="notice warn" id="staff-denied" role="alert">${esc(e && e.message || '讀不到這個班的資料')}</div>`;
// 這個班的字（易錯字、考試錯字要對到英文）：只用這個班看得到的課程
const classCatalog = ctx => {
  const cid = ctx.state.classInfo.id, ids = memberIds(ctx.state.allCourses.filter(c => (c.classIds || []).includes(cid)), ctx.state.words);
  return new Map(ctx.state.words.filter(w => ids.has(w.id)).map(w => [w.id, { en: w.en, zh: w.zh || '' }]));
};

// ── 全班易錯字：今天／近 7 天，只算完成的每日任務、第一次作答的錯字 ──
async function wrongPage(ctx) {
  const { classInfo } = ctx.state, epoch = ctx.state.epoch, ui = staffUI(ctx), days = lastDays(ctx.today(), ui.wrongDays);
  let body;
  try {
    const progress = await ctx.adapter.listClassProgress(classInfo.id, days);
    if (ctx.state.epoch !== epoch) return;
    const t = tallyWrong(progress, days, classCatalog(ctx));
    body = `<p class="dim" id="wrong-sample">已記錄首次錯字的任務（含全對）<b>${t.evidence} 筆</b>／已收到的完成紀錄 ${t.complete} 筆（${t.participants} 名學生）。</p>
      ${t.unavailable ? `<p class="dim">有 ${t.unavailable} 次錯字對不到這班目前的教材，不列入排名。</p>` : ''}
      ${!t.complete ? '<p id="wrong-none">這段期間沒有收到完成紀錄。</p>' : !t.ranked ? `<p id="wrong-few">至少要有 ${WRONG_SAMPLE_MIN} 名學生提供錯字資料，才顯示單字排名（避免看得出是誰錯）。</p>`
        : t.rows.length ? `<ol class="list" id="wrong-list">${t.rows.slice(0, WRONG_TOP).map(r => `<li data-word="${esc(r.en)}"><b lang="en">${esc(r.en)}</b><span>${esc(r.zh)}</span><span class="spacer"></span><b>${r.n} 次</b></li>`).join('')}</ol>${t.rows.length > WRONG_TOP ? `<p class="dim">只列前 ${WRONG_TOP} 個。</p>` : ''}`
        : '<p id="wrong-zero">有錯字資料的任務裡，第一次作答都沒有答錯。</p>'}`;
  } catch (e) { if (ctx.state.epoch !== epoch) return; body = refused(e); }
  staffPage(ctx, 'staff-wrong', '全班易錯字', `${classChips(ctx)}<div class="card" id="staff-wrong" data-days="${ui.wrongDays}"><p class="dim">${esc(classInfo.name)}・${days[0]}${days.length > 1 ? ' 至 ' + days.at(-1) : ''}（台灣時間）</p>
    <div class="row" role="group" aria-label="統計日期">${[[1, '今天'], [7, '近 7 天']].map(([d, t]) => `<button class="btn small ${ui.wrongDays === d ? '' : 'ghost'}" type="button" data-wrong-days="${d}" aria-pressed="${ui.wrongDays === d}">${t}</button>`).join('')}</div>
    <p class="dim">只統計已完成的每日任務。每名學生同一天答錯同一個字算 1 次；訂正不重複計，也不是錯誤率。課程練習和考試的錯題在「考試紀錄」。</p>${body}</div>`);
  ctx.doc.querySelectorAll('[data-wrong-days]').forEach(b => b.onclick = () => { staffUI(ctx).wrongDays = +b.dataset.wrongDays; wrongPage(ctx); });
  bindChips(ctx, '#staff-wrong');
}

// ── 考試紀錄：老師只看自己負責的班；主管可以看全部班級 ──
async function examsPage(ctx, rest) {
  const { classInfo, staff } = ctx.state, epoch = ctx.state.epoch, all = rest[0] === 'all' && staff.isSuper;
  let body = '', recs = null, students = [];
  try {
    recs = await ctx.adapter.listClassExamRecords(all ? undefined : classInfo.id);
    students = (await Promise.all((all ? ctx.state.classes : [classInfo]).map(c => ctx.adapter.listClassStudents(c.id)))).flat();
  } catch (e) { if (ctx.state.epoch !== epoch) return; body = refused(e); recs = null; }
  if (ctx.state.epoch !== epoch) return;
  const names = new Map(students.map(s => [s.id, s.name])), courses = new Map(ctx.state.allCourses.map(c => [c.id, c.name]));
  const words = new Map(ctx.state.words.map(w => [w.id, w])), classes = new Map(ctx.state.classes.map(c => [c.id, c.name]));
  if (recs) body = recs.length ? `<div class="row"><button class="btn ghost small" type="button" id="exam-csv">下載 CSV（${recs.length} 筆）</button></div>
    <ul class="list" id="staff-exams">${recs.map(r => `<li data-exam="${esc(r.id)}" data-class="${esc(r.classId)}"><span class="dim">${esc(examTime(r.completedAt))}</span>${all ? `<span class="pill">${esc(classes.get(r.classId) || r.classId)}</span>` : ''}<b>${esc(names.get(r.studentId) || r.studentId)}</b>
      <span>${esc(examCourseLabel(r,id=>courses.get(id)))}・${esc(r.range)}</span><span class="spacer"></span><b>${r.correct} / ${r.total}</b>${r.wrongIds.length ? `<span class="dim" lang="en">錯：${r.wrongIds.map(id => esc(words.get(id)?.en || id)).join('、')}</span>` : '<span class="pill ok">全對</span>'}</li>`).join('')}</ul>`
    : '<p id="staff-exams-empty">這個班還沒有考試紀錄。</p>';
  staffPage(ctx, 'staff-exams', '考試紀錄', `${classChips(ctx, { all: staff.isSuper, allOn: all })}<div class="card" id="staff-exam-card" data-scope="${all ? 'all' : esc(classInfo.id)}">
    <p class="dim">${all ? '全部班級' : esc(classInfo.name)}。一場考試一筆，考完寫一次，不能改；不加分、不改複習排程。${staff.isSuper ? '主管看得到全部班級。' : '只看得到自己負責的班，別班的紀錄讀不到。'}</p>${body}</div>`);
  bindChips(ctx, '#staff-exams');
  const csv = ctx.doc.getElementById('exam-csv');
  if (csv) csv.onclick = () => {
    const text = examCsv(recs, { names, courses, words, classes, time: examTime }), U = ctx.win.URL;
    if (!U || !U.createObjectURL) { toast(ctx.doc, '這個瀏覽器不能下載檔案'); return; }
    const a = ctx.doc.createElement('a'); a.href = U.createObjectURL(new ctx.win.Blob([text], { type: 'text/csv' })); a.download = `考試紀錄_${all ? '全部' : classInfo.name}_${ctx.today()}.csv`;
    ctx.doc.body.append(a); a.click(); a.remove(); ctx.win.setTimeout(() => U.revokeObjectURL(a.href), 1000);
  };
}

// ── 拼讀技能（全班）：每一堂、每個技能有幾個人做完、第一次就答對的比例 ──
async function skillsPage(ctx) {
  const { classInfo } = ctx.state, epoch = ctx.state.epoch;
  let body;
  try {
    const rows = await ctx.adapter.listClassSkills(classInfo.id);
    if (ctx.state.epoch !== epoch) return;
    const ov = skillOverview(rows);
    body = ov.length ? `<ul class="list" id="staff-skills">${ov.map(l => `<li data-lesson="${l.n}"><b>第 ${l.n} 堂</b><span>${esc(lessonOf(l.n)?.title || '')}</span><span class="spacer"></span>
      ${l.skills.map(s => `<span class="pill ${s.done === rows.length && rows.length ? 'ok' : ''}" data-skill="${s.id}">${esc(s.name)} ${s.done} / ${rows.length} 人完成${s.firstN ? `・第一次就答對 ${s.firstOk} / ${s.firstN}` : ''}</span>`).join('')}</li>`).join('')}</ul>`
      : '<p id="staff-skills-empty">這個班還沒有人做過拼讀技能（只記計分的題目；字母音錄音還沒確認的站只能練習，不會出現在這裡）。</p>';
  } catch (e) { if (ctx.state.epoch !== epoch) return; body = refused(e); }
  staffPage(ctx, 'staff-skills', '拼讀技能（全班）', `${classChips(ctx)}<div class="card" id="staff-skill-card"><p class="dim">${esc(classInfo.name)}・學生在新平台自然拼讀第 ③ 步挑戰的紀錄。不加正式積分。</p>${body}
    <p class="dim" style="margin-top:8px">上課投影和老師過關紀錄仍在原本的百宏自然拼讀課程頁。</p></div>`);
  bindChips(ctx, '#staff-skills');
}

export const STAFF_PAGES = { wrong: wrongPage, exams: examsPage, skills: skillsPage };
