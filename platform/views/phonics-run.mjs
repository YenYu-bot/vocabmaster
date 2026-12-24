// 自然拼讀一站（一個技能）的作答流程：一題一題 → 這一站完成（結果）。題目畫面在 ui/phonics-skills.mjs，規則在 features/phonics-skills.mjs。
// 每作答一次就存本機（帳號＋班級＋堂次＋技能一格），重新整理後從中斷處接著做，第一次作答的結果不能重來。
// 做完的那一輪（phase＝result）也留在本機：重新整理、回這一堂再點進來都還是同一個結果畫面；只有學生按「再做一次」才清掉、開新的一輪。
// 字母音只走授權錄音清單（ctx.audio.playSound）；合成資料下沒有錄音的音用替代音（短提示音）練習，永遠不計分。
// 這一站做完才把「計分」的題目寫進拼讀技能（資料層的原子提交 commitSkillRun，一站一次）。完全不呼叫 updateUser：不加分、不改複習排程。
// platform-7-tab：每一輪有自己的 ID（run.id），只送這一輪的結果（runDelta），資料層在最新的一份上併進去：
//   兩個分頁同時做完同一堂的兩站都記得到；存進去了但回應掉了再存一次，不會多算一輪、多算再試次數；first 只記第一次。
//   存不進去：結果頁寫「還沒存起來」＋再存一次；這一輪留在本機，「再做一次」、回這一堂、中途重來都要先存好才清掉。
import { esc, toast } from '../core/dom.mjs';
import { phonicsRunKey, readJSON, removeKey } from '../data/store.mjs';
import { newOpId } from '../features/practice-log.mjs';
import { lessonOf, lessonSet, skillOf } from '../features/phonics-route.mjs';
import * as P from '../features/phonics-skills.mjs';
import { scorable, soundKind, UNSCORED_NOTE, TEACHER_NOTE } from '../features/phonics-sounds.mjs';
import { SYNTHETIC_PLACEHOLDERS } from '../ui/audio.mjs';
import { RENDER } from '../ui/phonics-render.mjs';
import { phonicsLesson } from '../data/phonics-lessons.mjs';
import { postCue } from './tools.mjs';
import { homophonesOf, HOMOPHONE_NOTE } from '../features/homophones.mjs';

const STAND_IN = Object.fromEntries(SYNTHETIC_PLACEHOLDERS.map(p => [p.kind, p.id]));

