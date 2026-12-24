// 新平台學生端入口（整合測試版，合成資料）。
import { createApp } from './app.mjs';
const pilotMode = new URLSearchParams(window.location.search).get('pilot');
const pilotFastPhonics = pilotMode === 'fp12' ? 'full' : pilotMode === 'fp1';
if (pilotFastPhonics) document.querySelector('footer').textContent=(pilotMode==='fp12'?'12 課獨立試跑：':'Unit 1 試跑：')+'字表依使用者提供原書順序；老師、學生及任務皆為合成資料，只存在此瀏覽器。未連 Firebase、未寫正式資料。完整單字使用瀏覽器語音，孤立字母音須待授權錄音。';
createApp(window, { adapterOptions: { pilotFastPhonics } }).start();
