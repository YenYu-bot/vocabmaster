// 新平台聲音模組：單字走瀏覽器語音；字母音只走授權錄音清單，verified 才能計分，替代音只限合成資料。
const test = require('node:test');
const assert = require('node:assert/strict');
const mod = import('../platform/ui/audio.mjs');

function fakeWin({ speech = true, endDelay = 1, audioFile = 'ok' } = {}) {
  const w = { spoken: [], played: [], setTimeout, clearTimeout };
  if (speech) {
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { cancel() {}, getVoices: () => [{ lang: 'en-US' }], speak(u) { w.spoken.push(u.text); setTimeout(() => u.onend && u.onend(), endDelay); } };
  }
  w.Audio = function (src) { w.played.push(src); const h = {}; this.addEventListener = (e, f) => { h[e] = f; }; this.play = () => { setTimeout(() => (audioFile === 'ok' ? h.ended : h.error)?.(), 1); return Promise.resolve(); }; };
  return w;
}

test('正式授權錄音清單目前是空的，什麼字母音都不能計分', async () => {
  const { LICENSED_RECORDINGS, createRecordingRegistry } = await mod;
  assert.equal(LICENSED_RECORDINGS.length, 0);
  const r = createRecordingRegistry();
  assert.deepEqual(r.ids(), []);
  assert.equal(r.canScore('letter-a-short'), false);
});

test('canScore：只有授權、有音檔、而且聽過確認（verified）的真人錄音才算', async () => {
  const { createRecordingRegistry, SYNTHETIC_PLACEHOLDERS } = await mod;
  const r = createRecordingRegistry([
    { id: 'a1', kind: 'letter', src: 'a1.mp3', license: 'CC-BY 合成測試', verified: true },
    { id: 'a2', kind: 'letter', src: 'a2.mp3', license: 'CC-BY 合成測試', verified: false },
    { id: 'st', kind: 'blend', src: 'st.mp3', license: 'x' },
    ...SYNTHETIC_PLACEHOLDERS,
  ], { allowPlaceholders: true });
  assert.equal(r.canScore('a1'), true);
  assert.equal(r.canScore('a2'), false);
  assert.equal(r.canScore('st'), false, '沒標 verified 就不能計分');
  for (const p of SYNTHETIC_PLACEHOLDERS) { assert.equal(p.placeholder, true); assert.equal(p.verified, false); assert.equal(r.canScore(p.id), false); assert.equal(r.usable(p.id), true); }
  assert.equal(r.canScore('nope'), false);
});

test('清單規則：拒收 Phonicademy 音檔、替代音不能標 verified、真錄音要有授權和音檔', async () => {
  const { createRecordingRegistry } = await mod;
  assert.throws(() => createRecordingRegistry([{ id: 'x', kind: 'letter', src: 'https://phonicademy.example/a.mp3', license: 'x', verified: true }]), /Phonicademy/);
  assert.throws(() => createRecordingRegistry([{ id: 'x', kind: 'letter', placeholder: true, verified: true }]), /placeholder/);
  assert.throws(() => createRecordingRegistry([{ id: 'x', kind: 'letter', src: 'a.mp3', verified: true }]), /license/);
  assert.throws(() => createRecordingRegistry([{ id: 'x', kind: 'word', src: 'a.mp3', license: 'x' }]), /kind/);
  assert.throws(() => createRecordingRegistry([{ id: 'x', kind: 'letter', src: 'a.mp3', license: 'x' }, { id: 'x', kind: 'letter', src: 'b.mp3', license: 'x' }]), /duplicate/);
});

test('替代音只在合成資料能播；正式資料下不播', async () => {
  const { createRecordingRegistry, SYNTHETIC_PLACEHOLDERS } = await mod;
  const real = createRecordingRegistry(SYNTHETIC_PLACEHOLDERS, { allowPlaceholders: false });
  assert.equal(real.usable('letter-a-short'), false);
  const syn = createRecordingRegistry(SYNTHETIC_PLACEHOLDERS, { allowPlaceholders: true });
  assert.equal(syn.usable('letter-a-short'), true);
});

test('單字走瀏覽器語音；字母音絕不改用瀏覽器語音', async () => {
  const { createAudio, createRecordingRegistry } = await mod;
  const w = fakeWin();
  const a = createAudio(w, { registry: createRecordingRegistry([{ id: 'a1', kind: 'letter', src: 'a1.mp3', license: 'x', verified: true }]) });
  assert.equal(await a.speakWord('apple'), true);
  assert.equal(await a.speakSentence('I like apples.'), true);
  assert.deepEqual(w.spoken, ['apple', 'I like apples.']);
  assert.equal(await a.playSound('a1'), true);
  assert.deepEqual(w.played, ['a1.mp3']);
  assert.equal(await a.playSound('letter-b'), false, '清單沒有就不播');
  assert.deepEqual(w.spoken, ['apple', 'I like apples.'], '字母音沒有走語音');
  assert.equal(a.canScore('a1'), true);
});

test('沒有英文語音、音檔錯誤：回傳 false（不算播完）；老師朗讀模式直接當作播完', async () => {
  const { createAudio, createRecordingRegistry } = await mod;
  const w = fakeWin({ speech: false, audioFile: 'bad' });
  const a = createAudio(w, { registry: createRecordingRegistry([{ id: 'a1', kind: 'letter', src: 'a1.mp3', license: 'x', verified: true }]) });
  assert.equal(a.speechAvailable(), false);
  assert.equal(await a.speakWord('cat'), false);
  assert.equal(await a.playSound('a1'), false);
  a.teacher = true;
  assert.equal(await a.speakWord('cat'), true);
});

test('語音逾時算沒播完', async () => {
  const { createSpeech } = await mod;
  const w = fakeWin(); w.speechSynthesis.speak = () => {};
  assert.equal(await createSpeech(w, { timeoutMs: 20 }).speak('cat'), false);
});

test('選擇較高品質美式語音、允許換音色、絕不用已知非英文語音',async()=>{
  const {createSpeech,rankedEnglishVoices}=await mod;
  const voices=[{name:'中文',lang:'zh-TW',voiceURI:'zh'}, {name:'English US Basic',lang:'en-US',voiceURI:'base'}, {name:'Microsoft Natural',lang:'en-US',voiceURI:'natural'}, {name:'UK Enhanced',lang:'en-GB',voiceURI:'uk'}];
  assert.deepEqual(rankedEnglishVoices(voices).map(v=>v.voiceURI),['natural','base','uk']);
  const w=fakeWin();let chosen;
  w.speechSynthesis.getVoices=()=>voices;
  w.speechSynthesis.speak=u=>{chosen=u;setTimeout(()=>u.onend(),1);};
  const a=createSpeech(w);assert.equal(await a.speak('cat'),true);assert.equal(chosen.voice.voiceURI,'natural');assert.equal(chosen.lang,'en-US');
  a.setPreference('uk');assert.equal(await a.speak('cake'),true);assert.equal(chosen.voice.voiceURI,'uk');assert.equal(chosen.lang,'en-GB');
  a.setPreference('zh');assert.equal(await a.speak('ship'),true);assert.equal(chosen.voice.voiceURI,'natural');
  w.speechSynthesis.getVoices=()=>[voices[0]];assert.equal(await a.speak('cat'),false);
});
