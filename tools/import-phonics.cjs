#!/usr/bin/env node
// 把百宏自然拼讀課程（YenYu-bot/bhcs-phonics，YenYu 自己公開的課程）40 堂的字表、規則、教學目標，
// 轉成新平台的資料檔 platform/data/phonics/seg1～seg5.mjs，並寫出盤點表 docs/platform-phonics-inventory.md。
// 只讀資料檔：src/p12/d.json（第 1～16 堂）、src/p35/data3.js（第 17～40 堂，每一行是 const 名稱=JSON;，用 JSON.parse 讀，不執行）。
// 不讀、不搬任何聲音：Phonicademy 的音檔只留在原本的課程頁（授權只給那兩個頁面）。圖卡用 platform/data/pictures.mjs 的 40 張自繪圖。
// 用法：node tools/import-phonics.cjs <bhcs-phonics 的資料夾>
const fs = require('fs'), path = require('path');
const SRC = process.argv[2];
if (!SRC) { console.error('用法：node tools/import-phonics.cjs <bhcs-phonics 資料夾>'); process.exit(2); }
const REPO = path.join(__dirname, '..');
const OUT = path.join(REPO, 'platform', 'data', 'phonics');
const DOC = path.join(REPO, 'docs', 'platform-phonics-inventory.md');

const P12 = JSON.parse(fs.readFileSync(path.join(SRC, 'src/p12/d.json'), 'utf8'));
const P35 = {};
for (const line of fs.readFileSync(path.join(SRC, 'src/p35/data3.js'), 'utf8').split('\n')) {
  const m = /^const (\w+)=(.*);\s*$/.exec(line);
  if (m) P35[m[1]] = JSON.parse(m[2]);
}
const BEATS = JSON.parse(fs.readFileSync(path.join(SRC, 'src/shared/beats.json'), 'utf8'));
const TITLES = JSON.parse(/ALL40=(\[.*\]);/.exec(fs.readFileSync(path.join(SRC, 'shared/lessons.js'), 'utf8'))[1]);
const ZH = { ...P12.ZH, ...P35.ZH };
for (const ws of Object.values(P12.B1W)) for (const [en, , zh] of ws) ZH[en] = ZH[en] || zh;
const PER = 4, CORE_N = 8, VOW = 'aeiou';

// ── 拼字切塊（不是音節）：一個字切成一塊一塊的拼法和它的音（c｜a_e｜k、sh｜i｜p）。第 17～40 堂用課程的 SEG3（拼法、音標、種類、拼法代號），
//    第 1～16 堂用短母音規則（和 platform/features/phonics-sounds.mjs spellingChunks 一樣）。口語音節（唸音節）另外在 spokenSyllablesOf。──
const PAIRS = { sh: 'blend-sh', ch: 'blend-ch', th: 'blend-th', wh: 'blend-wh', ng: 'blend-ng', nk: 'blend-nk', qu: 'blend-qu', ck: 'letter-k', ll: 'letter-l', ss: 'letter-s', ff: 'letter-f', zz: 'letter-z' };
const C_MAP = { ...PAIRS, tch: 'blend-ch', th2: 'blend-th-voiced', 'n.ng': 'blend-ng', gg: 'letter-g', cs: 'letter-s', gj: 'letter-j', dge: 'letter-j', x: 'blend-ks' };
const clean = g => g.replace(/[^a-z0-9_]+/gi, '-').replace(/^-|-$/g, '');
function unitId([, , type, gid]) {
  if (type === 'b' || type === 'x') return null;
  if (type === 'c') return C_MAP[gid] || (/^[a-z]$/.test(gid) ? `letter-${gid}` : `blend-${clean(gid)}`);
  if (type === 'v') return VOW.includes(gid) ? `letter-${gid}-short` : gid === 'ə' ? 'pattern-schwa' : `pattern-${clean(gid)}`;
  return gid === 'ə' ? 'pattern-schwa' : `pattern-${clean(gid)}`;
}
const chunksOf35 = en => { const s = P35.SEG3[en]; if (!s) return null; const u = s.map(x => [x[0], unitId(x)]).filter(x => x[1]); return u.length >= 2 ? u : null; };
function chunksRule(en) {
  const w = String(en).toLowerCase();
  if (!/^[a-z]{2,8}$/.test(w) || /[aeiou]{2}|[^aeiou]e$|y/.test(w)) return null;
  const out = [];
  for (let i = 0; i < w.length;) { const two = w.slice(i, i + 2); if (PAIRS[two]) { out.push([two, PAIRS[two]]); i += 2; } else { out.push([w[i], VOW.includes(w[i]) ? `letter-${w[i]}-short` : `letter-${w[i]}`]); i++; } }
  return out.some(x => /-short$/.test(x[1])) ? out : null;
}
const chunksOf = (n, en) => (n >= 17 ? chunksOf35(en) : chunksRule(en));
const encode = u => u.map(([g, id]) => `${g}:${id}`).join('|');

