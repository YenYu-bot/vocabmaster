// 老師端、主管、排名（正式資料層）。誰能讀寫由 bhcs-system 的 Firestore 規則決定；這裡先用 features/access.mjs 檢查一次，畫面才有清楚的原因。
//   老師只讀自己負責班的名單（vm_accounts，查詢帶 classes array-contains 班）、班級日摘要（vm_class_progress，不讀整份學習紀錄）、
//   排名摘要（分數）、考試紀錄（查詢帶 classId）、拼讀技能（查詢帶 classId）；主管全部。
//   課程指派：transaction 裡讀最新的 courses，照 courseClassChange（老師只動自己的班、至少留一個班）改這一門的 classIds，
//     老師寫要附 touched（規則一次查最多 10 門）。
// 正式資料層還沒做的老師端功能（帳號建立／重設、課程編輯、文法題庫編輯、完整成績匯出、老師朗讀）丟 code＝unimplemented，請在 VocabMaster 做。
import { courseAdminMethods, courseVersion } from './course-admin.mjs';
import { clone, rethrow, toMillis, unsupported } from './base.mjs';
import { AccessError, isStaff, isAdmin, requireClass, courseClassChange, staffClassIds } from '../../features/access.mjs';
import { normalizeProgress } from '../../features/phonics-skills.mjs';
import { normalizeLog } from '../../features/practice-log.mjs';
import { rankPoints, schoolRankSnapshot, SCHOOL_RANK_LIMIT } from '../../features/rank.mjs';

const fromSummary = s => (s ? { studyDone: s.status !== 'study', quizStarted: true, quizDone: s.status === 'completed', ...(Number.isInteger(s.accuracy) ? { finalPct: s.accuracy } : {}),
  ...(Array.isArray(s.wrongIds) ? { wrongWords: s.wrongIds.slice() } : {}), started: true } : null);

