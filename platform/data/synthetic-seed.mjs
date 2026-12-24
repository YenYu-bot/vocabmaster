// 合成資料（全部自編，不是任何教材）。形狀照 VocabMaster：vm_classes、vm_class_settings、vm_courses、vm_words、vm_users。
// 合成學生：甲只在 A 班、乙只在 B 班、丙同時在 A、B 兩班；丁（A 班）、戊（B 班）是第 4 批加的，有前幾天的每日任務和考試紀錄，給老師端的進度、易錯字、考試紀錄用。
// 另有一門只分派給 C 班的課程，用來測「看不到別班的課」；一門沒分派給任何班的課程，只有主管能指派。
// 老師端（第 4 批）：合成老師 T1 負責 A 班、T2 負責 B 班，合成主管看全部（STAFF）。
// 自然拼讀（第 3 批）：課程單元的 lesson 把一批字接到第幾堂。第 9 堂（A 課本 1 Unit 1）只有 A 班有；第 10 堂（共用課本 Unit 3）兩班都有；
// 第 11 堂（A 課本 2 Unit 3）只有 A 班；第 12 堂（B 課本 1 Unit 3）只有 B 班。其他堂這一版沒有放字。
import { dayShift } from '../../modules/daily-task.js';

export const CLASSES = Object.freeze({
  'demo-A': { id: 'demo-A', level: '國小', grade: '合成 A 班', name: '合成 A 班' },
  'demo-B': { id: 'demo-B', level: '國小', grade: '合成 B 班', name: '合成 B 班' },
  'demo-C': { id: 'demo-C', level: '國中', grade: '合成 C 班', name: '合成 C 班' },
});

// 學習計畫：每日 10 字、新字最多 4 個（PLAN_LIMITS 允許的最小值，方便試玩和測試）
export const CLASS_SETTINGS = Object.freeze({
  'demo-A': { planTotal: 10, planNewMax: 4 },
  'demo-B': { planTotal: 10, planNewMax: 4 },
  'demo-C': { planTotal: 10, planNewMax: 4 },
});

// 一門課程＝一本課本（書背）。units 是這本的單元順序和名稱（選填）；單字用 unit、rule 標在哪個單元、哪個發音規則組（選填）。
// lesson：這個單元和自然拼讀第幾堂是同一批字（之後拼讀課用同一批單字 ID）。
export const COURSES = Object.freeze([
  { id: 'cS', name: '合成共用課本', classIds: ['demo-A', 'demo-B'], sortOrder: 0, units: [{ id: 'u0', name: 'Unit 0' }, { id: 'u3', name: 'Unit 3', lesson: 10 }] },
  { id: 'cA1', name: '合成 A 課本 1', classIds: ['demo-A'], sortOrder: 1, units: [{ id: 'u1', name: 'Unit 1', lesson: 9 }, { id: 'u2', name: 'Unit 2' }] },
  { id: 'cA2', name: '合成 A 課本 2', classIds: ['demo-A'], sortOrder: 2, units: [{ id: 'u1', name: 'Unit 1' }, { id: 'u2', name: 'Unit 2' }, { id: 'u3', name: 'Unit 3', lesson: 11 }] },
  { id: 'cB1', name: '合成 B 課本 1', classIds: ['demo-B'], sortOrder: 1, units: [{ id: 'u1', name: 'Unit 1' }, { id: 'u2', name: 'Unit 2' }, { id: 'u3', name: 'Unit 3', lesson: 12 }] },
  { id: 'cX', name: '合成 C 班專用', classIds: ['demo-C'], sortOrder: 1 },
  { id: 'cU', name: '合成未分派課本', classIds: [], sortOrder: 9 },
]);

