import { examCourseLabel } from '../features/exam-record.mjs';
// 我的學習的紀錄分頁：積分與考試、排名、成就、拼讀技能。都只讀，不寫任何資料。
// 考試紀錄只讀這個學生、這一班的（資料層也會拒絕讀別人的）；排名讀遮過名字的排名摘要（vm_rank）。
import { esc } from '../core/dom.mjs';
import { SCORE_SOURCES } from '../features/me-data.mjs';
import { RANK_MODES, rankRows, rankWeek } from '../features/rank.mjs';
import { achievementList, MONSTERS, monsterDex, dexKinds } from '../features/achievements.mjs';
import { LESSONS, lessonSkills } from '../features/phonics-route.mjs';
import { skillSummary } from '../features/phonics-skills.mjs';
import { pointsHistory } from '../features/points.mjs';

export const examTime = ms => { try { return new Date(ms).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return new Date(ms).toISOString(); } };

const points = {
  async html(ctx) {
    const { account, classInfo, user, courses, words } = ctx.state;
    const [exams,overview] = await Promise.all([ctx.adapter.listExamRecords(account.id, classInfo.id).catch(() => null),ctx.pilotFastPhonics?ctx.adapter.pointsOverview(account.id).catch(()=>null):null]);
    const cname = id => courses.find(c => c.id === id)?.name || '（這班已看不到的課程）', byId = new Map(words.map(w => [w.id, w]));
    return `<h2 id="me-score">${overview?'總積分 '+overview.total:'正式積分 '+(user.score || 0)}</h2>${overview?'<p class="dim">原有積分 '+overview.legacy+'＋已確認獎勵 '+overview.rewards+'。待確認不計入。</p>':''}
      <p>正式積分是整個帳號一起算的，照 VocabMaster 原本的規則。新平台的課程練習、遊戲、單元闖關、考試、自然拼讀都不加分；VocabMaster 原有的加分來源照舊。</p>
      <ul class="list" id="score-sources">${SCORE_SOURCES.map(s => `<li><b>${esc(s.name)}</b><span class="dim">${esc(s.rule)}</span><span class="spacer"></span><span class="pill ${s.counts ? 'ok' : ''}">${s.counts ? '計入' : '不計入'}</span>${s.counts && !s.here ? '<span class="pill warn">在 VocabMaster 做</span>' : ''}</li>`).join('')}</ul>
      <p class="dim">今日任務、逾期複習（今日任務頁）、自由測驗和文法（課程練習頁）照 VocabMaster 原本的規則加分；在 VocabMaster 原本的網站做的也一樣算進這裡。已經拿到的分數不會重算。</p>
      ${historyHtml(user, classInfo.id)}
      <h2 style="margin-top:18px" id="me-exams-title">考試紀錄 ${exams ? exams.length : ''}</h2>
      <p class="dim">一場考試一筆，考完寫一次，不能改；不加分、不改複習排程。只有你自己、負責這班的老師和主管看得到。（合成資料存在這台瀏覽器）</p>
      ${!exams ? '<p class="notice warn" id="me-exams-error">考試紀錄暫時讀不到，請重新整理再試。</p>'
        : exams.length ? `<ul class="list" id="me-exams">${exams.map(e => `<li data-exam="${esc(e.id)}"><span class="dim">${esc(examTime(e.completedAt))}</span><span>${esc(examCourseLabel(e,cname))}・${esc(e.range)}</span><span class="spacer"></span><b>${e.correct} / ${e.total}</b>
            ${e.wrongIds.length ? `<span class="dim" lang="en">錯：${e.wrongIds.map(id => esc(byId.get(id)?.en || '？')).join('、')}</span>` : '<span class="pill ok">全對</span>'}</li>`).join('')}</ul>`
        : '<p class="dim" id="me-exams-empty">還沒有考試紀錄。課程練習選「考試」後會記在這裡。</p>'}`;
  },
};

// 積分紀錄：今日任務（每一天的完成紀錄）＋新平台記下來的逾期複習、自由測驗、文法（point_ops）。以前的自由測驗、文法沒有逐筆紀錄，只在總分裡。
export function historyHtml(user, classId, title = '積分紀錄（這一班）') {
  const rows = pointsHistory(user, { classId, limit: 30 });
  return `<h3 style="margin-top:12px" id="points-history-title">${title}</h3>${rows.length ? `<ul class="list" id="points-history">${rows.map(r => `<li data-src="${r.src}"><span class="dim">${esc(r.day)}</span><b>${esc(r.name)}</b><span class="dim">${esc(r.note || '')}</span><span class="spacer"></span><b>+${r.pts}</b></li>`).join('')}</ul>`
    : '<p class="dim" id="points-history-empty">這一班還沒有加分紀錄。</p>'}<p class="dim">只列新平台有逐筆紀錄的加分（今日任務另外照每天的完成紀錄算）；以前在 VocabMaster 拿的自由測驗、文法分數只在總分裡，不會重算。</p>`;
}

