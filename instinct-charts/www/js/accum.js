/*
 * كاشف التجميع والتصريف
 *
 * السؤال: في حد بيلمّ السهم بهدوء، ولا بيصرّفه وسط الدوشة؟
 * مقياسان مستقلان من الإغلاق والأعلى والأدنى والحجم فقط (الافتتاح مصطنع في بيانات البورصة المصرية):
 *
 *   flow  ضغط الشراء (0–100) = متوسط أربع علامات:
 *         updn   حجم أيام الصعود مقابل أيام الهبوط، 40 جلسة
 *         bvc    صافي الحجم موزونًا بقوة حركة اليوم بالنسبة لتذبذب السهم، 40 جلسة
 *         absorb موضع الإغلاق داخل المدى في الأيام الثقيلة (≥ 1.3× المعتاد)، 40 جلسة
 *         hold   متوسط تفوّق السهم على السوق في الأيام التي نزل فيها السوق، 60 جلسة
 *   crowd الدوشة (0–100) = حجم آخر 20 جلسة مقابل الـ100 السابقة
 *
 * كل علامة تتحوّل إلى ترتيب مئوي بجداول CUTS (توزيعها على كل الأسهم منذ 2017)، فالرقم 80 يعني
 * «أعلى من 80٪ مما رأيناه في السوق». ثم:
 *   تصريف  flow في الثلث الأدنى و crowd في الثلث الأعلى
 *   تجميع  flow في الثلث الأعلى و crowd ليس في الثلث الأعلى
 *   زحمة   الاثنان في الثلث الأعلى: الشراء ظاهر للجميع
 *
 * النتائج في ACCUM_HISTORY يعيد tools/validate-signals.mjs حسابها. جانب التصريف هو الأقوى؛ جانب التجميع
 * ميزة صغيرة. و«سعر واقف مع حجم عالٍ» (التجميع الصامت الشائع) جُرّب ولم ينفع فلم يدخل هنا.
 */

const N = 40;
const HOLD_N = 60;
const VOL_N = 60;
const SIGMA_N = 120;
export const ACCUM_MIN_BARS = 140;
const MAX_JUMP = 0.35;
const CAP = 4; // جلسة شاذة لا تُحسب بأكثر من 4× المعتاد
const ACCUM_MIN_VALUE = 1e6; // متوسط قيمة التداول 20 جلسة، كما في الدراسة

/** حدود الترتيب المئوي (0، 5، 10 … 100) لكل علامة */
export const CUTS = {
  updn: [-0.995, -0.247, -0.156, -0.092, -0.043, 0, 0.037, 0.07, 0.101, 0.13, 0.158, 0.186, 0.213, 0.242, 0.272, 0.303, 0.337, 0.377, 0.426, 0.497, 1],
  bvc: [-0.739, -0.129, -0.068, -0.027, 0.005, 0.031, 0.054, 0.075, 0.095, 0.115, 0.133, 0.151, 0.171, 0.189, 0.209, 0.23, 0.253, 0.28, 0.313, 0.36, 0.867],
  absorb: [-1, -0.367, -0.258, -0.191, -0.142, -0.101, -0.065, -0.032, -0.001, 0.028, 0.054, 0.081, 0.106, 0.132, 0.159, 0.188, 0.222, 0.264, 0.329, 0.438, 1],
  hold: [-0.0859, -0.0155, -0.0122, -0.0102, -0.0086, -0.0072, -0.006, -0.0048, -0.0037, -0.0026, -0.0016, -0.0006, 0.0005, 0.0016, 0.0028, 0.004, 0.0055, 0.0071, 0.0092, 0.0128, 0.0446],
  mix: [2.7, 17.5, 23, 27.2, 31, 34.4, 37.7, 40.8, 43.8, 46.8, 49.7, 52.7, 55.8, 58.8, 62.1, 65.4, 69, 72.9, 77.4, 83.4, 98.5],
  crowd: [-3.037, -1.123, -0.889, -0.73, -0.604, -0.495, -0.397, -0.31, -0.226, -0.146, -0.063, 0.024, 0.116, 0.209, 0.306, 0.418, 0.548, 0.701, 0.906, 1.241, 6.649],
};

export const ZONE = { hi: 67, lo: 33 };

/**
 * بعد 20 جلسة من كل حالة: n قراءات غير متداخلة تقريبًا، x20 الفرق عن السوق ٪، beat نسبة ما سبق السوق
 * (المعتاد لأي سهم usual)، posYears السنوات الموجبة. وبجداول مبنية مما قبل 2022 وحده بقيت نتيجة
 * 2022–2026: تجميع +0.92٪ وتصريف −1.99٪. سنوات التصريف: سالبة 8 إلى 10 من 10 حسب طريقة المتوسط، والمكتوب أقلّها.
 * first: نسبة ما سبق السوق بعد أول جلسة في الحالة — كالمعتاد تقريبًا. الميزة كلها فيما استمر (CONFIRM جلستان).
 */
export const CONFIRM = 2;
export const ACCUM_HISTORY = {
  accum: { n: 1790, x20: 0.87, beat: 45, first: 40, posYears: 9, years: 10 },
  crowded: { n: 1300, x20: -0.3, beat: 41, posYears: 4, years: 10 },
  dist: { n: 720, x20: -1.7, beat: 36, first: 39, posYears: 2, years: 10 },
  usual: 41,
};

