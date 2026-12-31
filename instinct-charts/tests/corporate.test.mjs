/* اختبارات تصحيح أحداث رأس المال: التقسيمات والاكتتابات */

import { suite, test, assert, equal, close, bar } from './harness.mjs';
import { adjustCorporateActions, dropPhantomSessions, CORPORATE_GAP, normalizeChart, completeLiveBar, foldLiveRow } from '../www/js/provider.js';

/** سلسلة مستقرة حول سعر معيّن */
function flat(n, price, startTime = 1700000000, vol = 1000) {
  return Array.from({ length: n }, (_, i) =>
    bar(startTime + i * 86400, price, price * 1.01, price * 0.99, price, vol)
  );
}

/** يطبّق تقسيمًا على الشموع من الموضع k فصاعدًا (كما يصل من المزوّد بلا تصحيح) */
function withSplit(n, price, k, ratio, vol = 1000) {
  const b = flat(n, price, 1700000000, vol);
  for (let i = k; i < n; i++) {
    b[i].open /= ratio;
    b[i].high /= ratio;
    b[i].low /= ratio;
    b[i].close /= ratio;
    b[i].volume = vol * ratio;
  }
  return b;
}

suite('كشف أحداث رأس المال', () => {
  test('يرصد تقسيمًا خمسة إلى واحد ويصحّحه', () => {
    const bars = withSplit(40, 100, 20, 5);
    const ev = adjustCorporateActions(bars);
    equal(ev.length, 1, 'عدد الأحداث');
    close(ev[0].ratio, 5, 0.01, 'نسبة التقسيم');
    // السلسلة كلها صارت على أساس السعر بعد التقسيم
    close(bars[0].close, 20, 1e-9, 'أول شمعة بعد التصحيح');
    close(bars[39].close, 20, 1e-9, 'آخر شمعة لم تتغيّر');
  });

  test('بلاغ واحد لا يُطبَّق على قفزتين متجاورتين', () => {
    // سهم مجاني 1.08 يوم 20، وقفزة حركة عادية (−6٪) بعده بأربع جلسات داخل مدى البلاغ
    const bars = withSplit(40, 100, 20, 1.08);
    for (let i = 24; i < 40; i++) for (const f of ['open', 'high', 'low', 'close']) bars[i][f] *= 0.94;
    const ev = adjustCorporateActions(bars, [{ time: bars[20].time, numerator: 1.08, denominator: 1 }]);
    equal(ev.length, 1, 'عدد الأحداث');
    close(bars[0].close, 100 / 1.08, 1e-6, 'قُسمت مرة واحدة');
  });

  test('قيمة التداول لا تتغيّر بالتصحيح', () => {
    // عدد الأسهم يزيد بنفس نسبة انخفاض السعر، فالقيمة ثابتة
    const bars = withSplit(40, 100, 20, 5);
    const before = bars[0].close * bars[0].volume;
    adjustCorporateActions(bars);
    close(bars[0].close * bars[0].volume, before, before * 1e-6, 'قيمة تداول أول شمعة');
  });

  test('لا تبقى فجوة بعد التصحيح', () => {
    const bars = withSplit(60, 80, 30, 4);
    adjustCorporateActions(bars);
    for (let i = 1; i < bars.length; i++) {
      const pc = bars[i - 1].close;
      const gap = pc > bars[i].high ? pc / bars[i].high : bars[i].low > pc ? bars[i].low / pc : 1;
      assert(gap < 1.1, `فجوة متبقية عند ${i}: ${gap.toFixed(2)}`);
    }
  });

  test('يعالج أكثر من حدث في السلسلة نفسها', () => {
    let bars = flat(90, 1000);
    // تقسيمان متتاليان: 2 ثم 5
    for (let i = 30; i < 90; i++) {
      bars[i].open /= 2; bars[i].high /= 2; bars[i].low /= 2; bars[i].close /= 2;
    }
    for (let i = 60; i < 90; i++) {
      bars[i].open /= 5; bars[i].high /= 5; bars[i].low /= 5; bars[i].close /= 5;
    }
    const ev = adjustCorporateActions(bars);
    equal(ev.length, 2, 'عدد الأحداث');
    // 1000 ÷ 2 ÷ 5 = 100
    close(bars[0].close, 100, 1e-6, 'أول شمعة تُقاس بأساس اليوم');
    close(bars[89].close, 100, 1e-6, 'آخر شمعة');
  });

  test('لا يلمس سلسلة سليمة', () => {
    const bars = flat(50, 42);
    const snapshot = bars.map((b) => b.close);
    equal(adjustCorporateActions(bars).length, 0, 'لا أحداث');
    bars.forEach((b, i) => close(b.close, snapshot[i], 1e-12, `الشمعة ${i}`));
  });

  test('لا يخلط حركة سعر عنيفة بحدث رأس مال', () => {
    // هبوط 30٪ في جلسة: كبير لكنه حركة حقيقية، وإغلاق الأمس قريب من المدى
    const bars = flat(40, 100);
    for (let i = 20; i < 40; i++) {
      bars[i].open = 70; bars[i].close = 70; bars[i].high = 99; bars[i].low = 68;
    }
    equal(adjustCorporateActions(bars).length, 0, 'يجب ألا يُعدّ حدثًا');
  });

  test('العتبة مبنية على بُعد إغلاق الأمس عن مدى الشمعة', () => {
    // فجوة تحت العتبة لا تُصحَّح
    const small = flat(30, 100);
    for (let i = 15; i < 30; i++) {
      small[i].open = 75; small[i].close = 75; small[i].high = 76; small[i].low = 74;
    }
    const gap = 100 / 76; // ≈ 1.32 — دون 1.5
    assert(gap < CORPORATE_GAP, 'إعداد الاختبار');
    equal(adjustCorporateActions(small).length, 0, 'لا تصحيح تحت العتبة');
  });

  test('بلاغ المزوّد يكشف الأحداث الصغيرة التي لا تبلغ العتبة', () => {
    const bars = flat(40, 100);
    const ratio = 1.1; // أسهم مجانية 10٪
    for (let i = 20; i < 40; i++) {
      bars[i].open /= ratio; bars[i].high /= ratio; bars[i].low /= ratio; bars[i].close /= ratio;
    }
    // بلا بلاغ: الفجوة أصغر من أن تُكتشف
    const copy = bars.map((b) => ({ ...b }));
    equal(adjustCorporateActions(copy).length, 0, 'بلا بلاغ لا يُكتشف');

    // ببلاغ قريب التاريخ: يُصحَّح
    const ev = adjustCorporateActions(bars, [
      { date: bars[20].time + 9 * 86400, numerator: 1.1, denominator: 1 },
    ]);
    equal(ev.length, 1, 'يُكتشف بالبلاغ');
    close(bars[0].close, 100 / ratio, 1e-6, 'صُحِّح بالنسبة المبلَّغة');
  });

  test('يتجاهل بلاغًا سبق للمزوّد أن طبّقه', () => {
    // سلسلة سليمة مع بلاغ تقسيم: لا فجوة، فلا تصحيح — وإلا أفسدناها
    const bars = flat(40, 50);
    const ev = adjustCorporateActions(bars, [
      { date: bars[20].time, numerator: 5, denominator: 1 },
    ]);
    equal(ev.length, 0, 'يجب ألا يُطبَّق مرتين');
    close(bars[0].close, 50, 1e-12, 'الأسعار كما هي');
  });

  test('يفضّل النسبة المبلَّغة حين توافق المرصود', () => {
    const bars = withSplit(40, 100, 20, 3.2289);
    const ev = adjustCorporateActions(bars, [
      { date: bars[20].time + 9 * 86400, numerator: 3.2289, denominator: 1 },
    ]);
    equal(ev.length, 1, 'حدث واحد');
    equal(ev[0].source, 'مبلَّغ', 'المصدر');
    close(ev[0].ratio, 3.2289, 0.001, 'النسبة');
  });

  test('يتعامل مع البيانات القصيرة بلا انهيار', () => {
    equal(adjustCorporateActions([]).length, 0, 'فارغة');
    equal(adjustCorporateActions(flat(2, 10)).length, 0, 'شمعتان');
  });
});

