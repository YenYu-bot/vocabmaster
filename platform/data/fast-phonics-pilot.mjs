// 第②步唯一驗收課：依使用者提供的 Fast Phonics_Word List_Eng.pdf 第一頁印刷編號 1–16。
// 字表不使用 PDF 抽取的交錯欄順序。既有百宏拼讀 L9 的 34 字是另一份教材；只引用本單元 16 個既有 ID，不新增重複字。
export const FAST_PHONICS_UNIT1 = Object.freeze(['bag','bat','can','cap','cat','dad','ham','jam','man','map','rag','sad','bad','fan','hat','lap']);
export const FAST_PHONICS_PILOT_ID = 'fp-pilot';
export const FAST_PHONICS_UNIT1_ID = 'FP1';
export const FAST_PHONICS_UNIT1_WORD_IDS = Object.freeze(FAST_PHONICS_UNIT1.map(en => 'w-ph-' + en));
export function fastPhonicsPilotCourse() {
  return {
    id: FAST_PHONICS_PILOT_ID, name: 'Fast Phonics（Unit 1 試跑）', classIds: ['demo-A'], sortOrder: -1,
    gradeLevel: '國小', units: [{
      id: FAST_PHONICS_UNIT1_ID, name: 'Unit 1 · 短母音 a', goal: '聽辨短母音 a /æ/，拼讀與拼寫 CVC 三音字。',
      groups: [{ rule: 'CVC 短母音 a', wordIds: FAST_PHONICS_UNIT1_WORD_IDS.slice() }],
      roles: Object.fromEntries(FAST_PHONICS_UNIT1_WORD_IDS.map(id => [id, 'core']))
    }]
  };
}