const rank = {
  async html(ctx, rest) {
    const mode = RANK_MODES.some(([m]) => m === rest[0]) ? rest[0] : 'class', { account, classInfo } = ctx.state;
    let unavailable = false;
    const docs = await ctx.adapter.listRank(mode, classInfo.id).catch(e => { unavailable = mode === 'school' && ['school-rank-unpublished','rules'].includes(e?.reason); return null; });
    const rows = docs ? rankRows(docs, mode, { classId: classInfo.id, week: rankWeek(ctx.now()), me: account }) : [];
    const mePos = rows.find(r => r.isMe);
    return `<h2>排名</h2><div class="row" role="group" aria-label="排名">${RANK_MODES.map(([m, t]) => `<a class="btn small ${m === mode ? '' : 'ghost'}" href="#me-rank-${m}" aria-pressed="${m === mode}" data-rank-mode="${m}">${t}</a>`).join('')}</div>
      <p class="dim" id="rank-scope">${mode === 'school' ? `只顯示總積分前 30 名。${docs?.[0]?.snapshotAt ? ' 更新於 ' + examTime(docs[0].snapshotAt) + '。' : ''}${mePos ? '' : '你的名次請看班級排名。'}` : mode === 'week' ? `本週原有練習積分，暫不含新獎勵。${esc(classInfo.name)}每個人多拿的分數。` : `${esc(classInfo.name)}的同學，照正式積分排。`}別人的名字只留頭尾一個字。</p>
      ${!docs ? '<p class="notice warn" id="rank-error">' + (unavailable ? '全校榜尚未開放，請先查看班級排名。' : '暫時無法讀取排名，請再點一次排名分頁。') + '</p>' : rows.length ? `<ol class="list rank-list" id="rank-list" data-mode="${mode}">${rows.map(r => `<li class="${r.isMe ? 'me' : ''}" data-rank-id="${r.isMe ? 'me' : 'other'}">
        <span class="rank-pos">${r.pos <= 3 ? ['🥇', '🥈', '🥉'][r.pos - 1] : '#' + r.pos}</span><b>${esc(r.name)}${r.isMe ? '（我）' : ''}</b><span class="dim">已學 ${r.learned} 個・完成 ${r.done} 課</span><span class="spacer"></span><b>${mode === 'week' ? '+' : ''}${r.pts} 分</b></li>`).join('')}</ol>` : '<p class="dim">暫無排名資料</p>'}`;
  },
};

const badges = {
  html(ctx) {
    const { user, courses } = ctx.state, all = achievementList(user, { today: ctx.today(), courseCount: courses.length }), earned = all.filter(a => a.done).length;
    const row = a => `<li class="badge-row ${a.done ? 'done' : 'locked'}" data-badge="${a.id}"><span class="bdg" aria-hidden="true">${a.icon}</span><span><b>${esc(a.name)}${a.done ? ' ✓' : ''}</b><br><span class="dim">${esc(a.desc)}</span>
      ${a.n === null ? '' : `<br><progress max="${a.goal}" value="${a.n}" aria-label="${esc(a.name)}進度"></progress> <span class="dim">${esc(a.label)} ${a.n} / ${a.goal} ${esc(a.unit)}</span>`}</span></li>`;
    const dex = monsterDex(user);
    return `<h2 id="badges-title">${earned} / ${all.length} 個成就已解鎖</h2><div class="bar"><div style="width:${Math.round(earned / all.length * 100)}%"></div></div>
      <p class="dim">成就照 VocabMaster 原本的條件：每日任務、連續天數、學過的字數、積分、打怪。已經拿到的成就會一直保留。</p>
      <ul class="list" id="badges">${all.filter(a => !a.long).map(row).join('')}</ul>
      <h3 style="margin-top:14px">長期成就</h3><p class="dim">要花好幾個月慢慢累積的目標。</p><ul class="list" id="badges-long">${all.filter(a => a.long).map(row).join('')}</ul>
      <h3 style="margin-top:14px" id="dex-title">怪物圖鑑 ${dexKinds(user)} / ${MONSTERS.length} 種</h3><p class="dim">VocabMaster「練習 → 打怪」全部通關後收進來的怪物（新平台的單元闖關不收圖鑑）。</p>
      <ul class="row dex" id="dex">${MONSTERS.map(m => dex[m.key] ? `<li class="pill ok">${esc(m.name)}・打倒 ${dex[m.key].n} 次</li>` : '<li class="pill">？？？</li>').join('')}</ul>`;
  },
};

const skills = {
  async html(ctx) {
    const { account, classInfo } = ctx.state;
    const prog = await ctx.adapter.getSkillProgress(account.id, classInfo.id).catch(() => null);
    if (!prog) return '<p class="notice warn" id="skills-error">拼讀技能暫時讀不到，請重新整理再試。</p>';
    // 只列做過的堂（40 堂都列太長）；每一堂只列那一堂有的站
    const rows = LESSONS.filter(l => prog.lessons[String(l.n)]);
    return `<h2>自然拼讀技能</h2><p class="dim">${esc(classInfo.name)}的拼讀技能。每一站做完算完成；只記計分的題目，不加正式積分。</p>
      ${rows.length ? `<ul class="list" id="me-skills">${rows.map(l => { const SK = lessonSkills(l.n), sums = SK.map(s => [s, skillSummary(prog, l.n, s.id)]), done = sums.filter(([, x]) => x?.done).length;
        return `<li data-lesson="${l.n}"><a href="#phonics-${l.n}"><b>第 ${l.n} 堂</b> ${esc(l.title)}</a><span class="spacer"></span><span class="pill ${done === SK.length ? 'ok' : ''}">${done} / ${SK.length} 項</span>
          <span class="row me-skill-pills">${sums.map(([s, x]) => `<span class="pill ${x?.done ? 'ok' : ''}" data-skill="${s.id}">${esc(s.name)}${x?.done ? `・完成・第一次就答對 ${x.firstOk} / ${x.firstN}` : "・未完成"}</span>`).join('')}</span></li>`; }).join('')}</ul>`
        : '<p class="dim" id="me-skills-empty">這個班還沒有做過拼讀技能（只記計分的題目）。到「自然拼讀」選一堂開始。</p>'}`;
  },
};

export const RECORD_TABS = { points, rank, badges, skills };
