// 三站整合：正式登入和資料庫（Firebase Auth＋Firestore）。帳號、登入、重設密碼、名單都用平台既有的正式資料層（data/firestore），這裡只負責接起來。
// 安全閥：能存資料的版本只准連本機模擬器的 demo- 專案。要連正式專案，得先審過規則、由 YenYu 當下同意，再改這裡。
//   例外一是 readOnly（check.mjs 的帳號檢查版）：可以連正式專案，但寫入、改密碼、建帳號都在這裡先擋掉（readonly.mjs）。
//   例外二是 trial（trial-open.mjs 的試用版）：可以連正式專案，只開給主管有排新教材的班，也只存得進那些班在新平台的資料（trial.mjs）。
// 密碼只在登入、改密碼、重設密碼那一刻經過，不存、不記、不寫進任何地方。
import { loadBrowserSdk } from './sdk.mjs';
import { createFirestoreAdapter } from './index.mjs';
import { firestoreStore } from './contract.mjs';
import { createIo, rethrow } from './base.mjs';
import { readOnlySdk } from './readonly.mjs';
import { trialSdk, TRIAL_MESSAGE } from './trial.mjs';
import { readPacks, mergePack, lessonKey, maleKey, packCache } from './packs.mjs';
import { openPackFile, unpackMedia, soundsOf } from './media.mjs';
import { rosterVersion } from '../../features/roster-review.mjs';
import { isAdmin, isStaff, requireClass, requireAdmin, canEditCourse, AccessError } from '../../features/access.mjs';

const LEVELS = ['國小', '國中', '高中'], COL = { vm_grammar_sets: 'vm_grammar_packs' };   // 舊版也有 vm_grammar_sets，格式不同，另外放
const oops = (m, reason) => new AccessError(m, { code: 'failed-precondition', reason });
const plainDoc = d => (d === null ? null : JSON.parse(JSON.stringify(d)));                 // Firestore 不收 undefined

export async function openFormal(config) {
  if (!String(config?.projectId).startsWith('demo-') || !['127.0.0.1', 'localhost'].includes(config.emulatorHost)) throw new Error('目前只能連本機模擬器');
  return createFormal(await loadBrowserSdk({ config, emulatorHost: config.emulatorHost, firestorePort: config.firestorePort, authPort: config.authPort, name: 'bhcs-unified', secondary: 'accounts' }));
}

