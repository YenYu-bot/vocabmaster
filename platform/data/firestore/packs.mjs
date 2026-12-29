// 三站整合的共用教材（字母、自然拼讀、主題單字、國高中課本…）：一本一份 vm_lesson_packs/{書代號}＝{courseId, hash, json}。
//   哪些班能用，記在 vm_bundles/courses.items[書代號]（shared:true、classIds、pack＝內容的指紋），和老師自己新增的課程同一個地方。
//   Firestore 規則：學生、老師只讀得到自己班有開的書；內容和班級都只有主管能改。
//   圖片和錄音：一課一份 vm_lesson_media/{課}_{指紋}_{第幾段}，太大就切段；讀取權限和那本書一樣。
//   男聲：同一課的第二份錄音，教材檔裡叫「課-m」，存的位置一樣是 {課}_{指紋}_{第幾段}（指紋不同），所以規則不用改。
//   內容用一段 JSON 文字存：Firestore 不收陣列裡的陣列，一本一次讀完也比較省。
import { AccessError, requireAdmin, courseClasses } from '../../features/access.mjs';
import { courseVersion } from './course-admin.mjs';
import { rethrow } from './base.mjs';
import { sha, join, soundsOf } from './media.mjs';

export const PACK_FORMAT = 'bhcs-packs/1', PACK_MAX = 1000000, PART = 900000;
const ID = /^[A-Z][A-Za-z0-9]{0,15}$/, LEVELS = ['國小', '國中', '高中'];
export const maleKey = k => k + '-m';
const place = (k, hash, i) => `${k.replace(/-m$/, '')}_${hash}_${i}`, withMale = ks => ks.flatMap(k => [k, maleKey(k)]);
const bad = m => new AccessError(m, { code: 'invalid-argument', reason: 'bad-pack' });

// 教材檔 → 一本一筆，格式不對就整批不收
// media：{課:[位置,長度,指紋]}（教材包檔案的標頭）；沒有圖音的課就不列
export async function readPacks(file, media = {}) {
  if (!file || file.format !== PACK_FORMAT || !Array.isArray(file.books) || !file.books.length || file.books.length > 100) throw bad('這不是教材檔，或格式不對');
  const out = [], seen = new Set(), ref = k => (media[k] ? [media[k][2], Math.ceil(media[k][1] / PART)] : null);
  for (const [i, x] of file.books.entries()) {
    const b = x?.book, name = b && [b.series, b.vol].filter(Boolean).join(' ');
    if (!b || !ID.test(b.id || '') || seen.has(b.id) || !name || name.length > 60 || !LEVELS.includes(b.level)) throw bad(`第 ${i + 1} 本的資料不對`);
    if (!Array.isArray(x.units) || !x.units.length || x.units.some(u => u?.b !== b.id || !Array.isArray(u.w) || !Array.isArray(u.texts))) throw bad(`「${name}」的課不完整`);
    if ((x.views || []).some(v => v.b !== b.id)) throw bad(`「${name}」的資料不對`);
    seen.add(b.id); const json = JSON.stringify({ book: b, units: x.units, views: x.views || [], syl: x.syl || {}, snd: file.snd ? 1 : 0, credit: String(file.credit || ''), media: Object.fromEntries([...withMale(x.units.map(u => [u.b, u.u, u.l].join('-'))), 'snd'].map(k => [k, ref(k)]).filter(m => m[1])) });
    if (new TextEncoder().encode(json).length > PACK_MAX) throw bad(`「${name}」太大，放不進資料庫`);
    out.push({ id: b.id, name, level: b.level, order: (Number.isInteger(x.n) && x.n >= 0 && x.n < 1000 ? x.n : i) - 1000, json, hash: await sha(json) });
  }
  return out;
}

