// Legacy rank writes are separate from vm_users until the strict score migration.
// Keep the original rules' allowlist until the supervisor explicitly prepares
// rankTotalsWrite AFTER the new rules have been published. No flag is set here.
export const rankWeek = (t = Date.now()) => Math.floor((t - 316800000) / 604800000);
export const rankPoints = r => (Number(r.score) || 0) + (Number(r.rewardTotal) || 0);
export const rankTotalMode = (flags, prev) => flags?.rankTotalsWrite === true || flags?.schoolRankSnapshotOnly === true
  || !!prev && ('rewardTotal' in prev || 'totalPoints' in prev);
const value = s => s.exists() ? s.data() : null;
export async function commitRankCompat({ fs, db, rank, rollout, reward, data, current = () => true, staff = false }) {
  let combinedAttempt=false;
  const attempt=()=>fs.runTransaction(db, async tx => {
    if (!current()) throw Error('登入已切換');
    const prev = value(await tx.get(rank));
    const flags = value(await tx.get(rollout));
    const combined = rankTotalMode(flags, prev);
    combinedAttempt=combined;
    if (staff && !prev) return null; // 舊版主管只更新已有摘要
    const next = staff ? { score:data.score, updatedAt:data.updatedAt } : { ...data, week:rankWeek(data.updatedAt) };
    if (!staff) next.weekBase = !prev ? data.score : prev.week === next.week && typeof prev.weekBase === 'number' ? prev.weekBase : Number(prev.score) || 0;
    if (combined) {
      // 既有 rewardTotal 在老師確認獎勵的同一個交易更新；仍需讀最新摘要，不能沿用記憶體的分數。
      // 若舊摘要沒欄位（或 rank 剛建立），從獎勵總覽取得，不能猜成 0。
      const total = typeof prev?.rewardTotal === 'number' ? prev.rewardTotal : (value(await tx.get(reward))?.total ?? 0);
      if (!Number.isFinite(total) || total < 0) throw Error('獎勵總覽格式錯誤');
      if (!staff) next.rewardTotal = total;
      else if (typeof prev.rewardTotal !== 'number') next.rewardTotal = total;
      next.totalPoints = data.score + total;
    }
    if (!current()) throw Error('登入已切換');
    if (staff) tx.update(rank, next);
    else tx.set(rank, next);
    return next;
  });
  try { return await attempt(); }
  catch(e) {
    // 規則可能先比較最新 rewardTotal 而不是先回 transaction 的版本衝突：
    // 同步遇到確認獎勵的競爭時 SDK 可能回 permission-denied 而不自動重試。
    // 只在已進入總點數模式、同工作階段時再完整讀一次；真正權限拒絕仍會失敗，不退回舊格式。
    if(e?.code==='permission-denied' && combinedAttempt && current()) return attempt();
    throw e;
  }
}

// A snapshot contains only the minimal published rows. A malformed / missing
// snapshot is unavailable, never a reason to query all other classes instead.
export function validatedSchoolRows(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.rows) || snapshot.rows.length > 30) throw Error('全校榜尚未發布');
  const at = typeof snapshot.publishedAt?.toMillis === 'function' ? snapshot.publishedAt.toMillis() : snapshot.publishedAt;
  if (!Number.isFinite(at) || at <= 0) throw Error('全校榜尚未發布');
  const seen = new Set();
  return snapshot.rows.map(r => {
    if (!r || typeof r.id !== 'string' || !r.id || seen.has(r.id) || typeof r.name !== 'string' || !Number.isFinite(r.score) || r.score < 0) throw Error('全校榜格式錯誤');
    seen.add(r.id);
    return {id:r.id, name:r.name, score:r.score, learned:Number(r.learned)||0, done:Number(r.done)||0};
  });
}
