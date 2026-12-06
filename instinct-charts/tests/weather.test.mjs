/* اختبارات «طقس السوق»: الاتّساع وتحذير المطاردة */

import { suite, test, assert, equal, close } from './harness.mjs';
import { breadthHistory } from '../www/js/marketindex.js';
import { marketWeather, chaseCheck, momentumEvent, RISK_MULT } from '../www/js/weather.js';

const DAY = 86400;
const T0 = Date.UTC(2024, 0, 1) / 1000;
const mk = (closes, vol = 1e6) =>
  closes.map((c, i) => ({ time: T0 + i * DAY, open: c, high: c * 1.005, low: c * 0.995, close: c, volume: vol }));

suite('طقس السوق — الاتّساع', () => {
  const up = mk(Array.from({ length: 200 }, (_, i) => 10 + i * 0.05));
  const down = mk(Array.from({ length: 200 }, (_, i) => 30 - i * 0.05));
  test('نسبة الأسهم فوق متوسطها', () => {
    const list = [...Array(15).fill(up), ...Array(10).fill(down)].map((bars, k) => ({ symbol: 'S' + k, bars }));
    const b = breadthHistory(list);
    const last = b[b.length - 1];
    close(last[1], 60, 0.01);
    equal(last[2], 25);
  });
  test('لا يُعدّ السهم قبل اكتمال الإحماء، ولا جلسة بأقل من الحد الأدنى', () => {
    const list = Array.from({ length: 10 }, (_, k) => ({ symbol: 'S' + k, bars: up }));
    equal(breadthHistory(list).length, 0);
  });
  const series = (a, b) => Array.from({ length: 30 }, (_, i) => [T0 + i * DAY, i < 10 ? a : b, 100]);
  test('قوي ويتحسّن', () => {
    const w = marketWeather(series(50, 70));
    equal(w.level, 'strong');
    equal(w.dir, 'up');
    equal(w.riskMult, RISK_MULT.strong);
  });
  test('ضعيف ويتراجع: أسوأ حالة ونصف المخاطرة', () => {
    const w = marketWeather(series(45, 27));
    equal(w.level, 'weak');
    equal(w.dir, 'down');
    equal(w.riskMult, 0.5);
    equal(w.tone, 'bad');
  });
  test('منقسم وثابت', () => {
    const w = marketWeather(series(50, 52));
    equal(w.level, 'mid');
    equal(w.dir, 'flat');
  });
  test('تاريخ قصير = لا حكم', () => equal(marketWeather([[T0, 50, 100]]).ok, false));
});

suite('طقس السوق — المطاردة', () => {
  const flat = () => Array.from({ length: 300 }, (_, i) => ({ time: T0 + i * DAY, open: 10, high: 10.1, low: 9.9, close: 10, volume: 1e6 }));
  test('إغلاق +10٪ عند قمة الجلسة', () => {
    const b = flat();
    b[299] = { ...b[299], low: 10, high: 11, close: 11 };
    const c = chaseCheck(b);
    equal(c.kind, 'limit');
    equal(c.back, 0);
  });
  test('اختراق قمة سنة بحجم ضعف المعتاد — قبل جلسة', () => {
    const b = flat();
    b[298] = { ...b[298], high: 10.5, close: 10.4, volume: 3e6 };
    const c = chaseCheck(b);
    equal(c.kind, 'breakout');
    equal(c.back, 1);
  });
  test('اختراق بحجم عادي لا يُعدّ', () => {
    const b = flat();
    b[299] = { ...b[299], high: 10.5, close: 10.4 };
    equal(chaseCheck(b), null);
  });
  test('جلسة بسيولة ضئيلة لا تُعدّ', () => {
    const b = flat().map((x) => ({ ...x, volume: 1000 }));
    b[299] = { ...b[299], low: 10, high: 11, close: 11 };
    equal(momentumEvent(b, 299), null);
  });
  test('سهم عادي بلا حدث', () => equal(chaseCheck(flat()), null));
});
