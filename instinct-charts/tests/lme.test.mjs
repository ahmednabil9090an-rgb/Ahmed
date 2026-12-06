/* اختبارات نحاس بورصة لندن: قراءة جداول الأسعار الرسمية وبناء السلسلة */

import { suite, test, assert, equal, close } from './harness.mjs';
import { parseWestmetall, mergeRows, lmeDailyBars, lmeAggregate, lmeSeries, lmeStats, lmeYearsFor, isLme } from '../www/js/lme.js';
import { isAllowed, describe } from '../www/js/symbols.js';

// مقتطف بشكل الجدول الفعلي (الأحدث أولًا، فاصلة الآلاف، صف بلا أرقام)
const HTML = `
<table><tr><th>date</th><th>LME Copper Cash-Settlement</th><th>LME Copper 3-month</th><th>LME Copper stock</th></tr>
<tr><td>04. December 2026</td><td>12,106.50</td><td>12,175.00</td><td>343,825</td></tr>
<tr><td>03. December 2026</td><td>12,276.50</td><td>12,322.00</td><td>347,525</td></tr>
<tr><td>02. December 2026</td><td>12,296.50</td><td>12,330.00</td><td>352,375</td></tr>
<tr><td>01. December 2026</td><td>12,292.00</td><td>12,310.00</td><td>352,275</td></tr>
<tr><td>Some note</td><td></td></tr>
<tr><td>30. November 2026</td><td>12,150.00</td><td>12,173.00</td><td>-</td></tr>
</table>`;

const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);

suite('LME — قراءة الجدول', () => {
  const rows = parseWestmetall(HTML);
  test('يقرأ الصفوف المؤرّخة ويتجاهل غيرها', () => equal(rows.length, 5));
  test('مرتّبة زمنيًا من الأقدم', () => {
    equal(day(rows[0].time), '2026-11-30');
    equal(day(rows[4].time), '2026-12-04');
  });
  test('الأرقام بفاصلة الآلاف تُقرأ صحيحة', () => {
    equal(rows[4].cash, 12106.5);
    equal(rows[4].m3, 12175);
    equal(rows[4].stock, 343825);
  });
  test('مخزون غير منشور (-) = null لا صفر', () => equal(rows[0].stock, null));
  test('الدمج يحذف التكرار', () => equal(mergeRows([rows, rows.slice(2)]).length, 5));
});

suite('LME — الشموع', () => {
  const rows = parseWestmetall(HTML);
  const bars = lmeDailyBars(rows);
  test('الإغلاق = سعر الثلاثة أشهر والافتتاح = سعر أمس', () => {
    equal(bars[4].close, 12175);
    equal(bars[4].open, 12322);
    equal(bars[4].high, 12322);
    equal(bars[4].low, 12175);
  });
  test('الأسبوعي يبدأ الاثنين ويجمع الأسبوع', () => {
    const w = lmeAggregate(bars, 'week');
    equal(w.length, 1, '30 نوفمبر (اثنين) إلى 4 ديسمبر أسبوع واحد');
    equal(w[0].close, 12175);
    equal(w[0].high, 12330);
  });
  test('الشهري يفصل نوفمبر عن ديسمبر', () => equal(lmeAggregate(bars, 'month').length, 2));
  test('السلسلة: الوحدة والعملة ونسبة التغيّر وتنبيه الفريمات الداخلية', () => {
    const s = lmeSeries(rows, '1d');
    equal(s.meta.currency, 'USD');
    equal(s.meta.unit, 'طن');
    close(s.meta.changePercent, (12175 / 12322 - 1) * 100, 1e-9);
    equal(s.meta.resolutionNote, null);
    assert(lmeSeries(rows, '1h').meta.resolutionNote, 'الساعة يجب أن تنبّه أن البيانات يومية');
  });
  test('فرق الكاش عن الثلاثة أشهر ومخزون أول السنة', () => {
    const L = lmeStats(rows);
    close(L.spread, 12106.5 - 12175, 1e-9);
    equal(L.stock, 343825);
    equal(L.stockYearStart, 352275, 'أول مخزون منشور في السنة الأخيرة');
  });
});

suite('LME — الرمز والسنوات', () => {
  test('رمز مسموح ومعروف بالعربية', () => {
    assert(isAllowed('LME-CU') && isLme('lme-cu'));
    assert(/لندن/.test(describe('LME-CU').ar));
  });
  test('صندوق WisdomTree لا يُسمّى «بورصة لندن» بلا تمييز', () => {
    assert(/صندوق/.test(describe('COPA.L').ar), describe('COPA.L').ar);
  });
  test('اليومي 11 سنة والشهري من 2008', () => {
    equal(lmeYearsFor('1d', 2026).length, 11);
    equal(lmeYearsFor('1mo', 2026)[0], 2008);
  });
});
