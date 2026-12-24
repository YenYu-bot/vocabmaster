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
// 選了哪幾課。src＝學生實際從哪幾個單元選的（來源單元，照點的順序記；畫面在 views/course.mjs 記）。
//   platform-11：單元引用單字（多對多）以後，以前用「整課的字都選到了」來猜，第 38 堂的字都在第 40 堂裡，
//   從第 40 堂跳過來就也算選了第 38 堂（已選 2 課），範圍、錯題紀錄跟著歸錯。現在：
//   有 src：src 裡還有選到字的單元（照課本順序）；選到、但不在這些單元的字，算進第一個有它的單元。
//   沒有 src（舊的呼叫）：照舊先算整課都選的，再把剩下的字算進第一個有它的單元。
export function chosenUnits(units, sel, src) {
  const got = new Set(), pick = new Set();
  if (Array.isArray(src)) {
    const want = new Set(src);
    units.forEach(u => { if (!want.has(u.id)) return; const ids = unitIds(u).filter(id => sel.has(id)); if (ids.length) { pick.add(u.id); ids.forEach(id => got.add(id)); } });
  } else {
    units.forEach(u => { const ids = unitIds(u); if (ids.length && ids.every(id => sel.has(id))) { pick.add(u.id); ids.forEach(id => got.add(id)); } });
  }
  units.forEach(u => { if (pick.has(u.id)) return; const left = unitIds(u).filter(id => sel.has(id) && !got.has(id)); if (left.length) { pick.add(u.id); left.forEach(id => got.add(id)); } });
  return units.filter(u => pick.has(u.id));
}
// 每個選到的字算在哪一個單元（來源單元）：第一個選了、而且有它的單元。錯題紀錄、待訂正記這個（不是字的家那一課）。
export function sourceUnits(units, sel, src) {
  const out = {};
  for (const u of chosenUnits(units, sel, src)) for (const id of unitIds(u)) if (sel.has(id) && !(id in out)) out[id] = u.id;
  return out;
}
// 取消一課：拿掉這一課的字，但還在別的選了的課裡的字留著（共用的字改算那一課）
export function dropUnit(units, sel, src, unitId) {
  const rest = chosenUnits(units, sel, src).filter(u => u.id !== unitId);
  const keep = new Set(rest.flatMap(unitIds));
  const u = units.find(x => x.id === unitId), s = new Set(sel);
  if (u) unitIds(u).forEach(id => { if (!keep.has(id)) s.delete(id); });
  return { sel: s, src: rest.map(x => x.id) };
}
// 來源單元跟著選取改：整課打勾＝加進來（記在最後）；整課取消＝拿掉；一組字打勾＝加進這一課。
export function toggleSource(src, unitId, on) {
  const s = (Array.isArray(src) ? src : []).filter(x => x !== unitId);
  return on ? [...s, unitId] : s;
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
export function rangeLabel(course, units, sel, src) {
  const parts = chosenUnits(units, sel, src).map(u => {
    const all = u.groups.every(g => g.ids.every(id => sel.has(id)));
    if (all) return u.name;
    const gs = u.groups.filter(g => g.ids.some(id => sel.has(id))).map(g => g.rule);
    return `${u.name}（${gs.join('、')}）`;
  });
  const s = `${course.name}・${parts.join('、') || '未選單元'}`;
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
}

export function rangeChip(course, units, sel, src) {
  const us = chosenUnits(units, sel, src);
  const short = course.short || course.name;
  return us.length === 1 ? [short, us[0].name.replace('Unit ', 'U')] : [short, `${us.length} 課`];
}
