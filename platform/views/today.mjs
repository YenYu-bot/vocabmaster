// 今日任務的總覽頁與結果頁。實際作答在 today-run.mjs。
import { esc } from '../core/dom.mjs';
import { dayShift } from '../../modules/daily-task.js';
import { getSR } from '../data/adapter.mjs';
import { whereText } from '../features/today-task.mjs';
import { stepsHtml } from './home.mjs';
import { viewOverdue, nextBatch } from './overdue.mjs';

const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

export function srLabel(entry, today) {
  if (!entry) return '不在複習排程';
  if (entry.grad) return '畢業（之後抽查）';
  const d = entry.nextDate ? daysBetween(today, entry.nextDate) : null;
  return d == null ? '已排複習' : d <= 0 ? '今天複習' : `隔 ${d} 天複習`;
}

const stageIndex = (st, dp) => (dp?.quizDone ? 3 : st?.stage === 'fix' || st?.stage === 'saving' ? 2 : st?.stage === 'quiz' || dp?.studyDone ? 1 : 0);

export function viewToday(ctx, rest = []) {
  if (rest[0] === 'overdue') return viewOverdue(ctx);
  const { todayPlan: p, classInfo } = ctx.state;
  if (p.dp?.quizDone) return viewResult(ctx);
  if (p.problem) { ctx.shell.show('<div class="card" id="today-blocked"><h1>今日任務暫停</h1><p>'+esc(p.problem)+'</p><p>原有紀錄不會清除或扣分。</p><a class="btn ghost" href="#home">回首頁</a></div>', 'today'); return; }
  const st = ctx.runner.loadState();
  if(st?.stage==='blocked'){ctx.shell.show('<div class="card" id="material-blocked"><h1>今日任務暫停</h1><p>教材已更新或不完整，原作答仍保留。請老師確認教材後，再重新整理。</p><a class="btn ghost" href="#home">回首頁</a></div>','today');return;}
  const list=st?.batch?.length?st.batch.map(id=>ctx.state.words.find(w=>w.id===id)).filter(Boolean):p.words;
  const nw = list.filter(w => p.newIds.has(w.id)), rw = list.filter(w => !p.newIds.has(w.id));
  const where = st ? whereText(st) : p.dp?.studyDone ? '背誦（已背完，接著測驗）' : '';
  const none = !list.length;
  ctx.shell.show(`<div class="stack"><div class="card" id="today-card"><p class="dim">${esc(classInfo.name)}・今天 ${list.length} 字（每日上限 ${p.plan.total}）</p>
    <h1>今日任務</h1>${stepsHtml(stageIndex(st, p.dp))}
    ${none ? '<p id="today-none">今天沒有新的單字，也沒有到期的複習。</p>' : `
    <div class="grid g2"><div><h3>新字 ${nw.length}</h3><p lang="en">${nw.map(w => esc(w.en)).join('、') || '—'}</p></div><div><h3>複習 ${rw.length}</h3><p lang="en">${rw.map(w => esc(w.en)).join('、') || '—'}</p></div></div>
    <p class="dim">積分＝測驗第一次答對題數 × 10。訂正不加分。新字考選意思；複習字輪流考拼字，兩拍以上的字用拼字積木。</p>
    ${(st&&!st.materialPayload||p.dp?.studyDone&&!p.dp.materialStamp)?'<p class="notice warn">舊進度沒有教材版本記錄；續做時會以目前已確認的單字版本為準。</p>':''}
    ${where ? `<p class="notice" id="resume-note">上次做到${esc(where)}，會從這裡接著做。</p>` : ''}
    <button class="btn" id="go" type="button">${where ? '接著做' : '開始背誦'}</button>`}</div>
    ${p.overdue.length ? `<div class="card" id="overdue-card"><h2>⏳ 待補複習 ${p.overdue.length}</h2><p class="dim">今天排不下的逾期複習，之後幾天會依序排進今日任務。</p>
      <p lang="en">${p.overdue.map(w => esc(w.en)).join('、')}</p><p class="dim">想先複習也可以：一次最多 ${p.plan.total} 個字，第一次答對每題 10 分（照 VocabMaster 補複習），不算今日任務的進度。</p>
      <a class="btn ghost small" href="#today-overdue" id="overdue-go">補複習（${nextBatch(ctx).length} 個字）</a></div>` : ''}</div>`, 'today');
  const go = ctx.doc.getElementById('go');
  if (go) go.onclick = () => ctx.runner.resume();
}

// 完成後的結果：重新整理也看得到（明細從當天的 daily_progress 算，本機有作答順序就照本機）。
export function resultItems(dp, detail) {
  if (detail?.quiz?.length && detail.ans?.length === detail.quiz.length) {
    return detail.quiz.map((q, i) => ({ id: q[0], type: q[1], ok: !!detail.ans[i].ok }));
  }
  const wrong = new Set(dp.wrongWords || []);
  return (dp.doneIds || []).map(id => ({ id, ok: !wrong.has(id) }));
}

export function viewResult(ctx) {
  const { todayPlan: p, user, classInfo, words } = ctx.state;
  const dp = p.dp, today = ctx.today();
  const detail = ctx.runner.loadState();
  const items = resultItems(dp, detail?.stage === 'done' ? detail : null);
  const byId = new Map(words.map(w => [w.id, w]));
  const gain = (dp.quizCorrect || 0) * 10;
  const fixed = (dp.wrongWords || []).length;
  const tomorrow = dayShift(today, 1);
  ctx.shell.show(`<section class="hero" id="today-result"><div class="big" aria-hidden="true">🎉</div><h1>今日任務完成</h1>
    <p class="dim">${esc(classInfo.name)}・${esc(today)}</p>
    <div class="grid g3" style="margin-top:10px"><div class="stat"><div class="k">第一次答對</div><div class="v" id="r-first">${dp.quizCorrect || 0} / ${dp.quizTotal || 0}</div></div>
     <div class="stat"><div class="k">這次積分</div><div class="v" id="r-gain">+${gain}</div></div><div class="stat"><div class="k">訂正的字</div><div class="v" id="r-fixed">${fixed}</div></div></div>
    <p class="dim" style="margin-top:8px">本次積分只算測驗第一次作答，訂正不重複加分。</p>
    <ul class="list" style="text-align:left;margin-top:12px" id="today-items">${items.map(it => { const w = byId.get(it.id); return `<li data-word="${esc(w?.en || it.id)}"><span class="w" lang="en">${esc(w?.en || it.id)}</span><span>${esc(w?.zh || '')}</span><span class="spacer"></span><span class="pill ${it.ok ? 'ok' : 'bad'}">${it.ok ? '第一次就對' : '答錯・已訂正'}</span><span class="pill">${esc(srLabel(getSR(user, classInfo.id, it.id), today))}</span></li>`; }).join('')}</ul>
    <p class="dim" style="margin-top:8px">明天（${esc(tomorrow)}）會有新的字和到期複習。</p>
    <div class="row" style="margin-top:14px">${p.overdue.length ? `<a class="btn" href="#today-overdue" id="result-overdue">接著補複習（${nextBatch(ctx).length} 個字）</a>` : ''}<a class="btn ${p.overdue.length ? 'ghost' : ''}" href="#home">回首頁</a>${(ctx.state.account.classes || []).length > 1 ? '<span class="dim">在首頁可以切換到另一班做那一班的任務。</span>' : ''}</div></section>`, 'today');
}
