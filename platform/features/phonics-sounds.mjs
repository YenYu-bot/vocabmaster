// 字母音、子音組合的聲音 ID（對應 ui/audio.mjs 的授權錄音清單）和「這一題能不能計分」的規則。純函式。
// 規則（YenYu 2026-12-24）：字母音、子音組合只用授權真人錄音，有人逐一聽過標 verified 才計分；
// 一題只要用到一個還沒確認的音，這一題就只能練習、不計成績，也不記進拼讀技能。整個字用瀏覽器語音，不影響計分。

import { spellingChunksOf } from '../data/phonics-lessons.mjs';

export const VOWELS = 'aeiou';
// 兩個字母一個音：sh、ch… 是子音組合（blend）；ck、ll 這類雙寫就是那個字母的音
const PAIRS = Object.freeze({ sh: 'blend-sh', ch: 'blend-ch', th: 'blend-th', wh: 'blend-wh', ng: 'blend-ng', nk: 'blend-nk', qu: 'blend-qu',
  ck: 'letter-k', ll: 'letter-l', ss: 'letter-s', ff: 'letter-f', zz: 'letter-z' });

// 聲音的種類：letter 字母音、blend 子音組合（sh、bl、nd…）、pattern 母音拼法與字尾（a_e、ee、ar、-ed…）。三種都只走授權錄音。
export const soundKind = id => (String(id).startsWith('blend-') ? 'blend' : String(id).startsWith('pattern-') ? 'pattern' : 'letter');
export const letterSound = l => (VOWELS.includes(l) ? `letter-${l}-short` : `letter-${l}`);
const CLUSTER = Object.freeze({ tch: 'blend-ch', dge: 'letter-j' });
export const graphemeSound = g => PAIRS[g] || CLUSTER[g] || (g.length > 1 ? `blend-${g}` : letterSound(g));

// 拼字切塊（不是口語音節）：把字切成一塊一塊的拼法和它的音：[{g:'c', id:'letter-c'}, {g:'a', id:'letter-a-short'}, {g:'t', id:'letter-t'}]、
//   sh｜i｜p、c｜a_e｜k（字尾 e 不發音，不算一塊）。拼讀列車、陌生字救援一塊一塊播音。
// 第 17～40 堂的字用課程的拼字切塊表（data/phonics-lessons.mjs spellingChunksOf：長母音、母音組合、字尾 e、多音節都切好了）；
// 其他字用短母音規則（第 2 段的字）。都切不了回傳 null（那個字就不出要一塊一塊播音的題目，畫面寫原因）。
export function spellingChunks(en) {
  const table = spellingChunksOf(en);
  if (table) return table;
  const w = String(en || '').toLowerCase();
  if (!/^[a-z]{2,8}$/.test(w)) return null;
  if (/[aeiou]{2}|[^aeiou]e$|y/.test(w)) return null;
  const out = [];
  for (let i = 0; i < w.length;) {
    const two = w.slice(i, i + 2);
    if (PAIRS[two]) { out.push({ g: two, id: PAIRS[two] }); i += 2; continue; }
    out.push({ g: w[i], id: letterSound(w[i]) }); i++;
  }
  return out.some(s => /-short$/.test(s.id)) ? out : null;
}
export const firstSound = en => (spellingChunks(en) || [])[0] || null;

// 一題能不能計分：用到的每個字母音都要能計分（真人授權錄音、verified）。老師朗讀模式下字母音由老師唸，也不計分。
export function scorable(soundIds, { canScore, teacher = false }) {
  const ids = soundIds || [];
  if (!ids.length) return true;
  if (teacher) return false;
  return ids.every(id => canScore(id));
}
export const UNSCORED_NOTE = '這個音還沒確認，不計成績';
export const TEACHER_NOTE = '老師朗讀的字母音只能練習，不計成績';
