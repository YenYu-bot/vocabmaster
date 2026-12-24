// 自然拼讀：書背（5 段）→ 每段 8 堂 → 這一堂（① 先學單字 → ② 練習 → ③ 挑戰四個拼讀技能）。外觀和用字照第 5 版原型 viewPhonics、phonicsLesson。
// 這一堂教的字＝課程單元 unit.lesson 接過來的同一批單字（同一個 ID），所以先學、練習用的是課程練習同一套字卡、練習和遊戲。
// 這個班看不到的課程不會接進來；沒有接到單元的堂次照樣列出路線，但說明單字還沒載入。
import { esc } from '../core/dom.mjs';
import { SEGMENTS, SKILLS, segLessons, lessonOf, lessonSet } from '../features/phonics-route.mjs';
import { skillSummary, current } from '../features/phonics-skills.mjs';
import { PRACTICE, GAMES } from '../features/course-session.mjs';
import { picSpan } from '../ui/picture.mjs';
import { courseUI } from './course.mjs';

const COLORS = ['c-blue', 'c-green', 'c-orange', 'c-purple', 'c-ocean'], IMGS = ['🔤', '🐱', '🦁', '🚂', '🦉'];
const BHCS_PHONICS = 'https://yenyu-bot.github.io/bhcs-phonics/';
const phUI = ctx => (ctx.phonicsUI ||= { seg: 1 });

async function progressOf(ctx) {
  try { return await ctx.adapter.getSkillProgress(ctx.state.account.id, ctx.state.classInfo.id); } catch { return { v: 1, lessons: {} }; }
}
const doneCount = (prog, n) => SKILLS.filter(s => skillSummary(prog, n, s.id)?.done).length;

export async function viewPhonics(ctx, rest = []) {
  const epoch = ctx.state.epoch, prog = await progressOf(ctx);
  if (ctx.state.epoch !== epoch) return;
  const m = /^seg([1-5])$/.exec(rest[0] || '');
  if (m) phUI(ctx).seg = +m[1] - 1;
  const n = /^\d{1,2}$/.test(rest[0] || '') ? +rest[0] : null;
  if (n && lessonOf(n)) {
    phUI(ctx).seg = lessonOf(n).seg;
    lessonPage(ctx, n, prog);
    if (rest[1] && SKILLS.some(s => s.id === rest[1]) && !ctx.phonicsRun.open(n, rest[1])) ctx.go('#phonics-' + n, true);
    return;
  }
  routePage(ctx, prog);
}

const spines = (ctx, prog) => SEGMENTS.map((s, k) => {
  const d = segLessons(k).reduce((a, l) => a + doneCount(prog, l.n), 0);
  return { s1: `第 ${k + 1} 段`, s2: `第 ${k * 8 + 1}～${k * 8 + 8} 堂`, img: IMGS[k], color: COLORS[k], href: `#phonics-seg${k + 1}`, active: k === phUI(ctx).seg, badge: d ? String(d) : '' };
});

