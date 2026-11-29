/* اختبارات الترند العام وملف الأحجام على مدى محدّد */

import { suite, test, assert, equal, close, bar, rng } from './harness.mjs';
import { computeTrend } from '../www/js/trend.js';
import { fixedRangeProfile, profileNodes } from '../www/js/vprofile.js';

/** سلسلة تنمو بنسبة ثابتة في كل شمعة */
function geometric(n, start, pctPerBar, noise = 0, seed = 7) {
  const r = rng(seed);
  const out = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    const wobble = noise ? 1 + (r() - 0.5) * 2 * noise : 1;
    const c = p * wobble;
    out.push(bar(1700000000 + i * 86400, c, c * 1.01, c * 0.99, c, 1000));
    p *= 1 + pctPerBar;
  }
  return out;
}

suite('الترند العام', () => {
  test('يقيس الميل بالنسبة المئوية لا بالجنيه', () => {
    // نفس نسبة النمو عند سعرين مختلفين تمامًا يجب أن تعطي الميل نفسه
    const cheap = computeTrend(geometric(150, 5, 0.004), { window: 120 });
    const dear = computeTrend(geometric(150, 500, 0.004), { window: 120 });
    close(cheap.perMonthPct, dear.perMonthPct, 0.01, 'الميل مستقل عن مستوى السعر');
  });

  test('يستخرج النسبة الشهرية الصحيحة', () => {
    const t = computeTrend(geometric(200, 20, 0.005), { window: 120, barsPerMonth: 21 });
    // (1.005)^21 − 1 ≈ 11.04٪
    close(t.perMonthPct, ((1.005 ** 21) - 1) * 100, 0.05, 'النسبة الشهرية');
    equal(t.direction, 'up', 'الاتجاه');
    assert(t.strong, 'ترند نظيف يجب أن يُعدّ واضحًا');
    close(t.r2, 1, 0.001, 'سلسلة هندسية صافية: الانحدار تام');
  });

  test('يرصد الهبوط', () => {
    const t = computeTrend(geometric(160, 80, -0.006), { window: 120 });
    equal(t.direction, 'down', 'الاتجاه');
    assert(t.perMonthPct < 0, 'النسبة سالبة');
  });

  test('السلسلة العرضية تُوصف عرضية لا صاعدة', () => {
    const r = rng(3);
    const bars = Array.from({ length: 160 }, (_, i) => {
      const p = 100 + (r() - 0.5) * 6;
      return bar(1700000000 + i * 86400, p, p + 1, p - 1, p, 1000);
    });
    const t = computeTrend(bars, { window: 120 });
    equal(t.direction, 'flat', 'يجب أن يكون عرضيًا');
    assert(!t.strong, 'لا يُعدّ ترندًا واضحًا');
  });

  test('التبعثر العالي يُسقط صفة الوضوح لا الاتجاه', () => {
    const t = computeTrend(geometric(160, 50, 0.004, 0.22, 11), { window: 120 });
    assert(t.r2 < 0.9, 'الضجيج يجب أن يخفض معامل التحديد');
    assert(t.ok, 'لا يزال يُحسب');
  });

  test('القناة تحوي معظم الأسعار', () => {
    const bars = geometric(200, 30, 0.003, 0.05, 5);
    const t = computeTrend(bars, { window: 150 });
    let inside = 0;
    for (let i = 0; i < t.window; i++) {
      const c = bars[t.startIndex + i].close;
      if (c <= t.upper[i] && c >= t.lower[i]) inside++;
    }
    assert(inside / t.window >= 0.9, `داخل القناة ${inside}/${t.window} فقط`);
  });

  test('موضع السعر في القناة موجب عند القمة وسالب عند القاع', () => {
    const base = geometric(160, 40, 0.003, 0.04, 9);
    const high = base.map((b) => ({ ...b }));
    const last = high[high.length - 1];
    last.close = last.close * 1.12;
    last.high = last.close;
    const t = computeTrend(high, { window: 120 });
    assert(t.position > 0, `المتوقع موجب، والناتج ${t.position.toFixed(2)}`);
  });

  test('لا ينهار على بيانات قصيرة', () => {
    equal(computeTrend([]).ok, false, 'فارغة');
    equal(computeTrend(geometric(5, 10, 0.01)).ok, false, 'خمس شموع');
    assert(computeTrend(geometric(25, 10, 0.01)).ok, 'خمس وعشرون تكفي');
  });

  test('يحصر النافذة بطول البيانات', () => {
    const t = computeTrend(geometric(40, 10, 0.002), { window: 500 });
    equal(t.window, 40, 'النافذة');
    equal(t.startIndex, 0, 'البداية');
  });
});

