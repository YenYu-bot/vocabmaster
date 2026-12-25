// 自由測驗的出題（純函式）。照 VocabMaster app.js 的 loadQC、quizBlockPlan、startQuiz、getQType、startNotebookQuiz：
//   選一門課程、題數（5／10／20）、題型：選擇題（看英文選中文）、拼字題（看中文打英文）、拼字積木＋整字拼寫、混合題；
//   一題一個字（同一輪不重複），題數多過單字數就全部出；選擇題、拼字題、混合題至少要 4 個字，拼字積木 1 個字就可以；
//   複習本測驗：複習本裡這個班看得到的字（至少 2 個），全部出，混合題。
//   積分規則在 features/points.mjs（答對 +10、一天最多 100；答錯加入複習本）。
import { shuffle } from '../core/dom.mjs';
import { planBlockPractice, teachingSpellingBlocks } from '../../modules/syllables.js';
import { spellingOptions } from '../core/words.mjs';

export const QUIZ_COUNTS = Object.freeze([5, 10, 20]);
export const QUIZ_MODES = Object.freeze([
  ['mc', '選擇題', '看英文，選出中文意思。'],
  ['fill', '拼字題', '看中文，拼出英文單字。'],
  ['blocks', '拼字積木＋整字拼寫', '兩拍以上、核對過分組的字用拼字積木，其他的字整字拼寫。'],
  ['mixed', '混合題', '選擇題、拼字題和拼字積木題隨機出現。'],
]);
export const modeName = m => (QUIZ_MODES.find(x => x[0] === m) || [m, m])[1];
const canBlocks = (w, pool) => !!teachingSpellingBlocks(w.en) && spellingOptions(w, pool).size === 1;
export const minWords = mode => (mode === 'blocks' ? 1 : 4);

// 回傳 [[單字ID, 'mc'|'fill'|'blocks']]
export function buildFreeQuiz(pool, { mode = 'mc', count = 10, rand = Math.random } = {}) {
  if (mode === 'blocks') {
    const plan = planBlockPractice(shuffle(pool, rand), count, w => canBlocks(w, pool));
    return shuffle(plan.questions, rand).map(q => [q.word.id, q.type]);
  }
  const list = count > 0 ? shuffle(pool, rand).slice(0, Math.min(count, pool.length)) : shuffle(pool, rand);
  return list.map(w => {
    if (mode === 'mc' || mode === 'fill') return [w.id, mode];
    const types = canBlocks(w, list) ? ['mc', 'fill', 'blocks'] : ['mc', 'fill'];
    return [w.id, types[Math.floor(rand() * types.length)]];
  });
}

// 選了這門課、這個題型以後畫面上寫的說明（照 loadQC 的 note）
export function setupNote(pool, mode, count) {
  if (pool.length < minWords(mode)) return mode === 'blocks' ? '這門課還沒有可練習的單字。' : '此課程至少要有 4 個單字才能出題。';
  if (mode === 'blocks') {
    const plan = planBlockPractice(pool, count, w => canBlocks(w, pool));
    return `這次共 ${plan.blocks + plan.fills} 題：拼字積木 ${plan.blocks} 題、整字拼寫 ${plan.fills} 題。` + (plan.blocks === 0 ? '這門課目前會用整字拼寫練習。' : '沒有核對過分組的字，一樣會出整字拼寫。');
  }
  return QUIZ_MODES.find(x => x[0] === mode)[2];
}

// 接續狀態：題目都要是這個班現在看得到的字
export function validQuizRun(st, ids) {
  if (!st || typeof st !== 'object' || typeof st.runId !== 'string' || !Array.isArray(st.qs) || !st.qs.length || !Array.isArray(st.ans)) return null;
  const have = new Set(ids);
  if (!st.qs.every(q => Array.isArray(q) && have.has(q[0]) && ['mc', 'fill', 'blocks'].includes(q[1]))) return null;
  if (st.ans.length > st.qs.length) return null;
  return st;
}
export const quizOpId = (st, i) => `${st.runId}-${i}`;
