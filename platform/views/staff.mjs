// 老師端（第 4 批）：老師、主管帳號登入後才看得到，和學生畫面分開（自己的導覽，沒有學生的入口）。
// 頁面：學生進度／每日任務（這一頁）、易錯字、考試紀錄、拼讀技能（staff-pages.mjs）、課程指派（staff-courses.mjs）。
// 老師只看得到、改得到自己負責的班；主管看全部。資料層每一次讀寫都檢查（features/access.mjs），畫面也只列自己的班；
// 但正式版真正的保證是 Firestore 規則（bhcs-system 另開 PR），不是這裡。
import { esc } from '../core/dom.mjs';
import { studyPlan } from '../../modules/daily-task.js';
import { BADGES, todayRows, todayCounts, lastDays } from '../features/teacher-data.mjs';
import { viewStaffCourseOrder } from './staff-course-order.mjs';
import { viewStaffClassSettings } from './staff-class-settings.mjs';
import { STAFF_PAGES } from './staff-pages.mjs';
import { viewStaffCourses } from './staff-courses.mjs';
import { viewStaffAccounts } from './staff-accounts.mjs';
import { viewStaffEdit } from './staff-edit.mjs';
import { viewStaffReports } from './staff-reports.mjs';
import { viewStaffAssign } from './staff-assign.mjs';
import { viewStaffPhonicsAssessment } from './staff-phonics-assessment.mjs';
import { viewStaffRewards } from './staff-rewards.mjs';

const BHCS_PHONICS = 'https://yenyu-bot.github.io/bhcs-phonics/';
export const staffUI = ctx => (ctx.staffUI ||= { filter: 'todo', wrongDays: 1 });

// 上方：選班（老師只有自己的班；主管全部）
export function classChips(ctx, { all = false, allOn = false } = {}) {
  const { classes, classInfo } = ctx.state;
  if (!classes.length) return '';
  return `<div class="row" id="staff-classes" role="group" aria-label="班級">${classes.map(c => `<button class="btn small ${!allOn && c.id === classInfo?.id ? '' : 'ghost'}" type="button" data-staff-class="${esc(c.id)}" aria-pressed="${!allOn && c.id === classInfo?.id}">${esc(c.name)}</button>`).join('')}
    ${all ? `<a class="btn small ${allOn ? '' : 'ghost'}" href="#staff-exams-all" aria-pressed="${allOn}" id="staff-all">全部班級</a>` : ''}</div>`;
}
export function bindChips(ctx, hash) {
  ctx.doc.querySelectorAll('[data-staff-class]').forEach(b => b.onclick = () => {
    if (b.dataset.staffClass === ctx.state.classInfo?.id && !/-all$/.test(ctx.win.location.hash)) return;
    ctx.win.history.replaceState(null, '', hash); ctx.switchStaffClass(b.dataset.staffClass);
  });
}
export function staffPage(ctx, nav, title, html) {
  const { staff } = ctx.state;
  ctx.shell.show(`<div class="stack" id="staff" data-page="${nav}"><div class="head-row"><h1>${title}</h1><span class="dim">${esc(staff.name)}・${staff.isSuper ? '主管（全部的班）' : '老師（只看自己負責的班）'}</span></div>
    ${html}</div>`, nav);
}
const noClass = ctx => staffPage(ctx, 'staff', '老師端', '<div class="card" id="staff-no-class"><h2>還沒有分派給你的班級</h2><p>請主管到「帳號」分派負責的班級。</p></div>');

export async function viewStaff(ctx, rest = []) {
  if (!ctx.state.classInfo) return noClass(ctx);
  if (rest[0] === 'assign' && (ctx.pilotFastPhonics||ctx.pilotSecondary||!ctx.synthetic)) return viewStaffAssign(ctx,rest.slice(1).join('-')||undefined);
  if (rest[0] === 'rewards' && (ctx.pilotFastPhonics||ctx.pilotSecondary||!ctx.synthetic)) return viewStaffRewards(ctx,rest.slice(1).join('-')||undefined);
  if (rest[0] === 'phonics' && rest[1] === 'assess' && ctx.synthetic && !ctx.pilotSecondary) return viewStaffPhonicsAssessment(ctx);
  if (rest[0] === 'order' && ctx.synthetic) return viewStaffCourseOrder(ctx);
  if (rest[0] === 'settings') return viewStaffClassSettings(ctx);
  if (rest[0] === 'courses') return viewStaffCourses(ctx);
  if (rest[0] === 'accounts') return viewStaffAccounts(ctx);
  if (rest[0] === 'edit') return viewStaffEdit(ctx, rest.slice(1));
  if (rest[0] === 'reports') return viewStaffReports(ctx, rest.slice(1));
  if (STAFF_PAGES[rest[0]]) return STAFF_PAGES[rest[0]](ctx, rest.slice(1));
  return viewProgress(ctx);
}

