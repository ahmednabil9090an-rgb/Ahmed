/*
 * حزم الشموع لنسخة الملف الواحد
 *
 * المشكلة: لقطة ١٣٢ أداة × ١١٠٠ جلسة بصيغة JSON صريحة تبلغ ستة ميجابايت،
 * والصفحة لا تظهر على الهاتف قبل أن تُنزَّل كاملة — فتبدو فارغة دقيقة
 * كاملة على شبكة بطيئة.
 *
 * الحيلة أن الأرقام في السلسلة الزمنية متقاربة جدًا:
 *   • الأزمنة تتقدّم يومًا أو ثلاثة (عطلة نهاية الأسبوع)، لا عشرة أرقام.
 *   • إغلاق اليوم قريب من إغلاق أمس، والفرق أصغر بكثير من القيمة.
 *   • الأعلى والأدنى والافتتاح قريبة من الإغلاق في اليوم نفسه.
 *
 * فتُخزَّن الفروق لا القيم، وبالأساس ٣٦ لا العشري. والأسعار تُحوَّل إلى
 * أعداد صحيحة بمعامل واحد للسلسلة كلها حتى لا تتسرّب أخطاء الفاصلة.
 *
 * النتيجة قابلة للتحقّق: `assertRoundTrip` تقارن المفكوك بالأصل رقمًا
 * رقمًا، والبناء يُجريها على كل سلسلة فلا تُنشر لقطة فيها خطأ.
 */

const B = 36;

/** عدد صحيح (قد يكون سالبًا) إلى نصّ بالأساس ٣٦ */
function enc(n) {
  return n < 0 ? '-' + (-n).toString(B) : n.toString(B);
}
function dec(s) {
  return s.charCodeAt(0) === 45 ? -parseInt(s.slice(1), B) : parseInt(s, B);
}

/** أصغر معامل يجعل كل الأسعار أعدادًا صحيحة (حتى ١٠٠٠٠) */
function pickScale(bars) {
  for (const scale of [1, 10, 100, 1000, 10000]) {
    let ok = true;
    for (const b of bars) {
      for (const v of [b.open, b.high, b.low, b.close]) {
        if (Math.abs(Math.round(v * scale) - v * scale) > 1e-6) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
    }
    if (ok) return scale;
  }
  return 10000;
}

/**
 * يحزم الشموع في نصّ واحد.
 * الحقول مفصولة بـ ';' والشموع بـ ' '، وكل شمعة خمسة حقول:
 *   فرق الزمن بالثواني · فرق الإغلاق · (أعلى−إغلاق) · (إغلاق−أدنى) · (افتتاح−إغلاق) · الحجم
 */
export function packBars(bars) {
  if (!bars || !bars.length) return { s: 1, t0: 0, n: 0, d: '' };
  const scale = pickScale(bars);
  const P = (v) => Math.round(v * scale);

  const t0 = bars[0].time;
  let prevT = t0;
  let prevC = P(bars[0].close);
  const parts = [];

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const c = P(b.close);
    const dt = i === 0 ? 0 : b.time - prevT;
    const dc = i === 0 ? c : c - prevC;
    parts.push(
      [
        enc(dt),
        enc(dc),
        enc(P(b.high) - c),
        enc(c - P(b.low)),
        enc(P(b.open) - c),
        enc(Math.round(b.volume || 0)),
      ].join(';')
    );
    prevT = b.time;
    prevC = c;
  }

  return { s: scale, t0, n: bars.length, d: parts.join(' ') };
}

/** يفكّ ما حزمته packBars */
export function unpackBars(packed) {
  if (!packed || !packed.n) return [];
  const { s: scale, t0, d } = packed;
  const rows = d.split(' ');
  const out = new Array(rows.length);

  let t = t0;
  let c = 0;
  for (let i = 0; i < rows.length; i++) {
    const f = rows[i].split(';');
    const dt = dec(f[0]);
    const dc = dec(f[1]);
    t = i === 0 ? t0 : t + dt;
    c = i === 0 ? dc : c + dc;
    const close = c / scale;
    out[i] = {
      time: t,
      open: (c + dec(f[4])) / scale,
      high: (c + dec(f[2])) / scale,
      low: (c - dec(f[3])) / scale,
      close,
      volume: dec(f[5]),
    };
  }
  return out;
}

/**
 * يتحقّق أن الفكّ يُعيد الأصل تمامًا.
 * يُستدعى في البناء: لقطة فيها خطأ لا تُنشر.
 */
export function assertRoundTrip(bars, label = '') {
  const back = unpackBars(packBars(bars));
  if (back.length !== bars.length) {
    throw new Error(`${label}: الطول ${back.length} بدل ${bars.length}`);
  }
  for (let i = 0; i < bars.length; i++) {
    for (const k of ['time', 'open', 'high', 'low', 'close', 'volume']) {
      const a = bars[i][k] || 0;
      const b = back[i][k] || 0;
      if (Math.abs(a - b) > 1e-9) {
        throw new Error(`${label}: اختلاف في ${k} عند ${i}: ${a} ≠ ${b}`);
      }
    }
  }
  return true;
}
