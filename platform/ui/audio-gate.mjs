// 聽完才作答：綁一顆「聽」按鈕（[data-speak]），語音播完才解鎖 root 裡的作答元件（[data-answer]）。
// 題目答完以後（q.dataset.done === '1'），再按播放只是重聽，不會重新開放作答。
// 播放途中換題：號碼（token）不同，舊的回呼直接作廢，不解鎖新題、不改畫面。
// 沒有英文語音：照原型，鎖住不算錯，提示可以再聽或請老師切到「老師朗讀」。
// speak：要播的不是整個字時（例如自然拼讀一個一個的字母音）換成自己的播放函式，回傳 Promise<boolean>（true＝播完）。
// cue：老師端畫面要顯示的字（預設就是 word）。
export const speakBtnHtml = (label = '🔊 聽發音') =>
  `<button class="speak" data-speak type="button">${label}</button><div class="audio-state" aria-live="polite"></div><div class="teacher-slot"></div>`;

export const NO_AUDIO_NOTE = '聲音沒有播完，這題先不能作答，也不算錯。可以再聽一次，或請老師切到「老師朗讀」。';
// 考試：沒有老師朗讀（P0：老師朗讀會把要唸的字＝答案送到別的畫面）。語音失敗就明確說，作答繼續鎖住，絕不無聲解鎖。
export const EXAM_NO_AUDIO_NOTE = '聲音沒有播完，這題先不能作答，也不算錯。考試中不能用老師朗讀：請再按一次「聽發音」；一直沒有聲音，請告訴老師換一台有英文語音的裝置。';
// 考試用的聲音：老師朗讀永遠是關的（設了也沒用），單字一定用裝置語音唸
export function examAudio(audio) {
  return {
    get teacher() { return false; }, set teacher(v) {},
    get rate() { return audio.rate; }, set rate(v) { audio.rate = v; },
    speechAvailable: () => audio.speechAvailable(), cancel: () => audio.cancel(),
    speakWord: text => audio.speakReal(text), speakSentence: text => audio.speakReal(text),
    playSound: id => audio.playSound(id), canScore: id => audio.canScore(id), isPlaceholder: id => audio.isPlaceholder(id),
  };
}

export function audioGate({ root, q, word, audio, token, onReady, postCue, onLockChange, speak, cue = word, note: noAudio = NO_AUDIO_NOTE }) {
  const btn = root.querySelector('[data-speak]');
  const note = root.querySelector('.audio-state');
  const answered = () => !!q && q.dataset.done === '1';
  const lock = on => { root.querySelectorAll('[data-answer]').forEach(b => { b.disabled = on; }); onLockChange && onLockChange(on); };
  const my = token.capture();
  const alive = () => my.alive() && btn && btn.isConnected;
  let open = false;
  lock(true);
  const play = async () => {
    if (!alive()) return;
    const tm = audio.teacher;
    if (tm && postCue) postCue(cue);
    btn.classList.add('playing');
    btn.textContent = tm ? '老師唸完了，開始作答' : '播放中…';
    const ok = tm ? true : await (speak ? speak() : audio.speakWord(word));
    if (!alive()) return;
    btn.classList.remove('playing');
    btn.textContent = tm ? '🔁 老師再唸一次' : '🔊 再聽一次';
    if (answered() || open) { if (note) note.innerHTML = ''; return; }
    if (ok) { open = true; lock(false); if (note) note.innerHTML = ''; onReady && onReady(); }
    else if (note) note.innerHTML = `<span class="audio-note">${noAudio}</span>`;
  };
  btn.addEventListener('click', play);
  if (audio.teacher) {
    if (postCue) postCue(cue);
    btn.textContent = '老師唸完了，開始作答';
    const slot = root.querySelector('.teacher-slot');
    if (slot) slot.innerHTML = '<span class="teacher-tip">請聽老師唸。要唸的字只在老師端畫面，學生畫面不顯示。</span>';
  }
  return { play, isOpen: () => open };
}
