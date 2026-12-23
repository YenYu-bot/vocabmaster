/**
 * 新平台的資料層介面。畫面和功能只透過這裡讀寫，不直接碰 Firebase 或 localStorage 的資料檔。
 * 資料形狀照 VocabMaster（vm_ 集合），之後換成正式資料層時只換實作，不改畫面。
 *
 * @typedef {Object} ClassInfo    班級（VocabMaster vm_classes）
 * @property {string} id
 * @property {string} level       學部：國小／國中／高中
 * @property {string} grade
 * @property {string} name        顯示用名稱
 *
 * @typedef {Object} Course       課程（vm_courses）
 * @property {string} id
 * @property {string} name
 * @property {string[]} classIds  分派到哪些班
 * @property {number} [sortOrder]
 *
 * @typedef {Object} Word         單字（vm_words）
 * @property {string} id
 * @property {string} cid         課程 id
 * @property {string} en
 * @property {string} zh
 * @property {string} pos
 * @property {string} [ex]        例句
 * @property {string} [phonetic]
 *
 * @typedef {Object} UserDoc      學生的學習紀錄（vm_users/{學號}）
 * @property {number} score                          正式積分
 * @property {Object<string,Object>} sr              複習排程，key＝班級ID_單字ID：{level,nextDate,grad?,gradDate?}
 * @property {Object<string,Object>} daily_progress  每日任務，key＝班級ID_日期（daily-task.js progressKey）
 * @property {Object<string,{attempts:number,correct:number}>} quiz_stats
 * @property {string[]} notebook                     複習本
 * @property {Object<string,boolean>} known          學過的字
 * @property {string[]} completed_courses
 *
 * @typedef {Object} Account      可以登入的學生（合成資料才有清單；正式版走登入）
 * @property {string} id
 * @property {string} name
 * @property {string[]} classes
 *
 * @typedef {Object} DataAdapter
 * @property {string} kind                                          'synthetic' | 'vocabmaster'
 * @property {() => Promise<Account[]>} listAccounts
 * @property {(uid:string) => Promise<Account|null>} getAccount
 * @property {(ids:string[]) => Promise<ClassInfo[]>} getClasses
 * @property {(classId:string) => Promise<Object>} getClassSettings  vm_class_settings（學習計畫、每日新字數…）
 * @property {() => Promise<Course[]>} getCourses                    畫面只顯示 classIds 有目前班級的課程；真正的隔離要靠 Firestore 規則
 * @property {(courseIds:string[]) => Promise<Word[]>} getWords
 * @property {(uid:string) => Promise<UserDoc>} getUser
 * @property {(uid:string, patch:Object) => Promise<void>} updateUser  照 Firestore updateDoc：頂層欄位整個換掉
 */
import { createSyntheticAdapter } from './synthetic.mjs';
import { createVocabmasterAdapter } from './vocabmaster.mjs';

export function createAdapter(kind, opts = {}) {
  if (kind === 'synthetic') return createSyntheticAdapter(opts);
  if (kind === 'vocabmaster') return createVocabmasterAdapter(opts);
  throw new Error('unknown adapter: ' + kind);
}

// 這個班看得到的課程（只是畫面上的篩選；正式版另由 Firestore 規則擋讀取）。
export function visibleCourses(courses, classId) {
  return courses
    .filter(c => (c.classIds || (c.classId ? [c.classId] : [])).includes(classId))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

// 複習排程的 key：和 VocabMaster getSR 一樣，班級 ID_單字 ID，舊資料可能只有單字 ID。
export const srKey = (classId, wid) => (classId ? classId + '_' + wid : wid);
export const getSR = (user, classId, wid) => user?.sr?.[srKey(classId, wid)] || user?.sr?.[wid] || null;
