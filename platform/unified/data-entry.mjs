// 三站整合樣板的資料層入口：任務、進度、訂正全部走 VocabMaster 的資料契約（contract-methods），不另寫一套規則。
// 這裡接的是合成儲存（只存在這個瀏覽器）。正式版改接 data/firestore/contract.mjs，畫面不用改。
import { contractMethods } from '../data/contract-methods.mjs';
import { syntheticStore } from '../data/synthetic-collections.mjs';
import { isStaff, isAdmin, canReadClass, requireClass, AccessError } from '../features/access.mjs';
import { twDate, addDays, newTaskId, dailyWords, dayIndex, runEditable, taskProblems } from '../features/contract/tasks.mjs';

export { twDate, addDays, dailyWords, dayIndex, runEditable, taskProblems, newTaskId };

// accounts：[{id,name,role,classes?|assignedClasses?,isSuper?}]；classes：{班級ID:{name,open:[單元]}}；
// pool(scope)：範圍的單字 ID（照課程順序；不含未見挑戰字）；limits(活動ID, 每日的字)：這個活動最多出幾題
export function createUnifiedData({ storage, accounts, classes, pool, limits, now = () => Date.now() }) {
  let actor = null, clock = now;
  const students = classId => accounts.filter(a => a.role === 'student' && a.classes.includes(classId)).map(a => ({ id: a.id, name: a.name }));
  const contract = contractMethods({
    store: syntheticStore({ storage, now: () => clock() }), getActor: () => actor, now: () => clock(),
    classStudents: async id => students(id),
    wordPool: async (scope, classId) => (classes[classId] && (scope.unitIds || []).length && scope.unitIds.every(u => classes[classId].open.includes(u)) ? pool(scope) : []),
    taskValidator: (task, ids) => {
      const out = [], n = Math.min(task.dailyCount, ids.length);
      for (const a of task.activities) { const max = limits(a.id, n); if (!max) out.push('有不能派的關卡：' + a.id); else if (a.count > max) out.push(`題數太多：${a.id} 最多 ${max} 題`); }
      if (!task.audience.includes('*')) { const mine = new Set(students(task.classId).map(s => s.id)); if (task.audience.some(id => !mine.has(id))) out.push('有學生不在這個班'); }
      return out;
    },
  });
  return {
    contract,
    signIn(id) { actor = accounts.find(a => a.id === id) || null; return actor; },
    actor: () => actor,
    // 老師看得到的班；學生名單先檢查是不是自己的班
    myClasses() { return isStaff(actor) ? Object.keys(classes).filter(c => canReadClass(actor, c)) : []; },
    classStudents(classId) { if (!actor) throw new AccessError('還沒登入', { code: 'unauthenticated' }); requireClass(actor, classId); return students(classId); },
    isStaff: () => isStaff(actor), isAdmin: () => isAdmin(actor),
    // 只給建立示範資料、測試用：把時間換成 ms，做完換回來
    async at(ms, fn) { const c = clock; clock = () => ms; try { return await fn(); } finally { clock = c; } },
  };
}
