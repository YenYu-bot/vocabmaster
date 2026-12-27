// 產生公開測試教材：自編字組（不是任何一本出版社的單元），圖用表情符號，聲音是測試音（不是單字發音）。國高中示範字在 grades.json。
const fs = require('fs'), path = require('path');
const E = Object.fromEntries(`cat🐱貓 hat🎩帽子 bat🦇蝙蝠 rat🐀大老鼠 man👨男人 can🥫罐子 pan🍳平底鍋 van🚐廂型車 map🗺️地圖 cap🧢棒球帽 nap😴小睡 bag👜包包 tag🏷️標籤 cab🚕計程車 dam🌊水壩 ram🐏公羊
cake🎂蛋糕 lake🏞️湖 rain🌧️雨 train🚆火車 snail🐌蝸牛 whale🐋鯨魚 tape📼膠帶 tail🐕尾巴 sail⛵帆 rake🧹耙子 ship🚢大船 fish🐟魚 chick🐤小雞 shell🐚貝殼 bench🪑長椅 brush🖌️刷子 lunch🍱午餐 chip🍟薯條
sunhat👒遮陽帽 raincoat🧥雨衣 catfish🐡鯰魚 starfish⭐海星 lunchbox🥪午餐盒 hatbox🎁帽盒
ant🐜螞蟻 apple🍎蘋果 ax🪓斧頭 bed🛏️床 bus🚌公車 bear🐻熊 cup☕杯子 cow🐄乳牛 car🚗汽車`.split(/\s+/).map(x => { const m = /^([a-z]+)([^\u4e00-\u9fff]+)(.+)$/u.exec(x); return [m[1], [m[2], m[3]]]; }).concat([['a dog', ['🐶', '狗']], ['ride a bike', ['🚲', '騎腳踏車']], ['read a book', ['📖', '看書']], ['go to bed', ['🌙', '去睡覺']], ['eat an egg', ['🥚', '吃蛋']], ['play the drum', ['🥁', '打鼓']]]));
const A = (id, name, code, loc, color, groups) => ({ id, name, code, loc, color, groups }), a = (loc, g) => A('T1', '測試教材甲', '甲', loc, '#2563c9', g), b = (loc, g) => A('T2', '測試教材乙', '乙', loc, '#0878a8', g);
const L = [
  ['AZ', 1, '第 1 課 Aa、Bb、Cc', '認大寫、小寫，再聽單字開頭的聲音。', [b('第 1 課', [['Aa', ['ant', 'apple', 'ax']], ['Bb', ['bed', 'bus', 'bear']], ['Cc', ['cup', 'cow', 'car']]])]],
  ['PL', 1, '第 1 課 短母音 a', 'a 在中間，嘴巴張大，唸 cat 裡的 a。', [a('第 2 課', [['-at', ['bat', 'cat', 'hat']], ['-an', ['can', 'man']], ['-ap', ['cap', 'map']], ['-ag', ['bag']]]), b('第 5 課', [['a', ['cab', 'can', 'cat', 'dam', 'nap', 'pan', 'ram', 'van'], ['a']]])]],
  ['PL', 2, '第 2 課 長母音 a', 'a_e、ai 都唸字母 A 的名字。', [a('第 6 課', [['a_e', ['cake', 'lake', 'rake', 'tape']]]), b('第 7 課', [['a_e', ['lake', 'whale']], ['ai', ['rain', 'train', 'tail', 'sail', 'snail'], ['ai']]])]],
  ['PL', 3, '第 3 課 sh、ch', '兩個字母合起來唸一個音。', [b('第 8 課', [['sh', ['ship', 'shell', 'fish', 'brush']], ['ch', ['chick', 'chip', 'bench', 'lunch']]])]],
  ['PL', 4, '第 4 課 兩個音節', '一塊一塊唸，再合起來。', [a('第 9 課', [['兩個字合成一個字', ['sunhat', 'raincoat', 'catfish', 'starfish', 'lunchbox', 'hatbox']]])]],
  ['TP', 1, 'Unit 1', '', [A('H', '測試主題', '丙', 'Unit 1', '#23843c', [['', ['a dog', 'ride a bike', 'read a book', 'go to bed', 'eat an egg', 'play the drum']]])]]];
