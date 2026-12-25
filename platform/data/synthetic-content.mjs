import {grammarSetFields,grammarRevision,checkGrammarVersion,grammarImportPlan,grammarError,newGrammarId,GRAMMAR_MAX} from '../features/grammar-authoring.mjs';
// 合成資料層 P2：帳號管理、課程編輯、文法題庫、報表（老師端、主管端）。
// 合成資料的種子（synthetic-seed.mjs、synthetic-grammar.mjs）不動，老師、主管改過的東西蓋在上面，存在這台瀏覽器：
//   帳號 synthetic.accounts：{students:{id:{name,classes}}, staff:{id:{name,assignedClasses}}, next:{s,t}}
//   課程與單字 synthetic.content：{courses:{id:{name?,units?}|新課程}, words:{id:單字|null（刪掉）}}
//   文法題庫 synthetic.grammar：{sets:{id:題組|null}, questions:{id:題目|null}}
// 每個方法先用 features/access.mjs 檢查現在登入的人，不行就丟 AccessError。寫不進去一律丟錯（code＝unavailable），畫面要說。
// 正式版：帳號走 Firebase Auth（建立帳號、密碼都在 Auth，這裡沒有密碼欄位）＋ vm_accounts；課程 vm_courses、vm_words；文法 vm_grammar_sets／vm_grammar_questions。
//   真正的權限要由 Firestore 規則保證（bhcs-system 另開 PR），不是這裡，也不是畫面。
import { rosterVersion } from '../features/roster-review.mjs';
import { meaningConflicts } from '../features/file-review.mjs';
import { authoredWord, wordEditVersion } from '../features/word-authoring.mjs';
import { cleanCourseMeta, removeClearedMeta, courseMetaVersion } from '../features/course-meta.mjs';
import { wordMetaProblems } from '../features/contract/answers.mjs';
import { ACCOUNTS, CLASSES, COURSES, WORDS, STAFF } from './synthetic-seed.mjs';
import { GRAMMAR_SETS, GRAMMAR_QUESTIONS } from './synthetic-grammar.mjs';
import { readJSON, writeJSON, PREFIX } from './store.mjs';
import { AccessError, isStaff, isAdmin, requireAdmin, requireStaff, requireClass, studentClassChange, newCourseClasses, requireEditCourse, canReadClass } from '../features/access.mjs';

const clone = v => JSON.parse(JSON.stringify(v));
export const accountsKey = () => `${PREFIX}.synthetic.accounts`;
export const contentKey = () => `${PREFIX}.synthetic.content`;
export const grammarKey = () => `${PREFIX}.synthetic.grammar`;
const failed = () => Object.assign(new Error('synthetic storage write failed'), { code: 'unavailable' });
const bad = (msg, reason = 'invalid') => new AccessError(msg, { code: 'invalid-argument', reason });
const NAME_MAX = 40;
const cleanName = (v, what = '名稱') => { const s = String(v ?? '').trim(); if (!s) throw bad(what + '不能是空的', 'empty'); if (s.length > NAME_MAX) throw bad(`${what}最多 ${NAME_MAX} 個字`, 'too-long'); return s; };
const rand = () => Math.random().toString(36).slice(2, 10);

