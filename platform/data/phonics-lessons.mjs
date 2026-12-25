// 百宏自然拼讀 40 堂的資料（盤點＋字庫）。內容在 data/phonics/seg1～5.mjs，由 tools/import-phonics.cjs 從 YenYu 自己公開的課程
// YenYu-bot/bhcs-phonics 產生：字表、規則組、教學目標、必教字、每堂適合的活動和沒有的原因、原課程沒搬的活動。沒有任何聲音檔。
// 字庫：每個字只有一筆（ID＝phonicsWordId(英文)），紀錄放在第一次出現的那一堂（word.cid、word.unit＝它的「家」），分成 5 本課本（每段一本）、每堂一個單元（unit.lesson＝堂次）。
// 單元引用單字 ID（多對多，unit.groups＝[{rule, wordIds}]）：一個字可以屬於好幾個單元（例：第 1 堂的 apple 家在第 9 堂、第 38 堂複習前幾段的字），
//   所以每一堂的單元都有這一堂全部的字（L.unitWords），不複製單字、不改 ID；學生看得到的字＝分派給自己班的課程的單元裡有的字（features/course-words.mjs）。
// 正式版：這 5 本是 VocabMaster 的課程（vm_courses／vm_words），由主管分派給班級；合成資料先用 phonicsCourses()／phonicsWords() 建出來。
import S1 from './phonics/seg1.mjs';
import S2 from './phonics/seg2.mjs';
import S3 from './phonics/seg3.mjs';
import S4 from './phonics/seg4.mjs';
import S5 from './phonics/seg5.mjs';

const freeze = x => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
export const PHONICS_DATA = freeze([...S1, ...S2, ...S3, ...S4, ...S5]);
if (PHONICS_DATA.length !== 40 || PHONICS_DATA.some((L, i) => L.n !== i + 1)) throw new Error('phonics data must have lessons 1–40');
export const phonicsLesson = n => PHONICS_DATA[n - 1] || null;

export const PHONICS_COURSE_PREFIX = 'ph';
export const phonicsCourseId = seg => `${PHONICS_COURSE_PREFIX}${seg + 1}`;
export const phonicsUnitId = n => `L${n}`;
export const phonicsWordId = en => 'w-ph-' + String(en).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const isPhonicsCourse = c => !!c && new RegExp(`^${PHONICS_COURSE_PREFIX}[1-5]$`).test(c.id);

// 這一堂的字卡（必教字）的單字 ID
export const deckIds = n => (phonicsLesson(n)?.deck || []).map(phonicsWordId);

// 拼字切塊表（不是音節）：英文 → [{g＝這一塊的拼法, id＝它的聲音}]（第 17～40 堂的字，L.spellingChunks；第 1～16 堂的短母音字用規則切，見 features/phonics-sounds.mjs）。
// 口語音節（唸音節，唸的拍子）是另一回事：拆音節那一站的 skills.syll＝[{en, spokenSyllables}]（原課程的聽音拍節，只考聽到幾拍），字卡上的唸音節用 modules/syllables.js（VocabMaster 的切法，兩者一樣）。
// 原課程的拼讀規則切法（ba|nan|a，判斷母音長短用）放在 skills.cut＝[{en, ruleChunks}]，是「拼字切塊（照拼讀規則切）」那一站，不叫音節。
const CHUNKS = new Map();
for (const L of PHONICS_DATA) for (const [en, s] of Object.entries(L.spellingChunks || {})) CHUNKS.set(en.toLowerCase(), s);
export function spellingChunksOf(en) {
  const s = CHUNKS.get(String(en || '').toLowerCase());
  return s ? s.split('|').map(x => { const k = x.lastIndexOf(':'); return { g: x.slice(0, k), id: x.slice(k + 1) }; }) : null;
}

// 合成資料用：5 本課本（每段一本），classIds 由呼叫的地方給
const SEG_NAMES = ['字母大小寫與常見發音', '短母音 CVC', '長母音、字尾 e、CVVC、CVCV', '混合子音、字尾整塊、CVC 翻回', '總複習、長字聽寫'];
export function phonicsCourses(classIdsBySeg, sortBase = 10) {
  return SEG_NAMES.map((name, seg) => ({ id: phonicsCourseId(seg), name: `百宏自然拼讀 第 ${seg + 1} 段`, desc: name, classIds: (classIdsBySeg[seg] || []).slice(), sortOrder: sortBase + seg,
    units: PHONICS_DATA.filter(L => L.seg === seg).map(lessonUnit) }));
}
// 這一堂單元的拼法組：[{rule, wordIds, sounds}]，照 L.unitWords 的順序（同一個規則放在一起）；sounds＝這一組的目標聲音（L.groupSounds，匯入工具從字算的）
export function unitGroups(L) {
  const out = [];
  for (const [en, rule] of L.unitWords || []) { let g = out.find(x => x.rule === rule); if (!g) out.push(g = { rule, wordIds: [], sounds: (L.groupSounds?.[rule] || []).slice() }); g.wordIds.push(phonicsWordId(en)); }
  return out;
}
// platform-12 資料契約（features/contract/lesson.mjs）：這一堂的單元定義——每個字的角色、目標、聲音、規則、活動、通關條件、未見挑戰字。
//   活動＝這一堂開的挑戰站（順序照 features/phonics-route.mjs SKILLS）；通關＝這些站都做完（照原本「每一站做完算完成」），只算必學字；
//   minRate（必學字第一次答對率門檻）原課程沒有寫，先是 null，等老師設定。
export const STATION_ORDER = Object.freeze(['name', 'listen', 'blend', 'swap', 'sort', 'syll', 'cut', 'dict', 'check']);
export function lessonUnit(L) {
  const groups = unitGroups(L), roles = {};
  for (const [en, , role] of L.unitWords || []) roles[phonicsWordId(en)] = role || 'core';
  const coreRules = [...new Set((L.unitWords || []).filter(x => (x[2] || 'core') === 'core').map(x => x[1]))];
  const activities = STATION_ORDER.filter(id => L.skills[id]);
  return { id: phonicsUnitId(L.n), name: `第 ${L.n} 堂 ${L.title}`, lesson: L.n, groups, roles,
    goal: L.goal || '', sounds: [...new Set(groups.filter(g => coreRules.includes(g.rule)).flatMap(g => g.sounds))], rules: coreRules,
    activities, pass: { stations: activities.slice(), words: 'core', minRate: null }, challenge: (L.skills.check || []).map(x => x[0]) };
}
export function phonicsWords() {
  return PHONICS_DATA.flatMap(L => L.words.map(([en, zh, rule]) => ({ id: phonicsWordId(en), cid: phonicsCourseId(L.seg), en, zh, unit: phonicsUnitId(L.n), rule })));
}

// 盤點（給測試、畫面、docs/platform-phonics-inventory.md 用）：每一堂的目標、字數、有的活動、沒有的活動和原因、原課程沒搬的部分
export function inventory() {
  return PHONICS_DATA.map(L => ({ n: L.n, title: L.title, goal: L.goal, kind: L.kind, words: L.words.length, unitWords: (L.unitWords || []).length, deck: L.deck.length,
    skills: Object.keys(L.skills), off: { ...L.off }, notMigrated: L.notMigrated.map(([a, b]) => ({ what: a, why: b })), mapped: L.mapped.slice() }));
}