suite('حذف الجلسات الوهمية', () => {
  test('يحذف الشموع المسطّحة بلا حجم', () => {
    const b = [];
    const p = (i) => 10 + i * 0.05; // أسعار متغيّرة حتى لا تُحسب مكرّرة
    for (let i = 0; i < 20; i++) b.push(bar(1700000000 + i * 86400, p(i), p(i) + 0.5, p(i) - 0.5, p(i), 500 + i));
    // خمس جلسات إيقاف
    for (let i = 20; i < 25; i++) b.push(bar(1700000000 + i * 86400, 11, 11, 11, 11, 0));
    for (let i = 25; i < 40; i++) b.push(bar(1700000000 + i * 86400, p(i), p(i) + 0.5, p(i) - 0.5, p(i), 700 + i));
    const n = dropPhantomSessions(b);
    equal(n, 5, 'عدد المحذوف');
    equal(b.length, 35, 'الباقي');
    assert(!b.some((x) => x.volume === 0 && x.high === x.low), 'بقيت شمعة وهمية');
  });

  test('يحذف الشموع المكرّرة حرفيًا', () => {
    const b = [];
    for (let i = 0; i < 20; i++) b.push(bar(1700000000 + i * 86400, 10, 11, 9, 10.5, 400));
    const n = dropPhantomSessions(b);
    equal(n, 19, 'كلها مكرّرة إلا الأولى');
    equal(b.length, 1, 'تبقى واحدة');
  });

  test('لا يمسّ أداة لا تُبلّغ أحجامًا', () => {
    const b = Array.from({ length: 30 }, (_, i) =>
      bar(1700000000 + i * 86400, 10, 10, 10, 10, 0)
    );
    equal(dropPhantomSessions(b), 0, 'لا دليل على الاصطناع');
    equal(b.length, 30, 'لم تُحذف');
  });

  test('يُبقي جلسة سعرها ثابت لكن لها حجم', () => {
    const b = [];
    for (let i = 0; i < 20; i++) b.push(bar(1700000000 + i * 86400, 10 + i * 0.1, 10.5 + i * 0.1, 9.5 + i * 0.1, 10 + i * 0.1, 500));
    b.push(bar(1700000000 + 20 * 86400, 12, 12, 12, 12, 300)); // تداول عند سعر واحد
    const n = dropPhantomSessions(b);
    equal(n, 0, 'جلسة حقيقية رغم انعدام المدى');
  });
});

