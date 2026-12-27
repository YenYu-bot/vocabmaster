// 帳號檢查版：連正式專案，只能讀。Firebase 程式直接包進網頁檔（和 VocabMaster 同一版 10.12.0），不從外面下載程式。
//   登入只放在記憶體：重新整理或關掉就登出，不留在那台電腦。
import { initializeApp } from 'firebase/app';
import * as firestore from 'firebase/firestore';
import * as auth from 'firebase/auth';
import { createFormal } from './unified.mjs';

export async function openCheck({ check, ...config }) {
  if (check !== true) throw new Error('這個檔只給檢查版用');
  const app = initializeApp(config, 'bhcs-check');
  return createFormal({ sdk: { firestore, auth }, db: firestore.getFirestore(app), auth: auth.initializeAuth(app, { persistence: auth.inMemoryPersistence }), readOnly: true });
}
