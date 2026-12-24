// 合成的文法題庫（全部自編，不是任何教材）。形狀照 VocabMaster 的 vm_grammar_sets／vm_grammar_questions：
//   題組 {id, name, desc, createdAt}；題目 {id, setId, q, opts:[…], ans:正確選項的位置（0 起算）, analysis, difficulty:'易'|'中'|'難', createdAt}。
// 正式的文法題目存在 Firestore（主管在 VocabMaster「文法題庫」匯入），不在 app.js 裡，所以這裡沒有搬任何正式題目；
// 題目文字用 VocabMaster 匯入時的「解析卷」格式寫（題目一行、選項一行；舊的解析器遇到題目和選項寫在同一行時，第 2 題起會把上一題的答案誤當題目，照舊不改），再用照原樣搬過來的 parseGrammarText（features/old-parsers.mjs）解析，順便驗證解析器。
import { parseGrammarText } from '../features/old-parsers.mjs';

const T0 = Date.parse('2026-12-01T00:00:00Z');
const SETS = [
  { id: 'gs-demo1', name: '合成文法：be 動詞', desc: '合成題目・am / is / are', text: `
（　）I ＿＿ a student.
（A）am（B）is（C）are（D）be
答案：（A）
解析：主詞 I 搭配 am。
難易度：易
（　）She ＿＿ my sister.
（A）am（B）is（C）are（D）be
答案：（B）
解析：第三人稱單數用 is。
難易度：易
（　）They ＿＿ in the park.
（A）am（B）is（C）are（D）was
答案：（C）
解析：複數主詞用 are。
難易度：易
（　）＿＿ you hungry?
（A）Am（B）Is（C）Are（D）Do
答案：（C）
解析：問句把 are 放到句首。
難易度：中` },
  { id: 'gs-demo2', name: '合成文法：現在進行式', desc: '合成題目・be + V-ing', text: `
（　）Tom is ＿＿ a book now.
（A）read（B）reads（C）reading（D）to read
答案：（C）
解析：現在進行式＝be 動詞＋V-ing。
難易度：易
（　）We ＿＿ swimming.
（A）is（B）are（C）am（D）be
答案：（B）
解析：We 搭配 are。
難易度：中
（　）Look! The cat ＿＿ .
（A）run（B）runs（C）is running（D）running
答案：（C）
解析：Look! 表示正在發生，用現在進行式。
難易度：中` },
  { id: 'gs-demo3', name: '合成文法：還沒有題目', desc: '學生端不列沒有題目的題組', text: '' },
];

export const GRAMMAR_SETS = Object.freeze(SETS.map((s, k) => Object.freeze({ id: s.id, name: s.name, desc: s.desc, createdAt: T0 + k * 1000 })));
export const GRAMMAR_QUESTIONS = Object.freeze(SETS.flatMap((s, k) => parseGrammarText(s.text).map((q, j) => Object.freeze({ ...q, id: `gq-${s.id}-${j + 1}`, setId: s.id, createdAt: T0 + k * 1000 + j }))));
