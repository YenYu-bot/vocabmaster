// 合成資料層：資料只存在這個瀏覽器的 localStorage，不連網路、不碰 Firebase。
// 每個帳號的學習紀錄分開存（key 帶帳號 ID），寫入次數另外記一份，給測試檢查「只在背完、完成時寫」。
import { ACCOUNTS, CLASSES, CLASS_SETTINGS, COURSES, WORDS, seedUser } from './synthetic-seed.mjs';
import { readJSON, writeJSON, userDocKey, writeLogKey, keysWithPrefix, removeKey, PREFIX } from './store.mjs';

const clone = v => JSON.parse(JSON.stringify(v));

export function createSyntheticAdapter({ storage, today }) {
  if (!storage) throw new Error('synthetic adapter needs storage');
  const account = uid => ACCOUNTS.find(a => a.id === uid) || null;
  const loadUser = uid => {
    if (!account(uid)) throw new Error('no such account: ' + uid);
    let u = readJSON(storage, userDocKey(uid));
    if (!u) { u = seedUser(uid, today()); writeJSON(storage, userDocKey(uid), u); }
    return u;
  };
  return {
    kind: 'synthetic',
    async listAccounts() { return clone(ACCOUNTS); },
    async getAccount(uid) { const a = account(uid); return a ? clone(a) : null; },
    async getClasses(ids) { return ids.map(i => CLASSES[i]).filter(Boolean).map(clone); },
    async getClassSettings(classId) { return clone(CLASS_SETTINGS[classId] || {}); },
    async getCourses() { return clone(COURSES); },
    async getWords(courseIds) { const s = new Set(courseIds); return clone(WORDS.filter(w => s.has(w.cid))); },
    async getUser(uid) { return clone(loadUser(uid)); },
    async updateUser(uid, patch) {
      const u = loadUser(uid);
      Object.assign(u, clone(patch));
      writeJSON(storage, userDocKey(uid), u);
      const log = readJSON(storage, writeLogKey(uid), []);
      log.push({ at: Date.now(), fields: Object.keys(patch).sort() });
      writeJSON(storage, writeLogKey(uid), log.slice(-50));
    },
    // 合成資料才有：寫入紀錄、重設
    writeLog(uid) { return readJSON(storage, writeLogKey(uid), []); },
    resetAll() { keysWithPrefix(storage, PREFIX + '.').forEach(k => removeKey(storage, k)); },
  };
}