function routePage(ctx, prog) {
  const seg = phUI(ctx).seg, { courses, words } = ctx.state, byId = new Map(words.map(w => [w.id, w]));
  const card = l => {
    const set = lessonSet(l.n, courses, words), ws = set ? set.ids.map(id => byId.get(id)) : [];
    return `<a class="unit lesson ${set ? '' : 'locked'}" href="#phonics-${l.n}" data-lesson="${l.n}"><div class="pics" aria-hidden="true">${set ? ws.slice(0, 3).map(w => { const p = picSpan(w.en); return p ? `<span>${p}</span>` : `<span class="pz">${esc(w.zh)}</span>`; }).join('') : '<span>🔒</span>'}</div>
      <div class="body"><div class="uh"><b>第 ${l.n} 堂</b><small>${set ? `技能 ${doneCount(prog, l.n)}/${SKILLS.length}・＝${esc(set.course.name)} ${esc(set.unit.name)}` : '單字還沒載入'}</small></div>
      <p class="ws">${esc(l.title)}${set ? `：<span lang="en">${ws.map(w => esc(w.en)).join('、')}</span>` : ''}</p></div></a>`;
  };
  ctx.shell.show(`<div class="layout"><section>
    <div class="head-row"><h1 id="ph-seg-title">第 ${seg + 1} 段 ${esc(SEGMENTS[seg])}</h1><span class="dim">第 ${seg * 8 + 1}～${seg * 8 + 8} 堂</span></div>
    <div class="ugrid" id="ph-lessons">${segLessons(seg).map(card).join('')}</div></section>
   <aside class="panel"><h2>每一堂怎麼走</h2><ol class="steps"><li>① 先學單字</li><li>② 練習</li><li>③ 挑戰</li></ol>
    <p class="dim">先用字卡學這一堂的字，再用課程練習的練習和遊戲練同一批字，最後挑戰四個拼讀技能：字母音辨識、拼讀列車、換音列車、陌生字救援。拼讀只記技能進度，不加正式積分。</p>
    <p class="dim">字母音只用授權真人錄音，有人聽過確認才計分；還沒確認的音只能練習。測試版只放了第 9～12 堂的合成字。</p>
    <div class="notice">老師上課投影和過關紀錄仍用原本的 <a href="${BHCS_PHONICS}" target="_blank" rel="noopener">百宏自然拼讀</a>，這裡不改它。</div></aside></div>`,
  'phonics', spines(ctx, prog));
}

