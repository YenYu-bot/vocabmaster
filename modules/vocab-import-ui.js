import {quality,planRows,conflictNotes,splitRow,variantAnswer,tidy} from './vocab-import.js?v=81dec7316b';
import {readVocabularyFile} from './vocab-file-readers.js?v=659d3352c5';

const MAX_PREVIEW_ROWS=300;

export function bindVocabularyImport(panel, getExisting, save){
  const $=id=>panel.querySelector('#vm-file-'+id);
  const input=$('input'), status=$('status'), preview=$('preview'), lessons=$('lesson'), course=$('course'),
    list=$('rows'), ack=$('ack'), submit=$('commit'), count=$('count');
  const all=$('all'), issues=$('issues'), empty=$('empty'), next=$('next'), result=$('result');
  const help=$('course-help'), createToggle=$('create-toggle'), createForm=$('create'), createName=$('course-name'),
    createButton=$('create-button'), createStatus=$('create-status');
  const addWord=$('add-word'), addHelp=$('add-help');
  const addHint=addHelp.textContent;
  let destination={}, showCreate=false;
  let session=0, groups=[], active=null, busy=false, available=[], onlyIssues=false;
  let reviewRows=[], conflicts=new Map();
  // 意思衝突的單字不會匯入、也不覆蓋原資料，但要列出來讓老師知道是哪幾筆、怎麼處理。
  function conflictText(row){
    const c=conflicts.get(row);
    if(!c)return '';
    const en=tidy(row.en);
    if(c.kind==='existing')return '課程裡已有「'+en+'＝'+c.zh+'」，這筆意思不同，不會匯入，也不會改掉原本的。要改原本的意思請到「單字」頁編輯；不需要這筆就取消勾選。';
    return '這一段有 '+c.meanings.length+' 筆「'+en+'」意思不同（'+c.meanings.join('／')+'），目前都不會匯入。一字多義：把中文合併到其中一筆（例如「'+c.meanings.join('；')+'」），其他筆取消勾選。有一筆打錯：修正它或取消勾選。';
  }
  const needsReview=row=>!!(quality(row)||conflicts.has(row));
  function updateFilter(){
    conflicts=conflictNotes(active?.rows||[],course.value?getExisting(course.value):[]);
    for(const {paint} of reviewRows)paint();
    all.setAttribute('aria-pressed',String(!onlyIssues));
    issues.setAttribute('aria-pressed',String(onlyIssues));
    const blocked=reviewRows.filter(({row})=>needsReview(row)).length;
    issues.textContent='只看待核對（'+blocked+'）';
    let visible=0;
    for(const {el,row} of reviewRows){
      // Keep an item visible while it is being edited; do not take away keyboard focus.
      el.hidden=onlyIssues&&!needsReview(row)&&!el.contains(document.activeElement);
      if(!el.hidden)visible++;
    }
    empty.hidden=!onlyIssues||visible>0;
  }
  all.onclick=()=>{onlyIssues=false;updateFilter();};
  issues.onclick=()=>{onlyIssues=true;updateFilter();};
  list.addEventListener('focusout',()=>setTimeout(updateFilter,0));
  const msg=s=>{status.textContent=s;};
  const add=(root,tag,value)=>{const n=document.createElement(tag);n.textContent=value;root.append(n);return n;};
  const option=(root,value,title)=>{const o=add(root,'option',title);o.value=value;};
  const checkedRows=()=>active?.rows.filter(r=>r.selected&&!quality(r))||[];
  function update(){
    const current=course.value;
    const label=destination.label;
    const selected=available.find(c=>c.id===current);
    const canCreate=!!active&&!!destination.create;
    createToggle.hidden=!canCreate||!destination.prep;
    createToggle.disabled=busy;
    createToggle.setAttribute('aria-expanded',String(showCreate));
    createForm.hidden=!canCreate||(destination.prep?!showCreate:!!available.length);
    createButton.textContent=destination.prep?'建立未指派課程':'在本班新增課程';
    course.disabled=busy||!available.length;
    const atLimit=(active?.rows.length||0)>=MAX_PREVIEW_ROWS;
    addWord.disabled=busy||!active||atLimit;
    addHelp.textContent=atLimit?'這一段已達 '+MAX_PREVIEW_ROWS+' 筆。其餘單字可用下方「手動貼上單字」補入。':addHint;
    for(const btn of list.querySelectorAll('[data-remove-manual]'))btn.disabled=busy;
    createName.disabled=createButton.disabled=busy;
    help.textContent=destination.loading?'正在讀取新班級的課程，請稍候。'
      :selected?.unassigned?'這是未指派課程。備課完成後，到「教材 → 課程」指派班級。'
      :destination.prep&&!available.length?(label?'「'+label+'」沒有可匯入的課程，教材庫也沒有未指派課程。可以先新增未指派課程。':'目前沒有未指派課程。請先新增課程，不用選班級。')
      :destination.prep?(label?'可選未指派課程，或「'+label+'」的課程。':'可直接新增或選擇未指派課程，不需要先選班級。')
      :!label?'請先在上方選擇班級。'
      :available.length?'目前顯示「'+label+'」的課程。'
      : '「'+label+'」沒有可匯入的課程。可在下方新增，或在上方切換到已有課程的班級；預覽會保留。';
    const tally=planRows(checkedRows(),current?getExisting(current):[]);
    const blocked=(active?.rows||[]).filter(r=>quality(r)).length;
    count.textContent='可新增 '+tally.added.length+' 筆；重複 '+tally.duplicates+' 筆；意思不同不覆蓋 '+tally.conflicts+' 筆；待核對或缺答案 '+blocked+' 筆。';
    submit.disabled=busy||!ack.checked||!current||!tally.added.length;
    next.textContent=busy?'正在匯入，請稍候。'
      :!active?''
      :!available.length?'目前沒有可匯入的課程，請看上方「選課程」的說明。'
      :!current?'請先選擇要匯入的課程。'
      :!tally.added.length?'目前沒有可新增的單字。請核對待處理項目，並勾選要新增的單字。'
      :!ack.checked?'核對完成後，勾選下方確認欄再匯入。'
      :'將新增 '+tally.added.length+' 筆到「'+(available.find(c=>c.id===current)?.name||current)+'」。已存在的單字不會覆蓋。'+(selected?.unassigned?' 本次只匯入，不會指派班級。':'');
  }
  function updateLessonLabel(){
    const label=lessons.selectedOptions[0];
    if(label&&active)label.textContent=active.title+'（'+active.rows.length+' 筆）';
  }
  addWord.onclick=()=>{
    if(addWord.disabled||!active||busy||active.rows.length>=MAX_PREVIEW_ROWS)return;
    active.rows.unshift({en:'',zh:'',source:'手動補入',manual:true,selected:false});
    updateLessonLabel();
    render();
    list.querySelector('[data-manual-row] input[type="text"]')?.focus();
  };
  function render(){
    active=groups[Number(lessons.value)]||null;
    list.replaceChildren();reviewRows=[];onlyIssues=false;ack.checked=false;result.textContent='';
    course.value=active?.cid||'';
    if(!active){updateFilter();return update();}
    if(active.unreadable)add(list,'p','這一頁沒有抓到中英文配對；掃描版或非支援表格不會自動猜答案。');
    const coverage=active.pdfCoverage;
    if(coverage?.unpaired.length){
      const notice=add(list,'div','');
      notice.dataset.pdfUnpaired='';
      add(notice,'p','原檔第 '+coverage.page+' 頁：偵測到 '+coverage.unpaired.length+' 個題號，未自動配對出完整單字。請對照原檔；手動補入不會改變這份辨識結果。');
      const markers=add(notice,'ul','');
      for(const {number,column,occurrence} of coverage.unpaired){
        add(markers,'li','第 '+column+' 欄 · 第 '+number+' 題'+(occurrence?'（本欄第 '+occurrence+' 個同號）':''));
      }
    }
    if(coverage?.numberingGap){
      const gap=add(list,'p','偵測到的題號不連續，可能是原檔的編號方式，請對照原檔確認。');
      gap.dataset.pdfNumberingGap='';
    }
    if(active.rows.length&&active.rows.every(r=>!r.en))add(list,'p','本段沒有英文答案。若是學用版，請改傳含英文答案的教用版。');
    for(const [i,row] of active.rows.entries()){
      const el=add(list,'fieldset','');
      el.className='vm-import-row';
      if(row.manual)el.dataset.manualRow='';
      const sample=add(el,'legend',row.source);
      sample.className='text-sm text-muted';
      const include=document.createElement('input');
      include.type='checkbox';
      const toggle=add(el,'label','匯入這筆');
      toggle.prepend(include);toggle.className='vm-import-include';
      const detail=add(el,'div','');detail.className='vm-import-fields';
      const fields={};
      for(const [key,caption] of [['en','英文'],['zh','中文']]){
        const label=add(detail,'label',caption);
        const field=document.createElement('input');
        field.type='text';field.maxLength=key==='en'?160:200;field.value=row[key];
        label.append(field);fields[key]=field;
        field.addEventListener('input',()=>{
          row[key]=tidy(field.value);row.selected=false;ack.checked=false;
          if(key==='en')row.multi=undefined;
          refresh();
        });
      }
      const warning=add(el,'p','');warning.className='text-sm';
      if(row.manual){
        const remove=add(el,'button','移除此筆預覽');
        remove.type='button';remove.className='btn btn-sm';remove.dataset.removeManual='';
        remove.title='只移除預覽，不刪除已匯入的單字';
        remove.onclick=()=>{
          if(busy||!active)return;
          const at=active.rows.indexOf(row);
          if(at<0)return;
          active.rows.splice(at,1);
          updateLessonLabel();
          render();
          addWord.focus();
        };
      }
      let verify;
      if(row.note){
        verify=add(el,'button','已和原檔核對這筆');
        verify.type='button';verify.className='btn btn-sm';
        verify.onclick=()=>{row.note='';ack.checked=false;refresh(false);include.focus();updateFilter();update();};
      }
      // 斜線分開的多個英文答案：老師選拆成多筆（單複數），或同一題接受這些拼法（拼法變體）。
      const choices=add(el,'div','');choices.className='vm-import-choices';
      const split=add(choices,'button','');split.type='button';split.className='btn btn-sm';
      const variants=add(choices,'button','');variants.type='button';variants.className='btn btn-sm';
      const undo=add(choices,'button','改回待選擇');undo.type='button';undo.className='btn btn-sm';
      const chosen=add(el,'p','');chosen.className='text-sm text-muted';
      split.onclick=()=>{
        const at=active.rows.indexOf(row);
        if(at<0)return;
        active.rows.splice(at,1,...splitRow(row));
        updateLessonLabel();
        ack.checked=false;
        render();
        msg('已拆成多筆，顯示全部單字。中文相同時可加註（例如單數、複數），核對後再勾選。');
      };
      variants.onclick=()=>{
        row.multi='variants';row.en=variantAnswer(row.en);fields.en.value=row.en;
        row.selected=false;ack.checked=false;refresh(false);include.focus();updateFilter();update();
      };
      undo.onclick=()=>{row.multi=undefined;row.selected=false;ack.checked=false;refresh(false);split.focus();updateFilter();update();};
      function refresh(paint=true){
        const issue=quality(row);
        const parts=tidy(row.en).split('/').filter(p=>p.trim()).length;
        const choose=parts>1&&issue.startsWith('有 '+parts+' 個英文答案'), picked=row.multi==='variants';
        split.textContent='拆成 '+parts+' 筆（例如單數、複數）';
        variants.textContent='同一題接受這 '+parts+' 種拼法';
        split.hidden=variants.hidden=!choose;
        undo.hidden=!picked;
        choices.hidden=!choose&&!picked;
        chosen.textContent=row.multi==='variants'?'拼字題輸入其中任一種拼法都算對。':'';
        chosen.hidden=!chosen.textContent;
        include.disabled=!!issue;
        include.checked=!issue&&row.selected;
        if(verify)verify.hidden=!row.note;
        if(paint){updateFilter();update();}
      }
      function paintWarning(){
        const issue=row.manual&&(!row.en||!row.zh)?'請填上英文和中文':quality(row)||conflictText(row);
        el.classList.toggle('vm-import-needs-review',!!issue);
        warning.textContent=issue?'待核對：'+issue:'';
        warning.hidden=!issue;
      }
      reviewRows.push({el,row,paint:paintWarning});
      include.onchange=()=>{row.selected=include.checked;ack.checked=false;updateFilter();update();};
      warning.id='vm-file-warning-'+i;
      include.setAttribute('aria-describedby',warning.id);
      refresh(false);
    }
    updateFilter();update();
  }
  function setBusy(value){
    busy=value;
    input.disabled=lessons.disabled=value;
  }
  function clear(){
    session++;groups=[];active=null;
    setBusy(false);
    input.value='';preview.hidden=true;lessons.replaceChildren();course.value='';
    list.replaceChildren();reviewRows=[];onlyIssues=false;result.textContent='';
    showCreate=false;createName.value='';createStatus.textContent='';
    ack.checked=false;msg('');updateFilter();update();
  }
  function syncCourses(courses,context=destination){
    destination=context;available=[...courses];const current=active?.cid;
    course.replaceChildren();option(course,'','請選擇課程');
    for(const [label,entries] of [['未指派課程（備課用）',available.filter(c=>c.unassigned)],
        ['目前班級的課程',available.filter(c=>!c.unassigned)]]){
      if(!entries.length)continue;
      const group=document.createElement('optgroup');group.label=label;
      for(const c of entries)option(group,c.id,c.name);
      course.append(group);
    }
    course.value=available.some(c=>c.id===current)?current:'';
    ack.checked=false;updateFilter();update();
  }
  function prepareClassChange(){
    if(busy)clear();
    for(const group of groups)delete group.cid;
    showCreate=false;createName.value='';createStatus.textContent='';result.textContent='';
    syncCourses([], {loading:true});
  }
  createToggle.onclick=()=>{showCreate=!showCreate;update();if(showCreate)createName.focus();};
  createForm.onsubmit=async e=>{
    e.preventDefault();
    const name=createName.value.trim(), create=destination.create;
    if(!name||!create||busy||!active||createForm.hidden)return;
    const token=session, g=active, context=destination;
    const current=()=>token===session&&destination===context&&active===g;
    setBusy(true);createStatus.textContent='正在新增課程…';update();
    try{
      const created=await create(name);
      if(!current())return;
      g.cid=created.id;
      showCreate=false;createName.value='';createStatus.textContent='';
      syncCourses([...available,created]);
      msg('已新增並選取「'+created.name+'」。單字尚未匯入，請先核對。');
    }catch{
      if(current())createStatus.textContent='未確認課程是否新增成功。請先到「教材 → 課程」確認，避免重複建立。';
    }finally{
      if(current()){setBusy(false);update();}
    }
  };
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    clear();const token=session;
    msg('正在辨識 '+file.name+'，尚未寫入任何單字。');
    try{
      const parsed=await readVocabularyFile(file);
      if(token!==session)return;
      if(!parsed.length||parsed.some(g=>g.rows.length>MAX_PREVIEW_ROWS))throw new Error('沒有可預覽的內容，或單段超過 300 筆。');
      groups=parsed.map(g=>({...g,rows:g.rows.map(r=>({...r,selected:!quality(r)}))}));
      groups.forEach((x,i)=>option(lessons,String(i),x.title+'（'+x.rows.length+' 筆）'));
      preview.hidden=false;msg(file.name+'：已辨識 '+groups.length+' 段。請逐段選課程並核對。');
      render();
    }catch(e){if(token===session)msg('未匯入：'+(e instanceof Error ? e.message : '無法讀取檔案，請確認檔案格式。'));}
  };
  lessons.onchange=()=>{msg('請核對所選課次的英文、中文和目標課程。');render();};
  course.onchange=()=>{if(active)active.cid=course.value;ack.checked=false;updateFilter();update();};
  ack.onchange=update;
  submit.onclick=async()=>{
    if(submit.disabled||!active||busy)return;
    const token=session,g=active,cid=course.value,rows=checkedRows().map(r=>({...r}));
    if(!available.some(c=>c.id===cid))return;
    setBusy(true);ack.checked=false;update();
    result.textContent='';
    try{
      const r=await save(cid,rows);
      if(token!==session)return;
      result.textContent='已新增 '+r.added.length+' 筆，略過重複 '+r.duplicates+' 筆、意思衝突 '+r.conflicts+' 筆。';
      if(active===g){ack.checked=false;updateFilter();}
    }catch{if(token===session)result.textContent='未確認是否寫入成功。請留在這一頁再試，已寫入的單字不會重複新增。';}
    finally{if(token===session){setBusy(false);update();}}
  };
  return {clear,syncCourses,prepareClassChange};
}