const W = (cid, en, zh, pos, unit, rule, ex) => ({ id: 'w-' + cid + '-' + en, cid, en, zh, pos, ...(unit ? { unit } : {}), ...(rule ? { rule } : {}), ...(ex ? { ex } : {}) });
export const WORDS = Object.freeze([
  W('cS', 'star', '星星', 'n.', 'u0', '一拍', 'I see a star.'), W('cS', 'kite', '風箏', 'n.', 'u0', '一拍'),
  W('cA1', 'cat', '貓', 'n.', 'u1', '-at', 'The cat is on the mat.'), W('cA1', 'hat', '帽子', 'n.', 'u1', '-at'), W('cA1', 'map', '地圖', 'n.', 'u1', '-ap'),
  W('cA1', 'bag', '包包', 'n.', 'u1', '-ag'), W('cA1', 'sun', '太陽', 'n.', 'u1', '-un', 'The sun is hot.'), W('cA1', 'apple', '蘋果', 'n.', 'u2', '兩拍', 'I like the red apple.'),
  W('cA1', 'basket', '籃子', 'n.', 'u2', '兩拍'), W('cA1', 'rabbit', '兔子', 'n.', 'u2', '兩拍'),
  W('cA2', 'pen', '筆', 'n.', 'u1', '短 e'), W('cA2', 'cup', '杯子', 'n.', 'u1', '短 u'), W('cA2', 'panda', '貓熊', 'n.', 'u2', '兩拍'),
  W('cA2', 'pencil', '鉛筆', 'n.', 'u2', '兩拍'), W('cA2', 'robot', '機器人', 'n.', 'u2', '兩拍'), W('cA2', 'fish', '魚', 'n.', 'u1', '短 i'),
  W('cB1', 'dog', '狗', 'n.', 'u1', '-og'), W('cB1', 'frog', '青蛙', 'n.', 'u1', '-og'), W('cB1', 'bed', '床', 'n.', 'u1', '-ed'),
  W('cB1', 'box', '盒子', 'n.', 'u1', '-ox'), W('cB1', 'melon', '甜瓜', 'n.', 'u2', '兩拍'), W('cB1', 'pizza', '披薩', 'n.', 'u2', '兩拍'),
  W('cB1', 'pillow', '枕頭', 'n.', 'u2', '兩拍'), W('cB1', 'water', '水', 'n.', 'u2', '兩拍'),
  W('cX', 'zebra', '斑馬', 'n.'), W('cX', 'lion', '獅子', 'n.'),
  W('cU', 'owl', '貓頭鷹', 'n.'), W('cU', 'fox', '狐狸', 'n.'),
  // 自然拼讀第 10～12 堂的字（加在每本最後面，不影響原本「新字從最後學到的字往後接」的順序）。這幾個字都有自繪圖卡（data/pictures.mjs）。
  W('cS', 'peg', '衣夾', 'n.', 'u3', '短 e'), W('cS', 'nest', '鳥巢', 'n.', 'u3', '短 e'), W('cS', 'desk', '書桌', 'n.', 'u3', '短 e'), W('cS', 'belt', '皮帶', 'n.', 'u3', '短 e'),
  W('cA2', 'wig', '假髮', 'n.', 'u3', '短 i'), W('cA2', 'zip', '拉鍊', 'n.', 'u3', '短 i'), W('cA2', 'lid', '蓋子', 'n.', 'u3', '短 i'), W('cA2', 'sink', '水槽', 'n.', 'u3', '短 i'),
  W('cB1', 'mop', '拖把', 'n.', 'u3', '短 o'), W('cB1', 'cot', '行軍床', 'n.', 'u3', '短 o'), W('cB1', 'doll', '洋娃娃', 'n.', 'u3', '短 o'), W('cB1', 'pots', '鍋子（很多個）', 'n.', 'u3', '短 o'),
]);

// 自然拼讀每一堂另外要的內容（全部自編合成資料）：換音列車的字串、陌生字救援的字（沒在這一堂教過的字）。
// 這一堂教的字不放這裡，一律用課程單元（unit.lesson）裡的同一批單字 ID。陌生字救援的字只在拼讀出現，答完才顯示拼法、中文和圖。
const X = (en, zh) => ({ en, zh });
export const PHONICS_LESSONS = Object.freeze({
  9: { swap: [X('cat', '貓'), X('hat', '帽子'), X('mat', '墊子'), X('map', '地圖'), X('cap', '棒球帽')], rescue: [X('dam', '水壩'), X('tab', '標籤'), X('lad', '小伙子'), X('wag', '搖（尾巴）')] },
  10: { swap: [X('peg', '衣夾'), X('leg', '腿'), X('let', '讓'), X('net', '網子'), X('pet', '寵物')], rescue: [X('web', '蜘蛛網'), X('den', '洞穴'), X('vet', '獸醫'), X('hem', '衣服的摺邊')] },
  11: { swap: [X('wig', '假髮'), X('dig', '挖'), X('dip', '沾'), X('lip', '嘴唇'), X('lid', '蓋子')], rescue: [X('fin', '魚鰭'), X('kit', '工具組'), X('rib', '肋骨'), X('bib', '圍兜')] },
  12: { swap: [X('mop', '拖把'), X('top', '頂端'), X('hop', '跳'), X('hot', '熱的'), X('cot', '行軍床')], rescue: [X('jog', '慢跑'), X('sob', '啜泣'), X('nod', '點頭'), X('rod', '竿子')] },
});

