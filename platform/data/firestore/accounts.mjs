// 管理名冊：只查自己班，跨班資料保留在交易內；不讀 vm_users 或改學習紀錄。
import { AccessError, isAdmin, requireAdmin, requireStaff, studentClassChange } from '../../features/access.mjs';
import { rankName } from '../../features/rank.mjs';
import { rethrow } from './base.mjs';
const fail=(message,reason,code='permission-denied')=>{throw new AccessError(message,{reason,code});};
const same=(a,b)=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
const nameOf=(n,id)=>typeof n==='string'&&n.trim()?n:id;
const cleanName=n=>{
  const name=String(n??'').trim();
  if(!name||name.length>40)fail('姓名須介於 1～40 字','invalid-name','invalid-argument');
  return name;
};
function summary(id,d,a){
  const classes=Array.isArray(d.classes)?d.classes.slice():[];
  if(isAdmin(a))return {id,name:nameOf(d.name,id),classes};
  const mine=new Set(a.assignedClasses||[]);
  return {id,name:nameOf(d.name,id),classes:classes.filter(k=>mine.has(k)),otherClasses:classes.filter(k=>!mine.has(k)).length};
}
export function formalAccountMethods(c){
  const {io,fs}=c;
  const actor=()=>{requireStaff(c.actor);return c.actor;};
  const current=(a)=>{if(c.actor!==a||c.auth.currentUser?.uid!==a.uid)fail('登入已切換，請重新操作','session-changed');};
  async function fresh(a,get){
    current(a);
    if(isAdmin(a))return a;
    const s=await get(io.ref('vm_accounts',a.id));
    current(a);
    return {...a,assignedClasses:s.exists()&&Array.isArray(s.data().assignedClasses)?s.data().assignedClasses:[]};
  }
  return {
    async listManagedAccounts(){
      const a=actor(), actual=await fresh(a,r=>io.get(r));
      const rows=new Map();
      const read=async q=>{
        const res=await io.list(q,'vm_accounts?roster').catch(e=>rethrow(e,'roster'));
        current(a);
        for(const d of res.docs)if(d.data().role==='student')rows.set(d.id,summary(d.id,d.data(),actual));
        return res;
      };
      let staff=[];
      if(isAdmin(actual)){
        const res=await read(io.col('vm_accounts'));
        const assigned=new Map(res.docs.filter(d=>d.data().role==='admin').map(d=>[d.id,d.data()]));
        const teachers=await io.list(io.col('teachers'),'teachers?roster').catch(e=>rethrow(e,'teacher roster'));
        const seen=new Set();
        staff=[{id:a.id,name:a.name,role:'admin',isSuper:true,assignedClasses:[]}];
        for(const d of teachers.docs){
          const t=d.data(),id=t.userId;
          if(typeof id!=='string'||!id||id===a.id||seen.has(id))continue;
          seen.add(id);
          staff.push({id,name:nameOf(assigned.get(id)?.name,nameOf(t.name,id)),role:'teacher',assignedClasses:(assigned.get(id)?.assignedClasses||[]).slice()});
        }
      }else{
        for(const cls of [...new Set(actual.assignedClasses)])await read(fs.query(io.col('vm_accounts'),fs.where('classes','array-contains',cls)));
      }
      current(a);
      return {students:[...rows.values()].sort((x,y)=>x.id.localeCompare(y.id)),staff};
    },
    // 沿用共用教師身分，只改英文平台自己的名稱與指派；不改 teachers、Auth、教室日誌。
    async updateStaff(id,{name,assignedClasses,expectedClasses,expectedName}={}){
      const a=actor();requireAdmin(a,'改老師帳號');
      if(typeof id!=='string'||!id||id.includes('/')||id===a.id||id==='admin')fail('不是可管理的老師帳號','admin-account','invalid-argument');
      for(const v of [assignedClasses,expectedClasses])if(v!==undefined&&(!Array.isArray(v)||v.some(x=>typeof x!=='string'||!x||x.includes('/'))||v.length>50))fail('班級資料不正確','invalid-classes','invalid-argument');
      // 主管只可指派既有教師，查 userId 而非猜 Auth UID；重複帳號不可任意選一位。
      const teachers=await io.list(fs.query(io.col('teachers'),fs.where('userId','==',id)),'teachers?userId').catch(e=>rethrow(e,'teacher identity'));
      current(a);
      if(teachers.size!==1)fail('找不到唯一的既有老師，請先確認教師帳號','teacher-identity','failed-precondition');
      const tr=io.ref('teachers',teachers.docs[0].id),ar=io.ref('vm_accounts',id);
      return io.tx(async tx=>{
        current(a);
        const t=await tx.get(tr),s=await tx.get(ar);
        if(!t.exists()||t.data().userId!==id)fail('教師帳號已變更，請重新整理','stale-roster','aborted');
        const old=s.exists()?s.data():{};
        if(s.exists()&&old.role!=='admin')fail('帳號身分不符，不可覆寫','account-role','failed-precondition');
        const before=Array.isArray(old.assignedClasses)?old.assignedClasses:[];
        const beforeName=nameOf(old.name,nameOf(t.data().name,id));
        if(expectedClasses!==undefined&&!same(before,expectedClasses))fail('班級指派已變更，請重新整理','stale-roster','aborted');
        if(expectedName!==undefined&&expectedName!==beforeName)fail('名稱已變更，請重新整理','stale-roster','aborted');
        const next=assignedClasses===undefined?before:[...new Set(assignedClasses)];
        for(const cls of next)if(!before.includes(cls)&&!(await tx.get(io.ref('vm_classes',cls))).exists())fail('有不存在的班級','unknown-class','invalid-argument');
        const patch={role:'admin'};
        if(assignedClasses!==undefined||!s.exists())patch.assignedClasses=next;
        if(name!==undefined)patch.name=cleanName(name);
        current(a);
        tx.set(ar,patch,{merge:true});
        return {id,name:patch.name??beforeName,role:'teacher',assignedClasses:next};
      }).catch(e=>rethrow(e,'teacher assignment'));
    },
    async updateStudent(id,{name,classes,ownClasses,expectedClasses,expectedName}={}){
      const a=actor();
      if(!/^bhcs[0-9]{4,5}$/.test(id))fail('不是有效學生帳號','invalid-student','invalid-argument');
      if(name!==undefined)requireAdmin(a,'改姓名');
      if(classes!==undefined&&ownClasses!==undefined)fail('班級參數重複','invalid-classes','invalid-argument');
      for(const v of [classes,ownClasses,expectedClasses])if(v!==undefined&&(!Array.isArray(v)||v.some(x=>typeof x!=='string'||!x||x.includes('/'))||v.length>50))fail('班級資料不正確','invalid-classes','invalid-argument');
      if(ownClasses!==undefined&&isAdmin(a))fail('主管請使用完整班籍','invalid-classes','invalid-argument');
      const ar=io.ref('vm_accounts',id),rr=io.ref('vm_rank',id);
      return io.tx(async tx=>{
        const actual=await fresh(a,r=>tx.get(r)), s=await tx.get(ar);
        if(!s.exists()||s.data().role!=='student')fail('沒有這個學生','no-account','not-found');
        const before=s.data(), view=summary(id,before,actual), mine=new Set(actual.assignedClasses||[]);
        if(!isAdmin(actual)&&!view.classes.length)fail('這個學生不在你負責的班','other-class');
        if(expectedClasses!==undefined&&!same(expectedClasses,view.classes))fail('班級名單已變更，請重新整理','stale-roster','aborted');
        if(expectedName!==undefined&&expectedName!==view.name)fail('姓名已變更，請重新整理','stale-roster','aborted');
        const patch={},rankPatch={};
        if(name!==undefined){
          patch.name=cleanName(name);patch.nameKey=patch.name.replace(/\s+/g,'').trim();rankPatch.name=rankName(patch.name);
        }
        if(classes!==undefined||ownClasses!==undefined){
          if(ownClasses!==undefined&&ownClasses.some(k=>!mine.has(k)))fail('只能改自己負責的班','other-class');
          const wanted=ownClasses!==undefined?[...before.classes.filter(k=>!mine.has(k)),...ownClasses]:classes;
          // 已存在的班籍可能是舊班。保留不相干班籍，僅核對新增的班確實存在。
          const known=[...(before.classes||[])];
          for(const cls of new Set(wanted))if(!known.includes(cls)){
            const found=await tx.get(io.ref('vm_classes',cls));
            if(found.exists())known.push(cls);
          }
          const next=studentClassChange(actual,before.classes,wanted,known);
          if(!same(next,before.classes||[])){patch.classes=next;rankPatch.classes=next;}
        }
        if(!Object.keys(patch).length)return view;
        const rank=await tx.get(rr);
        current(a);
        tx.update(ar,patch);
        if(rank.exists())tx.update(rr,rankPatch);
        return summary(id,{...before,...patch},actual);
      }).catch(e=>rethrow(e,'student roster'));
    },
  };
}
