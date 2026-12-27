// 產生公開測試教材：自編的短母音 a 字組（不是任何一本出版社的單元），圖用表情符號，聲音是測試音（不是單字發音）。
const fs = require('fs'), path = require('path');
const E = { cat: '🐱貓', hat: '🎩帽子', bat: '🦇蝙蝠', rat: '🐀大老鼠', man: '👨男人', can: '🥫罐子', pan: '🍳平底鍋', van: '🚐廂型車', map: '🗺️地圖', cap: '🧢棒球帽', nap: '😴小睡', bag: '👜包包', tag: '🏷️標籤', cab: '🚕計程車', dam: '🌊水壩', ram: '🐏公羊', wax: '🕯️蠟' };
const T = [{ id: 'T1', name: '測試教材甲', code: '甲', loc: '第 2 課', color: '#2563c9', groups: [['-at', ['bat', 'cat', 'hat']], ['-an', ['can', 'man']], ['-ap', ['cap', 'map']], ['-ag', ['bag']]] },
  { id: 'T2', name: '測試教材乙', code: '乙', loc: '第 5 課', color: '#0878a8', groups: [['a', ['cab', 'can', 'cat', 'dam', 'pan', 'van']]] },
  { id: 'T3', name: '測試教材乙', code: '乙', loc: '其他單元', color: '#8a4b00', groups: [['其他單元', ['nap', 'ram', 'rat', 'tag', 'wax']]], at: { nap: 'U1 L5', ram: 'U1 L7', rat: 'U1 L7', tag: 'U1 L7', wax: 'U1 L9' } }];
const words = [...new Set(T.flatMap(t => t.groups.flatMap(g => g[1])))], IMG = [], zh = {};
const parse = w => { const m = /^([^\u4e00-\u9fff]+)(.+)$/u.exec(E[w]); zh[w] = m[2]; return IMG.push('data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><text x="50" y="70" font-size="62" text-anchor="middle">${m[1]}</text></svg>`)) - 1; };
const w = words.map((x, i) => [x, parse(x), i + 1, 0, null, T.filter(t => t.groups.some(g => g[1].includes(x))).map(t => [t.id, t.loc])]);
const g = T.map((t, i) => [t.name, words.filter(x => T.findIndex(y => y.groups.some(q => q[1].includes(x))) === i).length]).filter(x => x[1]);
const book = (id, series, vol, code, color) => ({ id, series, vol, code, color });
const DATA = { books: [book('PL', '拼讀', '主線', '主線', '#2563c9'), book('AZ', '字母', '入門', '入門', '#c93a3a'), book('T2X', '測試乙', '專屬', '乙', '#0878a8'), book('LW', '長字', '音節', '長字', '#8a3fa0')],
  units: [{ b: 'PL', u: 1, l: 0, title: '第 1 課 短母音 a', code: '第 1 課', w, g, texts: T, pending: ['sat', 'ran'] }], syl: {} };
// 0.25 秒測試音（8 kHz、8 位元 WAV），每個字音高不同
const tone = k => { const n = 2000, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) b[44 + i] = 128 + 50 * Math.sin(2 * Math.PI * (300 + k * 30) * i / 8000); return b.toString('base64'); };
const f = Object.fromEntries(words.map((x, i) => [x, tone(i)]));
fs.writeFileSync(path.join(__dirname, 'material.js'), '/* 公開測試教材：由 make-demo.cjs 產生。自編字組、表情符號圖、測試音，不含出版社內容。 */\nconst DATA=' + JSON.stringify(DATA) + ';\nconst ZH=' + JSON.stringify(zh) + ';\nconst IMG=' + JSON.stringify(IMG) + ';\nconst AUD={i:{},d:"",f:' + JSON.stringify(f) + '};const AUD_OK=true;const AUD_NOTE="公開測試版：聲音是測試音，不是單字發音。";\n');
