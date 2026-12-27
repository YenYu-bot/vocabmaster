// 每個單字只有一份學習狀況（純函式）：聽 h、讀 r、意思 m、拼 p。課程、任務、複習、遊戲、考試都記在同一份。
//   vm_word_skills/{學號}_{班級}：{studentId, classId, words:{單字ID:{h|r|m|p:[作答次數, 第一次就答對次數, 最近一次對不對 0|1]}}, ops:[最近的 opId]}
// 只有第一次作答算數。同一個 opId 重送只記一次。這是練習狀況，不是成績，不能拿來發獎勵（瀏覽器算的，伺服器批改前不可信）。
import { nextSR } from '../../../modules/daily-task.js';
export const SKILLS = Object.freeze(['h', 'r', 'm', 'p']);
const OP = /^[\w-]{1,80}$/, WID = /^[A-Za-z0-9_-]{1,128}$/, MAX_OPS = 60;
export const wordSkillsId = (studentId, classId) => `${studentId}_${classId}`;
export function skillOpProblem(op) {
  if (!op || !OP.test(op.opId || '')) return 'opId 不對';
  if (!Array.isArray(op.marks) || !op.marks.length || op.marks.length > 200) return '一次要記 1～200 筆';
  if (op.src !== undefined && (!op.src || typeof op.src !== 'object' || Array.isArray(op.src) || Object.entries(op.src).length > 200 || Object.entries(op.src).some(([w, l]) => !WID.test(w) || typeof l !== 'string' || !WID.test(l)))) return '課程編號不對';
  return op.marks.every(m => Array.isArray(m) && m.length === 3 && WID.test(m[0]) && SKILLS.includes(m[1]) && typeof m[2] === 'boolean') ? '' : '作答紀錄的形狀不對';
}
// 複習排程照 VocabMaster：答對往後排（隔 1、2、4、7、15、30 天），答錯退回來隔天再考。還沒到日子就先練對的，日期不變；同一天只往前一格
export function mergeReview(sr, marks, today) {
  const out = { ...(sr || {}) }, res = new Map();
  for (const [w, , ok] of marks) res.set(w, (res.get(w) ?? true) && ok);
  for (const [w, ok] of res) { const cur = out[w]; if (ok && cur && cur.nextDate > today) continue; out[w] = nextSR(cur, ok ? 'ok' : 'miss', today); }
  return out;
}
// 今天該複習的字，最早到期的排前面；以前答錯但還沒排日子的也算
export function dueWords(words, sr, today) {
  const due = Object.entries(sr || {}).filter(([, r]) => r.nextDate <= today).sort((a, b) => a[1].nextDate.localeCompare(b[1].nextDate)).map(([w]) => w);
  return [...due, ...Object.keys(words || {}).filter(w => !sr?.[w] && weakSkills(words, w).length)];
}
export function mergeWordSkills(prev, op) {
  const ops = prev?.ops || [];
  if (ops.includes(op.opId)) return { applied: false, words: prev.words };
  const words = JSON.parse(JSON.stringify(prev?.words || {}));
  for (const [w, k, ok] of op.marks) { const s = (words[w] ||= {})[k] || [0, 0, 0]; words[w][k] = [s[0] + 1, s[1] + (ok ? 1 : 0), ok ? 1 : 0]; }
  return { applied: true, words, ops: [...ops, op.opId].slice(-MAX_OPS) };
}
// 0＝還沒練、1＝要加強（最近一次答錯）、2＝答對了
export const level = (words, w, k) => { const s = words?.[w]?.[k]; return s ? (s[2] ? 2 : 1) : 0; };
export const weakSkills = (words, w) => SKILLS.filter(k => level(words, w, k) === 1);