suite('شمعة اليوم الناقصة من المزوّد', () => {
  const NY = -18000;
  const at = (iso) => Date.parse(iso + 'Z') / 1000;
  const feed = (rows) => ({
    chart: {
      result: [{
        meta: { symbol: 'HG=F', gmtoffset: NY, regularMarketPrice: rows.at(-1)[4], regularMarketTime: rows.at(-1)[0] },
        timestamp: rows.map((r) => r[0]),
        indicators: { quote: [{ open: rows.map((r) => r[1]), high: rows.map((r) => r[2]), low: rows.map((r) => r[3]), close: rows.map((r) => r[4]), volume: rows.map((r) => r[5]) }] },
      }],
    },
  });
  const days = [
    [at('2026-12-29T05:00'), 5.38, 5.4, 5.37, 5.38, 100],
    [at('2026-12-30T05:00'), 5.39, 5.51, 5.38, 5.43, 100],
  ];
  const hours = [
    { time: at('2026-12-30T21:00'), open: 5.4, high: 9, low: 1, close: 5.5 }, // جلسة أمس
    { time: at('2026-12-30T23:00'), open: 5.505, high: 5.515, low: 5.484, close: 5.52 },
    { time: at('2026-12-31T04:00'), open: 6.3, high: 6.497, low: 6.2, close: 6.4 },
    { time: at('2026-12-31T10:00'), open: 6.07, high: 6.09, low: 6.06, close: 6.08 },
  ];

  test('الصفر خانة ناقصة لا سعر: لا ذيل حتى الصفر', () => {
    const d = normalizeChart(feed([...days, [at('2026-12-31T05:00'), 0, 6.0875, 0, 6.0875, 0]]));
    const b = d.bars.at(-1);
    equal(d.meta.incompleteLive, at('2026-12-31T05:00'));
    close(b.open, 5.43, 1e-9, 'الافتتاح من إغلاق أمس');
    close(b.low, 5.43, 1e-9);
    close(b.high, 6.0875, 1e-9);
  });
  test('شموع الساعة تعطي الافتتاح والقمة والقاع الحقيقية لجلسة اليوم وحدها', () => {
    const d = normalizeChart(feed([...days, [at('2026-12-31T05:00'), 0, 6.0875, 0, 6.0875, 0]]));
    assert(completeLiveBar(d.bars, hours, '1d', d.meta.incompleteLive, NY));
    const b = d.bars.at(-1);
    close(b.open, 5.505, 1e-9);
    close(b.high, 6.497, 1e-9);
    close(b.low, 5.484, 1e-9);
    close(b.close, 6.0875, 1e-9);
  });
  test('الأسبوعي: سطر اللحظة يُدمج في أسبوعه', () => {
    const d = normalizeChart(feed([
      [at('2026-12-21T05:00'), 5.45, 5.461, 5.361, 5.455, 100],
      [at('2026-12-28T05:00'), 5.393, 5.51, 5.378, 5.432, 100],
      [at('2026-12-31T10:04'), 0, 6.0875, 0, 6.0875, 0],
    ]), '1wk');
    equal(d.bars.length, 2);
    assert(completeLiveBar(d.bars, hours, '1wk', d.meta.incompleteLive, NY));
    const b = d.bars.at(-1);
    close(b.open, 5.393, 1e-9);
    close(b.high, 6.497, 1e-9);
    close(b.low, 5.378, 1e-9);
    close(b.close, 6.0875, 1e-9);
  });
  test('أسبوعان أو شهران مختلفان لا يُدمجان، واليومي لا يُدمج أبدًا', () => {
    const two = (a, b) => [a, b].map((t) => ({ time: at(t), open: 1, high: 1, low: 1, close: 1, volume: 1 }));
    equal(foldLiveRow(two('2026-12-21T05:00', '2026-12-28T05:00'), '1wk', NY), false);
    equal(foldLiveRow(two('2026-12-01T05:00', '2027-01-04T10:00'), '1mo', NY), false);
    equal(foldLiveRow(two('2026-12-01T05:00', '2026-12-31T10:00'), '1mo', NY), true);
    equal(foldLiveRow(two('2026-12-30T05:00', '2026-12-31T05:00'), '1d', NY), false);
  });
});