const SP = { sunhat: ['sun', 'hat'], raincoat: ['rain', 'coat'], catfish: ['cat', 'fish'], starfish: ['star', 'fish'], lunchbox: ['lunch', 'box'], hatbox: ['hat', 'box'] };
const svg = e => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><text x="50" y="70" font-size="62" text-anchor="middle">${e}</text></svg>`);
const slug = t => 'w-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-'), names = Object.keys(E), book = (id, series, vol, code, color, kind, level, cover) => ({ id, series, vol, code, color, kind, level, ...(cover ? { cover: svg(E[cover][0]) } : {}) });
const G = JSON.parse(fs.readFileSync(path.join(__dirname, 'grades.json'), 'utf8'));
const units = L.map(([bk, u, title, rule, texts]) => ({ b: bk, u, l: 0, title, code: `第 ${u} 課`, rule, texts, w: [...new Set(texts.flatMap(t => t.groups.flatMap(g => g[1])))].map((w, i) => [w, names.indexOf(w), i + 1, 0, null, texts.filter(t => t.groups.some(g => g[1].includes(w))).map(t => [t.id, t.loc]), E[w][1], slug(w), ...(SP[w] ? [{ sp: SP[w] }] : [])]) }));
for (const g of G.books) g.units.forEach((un, i) => units.push({ b: g.id, u: i + 1, l: 0, title: un.title, code: `U${i + 1}`, rule: '', texts: [A('G', g.course, g.grade, `Unit ${i + 1}`, g.color, [['', un.words.map(w => w[0])]])], w: un.words.map((w, j) => [w[0], -1, j + 1, 0, null, [['G', `Unit ${i + 1}`]], w[1], slug(w[0]), { pos: w[2], ex: w[3] }]) }));
const DATA = { books: [book('AZ', '字母', '入門', '字母', '#c93a3a', 'letters', '國小', 'apple'), book('PL', '拼讀', '主線', '主線', '#2563c9', 'phonics', '國小', 'cat'), book('TP', '測試', '主題', '丙', '#23843c', 'topic', '國小', 'a dog'), ...G.books.map(g => ({ ...book(g.id, g.level, g.grade, g.grade, g.color, 'grade', g.level), demo: true }))], units, syl: {}, snd: 1 };
// 0.25 秒測試音（8 kHz、8 位元 WAV），每個字音高不同
const tone = k => { const n = 2000, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) b[44 + i] = 128 + 50 * Math.sin(2 * Math.PI * (300 + k * 17) * i / 8000); return b.toString('base64'); };
const SND = [...'abc', 'ai', 'sh', 'ch'];
const all = [...new Set(units.flatMap(u => u.w.map(w => w[0])).concat([...'abc'].map(c => '@' + c), SND.map(c => '#' + c)))];
fs.rmSync(path.join(__dirname, 'a'), { recursive: true, force: true }); fs.mkdirSync(path.join(__dirname, 'a'));
for (const u of units) { const f = Object.fromEntries(u.w.map(w => [w[0], tone(all.indexOf(w[0]))])); if (u.b === 'AZ') for (const c of 'abc') f['@' + c] = tone(all.indexOf('@' + c)); const k = `${u.b}-${u.u}-0`; fs.writeFileSync(path.join(__dirname, 'a', k + '.js'), 'BHA(' + JSON.stringify({ k, g: Object.fromEntries(u.w.filter(w => w[1] >= 0).map(w => [w[1], svg(E[w[0]][0])])), f }) + ');\n'); }
fs.writeFileSync(path.join(__dirname, 'a', 'snd.js'), 'BHA(' + JSON.stringify({ k: 'snd', g: {}, f: Object.fromEntries(SND.map(c => ['#' + c, tone(all.indexOf('#' + c))])) }) + ');\n');
fs.writeFileSync(path.join(__dirname, 'material.js'), '/* 公開測試教材：由 make-demo.cjs 產生。自編字組、表情符號圖、測試音，不含出版社內容。 */\nconst DATA=' + JSON.stringify(DATA) + ';\nconst ZH={};\nconst IMG={};\nconst AUD={i:{},d:"",f:{}};const AUD_OK=true;const AUD_NOTE="公開測試版：聲音是測試音，不是單字發音。";\n');
