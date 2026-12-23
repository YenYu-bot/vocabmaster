// 圖卡的 HTML：有自繪圖就放圖（data/pictures.mjs），沒有就回空字串，呼叫的地方照舊顯示中文卡。
// 圖只當裝飾（aria-hidden），意思由旁邊的中文或 aria-label 說，所以讀屏不會唸出英文答案。
import { pictureOf } from '../data/pictures.mjs';

export const picSpan = (en, cls = '') => { const p = pictureOf(en); return p ? `<span class="pic-svg ${cls}" aria-hidden="true">${p}</span>` : ''; };
