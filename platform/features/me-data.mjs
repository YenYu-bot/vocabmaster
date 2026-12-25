// 我的學習的資料整理（純函式，不碰畫面和存檔）。每個帳號、目前這一班：只看這個班看得到的字、這個班的複習排程和錯題。
// 照 VocabMaster app.js：renderStuSearch（單字本搜尋、狀態標籤）、addToNotebook／removeFromNotebook（複習本，一次改一次寫）、
// renderReviewSchedule（複習排程的分桶）、renderBadges、renderRank。
import { dayShift, studyPlan } from '../../modules/daily-task.js';
import { getSR } from '../data/adapter.mjs';
import { normalizeLog } from './practice-log.mjs';

export const SEARCH_LIMIT = 50;

// 狀態標籤（照 renderStuSearch）：學過才有排程等級
export function wordStatus(user, classId, wid) {
  if (!user?.known?.[wid]) return { text: '未學習', cls: '' };
  const e = getSR(user, classId, wid);
  if (e?.grad) return { text: '畢業', cls: 'ok' };
  if (e?.level >= 4) return { text: '熟練', cls: 'ok' };
  if (e?.level >= 2) return { text: '複習中', cls: '' };
  return { text: '學習中', cls: 'warn' };
}

// 搜尋這個班看得到的字：英文、中文、例句（照 renderStuSearch，最多 50 個）
export function searchWords(words, q) {
  const k = String(q || '').toLowerCase().trim();
  if (!k) return { list: [], more: 0, empty: true };
  const hit = words.filter(w => w.en.toLowerCase().includes(k) || String(w.zh || '').includes(k) || String(w.ex || '').toLowerCase().includes(k));
  return { list: hit.slice(0, SEARCH_LIMIT), more: Math.max(0, hit.length - SEARCH_LIMIT), empty: false };
}

// 複習本：加入／移出一個字。沒有變動回傳 null（不用寫）。複習本是整個帳號一份（VocabMaster 的 notebook），畫面只列這個班看得到的字。
export function notebookPatch(user, wid, add) {
  const nb = new Set(user?.notebook || []);
  if (add ? nb.has(wid) : !nb.has(wid)) return null;
  add ? nb.add(wid) : nb.delete(wid);
  return { notebook: [...nb] };
}
// 全部移出（只移出這個班看得到的字；別班課程的字留著）
export function notebookClearPatch(user, words) {
  const here = new Set(words.map(w => w.id)), nb = user?.notebook || [], keep = nb.filter(id => !here.has(id));
  return keep.length === nb.length ? null : { notebook: keep };
}
export function notebookView(user, words) {
  const byId = new Map(words.map(w => [w.id, w])), nb = user?.notebook || [];
  return { here: nb.map(id => byId.get(id)).filter(Boolean), elsewhere: nb.filter(id => !byId.has(id)).length };
}
// 答題正確率（quiz_stats，照 renderNotebook）
export function accuracy(user, wid) {
  const s = user?.quiz_stats?.[wid];
  return s && s.attempts ? Math.round(s.correct / s.attempts * 100) : null;
}

// 複習排程（照 renderReviewSchedule）：只看這個班的排程（key＝班級ID_單字ID；舊資料只有單字 ID 的字，這個班看得到才算）
export function reviewBuckets(user, classInfo, settings, words, today) {
  const sr = user?.sr || {}, ids = new Set(words.map(w => w.id)), pre = classInfo.id + '_';
  const entries = Object.entries(sr).filter(([k]) => k.startsWith(pre) || (!k.includes('_') && ids.has(k))).map(([, e]) => e).filter(e => e && e.nextDate);
  const tomorrow = dayShift(today, 1), week = dayShift(today, 7), b = { due: 0, tomorrow: 0, week: 0, later: 0, graduated: 0 };
  for (const e of entries) {
    if (e.grad) b.graduated++;
    else if (e.nextDate <= today) b.due++;
    else if (e.nextDate === tomorrow) b.tomorrow++;
    else if (e.nextDate <= week) b.week++;
    else b.later++;
  }
  const plan = studyPlan(settings || {}, classInfo.level), cap = plan.total;
  const todayN = cap > 0 && b.due > cap ? cap : b.due;
  return { ...b, total: entries.length, today: todayN, deferred: b.due - todayN, intervals: plan.intervals };
}

// 錯題紀錄：課程練習、考試、闖關的錯題（practice log）＋今日任務第一次答錯的字（daily_progress 的 wrongWords，近 14 天）。
// 只列，不另外存；今日任務的錯題當天就在任務裡訂正了，所以不放進待訂正。
export function mistakeRows(log, user, classId, words, today) {
  const ids = new Set(words.map(w => w.id)), out = normalizeLog(log).mistakes.filter(m => ids.has(m.id)).map(m => ({ id: m.id, from: m.from, at: m.at }));
  const dp = user?.daily_progress || {}, since = dayShift(today, -13);
  for (const [k, d] of Object.entries(dp)) {
    if (!k.startsWith(classId + '_') || !d?.quizDone || !Array.isArray(d.wrongWords)) continue;
    const date = k.slice(-10);
    if (date < since) continue;
    d.wrongWords.filter(id => ids.has(id)).forEach(id => out.push({ id, from: '今日任務', at: date }));
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
// 待訂正：只有這個班看得到的字
export const pendingRows = (log, words) => {
  const byId = new Map(words.map(w => [w.id, w]));
  return Object.entries(normalizeLog(log).pending).filter(([id]) => byId.has(id)).map(([id, v]) => ({ id, w: byId.get(id), n: v.n || 1, from: v.from || '' }));
};

// 積分的來源（2026-12-24 起）。新平台只顯示分數和來源，不改任何積分規則。
export const SCORE_SOURCES = Object.freeze([
  { name: '今日任務', rule: '測驗第一次答對每題 10 分（訂正不加分）', counts: true, here: true },
  { name: '逾期複習（補複習）', rule: '第一次答對每題 10 分（訂正不加分）', counts: true, here: true },
  { name: '自由測驗', rule: '答對每題 10 分，一天最多 100 分', counts: true, here: true },
  { name: '文法練習', rule: '答對每題 5 分（同一組一天只算第一次）', counts: true, here: true },
  { name: '課程練習、遊戲、單元闖關、考試', rule: '只算這一次，不計入正式積分', counts: false, here: true },
  { name: '自然拼讀', rule: '只記拼讀技能進度，不計入正式積分', counts: false, here: true },
  { name: '完成課程獎勵（+50）', rule: '2026-12-24 決定取消（VocabMaster #73）；已經拿到的分數和完成紀錄不變', counts: false, here: false },
]);
