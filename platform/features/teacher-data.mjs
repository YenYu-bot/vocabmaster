// 老師端的資料整理（純函式）。照 VocabMaster app.js：teacherTaskEvidence／TEACHER_BADGES（今日進度）、
// tallyClassWrongWords（全班易錯字：只算完成的每日任務、第一次作答的錯字，每人每天同一個字算 1 次，至少 3 名學生才排名）、
// gradeCsvLine（CSV 防公式注入）。資料都來自資料層的班級方法，老師拿不到整份學習紀錄。
import { examCourseLabel } from './exam-record.mjs';
import { dayShift } from '../../modules/daily-task.js';
import { lessonSkills } from './phonics-route.mjs';

export const BADGES = Object.freeze({ done: '今日任務已完成', studied: '已背完，待測驗', partial: '已收到部分進度', waiting: '未收到紀錄' });
export const WRONG_SAMPLE_MIN = 3, WRONG_ID_CAP = 50, WRONG_TOP = 20;

export function dayStatus(d) {
  if (d?.quizDone) return 'done';
  if (d?.studyDone) return 'studied';
  if (d?.started) return 'partial';
  return 'waiting';
}

// 今日名單：每個學生今天的狀態（名字照筆畫排）
export function todayRows(progress, today) {
  return progress.map(p => { const d = p.days?.[today] || null; return { id: p.id, name: p.name, score: p.score, d, status: dayStatus(d) }; })
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}
export function todayCounts(rows) {
  const n = s => rows.filter(r => r.status === s).length;
  return { done: n('done'), doing: n('studied') + n('partial'), waiting: n('waiting'), total: rows.length };
}

export const lastDays = (today, count) => Array.from({ length: count }, (_, i) => dayShift(today, i - count + 1));
const validIds = ids => Array.isArray(ids) && ids.length <= WRONG_ID_CAP && new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id));

// 全班易錯字：catalog＝這個班的字（Map id→{en,zh}）
export function tallyWrong(progress, dates, catalog) {
  const counts = new Map(), students = new Set();
  let complete = 0, evidence = 0, unavailable = 0;
  for (const p of progress) for (const date of dates) {
    const d = p.days?.[date];
    if (!d?.quizDone) continue;
    complete++;
    if (!validIds(d.wrongWords)) continue;
    evidence++; students.add(p.id);
    for (const id of d.wrongWords) { if (!catalog.has(id)) { unavailable++; continue; } counts.set(id, (counts.get(id) || 0) + 1); }
  }
  const rows = [...counts].map(([id, n]) => ({ ...catalog.get(id), id, n })).sort((a, b) => b.n - a.n || a.en.localeCompare(b.en, 'en') || a.id.localeCompare(b.id, 'en'));
  return { complete, evidence, participants: students.size, unavailable, rows, ranked: students.size >= WRONG_SAMPLE_MIN };
}

// 考試紀錄的 CSV（照 gradeCsvLine：= + @ - 開頭的加 ' 防公式注入）
export const csvLine = row => row.map(v => { const t = String(v ?? ''); return '"' + (/^[=+@\-\t\r\n]/.test(t) ? "'" : '') + t.replace(/"/g, '""') + '"'; }).join(',');
export function examCsv(records, { names, courses, words, classes, time }) {
  const head = ['完成時間', '班級', '學號', '姓名', '課程', '範圍', '答對', '題數', '答錯的字'];
  const lines = records.map(r => [time(r.completedAt), classes.get(r.classId) || r.classId, r.studentId, names.get(r.studentId) || '', examCourseLabel(r,id=>courses.get(id)), r.range, r.correct, r.total,
    r.wrongIds.map(id => words.get(id)?.en || id).join(' ')]);
  return '\ufeff' + [head, ...lines].map(csvLine).join('\r\n');
}

// 拼讀技能（全班）：每一堂、每個技能有幾個人做完；只列有人做過的堂
export function skillOverview(rows) {
  const lessons = new Set(rows.flatMap(r => Object.keys(r.progress?.lessons || {})));
  return [...lessons].map(Number).sort((a, b) => a - b).map(n => ({ n,
    skills: lessonSkills(n).map(s => {
      const per = rows.map(r => ({ name: r.name, s: r.progress.lessons?.[String(n)]?.[s.id] })).filter(x => x.s);
      const firstOk = per.reduce((k, x) => k + Object.values(x.s.first || {}).filter(Boolean).length, 0), firstN = per.reduce((k, x) => k + Object.keys(x.s.first || {}).length, 0);
      return { id: s.id, name: s.name, done: per.filter(x => x.s.done).length, tried: per.length, firstOk, firstN };
    }) }));
}
