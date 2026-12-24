// 資料契約（platform-12，YenYu 12/24 核定）：單元裡每個字的角色、課的定義（目標、聲音、規則、單元內分組、活動、通關條件）。純函式。
// 存在哪裡：vm_courses（正式版 vm_bundles 的課程）的 units[]，每個單元多這些欄位（舊資料沒有也能用，見 roleOf）：
//   groups     [{rule, wordIds, sounds?}]  單元內的拼讀規則組（一個單元可以有好幾組；YenYu 的例子：一個單元同時有短 e、短 o）
//   roles      {單字ID: 角色}              每個字在這個單元恰好一個角色（五選一，ROLES）；只有必學字（core）算本課通關
//   challenge  [英文]                      未見挑戰字（沒教過、符合本課規則的新字）：不是字庫的字、不列在字表，答完以前不顯示拼法
//   goal       文字                        本課學習目標
//   sounds     [聲音ID]                    本課字母音、拼法的聲音（letter-a-short、pattern-a_e…；錄音另走授權清單）
//   rules      [文字]                      本課拼讀規則（必學字那幾組的規則名）
//   activities [站ID]                      這一課的活動（features/phonics-route.mjs SKILLS 的 id，或國高中的活動 id）
//   pass       {stations:[站ID], words:'core', minRate:null|0～1}  通關：stations 都做完；有 minRate 時，必學字第一次答對率要達到
export const ROLES = Object.freeze(['core', 'contrast', 'review', 'exception', 'challenge']);
export const ROLE_LABEL = Object.freeze({ core: '必學', contrast: '對比', review: '複習', exception: '例外', challenge: '未見挑戰' });

const idsOf = u => (Array.isArray(u?.groups) ? u.groups.flatMap(g => (Array.isArray(g.wordIds) ? g.wordIds : Array.isArray(g.ids) ? g.ids : [])) : []);

// 一個字在這個單元的角色。單元沒有 roles（舊資料）＝每個字都是必學（照舊：單元的字就是這一課要學的字）
export function roleOf(unit, wordId) {
  if (!unit || !unit.roles || typeof unit.roles !== 'object') return idsOf(unit).includes(wordId) ? 'core' : null;
  return ROLES.includes(unit.roles[wordId]) ? unit.roles[wordId] : null;
}
export const idsWithRole = (unit, role) => [...new Set(idsOf(unit))].filter(id => roleOf(unit, id) === role);
export const coreIds = unit => idsWithRole(unit, 'core');
// 字表、選字看得到的字：未見挑戰的字不列（拼法要等答完才看得到）
export const listedIds = unit => [...new Set(idsOf(unit))].filter(id => roleOf(unit, id) !== 'challenge');

const strList = v => Array.isArray(v) && v.every(x => typeof x === 'string' && x.trim());
// 單元定義有哪裡不對（空陣列＝沒問題）。known＝這門課程看得到的字 ID（選填，給了就檢查引用的字存在）
export function unitDefProblems(unit, { known = null, activityIds = null } = {}) {
  const out = [], ids = idsOf(unit), uniq = new Set(ids);
  if (!unit || typeof unit.id !== 'string' || !unit.id) return ['單元沒有 id'];
  if (known) ids.filter(id => !known.has(id)).forEach(id => out.push(`${unit.id}：引用的字 ${id} 不存在`));
  if (unit.roles !== undefined) {
    if (!unit.roles || typeof unit.roles !== 'object' || Array.isArray(unit.roles)) out.push(`${unit.id}：roles 要是 {單字ID: 角色}`);
    else {
      for (const id of uniq) if (!ROLES.includes(unit.roles[id])) out.push(`${unit.id}：${id} 沒有角色（五選一：${ROLES.join('、')}）`);
      for (const [id, r] of Object.entries(unit.roles)) { if (!uniq.has(id)) out.push(`${unit.id}：roles 有不在單元裡的字 ${id}`); if (!ROLES.includes(r)) out.push(`${unit.id}：${id} 的角色 ${r} 不在五類裡`); }
    }
  }
  if (unit.challenge !== undefined && !strList(unit.challenge) && !(Array.isArray(unit.challenge) && !unit.challenge.length)) out.push(`${unit.id}：challenge 要是英文字的清單`);
  if (unit.goal !== undefined && typeof unit.goal !== 'string') out.push(`${unit.id}：goal 要是文字`);
  for (const k of ['sounds', 'rules', 'activities']) if (unit[k] !== undefined && !(Array.isArray(unit[k]) && unit[k].every(x => typeof x === 'string'))) out.push(`${unit.id}：${k} 要是文字清單`);
  if (activityIds && Array.isArray(unit.activities)) unit.activities.filter(a => !activityIds.includes(a)).forEach(a => out.push(`${unit.id}：活動 ${a} 不認得`));
  if (unit.pass !== undefined) {
    const p = unit.pass;
    if (!p || typeof p !== 'object') out.push(`${unit.id}：pass 要是物件`);
    else {
      if (!Array.isArray(p.stations)) out.push(`${unit.id}：pass.stations 要是站的清單`);
      else if (Array.isArray(unit.activities)) p.stations.filter(s => !unit.activities.includes(s)).forEach(s => out.push(`${unit.id}：通關的站 ${s} 不在這一課的活動裡`));
      if (p.words !== 'core') out.push(`${unit.id}：pass.words 只能是 core（只有必學字算通關）`);
      if (!(p.minRate === null || p.minRate === undefined || (typeof p.minRate === 'number' && p.minRate >= 0 && p.minRate <= 1))) out.push(`${unit.id}：pass.minRate 要是 0～1 或 null`);
      if (!coreIds(unit).length) out.push(`${unit.id}：有通關條件，但沒有必學字`);
    }
  }
  return out;
}

// 通關了沒有：pass.stations 都做完；有 minRate 時只算必學字的第一次作答（對比、複習、例外、未見挑戰的字答錯不影響）
//   done＝做完的站（Set 或陣列）；first＝{單字ID: 第一次就答對？}
export function lessonPassed(unit, { done = [], first = {} } = {}) {
  const p = unit?.pass;
  if (!p) return { passed: false, reason: 'no-pass' };
  const ds = new Set(done), left = (p.stations || []).filter(s => !ds.has(s));
  if (left.length) return { passed: false, reason: 'stations', left };
  if (p.minRate === null || p.minRate === undefined) return { passed: true };
  const core = coreIds(unit).filter(id => id in first), ok = core.filter(id => first[id] === true).length;
  if (!core.length) return { passed: false, reason: 'no-core-answers' };
  const rate = ok / core.length;
  return rate >= p.minRate ? { passed: true, rate } : { passed: false, reason: 'rate', rate };
}

// 每一課各角色幾個字（盤點、報告用）
export function roleCounts(unit) {
  const out = Object.fromEntries(ROLES.map(r => [r, 0]));
  for (const id of new Set(idsOf(unit))) { const r = roleOf(unit, id); if (r) out[r]++; }
  out.challenge += Array.isArray(unit?.challenge) ? unit.challenge.length : 0;
  return out;
}
