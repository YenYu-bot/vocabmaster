// 課程練習的選取（platform-12，純函式）：只有一份——picks＝[[單元ID, 單字ID], …]，「哪一課選了哪個字」。
//   以前是兩份（選到的字 sel＋來源單元 src），共用的字（例：cake 在第 38、40 堂）會對不起來：
//   在第 40 堂取消 cake，第 38 堂還有，總數不變；取消第 38 堂的一組，連第 40 堂的同一批字也拿掉。
// 規則（YenYu 12/24）：
//   看得到的字＝每一課選的字的聯集（一個字只算一次，照課本順序）。
//   每個字的來源單元＝課本順序裡第一個選了它的課（固定、可以重算；錯題紀錄、待訂正的 unitId 記這個）。
//   在字表取消一個字＝從這次練習整個拿掉（每一課都拿掉，removeWord 回傳從哪幾課拿掉）。
//   勾一個字、一組、一課＝加在勾的那一課（addPicks）。
//   取消一組或一課＝只拿掉那一課選的；別的選了的課也有的字留著（removePicks 回傳離開的 gone、留著的 kept）。
//   已選的課＝有選字的課（照課本順序）；整課打勾＝這一課的字這一課都選了；一組打勾＝這一組的字這一課都選了。
// units 是 features/course-select.mjs courseUnits 的結果（{id, name, groups:[{rule, ids}]}）。

const idsOf = u => u.groups.flatMap(g => g.ids);
const key = (u, w) => u + '\u0001' + w;

export const unitWordIds = (units, unitId) => { const u = units.find(x => x.id === unitId); return u ? [...new Set(idsOf(u))] : []; };

// 只留這本課本真的有的（這一課有這個字），去掉重複；順序照原本
export function cleanPicks(units, picks) {
  const has = new Map(units.map(u => [u.id, new Set(idsOf(u))])), seen = new Set(), out = [];
  for (const p of Array.isArray(picks) ? picks : []) {
    if (!Array.isArray(p) || p.length !== 2) continue;
    const [u, w] = p.map(String);
    if (!has.get(u)?.has(w) || seen.has(key(u, w))) continue;
    seen.add(key(u, w)); out.push([u, w]);
  }
  return out;
}
const pickSet = (units, picks) => new Set(cleanPicks(units, picks).map(([u, w]) => key(u, w)));

// 看得到的字（照課本順序，不重複）
export function pickedIds(units, picks) {
  const s = pickSet(units, picks), seen = new Set(), out = [];
  for (const u of units) for (const w of idsOf(u)) if (s.has(key(u.id, w)) && !seen.has(w)) { seen.add(w); out.push(w); }
  return out;
}
export const pickedSet = (units, picks) => new Set(pickedIds(units, picks));

// 已選的課（有選字的課，照課本順序）
export function pickedUnits(units, picks) {
  const s = pickSet(units, picks);
  return units.filter(u => idsOf(u).some(w => s.has(key(u.id, w))));
}

// 每個字的來源單元：課本順序裡第一個選了它的課
export function sourceUnits(units, picks) {
  const s = pickSet(units, picks), out = {};
  for (const u of units) for (const w of idsOf(u)) if (s.has(key(u.id, w)) && !(w in out)) out[w] = u.id;
  return out;
}

// 一課的打勾狀態：any＝這一課有選字；all＝這一課的字這一課都選了；groups＝每一組是不是這一課都選了
export function unitState(u, picks) {
  const s = new Set((picks || []).map(([a, b]) => key(a, b))), has = w => s.has(key(u.id, w));
  const ids = idsOf(u);
  return { any: ids.some(has), all: ids.length > 0 && ids.every(has), groups: u.groups.map(g => g.ids.length > 0 && g.ids.every(has)) };
}

// 加在這一課（這一課沒有的字不加）
export function addPicks(units, picks, unitId, ids) {
  const u = units.find(x => x.id === unitId);
  if (!u) return cleanPicks(units, picks);
  const own = new Set(idsOf(u));
  return cleanPicks(units, [...(picks || []), ...(ids || []).filter(w => own.has(w)).map(w => [unitId, w])]);
}

// 取消這一課選的這些字（ids 不給＝整課）。gone＝離開練習的字；kept＝別的課還選著、留下來的字
export function removePicks(units, picks, unitId, ids) {
  const cur = cleanPicks(units, picks), drop = ids ? new Set(ids) : null;
  const hit = cur.filter(([u, w]) => u === unitId && (!drop || drop.has(w))).map(([, w]) => w);
  const next = cur.filter(([u, w]) => !(u === unitId && (!drop || drop.has(w))));
  const still = new Set(next.map(([, w]) => w));
  return { picks: next, gone: hit.filter(w => !still.has(w)), kept: hit.filter(w => still.has(w)) };
}

// 在字表取消一個字：每一課都拿掉。from＝原本是哪幾課選的（照課本順序）
export function removeWord(units, picks, wordId) {
  const cur = cleanPicks(units, picks), had = new Set(cur.filter(([, w]) => w === wordId).map(([u]) => u));
  return { picks: cur.filter(([, w]) => w !== wordId), from: units.filter(u => had.has(u.id)).map(u => u.id) };
}

// 整本全選
export const allPicks = units => cleanPicks(units, units.flatMap(u => idsOf(u).map(w => [u.id, w])));

// 舊的選取（只有單字 ID，例如以前的本機資料）：每個字算第一個有它的課
export function picksFromIds(units, ids) {
  const want = new Set(ids || []), out = [];
  for (const w of want) { const u = units.find(x => idsOf(x).includes(w)); if (u) out.push([u.id, w]); }
  return cleanPicks(units, out);
}

// 範圍文字：考試紀錄的 range（120 字以內）和遊戲畫面上方的標籤。整課都選＝課名；不然寫選了哪幾組
export function rangeLabel(course, units, picks) {
  const parts = pickedUnits(units, picks).map(u => {
    const st = unitState(u, picks);
    if (st.all) return u.name;
    const s = new Set(cleanPicks(units, picks).filter(([a]) => a === u.id).map(([, w]) => w));
    return `${u.name}（${u.groups.filter(g => g.ids.some(w => s.has(w))).map(g => g.rule).join('、')}）`;
  });
  const s = `${course.name}・${parts.join('、') || '未選單元'}`;
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
}
export function rangeChip(course, units, picks) {
  const us = pickedUnits(units, picks), short = course.short || course.name;
  return us.length === 1 ? [short, us[0].name.replace('Unit ', 'U')] : [short, `${us.length} 課`];
}
