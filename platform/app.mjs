import {managedCourseComparator} from '../modules/class-order-compat.js';
import {courseOrderCmp} from './features/course-order.mjs';
// 新平台學生端的組裝：資料層、聲音、題目號碼、遊戲外框、路由和各畫面。
// 所有會變的狀態都在 createApp 裡面（不放在模組層），換帳號、換班或重新整理都從乾淨的狀態開始。
import { todayStr } from '../modules/daily-task.js';
import { createAdapter, visibleCourses, lockedCourses } from './data/adapter.mjs';
import { SESSION_KEY, CUE_KEY, tabClassKey, scopedStorage, readJSON, writeJSON, removeKey } from './data/store.mjs';
import { parseHash } from './core/router.mjs';
import { esc, toast } from './core/dom.mjs';
import { createAudio, createRecordingRegistry, LICENSED_RECORDINGS, SYNTHETIC_PLACEHOLDERS } from './ui/audio.mjs';
import { createQuestionToken } from './ui/qtoken.mjs';
import { createGameFrame } from './ui/frame.mjs';
import { planToday } from './features/today-plan.mjs';
import { createShell } from './views/shell.mjs';
import { viewHome } from './views/home.mjs';
import { viewAssigned } from './views/assigned.mjs';
import { viewToday } from './views/today.mjs';
import { createTodayRunner } from './views/today-run.mjs';
import { createOverdueRunner } from './views/overdue.mjs';
import { createFreeQuiz } from './views/free-quiz.mjs';
import { createGrammarRun } from './views/grammar.mjs';
import { viewMe } from './views/me.mjs';
import { viewStaff } from './views/staff.mjs';
import { viewCourse } from './views/course.mjs';
import { viewOriginalPractice } from './views/original-practice.mjs';
import { createCourseRunner } from './views/course-run.mjs';
import { viewLogin } from './views/login.mjs';
import { createTools, viewTeacher } from './views/tools.mjs';
import { viewPhonics } from './views/phonics.mjs';
import { createPhonicsRunner } from './views/phonics-run.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

// 這個分頁自己的儲存（sessionStorage）：重新整理同一個分頁還在，別的分頁看不到。瀏覽器不給用（隱私模式、file:// 的限制）就只放記憶體。
function tabStorage(win) {
  try { const s = win.sessionStorage, k = 'bhcsPlatform.v1.probe'; s.setItem(k, '1'); s.removeItem(k); return s; }
  catch { const m = new Map(); return { volatile: true, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } }; }
}

