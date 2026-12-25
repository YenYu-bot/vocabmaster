import {grammarVersion,grammarRevision} from '../features/grammar-authoring.mjs';
// 文法練習（#course-grammar）：照 VocabMaster「練習 → 文法」（renderGrammarSets、startGrammarQuiz、answerGrammar、finishGrammarQuiz）。
//   題組（主管、老師在題庫建立、匯入）→ 題目打亂 → 一題一題選 A～D，選完馬上看對錯和解析 → 結果（答錯的題目、你的答案、正確答案、解析）。
//   積分（features/points.mjs mergeGrammarSet）：答對每題 5 分；同一組文法題一天只算第一次拿到分數的那一次，重做是練習、不再加分。
//   一組做完才存一次（資料層 commitGrammarSet，opId＝這一輪的 ID），存不進去要說、再存一次只算一次。
//   新平台多的：作答狀態存本機（帳號＋班級一格），重新整理接著做、答過的題不能重答；做完重新整理還是結果。
import { esc } from '../core/dom.mjs';
import { grammarRunKey, readJSON, removeKey } from '../data/store.mjs';
import { newOpId } from '../features/practice-log.mjs';
import { POINTS, grammarScoredToday } from '../features/points.mjs';
import { shuffle } from '../core/dom.mjs';

export const GRAMMAR_RULE = `答對每題 ${POINTS.grammar} 分；同一組文法題一天只算第一次拿到分數的那一次，重做是練習、不再加分（照 VocabMaster 文法練習）。`;
const LABELS = ['A', 'B', 'C', 'D'];
// 題目裡的「　　　」（三個全形空白）畫成空格線，照 showGrammarQuestion
const sentence = q => esc(q).replace(/　　　/g, '<span class="pr-blank">＿＿</span>');

