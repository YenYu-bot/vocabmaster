/* 每一次自己練習存一筆，老師在「看成果」看得到。先放在這台裝置再送出；斷線就留著，下次打開再送，同一筆的編號固定，不會變兩筆。 */
const PLOG=(()=>{
 const D=BHP.data,me=BHP.me,stu=!!me&&me.role==='student',queue=()=>store.get('plq',[]);let busy=null;
 const send=async()=>{const tried=new Set();for(;;){const x=queue().find(x=>!tried.has(x.id));if(!x)return;tried.add(x.id);
  try{await D.saveLog(x.id,x.rec);store.set('plq',queue().filter(y=>y.id!==x.id))}
  // 資料庫不收（例如這一課已經收起來），試 4 次就不再送；斷線不算次數
  catch(e){console.warn(e.message);if(['rules','bad-log','other-class','not-self'].includes(e.reason))store.set('plq',queue().map(y=>y.id===x.id?{...y,n:(y.n||0)+1}:y).filter(y=>(y.n||0)<4))}}};
 const flush=()=>busy=busy||send().finally(()=>{busy=null});
 const add=(kind,lessons,total,rate,wrongIds,sec)=>{if(!stu||!lessons.length)return;const L=[...new Set(lessons)],id=D.newLogId();
  store.set('plq',[...queue(),{id,rec:BHD.logRecord({studentId:me.id,classId:BHP.clsId,courseId:BHP.courseOf(UKEY[L[0]].b),kind,lessons:L,total,rate,wrongIds,sec,day:D.logDay()})}].slice(-60));return flush().then(()=>!queue().some(x=>x.id===id))};
 return{add,flush}
})();
