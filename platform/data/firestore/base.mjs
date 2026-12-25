// 正式資料層（Firestore）的共用小工具：讀寫次數、錯誤轉換、時間。
// 這一層只在明確選用正式資料層時才載入（data/firestore/index.mjs）；平台預設、驗收用的單一 HTML 都用合成資料層，不會載入這裡。
import { AccessError } from '../../features/access.mjs';

export const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Firestore 的 Timestamp（或 serverTimestamp 還沒回來的 null）轉成毫秒
export const toMillis = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : v && typeof v.seconds === 'number' ? v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6) : 0);
// 規則擋下來（permission-denied）一律轉成平台的 AccessError，畫面原本的「不能讀寫」訊息照用；其他錯誤原樣丟出（畫面顯示「沒存好、再存一次」）
export function rethrow(e, what) {
  if (e instanceof AccessError) throw e;
  if (e && e.code === 'permission-denied') throw Object.assign(new AccessError(`${what} refused by Firestore rules`, { reason: 'rules' }), { cause: e });
  throw e;
}
export const unsupported = name => async () => { throw Object.assign(new Error(`正式資料層還沒有「${name}」：請在 VocabMaster 做（not supported by the Firestore adapter yet）`), { code: 'unimplemented' }); };

// 讀寫都經過這裡，順便記次數（每個畫面讀幾份文件，給測試和讀取量估算用；計費另外還有規則裡的 get()/exists()）
export function createIo(fs, db) {
  const stats = { reads: 0, writes: 0, txs: 0, log: [] };
  const note = (kind, path, n = 1) => { if (kind === 'read') stats.reads += n; else stats.writes += n; stats.log.push(kind + ' ' + path + (n !== 1 ? ' ×' + n : '')); if (stats.log.length > 400) stats.log.shift(); };
  const ref = (...parts) => fs.doc(db, ...parts);
  return {
    stats, ref,
    col: (...parts) => fs.collection(db, ...parts),
    async get(r) { const s = await fs.getDoc(r); note('read', r.path); return s; },
    async getServer(r){const s=await fs.getDocFromServer(r);note('read',r.path);return s;},
    async batchSet(rows){const b=fs.writeBatch(db);for(const [r,d] of rows)b.set(r,d);await b.commit();for(const [r] of rows)note('write',r.path);},
    // 查詢：計費至少 1 次（沒有結果也算）
    async listServer(q,label){const s=await fs.getDocsFromServer(q);note('read',label,Math.max(1,s.size));return s;},
    async list(q, label) { const s = await fs.getDocs(q); note('read', label, Math.max(1, s.size)); return s; },
    async set(r, data, opt) { await (opt ? fs.setDoc(r, data, opt) : fs.setDoc(r, data)); note('write', r.path); },
    async update(r, data) { await fs.updateDoc(r, data); note('write', r.path); },
    // transaction：衝突時 Firestore 會整個重跑 fn，所以 fn 裡面只能讀 tx、算、寫 tx，不能動外面的狀態。
    //   另外：兩個分頁同時交卷時，晚到的那一個是用「別的分頁寫之前」讀到的內容算的；規則拿最新的那一份比對，
    //   會直接回 permission-denied（不是衝突），SDK 不會自己重跑。所以 permission-denied 再整個重跑最多 2 次（重讀最新的再算）；
    //   真的是規則不准的寫入，重跑一樣被擋，照樣丟錯。合併都是純函式、帶 op id，重跑不會重複加分。
    async tx(fn) {
      for (let attempt = 0; ; attempt++) {
        try { return await this._tx(fn); }
        catch (e) {
          if (e?.code !== 'permission-denied' || attempt >= 2) throw e;
          await new Promise(r => setTimeout(r, 40 + Math.floor(Math.random() * 120)));
        }
      }
    },
    async _tx(fn) {
      stats.txs++;
      return fs.runTransaction(db, async t => {
        const w = {
          async get(r) { const s = await t.get(r); note('read', r.path); return s; },
          set(r, data, opt) { opt ? t.set(r, data, opt) : t.set(r, data); note('write', r.path); },
          update(r, data) { t.update(r, data); note('write', r.path); },
          delete(r) { t.delete(r); note('write', r.path); },
        };
        return fn(w);
      });
    },
    resetStats() { stats.reads = 0; stats.writes = 0; stats.txs = 0; stats.log = []; },
  };
}
