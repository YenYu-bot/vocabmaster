// 三站整合：教材和帳號管理。規則、權限檢查都用平台既有的資料層（synthetic-content、synthetic-staff），這裡只負責接起來，
// 並把老師新增的課程換成書架看得懂的「書」。正式版改接 data/firestore 的同名方法，畫面不用改。
import { createContent } from '../data/synthetic-content.mjs';
import { staffMethods } from '../data/synthetic-staff.mjs';
import { readJSON, writeJSON, PREFIX, courseClassesKey } from '../data/store.mjs';
import { canEditCourse, isAdmin, requireStaff, AccessError } from '../features/access.mjs';

// students：[{id,name,classes}]；staff：[{id,name,role,assignedClasses,isSuper?}]；classes：{班級ID:{name,level}}
export function createManage({ storage, students, staff, classes, getActor, now = () => Date.now() }) {
  const seedStaff = staff.map(a => ({ assignedClasses: [], ...a }));
  const content = createContent({ storage, now, getActor, seedWords: [], seedAccounts: students, seedStaff, seedClasses: classes });
  const courses = () => { const over = readJSON(storage, courseClassesKey(), {}); return content.mergeCourses([]).map(c => ({ ...c, classIds: over[c.id] || c.classIds })); };
  const m = content.methods(courses);
  const s = staffMethods({ storage, now, getActor, accounts: content.accounts, staffList: content.staffList, courses, classes });
  // 刪除的學生帳號先收起來，可以還原；學習紀錄不動。規則照 VocabMaster：老師只能刪「只在自己班」的學生
  const removedKey = `${PREFIX}.synthetic.removed`, removed = () => readJSON(storage, removedKey, {}) || {}, live = () => { const r = removed(); return content.accounts().filter(a => !r[a.id]); };
  const mayRemove = (a, s) => isAdmin(a) || (s.classes.length > 0 && s.classes.every(c => (a.assignedClasses || []).includes(c)));
  const target = id => { const a = getActor(); requireStaff(a); const s = content.accounts().find(x => x.id === id); if (!s) throw new AccessError('沒有這個學生', { code: 'not-found', reason: 'no-account' }); if (!mayRemove(a, s)) throw new AccessError('學生也在別的老師的班，請主管處理', { reason: 'other-class' }); return s; };
  const save = r => { if (!writeJSON(storage, removedKey, r)) throw new Error('沒有存好，請再試一次'); };
  return {
    async removeStudent(id) { const s = target(id), r = removed(); r[id] = { at: now(), by: getActor().id }; save(r); return { id, name: s.name }; },
    async restoreStudent(id) { const s = target(id), r = removed(); delete r[id]; save(r); return { id, name: s.name }; },
    async listRemoved() { const a = getActor(); requireStaff(a); const r = removed(); return content.accounts().filter(s => r[s.id] && mayRemove(a, s)).map(s => ({ id: s.id, name: s.name, classes: s.classes.slice(), at: r[s.id].at })); },
    accounts: () => [...live().map(a => ({ ...a, role: 'student' })), ...content.staffList()],
    // 自己改得到的課程，附上單字
    async listCourses() { const a = getActor(), w = content.words(); return courses().filter(c => canEditCourse(a, c)).map(c => ({ ...c, words: w.filter(x => x.cid === c.id) })); },
    createCourse: m.createCourse, updateCourse: m.updateCourse, saveWord: m.saveWord, deleteWord: m.deleteWord, importWords: m.importWords,
    setCourseClasses: s.setCourseClasses, async listAccounts() { const x = await m.listManagedAccounts(), r = removed(); return { ...x, students: x.students.filter(s => !r[s.id]) }; }, createStudents: m.createStudents, updateStudent: m.updateStudent, createStaff: m.createStaff, updateStaff: m.updateStaff,
    books: () => toBooks(courses(), content.words(), classes),
  };
}

const COLORS = ['#1f7a8c', '#b0413e', '#5b4db0', '#2e7d4f', '#a65a00', '#8e3b8e'];
export const wordSlug = t => 'w-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// 課程 → 書架上的書：一個單元一課（還沒有單字的不列）；同一個英文字和其他教材共用學習紀錄
export function toBooks(courses, words, classes = {}) {
  const books = [], units = [];
  courses.forEach((c, n) => {
    const b = 'C' + c.id.replace(/[^a-z0-9]/gi, ''), color = COLORS[n % COLORS.length], code = [...c.name.replace(/\s+/g, '')].slice(0, 6).join('');
    const us = (c.units || []).map((u, i) => ({ u, i, w: words.filter(x => x.cid === c.id && (x.unit === u.id || (u.groups || []).some(g => (g.wordIds || []).includes(x.id)))) })).filter(x => x.w.length); if (!us.length) return;
    books.push({ id: b, series: c.name, vol: '', code, color, kind: 'grade', level: c.gradeLevel || classes[c.classIds[0]]?.level || '國小', classIds: c.classIds.slice(), course: c.id });
    for (const { u, i, w } of us) units.push({ b, u: i + 1, l: 0, title: u.name, code: 'L' + (i + 1), rule: '', own: 1,
      texts: [{ id: 'M', name: c.name, code, loc: u.name, color, groups: [['', w.map(x => x.en)]] }],
      w: w.map((x, j) => [x.en, -1, j + 1, 0, null, [['M', u.name]], x.zh, wordSlug(x.en), { ...(x.pos ? { pos: x.pos } : {}), ...(x.ex ? { ex: x.ex } : {}) }]) });
  });
  return { books, units };
}

