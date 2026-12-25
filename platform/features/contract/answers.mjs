// 資料契約（platform-12）：國高中課程依課本字表（YenYu 12/24 規格 2）。純函式。
//   課程（vm_courses／正式版 vm_bundles 的課程）多三個選填欄位：edition（版本：康軒、南一、翰林…）、volume（冊次：第 1 冊…）、gradeLevel（學部：國小、國中、高中）。
//   單字多兩個選填欄位（pos 詞性、ex 例句原本就有）：
//     confusables  [單字ID]                       易混淆字（形近、義近；例：affect／effect，老師在課程設定配對）
//     accept       [英文 | {en, inSentence:true}] 老師設定的可接受答案。有這個欄位（可以是空的）＝這個字用契約判分（core/words.mjs acceptedSpellings）：
//                                                只收這個字＋accept；沒有這個欄位＝舊資料，照 VocabMaster 原本「同一批中文一樣也算對」。
//                                                inSentence＝題目顯示例句時也算對（不標＝只在沒有例句的題目算對）。
export { acceptedSpellings } from '../../core/words.mjs';
import { spellingKey } from '../../core/words.mjs';

export const GRADE_LEVELS = Object.freeze(['國小', '國中', '高中']);
const optStr = (v, max) => v === undefined || (typeof v === 'string' && v.trim().length > 0 && v.length <= max);

export function courseMetaProblems(c) {
  const out = [];
  if (!optStr(c?.edition, 30)) out.push('edition（版本）要是 30 字以內的文字');
  if (!optStr(c?.volume, 30)) out.push('volume（冊次）要是 30 字以內的文字');
  if (c?.gradeLevel !== undefined && !GRADE_LEVELS.includes(c.gradeLevel)) out.push(`gradeLevel（學部）只能是 ${GRADE_LEVELS.join('、')}`);
  return out;
}

// known＝存在的單字 ID（選填，給了就檢查易混淆字存在）
export function wordMetaProblems(w, { known = null } = {}) {
  const out = [], self = spellingKey(w?.en);
  if (w?.pos !== undefined && typeof w.pos !== 'string') out.push('pos（詞性）要是文字');
  if (w?.ex !== undefined && (typeof w.ex !== 'string' || w.ex.length > 300)) out.push('ex（例句）要是 300 字以內的文字');
  if (w?.confusables !== undefined) {
    if (!Array.isArray(w.confusables) || w.confusables.length > 10 || !w.confusables.every(x => typeof x === 'string' && x)) out.push('confusables（易混淆字）要是單字 ID 的清單（最多 10 個）');
    else {
      if (w.confusables.includes(w.id)) out.push('易混淆字不能是自己');
      if (known) w.confusables.filter(x => !known.has(x)).forEach(x => out.push(`易混淆字 ${x} 不存在`));
    }
  }
  if (w?.accept !== undefined) {
    if (!Array.isArray(w.accept) || w.accept.length > 10) out.push('accept（可接受答案）要是清單（最多 10 個）');
    else for (const a of w.accept) {
      const e = typeof a === 'string' ? { en: a } : a;
      const k = spellingKey(e?.en);
      if (!e || typeof e.en !== 'string' || !k || e.en.length > 60) out.push('accept 每一個都要是 60 字以內的英文');
      else if (k === self) out.push(`accept 不用放這個字自己（${w.en}）`);
      if (e && typeof a !== 'string' && e.inSentence !== undefined && typeof e.inSentence !== 'boolean') out.push('accept 的 inSentence 只能是 true／false');
    }
  }
  return out;
}
