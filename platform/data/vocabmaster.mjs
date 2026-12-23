// 正式資料層（VocabMaster 的 Firebase）。下一批才接；這一批不初始化 Firebase、不讀寫正式資料。
export function createVocabmasterAdapter() {
  const no = () => { throw new Error('VocabMaster 資料層還沒接上（not connected yet）'); };
  return { kind: 'vocabmaster', listAccounts: no, getAccount: no, getClasses: no, getClassSettings: no, getCourses: no, getWords: no, getUser: no, updateUser: no,
    saveExamRecord: no, getExamRecord: no, listExamRecords: no, getPracticeLog: no, savePracticeLog: no,
    getPhonicsLessons: no, getSkillProgress: no, saveSkillProgress: no };
}
