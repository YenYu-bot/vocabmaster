// 成就與怪物圖鑑（純函式）。定義照 VocabMaster app.js 的 ACHIEVEMENTS、goalBadge、earnAchievements、getEarnedAchievements，
// 圖鑑照 monsterDex、dexKinds、dexDefeats（BATTLE_MONSTERS 的 15 種怪，'dex:<圖檔名>:<第一次打倒>:<次數>' 存在 achievements 陣列裡）。
// id、名稱、說明、門檻都不改，已經拿到的成就（u.achievements）照樣保留。
import { streakDays, doneDayCount } from '../../modules/daily-task.js';

// 怪物圖鑑：只讀 VocabMaster 打怪留下的紀錄（新平台的單元闖關不寫圖鑑）
export const MONSTERS = Object.freeze([
  ['slime', '史萊姆'], ['goblin', '哥布林'], ['skeleton', '骷髏兵'], ['bat', '蝙蝠'], ['spider', '毒蜘蛛'], ['gargoyle', '石像鬼'], ['orc', '半獸人'],
  ['ghost', '幽靈'], ['mermaid', '人魚妖'], ['fire', '火元素'], ['ice_giant', '冰巨人'], ['thunderbird', '雷鳥'], ['dark_knight', '暗黑騎士'], ['dragon', '惡龍'], ['demon_lord', '魔王'],
].map(([key, name]) => Object.freeze({ key, name })));
const DEX = 'dex:';
const isDex = a => typeof a === 'string' && a.startsWith(DEX);
export function monsterDex(u) {
  const dex = {};
  (u?.achievements || []).filter(isDex).forEach(a => { const [, key, first, n] = a.split(':'); if (key) dex[key] = { first: first || '', n: Math.max(1, parseInt(n, 10) || 1) }; });
  return dex;
}
export const dexKinds = u => { const d = monsterDex(u); return MONSTERS.filter(m => d[m.key]).length; };
export const dexDefeats = u => Object.values(monsterDex(u)).reduce((n, e) => n + e.n, 0);

const learned = u => Object.keys(u.known || {}).length;
const goal = a => ({ ...a, check: (u, o) => a.prog(u, o) >= a.goal });
const LONG = [
  { id: 'days_100', icon: '📅', name: '百日修行', desc: '累積 100 天完成每日任務', goal: 100, label: '已完成', unit: '天', prog: u => doneDayCount(u) },
  { id: 'streak_60', icon: '⚡', name: '六十天不間斷', desc: '連續 60 天完成每日任務', goal: 60, label: '目前連續', unit: '天', prog: (u, o) => streakDays(u, o.today) },
  { id: 'streak_100', icon: '👑', name: '百日連勝', desc: '連續 100 天完成每日任務', goal: 100, label: '目前連續', unit: '天', prog: (u, o) => streakDays(u, o.today) },
  { id: 'words_1000', icon: '🚀', name: '千字達人', desc: '學習 1000 個單字', goal: 1000, label: '已學', unit: '個字', prog: learned },
  { id: 'words_2000', icon: '🏰', name: '兩千字大師', desc: '學習 2000 個單字', goal: 2000, label: '已學', unit: '個字', prog: learned },
  { id: 'grad_100', icon: '🧠', name: '百字畢業', desc: '100 個字複習到畢業', goal: 100, label: '已畢業', unit: '個字', prog: u => Object.values(u.sr || {}).filter(e => e?.grad).length },
  { id: 'score_1000', icon: '💵', name: '千分富翁', desc: '累積 1000 分', goal: 1000, label: '已累積', unit: '分', prog: u => u.score || 0 },
  { id: 'score_3000', icon: '🏦', name: '積分大亨', desc: '累積 3000 分', goal: 3000, label: '已累積', unit: '分', prog: u => u.score || 0 },
  { id: 'monsters_50', icon: '⚔️', name: '怪物獵人', desc: '打怪通關，累積打倒 50 隻怪物', goal: 50, label: '已打倒', unit: '隻', prog: dexDefeats },
  { id: 'dex_all', icon: '📖', name: '圖鑑全收集', desc: `打倒全部 ${MONSTERS.length} 種怪物`, goal: MONSTERS.length, label: '已收集', unit: '種', prog: dexKinds },
].map(a => goal({ ...a, long: true }));

