#!/usr/bin/env node
// 找出字庫裡有同音字的字，寫成 platform/data/homophones.mjs（聽寫、聽音拼字、聽音選字用）。
// 來源：CMU Pronouncing Dictionary（cmudict，公有領域；npm 套件 cmu-pronouncing-dictionary@3 的 index.js，約 13 萬 4 千字，北美發音）。
//   兩個字的任何一種發音（去掉重音數字）完全一樣，就是同音字的候選。
// cmudict 裡有很多人名、縮寫、字母名、外文和方言弱讀，所以候選要經過人工核對：
//   只有「字庫裡的字」或 KEEP（人工核對過的一般英文字）才算數；DROP_PAIRS 是發音表裡有、但一般唸法不同音的組合（弱讀、方言）。
//   候選先用 wordfreq（Python 套件，zipf 詞頻）排序給人看，詞頻不寫進資料；KEEP 是看過以後決定的。
//   VARIANTS：同一個字的不同拼法（美式、英式），聽寫兩種都算對，不用看中文。
// 字庫：platform/data/phonics-lessons.mjs 全部 40 堂用到的字（字庫、單元、字卡、換音、陌生字、拼法分類、各站）＋合成課本的字（synthetic-seed.mjs）。
// 用法：node tools/find-homophones.mjs <cmu-pronouncing-dictionary 的 index.js>
import fs from 'fs';
import path from 'path';
import { pathToFileURL, fileURLToPath } from 'url';

const CMU = process.argv[2];
if (!CMU) { console.error('用法：node tools/find-homophones.mjs <cmu-pronouncing-dictionary/index.js>'); process.exit(2); }
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(REPO, 'platform', 'data', 'homophones.mjs');
const { dictionary } = await import(pathToFileURL(path.resolve(CMU)).href);
const { PHONICS_DATA } = await import(pathToFileURL(path.join(REPO, 'platform/data/phonics-lessons.mjs')).href);
const { WORDS } = await import(pathToFileURL(path.join(REPO, 'platform/data/synthetic-seed.mjs')).href);

// 人工核對過、算是一般英文的同音字（不在字庫裡、但學生可能拼出來的字）
const KEEP = new Set(`aunt eight acts axe bale banned beech bare beet belle been byte bloc bowled borne billed butt buy bye capitol cache sell cheque
  sight site chord caught cosy damn days dew due ate aye feat fined flee flour four fore fir forte gait jean grey hale haul hey heard high holed whole
  inn genes quay lead lessen lite lode maid made male mail mane main magnate matte meet meat mite might mined knight know knows knot won pale pail
  pane pee pair peak pi plain poll reign rein reigned reed red read reel rite write rode road route rows roe sac sale sail sea see scene cent scent
  sighed cite sync sew sow sum some son suite tale tail tee thee their tic tied too two to towed toe trey vane vein whale wail weight weighted waive
  weigh whey wee week weak ware wear witch whine whit would wood yolk yew our lei bee be heal heel i eye fur flea rowed bawl hoarse hoes jamb lain
  lye leek maul meddle neigh knead kneed pare peal plumb rayed wreak wring vise whet wile ewe yore serf teem toed tolled cheep`.split(/\s+/).filter(Boolean));
// 發音表裡同音、但一般唸法不同（弱讀、方言、外語讀法）：不算
const DROP_PAIRS = new Set(['for>fur', 'for>fir', 'fur>for', 'when>win', 'win>when', 'bun>been', 'nice>niece', 'are>or', 'ax>acts']);
// 同一個字的不同拼法：聽寫兩種都算對
const VARIANT_PAIRS = [['ax', 'axe'], ['cozy', 'cosy'], ['gray', 'grey']];

const bank = new Set();
const add = en => { const k = String(en || '').toLowerCase(); if (/^[a-z]+$/.test(k)) bank.add(k); };
WORDS.forEach(w => add(w.en));
for (const L of PHONICS_DATA) {
  L.deck.forEach(add); (L.unitWords || []).forEach(x => add(x[0])); L.words.forEach(x => add(x[0]));
  const sk = L.skills || {};
  (sk.swap || []).forEach(x => add(x[0])); (sk.check || []).forEach(x => add(x[0])); ((sk.sort || {}).cats || []).forEach(c => c[1].forEach(add));
  ((sk.listen || {}).items || []).forEach(x => add(x[0])); (sk.blend || []).forEach(add); (sk.syll || []).forEach(x => add(x.en)); (sk.dict || []).forEach(add);
}
const strip = p => p.replace(/[0-9]/g, '');
const byPron = new Map(), prons = new Map();
for (const [k, p] of Object.entries(dictionary)) {
  const w = k.replace(/\(\d+\)$/, '');
  if (!/^[a-z]+$/.test(w)) continue;
  const s = strip(p);
  if (!byPron.has(s)) byPron.set(s, new Set()); byPron.get(s).add(w);
  if (!prons.has(w)) prons.set(w, new Set()); prons.get(w).add(s);
}
const variant = new Set(VARIANT_PAIRS.flatMap(([a, b]) => [`${a}>${b}`, `${b}>${a}`]));
const H = {}, V = {};
let skipped = 0;
for (const w of [...bank].sort()) {
  const out = new Set();
  for (const p of prons.get(w) || []) for (const x of byPron.get(p)) {
    if (x === w) continue;
    if (variant.has(`${w}>${x}`)) { (V[w] = V[w] || []).includes(x) || V[w].push(x); continue; }
    if ((bank.has(x) || KEEP.has(x)) && !DROP_PAIRS.has(`${w}>${x}`) && !(x.length === 1 && x !== 'i')) out.add(x); else skipped++;
  }
  if (out.size) H[w] = [...out].sort();
}
// 對稱：a 和 b 同音，b 也和 a 同音（b 在字庫裡才寫）
for (const [w, xs] of Object.entries(H)) for (const x of xs) if (bank.has(x)) { const s = new Set(H[x] || []); s.add(w); H[x] = [...s].sort(); }
const sorted = Object.fromEntries(Object.keys(H).sort().map(k => [k, H[k]]));
fs.writeFileSync(OUT, `// 字庫裡有同音字的字（由 tools/find-homophones.mjs 產生，不要直接改）。
// 來源：CMU Pronouncing Dictionary（公有領域，北美發音）；同音字候選再經人工核對（只收字庫裡的字和一般英文字，人名、縮寫、字母名、外文、弱讀不算）。
// HOMOPHONES：英文（小寫）→ 同音的其他拼法。VARIANTS：同一個字的不同拼法（美式、英式），聽寫兩種都算對。
export const HOMOPHONES = Object.freeze(${JSON.stringify(sorted, null, 0).replace(/\],"/g, '],\n  "').replace(/^\{/, '{\n  ').replace(/\}$/, '\n}')});
export const VARIANTS = Object.freeze(${JSON.stringify(V)});
`);
console.log(`字庫 ${bank.size} 字，有同音字 ${Object.keys(sorted).length} 字（同一個字的不同拼法 ${Object.keys(V).length} 字；略過 ${skipped} 個發音表候選）→ ${path.relative(REPO, OUT)}`);
