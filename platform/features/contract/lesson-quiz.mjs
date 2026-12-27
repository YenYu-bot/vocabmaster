// 每課過關測驗（純函式）：出題、批改、防刷分的規則。獎勵點數只認這裡批改的測驗和老師派的任務，自己練、遊戲、訂正都沒有點數。
//   vm_quiz_tickets/{學號}_{班級}_{課}_{YYYYMMDD}-{第幾次}：開始測驗就先記一張，離開、重新整理都算用掉一次。
//   時間一律看伺服器記的開始、交卷時間；交的是作答內容，不收畫面算的分數。
// 免費方案沒有伺服器程式，批改仍在瀏覽器執行：改過程式的人還是可能造假，所以點數一律要老師確認才入帳。
import { sameSound } from '../homophones.mjs';
import { twDate } from './tasks.mjs';

export const QUIZ = Object.freeze({ perDay: 2, count: 10, minSecPerQ: 1.5, fastSecPerQ: 3, maxMinutes: 15 });
export const KINDS = Object.freeze(['hear', 'mean', 'spell']);
export const ticketId = (studentId, classId, lessonId, date, n) => `${studentId}_${classId}_${lessonId}_${date.replace(/-/g, '')}-${n}`;
export const quizActivityId = (date, n) => `quiz-${date.replace(/-/g, '')}-${n}`;
export const parseQuizActivity = id => { const m = /^quiz-(\d{4})(\d{2})(\d{2})-([1-9])$/.exec(String(id || '')); return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, n: +m[4] } : null; };
// 固定種子的亂數：同一張測驗重開題目一樣，不能一直重開挑題目
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const mix = (xs, r) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plain = s => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^a-z]/g, '');
const core = t => String(t).replace(/^(a|an) (?!few |little |lot )/i, '');
const zhKeys = z => String(z).replace(/（.*?）/g, '').split(/[、，]/).map(x => x.replace(/[…！的]/g, '').trim()).filter(Boolean);
const zhNear = (a, b) => zhKeys(a.zh).some(x => zhKeys(b.zh).some(y => x.includes(y) || y.includes(x)));
// words：[{id,t,zh}]（這一課的字，照教材順序）。拼字題只出 12 個字母以內的字；選項不放同音字、意思相近的字
export function planQuiz(words, seed) {
  const r = rng(seed), out = [], pick = mix(words, r), n = Math.min(QUIZ.count, Math.max(words.length, Math.min(8, words.length * 2)));
  for (let i = 0; i < n; i++) {
    const w = pick[i % pick.length], used = out.filter(q => q.id === w.id).map(q => q.kind);
    const order = [...KINDS.slice(i % 3), ...KINDS.slice(0, i % 3)].filter(k => !used.includes(k) && (k !== 'spell' || plain(core(w.t)).length <= 12));
    for (const kind of order) {
      if (kind === 'spell') { out.push({ id: w.id, kind }); break; }
      const bad = kind === 'hear' ? (a, b) => plain(a.t) === plain(b.t) || sameSound(a.t, b.t) || sameSound(core(a.t), core(b.t)) : zhNear, os = [w];
      for (const x of mix(words, r)) if (os.length < 4 && !os.some(o => o.id === x.id || bad(o, x))) os.push(x);
      if (os.length < 3) continue;
      out.push({ id: w.id, kind, options: mix(os, r).map(o => o.id) }); break;
    }
  }
  return out;
}
// answers：和題目一樣長；選擇題是選到的單字 ID，拼字題是打的字，沒答是 null
export function gradeQuiz(plan, words, answers) {
  if (!Array.isArray(answers) || answers.length !== plan.length) return null;
  const by = Object.fromEntries(words.map(w => [w.id, w]));
  const ok = plan.map((q, i) => { const a = answers[i]; if (typeof a !== 'string') return false; if (q.kind !== 'spell') return a === q.id; const v = plain(a), w = by[q.id].t; return v !== '' && (v === plain(w) || v === plain(core(w))); });
  return { ok, rate: Math.round(ok.filter(Boolean).length / plan.length * 100), wrongIds: [...new Set(plan.filter((_, i) => !ok[i]).map(q => q.id))] };
}
export const ticketExpired = (t, now) => now - t.startedAt > QUIZ.maxMinutes * 60000;
export const tooFast = (count, sec) => sec < count * QUIZ.minSecPerQ;
export const quizDay = now => twDate(now);