export const ACCOUNTS = Object.freeze([
  { id: 'demo-s1', name: '合成同學甲', classes: ['demo-A'] },
  { id: 'demo-s2', name: '合成同學乙', classes: ['demo-B'] },
  { id: 'demo-s3', name: '合成同學丙', classes: ['demo-A', 'demo-B'] },
  { id: 'demo-s4', name: '合成同學丁', classes: ['demo-A'] },
  { id: 'demo-s5', name: '合成同學戊', classes: ['demo-B'] },
]);

// 老師端的合成帳號（照 VocabMaster vm_accounts：老師有 assignedClasses，主管 isSuper）。沒有密碼。
export const STAFF = Object.freeze([
  { id: 'demo-t1', name: '合成老師 T1', role: 'teacher', assignedClasses: ['demo-A'] },
  { id: 'demo-t2', name: '合成老師 T2', role: 'teacher', assignedClasses: ['demo-B'] },
  { id: 'demo-admin', name: '合成主管', role: 'admin', isSuper: true },
].map(Object.freeze));

const id = (cid, en) => 'w-' + cid + '-' + en;
const at = (today, lv, days) => ({ level: lv, nextDate: dayShift(today, days) });
const knownOf = list => Object.fromEntries(list.map(k => [k, true]));

// 第一次打開這個帳號時才建立；日期相對於當天，所以每天都有到期的複習可以試。
export function seedUser(uid, today) {
  const base = { score: 0, sr: {}, daily_progress: {}, quiz_stats: {}, notebook: [], known: {}, completed_courses: [] };
  if (uid === 'demo-s1') {
    const ks = ['star', 'kite'].map(e => id('cS', e)).concat(['cat', 'hat', 'map', 'bag', 'sun', 'apple'].map(e => id('cA1', e)));
    return { ...base, score: 120, known: knownOf(ks), notebook: [id('cA1', 'map')],
      quiz_stats: { [id('cA1', 'map')]: { attempts: 3, correct: 1 } },
      sr: {
        ['demo-A_' + id('cS', 'star')]: at(today, 3, 5), ['demo-A_' + id('cS', 'kite')]: at(today, 2, 2),
        ['demo-A_' + id('cA1', 'cat')]: at(today, 3, 3), ['demo-A_' + id('cA1', 'hat')]: at(today, 1, 0),
        ['demo-A_' + id('cA1', 'map')]: at(today, 2, 0), ['demo-A_' + id('cA1', 'bag')]: at(today, 0, 1),
        ['demo-A_' + id('cA1', 'sun')]: at(today, 1, -2), ['demo-A_' + id('cA1', 'apple')]: at(today, 1, 0),
      } };
  }
  if (uid === 'demo-s2') {
    const ks = ['star', 'kite', 'peg'].map(e => id('cS', e)).concat(['dog', 'frog', 'bed'].map(e => id('cB1', e)));
    return { ...base, score: 80, known: knownOf(ks),
      sr: {
        ['demo-B_' + id('cS', 'star')]: at(today, 4, 6), ['demo-B_' + id('cS', 'kite')]: at(today, 4, 6),
        ['demo-B_' + id('cB1', 'dog')]: at(today, 1, 0), ['demo-B_' + id('cB1', 'frog')]: at(today, 2, 0),
        ['demo-B_' + id('cB1', 'bed')]: { level: 5, grad: true, gradDate: dayShift(today, -70), nextDate: dayShift(today, -10) },
        // 有圖卡的字：今日任務、課程練習、自然拼讀第 10 堂看到的是同一個字、同一張圖
        ['demo-B_' + id('cS', 'peg')]: at(today, 1, 0),
      } };
  }
  if (uid === 'demo-s3') {
    const ks = [id('cS', 'star'), id('cA1', 'cat'), id('cA1', 'hat'), id('cB1', 'dog')];
    return { ...base, score: 200, known: knownOf(ks),
      sr: {
        // 同一個字在兩班各有自己的排程（key 不同）
        ['demo-A_' + id('cS', 'star')]: at(today, 1, 0), ['demo-B_' + id('cS', 'star')]: at(today, 3, 5),
        ['demo-A_' + id('cA1', 'cat')]: at(today, 1, 0), ['demo-A_' + id('cA1', 'hat')]: at(today, 2, 0),
        ['demo-B_' + id('cB1', 'dog')]: at(today, 1, 0),
      } };
  }
  if (uid === 'demo-s4') {
    const ks = ['star', 'kite'].map(e => id('cS', e)).concat(['cat', 'hat', 'map', 'bag', 'sun'].map(e => id('cA1', e)));
    return { ...base, score: 150, known: knownOf(ks), notebook: [id('cA1', 'sun')], achievements: ['first_day', 'dex:slime:' + dayShift(today, -20) + ':3', 'dex:bat:' + dayShift(today, -9) + ':1'],
      sr: Object.fromEntries(ks.map((k, i) => ['demo-A_' + k, at(today, 1 + (i % 3), 1 + i)])),
      daily_progress: history(today, 'demo-A', [[-1, 8, 6, ['map', 'sun'].map(e => id('cA1', e))], [-2, 8, 7, [id('cA1', 'map')]], [-3, 8, 8, []]]) };
  }
  if (uid === 'demo-s5') {
    const ks = ['star', 'kite'].map(e => id('cS', e)).concat(['dog', 'frog', 'bed', 'box'].map(e => id('cB1', e)));
    return { ...base, score: 60, known: knownOf(ks),
      sr: Object.fromEntries(ks.map((k, i) => ['demo-B_' + k, at(today, 1 + (i % 2), 2 + i)])),
      daily_progress: history(today, 'demo-B', [[-1, 8, 5, ['frog', 'box', 'dog'].map(e => id('cB1', e))], [-2, 8, 7, [id('cB1', 'frog')]]]) };
  }
  return null;
}