// 每個字都要有錄音，或標明還沒確認（女聲記在 u.q，男聲記在 u.mq：沒有錄音、不出聲；u.q 也不出題）。回傳有問題的書，沒有問題就是 []
//   兩個聲音都還沒確認的字，舊的做檔工具只記在 u.q（12/29 正式的教材檔有 9 筆，整份被擋下來）：在這裡補進 u.mq，之後只補女聲時男聲才不會變成有按鈕沒聲音
export async function checkSound(X) {
  const bad = [], show = (sex, S) => (S.size ? [`${sex} ${S.size} 個字（${[...S].slice(0, 3).join('、')}${S.size > 3 ? '…' : ''}）`] : []);
  for (const { book, units } of X.packs.books) {
    const no = { f: new Set(), m: new Set() };
    for (const u of units) {
      const k = [u.b, u.u, u.l].join('-'), m = maleKey(k), f = new Set(X.media[k] ? soundsOf(await X.read(k)) : []), man = X.media[m] && new Set(soundsOf(await X.read(m))), q = new Set(u.q), mq = new Set(u.mq), W = [...new Set(u.w.map(w => w[0]))];
      if (man && W.some(w => q.has(w) && !man.has(w) && !mq.has(w))) { u.mq = W.filter(w => mq.has(w) || (q.has(w) && !man.has(w))); u.mq.forEach(w => mq.add(w)); }
      for (const w of W) { if (q.has(w) === f.has(w)) no.f.add(w); if (man && mq.has(w) === man.has(w)) no.m.add(w); }
    }
    const t = [...show('女聲', no.f), ...show('男聲', no.m)]; if (t.length) bad.push(`「${[book.series, book.vol].filter(Boolean).join(' ')}」${t.join('、')}`);
  }
  return bad;
}

// 一課一課放（試用版）：檔案裡的課加進去或換掉，資料庫裡有、檔案裡沒有的課照舊。was：資料庫現在的內容（沒有就 null）
export const lessonKey = u => [u.b, u.u, u.l].join('-');
export async function mergePack(p, was) {
  const words = u => u.w.map(w => w[0]).join('\n');
  const a = was ? JSON.parse(was) : null, b = JSON.parse(p.json), at = new Map((a?.units || []).map(u => [lessonKey(u), u])), added = [], changed = [];
  // 這次只放女聲：原本的男聲留著，哪幾個字的男聲還沒確認（mq）也跟著留
  for (const u of b.units) { const k = lessonKey(u), o = at.get(k); if (o?.mq && !b.media[maleKey(k)] && a.media?.[maleKey(k)] && words(u) === words(o)) u.mq = o.mq; if (!at.has(k)) added.push(u); else if (JSON.stringify(at.get(k)) !== JSON.stringify(u) || a.media?.[k]?.[0] !== b.media[k]?.[0] || (b.media[maleKey(k)] && a.media?.[maleKey(k)]?.[0] !== b.media[maleKey(k)][0])) changed.push(u); at.set(k, u); }
  const units = [...at.values()].sort((x, y) => x.u - y.u || x.l - y.l), M = { ...a?.media, ...b.media };
  // 字換過就先拿掉原本的男聲，免得有字沒有男聲
  for (const u of changed) { const k = lessonKey(u), m = maleKey(k); if (!b.media[m] && words(u) !== words(a.units.find(x => lessonKey(x) === k))) delete M[m]; }
  const keys = [...withMale(units.map(lessonKey)), 'snd'].filter(k => M[k]);
  const json = JSON.stringify({ ...b, units, syl: Object.fromEntries(Object.entries({ ...a?.syl, ...b.syl }).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))), snd: a?.snd || b.snd ? 1 : 0, credit: b.credit || a?.credit || '', media: Object.fromEntries(keys.map(k => [k, M[k]])) });
  if (new TextEncoder().encode(json).length > PACK_MAX) throw bad(`「${p.name}」太大，放不進資料庫`);
  return { ...p, json, hash: await sha(json), base: was ? await sha(was) : '', lessons: { added, changed } };
}

