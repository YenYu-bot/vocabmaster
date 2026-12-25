// 新編教材的明確答案契約。舊資料不在這裡改寫。
import { wordMetaProblems } from './contract/answers.mjs';

export function authoredWord(row, units = []) {
  const en = String(row.en ?? '').trim(), zh = String(row.zh ?? '').trim();
  const unit = String(row.unit ?? '');
  const errors = [];
  if (!en || !zh) errors.push('英文、中文必填');
  if (en.length > 60 || zh.length > 60) errors.push('英文、中文最多 60 字');
  if (/[/／]/.test(en)) errors.push('斜線答案請拆成兩筆，或將同義拼法填入可接受答案');
  if (unit && !units.some(u => u.id === unit)) errors.push('單元不存在');
  if (row.accept !== undefined && !Array.isArray(row.accept)) errors.push('可接受答案必須是清單');
  const accept = Array.isArray(row.accept) ? row.accept : [];
  if (accept.some(a => /[/／]/.test(typeof a === 'string' ? a : a?.en ?? ''))) errors.push('每個可接受答案只能有一種拼法');
  const word = { en, zh, pos: String(row.pos ?? '').trim(), ex: String(row.ex ?? '').trim(), phonetic: String(row.phonetic ?? '').trim(), unit, accept };
  errors.push(...wordMetaProblems(word));
  return { word, errors };
}

// Compare the editable content, not the UI's computed bundle fields.
export const wordEditVersion=w=>JSON.stringify([...['en','zh','pos','ex','phonetic','unit'].map(k=>w?.[k]??null),Array.isArray(w?.accept)?w.accept.map(a=>typeof a==='string'?a:[a?.en??null,a?.inSentence??null]):w?.accept??null]);