export function createPhonicsRunner(ctx) {
  const { doc, audio, token } = ctx;
  const uid = () => ctx.state.account.id, cid = () => ctx.state.classInfo.id;
  const key = (n, skill) => phonicsRunKey(uid(), cid(), n, skill);
  let inflight = null;

  // 這一堂：教的字一律是課程單元接過來的同一批單字（同一個 ID、同一筆資料）
  function lesson(n) {
    const meta = lessonOf(n);
    if (!meta || !ctx.state.account) return null;
    const set = lessonSet(n, ctx.state.courses, ctx.state.words);
    const byId = new Map(ctx.state.words.map(w => [w.id, w]));
    const words = set ? set.ids.map(id => byId.get(id)).filter(Boolean) : [];
    return { ...meta, set, words, data: phonicsLesson(n), extra: (ctx.state.phonics || {})[n] || {} };
  }
  // 換音列車的字：在字庫裡就用字庫那一筆，不在就用這一堂另外給的中文
  const wordFor = (L, en) => L.words.find(w => w.en === en) || ctx.state.words.find(w => w.en === en) || (L.extra.swap || []).find(x => x.en === en) || { en, zh: '' };

  const items = (L, skill, run) => {
    // 題目用到的字一定要是這個班看得到的字（同一個 ID）；看不到的不出題
    const have = new Set(ctx.state.words.map(w => w.id));
    const list = P.buildItems(skill, L).filter(x => !x.wid || have.has(x.wid));
    return run?.opts ? list.map(x => (run.opts[x.key] ? { ...x, options: run.opts[x.key] } : x)) : list;
  };
  // 有同音字、又沒有語境可以分的題目（item.unscored＝'homophone'）一律不計分（features/phonics-items.mjs）
  const isScored = (L, skill, item) => !item.unscored && scorable(P.itemSounds(skill, L, item), { canScore: id => audio.canScore(id), teacher: audio.teacher });
  const noteFor = (L, skill, item) => (item.unscored === 'homophone' ? HOMOPHONE_NOTE : isScored(L, skill, item) ? '' : audio.teacher ? TEACHER_NOTE : UNSCORED_NOTE);
  // 這一站現在能不能計分（給這一堂的頁面標示）
  const stationScorable = (L, skill) => { const it = items(L, skill); return it.length ? it.some(x => isScored(L, skill, x)) : null; };

  const load = (L, skill) => {
    const raw = readJSON(ctx.storage, key(L.n, skill));
    const run = P.validRun(raw, L.n, skill, items(L, skill, raw));
    if (!run && raw) removeKey(ctx.storage, key(L.n, skill));
    return run;
  };
  const save = run => ctx.saveLocal(key(run.n, run.skill), run);

  // 一個一個播字母音：只用錄音清單；合成資料下沒有錄音就用替代音。換題、關掉畫面以後就停。
  async function speakSounds(ids, onStep) {
    const my = token.capture();
    for (let k = 0; k < ids.length; k++) {
      if (!my.alive()) return false;
      onStep && onStep(k);
      let ok = await audio.playSound(ids[k]);
      const standIn = STAND_IN[soundKind(ids[k])];
      if (!ok && ctx.synthetic && my.alive() && audio.isPlaceholder(standIn)) ok = await audio.playSound(standIn);
      if (!ok || !my.alive()) return false;
      await new Promise(r => ctx.win.setTimeout(r, 120));
    }
    return my.alive();
  }

  function open(n, skill) {
    const L = lesson(n);
    if (!L || !L.set || !skillOf(skill)) return false;
    const list = items(L, skill);
    if (!list.length) { toast(doc, '這一堂沒有這一站的題目'); return false; }
    let run = load(L, skill);
    if (!run) { run = { ...P.newRun(n, skill, list), id: newOpId('r') }; save(run); }
    if (run.phase === 'result') return result(L, run);
    ask(L, run);
    return true;
  }

  const back = n => () => ctx.go('#phonics-' + n, true);

  function ask(L, run) {
    const i = P.current(run);
    if (i < 0) return finish(L, run);
    const S = skillOf(run.skill), list = items(L, run.skill, run), item = list.find(x => x.key === run.keys[i]);
    const parts = ctx.frame.show({ title: S.name, i, n: run.keys.length, chip: [`第 ${L.n} 堂`, L.set.unit.name.replace('Unit ', 'U')], info: `＝${L.set.course.name} ${L.set.unit.name}`, back: back(L.n) });
    const secret = run.skill === 'check' ? P.rescueSecret(L, item.key) : null;
    const env = {
      ...parts, doc, audio, token, skill: run.skill, item, bank: P.letterBank(L), last: P.finished({ att: run.att.map((a, j) => (j === i ? { done: true } : a)) }),
      word: run.skill === 'swap' ? wordFor(L, item.to) : item.wid ? ctx.state.words.find(w => w.id === item.wid) : null,
      note: noteFor(L, run.skill, item), speakSounds,
      // 老師朗讀模式才會把要唸的內容寫到老師端畫面；陌生字救援的拼法用函式包起來，題目和畫面都沒有它
      postCue: x => postCue(ctx, typeof x === 'function' ? x() : x),
      cue: run.skill === 'check' ? () => `一個音一個音唸，不要唸整個字：${secret.en.split('').join('・')}` : run.skill === 'blend' ? `一個音一個音唸，再連起來唸：${ctx.state.words.find(w => w.id === item.wid).en}` : undefined,
      onAttempt: (ok, given) => { run = P.attempt(run, i, ok, isScored(L, run.skill, item), given); save(run); return run.att[i]; },
      onReveal: () => { run = P.reveal(run, i); save(run); },
      onNext: () => ask(L, run),
    };
    if (secret) {
      env.sounds = () => secret.sounds;
      // 有同音字的陌生字（不計分）：同音、一樣長的拼法也算對
      const okSpell = new Set([secret.en, ...(item.unscored === 'homophone' ? homophonesOf(secret.en).filter(h => h.length === secret.en.length) : [])].map(x => x.toLowerCase()));
      env.check = g => okSpell.has(String(g).toLowerCase());
      env.reveal = () => ({ en: secret.en, zh: secret.zh });
    }
    RENDER[run.skill](env);
  }

  // 這一站做完：計分的題目併進拼讀技能，寫一次；失敗可以再按（同一站不會記兩次）
  async function finish(L, run) {
    if (run.phase !== 'result') { run = { ...run, phase: 'result' }; save(run); }
    return result(L, run);
  }
  // 正在存的時候又按（例如結果頁剛出來就按「再做一次」）：等同一次存檔的結果，不能當作已經存好
  function flush(L, run) {
    if (run.flushed) return Promise.resolve(true);
    if (inflight) return inflight;
    const epoch = ctx.state.epoch;
    inflight = (async () => {
      try {
        if (!run.id) { run.id = newOpId('r'); save(run); }   // 舊的接續狀態沒有 ID：先補上存好，重送才認得是同一輪
        const d = P.runDelta(run, ctx.today());
        if (d) await ctx.adapter.commitSkillRun(uid(), cid(), d);
        if (ctx.state.epoch !== epoch) return false;
        run.flushed = true; save(run);
        return true;
      } catch { return false; }
    })();
    return inflight.finally(() => { inflight = null; });
  }

  async function result(L, run) {
    const S = skillOf(run.skill), sum = P.runSummary(run), epoch = ctx.state.epoch;
    const unscoredKeys = new Set(items(L, run.skill, run).filter(x => x.unscored === 'homophone').map(x => x.key));
    const homoN = run.att.filter((a, j) => a.scored === false && unscoredKeys.has(run.keys[j])).length;
    const ok = await flush(L, run);
    if (ctx.state.epoch !== epoch) return;
    // 拼讀技能的「第一次」紀錄：第一次做這一站時記下的，之後再做（就算全對）也不會改
    let rec = null;
    try { rec = P.skillSummary(await ctx.adapter.getSkillProgress(uid(), cid()), L.n, run.skill); } catch { rec = null; }
    if (ctx.state.epoch !== epoch) return;
    const parts = ctx.frame.show({ title: `${S.name} 完成`, chip: [`第 ${L.n} 堂`, L.set.unit.name.replace('Unit ', 'U')], back: () => leave(L, run) });
    parts.box.innerHTML = `<div id="ph-result"><div class="big" aria-hidden="true">🚂</div><h1>${esc(S.name)} 完成</h1>
      ${sum.scoredN ? `<p id="ph-first">這一輪第一次就答對 ${sum.firstOk} / ${sum.scoredN}${run.skill === 'check' ? '。這是本輪練習觀察，不是正式成績。' : ''}</p>` : ''}
      ${rec && rec.firstN ? `<p class="dim" id="ph-record">拼讀技能紀錄（第一次做這一站）：第一次就答對 ${rec.firstOk} / ${rec.firstN}，之後再做不會改。</p>` : ''}
      ${sum.unscored - homoN ? `<p class="notice warn" id="ph-unscored-sum">有 ${sum.unscored - homoN} 題用到還沒確認的字母音，只算練習，不計成績，也不記進拼讀技能。</p>` : ''}
      ${homoN ? `<p class="notice warn" id="ph-homophone-sum">有 ${homoN} 題是有同音字、又沒有語境可以分辨的字，只算練習，不計成績，也不記進拼讀技能。</p>` : ''}
      <p class="dim" id="ph-saved">${!sum.scoredN ? '這一站的題目都還不計成績，拼讀技能沒有記錄。' : ok ? '拼讀技能已記下，不加積分。' : '拼讀技能還沒存起來，按「再存一次」。'}</p>
      <ul class="list" id="ph-items">${run.att.map((a, j) => `<li><span>第 ${j + 1} 題</span><span class="spacer"></span><span class="pill ${a.scored === false ? '' : a.first ? 'ok' : 'bad'}">${a.scored === false ? '練習（不計分）' : a.first ? '第一次就對' : a.revealed ? '看了答案' : `再試 ${a.tries - 1} 次才對`}</span></li>`).join('')}</ul></div>`;
    parts.actions.innerHTML = `${ok ? '' : '<button class="gpill sun" id="ph-retry" type="button">再存一次</button>'}<button class="gpill" id="ph-again" type="button">再做一次</button><button class="gpill ${ok ? 'sun' : ''}" id="menu" type="button">回這一堂</button>`;
    parts.actions.querySelector('#menu').onclick = () => leave(L, run);
    parts.actions.querySelector('#ph-again').onclick = async () => { if (await flush(L, run)) { removeKey(ctx.storage, key(L.n, run.skill)); open(L.n, run.skill); } else toast(doc, '拼讀技能還沒存起來，先按「再存一次」'); };
    const r = parts.actions.querySelector('#ph-retry');
    if (r) r.onclick = () => result(L, run);
  }
  // 回這一堂：做完的結果留著（重新整理、再點進來都看得到），只有「再做一次」才清掉
  async function leave(L, run) {
    if (!(await flush(L, run))) toast(doc, '拼讀技能還沒存起來：這一輪留在這台裝置，下次打開這一站會再存一次（只記一次）', 4000);
    ctx.frame.close(); back(L.n)();
  }

  // 這一站重新開始（中途放棄）：已經作答、計分的題目先記進拼讀技能（第一次的結果不會因為重來而消失），再清掉接續
  async function drop(n, skill) {
    const L = lesson(n), run = L && load(L, skill);
    if (run && !(await flush(L, run))) { toast(doc, '拼讀技能還沒存起來，等一下再試'); return false; }
    removeKey(ctx.storage, key(n, skill));
    return true;
  }

  // 這一堂的頁面用：只讀，不清掉任何東西（以前這裡會把做完的那一輪刪掉，重新整理就回到第 1 題）
  const peek = (n, skill) => { const L = lesson(n); return L && L.set ? load(L, skill) : null; };
  return { lesson, open, load: peek, drop, stationScorable, reset() { inflight = null; } };
}
