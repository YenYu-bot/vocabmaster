// Reproduce source teacher prompt pool shapes, only for synthetic teacher previews.
// Never pad a pool or silently lower the original rubric; no trusted exam confidentiality in a static app.
import { TEACHER_POOLS } from '../data/phonics/teacher-pools.mjs';
import { phonicsWordId } from '../data/phonics-lessons.mjs';
import { courseUnits,unitIds } from './course-select.mjs';
import { assignedTeacherStages,teacherStage } from './phonics-teacher-assessment.mjs';
import { shuffle } from '../core/dom.mjs';
import { canDemonstrateWord } from './phonics-sound-cards.mjs';
import { hasHomophone } from './homophones.mjs';
const ALPHABET=[...'abcdefghijklmnopqrstuvwxyz'];
// Original src/p12/data.js SND; never synthesize any isolated sound.
const IPA=Object.freeze({a:'æ',b:'b',c:'k',d:'d',e:'ɛ',f:'f',g:'g',h:'h',i:'ɪ',j:'dʒ',k:'k',l:'l',m:'m',n:'n',o:'ɑ',p:'p',q:'kw',r:'r',s:'s',t:'t',u:'ʌ',v:'v',w:'w',x:'ks',y:'j',z:'z'});
const uniq=a=>[...new Set(a)];
export function teacherPromptPlan(n,classId,courses,words,rand=Math.random){
 const stage=teacherStage(n);
 if(!stage||!assignedTeacherStages(courses,classId).some(s=>s.n===n))throw Error('這班未分派對應原課段次');
 const own=courses.filter(c=>c.classIds?.includes(classId)),by=new Map(words.map(w=>[w.id,w]));
 const allKnown=cs=>new Set(cs.flatMap(c=>courseUnits(c,words).flatMap(unitIds)));
 const allowed=allKnown(own.filter(c=>n===5?['ph3','ph4','ph5'].includes(c.id):c.id===stage.courseId));
 // 期末原課抽已教第17～40堂；任一來源段未指派就不要換較窄的題庫冒充期末。
 if(n===5&&['ph3','ph4','ph5'].some(id=>!own.some(c=>c.id===id)))throw Error('期末題庫需分派第3～5段原課；未分派的段次不能出題');
 const get=en=>{const id=phonicsWordId(en),w=by.get(id);return allowed.has(id)&&w?.en===en?w:null;};
 const draw=(pool,count,why)=>{const options=uniq(pool);if(options.length<count)throw Error(why+'原課可用題庫不足 '+count+' 題（有 '+options.length+' 題），請先確認教材');return shuffle(options,rand).slice(0,count);};
 const letterItem=c=>({prompt:c.toUpperCase(),answer:c});
 const wordItem=(en,type,unseen=false)=>{const w=get(en);return {prompt:type==='dictation'?'紙筆聽寫':en,answer:en+(w?.zh?'・'+w.zh:''),audio:canDemonstrateWord(en)?en:null,unseen};};
 const syllItem=en=>{const s=TEACHER_POOLS.syll[en];if(!s)return null;return {prompt:en,answer:'口語拍數：'+s.beatCount+' 拍；原教案重音第 '+(Number(s.stress)+1)+' 拍'+(s.spelling?'；拼字切塊（非口語音節）：'+s.spelling:''),audio:canDemonstrateWord(en)?en:null,unseen:!get(en)};};
 const pool=n===1?[]:TEACHER_POOLS['stage'+n].filter(en=>get(en));
 const unseen=(n===5?TEACHER_POOLS.unseen5:TEACHER_POOLS['transfer'+n]||[]).filter(en=>!TEACHER_POOLS['stage'+n]?.includes(en)&&!get(en));
 const rows=[];
 for(const p of stage.parts){
  let questions=[],paper=false;
  switch(p.id){
   case 'case':questions=draw(ALPHABET,p.max,p.label).map(letterItem);break;
   case 'sound':questions=draw(ALPHABET,p.max,p.label).map(c=>({prompt:c,answer:'/'+IPA[c]+'/（字母音，老師真人示範）'}));break;
   case 'first':{
    const candidate=ALPHABET.filter(c=>c!=='x'&&TEACHER_POOLS.stage1[c]?.some(en=>get(en)&&canDemonstrateWord(en)));
    questions=draw(candidate,p.max,p.label).map(c=>{const en=draw(TEACHER_POOLS.stage1[c].filter(x=>get(x)&&canDemonstrateWord(x)),1,p.label)[0];return {prompt:'聽完整單字，找開頭字母',answer:en+' → '+c,audio:en};});
    break;
   }
   case 'writing':paper=true;break;
   case 'read':questions=draw(pool,p.max,p.label).map(en=>wordItem(en,'read'));break;
   case 'dictation':questions=draw(pool.filter(en=>canDemonstrateWord(en)&&!hasHomophone(en)),p.max,p.label).map(en=>wordItem(en,'dictation'));break;
   case 'transfer':questions=draw(unseen,p.max,p.label).map(en=>wordItem(en,'read',true));break;
   case 'meaning':case 'readMeaning':questions=draw(pool.filter(en=>get(en)?.zh),p.max,p.label).map(en=>wordItem(en,'read'));break;
   case 'longDictation':questions=[...draw(TEACHER_POOLS.long.filter(en=>get(en)&&canDemonstrateWord(en)&&!hasHomophone(en)),20,'已教長字聽寫').map(en=>wordItem(en,'dictation')),...draw(unseen.filter(en=>canDemonstrateWord(en)),10,'未教長字聽寫').map(en=>wordItem(en,'dictation',true))];break;
   case 'syllable':questions=draw((n===4?TEACHER_POOLS.syll4:TEACHER_POOLS.syll5).filter(en=>TEACHER_POOLS.syll[en]&&(get(en)||n===5&&unseen.includes(en))),p.max,p.label).map(syllItem);break;
   default:throw Error('未支援的原課評量項目');
  }
  if(!paper&&questions.length!==p.max)throw Error(p.label+'題數不符，不能出題');
  rows.push({...p,paper,questions});
 }
 return {stage:n,title:stage.title,parts:rows};
}
