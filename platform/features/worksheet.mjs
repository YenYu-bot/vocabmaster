import { courseUnits, unitIds } from './course-select.mjs';
import { makeQuiz, wordListHtml, quizHtml, answerHtml, quizzable, PRINT_DIRS } from '../../modules/vocab-print.js';

// Only student-visible words in selected units; borrowed words keep their source ID,
// and a shared word appearing in two selected units is printed once.
export function worksheetScope(course, words, picked) {
  const units=courseUnits(course,words).filter(u=>picked.includes(u.id));
  const byId=new Map(words.map(w=>[w.id,w])), ids=[...new Set(units.flatMap(unitIds))];
  return {units,words:ids.map(id=>byId.get(id)).filter(Boolean)};
}
export function buildWorksheet(course, words, options, rand=Math.random) {
  const scope=worksheetScope(course,words,options.picked||[]);
  if(!scope.words.length)return {error:'請選擇有單字的單元'};
  if(!options.list&&!options.quiz&&!options.answer)return {error:'請勾選至少一種列印內容'};
  if(!Object.hasOwn(PRINT_DIRS,options.dir))return {error:'請選擇出題方向'};
  if(!Number.isInteger(options.count)||options.count<0||options.count>50)return {error:'小考題數請填 1～50（0 代表全部）'};
  if((options.quiz||options.answer)&&!quizzable(scope.words).length)return {error:'這個範圍沒有中英文完整的單字'};
  // 0=所有完整單字；題數可能少於指定值，以實際產生的題數顯示。
  const items=makeQuiz(scope.words,{dir:options.dir,count:options.count},rand);
  const sub=scope.units.map(u=>u.name).join('、')+(options.formal?'・教材列印':'・合成資料試跑');
  const html=(options.list?wordListHtml(course.name,scope.words,{ex:options.ex,sub}):'')+
    (options.quiz?quizHtml(course.name,items,{dir:options.dir,sub}):'')+
    (options.answer?answerHtml(course.name,items,{dir:options.dir,sub}):'');
  return {html,items,scope};
}
