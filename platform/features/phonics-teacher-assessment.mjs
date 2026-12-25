// 原課教師評量門檻：bhcs-phonics 4d6c1c8 src/p12/app4.js、src/p35/js/app4.js。
// 只登記老師實際評量所得的整數題數，不自動出題、批改、過關解鎖、發積分。
export const TEACHER_RUBRIC_VERSION='bhcs-phonics-4d6c1c8-v1';
const part=(id,label,max,min,hint)=>Object.freeze({id,label,max,min,hint});
const base=Object.freeze([
 part('read','看字唸',10,8,'3 秒內正確唸出'),
 part('dictation','聽寫',10,7,'紙筆作答後由老師核對'),
 part('transfer','新字遷移',5,3,'未教過的字，3 秒內正確唸出'),
 part('meaning','看英文說中文',20,16,'意思正確就算對')
]);
const stage=(n,parts)=>Object.freeze({n,title:n===5?'期末過關':'第 '+n+' 段過關',lesson:n*8,courseId:'ph'+n,parts:Object.freeze(parts)});
export const TEACHER_STAGES=Object.freeze([
 stage(1,[part('case','大小寫配對',26,24,'看大寫，說出或寫出小寫'),part('sound','看字母說音',26,22,'說出字母音，不是字母名稱'),part('first','聽字找開頭字母',10,8,'老師示範整字，學生指出字首'),part('writing','默寫 a～z',26,24,'紙筆默寫小寫，由老師批改')]),
 stage(2,[...base]),stage(3,[...base]),stage(4,[...base,part('syllable','拆音節',5,4,'說出聽到的拍數、重音，再唸出來')]),
 stage(5,[part('readMeaning','看字唸並說中文',50,45,'同一題讀音和中文都對才算對'),part('longDictation','長字聽寫',30,24,'20 個已教長字＋10 個未教雙音節字，老師依原測驗核對'),part('syllable','拆音節',10,8,'老師聽學生說出音節與重音並朗讀')])
]);
export const teacherStage=n=>TEACHER_STAGES.find(s=>s.n===Number(n))||null;
export function assignedTeacherStages(courses,classId){
 return TEACHER_STAGES.filter(s=>courses.some(c=>c.id===s.courseId&&c.classIds?.includes(classId)&&c.units?.some(u=>Number(u.lesson)===s.lesson)));
}
export function assessmentResult(n,counts){
 const s=teacherStage(n);
 if(!s||!counts||typeof counts!=='object'||Array.isArray(counts)||Object.keys(counts).length!==s.parts.length)return null;
 const parts=[];
 for(const p of s.parts){const correct=counts[p.id];if(!Number.isInteger(correct)||correct<0||correct>p.max)return null;parts.push({id:p.id,max:p.max,min:p.min,correct,passed:correct>=p.min});}
 return {stage:s.n,rubricVersion:TEACHER_RUBRIC_VERSION,parts,passed:parts.every(p=>p.passed)};
}
