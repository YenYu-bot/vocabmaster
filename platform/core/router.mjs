// 網址 # 路由：#home、#today、#course、#phonics、#me、#login、#teacher
export const NAV = Object.freeze([
  ['home', '🏠', '首頁'],
  ['today', '📅', '今日任務'],
  ['course', '📚', '課程練習'],
  ['phonics', '🚂', '自然拼讀'],
  ['me', '⭐', '我的學習'],
]);

export function parseHash(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split(/[-/]/).filter(Boolean);
  const [page = 'home', ...rest] = parts;
  return { page, rest };
}

export function navHtml(cur, withIcons) {
  return NAV.map(([id, ic, t]) => `<a href="#${id}" ${cur === id ? 'aria-current="page"' : ''}>${withIcons ? `<span aria-hidden="true">${ic}</span>` : ''}${t}</a>`).join('');
}
