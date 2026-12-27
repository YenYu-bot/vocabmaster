// 產生公開測試教材：自編的短母音 a 字組（不是任何一本出版社的單元），圖用系統表情符號，聲音是測試音（不是單字發音）。
const fs = require('fs'), path = require('path');
const A = ['T1', 2], B = ['T2', 5], C = ['T3', 9];
const W = [['cat', '🐱', '貓', [A, C]], ['hat', '🎩', '帽子', [A, B, C]], ['mat', '🧘', '墊子', [C]], ['bat', '🦇', '蝙蝠', [A]], ['rat', '🐀', '大老鼠', [B, C]],
  ['man', '👨', '男人', [A]], ['can', '🥫', '罐子', [A, B]], ['pan', '🍳', '平底鍋', [B, C]], ['van', '🚐', '廂型車', [B]],
  ['map', '🗺️', '地圖', [A, C]], ['cap', '🧢', '棒球帽', [A, B]], ['nap', '😴', '小睡', [C]], ['bag', '👜', '包包', [A]], ['tag', '🏷️', '標籤', [B, C]]];
const X = [['cab', '🚕', '計程車', [B]], ['dam', '🌊', '水壩', [B]], ['lad', '👦', '男孩', [B]], ['ram', '🐏', '公羊', [C]]];
const IMG = [], src = l => l.map(([b, n]) => [b, '第 ' + n + ' 課']);
const pic = e => IMG.push('data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><text x="50" y="70" font-size="62" text-anchor="middle">${e}</text></svg>`)) - 1;
const row = ([t, e, , s], i) => [t, pic(e), i + 1, 0, null, src(s)];
const w = W.map(row), x = X.map((r, i) => row(r, 100 + i)), zh = Object.fromEntries([...W, ...X].map(r => [r[0], r[2]]));
const book = (id, series, vol, code, color) => ({ id, series, vol, code, color });
const DATA = {
  books: [book('PL', '拼讀', '主線', '主線', '#2563c9'), book('AZ', '字母', '入門', '入門', '#c93a3a'), book('T2X', '測試乙', '專屬', '乙', '#0878a8'), book('LW', '長字', '音節', '長字', '#8a3fa0')],
  sources: { T1: { name: '測試教材甲', code: '甲', color: '#2563c9' }, T2: { name: '測試教材乙', code: '乙', color: '#0878a8' }, T3: { name: '測試教材丙', code: '丙', color: '#23843c' } },
  units: [{ b: 'PL', u: 1, l: 0, title: '第 1 課 短母音 a', code: '第 1 課', w, x, g: [['-at', 5], ['-an', 4], ['-ap', 3], ['-ag', 2]], pending: ['sat', 'ran'] }], syl: {},
};
// 0.25 秒測試音（8 kHz、8 位元 WAV），每個字音高不同
const tone = k => { const n = 2000, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) b[44 + i] = 128 + 50 * Math.sin(2 * Math.PI * (300 + k * 30) * i / 8000); return b.toString('base64'); };
const f = Object.fromEntries([...W, ...X].map((r, i) => [r[0], tone(i)]));
fs.writeFileSync(path.join(__dirname, 'material.js'), '/* 公開測試教材：由 make-demo.cjs 產生。自編字組、表情符號圖、測試音，不含出版社內容。 */\n'
  + 'const DATA=' + JSON.stringify(DATA) + ';\nconst ZH=' + JSON.stringify(zh) + ';\nconst IMG=' + JSON.stringify(IMG) + ';\nconst AUD={i:{},d:"",f:' + JSON.stringify(f) + '};const AUD_OK=true;const AUD_NOTE="公開測試版：聲音是測試音，不是單字發音。";\n');
