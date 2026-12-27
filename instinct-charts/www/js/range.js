/*
 * المدى المتوقع: السهم ده ممكن يتحرك قد إيه في 20 جلسة؟
 *
 * ليس توقعًا للاتجاه. تذبذب السهم الحديث (متوسط أسّي لمربعات العوائد اليومية: 60٪ سريع α=0.06 و40٪
 * بطيء α=0.01) يُحوَّل إلى مدى بحدود Z المأخوذة من توزيع أسهم البورصة المصرية نفسها لا من الجرس الطبيعي:
 * 8 مرات من 10 يغلق السهم داخله بعد 20 جلسة. TOUCH: احتمال أن يُغلق السهم عند مستوى أبعد من السعر الحالي
 * بـ d «أسبوع تذبذب» مرة واحدة على الأقل خلال 20 جلسة. tools/validate-signals.mjs يعيد حساب التغطية.
 */

export const RANGE_N = 20;
export const RANGE_Z = { lo: -2.288, mid: 0.098, hi: 3.092 };
/** [المسافة بأسابيع التذبذب، احتمال إقفال تحت المستوى خلال 20 جلسة ٪] */
export const TOUCH = [[0, 100], [0.5, 63], [1, 45], [1.5, 31], [2, 21], [2.5, 14], [3, 10]];
/** نسبة ما أُغلق داخل المدى بعد 20 جلسة، وأقل وأعلى سنة (2017–2026) */
export const RANGE_COVER = { inside: 80, worstYear: 75, bestYear: 87, n: 37715 };
const MIN_BARS = 120;

/** تذبذب يومي (لوغاريتمي) لكل شمعة، بما عُرف عند إغلاقها فقط */
export function dailyVol(bars) {
  const out = new Float64Array(bars.length);
  let a = 0;
  let b = 0;
  for (let i = 1; i < bars.length; i++) {
    const r = Math.log(bars[i].close / bars[i - 1].close);
    const R = isFinite(r) && Math.abs(r) <= 0.35 ? r * r : 0;
    a = i < 20 ? a + (R - a) / i : a + (R - a) * 0.06;
    b = i < MIN_BARS ? b + (R - b) / i : b + (R - b) * 0.01;
    out[i] = Math.sqrt(0.6 * a + 0.4 * b);
  }
  return out;
}

/**
 * @returns { close, week, lo, mid, hi, path: [{ j, lo, mid, hi }] } — week تذبذب الأسبوع لوغاريتميًا
 */
export function expectedRange(bars, i = (bars?.length || 0) - 1, vol = null) {
  if (!bars || i < MIN_BARS || i >= bars.length) return null;
  const s = (vol || dailyVol(bars))[i];
  const c = bars[i].close;
  if (!(s > 0) || !(c > 0)) return null;
  const week = s * Math.sqrt(5);
  const at = (z, j) => c * Math.exp(z * week * Math.sqrt(j / RANGE_N));
  const path = Array.from({ length: RANGE_N + 1 }, (_, j) => ({ j, lo: at(RANGE_Z.lo, j), mid: at(RANGE_Z.mid, j), hi: at(RANGE_Z.hi, j) }));
  const e = path[RANGE_N];
  return { index: i, time: bars[i].time, close: c, week, lo: e.lo, mid: e.mid, hi: e.hi, path };
}

/** احتمال (٪) أن يُغلق السهم عند `level` أو تحته مرة خلال 20 جلسة؛ null فوق السعر الحالي */
export function touchOdds(range, level) {
  if (!range || !(level > 0) || level >= range.close) return null;
  const d = Math.log(range.close / level) / range.week;
  const n = TOUCH.length - 1;
  if (d >= TOUCH[n][0]) return TOUCH[n][1];
  let k = 0;
  while (d > TOUCH[k + 1][0]) k++;
  const [x0, y0] = TOUCH[k];
  const [x1, y1] = TOUCH[k + 1];
  return y0 + ((d - x0) / (x1 - x0)) * (y1 - y0);
}
