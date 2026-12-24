// 字母音、子音組合的聲音 ID（對應 ui/audio.mjs 的授權錄音清單）和「這一題能不能計分」的規則。純函式。
// 規則（YenYu 2026-12-24）：字母音、子音組合只用授權真人錄音，有人逐一聽過標 verified 才計分；
// 一題只要用到一個還沒確認的音，這一題就只能練習、不計成績，也不記進拼讀技能。整個字用瀏覽器語音，不影響計分。

export const VOWELS = 'aeiou';
// 兩個字母一個音：sh、ch… 是子音組合（blend）；ck、ll 這類雙寫就是那個字母的音
const PAIRS = Object.freeze({ sh: 'blend-sh', ch: 'blend-ch', th: 'blend-th', wh: 'blend-wh', ng: 'blend-ng', nk: 'blend-nk', qu: 'blend-qu',
  ck: 'letter-k', ll: 'letter-l', ss: 'letter-s', ff: 'letter-f', zz: 'letter-z' });

export const soundKind = id => (String(id).startsWith('blend-') ? 'blend' : 'letter');
export const letterSound = l => (VOWELS.includes(l) ? `letter-${l}-short` : `letter-${l}`);
export const graphemeSound = g => PAIRS[g] || letterSound(g);

// 把短母音的字切成一個一個的音：[{g:'c', id:'letter-c'}, {g:'a', id:'letter-a-short'}, {g:'t', id:'letter-t'}]。
// 只處理短母音、子音（第 2 段的字）；長母音、母音組合、字尾 e 這一版還不切（回傳 null，那個字就不出拼讀題）。
export function segments(en) {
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
export const firstSound = en => (segments(en) || [])[0] || null;

// 一題能不能計分：用到的每個字母音都要能計分（真人授權錄音、verified）。老師朗讀模式下字母音由老師唸，也不計分。
export function scorable(soundIds, { canScore, teacher = false }) {
  const ids = soundIds || [];
  if (!ids.length) return true;
  if (teacher) return false;
  return ids.every(id => canScore(id));
}
export const UNSCORED_NOTE = '這個音還沒確認，不計成績';
export const TEACHER_NOTE = '老師朗讀的字母音只能練習，不計成績';
