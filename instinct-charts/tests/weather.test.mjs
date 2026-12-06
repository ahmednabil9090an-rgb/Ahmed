/* اختبارات «طقس السوق»: الاتّساع وتحذير المطاردة */

import { suite, test, assert, equal, close } from './harness.mjs';
import { breadthHistory } from '../www/js/marketindex.js';
import { marketWeather, chaseCheck, momentumEvent, RISK_MULT, squeezeBreak, breakdownCheck, marketDropCheck, sessionClose, egxSessionOpen, sessionLive } from '../www/js/weather.js';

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

suite('طقس السوق — الكسر بعد الانضغاط', () => {
  // تذبذب واسع ثم 25 جلسة ضيّقة ثم كسر لأسفل
  const make = (lastClose, vol = 1e6) => {
    const b = [];
    for (let i = 0; i < 200; i++) {
      const narrow = i >= 170;
      const c = narrow ? 10 + (i % 2 ? 0.05 : -0.05) : 10 + 1.5 * Math.sin(i / 3);
      b.push({ time: T0 + i * DAY, open: c, high: c + (narrow ? 0.05 : 0.4), low: c - (narrow ? 0.05 : 0.4), close: c, volume: vol });
    }
    const L = b.length;
    b.push({ time: T0 + L * DAY, open: 10, high: 10, low: lastClose - 0.05, close: lastClose, volume: vol });
    return b;
  };
  test('كسر قاع المدى الضيّق = إشارة خروج', () => {
    const b = make(9.6);
    const ev = squeezeBreak(b, b.length - 1);
    equal(ev?.dir, 'down');
    equal(breakdownCheck(b)?.back, 0);
  });
  test('إغلاق داخل المدى لا يُعدّ', () => equal(breakdownCheck(make(10)), null));
  test('عودة السعر فوق القاع تُسقط الإشارة', () => {
    const b = make(9.6);
    b.push({ time: b[b.length - 1].time + DAY, open: 9.6, high: 10.02, low: 9.6, close: 10.0, volume: 1e6 });
    equal(breakdownCheck(b), null);
  });
  test('سيولة ضئيلة لا تُعدّ', () => equal(squeezeBreak(make(9.6, 100), 200), null));
});

suite('طقس السوق — هبوط السوق الحاد', () => {
  const idx = (rets) => {
    let lv = 1000;
    return [{ time: T0, close: lv }, ...rets.map((r, i) => ({ time: T0 + (i + 1) * DAY, close: (lv *= 1 + r) }))];
  };
  test('هبوط 2.5٪ اليوم', () => {
    const d = marketDropCheck(idx([0.01, 0.002, -0.025]));
    equal(d.back, 0);
    close(d.ret, -2.5, 1e-9);
  });
  test('هبوط أمس يُذكر بأننا في اليوم التالي', () => equal(marketDropCheck(idx([0.01, -0.03, 0.004])).back, 1));
  test('يوم عادي', () => equal(marketDropCheck(idx([0.01, -0.01, 0.004])), null));
});

suite('طقس السوق — رادار الإقفال', () => {
  const two = (r, pos, vol = 1e6) => {
    const c = 10 * (1 + r);
    const low = 10;
    const high = low + (c - low) / pos;
    return [
      { time: T0, open: 10, high: 10, low: 10, close: 10, volume: vol },
      { time: T0 + DAY, open: 10, high, low, close: c, volume: vol },
    ];
  };
  test('+16٪ عند القمة = قوي', () => equal(sessionClose(two(0.16, 1), 1), 'strong'));
  test('+10٪ عند القمة = حدّي بلا ميزة', () => equal(sessionClose(two(0.1, 1), 1), 'limit'));
  test('+16٪ بعيدًا عن القمة لا يُعدّ', () => equal(sessionClose(two(0.16, 0.7), 1), null));
  test('سيولة ضئيلة لا تُعدّ', () => equal(sessionClose(two(0.16, 1, 10), 1), null));
  // الأحد 6 ديسمبر 2026: القاهرة UTC+2
  test('الجلسة منعقدة 12 ظهرًا بتوقيت القاهرة', () => equal(egxSessionOpen(new Date('2026-12-06T10:00:00Z')), true));
  test('مغلقة بعد 2:30', () => equal(egxSessionOpen(new Date('2026-12-06T12:45:00Z')), false));
  test('مغلقة يوم الجمعة', () => equal(egxSessionOpen(new Date('2026-12-04T10:00:00Z')), false));
  test('حيّة فقط إن كانت آخر شمعة شمعة اليوم', () => {
    const now = new Date('2026-12-06T10:00:00Z');
    equal(sessionLive(Date.UTC(2026, 11, 6, 8) / 1000, now), true);
    equal(sessionLive(Date.UTC(2026, 11, 3, 8) / 1000, now), false);
  });
});
