// 題目上方的「提示卡」和「中文意思何時出現」（YenYu 2026-12-24 P1-5：保留設定）。
//   有自繪圖卡的字：圖卡題。學生可以選中文何時出現——看答案時才出現（預設）／一直顯示／不顯示。
//   沒有圖卡的字：就是看中文作答（看中文選字、聽音選意思、中文卡），中文一定顯示；畫面寫清楚是中文卡，不說成圖、不當成圖（沒有 role="img"）。
//   一組字有圖、沒圖混在一起：每一題照那個字自己決定，題名也跟著那一題。
// 考試：作答後也不補出中文（考試不顯示答案）。
import { esc } from '../core/dom.mjs';
import { hasPicture } from '../data/pictures.mjs';
import { picSpan } from './picture.mjs';

export const ZH_MODES = Object.freeze(['看答案時才出現', '一直顯示', '不顯示']);
export const DEFAULT_ZH = ZH_MODES[0];
export const hasPic = w => !!w && hasPicture(w.en);

// 這個字的中文現在要不要出現：沒有圖一定出現（中文就是題目）；有圖照設定，「看答案時才出現」要作答或翻面以後才出現
export const zhVisible = (w, mode, answered = false) => !hasPic(w) || mode === '一直顯示' || (mode !== '不顯示' && !!answered);

// 有圖／沒圖兩種名稱。同一種練習在一組字裡有圖、有沒圖時，列表寫兩個名稱（例：看圖／看中文選字）。
const NAMES = Object.freeze({
  pic: [['看圖選字', '看圖選出英文'], ['看中文選字', '看中文選出英文']],
  listen: [['聽音選圖', '聽單字，選出圖'], ['聽音選意思', '聽單字，選出中文意思']],
  card: [['圖卡', '看圖想單字，下一步才出現答案'], ['中文卡', '看中文想單字，下一步才出現答案']],
});
export const PICTURE_TYPES = Object.freeze(Object.keys(NAMES));
// 一題的名稱（picture：這一題是不是圖卡題）
export const typeName = (type, picture) => (NAMES[type] ? NAMES[type][picture ? 0 : 1][0] : null);
// 練習列表上的名稱和說明：看這一組字裡有幾個有圖（picN）、共幾個字（n）
export function listName(type, picN, n) {
  const N = NAMES[type];
  if (!N) return null;
  if (picN >= n && n > 0) return { name: N[0][0], desc: N[0][1] };
  if (!picN) return { name: N[1][0], desc: N[1][1] };
  if (type === 'pic') return { name: '看圖／看中文選字', desc: '有圖的字看圖，沒有圖的字看中文' };
  if (type === 'listen') return { name: '聽音選圖／選意思', desc: '有圖的字選圖，沒有圖的字選中文' };
  return { name: '圖卡／中文卡', desc: '有圖的字看圖，沒有圖的字看中文' };
}

// 聽音題選項：要聽的字有圖，而且另外湊得到 3 個有圖、意思不同的字，才出「聽音選圖」（四個選項都是圖）；否則是「聽音選意思」（四個中文）
export function listenPool(word, pool) {
  if (!hasPic(word)) return { picture: false, pool };
  const pics = pool.filter(hasPic), zh = new Set([word.zh]);
  const distinct = pics.filter(w => w.id !== word.id && !zh.has(w.zh) && zh.add(w.zh));
  return distinct.length >= 3 ? { picture: true, pool: pics } : { picture: false, pool };
}

// 提示卡。圖卡：有 role="img"，aria-label 不念出中文（中文還沒出現時）；中文卡：純文字，標「中文意思」，沒有圖、也不說是圖。
//   answered：已經作答（或翻面）。later：「看答案時才出現」而且還沒作答——作答後由 revealZh 補上中文。
export function promptCard(w, mode, { answered = false } = {}) {
  const pos = w.pos ? `<small>${esc(w.pos)}</small>` : '';
  if (!hasPic(w)) return `<div class="prompt-card zh-card" data-prompt="zh"><span class="ptag">中文意思</span><b>${esc(w.zh)}</b>${pos}</div>`;
  const show = zhVisible(w, mode, answered), later = !show && mode !== '不顯示';
  return `<div class="prompt-card has-pic" data-prompt="pic" role="img" aria-label="${show ? `圖卡：${esc(w.zh)}` : '圖卡'}"${later ? ' data-later="1"' : ''}>${picSpan(w.en)}${show ? `<b>${esc(w.zh)}</b>${pos}` : ''}</div>`;
}
// 作答後（練習）：「看答案時才出現」的圖卡補上中文
export function revealZh(root, w) {
  const c = root && root.querySelector('[data-prompt="pic"][data-later]');
  if (!c || !w) return;
  c.removeAttribute('data-later'); c.setAttribute('aria-label', `圖卡：${w.zh}`);
  c.insertAdjacentHTML('beforeend', `<b>${esc(w.zh)}</b>${w.pos ? `<small>${esc(w.pos)}</small>` : ''}`);
}