/** دالة التوزيع الطبيعي التراكمي */
function phi(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

/** موقع القيمة على جدول الحدود، 0–100 */
export function pctOf(v, cuts) {
  if (!cuts || v == null || !isFinite(v)) return null;
  const n = cuts.length - 1;
  if (v <= cuts[0]) return 0;
  if (v >= cuts[n]) return 100;
  let k = 0;
  while (k < n - 1 && v >= cuts[k + 1]) k++;
  const span = cuts[k + 1] - cuts[k];
  return ((k + (span > 0 ? (v - cuts[k]) / span : 0.5)) / n) * 100;
}

/** عائد السوق لكل جلسة من شموع المؤشر متساوي الأوزان: يوم ← عائد لوغاريتمي */
export function marketReturns(indexBars) {
  const m = new Map();
  for (let i = 1; i < (indexBars || []).length; i++) {
    const a = indexBars[i - 1].close;
    const b = indexBars[i].close;
    if (a > 0 && b > 0) m.set(Math.floor(indexBars[i].time / 86400), Math.log(b / a));
  }
  return m;
}

/** حجم معتاد (متوسط 60 جلسة) لكل شمعة */
function usualVolume(bars) {
  const out = new Float64Array(bars.length);
  let s = 0;
  for (let i = 0; i < bars.length; i++) {
    s += bars[i].volume || 0;
    if (i >= VOL_N) s -= bars[i - VOL_N].volume || 0;
    out[i] = s / Math.min(VOL_N, i + 1);
  }
  return out;
}

/**
 * العلامات الخام للجلسة i بما كان معروفًا عند إغلاقها فقط.
 * @param mkt ناتج marketReturns؛ بلا سوق تغيب علامة hold وحدها
 */
export function accumParts(bars, i, mkt, usual = usualVolume(bars)) {
  if (!bars || i < ACCUM_MIN_BARS || i >= bars.length) return null;
  let value = 0;
  for (let k = i - 19; k <= i; k++) value += bars[k].close * (bars[k].volume || 0);
  if (value / 20 < ACCUM_MIN_VALUE) return null;

  const ret = [];
  for (let k = i - SIGMA_N + 1; k <= i; k++) {
    const r = bars[k].close / bars[k - 1].close - 1;
    if (!isFinite(r) || Math.abs(r) > MAX_JUMP) return null; // تعديل رأسمال غير مضبوط داخل النافذة
    ret.push(r);
  }
  const mean = ret.reduce((a, b) => a + b, 0) / ret.length;
  const sigma = Math.sqrt(ret.reduce((a, b) => a + (b - mean) ** 2, 0) / (ret.length - 1)) || 0.01;

  let up = 0;
  let down = 0;
  let net = 0;
  let total = 0;
  let abs = 0;
  let heavy = 0;
  for (let k = i - N + 1; k <= i; k++) {
    const b = bars[k];
    const p = bars[k - 1].close;
    const w = Math.min(b.volume || 0, CAP * usual[k]);
    if (b.close > p) up += w;
    else if (b.close < p) down += w;
    net += w * (2 * phi((b.close / p - 1) / sigma) - 1);
    total += w;
    if (w >= 1.3 * usual[k]) {
      const hi = Math.max(b.high, p);
      const lo = Math.min(b.low, p);
      if (hi > lo) {
        abs += w * (((b.close - lo) / (hi - lo)) * 2 - 1);
        heavy += w;
      }
    }
  }

  let held = 0;
  let days = 0;
  if (mkt) {
    for (let k = i - HOLD_N + 1; k <= i; k++) {
      const m = mkt.get(Math.floor(bars[k].time / 86400));
      if (m == null || m >= -0.003) continue;
      held += Math.log(bars[k].close / bars[k - 1].close) - m;
      days++;
    }
  }

  let recent = 0;
  let before = 0;
  for (let k = i - 19; k <= i; k++) recent += bars[k].volume || 0;
  for (let k = i - 119; k <= i - 20; k++) before += bars[k].volume || 0;

  return {
    updn: up + down > 0 ? (up - down) / (up + down) : null,
    bvc: total > 0 ? net / total : null,
    absorb: heavy > 0 ? abs / heavy : null,
    hold: days >= 8 ? held / days : null,
    crowd: before > 0 && recent > 0 ? Math.log(recent / 20 / (before / 100)) : null,
  };
}

const FLOW_KEYS = ['updn', 'bvc', 'absorb', 'hold'];

/** متوسط الترتيب المئوي للعلامات الأربع؛ الغائبة تُحسب 50 */
export function mixOf(parts, cuts = CUTS) {
  if (!parts) return null;
  let s = 0;
  for (const k of FLOW_KEYS) s += pctOf(parts[k], cuts[k]) ?? 50;
  return s / FLOW_KEYS.length;
}

export function zoneOf(flow, crowd) {
  if (flow == null || crowd == null) return null;
  if (flow <= ZONE.lo && crowd >= ZONE.hi) return 'dist';
  if (flow >= ZONE.hi && crowd >= ZONE.hi) return 'crowded';
  if (flow >= ZONE.hi) return 'accum';
  return 'none';
}

/** قراءة الجلسة i: { flow, crowd, zone, parts } أو null */
export function accumAt(bars, i, mkt, usual, cuts = CUTS) {
  const parts = accumParts(bars, i, mkt, usual);
  if (!parts || parts.crowd == null) return null;
  const flow = pctOf(mixOf(parts, cuts), cuts.mix);
  const crowd = pctOf(parts.crowd, cuts.crowd);
  return { time: bars[i].time, flow, crowd, zone: zoneOf(flow, crowd), parts };
}

/** سلسلة آخر `count` جلسة، للرسم تحت الشارت */
export function accumSeries(bars, mkt, count = 400) {
  const usual = usualVolume(bars || []);
  const out = [];
  for (let i = Math.max(ACCUM_MIN_BARS, (bars || []).length - count); i < (bars || []).length; i++) {
    const r = accumAt(bars, i, mkt, usual);
    if (r) out.push({ ...r, index: i });
  }
  return out;
}

export const _internals = { usualVolume, phi, FLOW_KEYS };
