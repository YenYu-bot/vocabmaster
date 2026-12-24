// 錯題紀錄、訂正還沒存進資料層的變更（platform-7-tab）。
// 每一筆變更（答錯的字、訂正好的字）先放進這裡（本機，帳號＋班級一格），再送資料層的原子提交 commitPracticeLog；
// 存好才拿掉。存不進去就留著，畫面說「還沒存起來」，下一次（再按一次、下一題、重新整理、打開課本頁）一起補送。
// 每一筆帶自己的 opId，資料層記過就不再記：重送、存進去了但回應掉了、兩個分頁都補送，都只記一次。
// 放在本機而不是作答狀態裡：開新的一場練習會蓋掉作答狀態，但不能蓋掉還沒存的紀錄。
import { outboxKey, readJSON } from '../data/store.mjs';
import { toast } from '../core/dom.mjs';

export function createPracticeOutbox(ctx) {
  const key = () => outboxKey(ctx.state.account.id, ctx.state.classInfo.id);
  const mem = new Map();   // 這個分頁記憶體裡的一份（本機存不進去也不會丟）：key → [op]
  const read = () => {
    const k = key(), stored = readJSON(ctx.storage, k, []), m = mem.get(k) || [];
    const all = [...(Array.isArray(stored) ? stored : []), ...m];
    return all.filter((x, i) => x && typeof x.opId === 'string' && all.findIndex(y => y && y.opId === x.opId) === i);
  };
  const write = list => { const k = key(); mem.set(k, list.slice()); ctx.saveLocal(k, list); };
  let busy = null, again = false;
  const api = {
    list: () => (ctx.state.account ? read() : []),
    has: opId => api.list().some(x => x.opId === opId),
    add(op) { write([...read().filter(x => x.opId !== op.opId), op]); },
    // 全部補送；回傳 true＝全部存好了
    async flush({ quiet = false } = {}) {
      if (!ctx.state.account) return true;
      if (busy) { again = true; return busy; }
      const epoch = ctx.state.epoch, uid = ctx.state.account.id, cid = ctx.state.classInfo.id;
      busy = (async () => {
        let failed = false;
        do {
          again = false;
          for (const op of read()) {
            try { await ctx.adapter.commitPracticeLog(uid, cid, op); }
            catch { failed = true; continue; }
            if (ctx.state.epoch !== epoch) return false;
            write(read().filter(x => x.opId !== op.opId));
          }
        } while (again && !failed);
        return !failed;
      })();
      try {
        const ok = await busy;
        if (!ok && !quiet && ctx.state.epoch === epoch) toast(ctx.doc, `有 ${api.list().length} 筆錯題紀錄或訂正還沒存起來，會再存一次（只會記一次）`, 4000);
        return ok;
      } finally { busy = null; }
    },
    reset() { busy = null; again = false; },
  };
  return api;
}
