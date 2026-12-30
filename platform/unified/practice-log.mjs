// 每一次自己練習存一筆：什麼時候、哪一課、幾題、第一次就答對幾 %、花多久、錯哪些字。
//   用既有的 vm_practice_attempts（一次一份，只能新增、不能改），不用改規則。
//   lessonId＝self-那一週的星期一：老師一次只讀一週，不用另外建索引；也因為不是真的課，不能拿去領點數。
//   activityId＝練習的種類；unitIds＝練了哪幾課。
import { addDays } from '../features/contract/tasks.mjs';
import { attemptProblems, attemptDoc, attemptDocId, newAttemptId } from '../features/contract/rewards.mjs';
import { AccessError } from '../features/access.mjs';

export const LOG_KINDS = Object.freeze({ free: '自己學', mix: '一起練', abc: '字母', rev: '今天的複習', fix: '加強練習', h: '聽一聽', train: '拼一拼', swap: '換一換', write: '寫一寫', nm: '聽名字', sd: '聽發音', first: '找字母', memory: '遊戲', rain: '遊戲', guess: '遊戲', spell: '遊戲' });
export const weekOf = day => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));   // 那一週的星期一
export const weekKey = day => 'self-' + weekOf(day).replace(/-/g, '');
// kind、lessons：[課]、total：題數、rate：第一次就答對 %、wrongIds、sec；day：練完那天（補存時還是算那一天）
export function logRecord({ studentId, classId, courseId, kind, lessons, total, rate, wrongIds, sec, day }) {
  return { studentId, classId, courseId, unitIds: [...new Set(lessons)].slice(0, 20), lessonId: weekKey(day), activityId: kind, questionCount: Math.min(200, total), firstTryRate: rate, wrongIds: [...new Set(wrongIds)].slice(0, Math.min(50, total)), durationSec: Math.max(0, Math.min(86400, Math.round(sec || 0))) };
}
const isLog = r => /^self-\d{8}$/.test(r?.lessonId || '') && Object.hasOwn(LOG_KINDS, r?.activityId || '');
export function logMethods({ store, getActor, requireClass, today }) {
  return {
    newLogId: () => newAttemptId(), logDay: today,
    async saveLog(id, rec) {
      const a = getActor(); if (!a || a.role !== 'student' || rec?.studentId !== a.id) throw new AccessError('只有學生能存自己的練習', { reason: 'not-self' });
      if (!a.classes.includes(rec.classId)) throw new AccessError('不在這一班', { reason: 'other-class' });
      const bad = !/^a[a-z0-9]{15,31}$/.test(id || '') ? '編號不對' : !isLog(rec) ? '練習紀錄的格式不對' : attemptProblems(rec); if (bad) throw new AccessError(bad, { code: 'invalid-argument', reason: 'bad-log' });
      const key = attemptDocId(a.id, id);
      // 上次其實存進去了、只是沒收到回應：已經有這一筆就不再寫
      return store.tx(async t => { if (await t.get('vm_practice_attempts', key)) return false; t.set('vm_practice_attempts', key, attemptDoc(rec)); return true; });
    },
    // 老師看自己班一週的每一次練習，新的在前。back：0＝這週、1＝上週
    async classLogs(classId, back = 0) {
      const a = getActor(); if (!a) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(a, classId);
      return (await store.query('vm_practice_attempts', [['classId', '==', classId], ['lessonId', '==', weekKey(addDays(today(), -7 * back))]])).filter(isLog).sort((x, y) => (y.submittedAt || 0) - (x.submittedAt || 0));
    },
  };
}
