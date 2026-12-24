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

// 同一批裡意思相同的字，拼哪一個都算對
export function spellingOptions(target, batch = []) {
  const meaning = glossKey(target.zh), keys = new Set(spellingVariants(target.en));
  if (meaning) for (const w of batch) if (glossKey(w.zh) === meaning) spellingVariants(w.en).forEach(k => keys.add(k));
  return keys;
}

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
