const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {doc,getDoc,setDoc,deleteDoc}=require('firebase/firestore');
module.exports=async({p,q,wait,has,login,logout,people,A,B,env,width,administrator})=>{
 const seed=fn=>env.withSecurityRulesDisabled(c=>fn(c.firestore()));
 let before;
 await seed(async db=>{const read=async id=>(await getDoc(doc(db,'vm_bundles',id))).data();before={courses:await read('courses'),index:await read('_index'),user:(await getDoc(doc(db,'vm_users',people[0].id))).data()};});
 const created=[];const click=async(x,s)=>{await x.locator(s).evaluate(el=>el.scrollIntoView({block:'center'}));await x.click(s);};
 const hash=async(x,h)=>x.evaluate(h=>location.hash=h,h);
 const list=async x=>x.locator('#ec-words [data-wid]').evaluateAll(xs=>xs.map(el=>({id:el.dataset.wid,name:el.querySelector('b').textContent})));
 const row=async(x,name)=>{const r=x.locator('#ec-words [data-wid]').filter({hasText:name});await r.waitFor();return r.getAttribute('data-wid');};
 try{
  await login(p,people[4]);await has(p,'#who','合成老師');await has(q,'#who','合成老師');await hash(p,'#staff-edit');await wait(p,'#ec-new');
  assert.equal(await p.locator('[data-ec="uiB"]').count(),0);
  const name='合成教材測試'+width;await p.fill('#ec-new',name);await click(p,'#ec-create');await has(p,'#ec-name',name);
  const id=await p.locator('#ec-course').getAttribute('data-course');created.push(id);
  assert.ok(id.startsWith('c-'));await click(p,'#ec-meta');await p.fill('#cm-category','合成分類');await p.selectOption('#cm-grade','國小');await p.fill('#cm-edition','自編');await p.fill('#cm-volume','第 2 冊');await click(p,'#cm-save');await has(p,'#ec-meta-text','合成分類・國小・自編・第 2 冊');
  await p.fill('#ec-unit','Unit 1');await click(p,'#ec-unit-add');await p.locator('#ew-unit option').filter({hasText:'Unit 1'}).waitFor({state:'attached'});
  const unit=await p.locator('#ew-unit option').filter({hasText:'Unit 1'}).getAttribute('value');
  await p.fill('#ew-en','colour');await p.fill('#ew-zh','顏色');await p.selectOption('#ew-unit',unit);await click(p,'#ew-save');const colour=await row(p,'colour');
  // Another actual SDK session opens the same word, then the first saves.
  await hash(q,'#staff-edit');await wait(q,'#ec-new');if(!(await q.locator('[data-ec="'+id+'"]').count()))await q.reload();
  await wait(q,'[data-ec="'+id+'"]');await click(q,'[data-ec="'+id+'"]');await row(q,'colour');
  await click(q,'[data-ew="'+colour+'"]');await wait(q,'#ee-ok');
  await click(p,'[data-ew="'+colour+'"]');await p.fill('#ee-zh','顏色；色彩');await p.fill('#ee-alias','color');await click(p,'#ee-ok');await has(p,'#ec-words','顏色；色彩');
  await q.fill('#ee-zh','舊資料不應覆蓋');await click(q,'#ee-ok');await has(q,'#ee-msg','單字已變更');await q.locator('.modal-back [data-close]').click();
  // Import text, duplicate and conflicting meaning must not overwrite the first word.
  await p.selectOption('#ec-import-unit',unit);await p.fill('#ec-paste','colour | 顏色；色彩\ntree | 樹\nwoman / women | 女人');
  await click(p,'#ec-parse');assert.ok(await p.locator('#ec-import').isDisabled());
  await p.locator('[data-review-row="2"] [data-review="en"]').fill('woman');await click(p,'#ec-review-add');await p.locator('[data-review-row="3"] [data-review="en"]').fill('women');await p.locator('[data-review-row="3"] [data-review="zh"]').fill('女人們');
  await click(p,'#ec-import');await row(p,'women');assert.equal((await list(p)).length,4);
  // Actual browser File input + original invalid signature handler. Successful groups
  // are deterministic parser-output fixtures (PDF/DOC/DOCX parser internals separately tested).
  const f=p.locator('#ec-file');await f.setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('bad')});await has(p,'#ec-file-status','無法辨識檔案格式');
  for(const ext of ['pdf','doc','docx']){
    await f.setInputFiles({name:'synthetic-'+ext+'.'+ext,mimeType:'application/octet-stream',buffer:Buffer.from('fixture')});await has(p,'#ec-file-status','辨識完成');await click(p,'[data-file-group="0"]');
    assert.ok(await p.locator('#ec-import').isDisabled());await has(p,'#ec-preview','尚未配對題號');
  }
  await p.locator('[data-review-row="1"] [data-review="en"]').fill('lantern');await p.locator('[data-review-confirm="1"]').check();await p.locator('#ec-file-ack').check();
  await p.selectOption('#ec-import-unit',unit);await click(p,'#ec-import');await row(p,'lantern');await has(p,'[data-file-group="0"]','已處理');
  await click(p,'[data-file-group="1"]');await p.locator('#ec-file-ack').check();await p.selectOption('#ec-import-unit',unit);await click(p,'#ec-import');await row(p,'harbor');
  assert.equal((await list(p)).length,7);
  if(process.env.PARSER_FIXTURES){
    for(const ext of ['pdf','doc','docx']){
      await f.setInputFiles(path.join(process.env.PARSER_FIXTURES,'fixture.'+ext));await has(p,'#ec-file-status','辨識完成');await click(p,'[data-file-group="0"]');
      const rows=await p.locator('[data-review-row]').evaluateAll(xs=>xs.map(x=>[x.querySelector('[data-review="en"]').value,x.querySelector('[data-review="zh"]').value]));
      assert.deepEqual(rows,[['apple','蘋果'],['banana','香蕉'],['orange','橘子']]);
      for(const checkbox of await p.locator('[data-review-confirm]').all())await checkbox.check();
      await p.locator('#ec-file-ack').check();await p.selectOption('#ec-import-unit',unit);await click(p,'#ec-import');await has(p,'[data-file-group="0"]','已處理');
      assert.equal((await list(p)).length,10);
    }
    console.log('  ok actual PDF/DOC/DOCX File import to real demo Firebase, 3/3 source pairs and duplicate skip @ '+width);
  }

  // Print exact captured snapshot, no previous report or other class.
  await click(p,'#ec-print');await wait(p,'#wp-generate');await p.fill('#wp-count','3');await p.selectOption('#wp-dir','mix');await click(p,'#wp-generate');
  const ids=async(s)=>p.locator(s+' [data-item]').evaluateAll(xs=>xs.map(x=>x.dataset.item));
  const quiz=await ids('#wp-preview [data-sheet="quiz"]');assert.equal(quiz.length,3);assert.deepEqual(await ids('#wp-preview [data-sheet="answer"]'),quiz);
  assert.match(await p.locator('#wp-preview').innerText(),/教材列印/);assert.doesNotMatch(await p.locator('#wp-preview').innerText(),/合成資料試跑/);
  await p.selectOption('#wp-dir','en2zh');assert.ok(await p.locator('#wp-print').isDisabled());await click(p,'#wp-generate');
  await p.evaluate(()=>{window.print=()=>{window.printCalled=true;};});await click(p,'#wp-print');assert.ok(await p.evaluate(()=>window.printCalled));
  await p.emulateMedia({media:'print'});assert.ok(await p.locator('#platform-print-sheet').isVisible());assert.ok(!await p.locator('#view').isVisible());assert.deepEqual(await ids('#platform-print-sheet [data-sheet="quiz"]'),await ids('#platform-print-sheet [data-sheet="answer"]'));
  const pdf=await p.pdf({format:'A4',printBackground:true});assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  await p.emulateMedia({media:'screen'});await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));assert.equal(await p.locator('#platform-print-sheet').count(),0);await p.locator('.modal-back [data-close]').click();
  const lantern=await row(p,'lantern');await click(p,'[data-ewdel="'+lantern+'"]');await click(p,'#wd-ok');await p.locator('[data-wid="'+lantern+'"]').waitFor({state:'detached'});
  // Verify stored actual docs: ID stable, other class/learner unchanged.
  await seed(async db=>{const cs=(await getDoc(doc(db,'vm_bundles','courses'))).data(),ix=(await getDoc(doc(db,'vm_bundles','_index'))).data(),w=(await getDoc(doc(db,'vm_bundles','w_'+id))).data();
    assert.deepEqual(cs.items[id].classIds,[A]);assert.equal(cs.items[id].category,'合成分類');assert.equal(cs.items[id].volume,'第 2 冊');assert.equal(cs.ver,ix.c);assert.equal(w.ver,ix.w[id]);assert.equal(w.words[colour].zh,'顏色；色彩');assert.equal(w.words[lantern],undefined);assert.deepEqual(w.words[colour].accept,[{en:'color',inSentence:false}]);assert.deepEqual(cs.items.uiB,before.courses.items.uiB);assert.deepEqual((await getDoc(doc(db,'vm_users',people[0].id))).data(),before.user);});
  await click(p,'[data-ew="'+colour+'"]');await hash(p,'#staff');await p.locator('#ee-ok').waitFor({state:'detached'});await logout(p);await wait(q,'#firebase-login-form');
  // Supervisor may create an unassigned course; no implicit class assignment.
  await login(p,administrator);await has(p,'#who','主管');await hash(p,'#staff-edit');await wait(p,'#ec-new');await p.fill('#ec-new','主管未分派'+width);await click(p,'#ec-create');await has(p,'#ec-name','主管未分派'+width);
  const unassigned=await p.locator('#ec-course').getAttribute('data-course');created.push(unassigned);
  await seed(async db=>assert.deepEqual((await getDoc(doc(db,'vm_bundles','courses'))).data().items[unassigned].classIds,[]));
  await logout(p);await wait(q,'#firebase-login-form');
  console.log('  ok real staff materials: class scope, fresh metadata, stale word CAS, file-review fixture writes, same PDF/answers, admin unassigned @ '+width);
 }finally{
  // Test fixture cleanup only: restore exact synthetic bundle snapshots for next viewport.
  await seed(async db=>{await setDoc(doc(db,'vm_bundles','courses'),before.courses);await setDoc(doc(db,'vm_bundles','_index'),before.index);for(const id of created)await deleteDoc(doc(db,'vm_bundles','w_'+id));});
 }
};