export function packMethods(c) {
  const { io, now } = c, CR = () => io.ref('vm_bundles', 'courses'), IX = () => io.ref('vm_bundles', '_index');
  const fresh = () => { c.cache.idx = null; c.cache.courses = null; };
  const state = async t => { const [cs, ix] = [await t.get(CR()), await t.get(IX())], cd = cs.exists() ? cs.data() : {}; return { items: cd.items || {}, ver: courseVersion(now, cd, ix.exists() ? ix.data() : {}) }; };
  const diff = (items, packs) => {
    const clash = packs.find(p => items[p.id] && !items[p.id].shared); if (clash) throw bad(`代號 ${clash.id} 已經是別的課程`);
    return { added: packs.filter(p => !items[p.id]), changed: packs.filter(p => items[p.id] && items[p.id].pack !== p.hash), same: packs.filter(p => items[p.id]?.pack === p.hash) };
  };
  const hide = (p, x) => { const k = (p.lessons?.added || []).map(lessonKey); return k.length && courseClasses(x).length ? { off: [...new Set([...(x.off || []), ...k])].sort() } : {}; };
  const admin = what => { const a = c.actor; requireAdmin(a, what); return a; };
  return {
    async readPack(id) { const s = await io.get(io.ref('vm_lesson_packs', id)).catch(e => rethrow(e, 'lesson pack')); return s.exists() ? s.data() : null; },
    // 只比對，不寫入
    async planPacks(packs) { admin('更新共用教材'); fresh(); const s = await io.get(CR()).catch(e => rethrow(e, 'course list')); return diff(s.exists() ? s.data().items || {} : {}, packs); },
    // 新的書先不開給任何班；換內容時，已經開的班不變。已經有班在用的書多了幾課（lessons.added），那幾課先收著（off），主管打開才看得到
    async savePacks(packs) {
      const a = admin('更新共用教材');
      const r = await io.tx(async t => {
        const { items, ver } = await state(t), d = diff(items, packs), put = [...d.added, ...d.changed]; if (!put.length) return d;
        if (put.some(p => 'base' in p && (items[p.id]?.pack || '') !== p.base)) throw new AccessError('教材剛被別的地方更新過，請重新選一次檔案', { code: 'aborted', reason: 'pack-changed' });
        for (const p of put) t.set(io.ref('vm_lesson_packs', p.id), { courseId: p.id, hash: p.hash, json: p.json, updatedBy: 'admin', updatedAt: c.fs.serverTimestamp() });
        t.set(CR(), { ver, items: Object.fromEntries(put.map(p => [p.id, { name: p.name, shared: true, pack: p.hash, gradeLevel: p.level, sortOrder: p.order, ...(items[p.id] ? hide(p, items[p.id]) : { classIds: [], units: [], createdAt: now() }) }])) }, { merge: true });
        t.set(IX(), { c: ver }, { merge: true }); if (c.actor !== a) throw new AccessError('帳號已切換', { code: 'aborted', reason: 'session-changed' }); return d;
      }).catch(e => rethrow(e, 'lesson packs'));
      fresh(); return r;
    },
    // 一課的圖音：切段存。檔名帶指紋，換新的不會動到學生正在用的舊的
    async putMedia(courseId, key, hash, bytes) {
      admin('更新共用教材'); const parts = Math.ceil(bytes.length / PART);
      for (let i = 0; i < parts; i++) await io.set(io.ref('vm_lesson_media', place(key, hash, i)), { courseId, data: c.fs.Bytes.fromUint8Array(bytes.slice(i * PART, (i + 1) * PART)) }).catch(e => rethrow(e, 'lesson media'));
    },
    async readMedia(key, [hash, parts]) {
      const L = await Promise.all(Array.from({ length: parts }, (_, i) => io.get(io.ref('vm_lesson_media', place(key, hash, i))))).catch(e => rethrow(e, 'lesson media'));
      if (L.some(s => !s.exists())) throw new AccessError('這一課的教材剛更新，請重新整理再試。還是不行，請告訴老師。', { code: 'not-found', reason: 'no-media' }); return join(L.map(s => s.data().data.toUint8Array()));
    },
    async dropMedia(key, [hash, parts]) { admin('更新共用教材'); await io.tx(async t => { for (let i = 0; i < parts; i++) t.delete(io.ref('vm_lesson_media', place(key, hash, i))); }).catch(e => rethrow(e, 'lesson media')); },
    // 這本書先收起來哪幾課（off）：只改這一個欄位；書的內容、別的課、學生的紀錄都不動
    async setPackOff(id, keys) {
      const a = admin('收起或打開一課'), off = [...new Set(keys)].sort(); if (off.length > 300 || off.some(k => !new RegExp(`^${id}-\\d{1,3}-\\d{1,3}$`).test(k))) throw bad('課的代號不對');
      await io.tx(async t => { const { items, ver } = await state(t); if (!items[id]?.shared) throw bad('沒有這本教材，請重新整理再試'); t.set(CR(), { ver, items: { [id]: { off } } }, { merge: true }); t.set(IX(), { c: ver }, { merge: true }); if (c.actor !== a) throw new AccessError('帳號已切換', { code: 'aborted', reason: 'session-changed' }); }).catch(e => rethrow(e, 'lesson off'));
      fresh();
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
