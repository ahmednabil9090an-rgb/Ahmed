/* اختبارات استخراج البيانات المالية واشتقاقها (دوال خالصة، بلا شبكة) */

import { suite, test, assert, equal, close } from './harness.mjs';
import { parseValue, deriveFinancials, crossCheck } from '../tools/report-financials.mjs';

suite('قراءة الأرقام من الصفحة', () => {
  test('الاختصارات K و M و B و T', () => {
    close(parseValue('26.84 M'), 26_840_000, 1, 'ملايين');
    close(parseValue('4.63 B'), 4_630_000_000, 1, 'مليارات');
    close(parseValue('1.20 K'), 1200, 1e-9, 'آلاف');
    close(parseValue('2 T'), 2e12, 1, 'تريليونات');
  });
  test('الإشارة السالبة بصيغة يونيكود', () => {
    close(parseValue('−575.59 M'), -575_590_000, 1, 'سالب بملايين');
    close(parseValue('−52.78%'), -52.78, 1e-9, 'نسبة سالبة');
  });
  test('الفواصل والإشارة الموجبة', () => {
    close(parseValue('+19,633.30%'), 19633.3, 1e-9, 'نسبة كبيرة');
  });
  test('الغياب والنصوص الغريبة تُرجع null لا رقمًا مخترعًا', () => {
    equal(parseValue('—'), null, 'شرطة');
    equal(parseValue(''), null, 'فارغ');
    equal(parseValue(null), null, 'null');
    equal(parseValue('N/A'), null, 'نص');
    equal(parseValue('abc 12'), null, 'نص ورقم');
  });
  test('علامات الاتجاه المخفية لا تُفسد القراءة', () => {
    close(parseValue('‪26.84 M‬'), 26_840_000, 1, 'علامات bidi');
  });
  test('الصفر صفر لا غياب', () => {
    equal(parseValue('0.00'), 0, 'صفر');
  });
});

/* حالة فعلية لشركة قابضة: خسارة تشغيلية وربح من شركات شقيقة وسيولة صافية */
const FY = ['Dec 2021', 'Dec 2023', 'Dec 2025', 'TTM'];
const raw = () => ({
  ok: true, source: 'اختبار', fetchedAt: '2026-12-03',
  keyStats: { marketCap: 3.31e9, neverPaidDividends: true },
  stats: {
    periods: [...FY.slice(0, 3), 'Current'],
    rows: {
      'Total common shares outstanding': [5.25e9, 4.72e9, 4.63e9, 4.63e9],
      'Price to book ratio': [0.44, 0.62, 0.84, null],
      'Price to earnings ratio': [null, 27.17, 96.55, null],
      'Book value per share': [0.5, 0.53, 0.67, null],
    },
  },
  income: {
    periods: FY,
    rows: {
      'Total revenue': [376.48e6, 17.57e6, 0, null],
      'Operating income': [-199.11e6, -233.08e6, -28.25e6, null],
      'Equity in earnings': [120.68e6, 185.3e6, 70.45e6, null],
      'Net income': [-23.73e6, 56.84e6, 26.84e6, null],
      'Average basic shares outstanding': [5.25e9, 4.72e9, 4.63e9, null],
    },
  },
  balance: { periods: FY, rows: { 'Total equity': [2.78e9, 2.49e9, 3.1e9, null], 'Total assets': [4.45e9, 2.62e9, 3.19e9, null], 'Net debt': [-203.57e6, -648.43e6, -891.38e6, null] } },
  cashflow: { periods: FY, rows: { 'Cash flow from operating activities': [131.96e6, -30.66e6, 0.56e6, null], 'Free cash flow': [113.97e6, -34.33e6, 0.56e6, null] } },
});

