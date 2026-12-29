// QR code（純函式，不連任何外部服務）。只做卡片用得到的：位元組模式、容錯 M、版本 1～6（最多 106 個英數字的網址）。
//   qrMatrix(文字) → 二維陣列，1＝黑。qrSvg(文字) → 可以放進網頁的 SVG，四周留 4 格白邊。
const SIZE = [0, [16, 10, 1], [28, 16, 1], [44, 26, 1], [64, 18, 2], [86, 24, 2], [108, 16, 4]];   // 版本：[資料碼字, 每塊容錯碼字, 幾塊]
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x << 1 ^ (x > 127 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
const gen = n => { let g = [1]; for (let i = 0; i < n; i++) { const h = [...g, 0]; g.forEach((c, j) => { h[j + 1] ^= mul(c, EXP[i]); }); g = h; } return g; };
const ecc = (d, n) => { const g = gen(n), r = [...d, ...Array(n).fill(0)]; for (let i = 0; i < d.length; i++) { const c = r[i]; if (c) g.forEach((x, j) => { r[i + j] ^= mul(x, c); }); } return r.slice(d.length); };
const MASK = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + (c / 3 | 0)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];

function codewords(bytes, v) {
  const [cap, n, blocks] = SIZE[v], bits = []; const put = (x, k) => { for (let i = k - 1; i >= 0; i--) bits.push(x >> i & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8)); put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let i = 0; data.length < cap; i++) data.push(i % 2 ? 17 : 236);
  const len = cap / blocks, D = Array.from({ length: blocks }, (_, i) => data.slice(i * len, (i + 1) * len)), E = D.map(d => ecc(d, n)), out = [];
  for (let i = 0; i < len; i++) D.forEach(d => out.push(d[i])); for (let i = 0; i < n; i++) E.forEach(e => out.push(e[i])); return out;
}
// 評分：同色連續、2×2 同色、像定位點的排列、黑白比例；分數最低的遮罩最好掃
function penalty(m) {
  const n = m.length; let p = 0, dark = 0; const lines = [...m, ...m.map((_, c) => m.map(r => r[c]))];
  for (const l of lines) { let run = 1; for (let i = 1; i <= n; i++) if (i < n && l[i] === l[i - 1]) run++; else { if (run > 4) p += run - 2; run = 1; } const s = l.join(''); for (let i = 0; i + 11 <= n; i++) { const x = s.slice(i, i + 11); if (x === '10111010000' || x === '00001011101') p += 40; } }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { dark += m[r][c]; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3; }
  return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
}
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))], v = SIZE.findIndex((s, i) => i && s[0] - 2 >= bytes.length); if (!bytes.length || v < 1) throw new Error('網址太長，做不成 QR code');
  const n = 17 + 4 * v, m = Array.from({ length: n }, () => Array(n).fill(0)), fix = m.map(r => r.slice()), set = (r, c, x) => { if (r < 0 || c < 0 || r >= n || c >= n) return; m[r][c] = x ? 1 : 0; fix[r][c] = 1; };
  for (const [R, C] of [[3, 3], [3, n - 4], [n - 4, 3]]) for (let r = -4; r < 5; r++) for (let c = -4; c < 5; c++) { const d = Math.max(Math.abs(r), Math.abs(c)); set(R + r, C + c, d !== 2 && d !== 4); }
  if (v > 1) for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) set(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const format = (g, k) => { let x = k << 10; for (let i = 14; i > 9; i--) if (x >> i & 1) x ^= 0x537 << i - 10; const f = (k << 10 | x) ^ 0x5412, b = i => f >> i & 1;   // 容錯 M＝00，所以前兩位是 0
    for (let i = 0; i < 6; i++) g(i, 8, b(i)); g(7, 8, b(6)); g(8, 8, b(7)); g(8, 7, b(8)); for (let i = 9; i < 15; i++) g(8, 14 - i, b(i)); for (let i = 0; i < 8; i++) g(8, n - 1 - i, b(i)); for (let i = 8; i < 15; i++) g(n - 15 + i, 8, b(i)); g(n - 8, 8, 1); };
  format(set, 0);
  const bits = codewords(bytes, v).flatMap(x => [7, 6, 5, 4, 3, 2, 1, 0].map(i => x >> i & 1)); let k = 0;
  for (let c = n - 1, up = 1; c > 0; c -= 2, up ^= 1) { if (c === 6) c--; for (let i = 0; i < n; i++) for (const x of [c, c - 1]) { const r = up ? n - 1 - i : i; if (!fix[r][x]) m[r][x] = bits[k++] || 0; } }
  let best = null; MASK.forEach((f, j) => { const t = m.map((row, r) => row.map((x, c) => (fix[r][c] ? x : x ^ (f(r, c) ? 0 : 1)))); format((r, c, x) => { t[r][c] = x; }, j); const s = penalty(t); if (!best || s < best.s) best = { s, t }; }); return best.t;
}
export function qrSvg(text, label = 'QR code') {
  const m = qrMatrix(text), n = m.length + 8; let d = ''; m.forEach((row, r) => row.forEach((x, c) => { if (x) d += `M${c + 4} ${r + 4}h1v1h-1z`; }));
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="${String(label).replace(/[&<>"]/g, '')}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
