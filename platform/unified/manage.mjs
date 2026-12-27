// 三站整合：教材和帳號管理。規則、權限檢查都用平台既有的資料層（synthetic-content、synthetic-staff），這裡只負責接起來，
// 並把老師新增的課程換成書架看得懂的「書」。正式版改接 data/firestore 的同名方法，畫面不用改。
import { createContent } from '../data/synthetic-content.mjs';
import { staffMethods } from '../data/synthetic-staff.mjs';
import { readJSON, courseClassesKey } from '../data/store.mjs';
import { canEditCourse } from '../features/access.mjs';

// students：[{id,name,classes}]；staff：[{id,name,role,assignedClasses,isSuper?}]；classes：{班級ID:{name,level}}
export function createManage({ storage, students, staff, classes, getActor, now = () => Date.now() }) {
  const seedStaff = staff.map(a => ({ assignedClasses: [], ...a }));
  const content = createContent({ storage, now, getActor, seedWords: [], seedAccounts: students, seedStaff, seedClasses: classes });
  const courses = () => { const over = readJSON(storage, courseClassesKey(), {}); return content.mergeCourses([]).map(c => ({ ...c, classIds: over[c.id] || c.classIds })); };
  const m = content.methods(courses);
  const s = staffMethods({ storage, now, getActor, accounts: content.accounts, staffList: content.staffList, courses, classes });
  return {
    accounts: () => [...content.accounts().map(a => ({ ...a, role: 'student' })), ...content.staffList()],
    // 自己改得到的課程，附上單字
    async listCourses() { const a = getActor(), w = content.words(); return courses().filter(c => canEditCourse(a, c)).map(c => ({ ...c, words: w.filter(x => x.cid === c.id) })); },
    createCourse: m.createCourse, updateCourse: m.updateCourse, saveWord: m.saveWord, deleteWord: m.deleteWord, importWords: m.importWords,
    setCourseClasses: s.setCourseClasses, listAccounts: m.listManagedAccounts, createStudents: m.createStudents, updateStudent: m.updateStudent, createStaff: m.createStaff, updateStaff: m.updateStaff,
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
    const us = (c.units || []).map((u, i) => ({ u, i, w: words.filter(x => x.cid === c.id && x.unit === u.id) })).filter(x => x.w.length); if (!us.length) return;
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
