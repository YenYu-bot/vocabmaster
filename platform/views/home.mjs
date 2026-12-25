// 首頁：今天的任務、積分與進度、四個入口。
import { esc } from '../core/dom.mjs';
import { streakDays, dailyTaskState } from '../../modules/daily-task.js';

export const homeSpines = ctx => {
  const p = ctx.state.todayPlan, done = !!p?.dp?.quizDone;
  return [
    { s1: '每天', s2: '今日任務', img: '📅', color: 'c-blue', href: '#today', badge: done || !p ? '' : String(p.words.length) },
    { s1: '課本', s2: '課程練習', img: '📚', color: 'c-red', href: '#course' },
    ...(ctx.pilotSecondary?[]:[{ s1: '40 堂', s2: '自然拼讀', img: '🚂', color: 'c-green', href: '#phonics' }]),
    { s1: '紀錄', s2: '我的學習', img: '⭐', color: 'c-purple', href: '#me' },
  ];
};

export function stepsHtml(k) {
  return `<ol class="steps">${['1 背誦', '2 測驗', '3 訂正'].map((t, j) => `<li class="${j < k ? 'done' : j === k ? 'now' : ''}">${t}</li>`).join('')}</ol>`;
}

export async function viewHome(ctx) {
  const { user, account, classInfo, todayPlan: p } = ctx.state;
  let assigned = '', points = null, assignedCount=null;
  if (ctx.pilotFastPhonics||ctx.pilotSecondary||!ctx.synthetic) {
    const epoch = ctx.state.epoch, hash = ctx.win.location.hash;
    try {
      const [taskRows,overview] = await Promise.all([ctx.synthetic?ctx.adapter.myTaskRuns(account.id,classInfo.id):Promise.resolve({runs:[],overdue:[]}),ctx.adapter.pointsOverview(account.id).catch(()=>null)]);
      points=overview;
      const n = taskRows.runs.filter(x=>x.status!=='done').length + taskRows.overdue.length;assignedCount=n;
      assigned = `<div class="card pilot-callout" id="home-assigned"><h2>老師指派任務</h2><p>${n ? '待完成 '+n+' 件（含待補做／訂正）' : '查看指定任務與學習成果'}</p><a class="btn" href="#assigned" id="assigned-go">${n?'開始指派任務':'查看指派任務'}</a><p class="dim">${!ctx.synthetic?'依本班單元・不自動增加積分':(ctx.pilotSecondary?'國高中課本': 'Fast Phonics '+(ctx.pilotFull?'12 課':'Unit 1'))+' 試跑・不增加正式積分'}</p></div>`;
      if(ctx.pilotSecondary||!ctx.synthetic)assigned+='<div class="card"><h2>自主闖關與逐課獎勵</h2><p>完成一輪本課自主活動，符合老師門檻才能送交確認。</p><a class="btn ghost" href="#assigned-practice" id="home-practice">自主闖關</a></div>';
      if(ctx.synthetic&&ctx.state.courses.some(c=>c.id==='fp-pilot'))assigned += '<div class="card"><h2>自己練習・Fast Phonics '+(ctx.pilotFull?'12 課':'Unit 1')+'</h2><p>'+ (ctx.pilotFull?'選課、先認識單字再闖關，達標後送交老師確認。':'挑一種遊戲，自主練習；符合老師設定後送交確認。')+'</p><a class="btn ghost" href="#assigned-practice" id="home-practice">自主闖關</a></div>';
    } catch { assigned = '<div class="card notice warn">指派任務暫時讀不到，<a href="#assigned">重新查詢</a></div>'; }
    if (ctx.state.epoch!==epoch || ctx.win.location.hash!==hash) return;
  }
  const state = dailyTaskState(p.dp, p.words.length);
  const nNew = p.words.filter(w => p.newIds.has(w.id)).length, nRev = p.words.length - nNew;
  const done = state === 'done';
  const k = done ? 3 : state === 'quiz' ? 1 : 0;
  const multi = (account.classes || []).length > 1;
  if(ctx.pilotIntegrated){
    const activeTask=assignedCount===null?'重新查詢':assignedCount?'開始指派任務':'查看指派任務';
    const activeBadge=assignedCount?String(assignedCount):'';
    ctx.shell.show(`<div class="learning-home"><div class="learning-greeting"><div><small>${esc(classInfo.name)}・英文學習</small><h1>今天想學什麼？</h1></div><div class="learning-score"><span>試跑積分</span><strong id="home-points">${points?points.total:user.score||0}</strong></div></div>
    ${multi?`<div class="row" id="class-switch" role="group" aria-label="切換班級">${account.classes.map(c=>`<button class="btn small ${c===classInfo.id?'':'ghost'}" type="button" data-class="${esc(c)}" aria-pressed="${c===classInfo.id}">${esc(ctx.state.classes.find(x=>x.id===c)?.name||c)}</button>`).join('')}</div>`:''}
    <section class="learning-today"><div class="learning-label">TODAY · 今天的學習</div><h2>${done?'今天完成了！':p.problem?'今日任務暫停':state==='none'?'今天沒有任務':'今日任務'}</h2><p>${p.problem&&!done?esc(p.problem):`${nNew} 個新字 · ${nRev} 個複習`}</p>${stepsHtml(k)}<a class="btn" href="#today" id="home-go">${done?'查看結果':state==='none'?'看今日任務':'開始今日任務'}</a>${p.overdue.length?`<a class="learning-overdue" id="home-overdue" href="#today-overdue">還有 ${p.overdue.length} 個待補複習</a>`:''}</section>
    <h2 class="learning-section-title">選一個學習任務</h2><div class="learning-actions">
    <a class="learning-tile tile-red" id="assigned-go" href="#assigned"><span class="tile-icon" aria-hidden="true">✓</span><span><b>老師指派</b><small>${esc(activeTask)}</small></span>${activeBadge?`<i>${esc(activeBadge)}</i>`:''}</a>
    <a class="learning-tile tile-blue" id="${ctx.pilotSecondary?'secondary-course':'home-course'}" href="${ctx.pilotOriginal&&!ctx.pilotSecondary?'#original':'#course'}"><span class="tile-icon" aria-hidden="true">Aa</span><span><b>課本練習</b><small>選課、先學單字</small></span></a>
    <a class="learning-tile tile-purple" id="home-practice" href="#assigned-practice"><span class="tile-icon" aria-hidden="true">★</span><span><b>自主闖關</b><small>練習與課程獎勵</small></span></a>
    ${ctx.pilotSecondary?'':`<a class="learning-tile tile-green" href="#phonics"><span class="tile-icon" aria-hidden="true">abc</span><span><b>自然拼讀</b><small>發音規則與技能</small></span></a>`}
    </div><div class="learning-stats"><div><strong>${streakDays(user,ctx.today())}</strong><span>連續天數</span></div><div><strong>${Object.keys(user.known||{}).length}</strong><span>已學單字</span></div><a href="#me"><strong>${(user.notebook||[]).length}</strong><span>我的複習本</span></a></div></div>`,'home');
    ctx.doc.querySelectorAll('[data-class]').forEach(b=>b.onclick=()=>{if(b.dataset.class!==classInfo.id)ctx.switchClass(b.dataset.class);});return;
  }
  ctx.shell.show(`<div class="layout"><div class="stack">
    <div class="head-row"><h1>你好，${esc(account.name)}</h1><span class="dim">${esc(classInfo.name)}・學號 ${esc(account.id)}</span></div>
    ${multi ? `<div class="row" id="class-switch" role="group" aria-label="切換班級">${account.classes.map(c => `<button class="btn small ${c === classInfo.id ? '' : 'ghost'}" type="button" data-class="${esc(c)}" ${c === classInfo.id ? 'aria-pressed="true"' : 'aria-pressed="false"'}>${esc(ctx.state.classes.find(x => x.id === c)?.name || c)}</button>`).join('')}</div>` : ''}
    ${ctx.pilotSecondary?'<div class="card pilot-callout"><h2>課本單元練習</h2><p>先看本課單字和例句，再練習或闖關。這裡是自編的國高中合成試跑，只有本機紀錄。</p><a class="btn" id="secondary-course" href="#course">選課本・開始學習</a></div>':''}
    ${assigned}
    <div class="hero"><h2>${done ? '今日任務完成 ✓' : p.problem ? '今日任務暫停' : state === 'none' ? '今天沒有任務' : '今天的任務'}</h2>
     <p>${p.problem && !done ? esc(p.problem) : `${nNew} 個新字、${nRev} 個複習${p.overdue.length ? `，另有 <a href="#today-overdue" id="home-overdue">${p.overdue.length} 個待補複習</a>` : ''}。`}</p>
     ${stepsHtml(k)}
     <a class="btn" href="#today" id="home-go">${done ? '看今日結果' : state === 'none' ? '看今日任務' : '開始今日任務'}</a></div>
    <div class="grid g4">
     <div class="stat"><div class="k">${(ctx.pilotIntegrated||ctx.pilotSecondary)?'試跑積分':points?'總積分':'正式積分'}</div><div class="v" id="home-points">${points?points.total:user.score || 0}</div>${points?'<div class="dim">已確認獎勵 +'+points.rewards+'</div>':''}</div>
     <div class="stat"><div class="k">連續天數</div><div class="v">${streakDays(user, ctx.today())} 天</div></div>
     <div class="stat"><div class="k">已學單字</div><div class="v">${Object.keys(user.known || {}).length}</div></div>
     <div class="stat"><div class="k">複習本</div><div class="v">${(user.notebook || []).length}</div></div></div>
   </div>
   <aside class="panel"><h2>${ctx.pilotSecondary?'三個入口':'四個入口'}</h2>
    <ul class="list">
     <li><b>今日任務</b><span class="dim">每日新字、到期複習、測驗、錯題訂正。測驗第一次答對每題 10 分，訂正不加分。</span></li>
     <li><b>課程練習</b><span class="dim">選課本和單元，先學單字再練習、遊戲、單元闖關或考試。不加正式積分，也不改複習排程。自由測驗、文法也在這裡，照 VocabMaster 原本的規則加分。</span></li>
     ${ctx.pilotSecondary?'':'<li><b>自然拼讀</b><span class="dim">40 堂循序，先學再練再挑戰（字母音辨識、拼讀列車、換音列車、陌生字救援）。只記拼讀技能，不加正式積分。</span></li>'}
     <li><b>我的學習</b><span class="dim">單字本、複習本、錯字本、積分與考試紀錄、排名、成就、拼讀技能。只列這一班的。</span></li></ul></aside></div>`, 'home', homeSpines(ctx));
  ctx.doc.querySelectorAll('[data-class]').forEach(b => b.onclick = () => { if (b.dataset.class !== classInfo.id) ctx.switchClass(b.dataset.class); });
}
