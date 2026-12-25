import {grammarRevision,staleGrammar} from '../../features/grammar-authoring.mjs';
// 學生的學習紀錄（vm_users/{學號}）和排名摘要（vm_rank/{學號}）：每一次寫入都是 Firestore transaction——
//   在 transaction 裡讀最新的那一份 → 用和合成資料層同一套純函式合併（features/user-commit.mjs、features/points.mjs）→ 寫回。
//   兩個分頁、兩個班、兩台裝置同時交卷時，Firestore 會讓後到的那一個重讀重算，不會用舊快照蓋掉別人（P0：200＋70＋50＝320）。
//   今日任務以「學生＋班級＋台灣日期」判斷完成（daily_progress 的 key），自由測驗、文法、逾期複習帶 opId（point_ops），重送只算一次。
//   寫不進去（規則擋、網路斷、衝突重試太多次）一律丟錯，畫面顯示「沒存好、再存一次」，不會假裝存好。
// 跟著寫的另外兩份（同一個 transaction）：
//   班級日摘要 vm_class_progress/{班}/days/{日}/students/{學號} ＋ 學習紀錄上的 classProgressReceipt（老師只讀摘要；bhcs-system 規則 vmVerifiedClassSummaryCommit）
//   分數變了：排名摘要 vm_rank/{學號}（名字遮過、班級照帳號、本週起點分數；規則 vmRankWeekOk，嚴格模式還要求和分數同一次改）
import { clone, rethrow } from './base.mjs';
import { requireSelf, AccessError } from '../../features/access.mjs';
import { mergeStudyDone, mergeDailyTask, mergeNotebook, dailyDeltaProblem } from '../../features/user-commit.mjs';
import { mergeOverdueReview, overdueDeltaProblem, mergeQuizAnswer, quizOpProblem, mergeGrammarSet, grammarOpProblem } from '../../features/points.mjs';
import {verifyDailyMaterial} from './daily-material.mjs';
import { rankName, rankWeek } from '../../features/rank.mjs';

