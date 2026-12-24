#!/usr/bin/env node
// 把 VocabMaster app.js 裡兩段純文字解析照原樣搬到新平台（只當文字讀 app.js，不執行它）：
//   parseGrammarText(text)：文法題庫「匯入題目」的解析卷格式（題目、（A）～（D）選項、答案：（X）、解析：、難易度：）
//   parsePastedWords(text)：「匯入單字 → 手動貼上」的三種格式（連續編號、| 分隔、逗號分隔），取自 window.importWords 裡算 rows 的那一段
// 產生 platform/features/old-parsers.mjs。--check：只比對，不一樣就失敗（app.js 改了要重新產生）。
//   node tools/port-old-parsers.cjs [--check]
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'platform', 'features', 'old-parsers.mjs');

function extractFunction(src, head) {
  const start = src.indexOf(head);
  if (start < 0) throw new Error('找不到 ' + head);
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (!depth) return src.slice(start, i + 1); }
  }
  throw new Error('沒有結尾：' + head);
}
function extractRows(src) {
  const fn = extractFunction(src, 'window.importWords=async function(){');
  const a = fn.indexOf('  const rows=[];'), b = fn.indexOf('  if(!rows.length)');
  if (a < 0 || b < a) throw new Error('importWords 裡找不到 rows 那一段');
  return fn.slice(a, b);
}

function build() {
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const grammar = extractFunction(src, 'function parseGrammarText(text){');
  if (!/return questions;\s*\}$/.test(grammar)) throw new Error('parseGrammarText 結尾不對');
  const rows = extractRows(src);
  return `// 由 tools/port-old-parsers.cjs 從 VocabMaster app.js 照原樣搬過來（只當文字讀，不執行 app.js）。不要手改：app.js 改了就重新產生。
// test/platform-grammar.test.cjs 會檢查這個檔和 app.js 一致。
/* eslint-disable */

// 文法題庫匯入（app.js parseGrammarText）：回傳 [{q, opts, ans, analysis, difficulty}]
export ${grammar}

// 單字貼上匯入（app.js window.importWords 裡算 rows 的那一段）：回傳 [{id, en, zh, pos, ex, phonetic?, cid, createdAt}]（cid＝要匯入的課程）
export function parsePastedWords(text, cid = ''){
  text=String(text||'').trim();
${rows}  return rows;
}
`;
}

const out = build();
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (cur !== out) { console.error('platform/features/old-parsers.mjs 和 app.js 不一致，請執行 node tools/port-old-parsers.cjs'); process.exit(1); }
  console.log('old-parsers.mjs 和 app.js 一致');
} else { fs.writeFileSync(OUT, out); console.log('寫好 ' + path.relative(ROOT, OUT)); }
