// 一班試用版：連正式專案，可以存，但只有一個班（trial.mjs）。Firebase 程式直接包進網頁檔，和 VocabMaster 同一版 10.12.0。
//   登入和舊版一樣留在這台裝置，按登出才清掉。
import { initializeApp } from 'firebase/app';
import * as firestore from 'firebase/firestore';
import * as auth from 'firebase/auth';
import { createFormal } from './unified.mjs';

export async function openTrial({ trial, ...config }) {
  if (!trial || typeof trial !== 'string') throw new Error('這個檔只給試用版用');
  const app = initializeApp(config, 'bhcs-trial');
  return createFormal({ sdk: { firestore, auth }, db: firestore.getFirestore(app), auth: auth.initializeAuth(app, { persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence] }), trial });
}