const EMPTY = () => ({ score: 0, known: {}, sr: {}, completed_courses: [], daily_progress: {}, quiz_stats: {}, achievements: [] });
const FILL = { known: {}, sr: {}, completed_courses: [], daily_progress: {}, quiz_stats: {}, achievements: [] };
const WRONG_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function studentMethods(c) {
  const { io, fs, now, today } = c;
  const self = uid => requireSelf(c.actor, uid);
  const inClass = classId => (c.actor?.classes || []).includes(classId);
  const notInClass = what => new AccessError(what + ' refused: student is not in this class', { reason: 'other-class' });
  const userRef = uid => io.ref('vm_users', uid);
  const rankRef = uid => io.ref('vm_rank', uid);
  const rolloutRef = () => io.ref('vm_settings', 'class_progress_rollout');
  // 這一班這一天的老師摘要（照 app.js writeTaskProgress）
  function summaryOf(entry, roll) {
    const s = { status: entry.quizDone === true ? 'completed' : entry.studyDone === true ? 'studied' : 'study', updatedAt: fs.serverTimestamp() };
    if (s.status === 'completed' && Number.isInteger(entry.finalPct) && entry.finalPct >= 0 && entry.finalPct <= 100) s.accuracy = entry.finalPct;
    const w = entry.wrongWords;
    if (s.status === 'completed' && roll?.teacherSummariesOnly === true && roll.writeClassWrongIds === true
      && Array.isArray(w) && w.length <= 50 && new Set(w).size === w.length && w.every(x => typeof x === 'string' && WRONG_ID.test(x))) s.wrongIds = w.slice();
    return s;
  }
  // 排名摘要：名字遮過、班級和帳號一樣（規則逐字比對）、本週起點分數照 app.js addRankWeek
  // platform-14：rewardTotal（已確認獎勵）規則要求等於總覽 vm_reward_totals/{學號}.total：原本的排名有就照抄（確認時同一個 transaction 改），沒有就讀總覽
  function rankDoc(acct, user, prev, score, rewardTotal) {
    const week = rankWeek(now());
    const weekBase = !prev ? score : prev.week === week && typeof prev.weekBase === 'number' ? prev.weekBase : Number(prev.score) || 0;
    return { name: acct.name ? rankName(acct.name) : acct.id, score, classes: (acct.classes || []).slice(), learned: Object.keys(user.known || {}).length,
      done: (user.completed_courses || []).length, updatedAt: now(), week, weekBase, rewardTotal, totalPoints: score + rewardTotal };
  }
  // 共用的提交：tx 裡讀最新的學習紀錄（＋排名、帳號、開關），merge 算出 patch，applied 才寫
  async function commit(uid, what, merge, { day = null, material = null, validate = null } = {}) {
    return io.tx(async tx => {
      const us = await tx.get(userRef(uid));
      if (!us.exists()) throw Object.assign(new Error(what + ': 學習紀錄還沒建立（先 getUser）'), { code: 'failed-precondition' });
      const latest = us.data(), r = merge(latest);
      if (!r.applied) return { ...r, user: clone(latest) };
      if(validate)await validate(tx);
      if(material?.materialStamp)await verifyDailyMaterial(io,tx,material,r.completedNow);
      const patch = clone(r.patch);
      if (patch.point_ops) patch.point_op_ids = patch.point_ops.map(o => o.id);
      const scoreChanged = typeof patch.score === 'number' && patch.score !== (latest.score || 0);
      // A daily completion can learn words and finish a course without earning
      // any first-try points. Publish those rank counters in the same transaction.
      const rankChanged = scoreChanged || (day && patch.daily_progress?.[day.classId+'_'+day.day]?.quizDone===true);
      // 讀要讀的全部讀完才寫（transaction 規定先讀後寫）
      const roll = day ? await tx.get(rolloutRef()).then(s => (s.exists() ? s.data() : null)) : null;
      const rk = rankChanged ? await tx.get(rankRef(uid)) : null;
      const acct = rankChanged ? await tx.get(io.ref('vm_accounts', uid)) : null;
      const prevRank = rk && rk.exists() ? rk.data() : null;
      const rewardTotal = !rankChanged ? 0 : prevRank && typeof prevRank.rewardTotal === 'number' ? prevRank.rewardTotal
        : await tx.get(io.ref('vm_reward_totals', uid)).then(s => (s.exists() ? Number(s.data().total) || 0 : 0));
      if (day) patch.classProgressReceipt = { classId: day.classId, day: day.day };
      tx.update(userRef(uid), patch);
      if (day) tx.set(io.ref('vm_class_progress', day.classId, 'days', day.day, 'students', uid), summaryOf(patch.daily_progress[day.classId + '_' + day.day], roll));
      const next = { ...latest, ...patch };
      if (rankChanged) tx.set(rankRef(uid), rankDoc({ id: uid, ...(acct.exists() ? acct.data() : c.actor) }, next, prevRank, Number(next.score)||0, rewardTotal));
      delete next.classProgressReceipt; delete next.point_op_ids;
      return { ...r, user: clone(next) };
    }).catch(e => rethrow(e, what));
  }
  const strip = u => { const x = clone(u); delete x.classProgressReceipt; delete x.point_op_ids; return x; };
  return {
    // 第一次登入沒有學習紀錄就建一份空的（照 enterApp）；缺欄位補空的。同一個學生兩個分頁同時第一次登入也只建一份（transaction）。
    async getUser(uid) {
      self(uid);
      const u = await io.tx(async tx => {
        const s = await tx.get(userRef(uid));
        if (!s.exists()) { const fresh = { ...EMPTY(), joinDate: today(), createdAt: now() }; tx.set(userRef(uid), fresh); return fresh; }
        const d = s.data(), missing = Object.fromEntries(Object.entries(FILL).filter(([k]) => !(k in d)).map(([k, v]) => [k, clone(v)]));
        if (!d.joinDate) missing.joinDate = today();
        if (Object.keys(missing).length) tx.update(userRef(uid), missing);
        return { ...d, ...missing };
      }).catch(e => rethrow(e, 'user'));
      return strip(u);
    },
    // 照 Firestore updateDoc。畫面不用它寫學習紀錄（見 commit*）；嚴格模式下規則也不收這種寫法。
    async updateUser(uid, patch) { self(uid); await io.update(userRef(uid), clone(patch)).catch(e => rethrow(e, 'user update')); },
    // 別的分頁、裝置寫了這個學生的學習紀錄：onSnapshot 通知（自己這個分頁還沒送到伺服器的寫入不算；第一次的快照不通知）
    watchUser(uid, cb) {
      if (!c.actor || c.actor.id !== uid) return () => {};
      let first = true;
      return fs.onSnapshot(userRef(uid), snap => {
        if (first) { first = false; io.stats.reads++; return; }
        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
        io.stats.reads++;
        try { cb(strip(snap.data())); } catch {}
      }, () => {});
    },
    async commitStudyDone(uid, d) {
      const {classId,key}=d;
      self(uid);
      if (!inClass(classId)) throw notInClass('daily task');
      if (typeof key !== 'string' || !key.startsWith(classId + '_')) throw new Error('daily task refused: bad key');
      return commit(uid, 'study done', u => mergeStudyDone(u, d), {material:d, day: { classId, day: key.slice(classId.length + 1) } });
    },
    async commitDailyTask(uid, delta) {
      self(uid);
      const problem = dailyDeltaProblem(delta);
      if (problem) throw new Error('daily task refused: ' + problem);
      if (!inClass(delta.classId)) throw notInClass('daily task');
      return commit(uid, 'daily task', u => mergeDailyTask(u, delta), {material:delta, day: { classId: delta.classId, day: delta.today } });
    },
    async commitNotebook(uid, { add = [], remove = [] }) {
      self(uid);
      return commit(uid, 'notebook', u => mergeNotebook(u, { add, remove }));
    },
    async commitOverdueReview(uid, delta) {
      self(uid);
      const problem = overdueDeltaProblem(delta);
      if (problem) throw new Error('overdue review refused: ' + problem);
      if (!inClass(delta.classId)) throw notInClass('overdue review');
      return commit(uid, 'overdue review', u => mergeOverdueReview(u, delta, now()),{material:delta});
    },
    async commitQuizAnswer(uid, op) {
      self(uid);
      const problem = quizOpProblem(op);
      if (problem) throw new Error('free quiz refused: ' + problem);
      if (!inClass(op.classId)) throw notInClass('free quiz');
      return commit(uid, 'free quiz', u => mergeQuizAnswer(u, op, now()));
    },
    async commitGrammarSet(uid, op) {
      self(uid);
      const problem = grammarOpProblem(op);
      if (problem) throw new Error('grammar refused: ' + problem);
      if (!inClass(op.classId)) throw notInClass('grammar');
      return commit(uid,'grammar',u=>mergeGrammarSet(u,op,now()),{validate:async tx=>{
        const set=await tx.get(io.ref('vm_grammar_sets',op.setId));
        if(!set.exists())throw staleGrammar();
        if(op.grammarRevision!==undefined&&grammarRevision(set.data())!==op.grammarRevision)throw staleGrammar();
        const n=set.data().count;
        if(Number.isInteger(n)&&op.total>n)throw staleGrammar();
      }});
    },
  };
}
