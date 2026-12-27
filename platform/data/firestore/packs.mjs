// 三站整合的共用教材（字母、自然拼讀、主題單字、國高中課本…）：一本一份 vm_lesson_packs/{書代號}＝{courseId, hash, json}。
//   哪些班能用，記在 vm_bundles/courses.items[書代號]（shared:true、classIds、pack＝內容的指紋），和老師自己新增的課程同一個地方。
//   Firestore 規則：學生、老師只讀得到自己班有開的書；內容和班級都只有主管能改。
//   內容用一段 JSON 文字存：Firestore 不收陣列裡的陣列，一本一次讀完也比較省。
import { AccessError, requireAdmin, courseClasses } from '../../features/access.mjs';
import { courseVersion } from './course-admin.mjs';
import { rethrow } from './base.mjs';

export const PACK_FORMAT = 'bhcs-packs/1', PACK_MAX = 1000000;
const ID = /^[A-Z][A-Za-z0-9]{0,15}$/, LEVELS = ['國小', '國中', '高中'];
const bad = m => new AccessError(m, { code: 'invalid-argument', reason: 'bad-pack' });
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');

// 教材檔 → 一本一筆，格式不對就整批不收
export async function readPacks(file) {
  if (!file || file.format !== PACK_FORMAT || !Array.isArray(file.books) || !file.books.length || file.books.length > 100) throw bad('這不是教材檔，或格式不對');
  const out = [], seen = new Set();
  for (const [i, x] of file.books.entries()) {
    const b = x?.book, name = b && [b.series, b.vol].filter(Boolean).join(' ');
    if (!b || !ID.test(b.id || '') || seen.has(b.id) || !name || name.length > 60 || !LEVELS.includes(b.level)) throw bad(`第 ${i + 1} 本的資料不對`);
    if (!Array.isArray(x.units) || !x.units.length || x.units.some(u => u?.b !== b.id || !Array.isArray(u.w) || !Array.isArray(u.texts))) throw bad(`「${name}」的課不完整`);
    if ((x.views || []).some(v => v.b !== b.id)) throw bad(`「${name}」的資料不對`);
    seen.add(b.id); const json = JSON.stringify({ book: b, units: x.units, views: x.views || [], syl: x.syl || {}, snd: file.snd ? 1 : 0, credit: String(file.credit || '') });
    if (new TextEncoder().encode(json).length > PACK_MAX) throw bad(`「${name}」太大，放不進資料庫`);
    out.push({ id: b.id, name, level: b.level, order: i - 1000, json, hash: await sha(json) });
  }
  return out;
}

export function packMethods(c) {
  const { io, now } = c, CR = () => io.ref('vm_bundles', 'courses'), IX = () => io.ref('vm_bundles', '_index');
  const fresh = () => { c.cache.idx = null; c.cache.courses = null; };
  const state = async t => { const [cs, ix] = [await t.get(CR()), await t.get(IX())], cd = cs.exists() ? cs.data() : {}; return { items: cd.items || {}, ver: courseVersion(now, cd, ix.exists() ? ix.data() : {}) }; };
  const diff = (items, packs) => {
    const clash = packs.find(p => items[p.id] && !items[p.id].shared); if (clash) throw bad(`代號 ${clash.id} 已經是別的課程`);
    return { added: packs.filter(p => !items[p.id]), changed: packs.filter(p => items[p.id] && items[p.id].pack !== p.hash), same: packs.filter(p => items[p.id]?.pack === p.hash) };
  };
  const admin = what => { const a = c.actor; requireAdmin(a, what); return a; };
  return {
    async readPack(id) { const s = await io.get(io.ref('vm_lesson_packs', id)).catch(e => rethrow(e, 'lesson pack')); return s.exists() ? s.data() : null; },
    // 只比對，不寫入
    async planPacks(packs) { admin('更新共用教材'); fresh(); const s = await io.get(CR()).catch(e => rethrow(e, 'course list')); return diff(s.exists() ? s.data().items || {} : {}, packs); },
    // 新的書先不開給任何班；換內容時，已經開的班不變
    async savePacks(packs) {
      const a = admin('更新共用教材');
      const r = await io.tx(async t => {
        const { items, ver } = await state(t), d = diff(items, packs), put = [...d.added, ...d.changed]; if (!put.length) return d;
        for (const p of put) t.set(io.ref('vm_lesson_packs', p.id), { courseId: p.id, hash: p.hash, json: p.json, updatedBy: 'admin', updatedAt: c.fs.serverTimestamp() });
        t.set(CR(), { ver, items: Object.fromEntries(put.map(p => [p.id, { name: p.name, shared: true, pack: p.hash, gradeLevel: p.level, sortOrder: p.order, ...(items[p.id] ? {} : { classIds: [], units: [], createdAt: now() }) }])) }, { merge: true });
        t.set(IX(), { c: ver }, { merge: true }); if (c.actor !== a) throw new AccessError('帳號已切換', { code: 'aborted', reason: 'session-changed' }); return d;
      }).catch(e => rethrow(e, 'lesson packs'));
      fresh(); return r;
    },
    // 這一班用哪幾本共用教材（別班不動）
    async setClassPacks(classId, ids) {
      const a = admin('指定共用教材'), want = new Set(ids);
      const r = await io.tx(async t => {
        const cls = await t.get(io.ref('vm_classes', classId)); if (!cls.exists()) throw bad('沒有這個班級');
        const { items, ver } = await state(t); if ([...want].some(id => !items[id]?.shared)) throw bad('沒有這本教材，請重新整理再試');
        const put = Object.entries(items).filter(([id, x]) => x.shared && courseClasses(x).includes(classId) !== want.has(id));
        if (put.length) { t.set(CR(), { ver, items: Object.fromEntries(put.map(([id, x]) => [id, { classIds: want.has(id) ? [...courseClasses(x), classId] : courseClasses(x).filter(k => k !== classId) }])) }, { merge: true }); t.set(IX(), { c: ver }, { merge: true }); }
        if (c.actor !== a) throw new AccessError('帳號已切換', { code: 'aborted', reason: 'session-changed' }); return put.length;
      }).catch(e => rethrow(e, 'class packs'));
      fresh(); return r;
    },
  };
}

// 讀過的教材先放在這台裝置（IndexedDB），內容沒變就不再讀資料庫，省免費方案的用量。跟著帳號分開；登出就清掉
export function packCache(idb = globalThis.indexedDB) {
  if (!idb) return { get: async () => null, set: async () => {}, clear: async () => {} };
  const run = (mode, f) => new Promise((ok, no) => { const o = idb.open('bhcs-unified-packs', 1); o.onupgradeneeded = () => o.result.createObjectStore('p'); o.onerror = () => no(o.error); o.onblocked = () => no(Error('blocked')); o.onsuccess = () => { const db = o.result, t = db.transaction('p', mode), r = f(t.objectStore('p')); t.oncomplete = () => { db.close(); ok(r && r.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; }; });
  return { get: k => run('readonly', s => s.get(k)).catch(() => null), set: (k, v) => run('readwrite', s => s.put(v, k)).catch(() => {}), clear: () => run('readwrite', s => s.clear()).catch(() => {}) };
}
