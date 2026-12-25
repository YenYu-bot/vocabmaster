// Account provisioning explicitly opts into a separate, in-memory Auth client.
// At this stage it is available only against the local demo emulators.
import {requireClass,requireAdmin,isAdmin,AccessError} from '../../features/access.mjs';
import {rosterProblems,rosterVersion} from '../../features/roster-review.mjs';
const fail=(message,reason,code='failed-precondition')=>{throw new AccessError(message,{reason,code});};
const local=x=>['127.0.0.1','localhost'].includes(x?.host)&&x?.port===9099;
const definitive=e=>['permission-denied','failed-precondition','invalid-argument','already-exists'].includes(e?.code);
export function studentProvisioning(c,db,secondary,emulator){
  const {io,fs,auth,authFns:f}=c;
  const enabled=!!(emulator&&secondary&&secondary!==auth&&auth.app.options.projectId?.startsWith('demo-')&&secondary.app.options.projectId===auth.app.options.projectId&&db.app.options.projectId===auth.app.options.projectId&&local(auth.emulatorConfig)&&local(secondary.emulatorConfig));
  let busy=false;
  const current=a=>{if(c.actor!==a||auth.currentUser?.uid!==a.uid)fail('登入已切換，請重新操作。','session-changed');};
  async function authorized(a,classId,get){
    current(a);
    if(!isAdmin(a)){
      const s=await get(io.ref('vm_accounts',a.id));
      current(a);
      requireClass({...a,assignedClasses:s.exists()?s.data().assignedClasses||[]:[]},classId);
    }else requireClass(a,classId);
  }
  const server=ref=>io.getServer(ref);
  function resetActor(){
    if(!enabled)fail('正式帳號重設尚未開放。','provisioning-disabled');
    const a=c.actor;requireAdmin(a,'重設學生密碼');current(a);return a;
  }
  function studentId(id){
    if(typeof id!=='string'||!/^bhcs[0-9]{4,5}$/.test(id))fail('不是有效學生帳號。','invalid-student','invalid-argument');
  }
  async function resetTarget(a,id,get){
    const ar=io.ref('vm_accounts',id),lr=io.ref('logins',id);
    const [acct,login]=await Promise.all([get(ar),get(lr)]);current(a);
    const d=acct.data(),l=login.data();
    if(!acct.exists()||d.role!=='student'||!login.exists()||typeof d.uid!=='string'||!d.uid||d.uid.includes('/')||
      typeof d.authEmail!=='string'||!d.authEmail.endsWith('@stu.bhcs.local')||d.uid!==l.uid||d.authEmail!==l.authEmail)
      fail('帳號與登入對應不一致，請主管先核對。','invalid-mapping');
    const ur=io.ref('vm_uids',d.uid),u=await get(ur);current(a);
    if(!u.exists()||u.data().accountId!==id||u.data().role!=='student')fail('登入識別碼不一致，請主管先核對。','invalid-mapping');
    return {ar,lr,ur,uid:d.uid,email:d.authEmail,name:d.name||id};
  }
  return {
    canCreateStudents:()=>enabled,
    canResetStudentPassword:()=>enabled&&isAdmin(c.actor),
    async prepareStudentPasswordReset(id){
      const a=resetActor();studentId(id);
      const t=await resetTarget(a,id,server);
      return {id,name:t.name,expectedUid:t.uid};
    },
    async resetStudentPassword({id,expectedUid,password,force=true}={}){
      const a=resetActor();studentId(id);
      if(busy)fail('上一個帳號操作尚未完成。','busy');
      if(typeof expectedUid!=='string'||!expectedUid||typeof password!=='string'||password.length<8||password.length>128||typeof force!=='boolean')
        fail('請重新核對帳號，密碼須為 8～128 字元。','invalid-argument','invalid-argument');
      busy=true;let created=null,loginRef=io.ref('logins',id),newRef;
      try{
        const old=await resetTarget(a,id,server);
        if(old.uid!==expectedUid)fail('帳號已重設，請重新核對。','stale-reset','failed-precondition');
        await f.setPersistence(secondary,f.inMemoryPersistence);
        if(secondary.currentUser)await f.signOut(secondary);
        const random=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
        const email=id+'.r'+random+'@stu.bhcs.local';
        current(a);
        created=(await f.createUserWithEmailAndPassword(secondary,email,password)).user;
        newRef=io.ref('vm_uids',created.uid);
        await io.tx(async t=>{
          const latest=await resetTarget(a,id,r=>t.get(r));
          if(latest.uid!==expectedUid||latest.email!==old.email)fail('帳號已重設，請重新核對。','stale-reset','failed-precondition');
          const newLink=await t.get(newRef);
          if(newLink.exists())fail('新登入識別碼已被使用，請主管核對。','collision','already-exists');
          current(a);
          t.update(latest.ar,{uid:created.uid,authEmail:email,mustChangePassword:force});
          t.set(latest.lr,{uid:created.uid,authEmail:email});
          t.set(newRef,{accountId:id,role:'student'});
          t.delete(latest.ur);
        });
        return {id,status:'reset'};
      }catch(e){
        if(!created)throw e;
        let verified=null;
        try{verified=await server(loginRef);}catch{}
        if(verified?.exists()&&verified.data().uid===created.uid)return {id,status:'reset'};
        if(verified&&definitive(e)){
          // On a known rejected commit, only remove our own never-linked Auth.
          // Unknown outcome or a linked UID always requires reconciliation.
          try{
            const link=await server(newRef);
            if(link.exists()||secondary.currentUser?.uid!==created.uid)throw Error('cannot confirm cleanup');
            await f.deleteUser(created);
            return {id,status:'failed'};
          }catch{}
        }
        return {id,status:'needs-review'};
      }finally{
        if(secondary.currentUser)await f.signOut(secondary).catch(()=>{});
        busy=false;
      }
    },
    async createStudents({names,classId,password,force=true,expectedRoster}={}){
      if(!enabled)fail('正式帳號建立尚未開放。','provisioning-disabled');
      if(busy)fail('上一批正在建立，請等候完成。','busy');
      const a=c.actor;requireClass(a,classId);
      if(!Array.isArray(names)||!names.length||names.length>50||names.some(n=>typeof n!=='string'))fail('一次請選擇 1～50 位學生。','invalid-names','invalid-argument');
      names=names.map(n=>n.trim());
      if(rosterProblems(names.map((name,i)=>({name,line:i+1})),[],classId).some(p=>p.errors.length))fail('姓名格式不正確。','invalid-name','invalid-argument');
      if(typeof password!=='string'||password.length<8||password.length>128||typeof force!=='boolean')fail('初始密碼須為 8～128 字元。','invalid-password','invalid-argument');
      if(typeof expectedRoster!=='string')fail('請先核對班級名單。','stale-roster');
      busy=true;
      try{
        await authorized(a,classId,server);
        const snap=await io.list(fs.query(io.col('vm_accounts'),fs.where('classes','array-contains',classId)),'vm_accounts?provision roster');
        const list=snap.docs.filter(d=>d.data().role==='student').map(d=>({id:d.id,name:d.data().name||d.id,classes:d.data().classes||[]}));
        if(rosterVersion(list,classId)!==expectedRoster)fail('班級名單已變更，請重新預覽。','stale-roster');
        await f.setPersistence(secondary,f.inMemoryPersistence);
        if(secondary.currentUser)await f.signOut(secondary);
        const ids=await io.tx(async t=>{
          await authorized(a,classId,r=>t.get(r));
          const cls=await t.get(io.ref('vm_classes',classId));if(!cls.exists())fail('這個班級不存在。','no-class');
          const r=io.ref('vm_settings','account_counter'),s=await t.get(r),next=s.data()?.studentNext;
          if(!s.exists()||!Number.isInteger(next)||next<1||next+names.length-1>99999)fail('學號流水號未初始化或已用完，請主管確認。','counter');
          current(a);t.update(r,{studentNext:next+names.length});
          return names.map((_,i)=>'bhcs'+String(next+i).padStart(5,'0'));
        });
        const results=[];
        // Do not sign a newly provisioned user into the teacher's Auth client.
        for(let i=0;i<ids.length;i++){
          const id=ids[i],name=names[i],email=id+'@stu.bhcs.local',loginRef=io.ref('logins',id),acctRef=io.ref('vm_accounts',id);
          let created=null;
          const result=(status,message)=>results.push({id,name,status,message});
          try{
            await authorized(a,classId,server);
            const existing=await server(loginRef);
            if(existing.exists()){result('skipped','登入學號已占用，未覆蓋。');continue;}
            // For a supervisor, also reject a pre-existing Firestore account even
            // if it has no login; teachers must not be allowed to read other accounts.
            if(isAdmin(a)&&(await server(acctRef)).exists()){result('skipped','學號已占用，未覆蓋。');continue;}
            current(a);
            created=(await f.createUserWithEmailAndPassword(secondary,email,password)).user;
            current(a);
            const data={role:'student',name,nameKey:name.replace(/\s+/g,'').trim(),classes:[classId],uid:created.uid,authEmail:email,createdBy:a.id,createdAt:c.now(),...(force?{mustChangePassword:true}:{})};
            const mapping={accountId:id,role:'student'},login={authEmail:email,uid:created.uid};
            if(isAdmin(a)){
              // Admin already has list permission on UID mappings, not an arbitrary
              // document get. Check the single generated UID without listing others.
              const linked=await io.list(fs.query(io.col('vm_uids'),fs.where(fs.documentId(),'==',created.uid)),'vm_uids?exact provision');
              if(!linked.empty)fail('登入識別碼已存在。','collision','already-exists');
              await io.tx(async t=>{
                const [oldAccount,oldLogin]=await Promise.all([t.get(acctRef),t.get(loginRef)]);
                if(oldAccount.exists()||oldLogin.exists())fail('學號已占用。','collision','already-exists');
                current(a);t.set(acctRef,data);t.set(io.ref('vm_uids',created.uid),mapping);t.set(loginRef,login);
              });
            }else{
              // Rules permit fresh complete triples, not a read of absent/out-of-class accounts.
              current(a);await io.batchSet([[acctRef,data],[io.ref('vm_uids',created.uid),mapping],[loginRef,login]]);
            }
            result('created','已建立');
          }catch(e){
            if(created){
              // Never delete a user on an ambiguous network outcome. A verified
              // matching login is proof of the committed three-document batch.
              let verified=null;
              try{verified=await server(loginRef);}catch{}
              if(verified?.exists()&&verified.data().uid===created.uid)result('created','已建立（重新核對）');
              else if(verified&&definitive(e)){
                try{if(secondary.currentUser?.uid!==created.uid)throw Error('secondary identity changed');await f.deleteUser(created);result('failed','建立未完成，已清理本次新增的暫存 Auth。');}
                catch{result('needs-review','建立未確認，請主管核對此學號；不會重用。');}
              }else result('needs-review','建立未確認，請主管核對此學號；不會重用。');
            }else if(e?.code==='auth/email-already-in-use')result('skipped','登入已存在，未覆蓋。');
            else if(e?.reason==='session-changed'||e?.reason==='other-class'){
              result('skipped','登入或班級授權已變更，未建立。');
              for(let j=i+1;j<ids.length;j++)results.push({id:ids[j],name:names[j],status:'skipped',message:'授權變更，未建立。'});
              break;
            }else result('needs-review','未確認建立結果，請主管核對；不會重用此學號。');
          }finally{if(secondary.currentUser)await f.signOut(secondary).catch(()=>{});}
        }
        return {results,created:results.filter(x=>x.status==='created'),notCreated:results.filter(x=>x.status!=='created')};
      }finally{busy=false;}
    }
  };
}