export function createGrammarRun(ctx) {
  const { doc } = ctx;
  let st = null, sets = null, saving = false;
  const key = () => grammarRunKey(ctx.state.account.id, ctx.state.classInfo.id);
  const save = () => ctx.saveLocal(key(), st);
  const back = () => ctx.go('#course-grammar', true);
  const setOf = id => (sets || []).find(s => s.id === id);
  const api = {
    async sets() { sets = await ctx.adapter.getGrammarSets(); return sets; },
    load() {
      if (!ctx.state.account) return null;
      const raw=readJSON(ctx.storage,key());if(!raw)return null;
      const shape=typeof raw.runId==='string'&&Array.isArray(raw.order)&&raw.order.length&&Array.isArray(raw.ans)&&raw.ans.length<=raw.order.length;
      if(!shape)return null;
      if(raw.stage==='done')return raw;
      const set=setOf(raw.setId),ids=new Set((set?.questions||[]).map(q=>q.id));
      if(!set||!raw.order.every(id=>ids.has(id))||(raw.snapshot&&grammarVersion(raw.snapshot)!==grammarVersion(set)))return {...raw,blocked:true};
      return raw;
    },
    reset() { st = null; saving = false; },
    clear() { removeKey(ctx.storage, key()); st = null; },
    start(setId) {
      const set = setOf(setId); if (!set || !set.questions.length) return;
      st = { runId: newOpId('gr'), setId, order: shuffle(set.questions.map(q => q.id)), ans: [],snapshot:JSON.parse(JSON.stringify(set)) };
      save(); api.run();
    },
    resume() { st = api.load(); if (!st||st.blocked) return back();if(!st.snapshot){st.snapshot=JSON.parse(JSON.stringify(setOf(st.setId)));save();}api.run(); },
    run() {
      const set = st.snapshot||setOf(st.setId), i = st.ans.length;
      if (st.stage === 'done') return back();
      if (i >= st.order.length) return finish();
      const q = set.questions.find(x => x.id === st.order[i]);
      const { box, actions } = ctx.frame.show({ title: '文法・' + set.name, i, n: st.order.length, chip: ['文法', set.name], info: `難度 ${q.difficulty || '中'}`, back: () => back() });
      box.innerHTML = `<div class="qbox" id="gr-q"><p class="dim">選出正確答案</p><h3 class="pr-sentence" lang="en">${sentence(q.q)}</h3>
        <div class="opts">${q.opts.map((o, k) => `<button class="opt" type="button" data-gopt="${k}"><b>${LABELS[k] || k + 1}</b> <span lang="en">${esc(o)}</span></button>`).join('')}</div><div class="feedback" aria-live="polite"></div></div>`;
      actions.innerHTML = '';
      const my = ctx.token.capture();
      box.querySelectorAll('[data-gopt]').forEach(b => b.onclick = () => {
        if (!my.alive() || st.ans.length !== i) return;
        const k = +b.dataset.gopt, ok = k === q.ans;
        st.ans.push({ chosen: k, ok }); save();
        box.querySelectorAll('[data-gopt]').forEach((x, j) => { x.disabled = true; if (j === q.ans) x.classList.add('ok'); else if (j === k) x.classList.add('bad'); });
        const fb = box.querySelector('.feedback');
        fb.className = 'feedback ' + (ok ? 'ok' : 'bad');
        fb.innerHTML = `<b>${ok ? '答對了！' : '答錯了。正確答案：' + esc(q.opts[q.ans])}</b>${q.analysis||q.explain ? `<p>解析：${esc(q.analysis||q.explain)}</p>` : ''}`;
        actions.innerHTML = `<button class="gpill sun" id="g-next" type="button">${i + 1 >= st.order.length ? '看結果' : '下一題'}</button>`;
        const nb = actions.querySelector('#g-next'); nb.onclick = () => { if (my.alive()) api.run(); }; nb.focus();
      });
    },
  };
  async function finish() {
    if (saving) return;
    saving = true;
    ctx.frame.close();
    const epoch = ctx.state.epoch, run = st, correct = run.ans.filter(a => a.ok).length;
    ctx.shell.show('<div class="card" id="saving"><p>存檔中…</p></div>', 'course');
    try {
      const r = await ctx.adapter.commitGrammarSet(ctx.state.account.id, { opId: run.runId, setId: run.setId, correct, total: run.order.length, grammarRevision:grammarRevision(run.snapshot), today: ctx.today(), classId: ctx.state.classInfo.id });
      if (ctx.state.epoch !== epoch) return;
      ctx.setUser(r.user);
      Object.assign(run, { stage: 'done', gain: r.gain || 0, already: r.reason === 'done' ? !!run.already : !!r.already }); save();
      saving = false; back();
    } catch (e) {
      saving = false;
      if (ctx.state.epoch !== epoch) return;
      if(e?.reason==='stale-grammar'){return back();}
      ctx.shell.show('<div class="card" id="gr-save-failed"><h1>成績還沒存起來</h1><p>作答都還在，再按一次就好（重試不會重複加分）。</p><button class="btn" id="gr-retry" type="button">再存一次</button></div>', 'course');
      doc.getElementById('gr-retry').onclick = () => finish();
    }
  }
  return api;
}

