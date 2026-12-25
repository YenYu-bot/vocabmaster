// 單字比對規則，照 VocabMaster app.js 的 spellingKey、glossKey、spellingOptions、meaningChoices、taskHint。
import { shuffle } from './dom.mjs';
import { sameSound, variantsOf } from '../features/homophones.mjs';

export const spellingKey = v => String(v ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
export const glossKey = v => String(v ?? '').normalize('NFKC').replace(/\s+/gu, '');

// 「color / colour」任一種拼法都算對，整串照打也算對；同一個字的美式、英式拼法（ax／axe，data/homophones.mjs VARIANTS）也算對
export function spellingVariants(value) {
  const key = spellingKey(value);
  if (!key) return [];
  const parts = key.includes('/') ? key.split('/').map(p => p.trim()).filter(Boolean) : [];
  return [...new Set([key, ...parts, ...[key, ...parts].flatMap(variantsOf)])];
}

// 看中文拼英文，哪些拼法算對（platform-12 資料契約，YenYu 12/24：同義答案由老師明確設定，或照例句語境判）：
//   用契約的字（字上有 accept 清單，可以是空的）：只收這個字（和它的拼法變體）＋老師設定的 accept；同一批裡中文一樣的別的字不算。
//   舊資料（字上沒有 accept）照舊：同一批裡意思相同的字，拼哪一個都算對（VocabMaster 原本的規則）。
//   sentence＝題目有顯示例句：照例句判，只收例句裡的那個字；accept 裡標 {en, inSentence:true} 的才另外算對。
export function acceptedSpellings(target, { batch = [], sentence = false } = {}) {
  const keys = new Set(spellingVariants(target.en));
  if (Array.isArray(target.accept)) {
    for (const a of target.accept) { const e = typeof a === 'string' ? { en: a, inSentence: false } : a; if (e && (!sentence || e.inSentence === true)) spellingVariants(e.en).forEach(k => keys.add(k)); }
    return keys;
  }
  if (sentence) return keys;
  const meaning = glossKey(target.zh);
  if (meaning) for (const w of batch) if (glossKey(w.zh) === meaning) spellingVariants(w.en).forEach(k => keys.add(k));
  return keys;
}
export const spellingOptions = (target, batch = [], opts = {}) => acceptedSpellings(target, { ...opts, batch });

// 選意思：選項的中文不能重複，不然會有兩個都對；選項裡也不能有兩個同音字（聽音選意思時聽到的音兩個都對，P1 複驗）
export function meaningChoices(target, pool, rand = Math.random) {
  const used = new Set([glossKey(target.zh)]), others = [];
  for (const w of shuffle(pool.filter(x => x.id !== target.id), rand)) {
    const k = glossKey(w.zh);
    if (!k || used.has(k)) continue;
    if ([target, ...others].some(o => sameSound(o.en, w.en) || spellingKey(o.en) === spellingKey(w.en))) continue;
    used.add(k); others.push(w);
    if (others.length === 3) break;
  }
  return shuffle([target, ...others], rand);
}

// 長字給頭尾提示（8 個字母以上）
export function spellHint(word) {
  const len = word.length; if (len <= 7) return '';
  const a = len >= 11 ? 3 : 2, b = len >= 11 ? 2 : 1;
  return word.slice(0, a) + ' ' + '_ '.repeat(len - a - b) + word.slice(-b);
}

// A bare English prompt cannot tell which sense of the same spelling is intended.
export const hasDistinctSense = (target, pool) => pool.some(w => w.id !== target.id && spellingKey(w.en) === spellingKey(target.en) && glossKey(w.zh) && glossKey(w.zh) !== glossKey(target.zh));