// ── 必教字：照原課程 src/shared/quest.js coreOf（每組拼法輪流挑，有圖的先挑，最多 8 個，不到 6 個就沒有）──
function coreOf(L, PIC, HOMO) {
  const fams = (L.fam || []).map(f => f[1].filter(w => ZH[w] && !HOMO[w] && (w.length >= 3 || L.n === 23)));
  const ord = fams.map(ws => [...ws.filter(w => PIC[w]), ...ws.filter(w => !PIC[w])]);
  const out = []; let i = 0;
  while (out.length < CORE_N && ord.some(o => o.length > i)) { for (const o of ord) if (o[i] && out.length < CORE_N && !out.includes(o[i])) out.push(o[i]); i++; }
  return out.length >= 6 ? out : [];
}
const lessons12 = P12.LS.map(L => ({ ...L, src: 12 })), lessons35 = P35.LS3.map(L => ({ ...L, src: 35 }));
const ALL = [...lessons12, ...lessons35].sort((a, b) => a.n - b.n);
const byN = Object.fromEntries(ALL.map(L => [L.n, L]));
const CORE = {};
for (const L of ALL) CORE[L.n] = L.src === 12 ? coreOf(L, P12.PIC, {}) : coreOf(L, P35.PIC, P35.HOMO);
const rr = (lists, max) => { const out = []; for (let i = 0; out.length < max && lists.some(l => l.length > i); i++) for (const l of lists) if (l[i] && out.length < max && !out.includes(l[i])) out.push(l[i]); return out; };

