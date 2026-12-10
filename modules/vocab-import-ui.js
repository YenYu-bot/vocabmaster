import {quality,planRows,tidy} from './vocab-import.js?v=1825a3910e';
import {readVocabularyFile} from './vocab-file-readers.js?v=e65e9677f3';

export function bindVocabularyImport(panel, getExisting, save){
  const $=id=>panel.querySelector('#vm-file-'+id);
  const input=$('input'), status=$('status'), preview=$('preview'), lessons=$('lesson'), course=$('course'),
    list=$('rows'), ack=$('ack'), submit=$('commit'), count=$('count');
  let session=0, groups=[], active=null, busy=false, available=[];
  const msg=s=>{status.textContent=s;};
  const add=(root,tag,value)=>{const n=document.createElement(tag);n.textContent=value;root.append(n);return n;};
  const option=(root,value,title)=>{const o=add(root,'option',title);o.value=value;};
  const checkedRows=()=>active?.rows.filter(r=>r.selected&&!quality(r))||[];
  function update(){
    const current=course.value;
    const tally=planRows(checkedRows(),current?getExisting(current):[]);
    const blocked=(active?.rows||[]).filter(r=>quality(r)).length;
    count.textContent='可新增 '+tally.added.length+' 筆；重複 '+tally.duplicates+' 筆；意思不同不覆蓋 '+tally.conflicts+' 筆；待核對或缺答案 '+blocked+' 筆。';
    submit.disabled=busy||!ack.checked||!current||!tally.added.length;
  }
  function render(){
    active=groups[Number(lessons.value)]||null;
    list.replaceChildren();ack.checked=false;
    course.value=active?.cid||'';
    if(!active)return update();
    if(active.unreadable)add(list,'p','這一頁沒有抓到中英文配對；掃描版或非支援表格不會自動猜答案。');
    if(active.expected>active.rows.length)add(list,'p','有題號未抓到，請回原檔核對這一頁。');
    if(active.rows.length&&active.rows.every(r=>!r.en))add(list,'p','本段沒有英文答案。若是學用版，請改傳含英文答案的教用版。');
    for(const [i,row] of active.rows.entries()){
      const el=add(list,'fieldset','');
      el.className='vm-import-row';
      const sample=add(el,'legend',row.source);
      sample.className='text-sm text-muted';
      const include=document.createElement('input');
      include.type='checkbox';
      const toggle=add(el,'label','匯入這筆');
      toggle.prepend(include);toggle.className='vm-import-include';
      const detail=add(el,'div','');detail.className='vm-import-fields';
      for(const [key,caption] of [['en','英文'],['zh','中文']]){
        const label=add(detail,'label',caption);
        const field=document.createElement('input');
        field.type='text';field.maxLength=key==='en'?160:200;field.value=row[key];
        label.append(field);
        field.addEventListener('input',()=>{row[key]=tidy(field.value);row.selected=false;ack.checked=false;refresh();});
      }
      const warning=add(el,'p','');warning.className='text-sm';
      let verify;
      if(row.note){
        verify=add(el,'button','已和原檔核對這筆');
        verify.type='button';verify.className='btn btn-sm';
        verify.onclick=()=>{row.note='';ack.checked=false;refresh();};
      }
      function refresh(){
        const issue=quality(row);
        warning.textContent=issue||'';
        warning.hidden=!issue;
        include.disabled=!!issue;
        include.checked=!issue&&row.selected;
        if(verify)verify.hidden=!row.note;
        update();
      }
      include.onchange=()=>{row.selected=include.checked;ack.checked=false;update();};
      warning.id='vm-file-warning-'+i;
      include.setAttribute('aria-describedby',warning.id);
      refresh();
    }
    update();
  }
  function setBusy(value){
    busy=value;
    input.disabled=lessons.disabled=course.disabled=value;
  }
  function clear(){
    session++;groups=[];active=null;
    setBusy(false);
    input.value='';preview.hidden=true;lessons.replaceChildren();course.value='';
    list.replaceChildren();ack.checked=false;msg('');update();
  }
  function syncCourses(courses){
    available=courses;const current=active?.cid;
    course.replaceChildren();option(course,'','請選擇課程');
    for(const c of available)option(course,c.id,c.name);
    course.value=available.some(c=>c.id===current)?current:'';
    ack.checked=false;update();
  }
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    clear();const token=session;
    msg('正在辨識 '+file.name+'，尚未寫入任何單字。');
    try{
      const parsed=await readVocabularyFile(file);
      if(token!==session)return;
      if(!parsed.length||parsed.some(g=>g.rows.length>300))throw new Error('沒有可預覽的內容，或單段超過 300 筆。');
      groups=parsed.map(g=>({...g,rows:g.rows.map(r=>({...r,selected:!quality(r)}))}));
      groups.forEach((x,i)=>option(lessons,String(i),x.title+'（'+x.rows.length+' 筆）'));
      preview.hidden=false;msg(file.name+'：已辨識 '+groups.length+' 段。請逐段選課程並核對。');
      render();
    }catch(e){if(token===session)msg('未匯入：'+(e instanceof Error ? e.message : '無法讀取檔案，請確認檔案格式。'));}
  };
  lessons.onchange=()=>{msg('請核對所選課次的英文、中文和目標課程。');render();};
  course.onchange=()=>{if(active)active.cid=course.value;ack.checked=false;update();};
  ack.onchange=update;
  submit.onclick=async()=>{
    if(submit.disabled||!active||busy)return;
    const token=session,g=active,cid=course.value,rows=checkedRows().map(r=>({...r}));
    if(!available.some(c=>c.id===cid))return;
    setBusy(true);ack.checked=false;update();
    msg('正在寫入這一段，請稍候。');
    try{
      const r=await save(cid,rows);
      if(token!==session)return;
      msg('已新增 '+r.added.length+' 筆，略過重複 '+r.duplicates+' 筆、意思衝突 '+r.conflicts+' 筆。');
      if(active===g)ack.checked=false;
    }catch{if(token===session)msg('未確認是否寫入成功。請留在這一頁再試，已寫入的單字不會重複新增。');}
    finally{if(token===session){setBusy(false);update();}}
  };
  return {clear,syncCourses};
}