// 前幾天做完的每日任務（欄位照 today-task.mjs finishPatch）：[幾天前, 題數, 第一次答對, 第一次答錯的字]
function history(today, cid, days) {
  return Object.fromEntries(days.map(([d, total, okN, wrong]) => [cid + '_' + dayShift(today, d), { studyDone: true, quizStarted: true, quizDone: true,
    finalPct: Math.round(okN / total * 100), quizTotal: total, quizCorrect: okN, wrongWords: wrong, retries: wrong.length, mode: 'normal' }]));
}

// 本週起點分數（vm_rank 的 weekBase）：沒寫的人本週起點＝一開始的分數
export const RANK_WEEK_BASE = Object.freeze({ 'demo-s4': 120, 'demo-s5': 40 });

// 丁、戊前幾天的考試紀錄（一場一份，形狀照 features/exam-record.mjs）；第一次讀那個學生的考試紀錄時才放進去
export function seedExams(uid, nowMs) {
  const rec = (key, cid, courseId, range, total, correct, wrong, daysAgo) => [`${uid}_${key}`, { studentId: uid, classId: cid, courseId, range, total, correct, wrongIds: wrong, completedAt: nowMs - daysAgo * 86400000 }];
  if (uid === 'demo-s4') return Object.fromEntries([rec('SeedExamA1aaaaaa', 'demo-A', 'cA1', '合成 A 課本 1 Unit 1', 5, 3, [id('cA1', 'map'), id('cA1', 'sun')], 2)]);
  if (uid === 'demo-s5') return Object.fromEntries([rec('SeedExamB1bbbbbb', 'demo-B', 'cB1', '合成 B 課本 1 Unit 1', 5, 4, [id('cB1', 'frog')], 1)]);
  return {};
}
