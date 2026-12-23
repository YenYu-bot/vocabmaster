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

export const COURSES = Object.freeze([
  { id: 'cS', name: '合成共用 Unit 0', classIds: ['demo-A', 'demo-B'], sortOrder: 0 },
  { id: 'cA1', name: '合成 A 課本 Unit 1', classIds: ['demo-A'], sortOrder: 1 },
  { id: 'cA2', name: '合成 A 課本 Unit 2', classIds: ['demo-A'], sortOrder: 2 },
  { id: 'cB1', name: '合成 B 課本 Unit 1', classIds: ['demo-B'], sortOrder: 1 },
  { id: 'cX', name: '合成 C 班專用', classIds: ['demo-C'], sortOrder: 1 },
]);

const W = (cid, en, zh, pos, ex) => ({ id: 'w-' + cid + '-' + en, cid, en, zh, pos, ...(ex ? { ex } : {}) });
export const WORDS = Object.freeze([
  W('cS', 'star', '星星', 'n.', 'I see a star.'), W('cS', 'kite', '風箏', 'n.'),
  W('cA1', 'cat', '貓', 'n.', 'The cat is on the mat.'), W('cA1', 'hat', '帽子', 'n.'), W('cA1', 'map', '地圖', 'n.'),
  W('cA1', 'bag', '包包', 'n.'), W('cA1', 'sun', '太陽', 'n.', 'The sun is hot.'), W('cA1', 'apple', '蘋果', 'n.', 'I like the red apple.'),
  W('cA1', 'basket', '籃子', 'n.'), W('cA1', 'rabbit', '兔子', 'n.'),
  W('cA2', 'pen', '筆', 'n.'), W('cA2', 'cup', '杯子', 'n.'), W('cA2', 'panda', '貓熊', 'n.'),
  W('cA2', 'pencil', '鉛筆', 'n.'), W('cA2', 'robot', '機器人', 'n.'), W('cA2', 'fish', '魚', 'n.'),
  W('cB1', 'dog', '狗', 'n.'), W('cB1', 'frog', '青蛙', 'n.'), W('cB1', 'bed', '床', 'n.'),
  W('cB1', 'box', '盒子', 'n.'), W('cB1', 'melon', '甜瓜', 'n.'), W('cB1', 'pizza', '披薩', 'n.'),
  W('cB1', 'pillow', '枕頭', 'n.'), W('cB1', 'water', '水', 'n.'),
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
