/* اختبارات مناطق الشراء والبيع */
import { suite, test, assert, close, bar, rng } from './harness.mjs';
import { buyShare, bandFlow, buildFlowZones, activeFlowZones } from '../www/js/flowzones.js';

const walk = (n, seed) => {
  const r = rng(seed);
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    p = Math.max(20, p + (r() - 0.5) * 4);
    return bar(i, o, Math.max(o, p) + r(), Math.min(o, p) - r(), p, 1000 + Math.round(r() * 5000));
  });
};

suite('مناطق الشراء والبيع', () => {
  test('نصيب الشراء من موضع الإغلاق ويشمل الفجوة', () => {
    close(buyShare(bar(0, 10, 12, 10, 12, 1)), 1, 1e-9);
    close(buyShare(bar(0, 10, 12, 10, 10, 1)), 0, 1e-9);
    close(buyShare(bar(0, 10, 12, 10, 11, 1), 14), 0.25, 1e-9);
    close(buyShare(bar(0, 10, 10, 10, 10, 1)), 0.5, 1e-9);
  });
  test('الحجم يُحسب بقدر تداخل الشمعة مع النطاق', () => {
    const f = bandFlow([bar(0, 10, 20, 10, 20, 1000)], 0, 0, 10, 15);
    close(f.buy, 500, 1e-9);
    close(f.sell, 0, 1e-9);
  });
  test('المنطقة سببية: شموع لاحقة لا تغيّر نسبتها', () => {
    const bars = walk(300, 5);
    const later = new Map(buildFlowZones(bars).map((z) => [z.side + z.index, z]));
    const early = buildFlowZones(bars.slice(0, 200));
    assert(early.length > 5, 'لا مناطق');
    for (const z of early) close(later.get(z.side + z.index).buyPct, z.buyPct, 1e-9);
  });
  test('القائمة لم تُكسر ولا تتداخل في الجهة الواحدة', () => {
    const { supports, resistances } = activeFlowZones(walk(400, 9));
    assert(supports.length + resistances.length > 0, 'لا مناطق قائمة');
    for (const a of [supports, resistances])
      a.forEach((z, i) => {
        assert(z.brokenAt == null, 'مكسورة');
        close(z.buyPct + z.sellPct, 100, 1e-9);
        a.slice(i + 1).forEach((k) => assert(k.bottom > z.top || z.bottom > k.top, 'تداخل'));
      });
  });
  test('بلا حجم لا مناطق', () => {
    assert(buildFlowZones(walk(100, 3).map((b) => ({ ...b, volume: 0 }))).length === 0);
  });
});
