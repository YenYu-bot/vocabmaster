import {formalCourseOrderMethods} from './course-order.mjs';
import {studentProvisioning} from './provisioning.mjs';
import {formalClassSettingsMethods} from './class-settings.mjs';
// 新平台的正式資料層（VocabMaster 的 Firestore）。介面和合成資料層一樣（data/adapter.mjs），畫面不用改。
// 只有明確選用才會用到：
//   const real = createFirestoreAdapter({ sdk, db, auth, emulator: true });   // sdk＝Firebase JS SDK 10.12.0（和 app.js 同一版，見 sdk.mjs）
//   createApp(window, { adapterKind: 'vocabmaster', adapterOptions: { firestore: real } });
// 平台預設（main.mjs）、驗收用的單一 HTML 都用合成資料層，沒有 import 這個資料夾，所以不會載入 Firebase、不會連到正式專案。
// 安全閥：沒有寫 emulator: true（連 Firestore Emulator）就要寫 production: true，否則拒絕建立。目前只在 Emulator 上測過；
//   正式上線（連 bhcs-system 專案）要等 bhcs-system 的班級隔離規則 PR、這個 PR 都驗收過，而且 YenYu 同意。
import {firestoreTaskMaterial,firestoreCourseMaterial} from './task-material.mjs';
import { createIo, rethrow } from './base.mjs';
import { scopePool } from '../../features/contract/tasks.mjs';
import {unitPracticeEvidence} from '../../features/unit-practice-rewards.mjs';
import {taskMaterial} from '../../features/contract/task-material.mjs';
import { courseUnits } from '../../features/course-select.mjs';
import { sessionMethods } from './session.mjs';
import { contentMethods } from './content.mjs';
import { studentMethods } from './student.mjs';
import { recordMethods } from './records.mjs';
import { staffMethods } from './staff.mjs';
import { packMethods } from './packs.mjs';
import { firestoreContractMethods } from './contract.mjs';
import { todayStr } from '../../../modules/daily-task.js';

export function createFirestoreAdapter({ sdk, db, auth, emulator = false, production = false, secondaryAuth = null, now = () => Date.now(), today } = {}) {
  if (!sdk || !sdk.firestore || !sdk.auth || !db || !auth) throw new Error('Firestore adapter needs { sdk:{firestore,auth}, db, auth }');
  if (!emulator && production !== true) throw new Error('Firestore adapter: only the emulator is allowed unless production: true is set explicitly');
  const fs = sdk.firestore;
  const io = createIo(fs, db);
  const c = { io, fs, auth, authFns: sdk.auth, now, today: today || (() => todayStr(now())), actor: null, cache: null };
  c.resetCache = () => { c.cache = { idx: null, idxAt: 0, courses: null, coursesVer: null, words: {}, wordVer: {}, classIds: null }; };
  c.resetCache();
  const content = contentMethods(c);
  const { _index, _courseItems, allClassIds, canSeeCourse, ...contentApi } = content;   // staleBorrowed、updateHomeWords、deleteHomeWords 在 contentApi 裡
  const adapter = {
    kind: 'vocabmaster',
    ...sessionMethods(c),
    ...contentApi,
    ...formalClassSettingsMethods(c),
    ...formalCourseOrderMethods(c),
    ...packMethods(c),
    ...studentMethods(c),
    ...recordMethods(c),
    ...staffMethods(c, content),
    ...studentProvisioning(c,db,secondaryAuth,emulator),
    // 測試、讀取量估算用：這個資料層讀寫了幾份文件（規則裡的 get()/exists() 另外計費，不在這裡）
    readStats() { return { reads: io.stats.reads, writes: io.stats.writes, txs: io.stats.txs, log: io.stats.log.slice() }; },
    resetStats() { io.resetStats(); },
    clearCache() { c.resetCache(); },
  };
  // platform-12 資料契約：老師任務、每課獎勵（data/contract-methods.mjs）；老師端看全班進度要用這一班的名單
  Object.assign(adapter, firestoreContractMethods(c, classId => adapter.listClassStudents(classId), {
    materialReader:firestoreTaskMaterial,
    // New unit rewards must match the actual assigned unit and available activity,
    // not only a word ID prefix. Re-check inside each record/claim/confirm transaction.
    // This checks evidence shape only; student-provided answers are not trusted grading.
    practiceValidator:async (attempt,t)=>{
      if(!attempt.lessonId.startsWith('unit-'))return true; // prior contract
      const data=await firestoreCourseMaterial(t,attempt.courseId,attempt.classId);
      if(!data)return false;
      const scope={type:'unit',courseId:attempt.courseId,unitIds:attempt.unitIds};
      const resolved=await taskMaterial(scope,data.course,data.words);
      if(!resolved.stamp)return false;
      const unit=courseUnits(data.course,data.words).find(u=>u.id===attempt.unitIds[0]);
      return unitPracticeEvidence(attempt,{studentId:attempt.studentId,classId:attempt.classId,courseId:attempt.courseId,unit,words:data.words});
    },
    wordPool: async (scope, classId) => {
      const course = (await adapter.getCourses()).find(x => x.id === scope.courseId && (x.classIds || []).includes(classId));
      return course ? scopePool(scope, course, await adapter.getWords([course.id]), courseUnits) : [];
    },
    legacyScore: async uid => { const s = await io.get(io.ref('vm_users', uid)).catch(e => rethrow(e, 'legacy score')); return s.exists() ? s.data().score || 0 : 0; },
  }));
  return adapter;
}
