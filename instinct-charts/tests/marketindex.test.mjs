/* اختبارات المؤشر المحسوب واتّساع السوق */

import { suite, test, assert, equal, close, bar, rng } from './harness.mjs';
import { buildEqualWeightIndex, marketBreadth, BASE, ANCHOR_TIME } from '../www/js/marketindex.js';

const DAY = 86400;
const T0 = 1700000000;

/** سلسلة تنمو بنسبة ثابتة كل جلسة */
function geo(n, start, pct, { from = 0, symbol = 'X' } = {}) {
  const bars = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    bars.push(bar(T0 + (from + i) * DAY, p, p * 1.01, p * 0.99, p, 1000));
    p *= 1 + pct;
  }
  return { symbol, bars };
}

function many(count, pct, n = 120) {
  return Array.from({ length: count }, (_, k) =>
    geo(n, 10 + k, pct, { symbol: 'S' + k })
  );
}

suite('المؤشر المتساوي الأوزان', () => {
  test('أسهم تنمو بنسبة واحدة تعطي المؤشر النسبة نفسها', () => {
    const r = buildEqualWeightIndex(many(10, 0.01));
    assert(r.ok, r.reason);
    const first = r.bars[0];
    const last = r.bars[r.bars.length - 1];
    // المؤشر يبدأ من الأساس ثم ينمو 1٪ كل جلسة
    const steps = r.bars.length;
    close(last.close / BASE, Math.pow(1.01, steps), 0.001 * Math.pow(1.01, steps), 'النمو التراكمي');
    close(first.close / BASE, 1.01, 1e-6, 'أول جلسة');
  });

  test('السهم الصغير يزن كالكبير', () => {
    // سهم بسعر 1000 يهبط، وتسعة بسعر 10 تصعد: متساوي الأوزان يصعد
    const list = [geo(80, 1000, -0.02, { symbol: 'BIG' })];
    for (let k = 0; k < 9; k++) list.push(geo(80, 10, 0.01, { symbol: 'S' + k }));
    const r = buildEqualWeightIndex(list);
    assert(r.ok, r.reason);
    assert(r.bars[r.bars.length - 1].close > BASE, 'كان يجب أن يصعد رغم هبوط الكبير');
  });

  test('المؤشر يهبط حين تهبط مكوّناته', () => {
    const r = buildEqualWeightIndex(many(8, -0.015));
    assert(r.bars[r.bars.length - 1].close < BASE, 'يجب أن يهبط');
  });

  test('سوق ساكن يبقي المؤشر عند أساسه', () => {
    const r = buildEqualWeightIndex(many(10, 0));
    close(r.bars[r.bars.length - 1].close, BASE, 0.01, 'ثابت');
  });

  test('دخول سهم جديد لا يُحدث قفزة كاذبة', () => {
    // تسعة أسهم من البداية، وعاشر يبدأ متأخرًا بسعر مختلف تمامًا
    const list = many(9, 0.005, 120);
    list.push(geo(60, 5000, 0.005, { from: 60, symbol: 'LATE' }));
    const r = buildEqualWeightIndex(list);
    assert(r.ok, r.reason);
    // لا قفزة تتجاوز 5٪ في أي جلسة
    for (let i = 1; i < r.bars.length; i++) {
      const jump = Math.abs(r.bars[i].close / r.bars[i - 1].close - 1);
      assert(jump < 0.05, `قفزة ${(jump * 100).toFixed(1)}٪ عند الجلسة ${i}`);
    }
  });

  test('الجلسات قليلة المكوّنات تُسقَط', () => {
    const list = many(6, 0.01, 100);
    const r = buildEqualWeightIndex(list, { minMembers: 6 });
    assert(r.ok, r.reason);
    r.bars.forEach((b, i) => assert(b.members >= 6, `الجلسة ${i} بـ ${b.members} مكوّن`));
  });

  test('المدى يحوي الإغلاق', () => {
    const r = buildEqualWeightIndex(many(12, 0.008));
    r.bars.forEach((b, i) => {
      assert(b.high >= b.close - 1e-9, `الأعلى دون الإغلاق عند ${i}`);
      assert(b.low <= b.close + 1e-9, `الأدنى فوق الإغلاق عند ${i}`);
      assert(b.high >= b.low, `مدى مقلوب عند ${i}`);
    });
  });

  test('الافتتاح يساوي إغلاق الجلسة السابقة', () => {
    const r = buildEqualWeightIndex(many(10, 0.01));
    for (let i = 1; i < r.bars.length; i++) {
      close(r.bars[i].open, r.bars[i - 1].close, 0.02, `الجلسة ${i}`);
    }
  });

  test('قيمة التداول تُجمع لا تُتوسّط', () => {
    const list = many(10, 0, 60);
    const r = buildEqualWeightIndex(list);
    const b = r.bars[r.bars.length - 1];
    // عشرة أسهم × 1000 سهم × سعرها: المجموع أكبر من أكبر سهم وحده
    assert(b.volume > 10 * 1000 * 10, `قيمة التداول ${b.volume} صغيرة`);
  });

  test('الأزمنة مرتّبة وبلا تكرار', () => {
    const r = buildEqualWeightIndex(many(10, 0.004));
    for (let i = 1; i < r.bars.length; i++) {
      assert(r.bars[i].time > r.bars[i - 1].time, `ترتيب خاطئ عند ${i}`);
    }
  });

  test('يرفض المدخلات غير الكافية بلا انهيار', () => {
    equal(buildEqualWeightIndex([]).ok, false, 'فارغة');
    equal(buildEqualWeightIndex(null).ok, false, 'null');
    equal(buildEqualWeightIndex(many(3, 0.01)).ok, false, 'ثلاثة أسهم');
    equal(buildEqualWeightIndex(many(10, 0.01, 5)).ok, false, 'جلسات قليلة');
  });

  test('يتجاهل السلاسل الفاسدة ويكمل', () => {
    const list = many(10, 0.01);
    list.push({ symbol: 'BAD', bars: null });
    list.push({ symbol: 'SHORT', bars: [bar(T0, 1, 1, 1, 1, 0)] });
    const r = buildEqualWeightIndex(list);
    assert(r.ok, r.reason);
    equal(r.symbols, 10, 'عدد السلاسل المحتسبة');
  });
});

