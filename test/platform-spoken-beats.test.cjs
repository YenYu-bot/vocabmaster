// platform-11（YenYu 2026-12-24 複驗）：第 37 堂 banana 把 ba｜nan｜a 和 ba｜na｜na 都標成「口語音節」。
//   原因：拆音節那一站的資料拿的是原課程的「拼讀規則切法」（SYL3／SPLIT：ba|nan|a、fam|i|ly、cam|el，判斷母音長短用），
//   又把 VocabMaster 的唸音切法（ba-na-na）當第二個答案，兩個都叫口語音節。
//   要求：口語題只考聽到幾拍（口語音節＝照唸的拍子，和字卡的唸音節一樣）；拼讀規則的切法另外出一題，標「拼字切塊」，不叫音節。
const test = require('node:test');
const assert = require('node:assert/strict');
const D = import('../platform/data/phonics-lessons.mjs');
const I = import('../platform/features/phonics-items.mjs');
const R = import('../platform/features/phonics-route.mjs');
const SY = import('../modules/syllables.js');

const lessonOf = (P, n) => ({ n, words: P.phonicsLesson(n).deck.map(en => ({ en })), extra: {}, data: P.phonicsLesson(n) });
// VocabMaster 唸音切法已知切錯、YenYu 決定不改的字（buses 唸兩拍，VocabMaster 當一拍）
const VM_KNOWN_WRONG = new Set(['buses']);

test('拆音節（口語音節）只考聽到幾拍：每一題一個拍數、一種唸法（和字卡的唸音節一樣），沒有拼讀規則的切法', async () => {
  const P = await D, { buildItems } = await I, { wordSyllables } = await SY;
  let n = 0;
  for (const L of P.PHONICS_DATA) {
    if (!L.skills.syll) continue;
    for (const it of buildItems('syll', lessonOf(P, L.n))) {
      n++;
      const en = it.wid.replace(/^w-ph-/, '');
      assert.ok(Number.isInteger(it.beats) && it.beats >= 2, `第 ${L.n} 堂 ${en}：題目是拍數（${it.beats}）`);
      assert.ok(!('spokenSplits' in it), `第 ${L.n} 堂 ${en}：不再給好幾種切法當答案`);
      assert.equal(typeof it.spoken, 'string', `第 ${L.n} 堂 ${en}：答完顯示一種唸法`);
      assert.equal(it.spoken.split('|').length, it.beats, `第 ${L.n} 堂 ${en}：唸法的拍數＝答案`);
      assert.ok(it.options.includes(it.beats) && it.options.length >= 3, `第 ${L.n} 堂 ${en}：選項有答案`);
      const vm = wordSyllables(en).join('|').toLowerCase();
      if (!VM_KNOWN_WRONG.has(en)) assert.equal(it.spoken, vm, `第 ${L.n} 堂 ${en}：口語音節＝字卡的唸音節（${vm}）`);
      const cut = (L.skills.cut || []).find(x => x.en === en);
      if (cut && cut.ruleChunks.join('|').toLowerCase() !== it.spoken) assert.notEqual(it.spoken, cut.ruleChunks.join('|').toLowerCase());
    }
  }
  assert.ok(n >= 40, `拆音節 ${n} 題`);
  const b = buildItems('syll', lessonOf(P, 37)).find(x => x.wid === 'w-ph-banana');
  assert.ok(b, '第 37 堂有 banana');
  assert.equal(b.beats, 3); assert.equal(b.spoken, 'ba|na|na');
  assert.ok(!JSON.stringify(b).includes('nan|'), 'banana 的口語題裡沒有 ba|nan|a');
});

test('資料：口語音節（spokenSyllables）是唸的拍子；拼讀規則的切法另外放 ruleChunks（拼字切塊），兩個欄位分開', async () => {
  const P = await D, { wordSyllables } = await SY;
  const L37 = P.phonicsLesson(37);
  const ban = L37.skills.syll.find(x => x.en === 'banana');
  assert.deepEqual(ban.spokenSyllables, ['ba', 'na', 'na']);
  assert.deepEqual(L37.skills.cut.find(x => x.en === 'banana').ruleChunks, ['ba', 'nan', 'a']);
  for (const L of P.PHONICS_DATA) {
    for (const x of L.skills.syll || []) {
      assert.ok(!('ruleChunks' in x), `第 ${L.n} 堂 ${x.en}：口語音節那一筆沒有拼讀規則的切法`);
      if (!VM_KNOWN_WRONG.has(x.en)) assert.deepEqual(x.spokenSyllables.map(s => s.toLowerCase()), wordSyllables(x.en).map(s => s.toLowerCase()), `第 ${L.n} 堂 ${x.en}`);
    }
    for (const x of L.skills.cut || []) {
      assert.ok(Array.isArray(x.ruleChunks) && x.ruleChunks.join('').toLowerCase() === x.en.toLowerCase() && !('spokenSyllables' in x), `第 ${L.n} 堂 ${x.en}`);
    }
    assert.equal(!!L.skills.cut, !!L.skills.syll, `第 ${L.n} 堂：有拆音節就有拼字切塊（照拼讀規則切）那一站`);
  }
});

test('拼字切塊（照拼讀規則切）是另外一站：名稱寫拼字切塊、不叫音節；答案只有拼讀規則的切法', async () => {
  const P = await D, { buildItems } = await I, { SKILLS } = await R;
  const cut = SKILLS.find(s => s.id === 'cut'), syll = SKILLS.find(s => s.id === 'syll');
  assert.ok(cut, '有 cut 這一站');
  assert.match(cut.name + cut.desc, /拼字切塊/);
  assert.doesNotMatch(cut.name + cut.desc, /音節/);
  assert.match(syll.name + syll.desc, /拍/);
  assert.doesNotMatch(syll.name + syll.desc, /切塊|切成/);
  const b = buildItems('cut', lessonOf(P, 37)).find(x => x.wid === 'w-ph-banana');
  assert.deepEqual(b.answers, ['ba|nan|a'], 'banana 的拼字切塊只收 ba|nan|a');
  const c = buildItems('cut', lessonOf(P, 32)).find(x => x.wid === 'w-ph-camel');
  assert.deepEqual(c.answers, ['cam|el']);
  for (const L of P.PHONICS_DATA) for (const it of buildItems('cut', lessonOf(P, L.n))) assert.equal(it.answers.length, 1, `第 ${L.n} 堂 ${it.key}`);
});

test('這次受影響的字：拆音節那一站以前把兩種切法都叫口語音節的字（站裡實際出題的前 4 題）', async () => {
  const P = await D, { PER_STATION } = await I;
  const mixed = [];
  for (const L of P.PHONICS_DATA) for (const x of (L.skills.cut || []).slice(0, PER_STATION)) {
    const sp = (L.skills.syll.find(y => y.en === x.en) || {}).spokenSyllables;
    if (sp && sp.join('|').toLowerCase() !== x.ruleChunks.join('|').toLowerCase()) mixed.push(`${L.n}:${x.en}`);
  }
  assert.deepEqual(mixed, ['32:camel', '32:lemon', '32:seven', '32:salad', '34:landed', '37:banana', '39:camel']);
});
