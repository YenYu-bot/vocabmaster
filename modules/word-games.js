// 每日任務的闖關外觀：五種小遊戲、闖關地圖、魔王血條、音效。
// 只決定「這一題怎麼出、畫面長怎樣」；對錯、積分、複習排程、存檔都還是 app.js 的每日任務在算。
// 不讀寫資料庫，不依賴 Firebase，可以單獨載入做預覽或測試。

export const STAGE_SIZE = 5;   // 一關幾題

// family：mc＝認意思（新字也能考）；fill＝拼出來（複習過的字才考）。和原本測驗的兩種題型一一對應。
export const GAMES = Object.freeze({
  balloon: Object.freeze({ name: '氣球泡泡', icon: '🎈', family: 'mc', tip: '看英文，戳破意思對的氣球' }),
  listen:  Object.freeze({ name: '聽音雷達', icon: '🎧', family: 'mc', tip: '只聽發音，選出意思' }),
  chest:   Object.freeze({ name: '寶箱挑字', icon: '💎', family: 'mc', tip: '看中文，打開對的英文寶箱' }),
  blocks:  Object.freeze({ name: '拼字積木', icon: '🧱', family: 'fill', tip: '聽整個單字，把積木排成完整單字' }),
  spell:   Object.freeze({ name: '拼字魔法', icon: '✨', family: 'fill', tip: '看中文，拼出英文單字' }),
});
const FAMILY = { mc: ['balloon', 'listen', 'chest'], fill: ['blocks', 'spell'] };

// 每一關的地形，只是換顏色和名字
export const LANDS = Object.freeze([
  { name: '草原', icon: '🌿', hue: 142 }, { name: '森林', icon: '🌲', hue: 160 },
  { name: '沙漠', icon: '🌵', hue: 38 },  { name: '雪山', icon: '🏔️', hue: 205 },
  { name: '火山', icon: '🌋', hue: 12 },  { name: '海洋', icon: '🌊', hue: 195 },
  { name: '天空', icon: '☁️', hue: 225 }, { name: '城堡', icon: '🏰', hue: 270 },
]);

export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }

// FNV-1a：同一份任務、同一題每次算出同一個遊戲，重新整理或換裝置接著做也一樣。
export function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

// 選這一題的遊戲：題型決定是哪一類，類別裡隨機，盡量不和上一題一樣。
// ok(game) 回傳這個字能不能用這個遊戲（例如一拍的字不能疊拼字積木）。
// force：測試用，{mc:'balloon', fill:'spell'}。
export function pickGame(type, seed, ok = () => true, prev = null, force = null) {
  const fam = FAMILY[type] || FAMILY.mc;
  const forced = force?.[type === 'fill' ? 'fill' : 'mc'];
  if (forced && fam.includes(forced) && ok(forced)) return forced;
  let list = fam.filter(g => ok(g));
  if (!list.length) return type === 'fill' ? 'spell' : 'balloon';
  if (list.length > 1 && prev) list = list.filter(g => g !== prev);
  return list[hashSeed(seed) % list.length];
}

export const stageCount = n => Math.max(1, Math.ceil(n / STAGE_SIZE));
// 第 i 題（從 0 起）在第幾關（從 0 起）
export const stageOf = i => Math.floor(i / STAGE_SIZE);

// 一關的星星：第一次作答全對 3 顆，錯 1 題 2 顆，其他 1 顆。只是給學生看的，不存檔、不影響積分。
export function stageStars(answers) {
  const miss = answers.filter(a => !a?.ok).length;
  return miss === 0 ? 3 : miss === 1 ? 2 : 1;
}
export function allStars(answers, total) {
  const out = [];
  for (let s = 0; s * STAGE_SIZE < total; s++) {
    const part = answers.slice(s * STAGE_SIZE, (s + 1) * STAGE_SIZE);
    out.push(part.length === Math.min(STAGE_SIZE, total - s * STAGE_SIZE) ? stageStars(part) : 0);
  }
  return out;
}
// 最後連續答對幾題
export function comboOf(answers) {
  let n = 0;
  for (let i = answers.length - 1; i >= 0 && answers[i]?.ok; i--) n++;
  return n;
}

