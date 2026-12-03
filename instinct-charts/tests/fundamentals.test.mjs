/* اختبارات المؤشرات الأساسية */

import { suite, test, assert, equal, close } from './harness.mjs';
import { computeFundamentals, hasInput, GRAHAM } from '../www/js/fundamentals.js';

const find = (r, id) => r.items.find((x) => x.id === id);
const est = (r, id) => r.estimates.find((x) => x.id === id);

suite('المؤشرات الأساسية', () => {
  test('معامل الربحية = السعر ÷ ربحية السهم', () => {
    const r = computeFundamentals(100, { eps: 5 });
    close(r.pe, 20, 1e-9, 'المعامل');
    equal(find(r, 'pe').value, '20.00', 'المعروض');
  });

  test('عائد الأرباح مقلوب المعامل', () => {
    const r = computeFundamentals(100, { eps: 5 });
    close(r.earningsYield, 5, 1e-9, 'العائد');
    close(r.earningsYield * r.pe, 100, 1e-9, 'حاصل الضرب يساوي مئة');
  });

  test('مضاعف القيمة الدفترية', () => {
    const r = computeFundamentals(60, { bvps: 40 });
    close(r.pb, 1.5, 1e-9, 'المضاعف');
    equal(find(r, 'pb').verdict, 'متوسط', 'الحكم');
  });

  test('سعر دون القيمة الدفترية يُوصف بذلك', () => {
    const r = computeFundamentals(30, { bvps: 40 });
    assert(r.pb < 1, 'المضاعف');
    equal(find(r, 'pb').verdict, 'دون الدفترية', 'الحكم');
    equal(find(r, 'pb').tone, 'good', 'النبرة');
  });

  test('الأرباح السالبة لا تُنتج معاملًا وهميًا', () => {
    const r = computeFundamentals(100, { eps: -3 });
    equal(r.pe, undefined, 'لا معامل');
    equal(find(r, 'pe').value, 'غير محسوب', 'يُقال صراحةً');
    assert(r.notes.some((n) => n.includes('خاسرة')), 'تنبيه الخسارة');
  });

  test('القيمة الدفترية السالبة تُرفض لا تُحسب', () => {
    const r = computeFundamentals(10, { eps: 1, bvps: -5 });
    equal(r.pb, undefined, 'لا مضاعف');
    assert(!est(r, 'graham'), 'لا رقم جراهام على دفترية سالبة');
    assert(r.notes.some((n) => n.includes('سالبة')), 'تنبيه');
  });

  test('رقم جراهام يطابق جذر 22.5 × الربحية × الدفترية', () => {
    const r = computeFundamentals(50, { eps: 4, bvps: 25 });
    close(est(r, 'graham').value, Math.sqrt(GRAHAM.factor * 4 * 25), 1e-9, 'الرقم');
    // 22.5 = 15 × 1.5 بالتعريف
    close(GRAHAM.pe * GRAHAM.pb, GRAHAM.factor, 1e-12, 'الافتراضان متّسقان مع المعامل');
  });

  test('كل تقدير يحمل افتراضه وتحفّظه', () => {
    const r = computeFundamentals(50, { eps: 4, bvps: 25 });
    assert(r.estimates.length >= 3, 'عدد التقديرات');
    r.estimates.forEach((e) => {
      assert(e.assumption && e.assumption.length > 5, `بلا افتراض: ${e.id}`);
      assert(e.caveat && e.caveat.length > 5, `بلا تحفّظ: ${e.id}`);
    });
  });

  test('الفجوة تُقاس من السعر الحالي', () => {
    const r = computeFundamentals(50, { eps: 4, bvps: 25 });
    const g = est(r, 'graham');
    close(g.gapPct, ((g.value - 50) / 50) * 100, 1e-9, 'الفجوة');
  });

  test('السعر دون التقديرات يُعطي حكمًا إيجابيًا', () => {
    // ربحية 10 ودفترية 100 عند سعر 30: كل التقديرات أعلى بكثير
    const r = computeFundamentals(30, { eps: 10, bvps: 100 });
    equal(r.verdict.tone, 'good', 'النبرة');
    assert(r.range.mid > 20, `الوسط ${r.range.mid.toFixed(0)}`);
  });

  test('السعر فوق التقديرات يُعطي حكمًا سلبيًا', () => {
    const r = computeFundamentals(500, { eps: 10, bvps: 20 });
    equal(r.verdict.tone, 'bad', 'النبرة');
  });

  test('العائد التوزيعي ونسبة التوزيع', () => {
    const r = computeFundamentals(100, { eps: 10, bvps: 50, dps: 8 });
    close(r.divYield, 8, 1e-9, 'العائد');
    close(r.payout, 80, 1e-9, 'نسبة التوزيع');
    equal(find(r, 'dy').verdict, 'مرتفع', 'حكم العائد');
  });

  test('توزيع يفوق الأرباح يُنبَّه عليه', () => {
    const r = computeFundamentals(100, { eps: 2, bvps: 50, dps: 5 });
    assert(r.payout > 100, 'النسبة');
    equal(find(r, 'po').tone, 'bad', 'النبرة');
    assert(find(r, 'po').hint.includes('قد لا يستمر'), 'التحذير');
  });

  test('بلا مدخلات لا نتيجة ولا رقم مخترع', () => {
    const r = computeFundamentals(100, {});
    equal(r.ok, false, 'يرفض');
    assert(r.reason.includes('أدخل'), 'يطلب الإدخال');
  });

  test('بلا سعر لا حساب', () => {
    equal(computeFundamentals(null, { eps: 5 }).ok, false, 'بلا سعر');
    equal(computeFundamentals(0, { eps: 5 }).ok, false, 'سعر صفر');
  });

  test('يقبل الأرقام كنصوص ويرفض ما ليس رقمًا', () => {
    close(computeFundamentals(100, { eps: '5' }).pe, 20, 1e-9, 'نص رقمي');
    equal(computeFundamentals(100, { eps: 'كلام' }).ok, false, 'نص غير رقمي');
  });

  test('hasInput تميّز السجل الفارغ', () => {
    equal(hasInput(null), false, 'فارغ');
    equal(hasInput({}), false, 'بلا حقول');
    equal(hasInput({ eps: '' }), false, 'حقل فارغ');
    equal(hasInput({ eps: 3 }), true, 'ربحية');
    equal(hasInput({ bvps: 3 }), true, 'دفترية');
  });

  test('المعامل يتبع السعر: نفس الربحية بسعرين', () => {
    const a = computeFundamentals(100, { eps: 5 });
    const b = computeFundamentals(120, { eps: 5 });
    close(b.pe / a.pe, 1.2, 1e-9, 'المعامل يرتفع بنسبة ارتفاع السعر');
  });

  test('ربحية ضئيلة (معامل فوق 50) تستبعد التقديرات المبنية على الأرباح', () => {
    // الحالة الفعلية لأحد الأسهم: سعر 0.74 وربحية 0.0058 ودفترية 0.67 → معامل 128
    const r = computeFundamentals(0.74, { eps: 0.0058, bvps: 0.67 });
    assert(r.ok, r.reason);
    assert(r.pe > 100, 'معامل الربحية');
    assert(!est(r, 'graham'), 'لا رقم جراهام');
    assert(!est(r, 'pe10') && !est(r, 'pe15'), 'لا رسملة أرباح');
    assert(est(r, 'book'), 'يبقى الأساس الدفتري');
    assert(r.earningsBasedSkipped === true, 'يُعلَّم الاستبعاد');
    assert(r.notes.some((n) => n.includes('استُبعدت')), 'يُقال السبب');
  });

  test('بلا الاستبعاد لكانت الرسملة هبوطًا مزعومًا بنحو 88٪', () => {
    // الدليل على أن الاستبعاد في محلّه: القيمة المحسوبة بلا حارس تافهة
    const capitalised = 0.0058 * 15;
    assert((capitalised / 0.74 - 1) * 100 < -85, 'القيمة تافهة فعلًا');
  });

  test('معامل 50 بالضبط ما زال صالحًا', () => {
    const r = computeFundamentals(50, { eps: 1, bvps: 25 });
    assert(!r.earningsBasedSkipped, 'عند الحدّ لا استبعاد');
    assert(est(r, 'graham'), 'رقم جراهام موجود');
  });
});
