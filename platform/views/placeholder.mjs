// 還沒做的入口：同一套外觀，清楚標示「下一批開發」。
const PAGES = {
  course: { nav: 'course', title: '課程練習', icon: '📚', items: ['選課本 → 選單元及發音規則組 → 先學單字', '7 種練習、3 種遊戲、單元闖關、考試', '分數只算這次，不加正式積分'] },
  phonics: { nav: 'phonics', title: '自然拼讀', icon: '🚂', items: ['40 堂學習路線：先學、再練、再挑戰', '字母音辨識、拼讀列車、換音列車、陌生字救援', '字母音只用授權真人錄音，聽過確認才計分'] },
  me: { nav: 'me', title: '我的學習', icon: '⭐', items: ['單字本、複習本、錯題紀錄', '積分、考試紀錄、排名、成就', '拼讀技能'] },
};

export function viewPlaceholder(ctx, page) {
  const p = PAGES[page] || PAGES.course;
  ctx.shell.show(`<div class="stack"><div class="card placeholder" id="placeholder">
    <div class="big" aria-hidden="true">${p.icon}</div><h1>${p.title}</h1>
    <p><span class="pill warn">下一批開發</span></p>
    <p class="dim">這一批先完成首頁和今日任務。這個入口之後會有：</p>
    <ul class="list">${p.items.map(t => `<li>${t}</li>`).join('')}</ul>
    <div class="row" style="margin-top:12px"><a class="btn" href="#today">先做今日任務</a><a class="btn ghost" href="#home">回首頁</a></div></div></div>`, p.nav);
}