const POS = /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|int|aux|art|num|phr|ph)\.(?:\s*\/?\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron)\.)*$/i, ZH = /[\u3400-\u9fff]/;
// 貼上的字表：一行一個字。Excel 整欄貼上（Tab）、用逗號或直線隔開、或直接「apple 蘋果」都可以
export function parseWordLines(text) {
  return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(line => {
    const s = line.replace(/^\d+[.、)）]?\s+/, '').replace(/^\d+[.、)）]\s*/, '');
    let en = '', zh = '', pos = '', ex = '', p = /\t/.test(s) ? s.split('\t') : /[|｜]/.test(s) ? s.split(/[|｜]/) : /^[^\u3400-\u9fff]*[,，]/.test(s) ? s.split(/[,，]/) : null;
    if (p) { p = p.map(x => x.trim()); en = p.shift(); const i = p.findIndex(x => POS.test(x)); if (i >= 0) pos = p.splice(i, 1)[0]; const j = p.findIndex(x => ZH.test(x)); if (j >= 0) zh = p.splice(j, 1)[0]; ex = p.filter(Boolean).join(', '); }
    else { const i = s.search(/[（(]?[\u3400-\u9fff]/), h = (i < 0 ? s : s.slice(0, i)).trim(); zh = i < 0 ? '' : s.slice(i).trim(); const m = /\s((?:n|v|vt|vi|adj|adv|prep|conj|pron|int|aux|phr|ph)\.(?:\s*\/?\s*(?:n|v|vt|vi|adj|adv)\.)*)$/i.exec(h); pos = m ? m[1] : ''; en = m ? h.slice(0, m.index).trim() : h; }
    return { en, zh, pos, ex };
  });
}
// 一筆字哪裡不對；have：這本教材已經有的英文字（小寫）
export function wordProblem(r, have = new Set()) {
  const en = r.en.trim(), zh = r.zh.trim();
  if (!en) return '沒有英文'; if (!/[a-z]/i.test(en) || ZH.test(en)) return '英文不對'; if (!zh) return '沒有中文';
  if (en.length > 60 || zh.length > 60) return '太長了，最多 60 個字'; if (/[/／]/.test(en)) return '斜線請拆成兩個字'; if (have.has(en.toLowerCase())) return '已經有這個字';
  return '';
}

