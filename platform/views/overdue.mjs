// 逾期複習（補複習，#today-overdue）：今天任務排不下的逾期字，想先做可以從這裡開始。照 VocabMaster startOverdueReview、taskFinish（kind='overdue'）：
//   一批最多「每日上限」個字（班級學習計畫的 total），最早逾期的先；流程和今日任務一樣是背誦 → 測驗 → 訂正（views/today-run.mjs，換 mode）。
//   不算每日進度（不寫 daily_progress、known）；積分＝測驗第一次答對每題 10 分，訂正不加分；這批字照作答重新排複習（nextSR）；答錯的字加入複習本。
//   這一批的字和 opId 開始時就固定，存在本機（帳號＋班級＋日期），重新整理接著做；完成走資料層 commitOverdueReview（features/points.mjs）：
//   同一個 opId 只加一次分；這批字已經被另一個分頁補過（不再是逾期）就整批不算。做完的結果重新整理也看得到，按「再補一批」才開新的一批。
import { esc } from '../core/dom.mjs';
import { overdueKey, sweepOldTasks } from '../data/store.mjs';
import { getSR } from '../data/adapter.mjs';
import * as R from '../features/today-task.mjs';
import { newOpId } from '../features/practice-log.mjs';
import { POINTS } from '../features/points.mjs';
import { createTaskRunner, materialDelta } from './today-run.mjs';
import { srLabel } from './today.mjs';
import { stepsHtml } from './home.mjs';

export const OVERDUE_RULE = `積分＝測驗第一次答對每題 ${POINTS.overdue} 分（照 VocabMaster 補複習），訂正不加分；不算今日任務的進度。這批字會照你的作答重新排複習，答錯的字加入複習本。`;

// 下一批要補的字：照班級學習計畫的每日上限（plan.total）
export const nextBatch = ctx => { const p = ctx.state.todayPlan, cap = p.plan.total; return cap > 0 ? p.overdue.slice(0, cap) : p.overdue.slice(); };

export function overdueMode(ctx) {
  return {
    name: '逾期複習', chip: '補複習', hash: '#today-overdue', nav: 'today', fixedBatch: true, again: true,
    key: () => overdueKey(ctx.state.account.id, ctx.state.classInfo.id, ctx.today()),
    sweep: () => sweepOldTasks(ctx.storage, ctx.state.account.id, ctx.today(), 'overdue'),
    words: () => [],
    isNew: () => false,
    done: () => !!ctx.state.todayPlan?.problem && !ctx.state.todayPlan?.dp?.quizDone,
    fresh() {
      const words = nextBatch(ctx);
      if (!words.length) return null;
      return { ...R.startStudy(words), batch: words.map(w => w.id), opId: newOpId('od') };
    },
    studyDone: null,
    async commit(st) {
      const { classInfo, account, todayPlan: p } = ctx.state;
      const delta = { opId: st.opId, classId: classInfo.id, today: st.runDay, ...materialDelta(st), wordIds: st.batch, st: { quiz: st.quiz, ans: st.ans, forgot: st.forgot || [] } };
      const r = await ctx.adapter.commitOverdueReview(account.id, delta);
      // reason＝done：這一次其實已經存好了（回應掉了、重新整理後再存）→ 照那一次的結果；stale：這批字別的分頁先補過了 → 這次不算
      return { r, mine: r.applied || r.reason === 'done', already: '這批字已經在另一個分頁補過了，這次不重複加分，也不再改排程' };
    },
    fixNote: '訂正不加分（排程照測驗第一次作答）。',
  };
}

export const createOverdueRunner = ctx => createTaskRunner(ctx, overdueMode(ctx));

