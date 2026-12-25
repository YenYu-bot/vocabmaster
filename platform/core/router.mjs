// 網址 # 路由：#home、#today、#course、#phonics、#me、#login、#teacher（老師朗讀）、#staff（老師端，第 4 批）
export const NAV = Object.freeze([
  ['home', '🏠', '首頁'],
  ['today', '📅', '今日任務'],
  ['course', '📚', '課程練習'],
  ['phonics', '🚂', '自然拼讀'],
  ['me', '⭐', '我的學習'],
]);

// 老師端（老師、主管帳號登入才看得到；和學生畫面分開）
export const STAFF_NAV = Object.freeze([
  ['staff', '📋', '學生進度'],
  ['staff-wrong', '🧩', '易錯字'],
  ['staff-exams', '📝', '考試紀錄'],
  ['staff-courses', '📚', '課程指派'],
  ['staff-skills', '🚂', '拼讀技能'],
  // P2：報表、課程編輯（含文法題庫）、帳號（照 VocabMaster 管理端的學生、內容、管理三組）
  ['staff-reports', '📊', '報表'],
  ['staff-edit', '✏️', '課程編輯'],
  ['staff-accounts', '👥', '帳號'],
]);

export function parseHash(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split(/[-/]/).filter(Boolean);
  const [page = 'home', ...rest] = parts;
  return { page, rest };
}

export function navHtml(cur, withIcons, nav = NAV) {
  return nav.map(([id, ic, t]) => `<a href="#${id}" ${cur === id ? 'aria-current="page"' : ''}>${withIcons ? `<span aria-hidden="true">${ic}</span>` : ''}${t}</a>`).join('');
}
