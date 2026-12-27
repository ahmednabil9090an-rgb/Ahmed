/*
 * وضع إعادة التشغيل: يعيد تشغيل الشموع من نقطة محددة بسرعات مختلفة،
 * بحيث يمكن التدرّب على القرار قبل أن تُكشف بقية الشموع.
 */

/** أقل ما يكفي التحليل: دونه تتحرك الشموع وتبقى الخطة على قراءة قديمة */
const MIN_BARS = 20;

/**
 * المدى المعروض بعد أن انتقلت آخر شمعة من prevLast إلى last.
 * آخر شمعة على الشاشة؟ تبقى في مكانها ويتحرك الشارت معها. رجع المستخدم ينظر في القديم؟ لا نزحزحه،
 * إلا إن قفز بالشريط إلى موضع آخر فنلحق به.
 */
export function followRange(range, prevLast, last) {
  const inside = (i) => i >= range.from && i <= range.to;
  const d = last - prevLast;
  if (inside(prevLast)) return { from: range.from + d, to: range.to + d };
  if (Math.abs(d) <= 1 || inside(last)) return { from: range.from, to: range.to };
  const w = range.to - range.from;
  return { from: last - w * 0.86, to: last + w * 0.14 };
}

export class Replay {
  constructor({ onFrame, onState }) {
    this.full = [];
    this.index = 0;
    this.min = 0;
    this.playing = false;
    this.speed = 1; // شمعة في الثانية × المعامل
    this.timer = null;
    this.onFrame = onFrame;
    this.onState = onState;
    this.active = false;
  }

  /** @returns {boolean} هل بدأت؟ سلسلة أقصر من أن تُحلَّل لا تُعاد */
  start(bars, startIndex) {
    if (!bars || bars.length <= MIN_BARS) return false;
    this._clear();
    this.full = bars;
    this.active = true;
    this.min = Math.min(bars.length - 1, Math.max(MIN_BARS - 1, Math.min(40, Math.floor(bars.length * 0.1))));
    this.index = this._clamp(startIndex ?? Math.floor(bars.length * 0.6));
    this._frame(true);
    return true;
  }

  stop() {
    this._clear();
    this.active = false;
    this._state();
  }

  get visibleBars() {
    return this.full.slice(0, this.index + 1);
  }

  play() {
    if (!this.active || this.playing || this.index >= this.full.length - 1) return;
    this.playing = true;
    const wait = () => (this.timer = setTimeout(tick, Math.max(40, 700 / this.speed)));
    const tick = () => {
      if (!this.playing) return;
      this.index++;
      if (this.index >= this.full.length - 1) this._clear();
      this._frame();
      if (this.playing) wait();
    };
    wait();
    this._state();
  }

  pause() {
    this._clear();
    this._state();
  }

  toggle() {
    this.playing ? this.pause() : this.play();
  }

  step(n = 1) {
    if (!this.active) return;
    this._clear();
    this._moveTo(this.index + n);
  }

  seekRatio(r) {
    if (this.active) this._moveTo(Math.round((this.full.length - 1) * r));
  }

  setSpeed(s) {
    this.speed = s;
    this._state();
  }

  _clamp(i) {
    return Math.max(this.min, Math.min(this.full.length - 1, i));
  }

  _clear() {
    this.playing = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  _moveTo(i) {
    const next = this._clamp(i);
    if (next === this.index) return this._state();
    this.index = next;
    this._frame();
  }

  /** شمعة جديدة: إعادة حساب ورسم. أما الإيقاف وتغيير السرعة فلا يعيدان الحساب */
  _frame(first = false) {
    if (this.onFrame) this.onFrame(this.visibleBars, { first });
    this._state();
  }

  _state() {
    if (this.onState)
      this.onState({
        active: this.active,
        playing: this.playing,
        index: this.index,
        total: this.full.length,
        speed: this.speed,
        bar: this.full[this.index],
      });
  }
}
