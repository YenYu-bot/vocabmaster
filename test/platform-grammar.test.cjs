// P2：從 app.js 照原樣搬過來的兩段解析（tools/port-old-parsers.cjs → platform/features/old-parsers.mjs），和自由測驗的出題。
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const OP = import('../platform/features/old-parsers.mjs');
const FQ = import('../platform/features/free-quiz.mjs');
const G = import('../platform/data/synthetic-grammar.mjs');

test('old-parsers.mjs 和 app.js 一致（app.js 改了要重新產生）', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'port-old-parsers.cjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('parseGrammarText：解析卷格式（題目一行、選項一行、答案、解析、難易度），全形、半形字母都可以', async () => {
  const { parseGrammarText } = await OP;
  const qs = parseGrammarText(`第一回 測驗卷
（　）I ＿＿ happy.
（Ａ）am（Ｂ）is（Ｃ）are（Ｄ）be
答案：（Ａ）
解析：I 用 am。
難易度：易
(  ) He ＿＿ tall.
(A) am (B) is (C) are
答案:(b)
難易度：難`);
  assert.equal(qs.length, 2);
  assert.deepEqual(qs[0], { q: 'I ＿＿ happy.', opts: ['am', 'is', 'are', 'be'], ans: 0, analysis: 'I 用 am。', difficulty: '易' });
  assert.equal(qs[1].ans, 1); assert.deepEqual(qs[1].opts, ['am', 'is', 'are']); assert.equal(qs[1].difficulty, '難'); assert.equal(qs[1].analysis, '');
  assert.deepEqual(parseGrammarText('沒有答案的文字'), []);
});

test('parsePastedWords：| 分隔、逗號分隔、連續編號三種貼法（照 importWords）', async () => {
  const { parsePastedWords } = await OP;
  const pipe = parsePastedWords('apple | 蘋果 | n. | I eat an apple.\nbanana|香蕉');
  assert.deepEqual(pipe.map(r => [r.en, r.zh, r.pos]), [['apple', '蘋果', 'n.'], ['banana', '香蕉', '']]);
  assert.equal(pipe[0].ex, 'I eat an apple.');
  const comma = parsePastedWords('cat,貓,n.,The cat, the hat.\n,沒有英文');
  assert.deepEqual(comma.map(r => [r.en, r.zh, r.ex]), [['cat', '貓', 'The cat,the hat.']], '例句裡的逗號照舊會黏在一起（原本就這樣，不改）');
  const cont = parsePastedWords('1apple n. 蘋果2run v. 跑3cat貓');
  assert.deepEqual(cont.map(r => [r.en, r.zh]), [['apple', '蘋果'], ['run', '跑'], ['cat', '貓']]);
  assert.ok(cont.every(r => /^w\d+/.test(r.id)));
});

test('合成文法題庫用同一個解析器建出來', async () => {
  const { GRAMMAR_SETS, GRAMMAR_QUESTIONS } = await G;
  assert.equal(GRAMMAR_SETS.length, 3);
  assert.equal(GRAMMAR_QUESTIONS.filter(q => q.setId === 'gs-demo1').length, 4);
  assert.equal(GRAMMAR_QUESTIONS.filter(q => q.setId === 'gs-demo3').length, 0);
  assert.ok(GRAMMAR_QUESTIONS.every(q => q.opts[q.ans]));
});

test('自由測驗出題：一題一個字、題數上限、題型（照 startQuiz、getQType、quizBlockPlan）', async () => {
  const { buildFreeQuiz, minWords, setupNote } = await FQ;
  const pool = ['cat', 'dog', 'apple', 'rabbit', 'sun', 'basket'].map((en, i) => ({ id: 'w' + i, en, zh: '字' + i }));
  const mc = buildFreeQuiz(pool, { mode: 'mc', count: 5 });
  assert.equal(mc.length, 5); assert.equal(new Set(mc.map(q => q[0])).size, 5); assert.ok(mc.every(q => q[1] === 'mc'));
  assert.equal(buildFreeQuiz(pool, { mode: 'fill', count: 20 }).length, 6, '題數多過單字數就全部出');
  const bl = buildFreeQuiz(pool, { mode: 'blocks', count: 10 });
  assert.ok(bl.every(([id, t]) => (t === 'blocks') === ['apple', 'rabbit', 'basket'].includes(pool.find(w => w.id === id).en)), '兩拍以上用積木，其他整字拼寫');
  const mixed = buildFreeQuiz(pool, { mode: 'mixed', count: 10, rand: () => 0.99 });
  assert.ok(mixed.every(([id, t]) => t === (['apple', 'rabbit', 'basket'].includes(pool.find(w => w.id === id).en) ? 'blocks' : 'fill')));
  assert.equal(minWords('mc'), 4); assert.equal(minWords('blocks'), 1);
  assert.match(setupNote(pool.slice(0, 3), 'mc', 10), /至少要有 4 個/);
});