suite('اشتقاق المؤشرات المالية', () => {
  test('ربحية السهم تُحسب من صافي الدخل لا من رقم المصدر المقرَّب', () => {
    const f = deriveFinancials(raw(), 0.74);
    // المصدر يعرض 0.01 لما قيمته 0.0058
    close(f.latest.eps, 26.84e6 / 4.63e9, 1e-9, 'الربحية');
    assert(f.latest.eps < 0.006, 'ليست 0.01');
  });
  test('القيمة الدفترية للسهم هي رقم المصدر (حقوق المساهمين) لا إجمالي الملكية', () => {
    const f = deriveFinancials(raw(), 0.74);
    close(f.latest.bvps, 0.67, 1e-9, 'الدفترية');
    equal(f.latest.bvSource, 'reported', 'المصدر');
  });
  test('حقوق الأقلية لا تُحسب في القيمة الدفترية (حالة شركة قابضة)', () => {
    // إجمالي الملكية 157.7 مليار على 2.06 مليار سهم = 76.6، والمصدر يعلن 39.33 للمساهمين
    const r = raw();
    r.balance.rows['Total equity'][2] = 157.71e9;
    r.income.rows['Average basic shares outstanding'][2] = 2.06e9;
    r.stats.rows['Book value per share'][2] = 39.33;
    const f = deriveFinancials(r, 80);
    close(f.latest.bvps, 39.33, 1e-9, 'دفترية المساهمين');
    assert(f.latest.bvps < (157.71e9 / 2.06e9) * 0.6, 'ليست دفترية الإجمالي');
    close(f.valuation.pb, 80 / 39.33, 1e-9, 'المضاعف على حصة المساهمين');
    assert(f.latest.minorityPct > 40, 'نسبة الأقلية محسوبة');
    assert(f.notes.some((n) => n.text.includes('حقوق الأقلية')), 'ملاحظة عن الأقلية');
  });
  test('بلا قيمة دفترية من المصدر: تُحسب من الإجمالي مع تنبيه', () => {
    const r = raw();
    r.stats.rows['Book value per share'] = [null, null, null, null];
    const f = deriveFinancials(r, 0.74);
    close(f.latest.bvps, 3.1e9 / 4.63e9, 1e-9, 'الدفترية');
    equal(f.latest.bvSource, 'total', 'المصدر');
    assert(f.notes.some((n) => n.text.includes('تشمل حقوق الأقلية') || n.text.includes('قد تشمل حقوق الأقلية')), 'تنبيه');
  });
  test('المضاعفات عند السعر الحالي', () => {
    const v = deriveFinancials(raw(), 0.74).valuation;
    close(v.pb, 0.74 / 0.67, 1e-9, 'مضاعف الدفترية');
    close(v.pe, 0.74 / (26.84e6 / 4.63e9), 1e-6, 'معامل الربحية');
    close(v.marketCap, 0.74 * 4.63e9, 1, 'القيمة السوقية');
  });
  test('صافي السيولة ونصيبه من القيمة السوقية', () => {
    const v = deriveFinancials(raw(), 0.74).valuation;
    close(v.netCash, 891.38e6, 1, 'صافي السيولة');
    close(v.netCashShare, (891.38e6 / (0.74 * 4.63e9)) * 100, 1e-6, 'نصيبها');
    close(v.ev, 0.74 * 4.63e9 - 891.38e6, 1, 'قيمة المنشأة');
  });
  test('يرصد الربح غير التشغيلي وغير المسنود بنقد والمعامل المرتفع', () => {
    const t = deriveFinancials(raw(), 0.74).notes.map((n) => n.text).join('\n');
    assert(t.includes('لا يأتي من التشغيل'), 'ربح غير تشغيلي');
    assert(t.includes('غير مسنود بنقد'), 'ربح بلا نقد');
    assert(t.includes('مرتفع جدًا'), 'معامل مرتفع');
    assert(t.includes('سيولة صافية'), 'سيولة صافية');
  });
  test('يرصد السنوات الغائبة', () => {
    const t = deriveFinancials(raw(), 0.74).notes.map((n) => n.text).join('\n');
    assert(t.includes('2022') && t.includes('2024'), 'فجوات 2022 و2024');
  });
  test('شركة سليمة لا تُنتج تحذيرات كاذبة', () => {
    const r = raw();
    r.income.rows['Operating income'] = [50e6, 60e6, 80e6, null];
    r.income.rows['Net income'] = [40e6, 50e6, 70e6, null];
    r.income.rows['Equity in earnings'] = [null, null, null, null];
    r.cashflow.rows['Cash flow from operating activities'] = [60e6, 70e6, 90e6, null];
    r.balance.rows['Net debt'] = [100e6, 90e6, 80e6, null];
    // السعر يناسب الربحية (معامل ≈ 12): بغيره يُرصد المعامل المرتفع بحق
    const warns = deriveFinancials(r, 0.18).notes.filter((n) => n.tone === 'warn');
    equal(warns.length, 0, 'لا تحذيرات');
  });
  test('بيانات ناقصة لا تُسقط الاشتقاق', () => {
    const r = raw();
    delete r.balance.rows['Net debt'];
    delete r.cashflow.rows['Cash flow from operating activities'];
    const f = deriveFinancials(r, 0.74);
    assert(f.ok, 'يُبنى');
    equal(f.valuation.netCash, undefined, 'لا صافي سيولة مخترع');
  });
  test('المدخل الفاشل يمرّ كما هو', () => {
    equal(deriveFinancials({ ok: false, reason: 'س' }, 1).ok, false, 'فشل');
    equal(deriveFinancials(null, 1), null, 'null');
  });
  test('بلا صافي دخل في أي فترة يُرفض', () => {
    const r = raw();
    r.income.rows['Net income'] = [null, null, null, null];
    equal(deriveFinancials(r, 1).ok, false, 'يرفض');
  });
});

suite('الفحص المتقاطع مع الأسعار', () => {
  test('مضاعف الدفترية × الدفترية = سعر نهاية السنة', () => {
    const f = deriveFinancials(raw(), 0.74);
    const prices = { '2021-12-31': 0.22, '2023-12-31': 0.328, '2025-12-31': 0.56 };
    const out = crossCheck(f, (d) => prices[d]);
    equal(out.length, 3, 'ثلاث سنوات');
    out.forEach((c) => assert(Math.abs(c.diffPct) < 2, `${c.period}: ${c.diffPct.toFixed(1)}٪`));
  });
  test('يكشف رقمًا لا يتّسق مع الأسعار', () => {
    const f = deriveFinancials(raw(), 0.74);
    const out = crossCheck(f, () => 5); // سعر مصدر الأسعار بعيد تمامًا
    assert(out.every((c) => Math.abs(c.diffPct) > 50), 'كان يجب أن تظهر فجوة كبيرة');
  });
  test('لا مضاعف دفترية ولا حساب', () => {
    const r = raw();
    r.stats.rows['Price to book ratio'] = [null, null, null, null];
    equal(crossCheck(deriveFinancials(r, 1), () => 1).length, 0, 'لا شيء');
  });
  test('بلا سعر معروف لتلك الفترة تُتجاوز', () => {
    equal(crossCheck(deriveFinancials(raw(), 1), () => undefined).length, 0, 'لا شيء');
  });
});
