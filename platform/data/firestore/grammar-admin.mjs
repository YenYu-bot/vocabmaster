// Shared grammar bank. No new privileges; all existing staff can edit it.
// New writers serialize through the set's revision and transaction. The old editor
// does not bump that revision: it must be paused before formal cutover.
import {requireStaff,AccessError} from '../../features/access.mjs';
import {grammarSetFields,grammarRevision,checkGrammarVersion,grammarImportPlan,grammarError,newGrammarId,GRAMMAR_MAX} from '../../features/grammar-authoring.mjs';
import {clone,rethrow} from './base.mjs';
export function grammarAdminMethods(c){
  const {io,fs,now}=c,sets=id=>io.ref('vm_grammar_sets',id),qs=id=>io.ref('vm_grammar_questions',id);
  const staff=()=>{requireStaff(c.actor);return c.actor;};
  const current=a=>{if(c.actor!==a||c.auth.currentUser?.uid!==a.uid)throw new AccessError('登入已切換',{reason:'session-changed'});};
  const snapshot=(s,questions)=>s.exists()?{...s.data(),id:s.id,questions}:null;
  async function edit(setId,expected,fn){
    const a=staff();
    if(typeof expected!=='string')throw grammarError('請先讀取目前題組，再確認操作','stale-grammar');
    if(typeof setId!=='string'||!setId||setId.includes('/'))throw grammarError('題組 ID 不正確');
    const found=await io.listServer(fs.query(io.col('vm_grammar_questions'),fs.where('setId','==',setId)),'vm_grammar_questions?setId');
    current(a);
    if(found.size>GRAMMAR_MAX)throw grammarError('舊題組超過 300 題；請先依舊版分批整理，再使用新版編輯','bad-count');
    const ids=found.docs.map(x=>x.id);
    return io.tx(async tx=>{
      current(a);const set=await tx.get(sets(setId)),questions=[];
      for(const id of ids){const q=await tx.get(qs(id));if(!q.exists()||q.data().setId!==setId)throw new AccessError('題組已被更新，請重新讀取再操作',{code:'aborted',reason:'stale-grammar'});questions.push({...q.data(),id:q.id});}
      const s=snapshot(set,questions);checkGrammarVersion(s,expected);
      current(a);return fn(tx,s);
    }).catch(e=>rethrow(e,'grammar editor'));
  }
  return {
    async createGrammarSet(input){
      const a=staff(),fields=grammarSetFields(input),id=newGrammarId('gs'),data={id,...fields,createdAt:now(),count:0,grammarRevision:0};
      return io.tx(async tx=>{const old=await tx.get(sets(id));if(old.exists())throw grammarError('題組 ID 已存在，請重試');current(a);tx.set(sets(id),data);return clone({...data,questions:[]});}).catch(e=>rethrow(e,'grammar set'));
    },
    async importGrammarQuestions(setId,parsed,expectedVersion){
      staff();const at=now(), created=Array.from({length:Math.min(Array.isArray(parsed)?parsed.length:0,100)},()=>newGrammarId('gq'));
      return edit(setId,expectedVersion,(tx,s)=>{
        const {added,duplicates}=grammarImportPlan(s.questions,parsed);
        if(!added.length)return {added:0,duplicates};
        added.forEach((q,i)=>{const id=created[i];tx.set(qs(id),{...q,id,setId,createdAt:at+i});});
        tx.update(sets(setId),{count:s.questions.length+added.length,grammarRevision:grammarRevision(s)+1});
        return {added:added.length,duplicates};
      });
    },
    async deleteGrammarQuestion(id,opts={}){
      const a=staff(),q=await io.getServer(qs(id));current(a);
      if(!q.exists())throw grammarError('沒有這一題','no-question');
      const setId=q.data().setId;if(opts.setId&&opts.setId!==setId)throw grammarError('題目不在選取題組');
      return edit(setId,opts.expectedVersion,(tx,s)=>{
        if(!s.questions.some(x=>x.id===id))throw grammarError('沒有這一題','no-question');
        tx.delete(qs(id));tx.update(sets(setId),{count:s.questions.length-1,grammarRevision:grammarRevision(s)+1});return true;
      });
    },
    async deleteGrammarSet(id,expectedVersion){
      return edit(id,expectedVersion,(tx,s)=>{s.questions.forEach(q=>tx.delete(qs(q.id)));tx.delete(sets(id));return true;});
    }
  };
}
