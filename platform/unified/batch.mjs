// 自己練習的「一批」：一次幾個字由學生自己填，選的字全部練過一輪才會重複。
export const BATCH = { max: 50, free: 8, mix: 10 };
// 填的數字 → 1～50 的整數；沒填或看不懂就用預設
export function batchSize(v, def) { const n = Math.floor(Number(v)); return v === '' || v == null || !Number.isFinite(n) ? def : Math.min(BATCH.max, Math.max(1, n)); }
// items：[{id, u:哪一課, r:先後（小的先）}]；done：這一輪練過的；first：指定這一批（剛看完字卡的字）
//   mix：每一課輪流出字；不是 mix 就照 r 選，選好再排回教材的順序
export function nextBatch(items, { n, done = [], first = null, mix = false, rnd = Math.random } = {}) {
  const no = new Set(done), rest = items.filter(i => !no.has(i.id)); let now;
  if (first) { const f = new Set(first); now = rest.filter(i => f.has(i.id)); }
  else if (!mix) { const pick = new Set(rest.map((x, j) => [x, j]).sort((a, b) => a[0].r - b[0].r || a[1] - b[1]).slice(0, n).map(x => x[0])); now = rest.filter(i => pick.has(i)); }
  else {
    const by = new Map(); for (const x of rest.map(x => [x, rnd()]).sort((a, b) => a[0].r - b[0].r || a[1] - b[1]).map(x => x[0])) if (by.has(x.u)) by.get(x.u).push(x); else by.set(x.u, [x]);
    now = []; while (now.length < Math.min(n, rest.length)) for (const q of by.values()) if (q.length && now.length < n) now.push(q.shift());
  }
  return { now: now.map(i => i.id), left: rest.length - now.length };
}