export function viewOverdue(ctx) {
  const { classInfo, todayPlan: p, words, user } = ctx.state, run = ctx.overdueRun;
  if(p.problem && !p.dp?.quizDone){ctx.shell.show('<div class="card" id="overdue-blocked"><h1>補複習暫停</h1><p>'+esc(p.problem)+'</p><p>保留原進度，避免與尚未確認的今日任務重複。</p><a class="btn ghost" href="#today">回今日任務</a></div>','today');return;}
  const st = run.loadState();
  if(st?.stage==='blocked'){ctx.shell.show('<div class="card" id="material-blocked"><h1>補複習暫停</h1><p>教材已更新或不完整，原作答仍保留。請老師確認教材後，再重新整理。</p><a class="btn ghost" href="#today">回今日任務</a></div>','today');return;}
  const byId = new Map(words.map(w => [w.id, w])), next = nextBatch(ctx), today = ctx.today();
  if (st && st.stage === 'done') {
    const items = st.quiz.map((q, i) => ({ id: q[0], ok: !!st.ans[i]?.ok })), okN = items.filter(x => x.ok).length;
    const uniq = [...new Map(items.map(x => [x.id, x])).values()];
    ctx.shell.show(`<section class="hero" id="overdue-result"><div class="big" aria-hidden="true">⏳</div><h1>${st.skipped ? '這批字已經補過了' : '這批複習補完了'}</h1>
      <p class="dim">${esc(classInfo.name)}・${esc(today)}</p>
      ${st.skipped ? '<p class="notice warn" id="overdue-skipped">這批字在另一個分頁已經補過了，這次不重複加分，也不再改排程。</p>' : `
      <div class="grid g3" style="margin-top:10px"><div class="stat"><div class="k">第一次答對</div><div class="v" id="od-first">${okN} / ${items.length}</div></div>
       <div class="stat"><div class="k">這次積分</div><div class="v" id="od-gain">+${st.gain ?? okN * POINTS.overdue}</div></div><div class="stat"><div class="k">正式積分</div><div class="v" id="od-score">${user.score || 0}</div></div></div>
      <ul class="list" style="text-align:left;margin-top:12px" id="od-items">${uniq.map(it => { const w = byId.get(it.id); return `<li data-word="${esc(w?.en || it.id)}"><span class="w" lang="en">${esc(w?.en || it.id)}</span><span>${esc(w?.zh || '')}</span><span class="spacer"></span><span class="pill ${it.ok ? 'ok' : 'bad'}">${it.ok ? '第一次就對' : '答錯・已訂正'}</span><span class="pill">${esc(srLabel(getSR(user, classInfo.id, it.id), today))}</span></li>`; }).join('')}</ul>`}
      <p class="dim" id="od-rule" style="margin-top:8px">${OVERDUE_RULE}</p>
      <div class="row" style="margin-top:14px">${next.length ? `<button class="btn" type="button" id="od-again">再補一批（${next.length} 個字）</button>` : '<span class="dim" id="od-none-left">沒有待補複習的字了 👍</span>'}<a class="btn ghost" href="#today">回今日任務</a></div></section>`, 'today');
    const again = ctx.doc.getElementById('od-again');
    if (again) again.onclick = () => { run.clear(); run.resume(); };
    return;
  }
  const where = st ? R.whereText(st) : '';
  const list = st ? st.batch.map(id => byId.get(id)).filter(Boolean) : next;
  ctx.shell.show(`<div class="stack"><div class="card" id="overdue-card"><p class="dim">${esc(classInfo.name)}・還有 ${p.overdue.length} 個字逾期、今天排不下</p>
    <h1>逾期複習（補複習）</h1>${list.length ? `${stepsHtml(st?.stage === 'fix' ? 2 : st?.stage === 'quiz' ? 1 : 0)}
    <p>這一批 ${list.length} 個字（一次最多 ${p.plan.total} 個，最早逾期的先）：</p><p lang="en" id="od-words">${list.map(w => esc(w.en)).join('、')}</p>
    <p class="dim" id="od-rule">${OVERDUE_RULE}</p>
    ${where ? `<p class="notice" id="od-resume">上次做到${esc(where)}，會從這裡接著做。</p>` : ''}
    <button class="btn" id="od-go" type="button">${where ? '接著做' : '開始補複習'}</button>` : '<p id="od-empty">沒有待補複習的字了。逾期的字之後幾天也會依序排進今日任務。</p>'}
    <p style="margin-top:12px"><a class="btn ghost small" href="#today">回今日任務</a></p></div></div>`, 'today');
  const go = ctx.doc.getElementById('od-go');
  if (go) go.onclick = () => run.resume();
}