// recordings、audioOptions 只給測試用（例如放一個假的「已確認」錄音測計分）；正式入口 main.mjs 不傳。
export function createApp(win, { adapterKind = 'synthetic', adapterOptions = {}, now = () => Date.now(), recordings = [], audioOptions = {} } = {}) {
  const pilotIntegrated = adapterKind==='synthetic' && adapterOptions.pilotIntegrated===true;
  const pilotSecondary = adapterKind==='synthetic' && adapterOptions.pilotSecondary===true;
  const pilotFull = !pilotSecondary && adapterKind==='synthetic' && adapterOptions.pilotFastPhonics==='full';
  const prefix=adapterKind==='vocabmaster'?'firebase.':pilotIntegrated?'integrated.':pilotSecondary?'secondary.':pilotFull?'fp12.':'';
  const doc = win.document, storage = prefix ? scopedStorage(win.localStorage,prefix) : win.localStorage, rawTab = tabStorage(win), tab = prefix ? scopedStorage(rawTab,prefix) : rawTab;
  const today = () => todayStr(now());
  // strict：資料層每一次讀寫都要先登入，而且只能讀寫自己看得到的（features/access.mjs）
  // adapterOptions：只有選用正式資料層才用（{ firestore: createFirestoreAdapter(…) }，data/vocabmaster.mjs）；預設合成資料
  const adapter = createAdapter(adapterKind, { storage, today, now, strict: true, win, ...adapterOptions });
  const synthetic = adapter.kind === 'synthetic';
  // 真人授權錄音優先：同一個音已經有錄音，就不放替代音
  const real = [...LICENSED_RECORDINGS, ...recordings], realIds = new Set(real.map(r => r.id));
  const registry = createRecordingRegistry([...real, ...(synthetic && !pilotIntegrated ? SYNTHETIC_PLACEHOLDERS.filter(p => !realIds.has(p.id)) : [])], { allowPlaceholders: synthetic && !pilotIntegrated });
  const audio = createAudio(win, { registry, ...audioOptions });
  const token = createQuestionToken({ onBump: () => audio.cancel() });
  const ctx = { win, doc, storage, adapter, audio, token, today, now, synthetic, taskDraftStorage: tab, pilotIntegrated, pilotOriginal:pilotIntegrated&&adapterOptions.pilotOriginal===true,
    get pilotSecondary(){return pilotIntegrated?['國中','高中'].includes(this.state.classInfo?.level):pilotSecondary;},
    get pilotFull(){return pilotIntegrated?!this.pilotSecondary:pilotFull;},
    get pilotFastPhonics(){return synthetic&&!this.pilotSecondary&&(pilotIntegrated||adapterOptions.pilotFastPhonics===true||pilotFull);},
    state: { epoch: 0 } };
  // 本機的作答進度（接續狀態、待送清單）：存不進去（儲存空間滿了、瀏覽器不給存）要說一次，不能默默丟掉
  let localWarned = false;
  ctx.saveLocal = (key, value) => {
    const ok = writeJSON(storage, key, value);
    if (!ok && !localWarned) { localWarned = true; toast(doc, '這台裝置存不了作答進度（儲存空間可能滿了）：重新整理可能要從頭開始，請先做完這一場', 5000); }
    return ok;
  };
  ctx.frame = createGameFrame({ doc, token, onTools: () => ctx.tools.open() });
  ctx.shell = createShell(ctx);
  ctx.runner = createTodayRunner(ctx);
  ctx.overdueRun = createOverdueRunner(ctx);
  ctx.freeQuiz = createFreeQuiz(ctx);
  ctx.grammarRun = createGrammarRun(ctx);
  ctx.courseRun = createCourseRunner(ctx);
  ctx.phonicsRun = createPhonicsRunner(ctx);

  // 帳號、班級、課程、單字、學習紀錄一次載入；畫面只讀 ctx.state。
  async function loadContext(uid, classId) {
    const at=ctx.state.epoch,valid=()=>ctx.state.epoch===at&&(synthetic||adapter.whoami()?.id===uid);
    const account = await adapter.getAccount(uid);
    if (!account || !adapter.signIn(uid)||!valid()) return false;
    const classes = await adapter.getClasses(account.classes || []);
    const classInfo = classes.find(c => c.id === classId) || classes[0];
    if (!valid()||!classInfo) return false;
    // 畫面上只列這班的課程；正式版真正的班級隔離由 Firestore 規則保證，不靠這裡
    const allCourses = await adapter.getCourses();
    if(!valid())return false;
    const courses = visibleCourses(allCourses, classInfo.id);
    const [settings, words, user, phonics] = await Promise.all([adapter.getClassSettings(classInfo.id), adapter.getWords(courses.map(c => c.id)), adapter.getUser(uid), adapter.getPhonicsLessons()]);
    if(!valid())return false;
    if(!synthetic)courses.sort(managedCourseComparator(settings,ctx.today(),courseOrderCmp(classInfo.id)));
    const epoch = ctx.state.epoch + 1;
    // 沒分派給這班的課本只留名字（灰色書背），不載入單字
    ctx.state = { epoch, account, classes, classInfo, settings, courses, lockedCourses: lockedCourses(allCourses, classInfo.id), words, user, phonics };
    ctx.state.todayPlan = plan();
    tabClass.set(uid, classInfo.id);
    // 別的分頁（例如同一個學生的另一個班）存了學習紀錄：換成最新的那一份；沒在作答就重畫（分數、今日任務馬上對）
    unwatch(); unwatch = adapter.watchUser ? adapter.watchUser(uid, u => {
      if (ctx.state.epoch !== epoch) return;
      ctx.setUser(u);
      if (!ctx.frame.isOpen() && !ctx.runner.busy() && !ctx.overdueRun.busy() && /^#(home|today)?$/.test(win.location.hash || '#home')) route();
    }) : () => {};
    return true;
  }
  // 老師、主管：只載入自己負責的班（主管全部的班），和那些班的課程、單字；不載入任何學生的學習紀錄
  async function loadStaff(staffId, classId) {
    const at=ctx.state.epoch,valid=()=>ctx.state.epoch===at&&(synthetic||adapter.whoami()?.id===staffId);
    const staff = adapter.signIn(staffId);
    if (!staff || staff.role === 'student'||!valid()) return false;
    const classes = await adapter.staffClasses();
    if(!valid())return false;
    const classInfo = classes.find(c => c.id === classId) || classes[0] || null;
    const allCourses = await adapter.getCourses();
    if(!valid())return false;
    const mine = new Set(classes.map(c => c.id));
    const words = await adapter.getWords(allCourses.filter(c => (c.classIds || []).some(id => mine.has(id))).map(c => c.id));
    if(!valid())return false;
    ctx.state = { epoch: ctx.state.epoch + 1, staff, classes, classInfo, allCourses, words };
    if (classInfo) tabClass.set(staffId, classInfo.id);
    return true;
  }

  // ── 班級是每個分頁自己的；帳號是整個瀏覽器共用的 ──
  // 班級：這個分頁選的班記在 sessionStorage（每個帳號一格），重新整理回到這個分頁的班；接續狀態（今日任務、課程練習、自然拼讀）的 key
  //   都帶帳號＋班級，所以也接回這個分頁那一班的進度。新分頁沒選過，就用最後一次自己選的班（SESSION_KEY 的 classId），再沒有就用第一個班。
  //   別的分頁切班只改「最後一次選的班」，不影響已經開著的分頁。
  // 帳號：照正式版的 Firebase Auth，整個瀏覽器只有一個登入。別的分頁換了帳號（或登出），這個分頁馬上關掉作答畫面、清掉記憶體，
  //   換成那個帳號（用這個分頁替那個帳號選過的班），畫面上說明；重新整理也一樣。前一個人的作答、答案、班級不會出現在別的帳號底下：
  //   接續狀態的 key 都帶帳號 ID，資料層每一次讀寫也檢查登入的人（features/access.mjs）。
  const tabClass = {
    get: id => { try { return tab.getItem(tabClassKey(id)) || ''; } catch { return ''; } },
    set: (id, cid) => { try { tab.setItem(tabClassKey(id), cid); } catch {} },   // 存不進去只是重新整理時回到最後用的班，不影響資料
  };
  const signedId = () => ctx.state.account?.id || ctx.state.staff?.id || null;
  const readSession = () => readJSON(storage, SESSION_KEY);
  // 這個分頁最後看到（或寫）的登入資料原文；變了才比對帳號
  let seenSession = null;
  const rawSession = () => { try { return storage.getItem(SESSION_KEY); } catch { return null; } };
  // 自己選帳號、選班：記成整個瀏覽器的登入和最後用的班
  const remember = () => {
    const s = ctx.state, v = s.account ? { uid: s.account.id, classId: s.classInfo.id } : s.staff ? { staffId: s.staff.id, classId: s.classInfo?.id || '' } : null;
    if (v&&synthetic) writeJSON(storage, SESSION_KEY, v);
    seenSession = rawSession();
  };
  const classFor = (id, s) => tabClass.get(id) || (s && (s.uid || s.staffId) === id ? s.classId : '') || undefined;
  const loadFromSession = s => (s?.uid ? loadContext(s.uid, classFor(s.uid, s)) : s?.staffId ? loadStaff(s.staffId, classFor(s.staffId, s)) : Promise.resolve(false)).catch(() => false);
  // 別的分頁換了帳號或登出：跟著換。只有帳號變了才動（別的分頁只切班就不理）
  let syncing = null;
  function syncAccount() {
    if(!synthetic)return null;
    const raw = rawSession();
    if (raw === seenSession) return null;
    seenSession = raw;
    const s = readSession(), want = s?.uid || s?.staffId || null;
    if (want === signedId()) return null;
    const had = !!signedId();
    syncing = (async () => {
      resetMemory();
      ctx.tools && ctx.tools.close();
      ready = loadFromSession(s);
      const okLoad = await ready;
      const name = ctx.state.account?.name || ctx.state.staff?.name || '';
      if (had || okLoad) ctx.flash = okLoad
        ? `<div class="card notice warn" id="account-changed" role="status">這個瀏覽器在另一個分頁換成「${esc(name)}」登入了，這個分頁也跟著換。上一個帳號沒做完的進度留在那個帳號，換回來就能接著做。</div>`
        : '<div class="card notice warn" id="account-changed" role="status">這個瀏覽器在另一個分頁登出了，請重新選帳號。</div>';
      const target = ctx.state.staff ? '#staff' : ctx.state.account ? '#home' : '#login';
      if (win.location.hash !== target) win.history.replaceState(null, '', target);
      syncing = null;
      await route();
    })();
    return syncing;
  }

  ctx.reloadStaff = async () => { const s = ctx.state.staff, c = ctx.state.classInfo?.id; if (s) { ready = loadStaff(s.id, c); await ready; } };
  const plan = () => planToday({ user: ctx.state.user, classInfo: ctx.state.classInfo, settings: ctx.state.settings, courses: ctx.state.courses, words: ctx.state.words, today: today() });
  ctx.applyPatch = patch => { Object.assign(ctx.state.user, clone(patch)); ctx.state.todayPlan = plan(); };
  // 資料層原子提交回傳的最新整份學習紀錄（含別的分頁、別的班剛寫進去的），整份換掉記憶體裡的舊快照
  ctx.setUser = user => { if (user) { ctx.state.user = clone(user); ctx.state.todayPlan = plan(); } };

  // 換人或換班：關掉遊戲、作廢舊題目、清掉記憶體裡的狀態，再重新載入
  let unwatch = () => {};
  function resetMemory() {
    unwatch(); unwatch = () => {};
    ctx.closeEditModal?.();ctx.closeWorksheet?.();ctx.closeRosterReview?.();ctx.closeCourseMeta?.();ctx.closeAccountModal?.();
    ctx.frame.close(); token.bump(); ctx.runner.reset(); ctx.overdueRun.reset(); ctx.freeQuiz.reset(); ctx.grammarRun.reset(); ctx.courseRun.reset(); ctx.phonicsRun.reset(); audio.teacher = false; audio.rate = 0.85;
    ctx.courseUI = null; ctx.phonicsUI = null; ctx.quizUI = null; ctx.accUI = null;   // 課程練習的選取、設定、拼讀看到第幾段也從頭開始
    ctx.state = { epoch: ctx.state.epoch + 1 };
    ctx.staffUI = null; ctx.phAssessmentSelection = null; ctx.phAssessmentFocus = null;
    if(synthetic)adapter.signOut && adapter.signOut();
  }
  // 自己選的（不是跟著別的分頁）：載入成功才記成整個瀏覽器的登入、最後用的班
  const chosen = p => p.then(ok => { if (ok) remember(); return ok; });
  ctx.switchAccount = async uid => { resetMemory(); ready = chosen(loadContext(uid, tabClass.get(uid) || undefined)); await ready; ctx.go('#home', true); };
  ctx.switchClass = async cid => { const uid = ctx.state.account.id; resetMemory(); ready = chosen(loadContext(uid, cid)); await ready; ctx.go('#home', true); };
  ctx.switchStaff = async id => { resetMemory(); ready = chosen(loadStaff(id, tabClass.get(id) || undefined)); await ready; ctx.go('#staff', true); };
  ctx.switchStaffClass = async cid => { const id = ctx.state.staff.id, hash = ctx.win.location.hash; resetMemory(); ready = chosen(loadStaff(id, cid)); await ready; ctx.go(hash.startsWith('#staff') ? hash : '#staff', true); };
  ctx.restart = () => { if(!synthetic)return ctx.logout(); resetMemory(); removeKey(storage, SESSION_KEY); seenSession = rawSession(); ready = Promise.resolve(false); ctx.go('#login', true); };
  ctx.go = (hash, force) => { if (win.location.hash === hash) { if (force) route(); } else win.location.hash = hash; };

  let ready = Promise.resolve(false);
  // 正式資料層：Auth 決定登入者，永遠不從合成帳號儲存還原身份。
  let authBusy=false,authEpoch=0,unAuth=()=>{},authObserved=null,handledAuthUid;
  function clearFormalView(){
    resetMemory();ctx.tools?.close();
    doc.querySelectorAll('.modal-back,.toast').forEach(el=>el.remove());
    ctx.shell.show('<div class="card" role="status">正在確認登入…</div>','');
  }
  function changeFormalSession({keepRoute=false}={}){
    const serial=++authEpoch;
    handledAuthUid=adapter.currentAuthUid();
    clearFormalView();ctx.loginIssue='';
    const oldHash=win.location.hash;
    ready=(async()=>{
      try{
        const who=await adapter.restoreSession();
        if(serial!==authEpoch)return false;
        if(!who){ctx.loginIssue=authObserved?'這個登入無法使用英文平台，請聯絡老師。':'';return false;}
        if(who.mustChangePassword){ctx.loginIssue=who.role==='student'?'首次密碼變更：設定自己的新密碼後才能開始學習。':'請先由原系統完成首次密碼變更，再回到這裡登入。';return false;}
        if(who.role==='student'&&!who.classes?.length){ctx.loginIssue='尚未指派班級，請聯絡老師。';return false;}
        const ok=who.role==='student'?await loadContext(who.id,tabClass.get(who.id)||undefined):await loadStaff(who.id,tabClass.get(who.id)||undefined);
        if(serial===authEpoch&&!ok)ctx.loginIssue='無法載入班級，請重新登入或聯絡老師。';
        return ok;
      }catch{if(serial===authEpoch)ctx.loginIssue='無法讀取帳號資料，請再試一次。';return false;}
    })();
    return ready.then(ok=>{
      if(serial!==authEpoch)return false;
      const target=ok?(ctx.state.staff?'#staff':'#home'):'#login';
      const allowed=keepRoute&&ok&&oldHash&&oldHash!=='#login'&&(ctx.state.staff?oldHash.startsWith('#staff'):!oldHash.startsWith('#staff')&&!oldHash.startsWith('#teacher'));
      win.history.replaceState(null,'',allowed?oldHash:target);
      return route().then(()=>ok);
    });
  }
  ctx.loginWithPassword=async(login,password)=>{
    if(synthetic||authBusy)return false;
    authBusy=true;authEpoch++;clearFormalView();
    try{await adapter.signInWithPassword(login,password);}
    catch{ctx.loginIssue='帳號或密碼錯誤，或目前無法登入。請再試一次。';await adapter.signOutAsync().catch(()=>{});handledAuthUid=adapter.currentAuthUid();authBusy=false;ready=Promise.resolve(false);win.history.replaceState(null,'','#login');await route();return false;}
    authBusy=false;
    return changeFormalSession();
  };
  ctx.changeOwnPassword=async(currentPassword,newPassword)=>{
    if(synthetic||authBusy)return false;
    authBusy=true;authEpoch++;clearFormalView();
    try{await adapter.changeOwnPassword(currentPassword,newPassword);}
    catch(e){
      const retry=e?.code==='password-change-unconfirmed'||e?.code==='session-changed';
      if(retry)await adapter.signOutAsync().catch(()=>{});
      handledAuthUid=adapter.currentAuthUid();authBusy=false;ready=Promise.resolve(false);
      ctx.loginIssue=retry?'密碼可能已變更或帳號狀態已更新。請先用新密碼重新登入，若仍要求首次改密碼，再設定另一個新密碼；新密碼無法登入時試原密碼或請老師協助。':e?.code==='invalid-argument'?'新密碼須不同且為 8～128 字元。':'無法確認目前密碼或連線，請再試一次。';
      win.history.replaceState(null,'','#login');await route();return false;
    }
    authBusy=false;return changeFormalSession();
  };
  ctx.logout=async()=>{
    if(synthetic||authBusy)return;
    authBusy=true;authEpoch++;clearFormalView();
    try{await adapter.signOutAsync();}catch{authBusy=false;ctx.loginIssue='登出未完成，請重試。';ready=Promise.resolve(false);win.history.replaceState(null,'','#login');return route();}
    authBusy=false;return changeFormalSession();
  };
  async function route() {
    // A hash change may race an Auth restore. Never render using a superseded ready promise.
    let awaited;do{awaited=ready;await awaited;}while(awaited!==ready);
    if (!synthetic&&authBusy)return;
    if (syncing) return;   // 正在跟著別的分頁換帳號：換好會再畫一次
    // 保險：沒收到 storage 事件（例如分頁被凍結過）也要發現帳號換了，絕不在別的帳號底下畫前一個人的畫面
    if (syncAccount()) return;
    const at=ctx.state.epoch;
    const { page, rest } = parseHash(win.location.hash);
    try {
      if (page === 'teacher') return synthetic?viewTeacher(ctx):ctx.shell.show('<div class="card notice warn">跨裝置老師朗讀尚未開放。<a href="#home">返回</a></div>','');
      if (page === 'login') return await viewLogin(ctx);
      // 老師端和學生畫面分開：老師帳號只走 #staff，學生帳號打不開 #staff
      if (ctx.state.staff) return page === 'staff' ? await viewStaff(ctx, rest) : ctx.go('#staff', true);
      if (!ctx.state.account) return await viewLogin(ctx);
      if (page === 'staff') return ctx.shell.show('<div class="card notice warn" id="staff-refused"><h1>這是老師端</h1><p>老師端要用老師或主管帳號登入。學生帳號看不到別人的進度和考試紀錄。</p><a class="btn" href="#home">回首頁</a></div>', '');
      if (page === 'assigned' && (ctx.pilotFastPhonics||ctx.pilotSecondary||!ctx.synthetic)) return await viewAssigned(ctx, rest.join('-'));
      if (page === 'today') return viewToday(ctx, rest);
      // Original pilot: the bookshelf is the student home, not a link from a second dashboard.
      // Old integrated pilot and deployed legacy app are unchanged.
      if(ctx.pilotOriginal && !ctx.pilotSecondary && ctx.state.courses.some(c=>c.id==='fp-pilot')
        && (page==='home'||page==='course'&&!rest.length)){
        win.history.replaceState(null,'','#original');return await viewOriginalPractice(ctx);
      }
      if (page === 'original') return await viewOriginalPractice(ctx);
      if (page === 'course') return await viewCourse(ctx, rest);
      if (page === 'phonics') {
        if(ctx.pilotSecondary)return ctx.go('#course',true);
        return await viewPhonics(ctx, rest);
      }
      if (page === 'me') return await viewMe(ctx, rest);
      return viewHome(ctx);
    } catch (e) {
      if(ctx.state.epoch!==at)return;
      ctx.shell.show(`<div class="card notice warn" id="app-error"><h1>畫面出了問題</h1><p>${esc(e && e.message)}</p><a class="btn" href="#home">回首頁</a></div>`, '');
      win.console && win.console.error(e);
    }
  }
  ctx.route = route;

  const onSay = e => {
    const b = e.target.closest && e.target.closest('[data-say]');
    if (!b) return;
    e.stopPropagation();
    audio.speakWord(b.dataset.say).then(ok => { if (!ok && !audio.teacher) toast(doc, '這台裝置沒有播出英文語音，請老師示範'); });
  };
  // 老師朗讀畫面開在另一個分頁：學生分頁出新題時跟著更新（照原型）
  const onStorage = e => {
    if (e.key === (storage.eventKey?.(SESSION_KEY)||SESSION_KEY) || e.key === null) { syncAccount(); return; }
    if (synthetic && e.key === (storage.eventKey?.(CUE_KEY)||CUE_KEY) && /^#teacher/.test(win.location.hash)) viewTeacher(ctx);
  };
  return {
    ctx,
    async start() {
      ctx.tools = createTools(ctx);
      doc.addEventListener('click', onSay);
      win.addEventListener('hashchange', route);
      win.addEventListener('storage', onStorage);
      // 重新整理、新分頁：登入的人照整個瀏覽器那一份，班級先用這個分頁自己選的
      if(synthetic){
        seenSession=rawSession();ready=loadFromSession(readSession());await route();
      }else{
        let first=true;
        await new Promise(resolve=>{
          unAuth=adapter.watchSession(uid=>{
            if(uid!==adapter.currentAuthUid())return;
            authObserved=uid;
            if(authBusy)return;
            const initial=first;first=false;
            // The local sign-in/out already restored this same UID. A delayed SDK
            // notification must not tear down a fresh login form or re-render data.
            if(!initial&&uid===handledAuthUid)return;
            changeFormalSession({keepRoute:initial}).finally(()=>{if(initial)resolve();});
          });
        });
      }
    },
    stop() { authEpoch++;unAuth();doc.removeEventListener('click', onSay); win.removeEventListener('hashchange', route); win.removeEventListener('storage', onStorage); resetMemory(); },
  };
}
