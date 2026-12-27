// 登入（Firebase Auth）和「現在登入的人」：照 VocabMaster app.js 的 doLogin、resolveAccount。
//   學生：學號 → logins/{學號}.authEmail（{學號}@stu.bhcs.local）→ signInWithEmailAndPassword → vm_uids/{uid}.accountId → vm_accounts/{學號}
//   老師：teachers/{uid}.userId → vm_accounts/{老師帳號}.assignedClasses；主管：admin@bhcs.local 或 admins/{uid}
// 密碼只在使用者自己登入那一刻經過這裡（signInWithPassword 的參數），不存、不記、不寫進任何地方。
import { clone } from './base.mjs';

export const STU_SUFFIX = '@stu.bhcs.local';
export const ADMIN_EMAIL = 'admin@bhcs.local';

export function sessionMethods(c) {
  const { io, auth, authFns } = c;
  let revision=0, changingPassword=false;
  function clear(){revision++;c.actor=null;c.resetCache();}
  const live=()=>c.actor&&auth.currentUser?.uid===c.actor.uid?c.actor:null;
  // 只有規則不給讀才當成「不是這種身分」；斷線要照實丟出去，不能說成帳號不能用，也不能把人登出
  const mine=r=>io.get(r).catch(e=>{if(e?.code==='permission-denied')return null;throw e;});
  // 把 Firebase Auth 使用者對回平台的身分；對不到回傳 null（照 resolveAccount）
  async function resolve(user) {
    const email = user.email || '';
    if (email === ADMIN_EMAIL) return { id: 'admin', role: 'admin', name: '主管', isSuper: true, uid: user.uid };
    if (email.endsWith(STU_SUFFIX)) {
      const link = await io.get(io.ref('vm_uids', user.uid));
      if (!link.exists()) return null;   // 帳號已被刪除或重設密碼（舊登入失效）
      const id = link.data().accountId, acct = await io.get(io.ref('vm_accounts', id));
      if (!acct.exists() || acct.data().role !== 'student') return null;
      const a = acct.data();
      if(a.uid && a.uid!==user.uid)return null;
      return { id, role: 'student', name: a.name || id, classes: (a.classes || []).slice(), uid: user.uid, mustChangePassword: a.mustChangePassword === true };
    }
    const t = await mine(io.ref('teachers', user.uid));
    if (t && t.exists()) {
      const td = t.data(), acct = await mine(io.ref('vm_accounts', td.userId));
      return { id: td.userId, role: 'teacher', name: (acct?.exists() && acct.data().role === 'admin' && acct.data().name) || td.name || td.userId, assignedClasses: (acct?.exists() ? acct.data().assignedClasses || [] : []).slice(), isSuper: false, uid: user.uid, mustChangePassword: td.mustChangePassword === true };
    }
    const ad = await mine(io.ref('admins', user.uid));
    if (ad && ad.exists()) return { id: 'admin', role: 'admin', name: '主管', isSuper: true, uid: user.uid };
    return null;
  }
  return {
    // 使用者自己在登入畫面輸入帳號、密碼時才呼叫（執行時的使用者步驟）；帳號可以是學號、老師帳號或 Email
    async signInWithPassword(login, password) {
      const id = String(login || '').trim().toLowerCase();
      if (!id || !password) throw Object.assign(new Error('請輸入帳號和密碼'), { code: 'invalid-argument' });
      let email = id;
      if (id === 'admin') email = ADMIN_EMAIL;   // 主管打 admin 就能登入（照舊版 doLogin）
      else if (!id.includes('@')) {
        const ls = await io.get(io.ref('logins', id));
        if (!ls.exists()) throw Object.assign(new Error('帳號或密碼錯誤'), { code: 'auth/invalid-credential' });
        email = ls.data().authEmail;
      }
      if (auth.currentUser) { clear(); await authFns.signOut(auth); }
      const cred = await authFns.signInWithEmailAndPassword(auth, email, password);
      const who = await resolve(cred.user).catch(async e => { if (auth.currentUser?.uid === cred.user.uid) await authFns.signOut(auth).catch(() => {}); throw e; });
      if(auth.currentUser?.uid!==cred.user.uid)throw Object.assign(new Error('登入已切換'),{code:'session-changed'});
      if (!who) { await authFns.signOut(auth).catch(() => {}); throw Object.assign(new Error('這個帳號無法使用 VocabMaster，請聯絡老師'), { code: 'permission-denied' }); }
      c.actor = who; c.resetCache();
      return clone(who);
    },
    // 首次改密碼：只更改自己的 Auth，確認成功後才清除學生帳號的旗標。
    // Auth 與 Firestore 不可能跨服務原子提交；不確認成功就不解鎖學習。
    async changeOwnPassword(currentPassword,newPassword) {
      const fail=(code,message)=>Object.assign(new Error(message),{code});
      const a=live(), user=auth.currentUser;
      if(changingPassword||!a||a.role!=='student'||!a.mustChangePassword||!user?.email)throw fail('password-change-unavailable','目前無法變更密碼');
      if(typeof currentPassword!=='string'||!currentPassword||typeof newPassword!=='string'||newPassword.length<8||newPassword.length>128||currentPassword===newPassword)throw fail('invalid-argument','新密碼須不同且為 8～128 字元');
      const mine=revision, ref=io.ref('vm_accounts',a.id), same=()=>revision===mine&&auth.currentUser?.uid===user.uid&&c.actor?.uid===user.uid;
      const valid=s=>s.exists()&&s.data().role==='student'&&s.data().uid===user.uid;
      changingPassword=true;
      try{
        const before=await io.getServer(ref);
        if(!same()||!valid(before)||before.data().mustChangePassword!==true)throw fail('session-changed','帳號狀態已變更，請重新登入');
        await authFns.reauthenticateWithCredential(user,authFns.EmailAuthProvider.credential(user.email,currentPassword));
        if(!same())throw fail('session-changed','登入已切換');
        try{
          await authFns.updatePassword(user,newPassword);
          if(!same())throw fail('session-changed','登入已切換');
          await io._tx(async t=>{
            const latest=await t.get(ref);
            if(!same()||!valid(latest))throw fail('session-changed','帳號已變更');
            if(latest.data().mustChangePassword===true)t.update(ref,{mustChangePassword:false});
            else if(latest.data().mustChangePassword!==false)throw fail('session-changed','帳號狀態已變更');
          });
        }catch{
          // Even a lost transaction reply may have committed. Never unlock
          // from this uncertain result; fresh sign-in reads the actual flag.
          throw fail('password-change-unconfirmed','密碼可能已變更，但尚未確認完成；請重新登入');
        }
        if(!same())throw fail('session-changed','登入已切換');
        c.actor={...a,mustChangePassword:false};c.resetCache();
        return clone(c.actor);
      }finally{changingPassword=false;}
    },
    // 重新整理後：Firebase Auth 還記得登入的人，對回身分（沒有登入回傳 null）
    async restoreSession() {
      const user=auth.currentUser;clear();const mine=revision;
      const who=user?await resolve(user):null;
      if(mine!==revision||auth.currentUser?.uid!==user?.uid)return null;
      c.actor=who;return who?clone(who):null;
    },
    // 平台畫面的介面：signIn(帳號) 是同步的。正式版不在這裡登入（要先 signInWithPassword），只確認登入的人就是這個帳號。
    signIn(id) { const a=live();return a&&a.id===id?clone(a):null; },
    async signOutAsync() { clear(); await authFns.signOut(auth); },
    signOut() { clear(); authFns.signOut(auth).catch(() => {}); },
    whoami() { const a=live();return a?clone(a):null; },
    currentAuthUid() { return auth.currentUser?.uid||null; },
    // Firebase Auth 才是登入來源；跨分頁變更立即清除舊身份／教材快取。
    watchSession(cb) {
      let last;
      return authFns.onAuthStateChanged(auth,user=>{
        const uid=user?.uid||null;if(uid===last)return;last=uid;
        if(!live())clear();
        cb(uid);
      });
    },
    // 合成資料才有帳號清單；正式版走登入畫面
    async listAccounts() { return []; },
    async listStaff() { return []; },
    async getStaff(id) { return c.actor && c.actor.role !== 'student' && c.actor.id === id ? clone(c.actor) : null; },
    async getAccount(uid) {
      const a = live();
      if (a && a.role === 'student' && a.id === uid) return { id: a.id, name: a.name, classes: a.classes.slice() };
      if (!a || a.role === 'student') return null;
      const snap = await io.get(io.ref('vm_accounts', uid)).catch(() => null);
      if (!snap || !snap.exists() || snap.data().role !== 'student') return null;
      return { id: uid, name: snap.data().name || uid, classes: (snap.data().classes || []).slice() };
    },
  };
}