suite('تثبيت أساس المؤشر', () => {
  /* العيب الذي وقع فعلًا: الأساس على أول جلسة في النافذة، والنافذة تتحرّك
   * مع كل لقطة، فتتحرّك القيمة كلها. نفس البيانات بنافذتين تبدآن بفارق
   * جلسة أعطت قيمتين تختلفان بنحو ٢٪، فظهرت حركة لم تقع. */
  const anchorIdx = 150;
  const anchor = T0 + anchorIdx * DAY;
  const wobbly = (n) =>
    Array.from({ length: 10 }, (_, k) => {
      const out = [];
      let p = 20 + k * 3;
      for (let i = 0; i < n; i++) {
        p *= 1 + Math.sin(i * 0.37 + k) * 0.018 + 0.001; // عوائد متفاوتة كل يوم
        out.push(bar(T0 + i * DAY, p, p * 1.01, p * 0.99, p, 1000));
      }
      return { symbol: 'S' + k, bars: out };
    });

  test('نافذتان تبدآن بفارق جلسة تعطيان القيمة نفسها', () => {
    const list = wobbly(320);
    const a = buildEqualWeightIndex(list.map((s) => ({ ...s, bars: s.bars.slice(-300) })), { anchorTime: anchor });
    const b = buildEqualWeightIndex(list.map((s) => ({ ...s, bars: s.bars.slice(-301) })), { anchorTime: anchor });
    assert(a.ok && b.ok, 'يجب أن يُبنى');
    close(a.bars.at(-1).close, b.bars.at(-1).close, 0.02, 'آخر قيمة');
    close(a.bars.at(-50).close, b.bars.at(-50).close, 0.02, 'قيمة قبل خمسين جلسة');
  });

  test('بلا تثبيت تختلف القيمتان — هذا هو العيب الذي أُصلح', () => {
    const list = wobbly(320);
    const a = buildEqualWeightIndex(list.map((s) => ({ ...s, bars: s.bars.slice(-300) })));
    const b = buildEqualWeightIndex(list.map((s) => ({ ...s, bars: s.bars.slice(-301) })));
    assert(Math.abs(a.bars.at(-1).close - b.bars.at(-1).close) > 1, 'كان يجب أن تختلف دون تثبيت');
  });

  test('جلسة التثبيت تساوي الأساس', () => {
    const r = buildEqualWeightIndex(wobbly(320), { anchorTime: anchor });
    const k = r.bars.find((b) => b.time >= anchor);
    close(k.close, BASE, 0.01, 'قيمة جلسة التثبيت');
    equal(r.anchored, true, 'عُلِّمت مثبّتة');
  });

  test('التثبيت لا يغيّر النِّسب بين الجلسات', () => {
    const list = wobbly(320);
    const plain = buildEqualWeightIndex(list);
    const fixed = buildEqualWeightIndex(list, { anchorTime: anchor });
    for (const i of [10, 100, 200, 250]) {
      const rp = plain.bars[i].close / plain.bars[i - 1].close;
      const rf = fixed.bars[i].close / fixed.bars[i - 1].close;
      close(rp, rf, 0.001, `نسبة الجلسة ${i}`);
    }
  });

  test('التاريخ خارج السلسلة: يبقى على الأساس الأول ويُعلَم ذلك', () => {
    const r = buildEqualWeightIndex(wobbly(320), { anchorTime: T0 - 400 * DAY });
    equal(r.anchored, false, 'لم يُثبَّت');
    assert(r.ok, 'ويُبنى رغم ذلك');
  });

  test('الثابت المصدَّر هو أول 2023', () => {
    equal(new Date(ANCHOR_TIME * 1000).toISOString().slice(0, 10), '2023-01-01', 'التاريخ');
  });
});

