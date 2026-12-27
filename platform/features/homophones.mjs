// 同音字（純函式）：資料在 data/homophones.mjs（tools/find-homophones.mjs 用 CMU 發音表產生、人工核對）。
// 規則（YenYu 2026-12-24 P1 複驗）：聽了再拼的題目（聽寫、拼讀列車、換音列車、字母音辨識、打字拼字），這個字有同音字時要給中文語境，
//   有語境就只收原本的拼法；沒有語境可以分（沒有中文，或陌生字救援這種答完才給中文的題目）就不計分，同音的拼法也算對。
//   聽音選字、聽音選意思、看英文選中文的選項不能同時有兩個同音字。同一個字的不同拼法（ax／axe）兩種都算對，不算同音字。
import { HOMOPHONES as BASE, VARIANTS } from '../data/homophones.mjs';
import { MORE_GROUPS } from '../data/homophones-more.mjs';

const HOMOPHONES = { ...BASE };
for (const g of MORE_GROUPS) for (const w of g) HOMOPHONES[w] = [...new Set([...(HOMOPHONES[w] || []), ...g.filter(x => x !== w)])];

const key = en => String(en ?? '').trim().toLowerCase();
export const homophonesOf = en => (HOMOPHONES[key(en)] || []).slice();
export const hasHomophone = en => (HOMOPHONES[key(en)] || []).length > 0;
export const variantsOf = en => (VARIANTS[key(en)] || []).slice();
// 兩個字同音（不同拼法）
export const sameSound = (a, b) => { const x = key(a), y = key(b); return x !== y && (HOMOPHONES[x] || []).includes(y); };
export const HOMOPHONE_NOTE = '這個字有同音字（唸起來一樣、拼法不同），這一題沒有中文或句子可以分辨，只練習、不計成績；同音的拼法也算對。';
export const CONTEXT_NOTE = '有同音字，照這個意思拼';