export function createContent({ storage, now, getActor, seedWords = WORDS, seedAccounts = ACCOUNTS, seedStaff = STAFF, seedClasses = CLASSES }) {
  const read = (k, d) => readJSON(storage, k, d);
  const put = (k, v) => { if (!writeJSON(storage, k, v)) throw failed(); };
  const allClassIds = Object.keys(seedClasses);

  // ── 帳號 ──
  const acc = () => read(accountsKey(), { students: {}, staff: {}, next: {} });
  const accounts = () => {
    const a = acc(), base = seedAccounts.map(x => ({ ...clone(x), ...(a.students[x.id] || {}) }));
    const added = Object.entries(a.students).filter(([id]) => !seedAccounts.some(x => x.id === id)).map(([id, v]) => ({ id, ...clone(v) }));
    return [...base, ...added];
  };
  const staffList = () => {
    const a = acc(), base = seedStaff.map(x => ({ ...clone(x), ...(a.staff[x.id] || {}) }));
    const added = Object.entries(a.staff).filter(([id]) => !seedStaff.some(x => x.id === id)).map(([id, v]) => ({ id, role: 'teacher', ...clone(v) }));
    return [...base, ...added];
  };
  const account = id => accounts().find(x => x.id === id) || null;
  const nextId = (a, kind) => {
    const used = new Set([...accounts(), ...staffList()].map(x => x.id)), prefix = kind === 's' ? 'demo-s' : 'demo-t';
    let n = a.next[kind] || (kind === 's' ? seedAccounts.length + 1 : 3);
    while (used.has(prefix + n)) n++;
    a.next[kind] = n + 1;
    return prefix + n;
  };

  // ── 課程、單字 ──
  const content = () => read(contentKey(), { courses: {}, words: {} });
  const mergeCourses = list => {
    const c = content(), base = list.map(x => (c.courses[x.id] ? { ...x, ...clone(c.courses[x.id]), id: x.id, classIds: x.classIds } : x));
    const added = Object.values(c.courses).filter(x => x && x.created && !list.some(y => y.id === x.id)).map(clone);
    return [...base, ...added].map(removeClearedMeta);
  };
  const words = () => {
    const c = content(), base = seedWords.filter(w => c.words[w.id] !== null).map(w => (c.words[w.id] ? { ...clone(w), ...clone(c.words[w.id]) } : w));
    return [...base, ...Object.entries(c.words).filter(([id, w]) => w && !seedWords.some(x => x.id === id)).map(([, w]) => clone(w))];
  };

  // ── 文法 ──
  const gram = () => read(grammarKey(), { sets: {}, questions: {} });
  const gSets = () => { const g = gram(); return [...GRAMMAR_SETS.filter(s=>g.sets[s.id]!==null).map(s=>({...s,...(g.sets[s.id]||{})})), ...Object.entries(g.sets).filter(([id,v])=>v&&!GRAMMAR_SETS.some(s=>s.id===id)).map(([,v])=>v)].map(clone).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)); };
  const gQuestions = () => { const g = gram(), sets = new Set(gSets().map(s => s.id)); return [...GRAMMAR_QUESTIONS.filter(q => g.questions[q.id] !== null), ...Object.values(g.questions).filter(Boolean)].filter(q => sets.has(q.setId)).map(clone); };
  const grammarSet=id=>{const s=gSets().find(x=>x.id===id);return s?{...s,questions:gQuestions().filter(q=>q.setId===id)}:null;};
  const nextGrammar=(g,s,count)=>{const {questions,...rest}=s;g.sets[s.id]={...rest,count,grammarRevision:grammarRevision(s)+1};};


  return {
    accounts, staffList, account, mergeCourses, words, grammarSets: gSets, grammarQuestions: gQuestions,
    methods(courses) {
      const actor = () => getActor();
      return {
        // ── 帳號管理：主管看全部（學生、老師）；老師只看自己負責班的學生 ──
        async listManagedAccounts() {
          const a = actor(); requireStaff(a);
          const mine = new Set(isAdmin(a) ? allClassIds : a.assignedClasses || []);
          const students = accounts().filter(s => isAdmin(a) || s.classes.some(c => mine.has(c))).map(s => ({ id: s.id, name: s.name, classes: s.classes.slice(), ...(isAdmin(a) ? {} : { otherClasses: s.classes.filter(c => !mine.has(c)).length, classes: s.classes.filter(c => mine.has(c)) }) }));
          return { students, staff: isAdmin(a) ? staffList().map(clone) : [] };
        },
        // 新增學生：一位或多位（貼姓名），放進一個班；學號照順序編。沒有密碼（正式版由 Firebase Auth 建立，密碼只在 Auth）
        async createStudents({ names, classId, expectedRoster }) {
          const a = actor(); requireStaff(a);
          const list = (Array.isArray(names) ? names : []).map(n => cleanName(n, '姓名'));
          if (!list.length) throw bad('請輸入至少一個姓名', 'empty');
          if (list.length > 50) throw bad('一次最多 50 位', 'too-many');
          const classes = studentClassChange(a, [], [classId], allClassIds, { isNew: true });
          if(expectedRoster!==undefined&&expectedRoster!==rosterVersion(accounts(),classId))throw new AccessError('班級名單已變更，請關閉預覽並重新整理名單',{code:'aborted',reason:'stale-roster'});
          const s = acc(), made = list.map(name => { const id = nextId(s, 's'); s.students[id] = { name, classes: classes.slice() }; return { id, name, classes: classes.slice() }; });
          put(accountsKey(), s);
          return made;
        },
        // 改學生：姓名只有主管能改（照 editAccountName 在帳號頁）；班級照 studentClassChange。學習紀錄、積分一律不動
        async updateStudent(id, { name, classes, ownClasses, expectedClasses, expectedName } = {}) {
          const a = actor(), cur = account(id);
          if (!cur) throw new AccessError('沒有這個學生', { code: 'not-found', reason: 'no-account' });
          const s = acc(), next = { name: cur.name, classes: cur.classes.slice() };
          requireStaff(a);
          const mine=new Set(a.assignedClasses||[]), visible=isAdmin(a)?cur.classes:cur.classes.filter(c=>mine.has(c));
          if(!isAdmin(a)&&!visible.length)throw new AccessError('這個學生不在你負責的班',{reason:'other-class'});
          if((expectedClasses!==undefined&&JSON.stringify([...expectedClasses].sort())!==JSON.stringify([...visible].sort()))||(expectedName!==undefined&&expectedName!==cur.name))throw new AccessError('班級名單已變更，請重新整理',{code:'aborted',reason:'stale-roster'});
          if(ownClasses!==undefined){if(isAdmin(a)||classes!==undefined||!Array.isArray(ownClasses)||ownClasses.some(c=>!mine.has(c)))throw new AccessError('只能改自己負責的班',{reason:'other-class'});classes=[...cur.classes.filter(c=>!mine.has(c)),...ownClasses];}
          if (name !== undefined) { requireAdmin(a, '改姓名'); next.name = cleanName(name, '姓名'); }
          if (classes !== undefined) next.classes = studentClassChange(a, cur.classes, classes, allClassIds);
          s.students[id] = next; put(accountsKey(), s);
          return { id, ...clone(next) };
        },
        async createStaff({ name, assignedClasses = [] }) {
          const a = actor(); requireAdmin(a, '新增老師帳號');
          const ids = [...new Set(assignedClasses)];
          if (ids.some(c => !allClassIds.includes(c))) throw bad('有不存在的班級', 'unknown-class');
          const s = acc(), id = nextId(s, 't');
          s.staff[id] = { name: cleanName(name), role: 'teacher', assignedClasses: ids }; put(accountsKey(), s);
          return { id, ...clone(s.staff[id]) };
        },
        async updateStaff(id, { name, assignedClasses, expectedClasses, expectedName } = {}) {
          const a = actor(); requireAdmin(a, '改老師帳號');
          const cur = staffList().find(x => x.id === id);
          if (!cur) throw new AccessError('沒有這個老師帳號', { code: 'not-found', reason: 'no-account' });
          if (cur.isSuper) throw new AccessError('主管帳號不能在這裡改', { reason: 'admin-account' });
          if((expectedClasses!==undefined&&JSON.stringify([...expectedClasses].sort())!==JSON.stringify([...(cur.assignedClasses||[])].sort()))||(expectedName!==undefined&&expectedName!==cur.name))throw new AccessError('教師資料已變更，請重新整理',{code:'aborted',reason:'stale-roster'});
          const s = acc(), next = { name: cur.name, role: 'teacher', assignedClasses: (cur.assignedClasses || []).slice() };
          if (name !== undefined) next.name = cleanName(name);
          if (assignedClasses !== undefined) { const ids = [...new Set(assignedClasses)]; if (ids.some(c => !allClassIds.includes(c))) throw bad('有不存在的班級', 'unknown-class'); next.assignedClasses = ids; }
          s.staff[id] = next; put(accountsKey(), s);
          return { id, ...clone(next) };
        },

        // ── 課程編輯（照 addCourse、editCourseName、editWord、deleteWord、importWords）──
        async createCourse({ name, classId }) {
          const a = actor(), classIds = newCourseClasses(a, classId), c = content();
          const id = 'c-' + rand(), course = { id, name: cleanName(name, '課程名稱'), classIds, sortOrder: 50, units: [], created: true, createdAt: now() };
          c.courses[id] = course; put(contentKey(), c);
          // 新課程的分派也要讓 courses() 看得到（分派蓋在 courseClasses 上，新課程本身就帶 classIds）
          return clone(course);
        },
        // meta（platform-12 資料契約）：{edition, volume, gradeLevel}（features/contract/answers.mjs courseMetaProblems）
        async updateCourse(id, { name, addUnit, meta, expectedMeta } = {}) {
          const a = actor(), course = courses().find(x => x.id === id);
          requireEditCourse(a, course);
          const c = content(), cur = c.courses[id] || {}, next = { ...cur };
          if (name !== undefined) next.name = cleanName(name, '課程名稱');
          if (addUnit !== undefined) { const units = (cur.units || course.units || []).slice(); units.push({ id: 'u-' + rand(), name: cleanName(addUnit, '單元名稱') }); next.units = units; }
          if (meta !== undefined) {
            if(expectedMeta!==undefined&&expectedMeta!==courseMetaVersion(course))throw new AccessError('教材資料已更新，請關閉並重新讀取',{code:'aborted',reason:'stale-meta'});
            const {next:clean,errors}=cleanCourseMeta(meta);if(errors.length)throw bad(errors[0],'bad-meta'); Object.assign(next,clean);
          }
          c.courses[id] = next; put(contentKey(), c);
          return clone(removeClearedMeta({ ...course, ...next }));
        },
        // 新增或修改一個字（en、zh 必填，照 saveEditWord）
        async saveWord(courseId, w, expectedVersion) {
          const a = actor(), course = courses().find(x => x.id === courseId);
          requireEditCourse(a, course);
          if (w?.accept !== undefined) {
            const { errors } = authoredWord(w, course.units || []);
            if (errors.length) throw bad(errors[0], 'bad-word');
          }
          const en = String(w?.en ?? '').trim(), zh = String(w?.zh ?? '').trim();
          if (!en || !zh) throw bad('英文和中文為必填', 'empty');
          if (en.length > 60 || zh.length > 60) throw bad('英文、中文最多 60 個字', 'too-long');
          const c = content(), all = words();
          const old = w.id ? all.find(x => x.id === w.id) : null;
          if(expectedVersion!==undefined&&(!old||wordEditVersion(old)!==expectedVersion))throw new AccessError('單字已變更，請關閉並重新讀取',{code:'aborted',reason:'stale-word'});
          if (w.id && (!old || old.cid !== courseId)) throw new AccessError('這個字不在這門課程', { code: 'not-found', reason: 'no-word' });
          if (w.unit && !(course.units || []).some(u => u.id === w.unit)) throw bad('沒有這個單元', 'no-unit');
          const id = old ? old.id : 'w-' + courseId + '-' + rand();
          const word = { ...(old || {}), id, cid: courseId, en, zh, pos: String(w.pos || '').trim(), ...(w.ex ? { ex: String(w.ex).trim() } : {}), ...(w.phonetic ? { phonetic: String(w.phonetic).trim() } : {}), ...(w.unit ? { unit: w.unit } : {}) };
          if (!w.ex) delete word.ex; if (!w.phonetic) delete word.phonetic; if (!w.unit) delete word.unit;
          // platform-12 資料契約：老師設定的可接受答案、易混淆字（給了才改）
          for (const k of ['accept', 'confusables']) if (w[k] !== undefined) word[k] = clone(w[k]);
          { const p = wordMetaProblems(word, { known: new Set(all.map(x => x.id)) }); if (p.length) throw bad(p[0], 'bad-word'); }
          c.words[id] = word; put(contentKey(), c);
          return clone(word);
        },
        // 刪掉一個字：只是這門課程不再有這個字；學生的學習紀錄（排程、答題統計、積分）不動
        async deleteWord(id,home,expectedVersion) {
          const a = actor(), w = words().find(x => x.id === id);
          if(expectedVersion!==undefined&&(!w||wordEditVersion(w)!==expectedVersion))throw new AccessError('單字已變更，請關閉並重新讀取',{code:'aborted',reason:'stale-word'});
          if (!w||home&&w.cid!==home) throw new AccessError('沒有這個字', { code: 'not-found', reason: 'no-word' });
          requireEditCourse(a, courses().find(x => x.id === w.cid));
          const c = content(); c.words[id] = null; put(contentKey(), c);
          return true;
        },
        // 貼上匯入：同一門課程已有同樣英文的字會略過、不覆蓋（照 saveVocabularyImport）
        async importWords(courseId, rows) {
          const a = actor(), course = courses().find(x => x.id === courseId);
          requireEditCourse(a, course);
          if (!Array.isArray(rows) || !rows.length) throw bad('沒有可匯入的資料', 'empty');
          if (rows.length > 300) throw bad('一次最多 300 個字', 'too-many');
          // Validate the entire reviewed batch before any write; don't silently truncate.
          rows.forEach(r => {
            if (r.accept !== undefined) {
              const { errors } = authoredWord(r, course.units || []);
              if (errors.length) throw bad(errors[0], 'bad-word');
            }
          });

          const existing = words().filter(w => w.cid === courseId);
          if (rows.some(r=>r.accept!==undefined)) {
            const conflicts=meaningConflicts(rows,existing);
            if(conflicts.size)throw bad(conflicts.values().next().value,'meaning-conflict');
          }
          const c = content(), have = new Set(existing.map(w => w.en.trim().toLowerCase()));
          const added = [];
          let duplicates = 0;
          rows.forEach(r => {
            const en = String(r.en || '').trim(), zh = String(r.zh || '').trim();
            if (!en || !zh) return;
            if (have.has(en.toLowerCase())) { duplicates++; return; }
            have.add(en.toLowerCase());
            const id = 'w-' + courseId + '-' + rand();
            c.words[id] = { id, cid: courseId, en: en.slice(0, 60), zh: zh.slice(0, 60), pos: String(r.pos || '').trim(), ...(r.ex ? { ex: String(r.ex).trim() } : {}), ...(r.phonetic ? { phonetic: String(r.phonetic).trim() } : {}), ...(r.unit ? { unit: r.unit } : {}), ...(r.accept !== undefined ? { accept: clone(r.accept) } : {}) };
            added.push(id);
          });
          put(contentKey(), c);
          return { added, duplicates };
        },

        // ── 文法題庫：學生讀（只列有題目的題組）；老師、主管新增題組、匯入題目、刪題目、刪題組（照 renderAdminGrammar 一帶）──
        async getGrammarSets() {
          if (!actor()) throw new AccessError('還沒登入', { code: 'unauthenticated', reason: 'signed-out' });
          const qs = gQuestions();
          return gSets().map(s => ({ ...s, questions: qs.filter(q => q.setId === s.id).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)) }));
        },
        async createGrammarSet(input) {
          requireStaff(actor());
          const g=gram(),id=newGrammarId('gs'),data={id,...grammarSetFields(input),createdAt:now(),count:0,grammarRevision:0};
          g.sets[id]=data;put(grammarKey(),g);return clone({...data,questions:[]});
        },
        async importGrammarQuestions(setId,parsed,expectedVersion) {
          requireStaff(actor());
          const s=grammarSet(setId);checkGrammarVersion(s,expectedVersion);
          const {added,duplicates}=grammarImportPlan(s.questions,parsed);
          if(!added.length)return {added:0,duplicates};
          const g=gram(),t=now();added.forEach((q,k)=>{const id=newGrammarId('gq');g.questions[id]={...q,id,setId,createdAt:t+k};});
          nextGrammar(g,s,s.questions.length+added.length);put(grammarKey(),g);return {added:added.length,duplicates};
        },
        async deleteGrammarQuestion(id,opts={}) {
          requireStaff(actor());
          const q=gQuestions().find(x=>x.id===id);if(!q)throw grammarError('沒有這一題','no-question');
          const s=grammarSet(q.setId);if(opts.setId&&opts.setId!==s.id)throw grammarError('題目不在選取題組');
          checkGrammarVersion(s,opts.expectedVersion);if(s.questions.length>GRAMMAR_MAX)throw grammarError('題組超過 300 題');
          const g=gram();g.questions[id]=null;nextGrammar(g,s,s.questions.length-1);put(grammarKey(),g);return true;
        },
        async deleteGrammarSet(id,expectedVersion) {
          requireStaff(actor());
          const s=grammarSet(id);checkGrammarVersion(s,expectedVersion);if(s.questions.length>GRAMMAR_MAX)throw grammarError('題組超過 300 題');
          const g=gram();g.sets[id]=null;s.questions.forEach(q=>{g.questions[q.id]=null;});put(grammarKey(),g);return true;
        },
      };
    },
    // 報表用：老師、主管能不能看這個學生在這一班（學生要在這班，老師要負責這班）
    requireStudentInClass(uid, classId) {
      const a = getActor();
      requireClass(a, classId);
      const s = account(uid);
      if (!s || !s.classes.includes(classId)) throw new AccessError('這個學生不在這班', { reason: 'other-class' });
      return s;
    },
    canReadClass: classId => canReadClass(getActor(), classId),
    isStaff: () => isStaff(getActor()),
  };
}
