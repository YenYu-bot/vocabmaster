// 新平台學生端的組裝：資料層、聲音、題目號碼、遊戲外框、路由和各畫面。
// 所有會變的狀態都在 createApp 裡面（不放在模組層），換帳號、換班或重新整理都從乾淨的狀態開始。
import { todayStr } from '../modules/daily-task.js';
import { createAdapter, visibleCourses, lockedCourses } from './data/adapter.mjs';
import { SESSION_KEY, readJSON, writeJSON, removeKey } from './data/store.mjs';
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
import { viewPlaceholder } from './views/placeholder.mjs';
import { viewCourse } from './views/course.mjs';
import { createCourseRunner } from './views/course-run.mjs';
import { viewLogin } from './views/login.mjs';
import { createTools, viewTeacher } from './views/tools.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

export function createApp(win, { adapterKind = 'synthetic', now = () => Date.now() } = {}) {
  const doc = win.document, storage = win.localStorage;
  const today = () => todayStr(now());
  const adapter = createAdapter(adapterKind, { storage, today });
  const synthetic = adapter.kind === 'synthetic';
  const registry = createRecordingRegistry([...LICENSED_RECORDINGS, ...(synthetic ? SYNTHETIC_PLACEHOLDERS : [])], { allowPlaceholders: synthetic });
  const audio = createAudio(win, { registry });
  const token = createQuestionToken({ onBump: () => audio.cancel() });
  const ctx = { win, doc, storage, adapter, audio, token, today, state: { epoch: 0 } };
  ctx.frame = createGameFrame({ doc, token, onTools: () => ctx.tools.open() });
  ctx.shell = createShell(ctx);
  ctx.runner = createTodayRunner(ctx);
  ctx.courseRun = createCourseRunner(ctx);

  // 帳號、班級、課程、單字、學習紀錄一次載入；畫面只讀 ctx.state。
  async function loadContext(uid, classId) {
    const account = await adapter.getAccount(uid);
    if (!account) return false;
    const classes = await adapter.getClasses(account.classes || []);
    const classInfo = classes.find(c => c.id === classId) || classes[0];
    if (!classInfo) return false;
    // 畫面上只列這班的課程；正式版真正的班級隔離由 Firestore 規則保證，不靠這裡
    const allCourses = await adapter.getCourses();
    const courses = visibleCourses(allCourses, classInfo.id);
    const [settings, words, user] = await Promise.all([adapter.getClassSettings(classInfo.id), adapter.getWords(courses.map(c => c.id)), adapter.getUser(uid)]);
    const epoch = ctx.state.epoch + 1;
    // 沒分派給這班的課本只留名字（灰色書背），不載入單字
    ctx.state = { epoch, account, classes, classInfo, settings, courses, lockedCourses: lockedCourses(allCourses, classInfo.id), words, user };
    ctx.state.todayPlan = plan();
    writeJSON(storage, SESSION_KEY, { uid, classId: classInfo.id });
    return true;
  }
  const plan = () => planToday({ user: ctx.state.user, classInfo: ctx.state.classInfo, settings: ctx.state.settings, courses: ctx.state.courses, words: ctx.state.words, today: today() });
  ctx.applyPatch = patch => { Object.assign(ctx.state.user, clone(patch)); ctx.state.todayPlan = plan(); };

  // 換人或換班：關掉遊戲、作廢舊題目、清掉記憶體裡的狀態，再重新載入
  function resetMemory() {
    ctx.frame.close(); token.bump(); ctx.runner.reset(); ctx.courseRun.reset(); audio.teacher = false; audio.rate = 0.85;
    ctx.courseUI = null;   // 課程練習的選取、設定也從頭開始
    ctx.state = { epoch: ctx.state.epoch + 1 };
  }
  ctx.switchAccount = async uid => { resetMemory(); ready = loadContext(uid); await ready; ctx.go('#home', true); };
  ctx.switchClass = async cid => { const uid = ctx.state.account.id; resetMemory(); ready = loadContext(uid, cid); await ready; ctx.go('#home', true); };
  ctx.restart = () => { resetMemory(); removeKey(storage, SESSION_KEY); ready = Promise.resolve(false); ctx.go('#login', true); };
  ctx.go = (hash, force) => { if (win.location.hash === hash) { if (force) route(); } else win.location.hash = hash; };

  let ready = Promise.resolve(false);
  async function route() {
    await ready;
    const { page, rest } = parseHash(win.location.hash);
    try {
      if (page === 'teacher') return viewTeacher(ctx);
      if (page === 'login' || !ctx.state.account) return await viewLogin(ctx);
      if (page === 'today') return viewToday(ctx);
      if (page === 'course') return await viewCourse(ctx, rest);
      if (['phonics', 'me'].includes(page)) return viewPlaceholder(ctx, page, rest);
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
  return {
    ctx,
    async start() {
      ctx.tools = createTools(ctx);
      doc.addEventListener('click', onSay);
      win.addEventListener('hashchange', route);
      const s = readJSON(storage, SESSION_KEY);
      ready = s?.uid ? loadContext(s.uid, s.classId).catch(() => false) : Promise.resolve(false);
      await route();
    },
    stop() { doc.removeEventListener('click', onSay); win.removeEventListener('hashchange', route); resetMemory(); },
  };
}
