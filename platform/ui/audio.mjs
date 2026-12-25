// 聲音模組，兩種來源分開（YenYu 2026-12-24 決定）：
//   1. 完整單字、例句：瀏覽器語音 speechSynthesis（en-US）。
//   2. 字母音、子音組合：只能用另外錄製、有合法授權的真人錄音檔，不用瀏覽器語音
//      （瀏覽器會把短 a 唸成字母名稱）。每個音檔要有人逐一聽過、標 verified 才能計分。
// 目前還沒有授權錄音，正式清單是空的；合成資料測試可以用 placeholder 音（短提示音），永遠不能計分。
// Phonicademy 的音檔只留在原本的自然拼讀課程頁，不放進這裡。

export const SOUND_KINDS = Object.freeze(['letter', 'blend', 'pattern']);

// 正式授權錄音清單：{id, kind, src, license, verified, label}。還沒有，留空。
export const LICENSED_RECORDINGS = Object.freeze([]);

// 只給合成資料用的替代音（不是錄音，是一個短提示音），不能計分。
export const SYNTHETIC_PLACEHOLDERS = Object.freeze([
  Object.freeze({ id: 'letter-a-short', kind: 'letter', label: '短 a（替代音）', src: null, tone: 440, placeholder: true, verified: false }),
  Object.freeze({ id: 'blend-st', kind: 'blend', label: 'st（替代音）', src: null, tone: 520, placeholder: true, verified: false }),
  Object.freeze({ id: 'pattern-a_e', kind: 'pattern', label: 'a_e（替代音）', src: null, tone: 600, placeholder: true, verified: false }),
]);

const BANNED_SOURCE = /phonicademy/i;

function checkEntry(e) {
  if (!e || typeof e.id !== 'string' || !e.id) throw new Error('recording needs id');
  if (!SOUND_KINDS.includes(e.kind)) throw new Error(`recording ${e.id}: kind must be letter, blend or pattern`);
  if (e.src && BANNED_SOURCE.test(e.src)) throw new Error(`recording ${e.id}: Phonicademy clips are not allowed here`);
  if (e.placeholder) {
    if (e.verified) throw new Error(`recording ${e.id}: a placeholder can never be verified`);
  } else if (!e.src || !e.license) {
    throw new Error(`recording ${e.id}: a real recording needs src and license`);
  }
  return Object.freeze({ ...e, verified: e.verified === true && !e.placeholder });
}

// allowPlaceholders：只有合成資料才開，正式資料下替代音不會播。
export function createRecordingRegistry(entries = LICENSED_RECORDINGS, { allowPlaceholders = false } = {}) {
  const map = new Map();
  for (const e of entries) {
    const x = checkEntry(e);
    if (map.has(x.id)) throw new Error('duplicate recording ' + x.id);
    map.set(x.id, x);
  }
  return {
    get: id => map.get(id) || null,
    ids: () => [...map.keys()],
    usable(id) { const e = map.get(id); return !!e && (!e.placeholder || allowPlaceholders); },
    // 能不能計分：一定要是真人授權錄音、有授權資訊、而且有人聽過確認（verified）
    canScore(id) { const e = map.get(id); return !!e && e.verified === true && !e.placeholder && !!e.src && !!e.license; },
  };
}