export function createFormal({ sdk, db, auth, secondaryAuth, emulator, readOnly = false, trial = false }) {
  if (!emulator && readOnly !== true && !trial) throw new Error('目前只能連本機模擬器');
  const stopped = [], stopAt = name => stopped.push(name); let only = null;   // only：試用版這個人可以用的班，登入後才知道
  if (readOnly) sdk = readOnlySdk(sdk, stopAt); else if (trial) sdk = trialSdk(sdk, () => only, stopAt); if (readOnly || trial) secondaryAuth = emulator = null;
  let offset = 0; const now = () => Date.now() + offset;
  const ad = createFirestoreAdapter({ sdk, db, auth, secondaryAuth, emulator: !!emulator, production: readOnly || !!trial, now }), F = sdk.auth, fs = sdk.firestore, io = createIo(fs, db), base = firestoreStore({ io, fs });
  let onDenied = () => {};
  // 被規則擋下來：可能是密碼被重設、帳號停用。請畫面重新確認身分，錯誤照樣丟出去
  const watch = p => p.catch(e => { if (e?.reason === 'rules') { onDenied(); e.message = '資料庫不允許這個動作。請重新登入再試一次；還是不行，請告訴主管。'; } else if (!/[\u3400-\u9fff]/.test(e?.message || '')) throw Object.assign(new Error(say(e)), { code: e?.code, reason: e?.reason, cause: e }); throw e; }), C = c => COL[c] || c;
  const store = {
    get: (c, id) => watch(base.get(C(c), id)), query: (c, f) => watch(base.query(C(c), f)),
    tx: fn => watch(base.tx(t => fn({ get: (c, id) => t.get(C(c), id), set: (c, id, d) => t.set(C(c), id, plainDoc(d)), update: (c, id, d) => t.update(C(c), id, plainDoc(d)), merge: (c, id, d) => t.merge(C(c), id, plainDoc(d)) }))),
  };
  // 用登入憑證上的伺服器時間校正，裝置時間不準也不會算錯日期、測驗時間
  async function syncClock(fresh) { const u = auth.currentUser; if (!u) return; const t0 = Date.now(), r = await F.getIdTokenResult(u, fresh), t1 = Date.now(), iat = Date.parse(r.issuedAtTime); if (fresh) offset = iat < t0 - 1500 || iat > t1 + 1500 ? iat - t0 : 0; }

  // 班名：新平台的 name，或舊版的「階段＋自訂名稱或年級」（舊版 classLabel）
  const classOf = (id, c) => { const [l, ...g] = id.split('-'), level = c.level || (LEVELS.includes(l) ? l : ''), own = c.displayName || c.grade || (level === l ? g.join('-') : '');
    return { name: c.name || (own.startsWith(level) ? own : [level, own].filter(Boolean).join(' ')) || id, level: LEVELS.includes(level) ? level : '國小' }; };
  const accounts = [], classes = {}, loaded = new Set(), bare = new Set();
  const actor = () => ad.whoami();
  // 登入後：自己的班（主管是全部的班名，名單等選了班才讀）
  async function prepare() {
    const a = actor(); accounts.length = 0; loaded.clear(); bare.clear(); only = null; ad.clearCache(); for (const k in classes) delete classes[k]; if (!a) return null;
    if (a.mustChangePassword && !readOnly && !trial) return a;
    const list = isAdmin(a) ? (await io.list(io.col('vm_classes'), 'vm_classes')).docs.map(d => ({ id: d.id, ...d.data() })) : await ad.getClasses(a.role === 'student' ? a.classes : a.assignedClasses);
    for (const c of list) classes[c.id] = classOf(c.id, c);
    // 舊版的班級不一定有設定檔（班級代號就是「國中-七年級」）；帳號上有這一班就照代號列出來，學生才不會變成沒有班級
    if (!isAdmin(a)) for (const id of a.role === 'student' ? a.classes : a.assignedClasses) if (!classes[id]) { classes[id] = classOf(id, {}); bare.add(id); }
    if (trial) {
      // 主管看得到全部的班，才能排教材；老師、學生只進得來有排教材的班
      if (!isAdmin(a)) { const on = new Set((await watch(ad.getCourses())).filter(c => c.shared).flatMap(c => c.classIds)); for (const id in classes) if (!on.has(id)) delete classes[id]; if (!Object.keys(classes).length) return { ...a, outside: true }; }
      only = Object.keys(classes); if (a.mustChangePassword) return a;
    }
    if (a.role === 'student') { a.classes = a.classes.filter(c => classes[c]); accounts.push(a); }
    await loadMaterial(); return a;
  }
  /* 教材：網頁裡不放字表，登入後才從資料庫讀自己班有開的。擋不擋得住看 Firestore 規則，這裡的篩選只是不去讀讀不到的 */
  let packs = [], own = []; const cache = packCache(), cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const bySort = (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || cmp(a.id, b.id);
  // 舊版 VocabMaster 的課程先不列（國高中課本和共用教材重複），也不去讀它的單字；老師要用哪一門再打開（uni:true）
  const shown = c => !c.shared && c.uni === true;
  // 借來的字（家在別的課程）也列進這門課，但只能在家那邊改
  const withWords = async c => ({ ...c, words: (await ad.getWords([c.id])).map(w => ({ ...w, cid: c.id, home: w.cid })).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || cmp(a.id, b.id)) });
  async function packJson(c, uid) {
    const k = `${uid}|${c.id}|${c.pack}`, had = await cache.get(k); if (had) return had;
    const d = await ad.readPack(c.id); if (!d) return null; if (d.hash === c.pack) await cache.set(k, d.json); return d.json;
  }
  async function loadMaterial() {
    const a = actor(); if (!a) return; const mine = isAdmin(a) ? null : trial ? new Set(only) : new Set(a.role === 'student' ? a.classes : a.assignedClasses);
    const L = (await watch(ad.getCourses())).sort(bySort), see = L.filter(c => !mine || c.classIds.some(k => mine.has(k)));
    const [P, O] = await watch(Promise.all([Promise.all(see.filter(c => c.shared && c.pack).map(async c => ({ c, json: await packJson(c, a.uid) }))), Promise.all(see.filter(shown).map(withWords))]));
    if (actor()?.uid !== a.uid) return; packs = P.filter(p => p.json); own = O; mediaOf = {};
  }
  const openUnits = (c, p) => { const off = new Set(c.off); return p.units.filter(u => !off.has(lessonKey(u))); };   // 沒有收起來的課
  // 每次重畫都給一份新的，畫面改它不會影響下一次
  function material() {
    const D = { books: [], units: [], views: [], syl: {}, moved: {}, male: [], snd: 0, credit: '' };
    for (const { c, json } of packs) {
      const p = JSON.parse(json), units = openUnits(c, p); if (!units.length) continue;   // 收起來的課不列；整本都收起來，書也不出現
      const src = new Set(units.flatMap(u => u.texts.map(t => String(t.code).split(' ')[0]))); D.books.push({ ...p.book, classIds: c.classIds.slice() }); D.units.push(...units); D.male.push(...units.map(lessonKey).filter(k => p.media?.[maleKey(k)])); D.views.push(...p.views.filter(v => src.has(v.src))); Object.assign(D.syl, p.syl); D.snd = D.snd || p.snd; D.credit = D.credit || p.credit;
    }
    return D;
  }
  // 一課的圖片和錄音：打開那一課才讀；讀過就放在這台裝置
  const refOf = k => { for (const { json } of packs) { const r = (mediaOf[json] ||= JSON.parse(json).media || {})[k]; if (r) return r; } return null; }; let mediaOf = {};
  async function media(key) {
    const a = actor(), r = refOf(key); if (!r) return { g: {}, f: {} }; const k = `${a.uid}|m|${key}|${r[0]}`, had = await cache.get(k); if (had) return unpackMedia(had);
    const u = await watch(ad.readMedia(key, r)); if (actor()?.uid === a.uid) await cache.set(k, u); return unpackMedia(u);
  }
  const inClass = c => packs.some(p => p.c.classIds.includes(c) && openUnits(p.c, JSON.parse(p.json)).length) || own.some(x => x.classIds.includes(c) && x.words.length);
  // 一班的名單，用到才讀
  async function roster(classId, fresh) {
    if (!classId || (loaded.has(classId) && !fresh)) return; const L = await watch(ad.listClassStudents(classId));
    for (let i = accounts.length - 1; i >= 0; i--) if (accounts[i].role === 'student' && accounts[i].classes.includes(classId)) accounts.splice(i, 1);
    for (const s of L) if (!accounts.some(a => a.id === s.id)) accounts.push({ ...s, role: 'student' }); loaded.add(classId);
  }
  const FAIL = { 'auth/invalid-credential': '帳號或密碼不對，請再試一次。', 'auth/wrong-password': '帳號或密碼不對，請再試一次。', 'auth/user-not-found': '帳號或密碼不對，請再試一次。', 'auth/invalid-email': '帳號或密碼不對，請再試一次。', 'auth/too-many-requests': '試太多次了，請等幾分鐘再試。', 'auth/network-request-failed': '現在連不上，請檢查網路再試一次。', unavailable: '現在連不上，請檢查網路再試一次。' };
  const say = e => FAIL[e?.code] || (/[\u3400-\u9fff]/.test(e?.message || '') ? e.message : '現在做不到，請再試一次。');

  // 主管：還沒有班級的學生、全部老師和負責的班（不讀其他學生）
  const noClass = async () => (await io.list(fs.query(io.col('vm_accounts'), fs.where('classes', '==', [])), 'vm_accounts?none').catch(e => rethrow(e, 'roster'))).docs.filter(d => d.data().role === 'student').map(d => ({ id: d.id, name: d.data().name || d.id, classes: [] }));
  const staffList = async () => { const [T, S] = await Promise.all([io.list(io.col('teachers'), 'teachers'), io.list(fs.query(io.col('vm_accounts'), fs.where('role', '==', 'admin')), 'vm_accounts?staff')]), on = Object.fromEntries(S.docs.map(d => [d.id, d.data()]));
    return T.docs.map(d => d.data()).filter(t => t.userId).map(t => ({ id: t.userId, name: on[t.userId]?.name || t.name || t.userId, role: 'teacher', assignedClasses: (on[t.userId]?.assignedClasses || []).slice() })); };
  const notShared = async id => { if ((await ad.getCourses()).find(c => c.id === id)?.shared) throw oops('共用教材只有主管能從「共用教材」那裡改', 'shared'); };
  // 試用版的上課、任務都靠發音，手機自己的語音沒有核對過：每個字都要有錄音才能放（YenYu 12/25：沒有確認過的聲音就不出題）
  const needSound = async X => {
    if (!X.packs?.voice) throw oops('這個教材檔用的還是舊的發音，不能放進試用版。請用新聲音的教材檔。', 'old-voice');
    const bad = []; for (const { book, units } of X.packs.books) { const no = new Set(); for (const u of units) { const k = [u.b, u.u, u.l].join('-'), m = maleKey(k), has = new Set(X.media[k] ? soundsOf(await X.read(k)) : []), man = X.media[m] && new Set(soundsOf(await X.read(m))); const q = new Set(u.q), mq = new Set([...q, ...(u.mq || [])]);
      // 還沒確認的音列在 u.q（男聲是 u.mq）：沒有錄音、也不出題。其他的字一定要有
      for (const [w] of u.w) if (q.has(w) === has.has(w) || (man && mq.has(w) === man.has(w))) no.add(w); } if (no.size) bad.push(`「${[book.series, book.vol].filter(Boolean).join(' ')}」${no.size} 個字（${[...no].slice(0, 3).join('、')}${no.size > 3 ? '…' : ''}）`); }
    if (bad.length) throw oops(`有字還沒有錄音，先不放：${bad.slice(0, 3).join('；')}${bad.length > 3 ? `；另外還有 ${bad.length - 3} 本` : ''}。`, 'no-sound');
  };
  const manage = {
    formal: true, trial: !!trial, canReset: () => ad.canResetStudentPassword(),
    // 只讀這一班，不掃全校
    async listAccounts(classId) {
      const a = actor(); requireClass(a, classId); await roster(classId, true);
      const mine = new Set(isAdmin(a) ? Object.keys(classes) : a.assignedClasses), students = accounts.filter(s => s.role === 'student' && s.classes.includes(classId)).map(s => ({ ...s, otherClasses: s.classes.some(c => !mine.has(c)) }));
      if (!isAdmin(a) || trial) return { students, staff: [] };
      const [none, staff] = await Promise.all([noClass(), staffList()]); return { students: [...students, ...none], staff };
    },
    async listRemoved() { return []; },
    async createStudents({ names, classId, password, force = true }) {
      if (trial) throw oops(TRIAL_MESSAGE, 'trial');
      await roster(classId, true); const r = await ad.createStudents({ names, classId, password, force, expectedRoster: rosterVersion(accounts.filter(a => a.role === 'student'), classId) });
      await roster(classId, true); return Object.assign(r.created, { failed: r.notCreated });
    },
    updateStudent: (id, x) => ad.updateStudent(id, x), updateStaff: (id, x) => ad.updateStaff(id, x),
    async resetPassword(id, password, force = true) { const a = actor(); requireAdmin(a, '重設密碼'); if (trial) throw oops(TRIAL_MESSAGE, 'trial'); const p = await ad.prepareStudentPasswordReset(id), r = await ad.resetStudentPassword({ id, expectedUid: p.expectedUid, password, force }); if (r.status !== 'reset') throw oops(r.status === 'failed' ? '沒有重設成功，原本的密碼還能用。' : '不確定有沒有成功。請先不要再按，試試看新密碼能不能登入。', r.status); return r; },
    /* 教材：自己新增的課程用 VocabMaster 原本的方法；共用教材（shared）只有主管能動 */
    async listCourses() { const a = actor(); own = await watch(Promise.all((await ad.getCourses()).filter(c => shown(c) && canEditCourse(a, c)).sort(bySort).map(withWords))); return own.map(c => ({ ...c, words: c.words.filter(w => w.home === c.id) })); },
    // 收起來的課程：只列名稱，不讀單字
    async hiddenCourses(classId) { const a = actor(); return (await watch(ad.getCourses())).filter(c => !c.shared && !shown(c) && c.classIds.includes(classId) && canEditCourse(a, c)).sort(bySort).map(c => ({ id: c.id, name: c.name || c.id, classIds: c.classIds })); },
    showCourse: (id, on) => watch(notShared(id).then(() => ad.setCourseShown(id, on))),
    createCourse: x => watch(ad.createCourse({ ...x, uni: true })), updateCourse: (id, x) => watch(notShared(id).then(() => ad.updateCourse(id, x))), importWords: (id, rows) => watch(ad.importWords(id, rows)),
    saveWord: (id, w) => watch(ad.saveWord(id, w)), deleteWord: (wid, id) => watch(ad.deleteWord(wid, id)), setCourseClasses: (id, ids) => watch(notShared(id).then(() => ad.setCourseClasses(id, ids))),
    ownCourses: () => own,
    // 這一班已經放了哪些課、哪幾課先收起來（主管）
    async sharedLessons() { const a = actor(); requireAdmin(a, '看共用教材的課'); await loadMaterial(); return packs.map(({ c, json }) => { const p = JSON.parse(json), off = new Set(c.off); return { id: c.id, name: c.name, classIds: c.classIds.slice(), lessons: p.units.map(u => ({ key: lessonKey(u), name: u.title || u.code, words: u.w.length, quiet: (u.q || []).length, on: !off.has(lessonKey(u)) })) }; }); },
    // 收起或打開一課：重新讀一次現在的狀態再改，不會蓋掉別的課
    async setLesson(id, keys, on) { requireAdmin(actor(), '收起或打開一課'); const K = [].concat(keys); const c = (await watch(ad.getCourses())).find(x => x.id === id && x.shared); if (!c) throw oops('沒有這本教材，請重新整理再試', 'no-book'); await watch(ad.setPackOff(id, [...(c.off || []).filter(k => !K.includes(k)), ...(on ? [] : K)])); await loadMaterial(); },
    async sharedBooks() { return (await watch(ad.getCourses())).filter(c => c.shared).sort(bySort).map(c => ({ id: c.id, name: c.name, level: c.gradeLevel, classIds: c.classIds })); },
    setClassBooks: (classId, ids) => watch(ad.setClassPacks(classId, ids)),
    // 主管選的教材檔：先比對給主管看，按了才寫
    // 一本一本放：先圖音、再字表。中途斷線，已經放好的書不受影響，再選一次同一個檔會從沒放好的那一本接著放
    async planBooks(file) {
      const X = await openPackFile(file).catch(e => { throw oops(e.message, 'bad-pack'); }), P0 = await readPacks(X.packs, X.media); if (trial) await needSound(X);
      // 試用版一課一課合併：檔案裡沒有的課照舊
      const was = {}, P = !trial ? P0 : []; if (trial) for (const p of P0) { was[p.id] = (await watch(ad.readPack(p.id)))?.json || null; P.push(await mergePack(p, was[p.id])); }
      const d = await watch(ad.planPacks(P)), todo = [...d.added, ...d.changed];
      const old = {}; for (const p of d.changed) old[p.id] = JSON.parse((trial ? was[p.id] : (await watch(ad.readPack(p.id)))?.json) || '{}').media || {};
      const refs = p => JSON.parse(p.json).media, jobs = todo.map(p => ({ p, up: Object.entries(refs(p)).filter(([k, r]) => k !== 'snd' && old[p.id]?.[k]?.[0] !== r[0]), gone: Object.entries(old[p.id] || {}).filter(([k, r]) => k !== 'snd' && refs(p)[k]?.[0] !== r[0]) }));
      const snd = X.media.snd && todo.length && !Object.values(old).some(m => m.snd?.[0] === X.media.snd[2]) && !d.same.length ? 1 : 0, total = snd + jobs.reduce((n, j) => n + j.up.length, 0), size = (snd ? X.media.snd[1] : 0) + jobs.reduce((n, j) => n + j.up.reduce((s, [k]) => s + X.media[k][1], 0), 0);
      const names = k => todo.flatMap(p => (p.lessons?.[k] || []).map(u => `${p.name} ${u.title || u.code}`)), named = k => { const L = names(k); return L.length <= 30 ? L : todo.filter(p => p.lessons?.[k].length).map(p => `${p.name} ${p.lessons[k].length} 課`); };
      const using = new Set((await watch(ad.getCourses())).filter(c => c.shared && c.classIds.length).map(c => c.id)), closed = trial ? todo.filter(p => using.has(p.id) && p.lessons.added.length).map(p => p.name) : [], quiet = X.packs.books.reduce((n, b) => n + b.units.reduce((m, u) => m + (u.q || []).length, 0), 0);
      // 網路不穩就等一下再試；真的不行才停，再選一次同一個檔會從沒放好的那一本接著放
      const sure = async f => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i > 2 || !['unavailable', 'deadline-exceeded', 'resource-exhausted', 'internal', 'aborted'].includes(e?.code || e?.cause?.code) || e?.reason === 'session-changed' || e?.reason === 'pack-changed') throw e; await new Promise(r => setTimeout(r, 1500 * 2 ** i)); } };
      return { ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.map(p => p.name)])), total, size, ...(trial ? { lessons: { added: named('added'), changed: named('changed'), n: { added: names('added').length, changed: names('changed').length } }, closed, quiet } : {}),
        async save(tell = () => {}) {
          let n = 0; const put = async (id, k) => { await sure(async () => watch(ad.putMedia(id, k, X.media[k][2], await X.read(k)))); tell(++n, total); };
          if (snd) await put('snd', 'snd');
          for (const j of jobs) { const q = j.up.slice(); await Promise.all([0, 1, 2].map(async () => { while (q.length) await put(j.p.id, q.shift()[0]); })); await sure(() => watch(ad.savePacks([j.p])));   // 新的書不開給任何班；已經有班在用的書，新加的課先收著
            for (const [k, r] of j.gone) await sure(() => watch(ad.dropMedia(k, r))); }
        } };
    },
  };
  return {
    ad, io, store, accounts, classes, manage, actor, roster, now, say, prepare, loadMaterial, material, media, inClass, clockOff: () => offset, bare: id => bare.has(id), stopped: () => stopped.slice(), staffList: () => { requireAdmin(actor(), '看全部老師'); return watch(staffList()); }, noClass: () => { requireAdmin(actor(), '看沒有班級的學生'); return watch(noClass()); }, bookCount: () => packs.length + own.length,
    onDenied(f) { onDenied = f; }, watchSession: cb => ad.watchSession(cb),
    async restore() { if (auth.authStateReady) await auth.authStateReady(); const a = await ad.restoreSession(); if (a) await syncClock(true).catch(() => {}); return a ? prepare() : null; },
    // 還登得進去嗎？（密碼被重設、帳號停用、老師被換班之後）
    async recheck() { return ad.restoreSession(); },
    async login(id, pw) { await ad.signInWithPassword(id, pw); await syncClock(true).catch(() => {}); return prepare(); },
    async firstPassword(old, next) { if (trial && !only) throw oops(TRIAL_MESSAGE, 'trial'); await ad.changeOwnPassword(old, next); return prepare(); },
    async changePassword(old, next) {
      const a = actor(), u = auth.currentUser; if (!a || a.role !== 'student' || !u) throw oops('只有學生能在這裡改密碼', 'not-self');
      if (typeof next !== 'string' || next.length < 8 || next.length > 128) throw oops('新密碼要 8 個字以上', 'bad-password'); if (next === old) throw oops('新密碼不能和現在的一樣', 'bad-password');
      await F.reauthenticateWithCredential(u, F.EmailAuthProvider.credential(u.email, old)); await F.updatePassword(u, next);
    },
    async logout() { packs = []; own = []; mediaOf = {}; await cache.clear(); return ad.signOutAsync(); }, isStaff: () => isStaff(actor()),
  };
}