suite('اتّساع السوق', () => {
  test('سوق صاعد: الأغلبية فوق متوسطها', () => {
    const b = marketBreadth(many(20, 0.01, 120));
    assert(b.ok, b.reason);
    equal(b.up, 20, 'كلها صاعدة اليوم');
    equal(b.down, 0, 'لا هابط');
    close(b.abovePct, 100, 0.01, 'كلها فوق المتوسط');
    equal(b.verdict.tone, 'good', 'الحكم');
  });

  test('سوق هابط', () => {
    const b = marketBreadth(many(20, -0.01, 120));
    equal(b.down, 20, 'كلها هابطة');
    close(b.abovePct, 0, 0.01, 'لا شيء فوق المتوسط');
    equal(b.verdict.tone, 'bad', 'الحكم');
  });

  test('سوق منقسم', () => {
    const list = [...many(10, 0.012, 120), ...many(10, -0.012, 120).map((s, i) => ({ ...s, symbol: 'D' + i }))];
    const b = marketBreadth(list);
    equal(b.up, 10, 'صاعد');
    equal(b.down, 10, 'هابط');
    close(b.ratio, 1, 1e-9, 'النسبة');
    equal(b.verdict.tone, '', 'لا حكم قاطع');
  });

  test('يتجاهل السلاسل القصيرة', () => {
    const list = [...many(10, 0.01, 120), ...many(5, 0.01, 20).map((s, i) => ({ ...s, symbol: 'T' + i }))];
    const b = marketBreadth(list, { smaPeriod: 50 });
    equal(b.counted, 10, 'المحتسب');
  });

  test('بلا بيانات كافية لا حكم', () => {
    equal(marketBreadth([]).ok, false, 'فارغة');
    equal(marketBreadth(many(5, 0.01, 10)).ok, false, 'سلاسل قصيرة');
  });
});
