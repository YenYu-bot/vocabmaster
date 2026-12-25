// 學習紀錄的「原子提交」：資料層在提交那一刻讀最新的那一份，再用這裡的純函式算出要寫的內容，一次寫回去。
// 為什麼：同一個學生可能開兩個分頁、兩個班，各分頁記憶體裡的學習紀錄（ctx.state.user）都是開頁時的舊快照。
//   以前用舊快照算出整份 score、sr、daily_progress、notebook 再整欄覆寫，後存的分頁就把先存的分頁的分數和紀錄蓋掉
//   （驗收案例：丙 200 分，A 班 +70、B 班 +50，結果 250 分、A 班完成紀錄消失）。
// 規則：
//   - 每日任務以「學生＋班級＋台灣日期」（daily_progress 的 key＝班級ID_日期）判斷是否完成；已經完成就不再寫、不再加分（重送、重新整理、同班兩個分頁、存檔失敗重試都一樣）。
//   - 積分＝最新的 score ＋ 這一次第一次答對的分數；複習排程只改這個班這批字的 key（班級ID_單字ID）；daily_progress 只改這一天這一班的 key；
//     quiz_stats 在最新的值上加；notebook、known、completed_courses、achievements 取聯集。別班、別天的紀錄原樣保留。
//   - 複習本加入、移出：在最新的 notebook 上加一個或移出那幾個，不寫整份舊陣列。
// 合成資料層（data/synthetic.mjs）在同一個同步步驟裡「讀 localStorage → 算 → 寫回」，兩個分頁不會交錯。
// 正式資料層（data/vocabmaster.mjs）必須用 Firestore runTransaction：tx.get(vm_users/{學號}) → 這裡的函式 → tx.update，衝突時 Firestore 會重跑。
import { finishPatch } from './today-task.mjs';
import { earnAchievements } from './achievements.mjs';
import {assertFrozenDaily,frozenFields} from './daily-material.mjs';

const clone = v => JSON.parse(JSON.stringify(v));
const done = (user, key) => !!user?.daily_progress?.[key]?.quizDone;

// 背完：只在這一天這一班的 daily_progress 記「背完、還沒測驗」。已經完成就不動（不能把 quizDone 改回 false）。
export function mergeStudyDone(latest, d) {
  const {key,wordIds,forgot=[]}=d;
  if (done(latest, key)) return { applied: false, patch: null };
  const cur = latest?.daily_progress?.[key] || {};
  assertFrozenDaily(cur,d);
  if(cur.materialStamp&&cur.studyDone)return {applied:false,patch:null};
  const entry = { ...cur, ...frozenFields(d), total: wordIds.length, done: wordIds.length, doneIds: wordIds.slice(), studyDone: true, quizDone: false, forgotIds: forgot.slice() };
  return { applied: true, patch: { daily_progress: { ...(latest?.daily_progress || {}), [key]: entry } } };
}

// 完成：delta 只放這一次作答的資料（純資料，可以存本機、可以重送）。
//   { key, classId, today, intervals, st:{quiz,ans,forgot}, wordIds, courseWords:[{id,wordIds}], courseCount }
export function mergeDailyTask(latest, delta) {
  if (done(latest, delta.key)) return { applied: false, patch: null, gain: 0 };
  assertFrozenDaily(latest?.daily_progress?.[delta.key],delta);
  const user = clone(latest || {});
  const words = delta.wordIds.map(id => ({ id }));
  const courses = (delta.courseWords || []).map(c => ({ id: c.id }));
  const allWords = (delta.courseWords || []).flatMap(c => c.wordIds.map(id => ({ id, cid: c.id })));
  const r = finishPatch({ st: delta.st, user, classId: delta.classId, key: delta.key, words, courses, allWords, today: delta.today, intervals: delta.intervals });
  Object.assign(r.patch.daily_progress[delta.key],frozenFields(delta));
  const badges = earnAchievements({ ...user, ...r.patch }, { today: delta.today, courseCount: delta.courseCount ?? courses.length });
  if (badges) r.patch.achievements = badges.achievements;
  return { applied: true, ...r, fresh: badges ? badges.fresh : [] };
}

// 複習本：在最新的那一份上加入、移出
export function mergeNotebook(latest, { add = [], remove = [] }) {
  const before = latest?.notebook || [], drop = new Set(remove);
  const next = before.filter(id => !drop.has(id));
  add.forEach(id => { if (!next.includes(id)) next.push(id); });
  const same = next.length === before.length && next.every((id, i) => id === before[i]);
  return same ? { applied: false, patch: null } : { applied: true, patch: { notebook: next } };
}

// 畫面送出的 delta 要長得對（資料層收到前先檢查，壞掉的不寫）
export function dailyDeltaProblem(d) {
  if (!d || typeof d !== 'object') return 'no delta';
  if (typeof d.key !== 'string' || typeof d.classId !== 'string' || !d.key.startsWith(d.classId + '_')) return 'bad key';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.today || '') || !d.key.endsWith('_' + d.today)) return 'bad day';
  if (!Array.isArray(d.wordIds) || !d.st || !Array.isArray(d.st.quiz) || !Array.isArray(d.st.ans) || d.st.ans.length !== d.st.quiz.length) return 'bad answers';
  const ids = new Set(d.wordIds);
  if (!d.st.quiz.every(q => Array.isArray(q) && ids.has(q[0]))) return 'quiz word not in batch';
  return '';
}
