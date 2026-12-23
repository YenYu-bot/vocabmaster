// 題目號碼：換題後，舊題目的語音回呼、計時器不做事，也不會出錯。
const test = require('node:test');
const assert = require('node:assert/strict');
const tok = import('../platform/ui/qtoken.mjs');

test('capture 之後換題，舊的 guard 不再執行', async () => {
  const { createQuestionToken } = await tok;
  let cancels = 0;
  const t = createQuestionToken({ onBump: () => cancels++ });
  const c = t.capture(); const calls = [];
  const cb = c.guard(x => calls.push(x));
  cb(1); assert.equal(c.alive(), true);
  t.bump();
  cb(2); assert.equal(c.alive(), false);
  assert.deepEqual(calls, [1]);
  assert.equal(cancels, 1, '換題時停掉語音');
});

test('later：換題後才觸發的計時器是 no-op', async () => {
  const { createQuestionToken } = await tok;
  const t = createQuestionToken(); const calls = [];
  t.later({ setTimeout }, () => calls.push('old'), 5);
  t.bump();
  t.later({ setTimeout }, () => calls.push('new'), 5);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(calls, ['new']);
});

test('onBump 出錯也不影響換題', async () => {
  const { createQuestionToken } = await tok;
  const t = createQuestionToken({ onBump: () => { throw new Error('x'); } });
  assert.equal(t.bump(), 1);
  assert.equal(t.current, 1);
});