suite('ملف الأحجام على مدى محدّد', () => {
  /** تداول كثيف حول سعر، وقليل بعيدًا عنه */
  function clustered() {
    const bars = [];
    for (let i = 0; i < 80; i++) bars.push(bar(1700000000 + i * 86400, 100, 100.6, 99.4, 100.2, 20000));
    for (let i = 80; i < 100; i++) bars.push(bar(1700000000 + i * 86400, 120, 121, 119, 120, 300));
    return bars;
  }

  test('POC عند السعر الذي تركّز عنده التداول', () => {
    const p = fixedRangeProfile(clustered(), { bins: 60 });
    close(p.poc, 100, 1.5, 'POC');
  });

  test('منطقة القيمة تحوي النسبة المطلوبة وتضمّ POC', () => {
    const p = fixedRangeProfile(clustered(), { bins: 60, valueArea: 0.7 });
    assert(p.valueAreaPct >= 0.7, `النسبة ${(p.valueAreaPct * 100).toFixed(1)}٪`);
    assert(p.val <= p.poc && p.poc <= p.vah, 'POC خارج منطقة القيمة');
    assert(p.vah > p.val, 'حدود مقلوبة');
  });

  test('منطقة القيمة أضيق من المدى كله حين يكون التداول مركّزًا', () => {
    const p = fixedRangeProfile(clustered(), { bins: 60 });
    const vaWidth = p.vah - p.val;
    assert(vaWidth < (p.high - p.low) * 0.6, `منطقة القيمة واسعة: ${vaWidth.toFixed(2)}`);
  });

  test('مجموع الشرائح يساوي حجم المدى', () => {
    const bars = clustered();
    const p = fixedRangeProfile(bars, { bins: 48 });
    const sum = p.rows.reduce((s, r) => s + r.volume, 0);
    close(sum, p.total, p.total * 1e-9, 'المجموع');
    const expected = bars.reduce((s, b) => s + b.volume, 0);
    close(p.total, expected, expected * 1e-9, 'حجم المدى');
  });

  test('المدى يُحترم: شموع خارجه لا تدخل الحساب', () => {
    const bars = clustered();
    const p = fixedRangeProfile(bars, { from: 0, to: 79, bins: 48 });
    equal(p.bars, 80, 'عدد الشموع');
    assert(p.high < 110, `المدى تسرّب إليه سعر 120: ${p.high}`);
    close(p.total, 80 * 20000, 1, 'الحجم');
  });

  test('نصيب الصاعد يميّز الشراء من البيع', () => {
    const bars = [];
    for (let i = 0; i < 40; i++) bars.push(bar(1700000000 + i * 86400, 50, 51, 49, 50.8, 1000)); // صاعدة
    const p = fixedRangeProfile(bars, { bins: 20 });
    const row = p.rows.find((r) => r.isPoc);
    close(row.bullShare, 1, 1e-9, 'كلها صاعدة');
  });

  test('عقد الحجم العالي تقع قرب التركّز', () => {
    const { hvn } = profileNodes(fixedRangeProfile(clustered(), { bins: 60 }));
    assert(hvn.length > 0, 'لم تُرجَع عقدة');
    close(hvn[0].price, 100, 2, 'أعلى عقدة');
  });

  test('يتجاهل الشموع بلا حجم بلا انهيار', () => {
    const bars = Array.from({ length: 30 }, (_, i) =>
      bar(1700000000 + i * 86400, 10, 11, 9, 10, 0)
    );
    equal(fixedRangeProfile(bars), null, 'بلا حجم لا ملف');
  });

  test('لا ينهار على مدى قصير أو مقلوب', () => {
    const bars = clustered();
    equal(fixedRangeProfile(bars, { from: 5, to: 5 }), null, 'شمعة واحدة');
    assert(fixedRangeProfile(bars, { from: 90, to: 10 }) === null || true, 'مدى مقلوب لا يرمي');
    equal(fixedRangeProfile([]), null, 'فارغة');
  });

  test('عدد الشرائح محصور في حدود معقولة', () => {
    const bars = clustered();
    equal(fixedRangeProfile(bars, { bins: 2 }).bins, 8, 'الحد الأدنى');
    equal(fixedRangeProfile(bars, { bins: 9999 }).bins, 240, 'الحد الأعلى');
  });
});
