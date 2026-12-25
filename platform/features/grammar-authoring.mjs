import {AccessError} from './access.mjs';
export const GRAMMAR_MAX=300, IMPORT_MAX=100;
export const grammarRevision=s=>Number.isSafeInteger(s?.grammarRevision)&&s.grammarRevision>=0?s.grammarRevision:0;
export const grammarError=(text,reason='bad-grammar')=>new AccessError(text,{code:'invalid-argument',reason});
export const staleGrammar=()=>new AccessError('題組已被更新，請重新讀取再操作',{code:'aborted',reason:'stale-grammar'});
export function grammarSetFields({name,desc=''}={}){
  const n=String(name??'').trim(),d=String(desc??'').trim();
  if(!n||n.length>40||d.length>80)throw grammarError('題組名稱必填，最多 40 字；說明最多 80 字');
  return {name:n,desc:d};
}
export function cleanGrammarQuestion(q){
  const text=typeof q?.q==='string'?q.q.trim():'',opts=Array.isArray(q?.opts)?q.opts.map(x=>typeof x==='string'?x.trim():''):[];
  const analysis=String(q?.analysis??q?.explain??'').trim();
  if(!text||text.length>1000||opts.length<2||opts.length>4||opts.some(x=>!x||x.length>300)||new Set(opts).size!==opts.length||!Number.isInteger(q.ans)||q.ans<0||q.ans>=opts.length||analysis.length>1500)throw grammarError('請核對題目、2～4 個不重複選項、答案與解析','bad-question');
  return {q:text,opts,ans:q.ans,analysis,difficulty:['易','中','難'].includes(q.difficulty)?q.difficulty:'中'};
}
// Explicit UI compare-and-swap, including legacy question content (not just a counter).
export function grammarVersion(s){
  if(!s)return '';
  const qs=(s.questions||[]).map(q=>[q.id,q.q,q.opts,q.ans,q.analysis??q.explain??'',q.difficulty??'',q.setId]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify([s.id,s.name??'',s.desc??'',grammarRevision(s),qs]);
}
export function checkGrammarVersion(s,expected){
  if(!s)throw grammarError('此題組不存在或已刪除','no-set');
  if(expected!==undefined&&grammarVersion(s)!==expected)throw staleGrammar();
}
const qOptions=q=>(Array.isArray(q.opts)?q.opts:[]).map(x=>String(x).trim());
const qKey=q=>JSON.stringify([String(q.q??'').trim(),[...qOptions(q)].sort()]);
const qAnswer=q=>qOptions(q)[q.ans];
const qOrder=q=>JSON.stringify(qOptions(q));
export function grammarImportPlan(existing,parsed){
  if(!Array.isArray(parsed)||!parsed.length||parsed.length>IMPORT_MAX)throw grammarError('每批請匯入 1～100 題','bad-count');
  const seen=new Map(),added=[];let duplicates=0;
  for(const q of existing){const k=qKey(q);if(!seen.has(k))seen.set(k,[]);seen.get(k).push(q);}
  for(const raw of parsed){const q=cleanGrammarQuestion(raw),k=qKey(q);
    if(seen.has(k)){
      const prior=seen.get(k);
      if(prior.some(old=>qAnswer(old)!==qAnswer(q)))throw grammarError('同一題已有不同答案，請核對；本批未匯入','answer-conflict');
      if(prior.some(old=>qOrder(old)!==qOrder(q)))throw grammarError('同一題的選項順序不同，可能是順序相關題型，請人工核對後再匯入；本批未匯入','option-order-review');
      duplicates++;continue;
    }
    seen.set(k,[q]);added.push(q);
  }
  if(existing.length+added.length>GRAMMAR_MAX)throw grammarError('題組最多 300 題，請另建題組','bad-count');
  return {added,duplicates};
}
export function reviewGrammarText(text){
  const src=String(text||'').replace(/\r/g,'').replace(/[\u200b\u200c\u200d\ufeff]/g,'');
  const starts=[...src.matchAll(/^[ \t]*[-－]?[ \t]*[（(][ \t　]*[）)]/gm)];
  const answers=(src.match(/^[ \t]*答案[：:]/gm)||[]).length;
  const parsed=[];
  const fail=()=>{throw grammarError('題目或答案格式不完整：原文 '+Math.max(answers,starts.length)+' 題，成功解析 '+parsed.length+' 題。請核對後再匯入。','parse-incomplete');};
  if(!starts.length||starts.length!==answers||starts.length>IMPORT_MAX)fail();
  for(let i=0;i<starts.length;i++){
    const start=starts[i],block=src.slice(start.index+start[0].length,starts[i+1]?.index??src.length);
    const answer=[...block.matchAll(/^[ \t]*答案[：:][ \t]*[（(]([ＡＢＣＤABCDａｂｃｄabcd])[）)][ \t]*$/gm)];
    if(answer.length!==1)fail();
    const body=block.slice(0,answer[0].index),after=block.slice(answer[0].index+answer[0][0].length);
    const opts=[...body.matchAll(/[（(]([ＡＢＣＤABCDａｂｃｄabcd])[）)]/g)];
    if(opts.length<2||opts.length>4||opts.some((x,k)=>x[1].normalize('NFKC').toUpperCase()!=='ABCD'[k]))fail();
    const q=body.slice(0,opts[0].index).trim().replace(/\n/g,' ');
    const values=opts.map((x,k)=>body.slice(x.index+x[0].length,opts[k+1]?.index??body.length).trim().replace(/\n/g,' '));
    const ans='ABCD'.indexOf(answer[0][1].normalize('NFKC').toUpperCase());
    const explain=after.match(/^[ \t]*解析[：:]/m),diff=after.match(/^[ \t]*難易度[：:]/m);
    const analysis=explain?after.slice(explain.index+explain[0].length,diff&&diff.index>explain.index?diff.index:after.length).trim():'';
    const difficulty=(after.match(/^[ \t]*難易度[：:]\s*([易中難])/m)||[])[1]||'中';
    parsed.push(cleanGrammarQuestion({q,opts:values,ans,analysis,difficulty}));
  }
  return parsed;
}
export const newGrammarId=prefix=>prefix+globalThis.crypto.randomUUID().replace(/-/g,'');
