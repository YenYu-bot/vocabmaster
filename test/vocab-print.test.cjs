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