export async function viewGrammar(ctx) {
  const g = ctx.grammarRun, epoch = ctx.state.epoch, { user } = ctx.state;
  let sets;
  try { sets = await g.sets(); } catch {
    if (ctx.state.epoch !== epoch) return;
    return ctx.shell.show('<div class="card notice warn" id="gr-error"><h1>文法</h1><p>目前讀不到題組，請再試一次。</p><a class="btn" href="#course-grammar">重新載入</a></div>', 'course');
  }
  if (ctx.state.epoch !== epoch) return;
  const st = g.load(), today = ctx.today();
  if (st && st.stage === 'done') return result(ctx, sets, st);
  if(st?.blocked){ctx.shell.show('<div class="card" id="gr-blocked"><h1>文法題組已更新</h1><p>原作答保留，這一輪暫不加分。若要改做現在的題組，請確認放棄這輪未完成的作答。</p><div class="row"><button class="btn" id="gr-restart">重新選題組</button><a class="btn ghost" href="#course">返回練習</a></div></div>','course');const b=ctx.doc.getElementById('gr-restart');b.onclick=()=>{b.textContent='確定放棄這輪，重新選題組';b.onclick=()=>{g.clear();viewGrammar(ctx);};};return;}
  const list = sets.filter(s => s.questions.length);
  ctx.shell.show(`<div class="stack"><div class="card" id="gr-card"><p class="dim">練習</p><h1>文法</h1><p class="dim" id="gr-rule">${GRAMMAR_RULE}</p>
    ${st ? `<div class="notice" id="gr-resume-card"><b>上次的「${esc(sets.find(s => s.id === st.setId)?.name || '')}」還沒做完</b>（第 ${st.ans.length + 1} / ${st.order.length} 題）
      <div class="row" style="margin-top:6px"><button class="btn small" type="button" id="gr-resume">${st.ans.length >= st.order.length ? '存成績' : '接著做'}</button>${st.ans.length < st.order.length ? '<button class="btn ghost small" type="button" id="gr-drop">不做了</button>' : ''}</div></div>` : ''}
    ${list.length ? `<ul class="list" id="gr-sets">${list.map(s => `<li data-set="${esc(s.id)}"><button class="btn ghost wide" type="button" data-gstart="${esc(s.id)}" ${st ? 'disabled' : ''}><b>${esc(s.name)}</b>${s.desc ? ` <small class="dim">${esc(s.desc)}</small>` : ''}</button><span class="spacer"></span><span class="pill">${s.questions.length} 題</span>${grammarScoredToday(user, s.id, today) ? '<span class="pill ok" data-scored>今天已拿過積分</span>' : ''}</li>`).join('')}</ul>`
      : '<p id="gr-empty">目前還沒有可以練習的文法題組。</p>'}
    <p style="margin-top:12px"><a class="btn ghost small" href="#course">回課程練習</a></p></div></div>`, 'course');
  ctx.doc.querySelectorAll('[data-gstart]').forEach(b => b.onclick = () => g.start(b.dataset.gstart));
  const r = ctx.doc.getElementById('gr-resume'); if (r) r.onclick = () => g.resume();
  const d = ctx.doc.getElementById('gr-drop'); if (d) d.onclick = () => { g.clear(); viewGrammar(ctx); };
}

function result(ctx, sets, st) {
  const set = st.snapshot||sets.find(s => s.id === st.setId)||{name:'原題組已刪除',questions:[]}, qs = st.order.map(id => set.questions.find(q => q.id === id)), correct = st.ans.filter(a => a.ok).length, n = st.order.length;
  const wrong = qs.map((q, i) => ({ q, a: st.ans[i] })).filter(x => x.q&&!x.a?.ok);
  const pct = Math.round(correct / n * 100);
  ctx.shell.show(`<section class="hero" id="gr-result"><div class="big" aria-hidden="true">✏️</div><h1>${esc(set.name)}</h1>
    <p id="gr-subtitle">${st.gain ? `正確率 ${pct}%，獲得 ${st.gain} 積分` : st.already ? `正確率 ${pct}%。這組今天已經拿過積分，這次當練習，不再加分` : `正確率 ${pct}%`}</p>
    <div class="grid g3" style="margin-top:10px"><div class="stat"><div class="k">答對</div><div class="v" id="gr-correct">${correct} / ${n}</div></div><div class="stat"><div class="k">正確率</div><div class="v">${pct}%</div></div><div class="stat"><div class="k">這次積分</div><div class="v" id="gr-gain">+${st.gain || 0}</div></div></div>
    <p class="dim" id="gr-rule" style="margin-top:8px">${GRAMMAR_RULE}</p>
    ${wrong.length ? `<h3 style="margin-top:12px">看看答錯的題目</h3><div id="gr-wrong">${wrong.map(({ q, a }) => `<article class="panel" style="text-align:left;margin-top:8px"><b lang="en">${sentence(q.q)}</b>
      <p class="bad-text">你的答案：<span lang="en">${esc(q.opts[a.chosen])}</span></p><p>正確答案：<span lang="en">${esc(q.opts[q.ans])}</span></p>${q.analysis ? `<p class="dim">解析：${esc(q.analysis)}</p>` : ''}</article>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn" type="button" id="gr-back">選別的題組</button><a class="btn ghost" href="#course">回課程練習</a></div></section>`, 'course');
  ctx.doc.getElementById('gr-back').onclick = () => { ctx.grammarRun.clear(); viewGrammar(ctx); };
}