/* ---- 上傳字表：全部在自己的裝置上讀，不會傳出去 ---- */
const HEAD = [['en', /^(英文|單字|英文單字|字彙|word|english|vocabulary)$/i], ['zh', /^(中文|中譯|中文意思|意思|解釋|中文解釋|翻譯|chinese|meaning|definition)$/i], ['pos', /^(詞性|pos|part of speech)$/i], ['ex', /^(例句|英文例句|example|sentence)$/i]];
// 表格的每一列 → 單字。有標題列就照標題；沒有就自己認：先是英文，再找詞性、中文、例句；編號、音標略過
export function cellsToRows(table) {
  const T = table.map(r => r.map(c => String(c ?? '').replace(/\s+/g, ' ').trim())).filter(r => r.some(Boolean));
  const map = r => { const m = {}; r.forEach((c, i) => { const h = HEAD.find(([k, re]) => !(k in m) && re.test(c)); if (h) m[h[0]] = i; }); return 'en' in m && 'zh' in m ? m : null; };
  const at = T.slice(0, 5).findIndex(map);
  if (at >= 0) { const m = map(T[at]); return T.slice(at + 1).map(r => ({ en: r[m.en] || '', zh: r[m.zh] || '', pos: r[m.pos] || '', ex: r[m.ex] || '' })).filter(r => r.en || r.zh); }
  return T.flatMap(r => {
    const c = r.filter(x => x && !/^\d+[.、)）]?$/.test(x) && !/^[[/].*[\]/]$/.test(x)); if (c.length < 2) return c.length ? parseWordLines(c[0]) : [];
    const take = f => { const i = c.findIndex(f); return i < 0 ? '' : c.splice(i, 1)[0]; }, pos = take(x => POS.test(x)), en = take(x => /[a-z]/i.test(x) && !ZH.test(x)), zh = take(x => ZH.test(x));
    return en || zh ? [{ en, zh, pos, ex: c.find(x => /[a-z]+ +[a-z]/i.test(x)) || '' }] : [];
  });
}
function csvCells(t) {
  const out = [[]]; let s = '', q = false; const cell = () => { out.at(-1).push(s); s = ''; };
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c !== '"') s += c; else if (t[i + 1] === '"') { s += c; i++; } else q = false; } else if (c === '"' && !s) q = true; else if (c === ',') cell(); else if (c === '\n') { cell(); out.push([]); } else if (c !== '\r') s += c; }
  cell(); return out;
}
// xlsx、docx 都是 zip：只解開要用的那幾個檔
const MAX_XML = 30e6;
async function unzip(buf, want) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), out = {}; let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('檔案壞了，或不是真的 Excel、Word 檔。');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); if (!want.test(name)) continue;
    const d = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u8.subarray(d, d + size);
    if (!method) { out[name] = new TextDecoder().decode(raw); continue; }
    const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), dec = new TextDecoder(); let s = '';
    for (;;) { const { done, value } = await rd.read(); if (done) break; s += dec.decode(value, { stream: true }); if (s.length > MAX_XML) { rd.cancel(); throw new Error('檔案內容太大，請分成幾個檔案。'); } }
    out[name] = s;
  }
  return out;
}
const xml = s => new DOMParser().parseFromString(s, 'application/xml'), tags = (n, t) => [...n.getElementsByTagNameNS('*', t)], textOf = n => tags(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
async function xlsxCells(buf) {
  const z = await unzip(buf, /^xl\/(sharedStrings|workbook|worksheets\/sheet\d+)\.xml$/), S = z['xl/sharedStrings.xml'] ? tags(xml(z['xl/sharedStrings.xml']), 'si').map(textOf) : [];
  const sheets = Object.keys(z).filter(k => /sheet\d+\.xml$/.test(k)).sort((a, b) => /\d+/.exec(a)[0] - /\d+/.exec(b)[0]);
  for (const k of sheets) { // 第一張有內容的工作表
    const rows = tags(xml(z[k]), 'row').map(r => { const out = []; tags(r, 'c').forEach((c, i) => { const ref = /^[A-Z]+/.exec(c.getAttribute('r') || ''), col = ref ? [...ref[0]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : i, t = c.getAttribute('t'), v = tags(c, 'v')[0]; if (col < 60) out[col] = t === 'inlineStr' ? textOf(c) : v ? t === 's' ? S[+v.textContent] : v.textContent : ''; }); return Array.from(out, x => x || ''); });
    if (rows.some(r => r.some(Boolean))) return rows;
  }
  return [];
}
async function docxRows(buf) {
  const z = await unzip(buf, /^word\/document\.xml$/); if (!z['word/document.xml']) throw new Error('這不是 Word 檔。');
  const d = xml(z['word/document.xml']), tables = tags(d, 'tbl').map(t => tags(t, 'tr').map(r => tags(r, 'tc').map(c => tags(c, 'p').map(textOf).join(' '))));
  return tables.length ? tables.flatMap(cellsToRows) : parseWordLines(tags(d, 'p').map(p => [...p.getElementsByTagNameNS('*', '*')].map(n => n.localName === 't' ? n.textContent : n.localName === 'tab' && n.parentNode.localName === 'r' ? '\t' : '').join('')).join('\n'));
}
// 只取文字（文法考卷用）：Word 一段一行
export async function readTextFile(file) {
  const ext = file.name.toLowerCase().split('.').pop(); if (!file.size || file.size > 10485760) throw new Error('請選 10 MB 以內、不是空白的檔案。');
  if (ext !== 'docx' && ext !== 'txt') throw new Error(ext === 'doc' ? '這是舊格式。請在 Word 另存成 .docx 再選。' : '請選 Word（.docx）或文字檔，或直接複製貼上。');
  const buf = await file.arrayBuffer();
  if (ext === 'txt') { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('big5').decode(buf); } }
  const z = await unzip(buf, /^word\/document\.xml$/); if (!z['word/document.xml']) throw new Error('這不是 Word 檔。');
  return tags(xml(z['word/document.xml']), 'p').map(p => [...p.getElementsByTagNameNS('*', '*')].map(n => n.localName === 't' ? n.textContent : n.localName === 'br' ? '\n' : n.localName === 'tab' && n.parentNode.localName === 'r' ? ' ' : '').join('')).join('\n');
}
export async function readWordFile(file) {
  const ext = file.name.toLowerCase().split('.').pop(); if (!file.size || file.size > 10485760) throw new Error('請選 10 MB 以內、不是空白的檔案。');
  if (ext === 'xls' || ext === 'doc') throw new Error(`這是舊格式。請在 ${ext === 'xls' ? 'Excel' : 'Word'} 另存成 .${ext}x 再上傳。`);
  if (ext === 'pdf') throw new Error('目前還不能讀 PDF。請先轉成 Word 或 Excel，或直接複製貼上。');
  const buf = await file.arrayBuffer(); if (ext === 'xlsx') return cellsToRows(await xlsxCells(buf)); if (ext === 'docx') return docxRows(buf);
  if (ext !== 'csv' && ext !== 'txt') throw new Error('請選 Excel、Word、CSV 或文字檔。');
  let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('big5').decode(buf); } // 台灣的 Excel 存 CSV 常是 Big5
  return ext === 'csv' ? cellsToRows(csvCells(t)) : parseWordLines(t);
}
