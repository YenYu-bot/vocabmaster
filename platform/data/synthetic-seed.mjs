// 合成資料（全部自編，不是任何教材）。形狀照 VocabMaster：vm_classes、vm_class_settings、vm_courses、vm_words、vm_users。
// 三個合成學生：甲只在 A 班、乙只在 B 班、丙同時在 A、B 兩班。另有一門只分派給 C 班的課程，用來測「看不到別班的課」。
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
  { id: 'cS', name: '合成共用課本', classIds: ['demo-A', 'demo-B'], sortOrder: 0, units: [{ id: 'u0', name: 'Unit 0' }] },
  { id: 'cA1', name: '合成 A 課本 1', classIds: ['demo-A'], sortOrder: 1, units: [{ id: 'u1', name: 'Unit 1', lesson: 9 }, { id: 'u2', name: 'Unit 2' }] },
  { id: 'cA2', name: '合成 A 課本 2', classIds: ['demo-A'], sortOrder: 2, units: [{ id: 'u1', name: 'Unit 1' }, { id: 'u2', name: 'Unit 2' }] },
  { id: 'cB1', name: '合成 B 課本 1', classIds: ['demo-B'], sortOrder: 1, units: [{ id: 'u1', name: 'Unit 1' }, { id: 'u2', name: 'Unit 2' }] },
  { id: 'cX', name: '合成 C 班專用', classIds: ['demo-C'], sortOrder: 1 },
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
]);

export const ACCOUNTS = Object.freeze([
  { id: 'demo-s1', name: '合成同學甲', classes: ['demo-A'] },
  { id: 'demo-s2', name: '合成同學乙', classes: ['demo-B'] },
  { id: 'demo-s3', name: '合成同學丙', classes: ['demo-A', 'demo-B'] },
]);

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
    const ks = ['star', 'kite'].map(e => id('cS', e)).concat(['dog', 'frog', 'bed'].map(e => id('cB1', e)));
    return { ...base, score: 80, known: knownOf(ks),
      sr: {
        ['demo-B_' + id('cS', 'star')]: at(today, 4, 6), ['demo-B_' + id('cS', 'kite')]: at(today, 4, 6),
        ['demo-B_' + id('cB1', 'dog')]: at(today, 1, 0), ['demo-B_' + id('cB1', 'frog')]: at(today, 2, 0),
        ['demo-B_' + id('cB1', 'bed')]: { level: 5, grad: true, gradDate: dayShift(today, -70), nextDate: dayShift(today, -10) },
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
  return null;
}