// 瀏覽器語音：回傳 Promise<boolean>，true＝播完；沒有語音、失敗、逾時都是 false。
// Select only English voices. Device availability and quality vary; allow the
// learner to compare voices in the settings rather than assuming index 0 is best.
export const englishVoiceKey=v=>String(v?.voiceURI||[v?.name||'',v?.lang||''].join('|'));
export function rankedEnglishVoices(voices,lang='en-US'){
  const rank=v=>(String(v.lang).replace('_','-').toLowerCase()===lang.toLowerCase()?100:0)
    + (/natural|neural|enhanced|premium|wavenet|high quality/i.test(v.name||'')?30:0)
    + (/google|microsoft|samantha|ava|allison/i.test(v.name||'')?8:0)
    + (v.default?2:0);
  return Array.from(voices||[]).filter(v=>/^en(?:[-_]|$)/i.test(v.lang||'')).sort((a,b)=>rank(b)-rank(a));
}
export function createSpeech(win, { timeoutMs = 5000, lang = 'en-US' } = {}) {
  const has = () => !!win && 'speechSynthesis' in win && typeof win.SpeechSynthesisUtterance === 'function';
  const voices=()=>{try{return has()?rankedEnglishVoices(win.speechSynthesis.getVoices?.(),lang):[];}catch{return [];}};
  const key='bhcsPlatform.englishVoice.v1';
  let preference='';try{preference=win.localStorage?.getItem(key)||'';}catch{}
  const choose=()=>voices().find(v=>englishVoiceKey(v)===preference)||voices()[0];
  const setPreference=value=>{preference=String(value||'');try{win.localStorage?.setItem(key,preference);}catch{}};
  // Prime asynchronous voice discovery without speaking.
  voices();
  return {
    available: has, voices:()=>voices().map(v=>({key:englishVoiceKey(v),name:v.name||v.lang,lang:v.lang,selected:englishVoiceKey(v)===englishVoiceKey(choose())})),
    get preference(){return preference;},setPreference,
    cancel() { try { if (has()) win.speechSynthesis.cancel(); } catch {} },
    speak(text, { rate = 0.85, timeoutMs: requestTimeout = timeoutMs } = {}) {
      return new Promise(res => {
        if (!has() || !String(text || '').trim()) { res(false); return; }
        let done = false;
        const t = win.setTimeout(() => finish(false), requestTimeout);
        function finish(ok) { if (!done) { done = true; win.clearTimeout(t); res(ok); } }
        try {
          const s = win.speechSynthesis;
          s.cancel();
          const u = new win.SpeechSynthesisUtterance(String(text));
          const v=choose();
          // Some engines populate their voice list later. Don't send English
          // to a known non-English-only engine, but allow a still-empty list
          // to resolve via the explicitly requested language.
          if(!v&&(s.getVoices?.()||[]).length){finish(false);return;}
          u.lang=v?.lang?.replace('_','-')||lang;u.rate=rate;u.pitch=1;u.volume=1;
          if(v)u.voice=v;
          u.onend = () => finish(true);
          u.onerror = () => finish(false);
          s.speak(u);
        } catch { finish(false); }
      });
    },
  };
}

function playTone(win, hz, ms = 300) {
  const AC = win.AudioContext || win.webkitAudioContext;
  if (!AC) return Promise.resolve(false);
  return new Promise(res => {
    try {
      const ac = new AC(), o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = hz; g.gain.value = 0.15; o.connect(g); g.connect(ac.destination);
      o.start(); win.setTimeout(() => { try { o.stop(); ac.close(); } catch {} res(true); }, ms);
    } catch { res(false); }
  });
}

function playFile(win, src, timeoutMs) {
  if (typeof win.Audio !== 'function') return Promise.resolve(false);
  return new Promise(res => {
    let done = false;
    const finish = ok => { if (!done) { done = true; win.clearTimeout(t); res(ok); } };
    const t = win.setTimeout(() => finish(false), timeoutMs);
    try {
      const a = new win.Audio(src);
      a.addEventListener('ended', () => finish(true));
      a.addEventListener('error', () => finish(false));
      const p = a.play(); if (p && p.catch) p.catch(() => finish(false));
    } catch { finish(false); }
  });
}

// 整合：單字、例句走語音；字母音、子音組合只走錄音清單。
// teacher：老師朗讀模式，學生端不出聲，直接當作「播完」（由老師唸）。
export function createAudio(win, { registry = createRecordingRegistry(), speech = createSpeech(win), timeoutMs = 8000, toneMs = 300 } = {}) {
  const st = { teacher: false, rate: 0.85 };
  return {
    get teacher() { return st.teacher; }, set teacher(v) { st.teacher = !!v; },
    get rate() { return st.rate; }, set rate(v) { st.rate = v; },
    speechAvailable: () => speech.available(),
    voices:()=>speech.voices?.()||[],get voicePreference(){return speech.preference||'';},setVoicePreference:value=>speech.setPreference?.(value),
    cancel: () => speech.cancel(),
    speakWord(text) { return st.teacher ? Promise.resolve(true) : speech.speak(text, { rate: st.rate }); },
    speakSentence(text) { return st.teacher ? Promise.resolve(true) : speech.speak(text, { rate: st.rate }); },
    // 不管老師朗讀模式，一定用裝置語音唸（考試用：考試沒有老師朗讀）
    speakReal(text, { timeoutMs: extendedTimeout } = {}) { return speech.speak(text, { rate: st.rate, ...(Number.isFinite(extendedTimeout) ? { timeoutMs: Math.min(30000, Math.max(5000, extendedTimeout)) } : {}) }); },
    // 字母音：不在清單或不能用就是 false，絕不改用瀏覽器語音
    playSound(soundId) {
      if (!registry.usable(soundId)) return Promise.resolve(false);
      const e = registry.get(soundId);
      if (e.src) return playFile(win, e.src, timeoutMs);
      if (e.placeholder && e.tone) return playTone(win, e.tone, toneMs);
      return Promise.resolve(false);
    },
    canScore: soundId => registry.canScore(soundId),
    // 這個 ID 是不是替代音（不是錄音）：自然拼讀只拿替代音代替沒錄的音，不會拿別的真人錄音來代替
    isPlaceholder: soundId => !!registry.get(soundId)?.placeholder,
  };
}
