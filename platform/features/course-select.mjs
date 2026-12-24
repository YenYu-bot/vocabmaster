// 課程練習的選字規則（純函式，不碰畫面和存檔）：課本 → 單元 → 發音規則組 → 單字。
// 單元和規則組都是選填欄位（見 data/adapter.mjs）：沒有標單元的字放在「全部單字」，沒有標規則的字放在「單字」組。
// 同一個字只有一個 ID；英文、中文、音節都從單字本身和 modules/syllables.js 來，三個入口看到的都一樣。

export const DEFAULT_UNIT = '_all';
export const DEFAULT_RULE = '單字';

// 一本課本的單元與規則組，照課程的 units 順序；單字照原本的順序。
// 單元可以引用單字 ID（unit.groups＝[{rule, wordIds}]，多對多，見 features/course-words.mjs）：引用的字照它在這個單元的規則組放；
// 家在這門課程、還沒被這門課程的單元引用的字，照舊用 word.unit、word.rule 放。同一個字在同一個單元只出現一次。
export function courseUnits(course, words) {
  const have = new Set(words.map(w => w.id));
  const declared = Array.isArray(course.units) ? course.units : [];
  const out = declared.map(u => ({ id: u.id, name: u.name || u.id, lesson: u.lesson || null, groups: [] }));
  const byId = new Map(out.map(u => [u.id, u]));
  const placed = new Set();
  declared.forEach((d, k) => (Array.isArray(d.groups) ? d.groups : []).forEach(g => {
    const ids = (g.wordIds || []).filter(id => have.has(id) && !out[k].groups.some(x => x.ids.includes(id)));
    if (!ids.length) return;
    let grp = out[k].groups.find(x => x.rule === (g.rule || DEFAULT_RULE));
    if (!grp) { grp = { rule: g.rule || DEFAULT_RULE, ids: [] }; out[k].groups.push(grp); }
    ids.forEach(id => { grp.ids.push(id); placed.add(id); });
  }));
  const mine = words.filter(w => w.cid === course.id && !placed.has(w.id));
  for (const w of mine) {
    const uid = w.unit && byId.has(w.unit) ? w.unit : DEFAULT_UNIT;
    if (!byId.has(uid)) { const u = { id: uid, name: declared.length ? '其他單字' : '全部單字', lesson: null, groups: [] }; out.push(u); byId.set(uid, u); }
    const u = byId.get(uid), rule = w.rule || DEFAULT_RULE;
    let g = u.groups.find(x => x.rule === rule);
    if (!g) { g = { rule, ids: [] }; u.groups.push(g); }
    g.ids.push(w.id);
  }
  return out.filter(u => u.groups.length);
}

export const unitIds = u => u.groups.flatMap(g => g.ids);

// 選取：Set（單字 ID）。全部回傳新的 Set，不改原本的。
export function toggleIds(sel, ids, on) {
  const s = new Set(sel);
  const want = on ?? !ids.every(id => s.has(id));
  ids.forEach(id => (want ? s.add(id) : s.delete(id)));
  return s;
}

// 只保留這本課本裡真的有的字（換班、換課本後殘留的選取不算）
export function cleanSelection(sel, units) {
  const all = new Set(units.flatMap(unitIds));
  return new Set([...sel].filter(id => all.has(id)));
}

// 選到的字（照單元順序）：同一個字在好幾個單元（單元引用單字 ID）也只算一次
export function selectedIds(units, sel) { const seen = new Set(); return units.flatMap(unitIds).filter(id => sel.has(id) && !seen.has(id) && seen.add(id)); }
// 選了哪幾課：先算整課都選的；剩下還沒被算到的字，照順序算進第一個有它的單元。
//   一個字在好幾個單元時，選第 9 堂的字不會讓有同一個字的第 14 堂也算「選了」。
export function chosenUnits(units, sel) {
  const got = new Set(), pick = new Set();
  units.forEach(u => { const ids = unitIds(u); if (ids.length && ids.every(id => sel.has(id))) { pick.add(u.id); ids.forEach(id => got.add(id)); } });
  units.forEach(u => { if (pick.has(u.id)) return; const left = unitIds(u).filter(id => sel.has(id) && !got.has(id)); if (left.length) { pick.add(u.id); left.forEach(id => got.add(id)); } });
  return units.filter(u => pick.has(u.id));
}

// 這次要練的字：可以打亂、限制題數；考試最多 50 題（考試紀錄的 total 是 1～50）。
export const EXAM_MAX = 50;
export function sessionIds(units, sel, { count = '全部', shuffle = false, exam = false } = {}, shuffler = x => x) {
  let ids = selectedIds(units, sel);
  if (shuffle) ids = shuffler(ids);
  if (count !== '全部' && +count > 0) ids = ids.slice(0, +count);
  if (exam) ids = ids.slice(0, EXAM_MAX);
  return ids;
}

// 範圍文字：考試紀錄的 range（120 字以內）和遊戲畫面上方的標籤。
export function rangeLabel(course, units, sel) {
  const parts = chosenUnits(units, sel).map(u => {
    const all = u.groups.every(g => g.ids.every(id => sel.has(id)));
    if (all) return u.name;
    const gs = u.groups.filter(g => g.ids.some(id => sel.has(id))).map(g => g.rule);
    return `${u.name}（${gs.join('、')}）`;
  });
  const s = `${course.name}・${parts.join('、') || '未選單元'}`;
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
}

export function rangeChip(course, units, sel) {
  const us = chosenUnits(units, sel);
  const short = course.short || course.name;
  return us.length === 1 ? [short, us[0].name.replace('Unit ', 'U')] : [short, `${us.length} 課`];
}
