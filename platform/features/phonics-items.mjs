// 自然拼讀每一站的出題（純函式，不碰畫面和存檔）。每一堂開哪些站、每站用哪些字，照 data/phonics-lessons.mjs（百宏自然拼讀課程）。
// 題目物件只放作答需要的東西；陌生字救援只有 key 和字母數（len），答案另外用 rescueSecret 拿。
// 出題要「同一堂每次都一樣的題目 key」（接續狀態靠 key 對得上），只有選項順序是亂的（存在接續狀態 opts 裡）。
import { shuffle } from '../core/dom.mjs';
import { phonicsLesson, phonicsWordId } from '../data/phonics-lessons.mjs';
import { spellingChunks, graphemeSound, letterSound } from './phonics-sounds.mjs';
import { hasHomophone } from './homophones.mjs';

export const PER_STATION = 4;
const FILL = 'bdfghjklmnprstvwz';
const VOW = 'aeiou';

// lesson：{ n, words:[這一堂字卡的單字], extra:{ swap:[{en,zh}], rescue:[{en,zh}] }, data?:phonicsLesson(n) }
const extra = lesson => lesson.extra || {};
// 同音字（P1 複驗）：聽了再拼、聽了再選的題目，這個字有同音字時帶中文語境 context＝{zh}（畫面在作答前顯示，只收原本的拼法）；
//   沒有中文可以給就 unscored＝'homophone'（只練習、不計分，同音的拼法也算對）。
const zhOf = (lesson, en) => { const k = String(en).toLowerCase(), w = (lesson.words || []).find(x => String(x.en).toLowerCase() === k) || (extra(lesson).swap || []).find(x => String(x.en).toLowerCase() === k); return (w && w.zh) || ''; };
function withContext(lesson, en, item) {
  if (!hasHomophone(en)) return item;
  const zh = zhOf(lesson, en);
  return zh ? { ...item, homophone: true, context: { zh } } : { ...item, homophone: true, unscored: 'homophone' };
}
const dataOf = lesson => lesson.data || phonicsLesson(lesson.n) || { skills: {} };
const oneLetterApart = (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
// 平均挑：一堂有 26 個字母時，四題分散開（a、g、m、s），每次一樣
const spread = (list, k) => (list.length <= k ? list.slice() : Array.from({ length: k }, (_, i) => list[Math.floor(i * list.length / k)]));

// 拼字用的字母盤：整堂共用一盤（照字母排），所以看字母盤猜不出是哪個字
export function letterBank(lesson) {
  const sk = dataOf(lesson).skills || {};
  const all = [...lesson.words.map(w => w.en), ...(sk.blend || []), ...(extra(lesson).swap || []).map(x => x.en), ...(extra(lesson).rescue || []).map(x => x.en)].join('').toLowerCase();
  const set = new Set(all.replace(/[^a-z]/g, ''));
  for (const c of FILL) { if (set.size >= 14) break; set.add(c); }
  return [...set].sort();
}

// 陌生字救援的答案只放在這裡（不放進題目物件、畫面或接續狀態），答完才拿出來顯示
export function rescueSecret(lesson, key) {
  const m = /^r(\d+)$/.exec(String(key || ''));
  const x = m && (extra(lesson).rescue || [])[+m[1]];
  const ch = x && spellingChunks(x.en);
  return ch ? { en: x.en, zh: x.zh || '', sounds: ch.map(s => s.id) } : null;
}

// 拆音節（口語音節，不是拼字切塊）：只考聽到幾拍。口語音節＝唸的拍子（原課程的聽音拍節，和 VocabMaster、字卡的唸音節一樣：ba・na・na）。
//   platform-11：以前把拼讀規則的切法（ba|nan|a）和唸音切法都當口語音節的答案；拼讀規則的切法現在是另外一站「拼字切塊」（cut）。
export const beatOptions = n => Array.from({ length: Math.max(4, n) }, (_, i) => i + 1);
export const spokenBeatItem = (en, parts) => ({ beats: parts.length, spoken: parts.join('|').toLowerCase(), options: beatOptions(parts.length) });
const BUILD = {
  // 字母名還是字母音：兩個聲音（字母名用瀏覽器語音唸大寫字母，字母音只走授權錄音），選出字母音
  name: (L, sk, rand) => spread([...(sk.name?.letters || '')], PER_STATION).map(c => ({ key: 'n-' + c, letter: c, options: shuffle(['sound', 'name'], rand), sounds: [letterSound(c)] })),
  // 字母音辨識：第 1 段聽字選開頭字母；第 2 段選第一個子音；子音組合那幾堂選開頭（或結尾）是哪一組
  listen: (L, sk, rand) => {
    const li = sk.listen;
    if (!li) return [];
    const pool = [...li.opts];
    if (li.kind !== 'cluster') for (const c of FILL) if (pool.length < 8 && !pool.includes(c)) pool.push(c);
    return li.items.slice(0, PER_STATION).map(([en, g, pos]) => {
      const others = shuffle(pool.filter(x => x !== g), rand).slice(0, 2), options = shuffle([g, ...others], rand);
      return withContext(L, en, { key: phonicsWordId(en), wid: phonicsWordId(en), pos, answer: g, options, sounds: options.map(o => (li.kind === 'letter' && VOW.includes(o) ? letterSound(o) : graphemeSound(o))) });
    });
  },
  // 拼讀列車：一塊一塊（拼字切塊）播音；cars＝每一塊亮哪幾節車廂（字母位置），字尾 e 這種不發音的字母跟著它那一塊亮
  blend: (L, sk) => (sk.blend || []).filter(en => spellingChunks(en) && en.length <= 7).slice(0, PER_STATION)
    .map(en => { const ch = spellingChunks(en); return withContext(L, en, { key: phonicsWordId(en), wid: phonicsWordId(en), len: en.length, sounds: ch.map(s => s.id), cars: chunkCars(en, ch) }); }),
  swap: L => {
    const chain = (extra(L).swap || []).map(x => x.en.toLowerCase()), out = [];
    for (let i = 1; i < chain.length && out.length < PER_STATION; i++) {
      if (oneLetterApart(chain[i - 1], chain[i])) out.push(withContext(L, chain[i], { key: 's' + i, from: chain[i - 1], to: chain[i], sounds: [] }));
      else break;
    }
    return out;
  },
  // 拼法分類：每一類輪流挑字（字卡的字先挑）。spell：聽字（看中文）選拼法；read：看字選唸法（作答後才唸）
  sort: (L, sk) => {
    const so = sk.sort;
    if (!so) return [];
    const deck = new Set(L.words.map(w => w.en)), lists = so.cats.map(([, ws]) => [...ws.filter(w => deck.has(w)), ...ws.filter(w => !deck.has(w))]);
    const out = [];
    for (let i = 0; out.length < PER_STATION && lists.some(l => l.length > i); i++) {
      lists.forEach((l, c) => { if (l[i] && out.length < PER_STATION) out.push({ key: 'o-' + phonicsWordId(l[i]), wid: phonicsWordId(l[i]), answer: c, options: so.cats.map(x => x[0]), mode: so.mode, title: so.title, sounds: [] }); });
    }
    return out;
  },
  // 拆音節（口語音節）：聽整個字，選幾拍（作答前畫面上沒有這個字）。題目 key 用 b-（以前切字母的 y- 是另一種題目）
  syll: (L, sk) => (sk.syll || []).slice(0, PER_STATION).map(({ en, spokenSyllables }) => ({ key: 'b-' + phonicsWordId(en), wid: phonicsWordId(en), ...spokenBeatItem(en, spokenSyllables), sounds: [] })),
  // 拼字切塊（照拼讀規則切，判斷母音唸長還是短）：看字，點字母中間的縫切開；只收拼讀規則的切法（ba|nan|a），不是唸的拍子
  cut: (L, sk) => (sk.cut || []).slice(0, PER_STATION).map(({ en, ruleChunks }) => ({ key: 'k-' + phonicsWordId(en), wid: phonicsWordId(en), len: en.length, answers: [ruleChunks.join('|').toLowerCase()],
    spoken: ((sk.syll || []).find(x => x.en === en)?.spokenSyllables || []).join('|').toLowerCase(), sounds: [] })),
  dict: (L, sk) => (sk.dict || []).slice(0, PER_STATION).map(en => withContext(L, en, { key: 'd-' + phonicsWordId(en), wid: phonicsWordId(en), sounds: [] })),
  // 陌生字救援答完才給中文，有同音字的陌生字沒有語境可以分：沒有同音字的先出，不夠才出有同音字的（不計分，同音的拼法也算對）
  check: L => {
    const all = (extra(L).rescue || []).map((x, i) => ({ i, ch: spellingChunks(x.en), len: x.en.length, homo: hasHomophone(x.en) })).filter(x => x.ch);
    const pick = new Set([...all.filter(x => !x.homo), ...all.filter(x => x.homo)].slice(0, PER_STATION).map(x => x.i));
    return all.filter(x => pick.has(x.i)).map(x => (x.homo ? { key: 'r' + x.i, len: x.len, unscored: 'homophone' } : { key: 'r' + x.i, len: x.len }));
  },
};

// 拼字切塊對到字母位置：[[0], [1, 3], [2]]（cake：c｜a_e｜k——a_e 這一塊寫成 a，亮 a 和後面不發音的字尾 e）。
//   不發音、沒有自己一塊的字母跟著前一塊亮。對不上就回傳 null（畫面照順序一格一格亮）。
export function chunkCars(en, chunks) {
  if (!Array.isArray(chunks)) return null;
  const w = String(en).toLowerCase(), used = new Set(), out = [];
  let i = 0;
  for (const { g, id } of chunks) {
    while (used.has(i)) i++;
    const s = String(g).toLowerCase();
    let at = i;
    while (at < w.length && w.slice(at, at + s.length) !== s && at - i < 2) at++;
    if (w.slice(at, at + s.length) !== s) return null;
    if (at > i && out.length) for (let k = i; k < at; k++) out[out.length - 1].push(k);   // 不發音的字母跟著前一塊
    const pos = Array.from({ length: s.length }, (_, k) => at + k);
    const split = /^pattern-[a-z]+_([a-z]+)(?:-|$)/.exec(id || '');
    if (split) { const j = w.indexOf(split[1], at + s.length); if (j < 0) return null; for (let k = 0; k < split[1].length; k++) { pos.push(j + k); used.add(j + k); } }
    out.push(pos); i = at + s.length;
  }
  for (let k = i; k < w.length; k++) if (!used.has(k) && out.length) out[out.length - 1].push(k);
  return out;
}

export function buildItems(skill, lesson, rand = Math.random) {
  const f = BUILD[skill];
  return f ? f(lesson, dataOf(lesson).skills || {}, rand) : [];
}

// 題目用到的字母音（計分要看這些音有沒有確認）
export const itemSounds = (skill, lesson, item) => (skill === 'check' ? (rescueSecret(lesson, item.key)?.sounds || []) : item.sounds || []);
