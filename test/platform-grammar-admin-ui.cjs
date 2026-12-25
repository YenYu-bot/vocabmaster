const assert=require('node:assert/strict'),{doc,getDoc,setDoc,deleteDoc,getDocs,collection,query,where}=require('firebase/firestore');
const fs=require('node:fs'),path=require('node:path');
module.exports=async({p,q,url,wait,has,login,logout,teacher,student,env,width,day})=>{
 const seed=fn=>env.withSecurityRulesDisabled(c=>fn(c.firestore()));
 const click=async(x,s)=>{await x.locator(s).evaluate(el=>el.scrollIntoView({block:'center'}));await x.click(s);};
 const route=async(x,h)=>{await x.evaluate(h=>location.hash=h,h);await wait(x,'#gb-help');};
 const names=['合成文法A '+width,'合成文法B '+width],ids=[];
 const text='（　）We ＿＿ ready.\n（A）are（B）is（C）am\n答案：（A）\n解析：We 用 are。\n（　）They ＿＿ ready.\n（A）are（B）is（C）am\n答案：（A）';
 const readSet=async id=>{let r;await seed(async db=>{r=(await getDoc(doc(db,'vm_grammar_sets',id))).data();});return r;};
 try{
   await p.goto(url+'#login');await login(p,teacher);await has(p,'#who',teacher.name);await route(p,'#staff-edit-grammar');
   for(const name of names){await p.fill('#gb-name',name);await click(p,'#gb-create');await has(p,'#gb-import',name);ids.push(await p.locator('#gb-sets li').filter({hasText:name}).getAttribute('data-gset'));}
   const [a,b]=ids, row=id=>'[data-gset="'+id+'"]';
   await click(p,'[data-gimport="'+a+'"]');await has(p,'#gb-import',names[0]);
   await p.fill('#gb-text',text+'\n（　）I ___ here.\n（A）am（B）is');await click(p,'#gb-parse');await has(p,'#gb-preview','格式不完整');assert.equal(await p.locator('#gb-confirm').count(),0);
   await p.fill('#gb-text',text);await click(p,'#gb-parse');await has(p,'#gb-preview','解析到 2 題');await click(p,'#gb-confirm');await has(p,row(a),'2 題');
   await click(p,'[data-gimport="'+a+'"]');await has(p,'#gb-import',names[0]);await p.fill('#gb-text',text);await click(p,'#gb-parse');await has(p,'#gb-preview','略過重複 2 題');await click(p,'#gb-confirm');await has(p,row(a),'2 題');
   assert.equal((await readSet(a)).grammarRevision,1);
   // Another tab opens a preview of A; first tab adds a third question using actual Word selection.
   await q.reload();await route(q,'#staff-edit-grammar');await click(q,'[data-gimport="'+a+'"]');await has(q,'#gb-import',names[0]);await q.fill('#gb-text','（　）I ＿＿ here.\n（A）am（B）is\n答案：（A）');await click(q,'#gb-parse');await has(q,'#gb-preview','準備新增 1 題');
   await click(p,'[data-gimport="'+a+'"]');await has(p,'#gb-import',names[0]);
   const actual=process.env.PARSER_FIXTURES&&fs.existsSync(path.join(process.env.PARSER_FIXTURES,'grammar.docx'));
   await p.setInputFiles('#gb-file',actual?path.join(process.env.PARSER_FIXTURES,'grammar.docx'):{name:'synthetic-grammar.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from('fixture')});
   await has(p,'#gb-file-status','已擷取文字');await click(p,'#gb-parse');await has(p,'#gb-preview','解析到 1 題');
   // Actual document and test fixture must use a third, nonduplicate stem.
   await click(p,'#gb-confirm');await has(p,row(a),'3 題');
   await click(q,'#gb-confirm');await has(q,'#gb-preview','題組已被更新');
   assert.equal((await readSet(a)).count,3);
   await click(p,'[data-gview="'+a+'"]');await wait(p,'#gb-questions');await click(p,'#gb-questions li:first-child [data-gqdel]');await wait(p,'#gq-delete-ok');await click(p,'#gq-delete-ok');await has(p,row(a),'2 題');
   await click(p,'[data-gdel="'+b+'"]');await wait(p,'#gd-ok');await click(p,'#gd-ok');await p.locator(row(b)).waitFor({state:'detached'});
   assert.equal((await readSet(a)).count,2);assert.equal((await readSet(a)).grammarRevision,3);
   await logout(p);await wait(q,'#firebase-login-form');
   await login(p,student);await has(p,'#who',student.name);await p.evaluate(()=>location.hash='#course-grammar');await wait(p,'#gr-sets');await click(p,'[data-gstart="'+a+'"]');
   for(let i=0;i<2;i++){await click(p,'[data-gopt="0"]');await click(p,'#g-next');}
   await has(p,'#gr-gain','+10');
   // Preserve result on refresh after shared question bank removal. The test only edits synthetic emulator fixtures.
   await seed(async db=>{const rows=await getDocs(query(collection(db,'vm_grammar_questions'),where('setId','==',a)));for(const x of rows.docs)await deleteDoc(x.ref);await deleteDoc(doc(db,'vm_grammar_sets',a));});
   await p.reload();await has(p,'#gr-gain','+10');await has(p,'#gr-result',names[0]);
   await logout(p);await wait(q,'#firebase-login-form');
   console.log('  ok real grammar editor create, incomplete source, preview, duplicate, Word selection, stale tab, confirmed delete, student score/result @ '+width+(actual?' actual DOCX':' fixture DOCX'));
 }finally{
   await seed(async db=>{for(const id of ids){const rows=await getDocs(query(collection(db,'vm_grammar_questions'),where('setId','==',id)));for(const x of rows.docs)await deleteDoc(x.ref);await deleteDoc(doc(db,'vm_grammar_sets',id));}await deleteDoc(doc(db,'vm_users',student.id));await deleteDoc(doc(db,'vm_rank',student.id));});
 }
};