// o：{ today, courseCount }（courseCount＝這個班的課程數，照 VocabMaster 的 AC.length）
export const ACHIEVEMENTS = Object.freeze([
  { id: 'first_day', icon: '🌱', name: '第一步', desc: '完成第一次每日任務', check: u => Object.values(u.daily_progress || {}).some(d => d?.quizDone) },
  { id: 'three_days', icon: '🔥', name: '三天連續', desc: '連續 3 天完成每日任務', check: (u, o) => streakDays(u, o.today) >= 3 },
  { id: 'seven_days', icon: '💪', name: '一週達人', desc: '連續 7 天完成每日任務', check: (u, o) => streakDays(u, o.today) >= 7 },
  { id: 'thirty_days', icon: '🏆', name: '月度冠軍', desc: '連續 30 天完成每日任務', check: (u, o) => streakDays(u, o.today) >= 30 },
  { id: 'first_course', icon: '📚', name: '課程達成', desc: '完成第一個課程所有單字', check: u => (u.completed_courses || []).length >= 1 },
  { id: 'all_courses', icon: '🎓', name: '全科達人', desc: '完成所有課程', check: (u, o) => o.courseCount > 0 && (u.completed_courses || []).length >= o.courseCount },
  { id: 'words_50', icon: '⭐', name: '初學者', desc: '學習 50 個單字', check: u => learned(u) >= 50 },
  { id: 'words_200', icon: '🌟', name: '進階學習者', desc: '學習 200 個單字', check: u => learned(u) >= 200 },
  { id: 'words_500', icon: '💎', name: '單字達人', desc: '學習 500 個單字', check: u => learned(u) >= 500 },
  { id: 'first_try', icon: '🏹', name: '一次過關', desc: '每日測驗第一次作答就全部答對，不用訂正', check: u => doneDayCount(u, true) >= 1 },
  goal({ id: 'perfect_quiz', icon: '🎯', name: '完美測驗', desc: '累積 5 天每日測驗第一次就全部答對', goal: 5, label: '已完成', unit: '天', prog: u => doneDayCount(u, true) }),
  { id: 'score_100', icon: '💰', name: '百分達人', desc: '累積 100 分', check: u => (u.score || 0) >= 100 },
  { id: 'score_500', icon: '🤑', name: '積分高手', desc: '累積 500 分', check: u => (u.score || 0) >= 500 },
  ...LONG,
].map(Object.freeze));

const opts = o => ({ today: o?.today, courseCount: o?.courseCount | 0 });

// 每個成就現在的狀態：已經存過（u.achievements）或現在達成都算完成；有目標的顯示進度（照 renderBadges）
export function achievementList(u, o) {
  const earned = new Set(u?.achievements || []), op = opts(o);
  return ACHIEVEMENTS.map(a => {
    const done = earned.has(a.id) || a.check(u || {}, op);
    return { ...a, done, n: a.goal && !done ? Math.min(a.prog(u || {}, op), a.goal) : null };
  });
}

// 新達成的成就 id（照 earnAchievements）：回傳要寫的 achievements 陣列，沒有新的回傳 null
export function earnAchievements(u, o) {
  const earned = new Set(u?.achievements || []), op = opts(o), fresh = ACHIEVEMENTS.filter(a => !earned.has(a.id) && a.check(u || {}, op));
  if (!fresh.length) return null;
  return { achievements: [...(u?.achievements || []), ...fresh.map(a => a.id)], fresh: fresh.map(a => a.name) };
}
