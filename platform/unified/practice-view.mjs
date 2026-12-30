// 老師看學生自己練習：把每個字的作答整理成「哪一課、練了幾個字、答對率、哪些字要加強」。
import { SKILLS, weakSkills } from '../features/contract/word-skills.mjs';
// words：{字:{h|r|m|p:[題數, 第一次就答對的題數, 最近一次對不對]}}
export const tally = ws => ws.reduce((a, w) => { for (const k of SKILLS) if (w?.[k]) { a.tries += w[k][0]; a.right += w[k][1]; } return a; }, { tries: 0, right: 0 });
export const rateOf = t => (t.tries ? Math.round((t.right / t.tries) * 100) : null);
// src：每個字最近在哪一課練的；以前的紀錄沒有記，就用 home(字) 找。找不到課的字（教材收掉了）不列
export function practiceByLesson(words, src, home) {
  const m = new Map();
  for (const id of Object.keys(words || {})) { const l = src?.[id] || home(id); if (!l) continue; if (!m.has(l)) m.set(l, { lesson: l, ids: [], weak: [] }); const x = m.get(l); x.ids.push(id); if (weakSkills(words, id).length) x.weak.push(id); }
  return [...m.values()].map(x => ({ ...x, ...tally(x.ids.map(i => words[i])) }));
}
// 全班：每一課有誰練過、平均答對率、最多人要加強的字
export function classByLesson(students) { // students：[{id, lessons: practiceByLesson(…)}]
  const m = new Map();
  for (const s of students) for (const l of s.lessons) { if (!m.has(l.lesson)) m.set(l.lesson, { lesson: l.lesson, who: [], tries: 0, right: 0, weak: new Map() }); const x = m.get(l.lesson); x.who.push(s.id); x.tries += l.tries; x.right += l.right; for (const w of l.weak) x.weak.set(w, (x.weak.get(w) || 0) + 1); }
  return [...m.values()].map(x => ({ ...x, weak: [...x.weak].sort((a, b) => b[1] - a[1]).map(([w, n]) => ({ w, n })) })).sort((a, b) => b.who.length - a.who.length || b.tries - a.tries);
}
/* 通過一課：整課都考（最多 50 題）、該考的題型都有（四種；字母課兩種），答對 95%。照題數和答對數算，不看四捨五入後的分數。
   考試紀錄的 range 最後一段記著那一場是不是整課；沒有記的是 12/30 以前的考試，照舊標準（10 題以上、80%）算，通過了就一直算通過 */
export const EXAM_PASS = 95, EXAM_MAX = 50, WHOLE = '整課', PART = '部分';
export const examNeed = words => Math.min(EXAM_MAX, words);
export const wrongMax = n => Math.floor((n * (100 - EXAM_PASS)) / 100);
export const examMark = r => String(r.range || '').split('|')[2] || '';
// 要重考的那幾場：成績留著，只是不算通過。這裡只記考試編號後面的亂碼，看不出是誰
export const VOID = new Set(['xCBXC4pedtHCZwmI', 'RJsjJ034eMtlAYpi']);
export const voided = r => VOID.has(String(r.id || '').replace(/^[^_]*_/, ''));
export const examFull = (r, words) => !voided(r) && (examMark(r) ? examMark(r) === WHOLE : r.total >= Math.min(10, words));
export const examPass = (r, words) => examFull(r, words) && (examMark(r) ? r.correct * 100 >= r.total * EXAM_PASS : Math.round((r.correct / r.total) * 100) >= 80);