// ── 每一堂的字（字庫）：同一個字只放在一堂（同一個 ID）。先放「拼讀規則組」裡的字（第 9 堂以後的 fam，第一次出現的那一堂），
//    再放第 1～8 堂的字母圖卡字，最後是對比組、高頻字。這樣讀字那一堂的必教字都在自己的單元裡，課程練習選那一堂就有。──
const OWNER = new Map(), RULE = new Map();
const own = (en, n, rule) => { const k = en.toLowerCase(); if (!ZH[en] || OWNER.has(k)) return; OWNER.set(k, n); RULE.set(k, [en, ZH[en], rule]); };
for (const L of ALL) if (L.n >= 9) for (const [rule, ws] of L.fam || []) for (const en of ws) own(en, L.n, rule);
for (const L of ALL) if (L.n <= 8) for (const c of L.letters || '') for (const [en] of P12.B1W[c] || []) own(en, L.n, `字母 ${c}`);
for (const L of ALL) if (L.n >= 9) { for (const en of (L.sets || []).flat()) own(en, L.n, '對比'); for (const en of L.sight || (L.n === 16 ? P12.SIGHT : [])) own(en, L.n, '高頻字'); }
const ownWords = L => [...RULE.entries()].filter(([k]) => OWNER.get(k) === L.n).map(([, v]) => v);
// 這一堂的單元（課程練習看得到的這一堂全部的字）：一個字只有一筆紀錄（放在上面 OWNER 那一堂＝「家」），但可以屬於好幾個單元——
//   單元引用單字 ID（多對多），所以複習堂、字母堂的字卡、前幾堂已經有的拼法組字，都照樣在這一堂的單元裡，不複製單字。
//   順序：拼法組（fam）→ 字母圖卡字（第 1～8 堂）→ 對比組 → 高頻字 → 字卡裡還沒放進來的字（複習堂照它原本那一堂分組）→ 這一堂的換音、拼法分類用到的字。
//   只收字庫裡有的字（有中文、有一筆紀錄）；這一堂的陌生字（新字遷移）不收，答完以前不能先看到。
//   platform-12：每個字在這一堂的角色（五選一，platform/features/contract/lesson.mjs ROLES），照原課程的標記換算（roleOf 下面），不刪字。
function unitWordsOf(L, deck, rescue) {
  const out = [], seen = new Set(), secret = new Set((rescue || []).map(([en]) => en.toLowerCase()));
  const add = (en, rule) => { const k = String(en).toLowerCase(); if (seen.has(k) || secret.has(k) || !OWNER.has(k)) return; seen.add(k); const w = RULE.get(k)[0]; out.push([w, rule, roleOf(L, w, rule)]); };
  for (const [rule, ws] of L.fam || []) for (const en of ws) add(en, rule);
  if (L.n <= 7) for (const c of L.letters || '') for (const [en] of P12.B1W[c] || []) add(en, `字母 ${c}`);
  if (L.n === 8) for (const en of deck) add(en, '字母圖卡複習');
  for (const en of (L.sets || []).flat()) add(en, '對比');
  for (const en of L.sight || (L.n === 16 ? P12.SIGHT : [])) add(en, '高頻字');
  for (const en of deck) { const o = OWNER.get(en.toLowerCase()); add(en, o && o !== L.n ? `複習第 ${Math.floor((o - 1) / 8) + 1} 段` : RULE.get(en.toLowerCase())?.[2] || '字卡'); }
  return out;
}
// ── 角色（YenYu 12/24：必學、對比、複習、例外、未見挑戰五類，分類、不刪字）──
//   必學 core：這一堂規則組（fam）的字、第 1～7 堂的字母圖卡字、這一堂新教的高頻字；複習課（第 8、24、38、39、40 堂）的複習字也是必學（這幾堂的規則就是複習，通關只算必學字）。
//     第 14 堂「五個短母音對比」：原課程的對比組就是這一堂要學的（目標：五個短母音混在一起唸得對），算必學。
//   對比 contrast：原課程標「對比」的字（和本堂規則對照的字）；本堂活動（換音、拼法分類）用到、後面才教的字。
//   複習 review：本堂活動用到、前面教過的字（例：第 13 堂短 u 的換音梯有 fan、fat、hat）；前面教過、這一堂又出現的高頻字。
//   例外 exception、個別調整：ROLE_FIX（YenYu 12/24 指定的幾個字，見 docs/platform-data-contract.md）。
//   未見挑戰 challenge：陌生字救援的字（新字遷移），不放進單元的字表，放在 challenge。
const REVIEW_LESSONS = new Set([8, 24, 38, 39, 40]);
const ROLE_FIX = {
  26: { help: 'contrast', milk: 'contrast', dance: 'exception' },   // 字尾 -lp、-lk 不在本課的字尾組合裡（對比）；dance 的 -nce 是軟 c（例外）
  29: { most: 'exception', post: 'exception', host: 'exception' },  // -ost 唸長 o，不在本課 -all、-ild、-ind、-old 的規則裡
  35: { blanket: 'contrast' },                                      // 前一個音節是 nk，不是 ck、tch
};
function roleOf(L, en, rule) {
  const fix = ROLE_FIX[L.n]?.[en.toLowerCase()]; if (fix) return fix;
  const own = OWNER.get(en.toLowerCase());
  if ((L.fam || []).some(f => f[0] === rule)) return 'core';
  if (/^字母 /.test(rule) || rule === '字母圖卡複習') return 'core';
  if (rule === '對比') return L.n === 14 ? 'core' : 'contrast';
  if (rule === '高頻字') return own === L.n ? 'core' : 'review';
  if (rule === '本堂活動字') return own < L.n ? 'review' : 'contrast';
  if (/^複習第/.test(rule)) return REVIEW_LESSONS.has(L.n) ? 'core' : 'review';
  return own === L.n || REVIEW_LESSONS.has(L.n) ? 'core' : own < L.n ? 'review' : 'contrast';
}
// 每一組的目標聲音（拼字切塊的聲音 ID，從字算出來、不是原課程寫的）：這一組六成以上的字都有的母音、母音拼法、子音組合
//   （letter-a-short、pattern-a_e、blend-sh…）；子音字母只在規則本身就是那個子音時才算（-ll、-ck、軟 c、軟 g、-dge）。算不出來就是空的（例：高頻字、多音節長字）。
const CONS_RULE = { '-ll': 'letter-l', '-ss': 'letter-s', '-ff': 'letter-f', '-ck': 'letter-k', '軟 c 唸 /s/': 'letter-s', '軟 g 唸 /dʒ/': 'letter-j', '-dge': 'letter-j' };
const TARGET = id => /^(pattern|blend)-/.test(id) || /^letter-[aeiou]-short$/.test(id);
function groupSoundsOf(L, unitWords) {
  const out = {};
  for (const rule of [...new Set(unitWords.filter(x => x[2] === 'core').map(x => x[1]))]) {
    const ws = unitWords.filter(x => x[1] === rule && x[2] === 'core').map(x => x[0]);
    if (/^字母 /.test(rule)) { out[rule] = [`letter-${rule.slice(3).toLowerCase()}`]; continue; }
    const cnt = new Map(); let n = 0;
    for (const w of ws) { const c = chunksOf(L.n, w); if (!c) continue; n++; for (const id of new Set(c.map(x => x[1]))) cnt.set(id, (cnt.get(id) || 0) + 1); }
    out[rule] = n ? [...cnt].filter(([id, k]) => k / n >= 0.6 && (TARGET(id) || CONS_RULE[rule] === id)).map(([id]) => id) : [];
  }
  return out;
}
const activityWords = sk => [...(sk.swap || []).map(x => x[0]), ...((sk.sort && sk.sort.cats) || []).flatMap(c => c[1])];
// 陌生字：還沒在這一堂以前（含這一堂）教過的字
const taughtBy = (en, n) => { const o = OWNER.get(en.toLowerCase()); return o !== undefined && o <= n; };

