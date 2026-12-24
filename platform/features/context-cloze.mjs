// 語境拼字：只使用教材既有例句，不自行造句或猜測詞形。
// 目標字必須完整、唯一出現；避免例句其他位置、中文提示、詞性或另列拼法洩題。
import { spellingKey } from '../core/words.mjs';
const targetPattern = /^[a-z]+(?:[ '-][a-z]+)*$/i;
const escapeRE = value => value.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&');
const whole = value => new RegExp('(?<![A-Za-z])' + escapeRE(value).replace(/ /g,'\\s+') + '(?![A-Za-z])', 'gi');
export function contextCloze(word) {
  const target = String(word?.en ?? '').trim(), sentence = String(word?.ex ?? '').trim();
  const zh = String(word?.zh ?? '').trim(), pos = String(word?.pos ?? '').trim();
  if (!targetPattern.test(target) || !sentence || !zh || !pos) return null;
  const matches = [...sentence.matchAll(whole(target))];
  if (matches.length !== 1) return null;
  const m = matches[0], before = sentence.slice(0,m.index), after = sentence.slice(m.index+m[0].length);
  const keys = [spellingKey(target)];
  if (Array.isArray(word.accept)) for (const a of word.accept) {
    const alias = String(a?.en ?? '').trim();
    if (a?.inSentence === true && targetPattern.test(alias)) keys.push(spellingKey(alias));
  }
  // 不將任何仍在畫面上的可接受拼法當作題目。子字串也不冒險（例如 art 出現在 article）。
  const visible = spellingKey([before,after,zh,pos].join(' '));
  if (keys.some(k => visible.includes(k))) return null;
  return {before,after,zh,pos,keys:[...new Set(keys)]};
}
export const contextAnswer = (word,given) => contextCloze(word)?.keys.includes(spellingKey(given)) === true;
export const contextCoverage = words => words.filter(w=>contextCloze(w)).length;