// ── 字母寶石：把字拆成要點的字母和固定顯示的字元（空格、連字號、撇號）──
const LETTER = /^[a-z]$/i;
export function letterTiles(en, rand = Math.random) {
  const text = String(en ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!text || text.includes('/')) return null;
  const slots = [...text].map(ch => LETTER.test(ch) ? { ch: ch.toLowerCase() } : { ch, fixed: true });
  const letters = slots.filter(s => !s.fixed).map(s => s.ch);
  if (letters.length < 2 || letters.length > 14) return null;
  if (slots.some(s => s.fixed && !/[ \-'.]/.test(s.ch))) return null;
  const decoyN = letters.length <= 4 ? 1 : letters.length <= 10 ? 2 : 1;
  const abc = 'abcdefghijklmnopqrstuvwxyz'.split('').filter(c => !letters.includes(c));
  const pool = [...letters];
  for (let k = 0; k < decoyN && abc.length; k++) pool.push(abc.splice(Math.floor(rand() * abc.length), 1)[0]);
  // 打亂；打亂後剛好是原順序就再換一次
  for (let t = 0; t < 6; t++) {
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    if (pool.slice(0, letters.length).join('') !== letters.join('')) break;
  }
  return { slots, pool };
}
// 依照放進去的字母組回整個答案（固定字元照原樣放回）
export function tilesAnswer(slots, picked) {
  let k = 0;
  return slots.map(s => s.fixed ? s.ch : (picked[k++] ?? '')).join('');
}

// ── 音效：WebAudio 合成，不載入音檔。靜音記在這台裝置。──
const MUTE_KEY = 'vm_sfx_off';
let audio = null;
const TUNES = {
  tap:   [[880, 0, .04, 'sine', .05]],
  ok:    [[659, 0, .09, 'triangle'], [880, .07, .1, 'triangle'], [1319, .14, .16, 'triangle']],
  combo: [[784, 0, .07, 'triangle'], [988, .06, .07, 'triangle'], [1175, .12, .07, 'triangle'], [1568, .18, .2, 'triangle']],
  no:    [[247, 0, .13, 'sawtooth', .035], [196, .12, .2, 'sawtooth', .035]],
  pop:   [[1200, 0, .05, 'square', .03], [600, .03, .06, 'square', .02]],
  stage: [[523, 0, .12, 'triangle'], [659, .1, .12, 'triangle'], [784, .2, .12, 'triangle'], [1047, .3, .35, 'triangle']],
  hit:   [[180, 0, .08, 'square', .06], [120, .06, .14, 'square', .05]],
  win:   [[523, 0, .15, 'triangle'], [659, .14, .15, 'triangle'], [784, .28, .15, 'triangle'], [1047, .42, .2, 'triangle'], [784, .62, .1, 'triangle'], [1047, .72, .5, 'triangle']],
};
export const sfx = {
  get muted() { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } },
  toggle() { const m = !this.muted; try { m ? localStorage.setItem(MUTE_KEY, '1') : localStorage.removeItem(MUTE_KEY); } catch {} if (!m) this.play('tap'); return m; },
  play(name) {
    if (this.muted) return;
    const tune = TUNES[name]; if (!tune) return;
    try {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
      audio ||= new AC();
      if (audio.state === 'suspended') audio.resume();
      const t0 = audio.currentTime + .01;
      for (const [f, at, len, wave = 'sine', vol = .08] of tune) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = wave; o.frequency.setValueAtTime(f, t0 + at);
        g.gain.setValueAtTime(0, t0 + at);
        g.gain.linearRampToValueAtTime(vol, t0 + at + .012);
        g.gain.exponentialRampToValueAtTime(.0001, t0 + at + len);
        o.connect(g).connect(audio.destination);
        o.start(t0 + at); o.stop(t0 + at + len + .02);
      }
    } catch {}
  },
  buzz(ms = 40) { if (!this.muted) try { navigator.vibrate?.(ms); } catch {} },
};

// ── 畫面片段（純 HTML 字串）──
const SPEAK = '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/></svg>';

export function muteButton() {
  const m = sfx.muted;
  return `<button type="button" class="gm-mute" data-gm-mute aria-pressed="${m}" aria-label="${m ? '打開音效' : '關掉音效'}">${m ? '🔇' : '🔊'}</button>`;
}
export function bindMute(root) {
  root.querySelectorAll('[data-gm-mute]').forEach(b => b.onclick = () => {
    const m = sfx.toggle(); b.textContent = m ? '🔇' : '🔊'; b.setAttribute('aria-pressed', String(m)); b.setAttribute('aria-label', m ? '打開音效' : '關掉音效');
  });
}

const starsHtml = n => `<span class="gm-stars" aria-label="${n} 顆星">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;

// 測驗中的狀態列：第幾關、這題的遊戲、連對、音效開關
export function hudHtml({ stage, stages, game, combo = 0 }) {
  const g = GAMES[game] || GAMES.balloon, land = LANDS[stage % LANDS.length];
  return `<div class="gm-hud" style="--land:${land.hue}">
    <span class="gm-lv">${land.icon} 第 ${stage + 1} / ${stages} 關</span>
    <span class="gm-chip" data-game="${game}">${g.icon} ${g.name}</span>
    <span class="gm-combo${combo >= 2 ? ' on' : ''}" aria-live="polite">${combo >= 2 ? '🔥 連對 ' + combo : ''}</span>
    ${muteButton()}
  </div>`;
}

// 訂正時的魔王血條：hp＝還沒打倒的錯字數
export function bossHtml({ img, name = '錯字魔王', hp, max }) {
  const pct = max ? Math.round(hp / max * 100) : 0;
  return `<div class="gm-boss">
    <div class="gm-boss-art" aria-hidden="true"><img src="${esc(img)}" alt="" onerror="this.hidden=true"></div>
    <div class="gm-boss-info"><div class="gm-boss-name">👾 ${esc(name)} <small>還剩 ${hp} 個錯字</small></div>
      <div class="gm-hp" role="progressbar" aria-label="魔王血量" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${hp}"><div style="width:${pct}%"></div></div></div>
    ${muteButton()}
  </div>`;
}

// 闖關地圖。stars[s]：已通過的關卡星數（0＝還沒過）；current：現在要打的關（從 0 起）。
export function mapHtml({ total, stars = [], current = 0, bossNote = '' }) {
  const n = stageCount(total);
  const nodes = [];
  for (let s = 0; s < n; s++) {
    const land = LANDS[s % LANDS.length], cnt = Math.min(STAGE_SIZE, total - s * STAGE_SIZE);
    const st = stars[s] > 0 ? 'done' : s === current ? 'now' : 'lock';
    nodes.push(`<li class="gm-node ${st}" style="--land:${land.hue}">
      <span class="gm-dot">${st === 'done' ? '✓' : st === 'now' ? land.icon : s + 1}</span>
      <span class="gm-nl"><b>第 ${s + 1} 關・${land.name}</b><small>${cnt} 題${st === 'done' ? '' : st === 'now' ? '・現在這關' : ''}</small>${st === 'done' ? starsHtml(stars[s]) : ''}</span>
      ${st === 'now' ? '<span class="gm-me" aria-hidden="true">🧒</span>' : ''}
    </li>`);
  }
  nodes.push(`<li class="gm-node goal"><span class="gm-dot">🏆</span><span class="gm-nl"><b>終點寶箱</b><small>${esc(bossNote || '答錯的字會變成魔王，打倒它就通關')}</small></span></li>`);
  return `<ol class="gm-map" aria-label="闖關地圖">${nodes.join('')}</ol>`;
}

// 五種遊戲的介紹（地圖頁下方）
export function gamesLegend(only) {
  const ids = only?.length ? Object.keys(GAMES).filter(id => only.includes(id)) : Object.keys(GAMES);
  return `<div class="gm-legend">${ids.map(id => `<span>${GAMES[id].icon} ${GAMES[id].name}</span>`).join('')}</div>`;
}

// ── 題目主體 ──
// ctx：{w, opts:[{label}], hint, example}，w 是 {en, zh, pos}
export function questionHtml(game, ctx) {
  const { w } = ctx;
  const speakBtn = cls => `<button type="button" class="tk-speak ${cls || 'sm'}" aria-label="聽發音" onclick="taskSpeak()">${SPEAK}</button>`;
  if (game === 'balloon') {
    return `<div class="tk-q">這個字的意思是？</div>
      <div class="tk-qw"><h1 class="num">${esc(w.en)}</h1>${speakBtn()}</div>
      <div class="tk-opts gm-balloons">${ctx.opts.map((o, i) => `<button type="button" class="tk-opt gm-balloon" style="--i:${i}" onclick="taskPick(${i})"><span>${esc(o.label)}</span></button>`).join('')}</div>`;
  }
  if (game === 'listen') {
    return `<div class="tk-q">聽發音，這個字的意思是？</div>
      <div class="gm-radar">${speakBtn('gm-radar-btn')}
        <div class="gm-secret"><h1 class="num" data-word hidden>${esc(w.en)}</h1><button type="button" class="gm-peek" onclick="taskPeekWord()">聽不到嗎？顯示單字</button></div></div>
      <div class="tk-opts gm-cards">${ctx.opts.map((o, i) => `<button type="button" class="tk-opt" onclick="taskPick(${i})"><span>${esc(o.label)}</span></button>`).join('')}</div>`;
  }
  if (game === 'chest') {
    return `<div class="tk-q">哪一個英文是這個意思？</div>
      <div class="tk-qw"><h1 class="zh">${esc(w.zh)}</h1></div>
      <div class="tk-opts gm-chests">${ctx.opts.map((o, i) => `<button type="button" class="tk-opt gm-chest" onclick="taskPick(${i})"><i class="gm-lid" aria-hidden="true"></i><span lang="en">${esc(o.label)}</span></button>`).join('')}</div>`;
  }
  if (game === 'blocks') {
    return `<div class="tk-q">聽整個單字，把積木排成完整單字</div>
      <div class="tk-qw"><h1 class="zh">${esc(w.zh)}</h1>${speakBtn()}</div>
      <div class="gm-build" data-build></div>`;
  }
  // spell：國小用字母寶石，國中高中打字
  if (ctx.tiles) {
    return `<div class="tk-q">點字母寶石，拼出這個英文單字${ctx.pos ? '（' + esc(w.pos) + '）' : ''}</div>
      <div class="tk-qw"><h1 class="zh">${esc(w.zh)}</h1></div>
      ${ctx.example || ''}
      <div class="gm-build" data-build></div>`;
  }
  return `<div class="tk-q">拼出這個英文單字${ctx.pos ? '（' + esc(w.pos) + '）' : ''}</div>
    <div class="tk-qw"><h1 class="zh">${esc(w.zh)}</h1></div>
    ${ctx.hint ? `<div class="tk-hint">提示 <b>${esc(ctx.hint)}</b> 共 ${w.en.length} 個字母</div>` : ''}
    ${ctx.example || ''}
    <div class="gm-wand"><input id="tk-fill" class="tk-input" type="text" inputmode="text" placeholder="輸入英文" aria-label="輸入英文單字" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" onkeydown="if(event.key==='Enter'){event.preventDefault();taskFill();}"></div>
    <button type="button" class="tk-btn gm-cast" id="tk-fill-btn" onclick="taskFill()">✨ 確定</button>`;
}

// 點選式作答（拼字積木、字母寶石）：pieces 是要排的塊；slots 給字母寶石用，顯示格子和固定字元。
// onSubmit(answerString) 只會被呼叫一次。回傳 {lock(ok)} 讓外面標對錯。
export function mountBuilder(box, { pieces, slots = null, kind = 'blocks', speak = null }, onSubmit) {
  const picked = [];   // pool 的索引
  let done = false;
  const need = slots ? slots.filter(s => !s.fixed).length : pieces.length;
  box.innerHTML = `<div class="gm-slots ${kind}" aria-label="你排的答案"></div>
    <div class="gm-pool ${kind}" aria-label="${kind === 'blocks' ? '拼字積木' : '字母寶石'}"></div>
    <div class="gm-acts"><button type="button" class="tk-btn line gm-undo">⌫ 退一格</button><button type="button" class="tk-btn gm-check" disabled>確定</button></div>`;
  const slotEl = box.querySelector('.gm-slots'), poolEl = box.querySelector('.gm-pool'), check = box.querySelector('.gm-check'), undo = box.querySelector('.gm-undo');
  const btn = (text, cls, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; b.setAttribute('aria-label', label); b.disabled = done; b.onclick = fn; return b; };
  const answer = () => slots ? tilesAnswer(slots, picked.map(i => pieces[i])) : picked.map(i => pieces[i]).join('');
  const render = () => {
    if (slots) {
      let k = 0;
      const cells = slots.map(s => {
        if (s.fixed) { const sp = document.createElement('span'); sp.className = s.ch === ' ' ? 'gm-gap' : 'gm-fix'; sp.textContent = s.ch === ' ' ? '' : s.ch; return sp; }
        const at = k++, i = picked[at];
        if (i === undefined) { const e = document.createElement('span'); e.className = 'gm-cell' + (at === picked.length ? ' next' : ''); return e; }
        return btn(pieces[i], 'gm-cell full', `拿掉 ${pieces[i]}`, () => { if (!done) { picked.splice(at, 1); sfx.play('tap'); render(); } });
      });
      slotEl.replaceChildren(...cells);
    } else {
      const cells = picked.map((i, at) => btn(pieces[i], 'gm-piece in c' + (i % 6), `拿掉 ${pieces[i]}`, () => { if (!done) { picked.splice(at, 1); sfx.play('tap'); render(); } }));
      if (!picked.length) { const p = document.createElement('span'); p.className = 'gm-empty'; p.textContent = '點下面的積木，排成完整單字'; cells.push(p); }
      slotEl.replaceChildren(...cells);
    }
    poolEl.replaceChildren(...pieces.map((t, i) => {
      const used = picked.includes(i);
      const b = btn(t, (slots ? 'gm-gem' : 'gm-piece') + ' c' + (i % 6) + (used ? ' used' : ''), used ? t + '（已放）' : `放入 ${t}`, () => {
        if (done || picked.includes(i) || picked.length >= need) return;
        picked.push(i); sfx.play('tap'); render();
        if (picked.length === need) check.focus({ preventScroll: true });
      });
      if (used) b.disabled = true;
      return b;
    }));
    check.disabled = done || picked.length !== need;
    undo.disabled = done || !picked.length;
  };
  undo.onclick = () => { if (!done && picked.length) { picked.pop(); sfx.play('tap'); render(); } };
  check.onclick = () => { if (done || picked.length !== need) return; done = true; render(); onSubmit(answer()); };
  render();
  if (speak) speak();
  return {
    lock(ok) {
      done = true; render();
      slotEl.classList.add(ok ? 'ok' : 'no');
      box.querySelector('.gm-acts').hidden = true;
    },
  };
}

// 答對時的小特效：在 anchor 附近冒出文字（+10、命中！）和碎片。
export function burst(anchor, text, { color = '#17663A', pieces = 10 } = {}) {
  if (!anchor?.getBoundingClientRect) return;
  const host = anchor.closest('#s-task') || document.body;
  const r = anchor.getBoundingClientRect(), hr = host.getBoundingClientRect();
  const x = r.left - hr.left + r.width / 2, y = r.top - hr.top + host.scrollTop + r.height / 2;
  const wrap = document.createElement('div');
  wrap.className = 'gm-fx'; wrap.style.left = x + 'px'; wrap.style.top = y + 'px'; wrap.setAttribute('aria-hidden', 'true');
  if (text) { const t = document.createElement('b'); t.textContent = text; t.style.color = color; wrap.appendChild(t); }
  const colors = ['#FFB703', '#FB5607', '#3A86FF', '#8338EC', '#06D6A0', '#FF006E'];
  for (let i = 0; i < pieces; i++) {
    const p = document.createElement('i');
    const a = (Math.PI * 2 * i) / pieces + Math.random() * .5, d = 40 + Math.random() * 40;
    p.style.setProperty('--dx', Math.cos(a) * d + 'px'); p.style.setProperty('--dy', Math.sin(a) * d + 'px');
    p.style.background = colors[i % colors.length];
    wrap.appendChild(p);
  }
  host.appendChild(wrap);
  setTimeout(() => wrap.remove(), 900);
}

// 通關彩帶
export function confetti(host, n = 36) {
  if (!host) return;
  const box = document.createElement('div'); box.className = 'gm-confetti'; box.setAttribute('aria-hidden', 'true');
  const colors = ['#FFB703', '#FB5607', '#3A86FF', '#8338EC', '#06D6A0', '#FF006E'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * .6).toFixed(2) + 's';
    p.style.setProperty('--r', Math.round(Math.random() * 720 - 360) + 'deg');
    box.appendChild(p);
  }
  host.appendChild(box);
  setTimeout(() => box.remove(), 3200);
}

export { starsHtml };
