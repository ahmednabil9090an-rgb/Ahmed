/* اختبارات حزم الشموع: الفكّ يجب أن يُعيد الأصل تمامًا */

import { suite, test, assert, equal, close, bar, rng } from './harness.mjs';
import { packBars, unpackBars, assertRoundTrip } from '../www/js/packbars.js';

/** سلسلة واقعية: فجوات نهاية الأسبوع وأسعار متحرّكة */
function series(n, start, seed = 5, decimals = 2) {
  const r = rng(seed);
  const out = [];
  let t = 1700000000;
  let p = start;
  const q = (v) => +v.toFixed(decimals);
  for (let i = 0; i < n; i++) {
    p *= 1 + (r() - 0.5) * 0.06;
    const c = q(p);
    out.push({
      time: t,
      open: q(c * (1 + (r() - 0.5) * 0.01)),
      high: q(c * (1 + r() * 0.02)),
      low: q(c * (1 - r() * 0.02)),
      close: c,
      volume: Math.round(r() * 2e6),
    });
    // عطلة بعد كل خمس جلسات
    t += (i % 5 === 4 ? 3 : 1) * 86400;
  }
  return out;
}

suite('حزم الشموع', () => {
  test('الفكّ يُعيد الأصل رقمًا رقمًا', () => {
    assert(assertRoundTrip(series(500, 120), 'سلسلة عادية'), 'تطابق');
  });

  test('يحفظ الأسعار ذات الأربع خانات العشرية', () => {
    assert(assertRoundTrip(series(300, 0.42, 9, 4), 'سهم رخيص'), 'تطابق');
  });

  test('يحفظ الأسعار الكبيرة', () => {
    assert(assertRoundTrip(series(300, 3650, 3), 'ذهب'), 'تطابق');
  });

  test('يحفظ الأزمنة بفجواتها', () => {
    const b = series(60, 50);
    const back = unpackBars(packBars(b));
    b.forEach((x, i) => equal(back[i].time, x.time, `الزمن ${i}`));
  });

  test('يحفظ الأحجام الكبيرة', () => {
    const b = series(50, 10);
    b[10].volume = 778463760;
    b[20].volume = 0;
    const back = unpackBars(packBars(b));
    equal(back[10].volume, 778463760, 'حجم ضخم');
    equal(back[20].volume, 0, 'حجم صفر');
  });

  test('يحفظ ترتيب المدى: الأعلى فوق والأدنى تحت', () => {
    const back = unpackBars(packBars(series(200, 80, 11)));
    back.forEach((x, i) => {
      assert(x.high >= x.close - 1e-9, `الأعلى دون الإغلاق عند ${i}`);
      assert(x.low <= x.close + 1e-9, `الأدنى فوق الإغلاق عند ${i}`);
    });
  });

  test('يصمد أمام قفزة كبيرة في السعر', () => {
    const b = series(100, 100);
    for (let i = 50; i < 100; i++) {
      b[i].open /= 5; b[i].high /= 5; b[i].low /= 5; b[i].close /= 5;
      b[i] = Object.fromEntries(Object.entries(b[i]).map(([k, v]) =>
        [k, k === 'time' || k === 'volume' ? v : +v.toFixed(4)]));
    }
    assert(assertRoundTrip(b, 'قفزة'), 'تطابق');
  });

  test('شمعة واحدة وسلسلة فارغة', () => {
    equal(unpackBars(packBars([])).length, 0, 'فارغة');
    const one = [bar(1700000000, 10, 11, 9, 10.5, 100)];
    const back = unpackBars(packBars(one));
    equal(back.length, 1, 'الطول');
    close(back[0].close, 10.5, 1e-9, 'الإغلاق');
    close(back[0].high, 11, 1e-9, 'الأعلى');
  });

  test('التحقّق يرفض بيانات مُفسَدة', () => {
    const b = series(50, 30);
    const packed = packBars(b);
    // إفساد حقل واحد
    packed.d = packed.d.replace(/^([^;]*;)([^;]*)/, '$1zz');
    let threw = false;
    try {
      const back = unpackBars(packed);
      for (let i = 0; i < b.length; i++) {
        if (Math.abs(back[i].close - b[i].close) > 1e-9) { threw = true; break; }
      }
    } catch { threw = true; }
    assert(threw, 'كان يجب أن يُكتشف الإفساد');
  });

  test('الحزم يصغّر الحجم بمقدار معتبر', () => {
    const b = series(1100, 125);
    const plain = JSON.stringify(
      b.map((x) => [x.time, x.open, x.high, x.low, x.close, x.volume])
    ).length;
    const packedLen = JSON.stringify(packBars(b)).length;
    const ratio = plain / packedLen;
    assert(ratio >= 1.8, `النسبة ${ratio.toFixed(2)} فقط (${plain} ← ${packedLen})`);
  });
});
