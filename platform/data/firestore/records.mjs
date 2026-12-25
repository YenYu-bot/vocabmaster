// 錯題紀錄、待訂正（vm_practice/{學號}_{班}）、拼讀技能（vm_skills/{學號}_{班}）、考試紀錄（vm_exams/{學號}_{16 碼}）。
//   錯題、拼讀技能：transaction 裡讀最新的一份 → mergePracticeLog／mergeSkillRun（和合成資料層同一套）→ 寫回；
//     每一次變更的 ID 記在 ops／runIds（規則要求最後一個是沒用過的），同一個 ID 重送就不寫（applied＝false）。
//   考試：只能新增（規則 PR #4：create-only、欄位固定、completedAt＝伺服器時間）。同一個 ID 再寫一次會被規則擋，
//     這時讀讀看：已經有了就丟 ExamExistsError（code＝already-exists，畫面照合成版處理），沒有就照原本的錯誤丟。
import { clone, rethrow, toMillis } from './base.mjs';
import { requireSelf, AccessError } from '../../features/access.mjs';
import { normalizeLog, mergePracticeLog, practiceOpProblem } from '../../features/practice-log.mjs';
import { normalizeProgress, mergeSkillRun, skillDeltaProblem } from '../../features/phonics-skills.mjs';
import { examRecordProblem, ExamExistsError, examClientFields, EXAM_ID_RE } from '../../features/exam-record.mjs';

const MAX_RUN_IDS = 200;
export const pairId = (uid, classId) => uid + '_' + classId;

export function recordMethods(c) {
  const { io, fs } = c;
  const self = uid => requireSelf(c.actor, uid);
  const inClass = classId => (c.actor?.classes || []).includes(classId);
  const notInClass = what => new AccessError(what + ' refused: student is not in this class', { reason: 'other-class' });
  const P = (uid, cls) => io.ref('vm_practice', pairId(uid, cls));
  const K = (uid, cls) => io.ref('vm_skills', pairId(uid, cls));
  const exam = (id, d) => ({ id, ...clone({ ...d, completedAt: null }), completedAt: toMillis(d.completedAt) });
  const noSeed = () => { throw Object.assign(new Error('正式資料層不提供整份寫入（只給合成資料的測試放種子資料）'), { code: 'unimplemented' }); };
  return {
    async getPracticeLog(uid, classId) {
      self(uid);
      if (!inClass(classId)) throw notInClass('practice log');
      const s = await io.get(P(uid, classId)).catch(e => rethrow(e, 'practice log'));
      return normalizeLog(s.exists() ? s.data() : null);
    },
    savePracticeLog: noSeed,
    async commitPracticeLog(uid, classId, op) {
      self(uid);
      const problem = practiceOpProblem(op);
      if (problem) throw new Error('practice log refused: ' + problem);
      if (!inClass(classId)) throw notInClass('practice log');
      return io.tx(async tx => {
        const s = await tx.get(P(uid, classId));
        const r = mergePracticeLog(normalizeLog(s.exists() ? s.data() : null), op);
        if (r.applied) tx.set(P(uid, classId), { studentId: uid, classId, mistakes: r.log.mistakes, pending: r.log.pending, ops: r.log.ops, updatedAt: fs.serverTimestamp() });
        return { applied: r.applied, log: clone(r.log) };
      }).catch(e => rethrow(e, 'practice log'));
    },
    async getSkillProgress(uid, classId) {
      self(uid);
      if (!inClass(classId)) throw notInClass('skill progress');
      const s = await io.get(K(uid, classId)).catch(e => rethrow(e, 'skill progress'));
      return normalizeProgress(s.exists() ? s.data() : null);
    },
    saveSkillProgress: noSeed,
    async commitSkillRun(uid, classId, delta) {
      self(uid);
      const problem = skillDeltaProblem(delta);
      if (problem) throw new Error('skill progress refused: ' + problem);
      if (!inClass(classId)) throw notInClass('skill progress');
      return io.tx(async tx => {
        const s = await tx.get(K(uid, classId)), d = s.exists() ? s.data() : {};
        const runIds = Array.isArray(d.runIds) ? d.runIds : [];
        const prev = normalizeProgress(d);
        // 每一堂只記最近 50 輪（features/phonics-skills.mjs）；整份另外記最近 200 輪，兩邊有一邊記過就不再算
        if (runIds.includes(delta.runId)) return { applied: false, progress: prev };
        const r = mergeSkillRun(prev, delta);
        if (r.applied) tx.set(K(uid, classId), { studentId: uid, classId, v: 1, lessons: r.progress.lessons, runIds: [...runIds, delta.runId].slice(-MAX_RUN_IDS), updatedAt: fs.serverTimestamp() });
        return { applied: r.applied, progress: clone(r.progress) };
      }).catch(e => rethrow(e, 'skill progress'));
    },
    async saveExamRecord(examId, rec) {
      const problem = examRecordProblem(examId, rec);
      if (problem) throw new Error('exam record refused: ' + problem);
      self(rec.studentId);
      if (!inClass(rec.classId)) throw notInClass('exam record');
      const ref = io.ref('vm_exams', examId), doc = Object.fromEntries(examClientFields(rec).map(k => [k, clone(rec[k])]));
      try {
        await io.set(ref, { ...doc, completedAt: fs.serverTimestamp() });
      } catch (e) {
        if (e?.code === 'permission-denied') {
          const had = await io.get(ref).catch(() => null);
          if (had && had.exists()) throw new ExamExistsError(examId);
        }
        rethrow(e, 'exam record');
      }
      const back = await io.get(ref).catch(() => null);
      if (!back || !back.exists()) return { ...doc, completedAt: c.now() };
      const { id, ...saved } = exam(examId, back.data()); return saved;
    },
    async getExamRecord(examId) {
      if (!EXAM_ID_RE.test(String(examId || ''))) return null;
      try {
        const s = await io.get(io.ref('vm_exams', examId));
        if (!s.exists()) return null;
        const { id, ...d } = exam(examId, s.data()); return d;
      } catch (e) {
        // 學生讀沒有的考試 ID：規則看不到 studentId 就拒絕——當作沒有（自己的 ID 前綴才可能是自己的）
        if (e?.code === 'permission-denied' && c.actor?.role === 'student' && String(examId).startsWith(c.actor.id + '_')) return null;
        rethrow(e, 'exam record');
      }
    },
    // 學生只查自己的（規則要求查詢帶 studentId）；classId 給了就只看那一班
    async listExamRecords(uid, classId) {
      self(uid);
      const q = fs.query(io.col('vm_exams'), fs.where('studentId', '==', uid));
      const s = await io.list(q, 'vm_exams?studentId').catch(e => rethrow(e, 'exam records'));
      return s.docs.map(d => exam(d.id, d.data())).filter(r => !classId || r.classId === classId).sort((a, b) => b.completedAt - a.completedAt);
    },
  };
}
