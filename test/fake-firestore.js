// In-memory Firestore with a JS mirror of the vm_ security rules (default app only; the legacy app is open).
const F = window.__FAKE;
const clone = o => JSON.parse(JSON.stringify(o));
const DEL = { __del: true };
export function deleteField() { return DEL; }
// setDoc(..., {merge:true}) 的行為：巢狀 map 逐層合併，deleteField() 移除該欄位
function deepMerge(old, data) {
  const out = { ...(old || {}) };
  for (const [k, v] of Object.entries(data)) {
    if (v === DEL) delete out[k];
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = deepMerge(out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? out[k] : {}, v);
    else out[k] = v;
  }
  return out;
}
const denied = (op, col, id) => { F.denied.push(`${op} ${col}/${id ?? '*'}`); return Object.assign(new Error('permission-denied'), { code: 'permission-denied' }); };
const store = db => (F.stores[db.name] ??= {});
const CONTENT = ['vm_bundles','vm_classes','vm_courses','vm_words','vm_grammar_sets','vm_grammar_questions'];
// Match the server's Taiwan-day window; Date.now() can be fixed by the browser tests.
const vmDay = offset => new Date(Date.now() + (8 + 24 * offset) * 3600000).toISOString().slice(0, 10);
const vmWritableDay = day => day === vmDay(0) || day === vmDay(-1);
const emptyMap = v => v === undefined || (!!v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
const emptyList = v => v === undefined || (Array.isArray(v) && v.length === 0);
// 跟 bhcs-system firestore.rules 的 vmRankName()／vmRankWeek()／vmRankWeekOk() 一樣
const rankName = n => { const c=[...String(n||'')]; return c.length<=1 ? c.join('') : c.length===2 ? c[0]+'○' : c[0]+'○'+c.at(-1); };
const rankWeekNow = () => Math.floor((Date.now() - 316800000) / 604800000);
const rankWeekOk = (d, prev) => !('week' in d) || (Number.isInteger(d.week) && [rankWeekNow(), rankWeekNow()-1].includes(d.week)
  && typeof d.weekBase === 'number' && d.weekBase === (!prev ? d.score : (prev.week ?? -1) === d.week ? (prev.weekBase ?? -1) : prev.score));
function allowed(op, col, id, nw, old, constraints=[]) {
  const u = F.auths['[DEFAULT]']?.currentUser, S = store({ name: '[DEFAULT]' });
  const g = (c, i) => S[c]?.[i];
  const signedIn = !!u;
  const isAdmin = signedIn && (u.email === 'admin@bhcs.local' || !!g('admins', u.uid));
  const isTeacher = signedIn && !!g('teachers', u.uid);
  const isStaff = isAdmin || isTeacher;
  const isVm = signedIn && !!g('vm_uids', u.uid);
  const me = isVm ? g('vm_uids', u.uid).accountId : null;
  const isVmUser = isStaff || isVm;
  const read = op === 'get' || op === 'list';
  const changed = () => [...new Set([...Object.keys(nw || {}), ...Object.keys(old || {})])].filter(k => JSON.stringify((nw || {})[k]) !== JSON.stringify((old || {})[k]));
  const myClasses = () => (isTeacher ? g('vm_accounts', g('teachers', u.uid).userId)?.assignedClasses : null) || [];
  const inClass = classes => isTeacher && Array.isArray(classes) && classes.some(c=>myClasses().includes(c));
  const stuId = x => /^bhcs[0-9]{4,5}$/.test(x || '');
  const owns = x => { const a = g('vm_accounts', x); return isTeacher && !!a && a.role === 'student' && (a.classes || []).length > 0 && a.classes.every(c => myClasses().includes(c)); };
  const only = (o, keys) => Object.keys(o || {}).every(k => keys.includes(k));
  if (col === 'logins') {
    if (op === 'get') return true;
    if (read) return false;
    if (isAdmin) return true;
    if (op === 'create') return stuId(id) && owns(id) && only(nw, ['authEmail','uid']) && nw.uid === g('vm_accounts', id).uid && new RegExp('^' + id + '([.]r[0-9a-z]+)?@stu[.]bhcs[.]local$').test(nw.authEmail);
    return op === 'delete' && stuId(id) && owns(id);
  }
  if (col === 'admins') return (op === 'get' && signedIn && u.uid === id) || isAdmin;
  if (col === 'teachers') return read ? isStaff : isAdmin;
  if (col === 'vm_uids') {
    if ((op === 'get' && signedIn && u.uid === id) || isAdmin) return true;
    if (op === 'create') return only(nw, ['accountId','role']) && nw.role === 'student' && stuId(nw.accountId) && owns(nw.accountId) && g('vm_accounts', nw.accountId).uid === id && !g('teachers', id);
    return op === 'delete' && owns(old?.accountId);
  }
  if (col === 'vm_accounts') {
    if (op === 'get') return isAdmin || (isVm && me === id) || (isTeacher && g('teachers',u.uid).userId===id) || (stuId(id)&&inClass(g(col,id)?.classes));
    if (op === 'list') return isAdmin || constraints.some(q=>q.type==='where'&&q.field==='classes'&&q.op==='array-contains'&&inClass([q.val]));
    if (op === 'create') return isAdmin || (isTeacher && stuId(id) && only(nw, ['role','name','nameKey','classes','uid','authEmail','createdAt','createdBy','mustChangePassword'])
      && (!('mustChangePassword' in nw) || typeof nw.mustChangePassword === 'boolean')
      && nw.role === 'student' && typeof nw.name === 'string' && nw.name.length > 0 && nw.name.length <= 40
      && Array.isArray(nw.classes) && nw.classes.length > 0 && nw.classes.every(c => myClasses().includes(c)));
    if (op === 'delete') return isAdmin || owns(id);
    // 學生換好密碼後，只能把自己帳號上的 mustChangePassword 改成 false
    if (op === 'update' && isVm && me === id && changed().every(k => k === 'mustChangePassword') && nw.mustChangePassword === false) return true;
    return isAdmin || (old.role === 'student' && inClass(old.classes) && Array.isArray(nw.classes)
      && [...(old.classes||[]).filter(c=>!nw.classes.includes(c)),...nw.classes.filter(c=>!(old.classes||[]).includes(c))].every(c=>myClasses().includes(c))
      && changed().every(k => ['classes','upgradedAt','upgradedFrom'].includes(k)));
  }
  if (col === 'vm_users') {
    const a=g('vm_accounts',id), own=stuId(id)&&isVm&&me===id;
    if(isTeacher&&!isAdmin&&S.vm_settings?.class_progress_rollout?.teacherSummariesOnly===true) return false;
    const fields=['score','known','sr','completed_courses','daily_progress','quiz_stats','achievements','notebook','practice','_notifyFlags','joinDate','classProgressReceipt'];
    if(op==='get') return isAdmin||own||(stuId(id)&&a?.role==='student'&&inClass(a.classes));
    if(op==='list') return isAdmin;
    if(op==='delete') return isAdmin||owns(id);
    if(isAdmin) return true;
    if(op==='create') return own
      && only(nw,['score','known','sr','completed_courses','daily_progress','quiz_stats','achievements','joinDate','createdAt'])
      && (nw.score === undefined || nw.score === 0)
      && ['known','sr','daily_progress','quiz_stats'].every(k=>emptyMap(nw[k]))
      && ['completed_courses','achievements'].every(k=>emptyList(nw[k]))
      && (nw.joinDate===undefined || (typeof nw.joinDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(nw.joinDate)))
      && (nw.createdAt===undefined || Number.isInteger(nw.createdAt));
    const d=changed();
    if(own && S.vm_settings?.class_progress_rollout?.teacherSummariesOnly && d.includes('daily_progress') && !(old.daily_progress==null && nw.daily_progress!==undefined && emptyMap(nw.daily_progress))){
      const receipt=nw.classProgressReceipt;
      const key=receipt?.classId+'_'+receipt?.day;
      const rows=new Set([...Object.keys(old.daily_progress||{}),...Object.keys(nw.daily_progress||{})]);
      if(!receipt || !a?.classes?.includes(receipt.classId) || !vmWritableDay(receipt.day) || old.daily_progress?.[key]?.quizDone===true || [...rows].some(k=>k!==key&&JSON.stringify(old.daily_progress?.[k])!==JSON.stringify(nw.daily_progress?.[k]))) return false;
    }
    if(!own) return owns(id) && d.every(k=>['daily_progress','upgradeHistory','known','sr','completed_courses'].includes(k));
    return d.every(k=>fields.includes(k))
      && (!d.includes('score') || (Number.isInteger(nw.score)&&nw.score>=Math.max(0,old.score??0)&&nw.score-(old.score??0)<=5000))
      && (!d.includes('joinDate') || ((old.joinDate==null||old.joinDate==='') && typeof nw.joinDate==='string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(nw.joinDate)));
  }
  if (col === 'vm_reward_totals' && F.rankNewRules) return op==='get' && (isAdmin || (isVm && me===id));
  if (col === 'vm_school_rank' && F.rankNewRules) return op==='get' && id==='current' && (isAdmin || (isVm && S.vm_settings?.class_progress_rollout?.schoolRankSnapshotOnly===true));
  if (col === 'vm_rank') {
    const acct = g('vm_accounts', id) || {};
    const isolated=S.vm_settings?.class_progress_rollout?.teacherSummariesOnly===true;
    const before=F.txBefore?.vm_accounts?.[id];
    // 學生：只能查自己班（array-contains 自己的班）或全校前 30 筆
    if (op === 'list') return isAdmin || (isVm && (constraints.some(q=>q.type==='where'&&q.field==='classes'&&q.op==='array-contains'&&(g('vm_accounts',me)?.classes||[]).includes(q.val))
      || ((!F.rankNewRules||!S.vm_settings?.class_progress_rollout?.schoolRankSnapshotOnly)&&constraints.some(q=>q.type==='limit'&&q.val<=30))));
    if (op === 'get') return isAdmin || isVm || (acct.role==='student' && inClass(acct.classes));
    if (op === 'delete') return isAdmin || (!isolated && owns(id));
    const sameClasses=JSON.stringify(nw.classes)===JSON.stringify(acct.classes??[]);
    const own = isVm && me === id && Object.keys(nw).every(k => ['name','score','classes','learned','done','updatedAt','week','weekBase',...(F.rankNewRules?['rewardTotal','totalPoints']:[])].includes(k))
      && (!F.rankNewRules || ((nw.rewardTotal??0)===(g('vm_reward_totals',id)?.total??0) && ('totalPoints' in nw ? nw.totalPoints===nw.score+(nw.rewardTotal??0) : !S.vm_settings?.class_progress_rollout?.schoolRankSnapshotOnly)))
      && typeof nw.score === 'number' && g('vm_users',id) && nw.score===(g('vm_users',id).score ?? 0) && [rankName(acct.name ?? ''), id].includes(nw.name) && sameClasses
      && rankWeekOk(nw, op==='create'||!old ? null : old);
    const prior=before?.classes||[], after=acct.classes||[];
    const rosterChange=stuId(id)&&before?.role==='student'&&inClass(prior)&&sameClasses
      && JSON.stringify(prior)!==JSON.stringify(after)
      && [...prior.filter(c=>!after.includes(c)),...after.filter(c=>!prior.includes(c))].every(c=>myClasses().includes(c))
      && changed().every(k=>k==='classes');
    return own || (op === 'update' && (isAdmin||rosterChange||(!isolated&&owns(id)&&changed().every(k=>['score','updatedAt'].includes(k)))));
  }
  if(col==='vm_class_settings'||col==='vm_daily_plan'){
    if(isAdmin) return true;
    if(op==='list') return false;
    const cid=col==='vm_daily_plan'?id?.match(/^(.+)_[0-9]{4}-[0-9]{2}-[0-9]{2}$/)?.[1]:id;
    return !!cid&&(inClass([cid])||(op==='get'&&isVm&&g('vm_accounts',me)?.classes?.includes(cid)));
  }
  if (col==='vm_classes') return read ? isVmUser : isAdmin;
  if (col==='vm_courses'||col==='vm_words') return read ? isVmUser : isAdmin;
  // 跟 bhcs-system firestore.rules 的 vm_bundles 一樣：老師只能動自己班的課程，未分類只有主管能動
  if (col==='vm_bundles' && !read && !isAdmin) {
    if (!isTeacher) return false;
    const mine = myClasses(), own = x => mine.includes(x);
    const cls = c => !c ? [] : Array.isArray(c.classIds) ? c.classIds : (typeof c.classId === 'string' && c.classId ? [c.classId] : []);
    const others = c => JSON.stringify([...new Set(cls(c).filter(x => !own(x)))].sort());
    const courseOk = (b, a) => {
      if (!b && a) return cls(a).length > 0 && cls(a).every(own);
      if (b && !a) return cls(b).length > 0 && cls(b).every(own);
      return !!b && !!a && cls(b).some(own) && others(a) === others(b);
    };
    const diffKeys = (x, y) => [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])].filter(k => JSON.stringify((x || {})[k]) !== JSON.stringify((y || {})[k]));
    const metaOk = m => !!m && Array.isArray(m.classIds) && m.classIds.length > 0 && m.classIds.every(own);
    const courseNow = cid => S.vm_bundles?.courses?.items?.[cid];
    if (op === 'delete') {
      if (id.startsWith('w_')) { const c = courseNow(id.slice(2)); return !old || !c || cls(c).some(own); }
      if (/^trash_./.test(id)) return !old || metaOk(old);
      return false;
    }
    if (id === 'courses') {
      const t = nw.touched, b = old?.items || {}, a = nw.items || {};
      return Array.isArray(t) && t.length <= 10 && diffKeys(nw, old).every(k => ['items','ver','touched'].includes(k))
        && diffKeys(a, b).every(k => t.includes(k)) && t.every(k => courseOk(b[k], a[k]));
    }
    if (id === '_index') return diffKeys(nw, old).every(k => ['c','w'].includes(k)) && Object.keys(old?.w || {}).every(k => k in (nw.w || {}));
    if (id === 'trash') {
      const t = nw.touched, b = old?.items || {}, a = nw.items || {};
      return Array.isArray(t) && t.length === 1 && diffKeys(nw, old).every(k => ['items','touched'].includes(k))
        && diffKeys(a, b).every(k => t.includes(k)) && (!b[t[0]] || metaOk(b[t[0]])) && (!a[t[0]] || metaOk(a[t[0]]));
    }
    if (/^trash_./.test(id)) { const c = courseNow(id.slice(6)); return metaOk(nw) && (!old || metaOk(old)) && !!c && cls(c).length > 0 && cls(c).every(own); }
    if (id.startsWith('w_')) return nw.cid === id.slice(2) && cls(courseNow(id.slice(2))).some(own);
    return false;
  }
  if (CONTENT.includes(col)) return read ? isVmUser : isStaff;
  if (col === 'vm_custom_classes') return read ? isVmUser : isAdmin;
  if (col === 'vm_settings') {
    if (read) return isStaff || (op==='get' && id==='class_progress_rollout' && isVm);
    if (isAdmin) return true;
    return op === 'update' && isTeacher && id === 'account_counter' && changed().every(k => k === 'studentNext')
      && Number.isInteger(nw.studentNext) && nw.studentNext > old.studentNext && nw.studentNext <= old.studentNext + 100;
  }
  if(col.startsWith('vm_class_progress/')){
    const [_,cid,days,day,students]=col.split('/');
    if(read) return days==='days'&&students==='students'&&(isAdmin||inClass([cid])||(op==='get'&&isVm&&me===id&&g('vm_accounts',id)?.classes?.includes(cid)));
    const source=g('vm_users',id)?.daily_progress?.[cid+'_'+day], exact=stuId(id)&&isVm&&me===id&&g('vm_accounts',id)?.classes?.includes(cid);
    if(!exact||days!=='days'||students!=='students'||!vmWritableDay(day)||!source) return false;
    const flags=S.vm_settings?.class_progress_rollout;
    const ids=nw.wrongIds;
    return only(nw,['status','accuracy','updatedAt','wrongIds']) && nw.status===(source.quizDone?'completed':source.studyDone?'studied':'study')
      && nw.accuracy===(source.quizDone&&Number.isInteger(source.finalPct)?source.finalPct:undefined)
      && (!('wrongIds' in nw) || (flags?.teacherSummariesOnly===true && flags.writeClassWrongIds===true
        && nw.status==='completed' && Array.isArray(ids) && ids.length<=50 && new Set(ids).size===ids.length
        && ids.every(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id))
        && JSON.stringify(ids)===JSON.stringify(source.wrongWords)));
  }
  if (col === 'vm_notifications') {
    if (op !== 'create') return isAdmin;
    const acct = g('vm_accounts', me) || {}, keys = ['type','studentId','studentName','classId','className','learnedCount','createdAt','read'];
    return isVm && only(nw, keys) && keys.every(k => k in nw) && nw.type === 'course_completed' && nw.studentId === me
      && [acct.name ?? '', me].includes(nw.studentName)
      && typeof nw.classId === 'string' && (acct.classes || []).includes(nw.classId) && id === me + '_' + nw.classId + '_coursedone'
      && typeof nw.className === 'string' && nw.className.length <= 40 && !/[<>&"']/.test(nw.className)
      && Number.isInteger(nw.learnedCount) && nw.learnedCount >= 0 && nw.learnedCount <= 100000
      && Number.isInteger(nw.createdAt) && nw.read === false;
  }
  return false;
}
const guard = (db, op, col, id, nw, old, constraints) => { if (db.name === '[DEFAULT]' && !allowed(op, col, id, nw, old, constraints)) throw denied(op, col, id); };
export function getFirestore(app) { return { name: app.name }; }
export function collection(db, ...path) { return { db, col:path.join('/') }; }
export function doc(db, ...path) { const id=path.pop();return { db, col:path.join('/'), id }; }
export function serverTimestamp(){return Date.now();}
export async function getDoc(r) {
  guard(r.db, 'get', r.col, r.id);
  if (r.db.name === '[DEFAULT]') (F.gets ??= []).push(r.col + '/' + r.id);
  const d = store(r.db)[r.col]?.[r.id];
  if (r.db.name === '[DEFAULT]') (F.measure ??= []).push({col:r.col, kind:'get', n:1});
  return { id: r.id, exists: () => d !== undefined, data: () => d === undefined ? undefined : clone(d) };
}
export async function getDocFromServer(r) {
  if (F.serverReadFailure === r.col + '/' + r.id) throw Object.assign(new Error('test: server unavailable'),{code:'unavailable'});
  return getDoc(r);
}
export const query = (base, ...constraints) => ({ ...base, constraints });
export const where = (field, op, val) => ({ type: 'where', field, op, val });
export const orderBy = (field, dir) => ({ type: 'orderBy', field, dir });
export const limit = val => ({ type: 'limit', val });
export async function getDocs(r) {
  guard(r.db, 'list', r.col, null, null, null, r.constraints);
  if (r.db.name === '[DEFAULT]') (F.lists ??= []).push(r.col);
  const c = store(r.db)[r.col] || {}, constraints = r.constraints || [];
  let ids = Object.keys(c).sort();
  for (const q of constraints) {
    if (q.type === 'where' && q.op === 'array-contains') ids = ids.filter(id => Array.isArray(c[id][q.field]) && c[id][q.field].includes(q.val));
    else if (q.type === 'orderBy' && q.field === 'score' && q.dir === 'desc') ids = ids.filter(id => q.field in c[id]).sort((a,b) => c[b][q.field] - c[a][q.field]);
    else if (q.type === 'limit') ids = ids.slice(0,q.val);
    else throw Error('Unsupported test query: ' + JSON.stringify(q));
  }
  if (r.db.name === '[DEFAULT]') (F.measure ??= []).push({col:r.col, kind:"list", n:ids.length, constraints});
  return { docs: ids.map(id => ({ id, data: () => clone(c[id]) })) };
}
export async function setDoc(r, data, opts) {
  if (r.col==='vm_rank' && F.rejectRankSet) throw Object.assign(new Error('test: rank write failed'),{code:'unavailable'});
  const c = (store(r.db)[r.col] ??= {}), old = c[r.id];
  const nw = clone(opts?.merge ? deepMerge(old, data) : data);
  guard(r.db, old === undefined ? 'create' : 'update', r.col, r.id, nw, old);
  c[r.id] = nw;
  if(r.col==='vm_rank' && F.pauseRankAck){
    delete F.pauseRankAck;
    await new Promise(resolve=>{F.releaseRankAck=resolve;});
  }
}
export async function updateDoc(r, data) {
  const trap = r.col==='vm_users' && data.quiz_stats ? F.quizWriteTrap : null;
  if(trap){
    delete F.quizWriteTrap;
    await new Promise(resolve=>{F.releaseQuizWrite=resolve;});
  }
  const c = (store(r.db)[r.col] ??= {}), old = c[r.id];
  if (old === undefined) { guard(r.db, 'update', r.col, r.id, data, {}); throw Object.assign(new Error('not-found'), { code: 'not-found' }); }
  const nw = clone({ ...old, ...data });
  guard(r.db, 'update', r.col, r.id, nw, old);
  c[r.id] = nw;
  if(trap?.dropAck) throw Object.assign(new Error('test: interrupted acknowledgement'),{code:'unavailable'});
}
export async function deleteDoc(r) {
  const c = (store(r.db)[r.col] ??= {});
  guard(r.db, 'delete', r.col, r.id, null, c[r.id]);
  delete c[r.id];
}
export function writeBatch(db) {
  const ops = [];
  return { set(r,d){ops.push(['s',r,d]);}, update(r,d){ops.push(['u',r,d]);}, delete(r){ops.push(['d',r]);},
    async commit(){
      (F.batches ??= []).push(ops.length);
      const current=store(db), backup=clone(current);
      try{
        for(const [k,r,d] of ops){
          if(F.summaryWriteFailure && r.col.startsWith('vm_class_progress/')) throw Object.assign(new Error('test: summary commit failed'),{code:'unavailable'});
          if(k==='s') await setDoc(r,d);else if(k==='u') await updateDoc(r,d);else await deleteDoc(r);
        }
      }catch(e){F.stores[db.name]=backup;throw e;}
    } };
}

export async function runTransaction(db, fn) {
  const ops = [];
  const out = await fn({
    get: r => getDoc(r), update(r,d){ops.push(['u',r,d]);},
    set(r,d,o){ops.push(['s',r,d,o]);}, delete(r){ops.push(['d',r]);}
  });
  const backup=clone(store(db)); F.txBefore=backup;
  try {
    for (const [kind,r,data,opts] of ops) {
      if(F.rankUpdateFailure && r.col==='vm_rank')throw Object.assign(new Error('test: rank write failed'),{code:'unavailable'});
      if(kind==='u')await updateDoc(r,data);
      else if(kind==='s')await setDoc(r,data,opts);
      else await deleteDoc(r);
    }
  } catch(e) { F.stores[db.name]=backup; throw e; }
  finally { delete F.txBefore; }
  if (F.pauseVocabularyImportAck && ops.some(([,r])=>r.col==='vm_bundles'&&r.id.startsWith('w_'))) {
    delete F.pauseVocabularyImportAck;
    await new Promise(resolve=>{F.releaseVocabularyImportAck=()=>{delete F.releaseVocabularyImportAck;resolve();};});
  }
  return out;
}

export async function getDocsFromServer(r) {
  if(F.serverListGate===r.col){
    delete F.serverListGate;
    await new Promise(resolve=>{F.releaseServerList=resolve;});
  }
  if (F.serverListFailure === r.col) throw Object.assign(new Error("test: server unavailable"),{code:"unavailable"});
  return getDocs(r);
}