// ── 這一堂的字卡（先學、練習、挑戰都用這一批）──
function deckOf(L) {
  if (L.n <= 7) return [...L.letters].flatMap(c => (P12.B1W[c] || []).map(x => x[0]));
  if (L.n === 8) return Object.values(P12.B1W).map(ws => ws[0][0]);
  if (L.n === 16) return P12.SIGHT.slice();
  const core = CORE[L.n].slice(), sight = L.sight || [];
  if (L.n === 24) return [...sight, ...rr(L.review.map(n => CORE[n]), 7)];
  if (L.n === 38) return rr(L.review.map(n => CORE[n]), 13);
  if (L.n === 39) return rr(L.review.map(n => CORE[n]), 12);
  if (L.n === 40) return rr([17, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29, 30, 31, 33, 34, 35, 36, 37].map(n => CORE[n]), 19);
  return [...core, ...sight];
}

// ── 活動（照每一堂的教學目的，不是每堂都一樣）──
const SORT_SPELL = new Set(['aei', 'aiay', 'eeea', 'oo1', 'ii1', 'chtch', 'ngnk', 'gedge', 'aror', 'erirur', 'ouow', 'oioy', 'auaw', 'es', 'kck']);
const ONSET = { 25: ['bl', 'cl', 'fl', 'gl', 'pl', 'sl', 'br', 'cr', 'dr', 'fr', 'gr', 'pr', 'tr'], 26: ['st', 'sp', 'sk', 'sn', 'sw', 'sm'], 27: ['sh', 'ch', 'th', 'wh'] };
const CODA = { 26: ['nd', 'nt', 'mp', 'st', 'ft', 'lt', 'sk'], 27: ['sh', 'ch', 'tch', 'th'], 28: ['ng', 'nk'] };
const LETTER_ONLY = new Set(['x']);
function listenOf(L, deck) {
  const items = [];
  if (L.n <= 8) {
    const letters = [...(L.n === 8 ? 'abcdefghijklmnopqrstuvwyz' : L.letters)].filter(c => !LETTER_ONLY.has(c));
    const per = letters.map(c => (P12.B1W[c] || []).map(x => [x[0], c, 's']));
    return { items: rr(per.map(p => p.map(x => x.join('/'))), 12).map(s => s.split('/')), opts: letters, kind: 'letter' };
  }
  if (L.n <= 15) {
    for (const en of deck) { const s = chunksRule(en); if (s && !VOW.includes(s[0][0]) && s[0][0].length === 1) items.push([en, s[0][0], 's']); }
    return items.length >= 2 ? { items, opts: [...new Set(items.map(x => x[1]))], kind: 'first' } : null;
  }
  const on = ONSET[L.n] || [], co = CODA[L.n] || [];
  if (!on.length && !co.length) return null;
  for (const en of [...deck, ...(L.fam || []).flatMap(f => f[1])]) {
    if (items.some(x => x[0] === en)) continue;
    const s = on.slice().sort((a, b) => b.length - a.length).find(p => en.startsWith(p));
    const e = co.slice().sort((a, b) => b.length - a.length).find(p => en.endsWith(p));
    if (s && (!e || items.length % 2 === 0 || !co.length)) items.push([en, s, 's']); else if (e) items.push([en, e, 'e']);
    if (items.length >= 12) break;
  }
  return items.length >= 2 ? { items, opts: [...new Set([...on, ...co])], kind: 'cluster' } : null;
}
function chainOf(L) {
  const apart = (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
  let best = [];
  for (const lad of L.ladders || []) for (let i = 0; i < lad.length; i++) {
    const run = [lad[i]];
    for (let j = i + 1; j < lad.length && apart(lad[j - 1], lad[j]) && ZH[lad[j]]; j++) run.push(lad[j]);
    if (run.length > best.length && ZH[lad[i]]) best = run;
  }
  return best.length >= 3 ? best.slice(0, PER + 1) : null;
}
function sortOf(L) {
  const s = (L.sorts || [])[0];
  if (L.n === 15) return { id: 'kck', title: 'c、k 還是 ck？', mode: 'spell', cats: ['c', 'k', 'ck'].map(c => [c, L.kitems.filter(x => x[1] === c).map(x => x[0])]) };
  if (!s) return null;
  return { id: s.id, title: s.title, mode: SORT_SPELL.has(s.id) ? 'spell' : 'read', cats: s.cats.map(([lab, ws]) => [lab, ws.filter(w => ZH[w])]) };
}
// 口語音節（唸音節，不是拼字切塊）＝唸的拍子：照原課程的聽音拍節 BEATS（src/shared/beats.json，照字典，和 VocabMaster 的唸音切法一樣：ba-na-na、fa-mi-ly）。
//   拆音節那一站只考聽到幾拍。原課程的 SYL3／SPLIT 是「拼讀規則的切法」（ba|nan|a、fam|i|ly、cam|el：判斷母音唸長還是短用），
//   不是唸的拍子，所以另外放 ruleChunks，給「拼字切塊（照拼讀規則切）」那一站（platform-11：以前兩種都叫口語音節）。
const beatsOf = en => { const b = BEATS[en]; const p = b ? b.split('-') : null; return p && p.join('').toLowerCase() === en.toLowerCase() ? p : null; };
const ruleOf = en => { const y = P35.SYL3[en] || (P35.SPLIT[en] && { p: P35.SPLIT[en].split('|') }); return y && y.p.join('').toLowerCase() === en.toLowerCase() ? y.p : null; };
function syllWordsOf(deck) {
  const out = [];
  for (const en of deck) { const sp = beatsOf(en), ru = ruleOf(en); if (sp && ru && sp.length >= 2 && sp.length === ru.length && ZH[en]) out.push(en); if (out.length >= 8) break; }
  return out.length >= 2 ? out : null;
}
function rescueOf(L) {
  let tr = (L.trans || []).filter(w => !/\|/.test(w));
  if (L.n === 24) tr = [17, 18, 19, 20, 21, 22, 23].map(n => byN[n].trans[PER]).filter(Boolean);
  if (L.n === 38) tr = L.review.map(n => byN[n].trans[PER + 1] || byN[n].trans[PER]).filter(Boolean);
  if (L.n === 40) tr = [33, 34, 35, 36, 37].flatMap(n => byN[n].trans.slice(PER)).filter(Boolean);
  const ok = tr.filter(w => chunksOf(L.n >= 17 ? 17 : L.n, w));
  const fresh = ok.filter(w => !taughtBy(w, L.n));   // 已經教過的字不算陌生字
  return fresh.length >= 2 ? fresh.slice(0, 8).map(w => [w, ZH[w] || '']) : null;
}

const WHY = {
  name: '第 2 段以後不再練字母名和字母音的分別',
  listen1: '這一堂練的是母音拼法、音節或長字，不練開頭、結尾是哪個字母',
  blend1: '第 1 段先認字母和字母音，拼讀列車從第 9 堂開始',
  swap1: '第 1 段先認字母和字母音，換音列車從第 9 堂開始',
  blendSight: '高頻字不照拼讀規則，整個字記，不一個音一個音拼',
  blendLong: '這一堂是多音節長字，用「拆音節」和「長字聽寫」練，不一個音一個音拼',
  swap: '原課程這一堂沒有換字梯（換一個字母變新字的字串）',
  sort: '原課程這一堂沒有拼法分類',
  syll: '這一堂的字都只唸一拍（一個口語音節）',
  cut: '這一堂沒有要照拼讀規則切開的長字（拼字切塊從開音節、雙音節的字開始）',
  dict1: '第 1 段還在認字母；默寫 a～z 寫在紙上，原課程頁老師改',
  check1: '第 1 段還沒開始拼字，陌生字救援從第 9 堂開始',
  check16: '這一堂的新字遷移是讀句子，留在原課程頁（老師帶讀）',
};
const NOT_MIGRATED = {
  write: ['寫字板（描寫大小寫）', '手寫要紙筆或觸控筆，新平台沒有寫字板；留在原課程頁'],
  match: ['連連看', '換成課程練習的「翻牌配對」（同一批字）'],
  sents: ['讀句子', '句子朗讀要老師聽，留在原課程頁；新平台只用整個字'],
  test1: ['第 1 段過關測驗', '老師一對一打分、老師端過關紀錄，留在原課程頁'],
  test2: ['第 2 段過關測驗', '老師打分、老師端過關紀錄，留在原課程頁'],
  test3: ['第 3 段過關測驗', '老師打分、老師端過關紀錄，留在原課程頁'],
  test4: ['第 4 段過關測驗', '老師打分、老師端過關紀錄，留在原課程頁'],
  test5: ['期末過關測驗', '老師打分、老師端過關紀錄，留在原課程頁'],
  sounds: ['聲音卡（口型提示）', '聲音卡用 Phonicademy 音檔，授權只給原課程頁；新平台等授權真人錄音'],
  confuse: ['易混字母（b／d、p／q）', '要看字形、空中書寫，留在原課程頁'],
  transS: ['句子新字遷移', '讀句子，留在原課程頁'],
};
const MAP = { cards: '先學單字', flash: '先學單字／圖卡', letters: '字母名還是字母音', hearL: '字母音辨識', listen: '課程練習：聽音選圖／選意思', hearP: '課程練習：聽音選圖／選意思',
  spell: '課程練習：打字拼字', blend: '拼讀列車', ladder: '換音列車', dict: '聽寫', transfer: '陌生字救援', sort: '拼法分類', syll: '拆音節（口語音節：聽到幾拍）＋拼字切塊（照拼讀規則切）', kspell: '拼法分類（c、k、ck）', sight: '先學單字（高頻字）' };

function build(L) {
  const words = ownWords(L);
  const deck = deckOf(L).filter((w, i, a) => a.indexOf(w) === i && ZH[w]);
  const kind = L.n <= 8 ? 'letters' : L.n === 16 || L.n === 24 ? 'sight-review' : L.n <= 15 ? 'cvc' : L.n <= 23 ? 'vowel' : L.n <= 28 ? 'cluster' : L.n <= 31 ? 'spelling-chunk' : L.n === 32 ? 'review' : L.n <= 37 ? 'syllable' : 'review';
  const sk = {}, off = {};
  if (L.n <= 8) sk.name = { letters: L.n === 8 ? 'abcdefghijklmnopqrstuvwxyz' : L.letters }; else off.name = WHY.name;
  const li = listenOf(L, deck); if (li) sk.listen = li; else off.listen = WHY.listen1;
  const longWords = L.n >= 33 && L.n !== 38;
  const bl = L.n <= 8 || L.n === 16 || longWords ? [] : deck.filter(w => { const s = chunksOf(L.n, w); return s && w.length <= 7 && !(L.sight || []).includes(w); });
  if (bl.length >= 2) sk.blend = bl; else off.blend = L.n <= 8 ? WHY.blend1 : L.n === 16 ? WHY.blendSight : longWords ? WHY.blendLong : WHY.blendSight;
  const ch = L.n >= 9 ? chainOf(L) : null; if (ch) sk.swap = ch.map(w => [w, ZH[w]]); else off.swap = L.n <= 8 ? WHY.swap1 : WHY.swap;
  const so = sortOf(L); if (so) sk.sort = so; else off.sort = WHY.sort;
  const sy = L.n >= 23 ? syllWordsOf([...deck, ...(L.fam || []).flatMap(f => f[1])].filter((w, i, a) => a.indexOf(w) === i)) : null;
  if (sy) { sk.syll = sy.map(en => ({ en, spokenSyllables: beatsOf(en) })); sk.cut = sy.map(en => ({ en, ruleChunks: ruleOf(en) })); } else { off.syll = WHY.syll; off.cut = WHY.cut; }
  if (L.n >= 9) sk.dict = deck.slice(); else off.dict = WHY.dict1;
  const re = L.n >= 9 ? rescueOf(L) : null; if (re) sk.check = re; else off.check = L.n <= 8 ? WHY.check1 : WHY.check16;
  // 拼字切塊表（第 17～40 堂）：英文 → 「拼法:聲音ID|…」
  const spellingChunks = {};
  if (L.n >= 17) for (const w of [...deck, ...(sk.blend || []), ...(sk.check || []).map(x => x[0]), ...(sk.swap || []).map(x => x[0])]) { const s = chunksOf35(w); if (s) spellingChunks[w] = encode(s); }
  const unitWords = unitWordsOf(L, deck, sk.check);
  for (const en of activityWords(sk)) { const k = en.toLowerCase(); if (!unitWords.some(x => x[0].toLowerCase() === k) && OWNER.has(k) && !(sk.check || []).some(x => x[0].toLowerCase() === k)) unitWords.push([RULE.get(k)[0], '本堂活動字', roleOf(L, RULE.get(k)[0], '本堂活動字')]); }
  const groupSounds = groupSoundsOf(L, unitWords);
  const notMigrated = (L.acts || []).filter(a => NOT_MIGRATED[a]).map(a => NOT_MIGRATED[a]);
  if (L.transS && L.transS.length && !notMigrated.some(x => x[0] === NOT_MIGRATED.transS[0])) notMigrated.push(NOT_MIGRATED.transS);
  const mapped = (L.acts || []).filter(a => MAP[a]).map(a => MAP[a]);
  return { n: L.n, seg: Math.floor((L.n - 1) / 8), title: TITLES[L.n - 1].t, goal: L.goal || '', kind, words, unitWords, groupSounds, deck, skills: sk, off, spellingChunks, acts: L.acts || [], mapped: [...new Set(mapped)], notMigrated };
}

const built = ALL.map(build);
if (built.length !== 40 || built.some((x, i) => x.n !== i + 1)) throw new Error('要剛好 40 堂');
fs.mkdirSync(OUT, { recursive: true });
for (let s = 0; s < 5; s++) {
  const part = built.filter(x => x.seg === s);
  const body = part.map(x => '  {\n' + Object.entries(x).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n') + '\n  },').join('\n');
  fs.writeFileSync(path.join(OUT, `seg${s + 1}.mjs`), `// 百宏自然拼讀第 ${s * 8 + 1}～${s * 8 + 8} 堂（由 tools/import-phonics.cjs 從 YenYu-bot/bhcs-phonics 產生，不要直接改）。\n// 字表、規則、教學目標是百宏自己的課程；沒有任何聲音檔。\nexport default [\n${body}\n];\n`);
}
// 盤點表
const SK = { name: '字母名還是字母音', listen: '字母音辨識／開頭結尾', blend: '拼讀列車（拼字切塊）', swap: '換音列車', sort: '拼法分類', syll: '拆音節（口語音節：聽到幾拍）', cut: '拼字切塊（照拼讀規則切）', dict: '聽寫', check: '陌生字救援（拼字切塊）' };
const rows = built.map(x => {
  const on = Object.keys(x.skills).map(k => SK[k]).join('、');
  const offs = Object.entries(x.off).filter(([k]) => !(x.n >= 9 && k === 'name')).map(([k, v]) => `${SK[k]}：${v}`).join('；');
  const rc = r => x.unitWords.filter(w => w[2] === r).length, roles = `${rc('core')}／${rc('contrast')}／${rc('review')}／${rc('exception')}／${(x.skills.check || []).length}`;
  return `| ${x.n} | ${x.title} | ${x.goal.replace(/\|/g, '／')} | ${x.words.length} | ${x.unitWords.length} | ${roles} | ${x.deck.length} | ${on} | ${offs || '—'} | ${x.notMigrated.map(([a, b]) => `${a}（${b}）`).join('；') || '—'} |`;
});
const total = built.reduce((a, x) => a + x.words.length, 0);
fs.writeFileSync(DOC, `# 百宏自然拼讀 40 堂：新平台盤點表

由 \`node tools/import-phonics.cjs <bhcs-phonics>\` 產生（不要直接改）。來源：YenYu-bot/bhcs-phonics 的 \`src/p12/d.json\`（第 1～16 堂）、\`src/p35/data3.js\`（第 17～40 堂）、\`shared/lessons.js\`（堂名）。只搬字表、規則、教學目標；**沒有搬任何聲音**（Phonicademy 音檔只留在原課程頁）。

- 字庫：${total} 個字，一個字一筆（同一個 ID），紀錄放在第一次出現的那一堂（「家」），分成 5 本課本「百宏自然拼讀 第 N 段」，每堂一個單元。課程練習、今日任務、自然拼讀都用同一筆。
- 單元引用單字 ID（多對多，\`unit.groups\`）：一個字可以屬於好幾個單元，所以每一堂的單元都有這一堂全部的字（拼法組、字母圖卡字、對比組、高頻字、字卡、這一堂換音和拼法分類用到的字），不複製單字；這一堂的陌生字（新字遷移）不放進單元。複習堂的字照它原本那一段分組（「複習第 N 段」）。學生看得到的字＝分派給自己班的課程的單元裡有的字。
- 「家在這一堂的字」：紀錄放在這一堂的字（舊版單元只有這些，所以第 1～8、24、38～40 堂的字卡有字不在課程練習裡）；「單元字數」：課程練習這一堂看得到的字。
- 字卡：每堂的「必教字」照原課程 \`src/shared/quest.js\` 的 coreOf（每組輪流挑、有圖的先挑、最多 8 個）；第 1～8 堂是字母圖卡字，第 16、24、32、33 堂加上高頻字，複習堂（24、38、39、40）從複習的那幾堂輪流挑（第 40 堂原課程是老師過關測驗，抽字規則是百宏自編）。
- 活動：照每堂目的選，不是每堂一樣。字母音、子音組合、母音拼法的聲音只走授權錄音清單（目前是空的），用到的題目只能練習、不計成績；拼法分類、拆音節（只考聽到幾拍）、拼字切塊（照拼讀規則切）、聽寫、換音列車只用整個字（瀏覽器語音）或不用聲音，可以計分。拆音節的口語音節照原課程的聽音拍節（\`src/shared/beats.json\`，和 VocabMaster 的唸音切法一樣）；原課程的拼讀規則切法（\`SYL3\`／\`SPLIT\`，ba｜nan｜a）另外一站，標拼字切塊，不叫音節。
- 角色（platform-12 資料契約，\`docs/platform-data-contract.md\`）：單元裡每個字恰好一個角色，只有必學字算本課通關；照原課程的標記換算（規則組的字＝必學、「對比」＝對比、前面教過又用在本堂活動的字＝複習、YenYu 指定的字＝例外或對比），不刪字。未見挑戰＝陌生字救援的字，不在字表裡（答完才看得到拼法）。
- 老師投影、老師過關紀錄、過關測驗留在原課程頁（bhcs-phonics），不搬。

| 堂 | 堂名 | 教學目標 | 家在這一堂的字 | 單元字數 | 角色：必學／對比／複習／例外／未見挑戰 | 字卡字數 | 有的活動 | 沒有的活動與原因 | 原課程沒搬的活動與原因 |
|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}
`);
console.log(`40 堂，字庫 ${total} 字 → ${path.relative(REPO, OUT)}/seg1～5.mjs、${path.relative(REPO, DOC)}`);
