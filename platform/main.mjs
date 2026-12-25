// 新平台學生端入口（整合測試版，合成資料）。
import { createApp } from './app.mjs';
const pilotMode = new URLSearchParams(window.location.search).get('pilot') || (document.body.dataset.originalDemo==='true'?'original':document.body.dataset.integratedDemo==='true'?'integrated':null);
const pilotFastPhonics = pilotMode === 'fp12' ? 'full' : pilotMode === 'fp1';
if (pilotFastPhonics) document.querySelector('footer').textContent=(pilotMode==='fp12'?'12 課獨立試跑：':'Unit 1 試跑：')+'字表依使用者提供原書順序；老師、學生及任務皆為合成資料，只存在此瀏覽器。未連 Firebase、未寫正式資料。完整單字使用瀏覽器語音，孤立字母音須待授權錄音。';
const pilotSecondary = pilotMode==='secondary';
if(pilotSecondary)document.querySelector('footer').textContent='國高中自編合成試跑：所有帳號、教材、成績只存本機；非出版社字表，不計正式點數，未連 Firebase。';
const pilotOriginal=pilotMode==='original';
const pilotIntegrated=pilotMode==='integrated'||pilotOriginal;
if(pilotOriginal){document.documentElement.style.colorScheme='only light';const m=document.createElement('meta');m.name='color-scheme';m.content='light';document.head.append(m);}
if(pilotIntegrated)document.querySelector('footer').textContent='整合驗收試跑：國小、自然拼讀與國高中同一入口，帳號、任務與成績只存在本機。國高中為自編示例，未連正式 Firebase。';
createApp(window, { adapterOptions: { pilotFastPhonics, pilotSecondary, pilotIntegrated, pilotOriginal } }).start();