function lessonPage(ctx, n, prog) {
  const L = ctx.phonicsRun.lesson(n), doc = ctx.doc;
  const head = `<a href="#phonics-seg${L.seg + 1}" class="dim" id="ph-back">← 40 堂</a><h1 id="ph-title">第 ${n} 堂 ${esc(L.title)}</h1>`;
  if (!L.set) {
    return ctx.shell.show(`<div class="stack" id="ph-lesson">${head}
      <div class="notice warn" id="ph-not-loaded">這一堂的單字還沒載入：${esc(ctx.state.classInfo.name)}的課程裡還沒有單元接到第 ${n} 堂。測試版只放了第 9～12 堂的合成字，正式版接上課程單元以後才會出現。</div>
      <div class="grid g3"><div class="card"><h2>① 先學單字</h2><p class="dim">用字卡學這一堂的字。</p></div><div class="card"><h2>② 練習</h2><p class="dim">課程練習的練習和遊戲，用同一批字。</p></div>
      <div class="card"><h2>③ 挑戰</h2><p class="dim">${SKILLS.map(s => esc(s.name)).join('、')}。</p></div></div></div>`, 'phonics', spines(ctx, prog));
  }
  const ids = L.words.map(w => w.id), unitName = `${L.set.course.name} ${L.set.unit.name}`;
  const station = s => {
    const sum = skillSummary(prog, n, s.id), run = ctx.phonicsRun.load(n, s.id), can = ctx.phonicsRun.stationScorable(L, s.id);
    const status = can === null ? '這一堂沒有這一站的題目'
      : run && run.phase !== 'result' ? `上次做到第 ${current(run) + 1} / ${run.keys.length} 題，點一下接著做`
      : sum?.done ? `完成・第一次就答對 ${sum.firstOk} / ${sum.firstN}` : can ? s.desc : `${s.desc}（字母音還沒確認，只能練習、不計成績）`;
    return `<a class="station ${sum?.done ? 'done' : ''} ${can === null ? 'off' : ''}" href="#phonics-${n}-${s.id}" data-st="${s.id}" ${can === null ? 'aria-disabled="true"' : ''}><span class="n" aria-hidden="true">${sum?.done ? '✓' : s.icon}</span><span><b>${esc(s.name)}</b><br><span class="dim" data-status="${s.id}">${esc(status)}</span></span></a>`;
  };
  const btn = ([id, t, d, ic], kind) => `<button class="gbtn" type="button" data-game="${kind}:${id}"><span class="gic" aria-hidden="true">${ic}</span><span><b>${t}</b><small>${d}</small></span></button>`;
  const done = SKILLS.filter(s => skillSummary(prog, n, s.id)?.done).length, rescue = skillSummary(prog, n, 'check');
  const practice = ctx.courseRun.load('practice');
  ctx.shell.show(`<div class="stack" id="ph-lesson">${head}
    <div class="notice" id="ph-same">這一堂和「${esc(unitName)}」是同一批 ${ids.length} 個字，學一次、兩邊都算：字卡、練習、遊戲用的都是同一份單字資料。</div>
    <div class="notice warn">整個字用瀏覽器語音唸；單獨的字母音只用授權真人錄音，還沒有人聽過確認的音只能練習，不計成績。</div>
    ${practice && practice.backHash === '#phonics-' + n ? `<div class="notice" id="ph-resume-practice"><b>上次的練習「${esc(practice.title)}」還沒做完</b> <button class="btn small" type="button" id="ph-resume-go">接著做</button></div>` : ''}
    <div class="grid g3">
     <div class="stack"><h2>① 先學單字</h2><button class="station" type="button" data-learn><span class="n" aria-hidden="true">🃏</span><span><b>字卡 ${ids.length} 字</b><br><span class="dim">英文、音節、中文、例句，和課程練習的字卡一樣</span></span></button>
      <p class="row" lang="en" id="ph-words">${L.words.map(w => `<span class="pill">${esc(w.en)}</span>`).join(' ')}</p></div>
     <div class="stack"><h2>② 練習</h2><p class="dim">課程練習的練習和遊戲，用這一堂的 ${ids.length} 個字。不加正式積分，也不改複習排程。</p>
      <div class="glist" id="ph-practice">${PRACTICE.map(g => btn(g, 'p')).join('')}${GAMES.map(g => btn(g, 'g')).join('')}</div>
      <button class="btn ghost small" type="button" id="ph-to-course">到課程練習（同一批字已選好）</button></div>
     <div class="stack"><h2>③ 挑戰</h2>${SKILLS.map(station).join('')}
      <div class="card" id="ph-skills"><h3>拼讀技能</h3><p class="dim">每一站做完算完成。只記計分的題目，不加正式積分。</p><div class="bar"><div style="width:${done / SKILLS.length * 100}%"></div></div><p style="margin-top:6px">${done} / ${SKILLS.length} 項</p>
       ${rescue ? `<p class="dim" id="ph-rescue-first">陌生字救援第一次就答對 ${rescue.firstOk} / ${rescue.firstN}（練習觀察）</p>` : ''}</div></div>
    </div></div>`, 'phonics', spines(ctx, prog));
  const back = () => ctx.go('#phonics-' + n, true);
  doc.querySelector('[data-learn]').onclick = () => ctx.courseRun.learn(ids, '看答案時才出現', back);
  doc.querySelectorAll('#ph-practice [data-game]').forEach(b => b.onclick = () => {
    const pool = ids.length >= 4 ? ids : ctx.state.words.filter(w => w.cid === L.set.course.id).map(w => w.id);
    ctx.courseRun.start({ key: b.dataset.game, course: L.set.course, ids, pool, chip: [`第 ${n} 堂`, L.set.unit.name.replace('Unit ', 'U')], range: `自然拼讀第 ${n} 堂（${unitName}）`, zh: '看答案時才出現', backHash: '#phonics-' + n });
  });
  doc.getElementById('ph-to-course').onclick = () => {
    const ui = courseUI(ctx); ui.sel[L.set.course.id] = ids.slice(); ui.opt.mode = '練習';
    ctx.go('#course-' + L.set.course.id);
  };
  doc.querySelectorAll('.station.off').forEach(a => a.onclick = e => e.preventDefault());
  const rg = doc.getElementById('ph-resume-go');
  if (rg) rg.onclick = () => ctx.courseRun.resume('practice');
}

