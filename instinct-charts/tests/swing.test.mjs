/* اختبارات ملاءمة السوينج */

import { suite, test, assert, equal, close, rng } from './harness.mjs';
import { swingMetrics, assessSwing, withPattern, decide, THRESH } from '../www/js/swing.js';

const DAY = 86400;
const T0 = 1700000000;

/**
 * سلسلة اصطناعية بتحكّم في المدى والحجم والفجوات.
 * @param half نصف المدى اليومي كنسبة من السعر (يحدّد ATR ≈ 2×half)
 */
function series(n, { half = 0.02, price = 50, volume = 1_000_000, drift = 0, seed = 5, gapEvery = 0, gap = 0.12, zeroEvery = 0 } = {}) {
  const r = rng(seed);
  const out = [];
  let p = price;
  for (let i = 0; i < n; i++) {
    let ret = drift + (r() - 0.5) * half;
    if (gapEvery && i % gapEvery === gapEvery - 1) ret = gap * (i % (gapEvery * 2) ? -1 : 1);
    p *= 1 + ret;
    const v = zeroEvery && i % zeroEvery === 0 ? 0 : volume;
    out.push({ time: T0 + i * DAY, open: p, high: p * (1 + half), low: p * (1 - half), close: p, volume: v });
  }
  return out;
}

const plan = (over = {}) => ({ ok: true, direction: 'long', rr: { ideal: 2.4 }, entryDistance: { inside: false, sessions: 2 }, ...over });
const bt = (over = {}) => ({ ok: true, enough: true, setups: 22, expectancyR: 0.6, targets: [{ medianBars: 10 }], ...over });
const idOf = (res, id) => res.items.find((i) => i.id === id);

suite('مقاييس السوينج', () => {
  test('ATR بالنسبة المئوية يتبع المدى', () => {
    const m = swingMetrics(series(300, { half: 0.02 }), 'COMI.CA');
    close(m.atrPct, 4, 1, 'نحو ضعف نصف المدى');
    const quiet = swingMetrics(series(300, { half: 0.004 }), 'COMI.CA');
    assert(quiet.atrPct < m.atrPct, 'الهادئ أقل');
  });
  test('متوسط التداول اليومي بالجنيه', () => {
    const b = series(300, { price: 10, volume: 2_000_000 });
    const m = swingMetrics(b, 'X.CA');
    close(m.adtv20, 2_000_000 * b[b.length - 1].close, 2_000_000 * 5, 'حجم × سعر تقريبًا');
  });
  test('الجلسات الرقيقة تُحسب بالحجم الصفري', () => {
    const m = swingMetrics(series(300, { zeroEvery: 4 }), 'X.CA');
    close(m.thinShare, 25, 5, 'ربع الجلسات بلا حجم');
  });
  test('الفجوات الكبيرة تُحصى خلال سنة', () => {
    const none = swingMetrics(series(300, { half: 0.01 }), 'X.CA');
    equal(none.bigShare, 0, 'لا فجوات');
    const gappy = swingMetrics(series(300, { half: 0.01, gapEvery: 10 }), 'X.CA');
    assert(gappy.bigShare > 5, `نصيبها ${gappy.bigShare}`);
  });
  test('نسبة المكسب إلى الخسارة المعتادة', () => {
    const up = swingMetrics(series(400, { half: 0.02, drift: 0.004 }), 'X.CA');
    assert(up.moveEdge > 1.2, `صاعد: ${up.moveEdge}`);
    const down = swingMetrics(series(400, { half: 0.02, drift: -0.004 }), 'X.CA');
    assert(down.moveEdge < 0.9, `هابط: ${down.moveEdge}`);
  });
});

