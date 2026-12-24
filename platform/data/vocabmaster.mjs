// 正式資料層（VocabMaster 的 Firebase）。下一批才接；這一批不初始化 Firebase、不讀寫正式資料。
// 第 4 批加的方法（登入的人、老師端、排名）也先列在這裡：呼叫就丟錯，不會偷偷連網路。
const METHODS = ['listAccounts', 'getAccount', 'getClasses', 'getClassSettings', 'getCourses', 'getWords', 'getUser', 'updateUser',
  'saveExamRecord', 'getExamRecord', 'listExamRecords', 'getPracticeLog', 'savePracticeLog', 'getPhonicsLessons', 'getSkillProgress', 'saveSkillProgress',
  'signIn', 'signOut', 'whoami', 'listStaff', 'getStaff', 'staffClasses', 'listClassStudents', 'listClassProgress', 'listClassExamRecords', 'listClassSkills',
  'setCourseClasses', 'listRank'];
export function createVocabmasterAdapter() {
  const no = () => { throw new Error('VocabMaster 資料層還沒接上（not connected yet）'); };
  return { kind: 'vocabmaster', ...Object.fromEntries(METHODS.map(m => [m, no])) };
}
