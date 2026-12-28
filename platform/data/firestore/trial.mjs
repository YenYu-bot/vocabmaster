// 試用版的防線：連正式專案、可以存，但只存得進「主管有排新教材的班」在新平台的資料（主管可以替任何一班排教材）。
//   舊版 VocabMaster 的課程、單字、點數、學生名單、老師帳號、開關，都在送出前擋下來；真正的權限仍然由 Firestore 規則把關。
//   用白名單：沒列在這裡的寫法、集合一律不能用。
import { AccessError } from '../../features/access.mjs';
import { READ, fence, serverReads, stopper } from './readonly.mjs';

const lessonsOf = (book, off) => Array.isArray(off) && off.every(l => typeof l === 'string' && l.startsWith(book + '-'));
export const TRIAL_MESSAGE = '試用版不能改這個，請到原本的 VocabMaster 改。';
// 新平台自己的集合。文件上有 classId 的，一定要是可以用的班
export const TRIAL_COLS = ['vm_tasks', 'vm_task_runs', 'vm_task_progress', 'vm_word_skills', 'vm_practice_attempts', 'vm_reward_settings', 'vm_reward_ledger', 'vm_reward_totals', 'vm_quiz_tickets', 'vm_class_rank', 'vm_grammar_packs', 'vm_grammar_plans', 'vm_grammar_runs', 'vm_lesson_packs', 'vm_lesson_media', 'vm_exams'];
const only = (o, keys) => !!o && typeof o === 'object' && Object.keys(o).every(k => keys.includes(k)), BOOK = /^[A-Z][A-Za-z0-9]{0,15}$/;
const here = (ids, ok) => Array.isArray(ids) && ids.every(c => ok.has(c));

// 這一筆能不能寫。kind：set／merge／update／delete；old：同一次交易裡先讀到的內容；classes：這個人可以用的班
export function trialAllows({ kind, path, data, old, classes }) {
  const mine = new Set(classes || []);
  const [col, id, ...more] = String(path).split('/'); if (!mine.size || !id || more.length) return false;
  if (col === 'vm_accounts') return kind === 'update' && Object.keys(data).join() === 'mustChangePassword' && data.mustChangePassword === false;   // 第一次登入換好密碼
  if (col === 'vm_bundles') {
    if (kind !== 'merge') return false; if (id === '_index') return only(data, ['c']) && 'c' in data;
    // 課程清單：只能新增或更新共用教材、只能開給可以用的班；老師自己的課程（代號不是大寫開頭）碰不到
    return id === 'courses' && only(data, ['ver', 'items']) && Object.entries(data.items || {}).every(([k, x]) => BOOK.test(k) && (!old || !old.items?.[k] || old.items[k].shared === true)
      && (x?.shared === true ? only(x, ['name', 'shared', 'pack', 'gradeLevel', 'sortOrder', 'classIds', 'units', 'createdAt', 'off']) && (!('classIds' in x) || !x.classIds.length) && (!('off' in x) || lessonsOf(k, x.off))
        : 'off' in (x || {}) ? only(x, ['off']) && old?.items?.[k]?.shared === true && lessonsOf(k, x.off)   // 收起一課
        : only(x, ['classIds']) && here(x.classIds, mine)));
  }
  if (col === 'vm_exams') return kind === 'set' && !old && mine.has(data.classId);   // 考試紀錄只能新增
  if (!TRIAL_COLS.includes(col)) return false;
  for (const d of [data, old]) if (d) { if ('classId' in d && !mine.has(d.classId)) return false; if (Array.isArray(d.classIds) && !here(d.classIds, mine)) return false; }
  return true;
}

export function trialSdk(sdk, classesOf, blocked = () => {}, wait = 800) {
  const F = sdk.firestore, stop = stopper(blocked, TRIAL_MESSAGE, 'trial'), read = serverReads(F, wait);
  const pass = (kind, ref, data, old) => { if (!trialAllows({ kind, path: ref.path, data, old, classes: classesOf() })) stop(`${kind} ${ref.path}`)(); };
  const write = {
    setDoc: async (r, d, o) => { pass(o?.merge ? 'merge' : 'set', r, d); return o ? F.setDoc(r, d, o) : F.setDoc(r, d); },
    runTransaction: (db, fn, ...o) => F.runTransaction(db, t => { const seen = new Map(), was = r => seen.get(r.path); return fn({
      async get(r) { const s = await t.get(r); seen.set(r.path, s.exists() ? s.data() : null); return s; },
      set(r, d, x) { pass(x?.merge ? 'merge' : 'set', r, d, was(r)); x ? t.set(r, d, x) : t.set(r, d); }, update(r, d) { pass('update', r, d, was(r)); t.update(r, d); }, delete(r) { pass('delete', r, null, was(r)); t.delete(r); },
    }); }, ...o),
    serverTimestamp: F.serverTimestamp, deleteField: F.deleteField, increment: F.increment, Bytes: F.Bytes,
  }, auth = [...READ.auth, 'reauthenticateWithCredential', 'updatePassword', 'EmailAuthProvider'];
  return { firestore: fence({ ...read, ...write }, [...READ.firestore, ...Object.keys(write)], stop), auth: fence({ ...Object.fromEntries(auth.map(k => [k, sdk.auth[k]])), updatePassword: async (...a) => { if (!classesOf()?.length) stop('updatePassword')(); return sdk.auth.updatePassword(...a); } }, auth, stop) };
}
