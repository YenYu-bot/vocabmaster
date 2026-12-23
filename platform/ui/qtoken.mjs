// 題目號碼（原型的 QSEQ）：每換一題、開關遊戲畫面就加 1，並停掉正在唸的語音。
// 舊題目的語音回呼、計時器先 capture() 拿到當時的號碼，號碼不同就什麼都不做。
export function createQuestionToken({ onBump } = {}) {
  let seq = 0;
  return {
    bump() { seq++; try { onBump && onBump(); } catch {} return seq; },
    get current() { return seq; },
    capture() {
      const my = seq;
      const alive = () => my === seq;
      return { id: my, alive, guard: fn => (...args) => (alive() ? fn(...args) : undefined) };
    },
    // 綁在這一題的計時器：換題後觸發也不做事
    later(win, fn, ms) { const c = this.capture(); return win.setTimeout(c.guard(fn), ms); },
  };
}
