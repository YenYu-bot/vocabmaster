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
