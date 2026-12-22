/* اختبارات رسمة الترند */
import { suite, test, assert, equal, close } from './harness.mjs';
import { findTrendlines } from '../www/js/trendlines.js';

/** سعر يتأرجح داخل قناة معروفة: القاع low0+slope·i والعرض width */
function channelBars(n, { low0 = 20, slope = 0.02, width = 4, period = 40, tail = 0 } = {}) {
  const bars = [];
  for (let i = 0; i < n; i++) {
    const phase = (1 - Math.cos((2 * Math.PI * i) / period)) / 2;
    const noise = Math.sin(i * 12.9898) * 0.04;
    const c = low0 + slope * i + width * phase + noise + (i > n - 12 ? tail : 0);
    bars.push({ time: 1.6e9 + i * 86400, open: c, high: c + 0.12, low: c - 0.12, close: c, volume: 1000 });
  }
  return bars;
}

suite('رسمة الترند — القنوات والخطوط', () => {
  test('تستخرج قناة صاعدة معروفة بحدّيها', () => {
    const n = 310;
    const T = findTrendlines(channelBars(n));
    assert(T.ok && T.main, 'قناة');
    equal(T.main.dir, 'up', 'الاتجاه');
    const i = n - 1;
    close(T.main.now.lower, 20 + 0.02 * i, 0.5, 'القاع');
    close(T.main.now.upper, 24 + 0.02 * i, 0.5, 'السقف');
    close(T.main.mid(i), (T.main.now.lower + T.main.now.upper) / 2, 1e-9, 'الوسط');
  });
  test('قناة نازلة: الاتجاه نازل', () => {
    equal(findTrendlines(channelBars(310, { low0: 40, slope: -0.04 })).main.dir, 'down', 'الاتجاه');
  });
  test('أرقام الشموع تعود للسلسلة كاملة لا للنافذة', () => {
    const bars = channelBars(900);
    const T = findTrendlines(bars);
    assert(T.main.from >= 280, 'البداية داخل آخر 620 شمعة');
    close(T.main.lower(899), T.main.now.lower, 1e-9, 'نفس السعر');
    assert(T.viewFrom >= 0 && T.viewFrom < 899, 'مدى العرض');
  });
  test('الدعوم تحت السعر والمقاومات فوقه، بلا تزاحم', () => {
    const bars = channelBars(400);
    const px = bars.at(-1).close;
    const L = findTrendlines(bars, { perSide: 2 }).levels;
    assert(L.length > 0, 'مستويات');
    L.forEach((l) => equal(l.side, l.price > px ? 'resistance' : 'support', 'الجهة'));
    for (let k = 1; k < L.length; k++) assert(L[k - 1].price > L[k].price, 'مرتّبة');
    assert(L.filter((l) => l.side === 'support').length <= 2, 'الحد الأقصى');
  });
  test('شموع قليلة أو بلا قناة: لا رسم مخترع', () => {
    equal(findTrendlines(channelBars(50)).ok, false, 'قليلة');
    equal(findTrendlines([]).ok, false, 'فارغة');
  });
});
