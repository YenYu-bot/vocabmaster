import { quality, wordKey, tidy } from '../../modules/vocab-import.js?v=81dec7316b';

// Keep all source rows, even if incomplete. Source diagnostics are not fabricated answers.
export function fileReviewRows(group) {
  return (group?.rows || []).map(row => ({
    en: row.en || '', zh: row.zh || '', source: row.source || '',
    note: row.note || '', file: true, reviewed: !row.note
  }));
}
export function fileGroupWarnings(group) {
  const warnings = [], coverage = group?.pdfCoverage;
  if (group?.unreadable) warnings.push('沒有辨識出配對文字；可能是掃描頁或無教用答案，請手動補正。');
  if (coverage?.unpaired?.length) warnings.push('尚未配對題號：'+coverage.unpaired.map(x=>`第 ${x.column} 欄 ${x.number}${x.occurrence?'（第 '+x.occurrence+' 次）':''}`).join('、'));
  if (coverage?.numberingGap) warnings.push('題號有跳號，請與原檔核對是否有漏字。');
  return warnings;
}
export function fileRowProblem(row) {
  if (!row.file) return '';
  if(row.note&&!row.reviewed)return '原始配對待確認：'+row.note;
  return quality({en:row.en,zh:row.zh}) || '';
}
export function meaningConflicts(rows, existing) {
  const prior = new Map(existing.map(w=>[wordKey(w.en),tidy(w.zh)]));
  const within = new Map(), problems = new Map();
  rows.forEach((r,i)=>{
    const key=wordKey(r.en), meaning=tidy(r.zh);
    if(!key||!meaning)return;
    if(prior.has(key)&&prior.get(key)!==meaning)problems.set(i,`課程已有「${r.en}＝${prior.get(key)}」，請取消本筆或編輯原單字，避免覆蓋。`);
    else if(!prior.has(key)){if(!within.has(key))within.set(key,[]);within.get(key).push({i,meaning});}
  });
  for(const entries of within.values())if(new Set(entries.map(e=>e.meaning)).size>1)
    entries.forEach(e=>problems.set(e.i,'同英文有不同意思，請確認是否合併中文或拆成不同字。'));
  return problems;
}