suite('حكم السوينج', () => {
  test('سهم سائل بتذبذب معتدل وحركة وميزة فوق وسيط السوق: مناسب', () => {
    const r = assessSwing({ bars: series(400, { half: 0.02, drift: 0.007, volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt() });
    assert(r.ok, r.reason);
    equal(idOf(r, 'movement').status, 'pass', 'الحركة');
    equal(idOf(r, 'edge').status, 'pass', 'الميزة');
    equal(r.verdict.level, 'yes', 'الحكم: ' + r.blockers.join('؛'));
  });
  test('حركة وميزة بين الربع الأدنى والوسيط: بحذر لا مناسب', () => {
    const r = assessSwing({ bars: series(400, { half: 0.02, drift: 0.007, volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt({ expectancyR: 0.2 }) });
    equal(idOf(r, 'edge').status, 'warn', 'دون الوسيط');
    equal(r.verdict.level, 'caution', 'بحذر');
  });
  test('سهم رقيق غير مناسب مهما حسنت بقية المعايير', () => {
    // سيولة ضئيلة: 100 ألف سهم × سعر 2 = 200 ألف جنيه يوميًا
    const r = assessSwing({ bars: series(400, { half: 0.02, drift: 0.003, price: 2, volume: 100_000 }), symbol: 'X.CA', plan: plan(), bt: bt() });
    equal(idOf(r, 'liquidity').status, 'fail', 'السيولة راسبة');
    equal(r.verdict.level, 'no', 'غير مناسب');
    assert(r.blockers.length > 0, 'مانع مذكور');
  });
  test('تذبذب أقل من أن يغطي التكلفة مانع', () => {
    const r = assessSwing({ bars: series(400, { half: 0.002, volume: 5_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt() });
    equal(idOf(r, 'volatility').status, 'fail', 'راسب');
    equal(r.verdict.level, 'no', 'غير مناسب');
  });
  test('تذبذب جامح يرسب ويمنع: الوقف الواقعي بعيد جدًا', () => {
    const r = assessSwing({ bars: series(400, { half: 0.07, volume: 5_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt() });
    equal(idOf(r, 'volatility').status, 'fail', 'راسب');
    equal(r.verdict.level, 'no', 'غير مناسب');
  });
  test('الفجوات الكثيرة ترسب معيارها', () => {
    const r = assessSwing({ bars: series(400, { half: 0.02, volume: 3_000_000, gapEvery: 12 }), symbol: 'X.CA', plan: plan(), bt: bt() });
    equal(idOf(r, 'gaps').status, 'fail', 'راسب');
    equal(r.verdict.level, 'no', 'شرط أساسي راسب');
  });
  test('خطة خاسرة تاريخيًا ترسب معيار الميزة', () => {
    const r = assessSwing({ bars: series(400, { volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt({ expectancyR: -0.4 }) });
    equal(idOf(r, 'edge').status, 'fail', 'راسب');
    equal(r.verdict.level, 'no', 'خاسر تاريخيًا');
  });
  test('عيّنة صغيرة لا تُحسب ميزةً ولا عيبًا', () => {
    const r = assessSwing({ bars: series(400, { volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt({ enough: false, expectancyR: 0.9 }) });
    equal(idOf(r, 'edge').status, 'unknown', 'مجهول');
    assert(r.verdict.level !== 'yes', 'لا «مناسب» بلا ميزة مثبتة بعيّنة كافية');
  });
  test('مدة الاحتفاظ: ضمن النافذة وخارجها', () => {
    const mk = (bars1) => assessSwing({ bars: series(400, { volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt({ targets: [{ medianBars: bars1 }] }) });
    equal(idOf(mk(10), 'holding').status, 'pass', '10 جلسات');
    const fast = idOf(mk(2), 'holding');
    equal(fast.status, 'pass', 'هدف سريع (جلستان) لا يُعاقَب');
    assert(!fast.text.includes('20–40'), 'ولا يُوصف بأنه أبطأ من السوينج: ' + fast.text);
    assert(fast.text.includes('أسرع'), 'يُنبَّه إلى قرب الهدف');
    equal(idOf(mk(30), 'holding').status, 'warn', '30 جلسة');
    equal(idOf(mk(60), 'holding').status, 'fail', '60 جلسة استثمار لا سوينج');
  });
  test('العقود الآجلة: سيولة وانتظام ناجحان بلا قيد بالجنيه', () => {
    const r = assessSwing({ bars: series(400, { half: 0.012, price: 3600, volume: 100 }), symbol: 'GC=F', plan: plan(), bt: bt() });
    equal(idOf(r, 'liquidity').status, 'pass', 'السيولة');
    equal(idOf(r, 'continuity').status, 'pass', 'الانتظام');
  });
  test('كل معيار يحمل رقمه وشرحه ووزنه', () => {
    const r = assessSwing({ bars: series(400, { volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt() });
    r.items.forEach((i) => {
      assert(i.text && i.text.length > 5, `بلا شرح: ${i.id}`);
      assert(i.weight > 0, `بلا وزن: ${i.id}`);
    });
    close(r.items.reduce((s, i) => s + i.weight, 0), 100, 1e-9, 'الأوزان 100');
  });
  test('بيانات قصيرة تُرفض', () => {
    equal(assessSwing({ bars: series(50), symbol: 'X.CA' }).ok, false, 'قصيرة');
  });
});

suite('التوقيت: هل فيه صفقة الآن؟', () => {
  const run = (p, row) => assessSwing({ bars: series(400, { volume: 3_000_000 }), symbol: 'X.CA', plan: p, bt: bt(), row }).timing;
  test('بنية غير صاعدة: لا صفقة', () => {
    const t = run(plan({ direction: 'none', standAside: 'الاتجاه هابط' }));
    equal(t.tone, 'bad', 'نبرة');
    assert(t.text.includes('هابط'), 'السبب');
  });
  test('السعر داخل منطقة الدخول: فرصة الآن', () => {
    equal(run(plan({ entryDistance: { inside: true, sessions: 0 } })).label, 'فرصة الآن', 'الآن');
  });
  test('منطقة قريبة: انتظر', () => {
    assert(run(plan({ entryDistance: { inside: false, sessions: 2 } })).label.includes('قريبة'), 'قريبة');
  });
  test('منطقة بعيدة: لا صفقة قبل الوصول', () => {
    assert(run(plan({ entryDistance: { inside: false, sessions: 9 } })).label.includes('بعيدة'), 'بعيدة');
  });
  test('فرصة حقيقية بمعيار الماسح تتقدّم على البُعد', () => {
    equal(run(plan({ entryDistance: { inside: false, sessions: 9 } }), { isReal: true }).label, 'فرصة الآن', 'حقيقية');
  });
  test('الملاءمة والتوقيت سؤالان منفصلان', () => {
    // سهم مناسب بنيويًا لكن لا صفقة اليوم
    const r = assessSwing({ bars: series(400, { half: 0.02, drift: 0.007, volume: 3_000_000 }), symbol: 'X.CA', plan: plan({ direction: 'none', standAside: 'هابط' }), bt: bt() });
    equal(r.verdict.level, 'yes', 'مناسب كسهم');
    equal(r.timing.tone, 'bad', 'ولا صفقة الآن');
  });
});

suite('إضافة نمط السلوك', () => {
  const base = () => assessSwing({ bars: series(400, { volume: 3_000_000 }), symbol: 'X.CA', plan: plan(), bt: bt() });
  test('نمط قابل للاستغلال يرفع الدرجة', () => {
    const r = base();
    const before = r.score;
    const verdictBefore = r.verdict.level;
    withPattern(r, { ok: true, character: { id: 'momentum', label: 'سهم زخم', note: 'ن' } });
    assert(r.score > before, 'ارتفعت');
    equal(r.verdict.level, verdictBefore, 'الحكم لا يتغيّر بالنمط وحده');
    equal(idOf(r, 'pattern').status, 'pass', 'ناجح');
  });
  test('بلا نمط واضح: محايد', () => {
    const r = base();
    withPattern(r, { ok: true, character: { id: 'random', label: 'بلا نمط', note: 'ن' } });
    equal(idOf(r, 'pattern').status, 'warn', 'محايد');
  });
  test('بصمة غير متاحة لا تغيّر شيئًا', () => {
    const r = base();
    const s = r.score;
    withPattern(r, { ok: false });
    equal(r.score, s, 'كما هي');
  });
});

suite('قواعد الحكم', () => {
  const mk = (over = {}) => {
    const base = { liquidity: 'pass', volatility: 'pass', continuity: 'pass', gaps: 'pass', movement: 'pass', edge: 'pass', holding: 'pass' };
    const st = { ...base, ...over };
    return Object.entries(st).map(([id, status]) => ({ id, status, label: id }));
  };
  test('كل شيء ناجح: مناسب', () => equal(decide(mk()).verdict.level, 'yes', 'yes'));
  test('شرط أساسي راسب: غير مناسب مهما كان الباقي', () => {
    for (const g of ['liquidity', 'volatility', 'continuity', 'gaps']) equal(decide(mk({ [g]: 'fail' })).verdict.level, 'no', g);
  });
  test('تحذير أساسي واحد يُغتفر، اثنان لا', () => {
    equal(decide(mk({ liquidity: 'warn' })).verdict.level, 'yes', 'واحد');
    equal(decide(mk({ liquidity: 'warn', gaps: 'warn' })).verdict.level, 'caution', 'اثنان');
  });
  test('ميزة غير مثبتة: بحذر', () => equal(decide(mk({ edge: 'unknown' })).verdict.level, 'caution', 'مجهولة'));
  test('ميزة راسبة: غير مناسب', () => equal(decide(mk({ edge: 'fail' })).verdict.level, 'no', 'راسبة'));
  test('احتفاظ فوق 40 جلسة: غير مناسب', () => equal(decide(mk({ holding: 'fail' })).verdict.level, 'no', 'استثمار لا سوينج'));
  test('احتفاظ بين 20 و40: بحذر', () => equal(decide(mk({ holding: 'warn' })).verdict.level, 'caution', 'أطول'));
  test('حركة راسبة تعوّضها ميزة ناجحة: بحذر لا غير مناسب', () => equal(decide(mk({ movement: 'fail' })).verdict.level, 'caution', 'تعويض'));
  test('حركة راسبة بلا ميزة ناجحة: غير مناسب', () => equal(decide(mk({ movement: 'fail', edge: 'warn' })).verdict.level, 'no', 'بلا تعويض'));
  test('رسوب بنيوي يُسمّى غير مناسب للسوينج', () => {
    const v = decide(mk({ liquidity: 'fail' })).verdict;
    equal(v.kind, 'structural', 'بنيوي'); equal(v.label, 'غير مناسب للسوينج', 'التسمية');
  });
  test('رسوب الطريقة وحدها يُسمّى غير مناسب لخطة التطبيق', () => {
    const v = decide(mk({ edge: 'fail' })).verdict;
    equal(v.kind, 'method', 'طريقة'); equal(v.label, 'غير مناسب لخطة التطبيق', 'التسمية');
    assert(v.note && v.note.includes('قابل للتداول'), 'توضيح أن السهم قابل للتداول');
  });
  test('اجتماع السببين: البنيوي هو الحاكم', () => equal(decide(mk({ liquidity: 'fail', edge: 'fail' })).verdict.kind, 'structural', 'بنيوي'));
  test('أسباب المنع مكتوبة', () => assert(decide(mk({ liquidity: 'fail' })).blockers.length > 0, 'سبب'));
});