// ── 學生進度／每日任務：每個學生今天的狀態、近 7 天，照 VocabMaster 老師工作台 ──
async function viewProgress(ctx) {
  const { classInfo } = ctx.state, epoch = ctx.state.epoch, hash=ctx.win.location.hash, today = ctx.today(), days = lastDays(today, 7);
  const [progress, settings] = await Promise.all([ctx.adapter.listClassProgress(classInfo.id, days), ctx.adapter.getClassSettings(classInfo.id)]);
  if (ctx.state.epoch !== epoch||ctx.win.location.hash!==hash) return;
  const rows = todayRows(progress, today), n = todayCounts(rows), ui = staffUI(ctx), plan = studyPlan(settings, classInfo.level);
  const todo = rows.filter(r => r.status !== 'done'), done = rows.filter(r => r.status === 'done');
  const shown = ui.filter === 'all' ? rows : ui.filter === 'done' ? done : todo;
  const byId = new Map(progress.map(p => [p.id, p]));
  const strip = id => `<span class="week" aria-label="近 7 天">${days.map(d => { const x = byId.get(id).days[d]; return `<span class="${x?.quizDone ? 'ok' : x ? 'part' : ''}" title="${d.slice(5)}">${x?.quizDone ? '✓' : x ? '…' : '·'}</span>`; }).join('')}</span>`;
  const row = r => `<li data-student="${esc(r.id)}" data-status="${r.status}"><span class="avatar" aria-hidden="true">${esc([...r.name][0] || '')}</span><b>${esc(r.name)}</b>
    <span class="pill ${r.status === 'done' ? 'ok' : r.status === 'waiting' ? '' : 'warn'}">${BADGES[r.status]}</span>${r.status === 'done' && r.d.quizTotal ? `<span class="dim">第一次答對 ${r.d.quizCorrect} / ${r.d.quizTotal}（${r.d.finalPct}%）</span>` : ''}
    <span class="spacer"></span>${strip(r.id)}<span class="dim">積分 ${r.score ?? '未記錄'}</span></li>`;
  staffPage(ctx, 'staff', '學生進度・每日任務', `${classChips(ctx)}
    ${!ctx.synthetic?'<div class="card pilot-callout"><h2>班級課本任務</h2><p>按班級、課本與單元指派任務，查詢首答與訂正。</p><a class="btn" id="staff-assign-link" href="#staff-assign">指派任務</a><a class="btn ghost" id="staff-rewards-link" href="#staff-rewards">自主練習獎勵</a></div>':ctx.pilotSecondary?'<div class="card pilot-callout"><h2>國高中課本任務</h2><p>按班級、課本與單元指派任務，查詢學生首答與訂正。</p><a class="btn" id="staff-assign-link" href="#staff-assign">指派任務</a><a class="btn ghost" id="staff-rewards-link" href="#staff-rewards">自主練習獎勵</a></div>':ctx.pilotFastPhonics ? '<div class="card pilot-callout"><h2>Fast Phonics '+(ctx.pilotFull?'12 課':'Unit 1')+' 試跑</h2><p>指派今日或指定日期的學習任務，查看成果。</p><div class="row"><a class="btn" id="staff-assign-link" href="#staff-assign">指派任務</a><a class="btn ghost" id="staff-rewards-link" href="#staff-rewards">自主練習獎勵</a></div></div>' : ''}
    <div class="layout"><div class="stack">
     <div class="card" id="staff-today"><p class="dim">${esc(classInfo.name)}・${today}</p><h2>今天，哪些學生需要跟進？</h2>
      <div class="grid g4" id="staff-counts"><div class="stat"><div class="k">已收到完成紀錄</div><div class="v" data-count="done">${n.done}</div></div><div class="stat"><div class="k">已有部分進度</div><div class="v" data-count="doing">${n.doing}</div></div>
       <div class="stat"><div class="k">未收到紀錄</div><div class="v" data-count="waiting">${n.waiting}</div></div><div class="stat"><div class="k">全班</div><div class="v">${n.total}</div></div></div>
      <p class="dim" style="margin-top:8px">未收到紀錄不代表學生沒有作答。每日 ${plan.total} 字、新字最多 ${plan.newMax} 個。 <a href="#staff-settings" id="staff-settings-link" class="btn ghost small">調整班級學習計畫</a> ${ctx.synthetic?'<a href="#staff-order" id="staff-order-link" class="btn ghost small">本班課本順序</a>':''}</p></div>
     <div class="card"><div class="row" role="group" aria-label="篩選名單">${[['todo', '待追蹤', todo.length], ['done', '已完成', done.length], ['all', '全班', rows.length]].map(([k, t, c]) => `<button class="btn small ${ui.filter === k ? '' : 'ghost'}" type="button" data-filter="${k}" aria-pressed="${ui.filter === k}">${t} ${c}</button>`).join('')}</div>
      <ul class="list staff-roster" id="staff-roster">${shown.length ? shown.map(row).join('') : `<li class="dim">${ui.filter === 'done' ? '還沒有完成紀錄。' : rows.length ? '目前沒有待追蹤的學生 🎉' : '這班還沒有學生。'}</li>`}</ul>
      <p class="dim">近 7 天：✓ 完成、… 有部分進度、· 沒收到紀錄。只看得到這班的每日任務摘要，看不到學生的整份學習紀錄。</p></div></div>
    <aside class="panel" id="staff-aside"><h2>老師朗讀</h2><p class="dim">學生的裝置沒有英文語音時，學生在「工具」打開老師朗讀模式，老師在自己的手機或另一個分頁開老師朗讀畫面，照著唸。學生畫面不顯示要唸的字。</p>
      <p><a class="btn ghost small" href="#teacher" target="_blank" rel="noopener" id="staff-read">開老師朗讀畫面（另開分頁）</a></p><p class="dim">不要投影老師朗讀畫面。測試版只在同一台瀏覽器同步，跨裝置同步接正式資料層時再做。</p>
      <h2 style="margin-top:14px">自然拼讀上課</h2>${ctx.synthetic&&!ctx.pilotSecondary?'<p><a class="btn" id="ph-assess-link" href="#staff-phonics-assess">教師過關登記（試跑）</a></p>':''}<p class="dim" id="staff-phonics-note">原課老師投影、題目及舊過關紀錄仍在 <a href="${BHCS_PHONICS}" target="_blank" rel="noopener">百宏自然拼讀</a> 課程頁，舊紀錄未遷移。新登記與學生自己的拼讀技能分開。</p></aside></div>`);
  ctx.doc.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { staffUI(ctx).filter = b.dataset.filter; viewProgress(ctx); });
  bindChips(ctx, '#staff');
}
