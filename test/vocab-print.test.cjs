const { test }=require('node:test');
const assert=require('node:assert/strict');
const f=import('../modules/vocab-print.js');
const words=[{id:'a',en:'apple',zh:'蘋果',pos:'n.'},{id:'b',en:'<b>bold</b> "q"',zh:'粗<i>體</i>',pos:'adj.'},
  {id:'c',en:'run',zh:'跑',pos:'v.'},{id:'d',en:'blue',zh:'藍色的'},{id:'e',en:'no-zh',zh:' '}];
const ids=(html,sheet)=>[...html.split(`data-sheet="${sheet}"`)[1].matchAll(/<li data-item="([^"]*)"/g)].map(m=>m[1]);
const texts=(html,sheet,cls)=>[...html.split(`data-sheet="${sheet}"`)[1].matchAll(new RegExp(`<span class="${cls}">(.*?)</span>(?=<span class|</li>)`,'g'))].map(m=>m[1]);

test('quiz and answer sheet come from one shuffle: same items, same order, same prompts',async()=>{
  const {makeQuiz,quizHtml,answerHtml}=await f;
  for(const dir of ['zh2en','en2zh','mix']){
    const items=makeQuiz(words,{dir});
    assert.equal(items.length,4,'words without Chinese are left out of quizzes');
    assert.deepEqual(items.map(q=>q.n),[1,2,3,4]);
    const q=quizHtml('T',items,{dir}), a=answerHtml('T',items,{dir});
    assert.deepEqual(ids(q,'quiz'),items.map(x=>x.id));
    assert.deepEqual(ids(a,'answer'),ids(q,'quiz'));
    assert.deepEqual(texts(a,'answer','ps-q'),texts(q,'quiz','ps-q'));
    assert.equal(texts(a,'answer','ps-a').length,4);
    assert.match(q,/姓名.*班級.*日期.*分數/s);
  }
  assert.deepEqual(makeQuiz(words,{dir:'mix'}).map(x=>x.ask),['zh','en','zh','en']);
  assert.ok(makeQuiz(words,{dir:'en2zh'}).every(x=>x.ask==='en'));
  assert.equal(makeQuiz(words,{count:2}).length,2);
  assert.equal(makeQuiz(words,{count:99}).length,4);
  const fixed=()=>0.5;
  assert.deepEqual(makeQuiz(words,{},fixed).map(x=>x.id),makeQuiz(words,{},fixed).map(x=>x.id));
});

test('every sheet escapes words and titles',async()=>{
  const {makeQuiz,wordListHtml,quizHtml,answerHtml}=await f;
  const items=makeQuiz(words,{dir:'mix'});
  const html=wordListHtml('<i>課</i>',words.map(w=>({...w,ex:'An <b>x</b>',phonetic:'"p"'})),{ex:true})+quizHtml('<i>課</i>',items)+answerHtml('<i>課</i>',items);
  assert.doesNotMatch(html,/<b>|<i>|"q"|"p"/);
  assert.match(html,/&lt;b&gt;bold&lt;\/b&gt; &quot;q&quot;/);
  assert.match(html,/粗&lt;i&gt;體&lt;\/i&gt;/);
  assert.equal((wordListHtml('T',words).match(/<tr data-item=/g)||[]).length,5,'the word list keeps words without Chinese');
});

test('新平台列印只用選定單元、共享字去重、未見挑戰排除，卷與答案同一份',async()=>{
 const {buildWorksheet,worksheetScope}=await import('../platform/features/worksheet.mjs');
 const source=[{id:'a',cid:'c1',en:'cat',zh:'貓'},{id:'b',cid:'other',en:'map',zh:'地圖'},{id:'secret',cid:'c1',en:'unseen',zh:'不可先看'},{id:'c',cid:'c1',unit:'u2',en:'dog',zh:'狗'}];
 const course={id:'c1',name:'課本',units:[{id:'u1',name:'Unit 1',groups:[{rule:'a',wordIds:['a','b','secret']}],roles:{secret:'challenge'}},{id:'u2',name:'Unit 2',groups:[{rule:'a',wordIds:['b','c']}]}]};
 assert.deepEqual(worksheetScope(course,source,['u1']).words.map(w=>w.id),['a','b']);
 assert.deepEqual(worksheetScope(course,source,['u1','u2']).words.map(w=>w.id),['a','b','c']);
 const options={picked:['u1','u2'],list:true,quiz:true,answer:true,dir:'mix',count:50,ex:false};
 const v=buildWorksheet(course,source,options,()=>0.5);
 assert.equal(v.items.length,3);assert.equal(ids(v.html,'quiz').length,6); // helper includes later answer section; compare separately
 const [q,a]=v.html.split('<section class="ps-sheet" data-sheet="answer">');
 assert.deepEqual(ids(q,'quiz'),v.items.map(i=>i.id));
 assert.deepEqual([...a.matchAll(/<li data-item="([^"]*)"/g)].map(m=>m[1]),v.items.map(i=>i.id));
 assert.doesNotMatch(v.html,/unseen|不可先看/);assert.match(v.html,/合成資料試跑/);
 assert.ok(buildWorksheet(course,source,{...options,picked:['not-allowed']}).error);
 assert.ok(buildWorksheet(course,source,{...options,count:51}).error);
});
