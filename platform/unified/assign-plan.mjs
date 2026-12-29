// 一次派很多課：一課一項任務，同一次派的綁成一組，成績和點數照舊一課一課算（資料契約、規則都不用改）。
// 編號：第一項 t＋16 碼、x＋同樣 16 碼（和以前一樣）；其他課後面加 -l2、-l3…。
export const groupOf = id => String(id).slice(1).replace(/-l\d+$/, '');
export const partId = (role, gid, used) => {
  for (let n = 1; ; n++) { const id = (role === 'extra' ? 'x' : 't') + gid + (n > 1 ? '-l' + n : ''); if (!used.has(id)) return id; }
};
export const MAX_LESSONS = 10, MAX_DAY_WORDS = 25;   // 一個字考兩題，契約一關最多 50 題
export const perDay = (n, days, min) => (n ? Math.min(n, Math.max(min, Math.ceil(n / days))) : 0);

// ns＝各課要練幾個字（照教材順序）。回傳每一課 {from 第幾天開始, days 練幾天, daily 每天幾個字}。
//   天數夠：一課接一課，字多的課多排幾天。課比天數多：前後幾課排在同一天，每天的字數盡量平均。
export function planParts(ns, days, min) {
  const K = ns.length; if (!K || days < 1) return [];
  if (K <= days) {
    const d = ns.map(() => 1);
    for (let left = days - K; left; left--) { let j = 0; for (let i = 1; i < K; i++) if (ns[i] / d[i] > ns[j] / d[j]) j = i; d[j]++; }
    let from = 0; return ns.map((n, i) => { const x = { from, days: d[i], daily: perDay(n, d[i], min) }; from += d[i]; return x; });
  }
  // best(i,k)：第 i 課以後分成 k 天，最多的那一天最少幾個字
  const memo = new Map(), best = (i, k) => {
    const id = i + '/' + k; if (memo.has(id)) return memo.get(id); let r = null;
    if (k === 1) r = { max: ns.slice(i).reduce((a, b) => a + b, 0), cut: K };
    else { let s = 0; for (let j = i + 1; j <= K - k + 1; j++) { s += ns[j - 1]; const m = Math.max(s, best(j, k - 1).max); if (!r || m < r.max) r = { max: m, cut: j }; } }
    memo.set(id, r); return r;
  };
  const out = []; for (let i = 0, k = days; i < K; k--) { const { cut } = best(i, k); for (; i < cut; i++) out.push({ from: days - k, days: 1, daily: ns[i] }); } return out;
}
// 一天最多幾個字
export const busiest = plan => { const m = {}; for (const p of plan) for (let i = 0; i < p.days; i++) m[p.from + i] = (m[p.from + i] || 0) + p.daily; return Math.max(0, ...Object.values(m)); };

// 選好的教材 → 各課要派的字。lessons：[{key, texts:[{key, ids}]}]（照教材順序）；role：教材 → main／extra；off：不要的字；taken：已經做完的課用掉的字
//   同一個字只派一次：主教材先算，前面的課先算。回傳 [{role, lesson, texts:[{key, ids 這裡列的字, dup 別處已經有的字}], words, unitIds}]
export function assignParts(lessons, role, off = new Set(), taken = []) {
  const seen = new Set(taken), out = [];
  for (const r of ['main', 'extra']) for (const l of lessons) {
    const texts = l.texts.filter(t => role.get(t.key) === r).map(t => { const ids = t.ids.filter(i => !seen.has(i)), dup = t.ids.filter(i => seen.has(i)); ids.forEach(i => seen.add(i)); return { key: t.key, ids, dup }; });
    if (!texts.length) continue;
    const keep = texts.map(t => ({ key: t.key, ids: t.ids.filter(i => !off.has(i)) })).filter(t => t.ids.length);
    out.push({ role: r, lesson: l.key, texts, words: keep.flatMap(t => t.ids), unitIds: keep.map(t => t.key) });
  }
  return out;
}
