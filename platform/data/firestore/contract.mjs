// 正式資料層（Firestore，只在 Emulator、預設不開）的資料契約方法：老師任務、每課獎勵（platform-12）。
// 邏輯和合成資料層同一份（data/contract-methods.mjs），這裡只把 store 接到 Firestore：get＝getDoc、list＝where(欄位 == 值)、tx＝runTransaction（先讀後寫）。
// 規則（bhcs-system，另開 PR）要照 docs/platform-data-contract.md 擋：集合名稱、文件 ID 格式、誰能寫哪些欄位。
//   test/fixtures/bhcs-firestore.rules（目前的複本）還沒有這幾個集合，所以在 Emulator 上這些寫入都會被擋；這裡的邏輯用 test/platform-contract-store.test.cjs 的假 Firestore 測。
import { clone } from './base.mjs';
import { contractMethods } from '../contract-methods.mjs';

export function firestoreStore(c) {
  const { io, fs } = c;
  const data = s => (s && s.exists() ? clone(s.data()) : null);
  return {
    async get(col, id) { return data(await io.get(io.ref(col, id))); },
    async list(col, field, value) { const s = await io.list(fs.query(io.col(col), fs.where(field, '==', value)), `${col}?${field}==`); return s.docs.map(d => clone(d.data())); },
    tx: fn => io.tx(async w => fn({
      get: async (col, id) => data(await w.get(io.ref(col, id))),
      set: (col, id, d) => w.set(io.ref(col, id), d),
      update: (col, id, d) => w.update(io.ref(col, id), d),
    })),
  };
}
export const firestoreContractMethods = (c, classStudents) => contractMethods({ store: firestoreStore(c), getActor: () => c.actor, now: c.now, classStudents });
