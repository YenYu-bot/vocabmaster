// 新平台學生端的組裝：資料層、聲音、題目號碼、遊戲外框、路由和各畫面。
// 所有會變的狀態都在 createApp 裡面（不放在模組層），換帳號、換班或重新整理都從乾淨的狀態開始。
import { todayStr } from '../modules/daily-task.js';
import { createAdapter, visibleCourses, lockedCourses } from './data/adapter.mjs';
import { SESSION_KEY, CUE_KEY, readJSON, writeJSON, removeKey } from './data/store.mjs';
import { parseHash } from './core/router.mjs';
import { esc, toast } from './core/dom.mjs';
import { createAudio, createRecordingRegistry, LICENSED_RECORDINGS, SYNTHETIC_PLACEHOLDERS } from './ui/audio.mjs';
import { createQuestionToken } from './ui/qtoken.mjs';
import { createGameFrame } from './ui/frame.mjs';
import { planToday } from './features/today-plan.mjs';
import { createShell } from './views/shell.mjs';
import { viewHome } from './views/home.mjs';
import { viewToday } from './views/today.mjs';
import { createTodayRunner } from './views/today-run.mjs';
import { viewMe } from './views/me.mjs';
import { viewStaff } from './views/staff.mjs';
import { viewCourse } from './views/course.mjs';
import { createCourseRunner } from './views/course-run.mjs';
import { viewLogin } from './views/login.mjs';
import { createTools, viewTeacher } from './views/tools.mjs';
import { viewPhonics } from './views/phonics.mjs';
import { createPhonicsRunner } from './views/phonics-run.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

