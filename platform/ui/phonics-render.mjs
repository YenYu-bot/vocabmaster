// 每一站的題目畫面（拼讀技能 id → 元件）。
import { renderListen, renderBlend, renderSwap, renderCheck } from './phonics-skills.mjs';
import { renderName, renderSort, renderSyll, renderCut, renderDict } from './phonics-skills-more.mjs';

export const RENDER = Object.freeze({ name: renderName, listen: renderListen, blend: renderBlend, swap: renderSwap, sort: renderSort, syll: renderSyll, cut: renderCut, dict: renderDict, check: renderCheck });