export function staffMethods(c, content) {
  const { io, fs } = c;
  const staff = () => { const a = c.actor; if (!isStaff(a)) throw new AccessError('只有老師和主管能用老師端', { reason: 'not-staff' }); return a; };
  async function roster(classId) {
    const q = fs.query(io.col('vm_accounts'), fs.where('classes', 'array-contains', classId));
    const s = await io.list(q, 'vm_accounts?classes').catch(e => rethrow(e, 'class roster'));
    return s.docs.filter(d => d.data().role === 'student').map(d => ({ id: d.id, name: d.data().name || d.id, classes: (d.data().classes || []).slice() }));
  }
  async function score(id) {
    const s = await io.get(io.ref('vm_rank', id)).catch(() => null);
    return s && s.exists() ? Number(s.data().score) || 0 : 0;
  }
  const exam = d => ({ id: d.id, ...clone({ ...d.data(), completedAt: null }), completedAt: toMillis(d.data().completedAt) });
  return {
    async staffClasses() {
      const a = staff();
      return content.getClasses(staffClassIds(a, isAdmin(a) ? await content.allClassIds() : []));
    },
    async listClassStudents(classId) { requireClass(staff(), classId); return roster(classId); },
    // 每個學生這幾天在這班的每日任務：只讀班級日摘要（completed／studied／study、答對率、錯字），分數讀排名摘要
    async listClassProgress(classId, dates) {
      requireClass(staff(), classId);
      const people = await roster(classId), byDay = {};
      for (const d of dates) {
        const s = await io.list(io.col('vm_class_progress', classId, 'days', d, 'students'), `vm_class_progress/${classId}/${d}`).catch(e => rethrow(e, 'class progress'));
        byDay[d] = new Map(s.docs.map(x => [x.id, x.data()]));
      }
      const out = [];
      for (const p of people) out.push({ id: p.id, name: p.name, score: await score(p.id), days: Object.fromEntries(dates.map(d => [d, fromSummary(byDay[d].get(p.id))])) });
      return out;
    },
    async listClassExamRecords(classId) {
      const a = staff();
      if (classId || !isAdmin(a)) requireClass(a, classId);
      const q = classId ? fs.query(io.col('vm_exams'), fs.where('classId', '==', classId)) : io.col('vm_exams');
      const s = await io.list(q, 'vm_exams?classId').catch(e => rethrow(e, 'exam records'));
      return s.docs.map(exam).sort((x, y) => y.completedAt - x.completedAt);
    },
    async listClassSkills(classId) {
      requireClass(staff(), classId);
      const people = await roster(classId);
      const s = await io.list(fs.query(io.col('vm_skills'), fs.where('classId', '==', classId)), 'vm_skills?classId').catch(e => rethrow(e, 'class skills'));
      const by = new Map(s.docs.map(d => [d.data().studentId, d.data()]));
      return people.map(p => ({ id: p.id, name: p.name, progress: normalizeProgress(by.get(p.id) || null) }));
    },
    // 一個學生在這一班的報表：摘要、考試、錯題、拼讀技能（老師讀不到整份學習紀錄，所以積分紀錄 points 只給主管）
    async studentReport(uid, classId, dates) {
      const a = staff(); requireClass(a, classId);
      const p = (await roster(classId)).find(x => x.id === uid);
      if (!p) throw new AccessError('這個學生不在這班', { reason: 'other-class' });
      const days = {};
      for (const d of dates) { const s = await io.get(io.ref('vm_class_progress', classId, 'days', d, 'students', uid)).catch(() => null); days[d] = fromSummary(s && s.exists() ? s.data() : null); }
      const ex = await io.list(fs.query(io.col('vm_exams'), fs.where('classId', '==', classId), fs.where('studentId', '==', uid)), 'vm_exams?classId&studentId').catch(e => rethrow(e, 'exam records'));
      const log = await io.get(io.ref('vm_practice', uid + '_' + classId)).catch(() => null);
      const sk = await io.get(io.ref('vm_skills', uid + '_' + classId)).catch(() => null);
      const l = normalizeLog(log && log.exists() ? log.data() : null);
      return { id: p.id, name: p.name, score: await score(uid), days, points: [], pointsNote: '積分紀錄只有主管看得到（老師只讀班級日摘要）',
        mistakes: l.mistakes, pending: l.pending, exams: ex.docs.map(exam).sort((x, y) => y.completedAt - x.completedAt),
        skills: normalizeProgress(sk && sk.exists() ? sk.data() : null) };
    },
    async setCourseClasses(courseId, classIds) {
      const a = staff(), known = await content.allClassIds();
      const next = await io.tx(async tx => {
        const cs = await tx.get(io.ref('vm_bundles', 'courses')), ix = await tx.get(io.ref('vm_bundles','_index')), items = cs.exists() ? cs.data().items || {} : {};
        const course = items[courseId] ? { ...items[courseId], id: courseId } : null;
        const want = courseClassChange(a, course, classIds, known);
        const ver = courseVersion(c.now,cs.exists()?cs.data():{},ix.exists()?ix.data():{});
        tx.set(io.ref('vm_bundles', 'courses'), { ver, items: { [courseId]: { classIds: want } }, ...(isAdmin(a) ? {} : { touched: [courseId] }) }, { merge: true });
        tx.set(io.ref('vm_bundles', '_index'), { c: ver }, { merge: true });
        return want;
      }).catch(e => rethrow(e, 'course classes'));
      c.cache.idx = null; c.cache.courses = null;
      return next.slice();
    },
    // 排名摘要：學生只能查自己班（班級、本週）或全校前 30；名字都遮過（規則 vm_rank list）
    async listRank(mode, classId) {
      const a = c.actor;
      if (!a || a.role !== 'student') throw new AccessError('排名只給學生看', { reason: 'not-student' });
      if (mode !== 'school' && !a.classes.includes(classId)) throw new AccessError('只能看自己班的排名', { reason: 'other-class' });
      // 不直接跨班查 vm_rank，連查詢失敗也不回退。從單一主管發布的摘要讀取。
      if (mode === 'school') {
        const snap = await io.get(io.ref('vm_school_rank', 'current')).catch(e => rethrow(e, 'school rank'));
        if (!snap.exists()) throw new AccessError('全校榜尚未發布', { reason: 'school-rank-unpublished' });
        const data = snap.data(), at = toMillis(data.publishedAt);
        if (!Array.isArray(data.rows) || data.rows.length > SCHOOL_RANK_LIMIT || !at) throw new AccessError('全校榜尚未發布', { reason: 'school-rank-unpublished' });
        return data.rows.map(r => ({ ...clone(r), snapshotAt: at }));
      }
      const q = fs.query(io.col('vm_rank'), fs.where('classes', 'array-contains', classId));
      const s = await io.list(q, 'vm_rank?' + mode).catch(e => rethrow(e, 'rank'));
      return s.docs.map(d => ({ id: d.id, ...clone(d.data()) }));
    },
    // 預備／更新全校榜（主管、未接 UI）。兩次 index count 防止仍有舊文件沒有 totalPoints。
    // 遷移全部排名摘要、舊前端相容後，才由主管正式啟用規則開關；這裡不改開關及學習紀錄。
    async publishSchoolRankSnapshot() {
      if (!isAdmin(staff())) throw new AccessError('只有主管能發布全校榜', { reason: 'admin-only' });
      const col = io.col('vm_rank'), ranked = fs.query(col, fs.orderBy('totalPoints','desc'));
      const [all, indexed] = await Promise.all([fs.getCountFromServer(col), fs.getCountFromServer(ranked)]);
      if (all.data().count !== indexed.data().count) throw new AccessError('排名資料尚未完成總積分遷移，不能發布不完整排名', { reason: 'rank-migration-required' });
      const top = await io.list(fs.query(ranked,fs.limit(SCHOOL_RANK_LIMIT)), 'vm_rank?school-publish');
      const docs = top.docs.map(d => ({ id:d.id,...clone(d.data()) }));
      if (docs.length !== Math.min(all.data().count,SCHOOL_RANK_LIMIT) || docs.some(r => typeof r.totalPoints !== 'number' || !Number.isFinite(r.totalPoints) || r.totalPoints !== rankPoints(r))) throw new AccessError('排名資料不一致，請重新核對', { reason:'rank-migration-required' });
      const rows = schoolRankSnapshot(docs);
      await io.set(io.ref('vm_school_rank','current'),{rows,publishedAt:fs.serverTimestamp()});
      return { count:rows.length };
    },
    listClassReport: unsupported('完整成績匯出'),
    listManagedAccounts: unsupported('帳號管理'), createStudents: unsupported('新增學生帳號'), updateStudent: unsupported('修改學生帳號'),
    createStaff: unsupported('新增老師帳號'), updateStaff: unsupported('修改老師帳號'),
    ...courseAdminMethods(c), saveWord: unsupported('編輯單字'), deleteWord: unsupported('刪除單字'), importWords: unsupported('匯入單字'),
    createGrammarSet: unsupported('新增文法題組'), importGrammarQuestions: unsupported('匯入文法題目'), deleteGrammarQuestion: unsupported('刪除文法題目'), deleteGrammarSet: unsupported('刪除文法題組'),
    // 老師朗讀：正式版還沒有安全的跨裝置做法（P0：考試絕不送朗讀字）。練習的老師朗讀在正式資料層一律不送、不讀。
    postReadAloudCue: unsupported('老師朗讀'), readAloudCue: unsupported('老師朗讀'), clearReadAloudCue() {},
  };
}