// recordings、audioOptions 只給測試用（例如放一個假的「已確認」錄音測計分）；正式入口 main.mjs 不傳。
export function createApp(win, { adapterKind = 'synthetic', now = () => Date.now(), recordings = [], audioOptions = {} } = {}) {
  const doc = win.document, storage = win.localStorage;
  const today = () => todayStr(now());
  // strict：資料層每一次讀寫都要先登入，而且只能讀寫自己看得到的（features/access.mjs）
  const adapter = createAdapter(adapterKind, { storage, today, now, strict: true, win });
  const synthetic = adapter.kind === 'synthetic';
  // 真人授權錄音優先：同一個音已經有錄音，就不放替代音
  const real = [...LICENSED_RECORDINGS, ...recordings], realIds = new Set(real.map(r => r.id));
  const registry = createRecordingRegistry([...real, ...(synthetic ? SYNTHETIC_PLACEHOLDERS.filter(p => !realIds.has(p.id)) : [])], { allowPlaceholders: synthetic });
  const audio = createAudio(win, { registry, ...audioOptions });
  const token = createQuestionToken({ onBump: () => audio.cancel() });
  const ctx = { win, doc, storage, adapter, audio, token, today, now, synthetic, state: { epoch: 0 } };
  ctx.frame = createGameFrame({ doc, token, onTools: () => ctx.tools.open() });
  ctx.shell = createShell(ctx);
  ctx.runner = createTodayRunner(ctx);
  ctx.courseRun = createCourseRunner(ctx);
  ctx.phonicsRun = createPhonicsRunner(ctx);

  // 帳號、班級、課程、單字、學習紀錄一次載入；畫面只讀 ctx.state。
  async function loadContext(uid, classId) {
    const account = await adapter.getAccount(uid);
    if (!account || !adapter.signIn(uid)) return false;
    const classes = await adapter.getClasses(account.classes || []);
    const classInfo = classes.find(c => c.id === classId) || classes[0];
    if (!classInfo) return false;
    // 畫面上只列這班的課程；正式版真正的班級隔離由 Firestore 規則保證，不靠這裡
    const allCourses = await adapter.getCourses();
    const courses = visibleCourses(allCourses, classInfo.id);
    const [settings, words, user, phonics] = await Promise.all([adapter.getClassSettings(classInfo.id), adapter.getWords(courses.map(c => c.id)), adapter.getUser(uid), adapter.getPhonicsLessons()]);
    const epoch = ctx.state.epoch + 1;
    // 沒分派給這班的課本只留名字（灰色書背），不載入單字
    ctx.state = { epoch, account, classes, classInfo, settings, courses, lockedCourses: lockedCourses(allCourses, classInfo.id), words, user, phonics };
    ctx.state.todayPlan = plan();
    writeJSON(storage, SESSION_KEY, { uid, classId: classInfo.id });
    // 別的分頁（例如同一個學生的另一個班）存了學習紀錄：換成最新的那一份；沒在作答就重畫（分數、今日任務馬上對）
    unwatch(); unwatch = adapter.watchUser ? adapter.watchUser(uid, u => {
      if (ctx.state.epoch !== epoch) return;
      ctx.setUser(u);
      if (!ctx.frame.isOpen() && !ctx.runner.busy() && /^#(home|today)?$/.test(win.location.hash || '#home')) route();
    }) : () => {};
    return true;
  }
  // 老師、主管：只載入自己負責的班（主管全部的班），和那些班的課程、單字；不載入任何學生的學習紀錄
  async function loadStaff(staffId, classId) {
    const staff = adapter.signIn(staffId);
    if (!staff || staff.role === 'student') { adapter.signOut(); return false; }
    const classes = await adapter.staffClasses();
    const classInfo = classes.find(c => c.id === classId) || classes[0] || null;
    const allCourses = await adapter.getCourses();
    const mine = new Set(classes.map(c => c.id));
    const words = await adapter.getWords(allCourses.filter(c => (c.classIds || []).some(id => mine.has(id))).map(c => c.id));
    ctx.state = { epoch: ctx.state.epoch + 1, staff, classes, classInfo, allCourses, words };
    writeJSON(storage, SESSION_KEY, { staffId, classId: classInfo?.id || '' });
    return true;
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
    ctx.frame.close(); token.bump(); ctx.runner.reset(); ctx.courseRun.reset(); ctx.phonicsRun.reset(); audio.teacher = false; audio.rate = 0.85;
    ctx.courseUI = null; ctx.phonicsUI = null;   // 課程練習的選取、設定、拼讀看到第幾段也從頭開始
    ctx.state = { epoch: ctx.state.epoch + 1 };
    ctx.staffUI = null;
    adapter.signOut && adapter.signOut();
  }
  ctx.switchAccount = async uid => { resetMemory(); ready = loadContext(uid); await ready; ctx.go('#home', true); };
  ctx.switchClass = async cid => { const uid = ctx.state.account.id; resetMemory(); ready = loadContext(uid, cid); await ready; ctx.go('#home', true); };
  ctx.switchStaff = async id => { resetMemory(); ready = loadStaff(id); await ready; ctx.go('#staff', true); };
  ctx.switchStaffClass = async cid => { const id = ctx.state.staff.id, hash = ctx.win.location.hash; resetMemory(); ready = loadStaff(id, cid); await ready; ctx.go(hash.startsWith('#staff') ? hash : '#staff', true); };
  ctx.restart = () => { resetMemory(); removeKey(storage, SESSION_KEY); ready = Promise.resolve(false); ctx.go('#login', true); };
  ctx.go = (hash, force) => { if (win.location.hash === hash) { if (force) route(); } else win.location.hash = hash; };

  let ready = Promise.resolve(false);
  async function route() {
    await ready;
    const { page, rest } = parseHash(win.location.hash);
    try {
      if (page === 'teacher') return viewTeacher(ctx);
      if (page === 'login') return await viewLogin(ctx);
      // 老師端和學生畫面分開：老師帳號只走 #staff，學生帳號打不開 #staff
      if (ctx.state.staff) return page === 'staff' ? await viewStaff(ctx, rest) : ctx.go('#staff', true);
      if (!ctx.state.account) return await viewLogin(ctx);
      if (page === 'staff') return ctx.shell.show('<div class="card notice warn" id="staff-refused"><h1>這是老師端</h1><p>老師端要用老師或主管帳號登入。學生帳號看不到別人的進度和考試紀錄。</p><a class="btn" href="#home">回首頁</a></div>', '');
      if (page === 'today') return viewToday(ctx);
      if (page === 'course') return await viewCourse(ctx, rest);
      if (page === 'phonics') return await viewPhonics(ctx, rest);
      if (page === 'me') return await viewMe(ctx, rest);
      return viewHome(ctx);
    } catch (e) {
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
  const onStorage = e => { if (e.key === CUE_KEY && /^#teacher/.test(win.location.hash)) viewTeacher(ctx); };
  return {
    ctx,
    async start() {
      ctx.tools = createTools(ctx);
      doc.addEventListener('click', onSay);
      win.addEventListener('hashchange', route);
      win.addEventListener('storage', onStorage);
      const s = readJSON(storage, SESSION_KEY);
      ready = s?.uid ? loadContext(s.uid, s.classId).catch(() => false) : s?.staffId ? loadStaff(s.staffId, s.classId).catch(() => false) : Promise.resolve(false);
      await route();
    },
    stop() { doc.removeEventListener('click', onSay); win.removeEventListener('hashchange', route); win.removeEventListener('storage', onStorage); resetMemory(); },
  };
}
