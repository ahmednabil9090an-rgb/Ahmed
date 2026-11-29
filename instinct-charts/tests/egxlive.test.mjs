/* اختبارات لقطة جلسة اليوم للبورصة المصرية */

import { suite, test, assert, equal, close, bar } from './harness.mjs';
import { parseSnapshot, appendTodayBar, isEgx, bareSymbol } from '../www/js/egxlive.js';

/** ردّ على صيغة المصدر: الأعمدة بالترتيب name,open,high,low,close,volume,time */
function reply(rows) {
  return { data: rows.map((d) => ({ s: 'EGX:' + d[0], d })) };
}

const DAY = 86400;
const T0 = 1795939200; // 2026-11-29T08:00Z

suite('قراءة لقطة السوق', () => {
  test('تقرأ الشموع الصحيحة', () => {
    const m = parseSnapshot(reply([['COMI', 124.25, 126.7, 124.25, 125.12, 875091, T0]]));
    equal(m.size, 1, 'عدد');
    const b = m.get('COMI');
    close(b.close, 125.12, 1e-9, 'الإغلاق');
    close(b.high, 126.7, 1e-9, 'الأعلى');
    equal(b.volume, 875091, 'الحجم');
    equal(b.time, T0, 'الوقت');
  });

  test('تُسقط الصفوف الناقصة أو الفاسدة', () => {
    const m = parseSnapshot(
      reply([
        ['OK', 1, 2, 0.5, 1.5, 100, T0],
        ['NOCLOSE', 1, 2, 0.5, null, 100, T0],
        ['ZERO', 1, 2, 0.5, 0, 100, T0],
        ['NOTIME', 1, 2, 0.5, 1.5, 100, null],
        ['', 1, 2, 0.5, 1.5, 100, T0],
      ])
    );
    equal(m.size, 1, 'يبقى الصحيح وحده');
    assert(m.has('OK'), 'الصف الصحيح');
  });

  test('المدى يُصحَّح ليحوي الإغلاق', () => {
    // أعلى أقل من الإغلاق وأدنى أكبر منه: بيانات متناقضة
    const b = parseSnapshot(reply([['X', 10, 11, 10.5, 12, 50, T0]])).get('X');
    assert(b.high >= b.close, 'الأعلى يحوي الإغلاق');
    assert(b.low <= b.close, 'الأدنى يحوي الإغلاق');
  });

  test('الافتتاح خارج المدى يُقصّ لا يُوسّع المدى', () => {
    const b = parseSnapshot(reply([['X', 99, 11, 9, 10, 50, T0]])).get('X');
    assert(b.open <= b.high && b.open >= b.low, 'داخل المدى');
    close(b.high, 11, 1e-9, 'الأعلى لم يتمدّد لاستيعاب افتتاح خاطئ');
  });

  test('ردّ فارغ لا يرمي', () => {
    equal(parseSnapshot(null).size, 0, 'null');
    equal(parseSnapshot({}).size, 0, 'بلا data');
    equal(parseSnapshot({ data: [{}] }).size, 0, 'صف بلا d');
  });
});

suite('إلحاق شمعة اليوم', () => {
  const series = () => [
    bar(T0 - 3 * DAY, 120, 121, 119, 120, 1000),
    bar(T0 - 2 * DAY, 121, 123, 120, 122, 1000),
    bar(T0 - DAY, 122, 125, 122, 124.25, 1000),
  ];

  test('تُلحق حين تكون أحدث', () => {
    const b = series();
    const r = appendTodayBar(b, { time: T0, open: 124.25, high: 126.7, low: 124.25, close: 125.12, volume: 875091 });
    assert(r, 'أُلحقت');
    equal(b.length, 4, 'الطول');
    close(b[3].close, 125.12, 1e-9, 'الإغلاق');
  });

  test('لا تُلحق حين يكون المزوّد الأساسي قد لحق', () => {
    const b = series();
    const r = appendTodayBar(b, { time: T0 - DAY, open: 1, high: 2, low: 0.5, close: 1.5, volume: 9 });
    equal(r, null, 'لم تُلحق');
    equal(b.length, 3, 'الطول كما هو');
    close(b[2].close, 124.25, 1e-9, 'الشمعة الأصلية لم تُستبدل');
  });

  test('لا تُلحق شمعة أقدم', () => {
    const b = series();
    equal(appendTodayBar(b, { time: T0 - 10 * DAY, close: 50, high: 50, low: 50, open: 50, volume: 1 }), null, 'أقدم');
    equal(b.length, 3, 'الطول');
  });

  test('قفزة بحجم تقسيم تُرفض ولا تُفسد السلسلة', () => {
    const b = series();
    // تقسيم خمسة إلى واحد: 124.25 ← 24.85
    equal(appendTodayBar(b, { time: T0, open: 24.85, high: 25, low: 24, close: 24.85, volume: 5000 }), null, 'رُفضت');
    equal(b.length, 3, 'لم تُلحق');
  });

  test('حركة عنيفة لكنها واقعية تُقبل', () => {
    const b = series();
    // هبوط 20٪: كبير وحقيقي، ودون عتبة حدث رأس المال
    assert(appendTodayBar(b, { time: T0, open: 100, high: 101, low: 99, close: 99.4, volume: 5000 }), 'قُبلت');
    equal(b.length, 4, 'أُلحقت');
  });

  test('لا تعمل إلا على الفريم اليومي', () => {
    const b = series();
    equal(appendTodayBar(b, { time: T0, close: 125, high: 126, low: 124, open: 124, volume: 1 }, { tf: '1wk' }), null, 'أسبوعي');
    equal(b.length, 3, 'الطول');
  });

  test('سلسلة فارغة أو شمعة مفقودة لا ترمي', () => {
    equal(appendTodayBar([], { time: T0, close: 1 }), null, 'فارغة');
    equal(appendTodayBar(series(), null), null, 'بلا شمعة');
    equal(appendTodayBar(null, { time: T0, close: 1 }), null, 'بلا سلسلة');
  });

  test('الشمعة تُنسخ لا تُربط بالمرجع', () => {
    const b = series();
    const src = { time: T0, open: 124, high: 126, low: 124, close: 125, volume: 10 };
    appendTodayBar(b, src);
    src.close = 999;
    close(b[3].close, 125, 1e-9, 'لم تتأثر بتغيّر المصدر');
  });
});

suite('أدوات الرموز', () => {
  test('تمييز السهم المصري', () => {
    equal(isEgx('COMI.CA'), true, 'مصري');
    equal(isEgx('comi.ca'), true, 'حروف صغيرة');
    equal(isEgx('GC=F'), false, 'ذهب');
    equal(isEgx(null), false, 'فارغ');
  });

  test('تجريد اللاحقة', () => {
    equal(bareSymbol('COMI.CA'), 'COMI', 'مصري');
    equal(bareSymbol('abuk.ca'), 'ABUK', 'حروف صغيرة');
  });
});
