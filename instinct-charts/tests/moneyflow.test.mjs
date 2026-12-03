/* اختبارات تقرير تدفّق الأموال */

import { suite, test, assert, equal, close, bar, rng } from './harness.mjs';
import { analyzeMoneyFlow, adLine, officialFlow } from '../www/js/moneyflow.js';

const DAY = 86400;
const T0 = 1700000000;

/** سلسلة يُتحكَّم في موضع إغلاق شموعها وحجمها */
function build(n, { start = 100, drift = 0, clv = 0.5, vol = 1000, seed = 3 } = {}) {
  const r = rng(seed);
  const out = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    p *= 1 + drift + (r() - 0.5) * 0.004;
    const range = p * 0.02;
    const low = p - range / 2;
    const highV = low + range;
    const c = low + range * clv;
    out.push({ time: T0 + i * DAY, open: c, high: highV, low, close: +c.toFixed(4), volume: vol });
  }
  return out;
}

suite('خطّ التراكم والتوزيع', () => {
  test('الإغلاق عند القمة يرفع الخطّ', () => {
    const ad = adLine(build(40, { clv: 1 }));
    assert(ad[ad.length - 1] > 0, 'يجب أن يرتفع');
  });

  test('الإغلاق عند القاع يخفض الخطّ', () => {
    const ad = adLine(build(40, { clv: 0 }));
    assert(ad[ad.length - 1] < 0, 'يجب أن ينخفض');
  });

  test('الإغلاق في المنتصف لا يحرّكه', () => {
    const bars = build(40, { clv: 0.5 });
    const ad = adLine(bars);
    // التسامح منسوب إلى إجمالي الحجم: تقريب الأسعار في المولّد يترك
    // كسرًا ضئيلًا، والمطلوب أن يكون مهملًا لا معدومًا حسابيًا
    const totalVol = bars.reduce((s, b) => s + b.volume, 0);
    assert(
      Math.abs(ad[ad.length - 1]) < totalVol * 1e-4,
      `الخطّ تحرّك ${ad[ad.length - 1].toFixed(3)} من إجمالي ${totalVol}`
    );
  });

  test('المدى المعدوم لا يرمي ولا يحرّك', () => {
    const b = [{ time: T0, open: 5, high: 5, low: 5, close: 5, volume: 100 }];
    close(adLine(b)[0], 0, 1e-9, 'شمعة بلا مدى');
  });
});

suite('تحليل تدفّق الأموال', () => {
  test('صعود على أحجام كبيرة يُقرأ تجميعًا', () => {
    // صاعد، يُغلق قرب القمة
    const bars = build(120, { drift: 0.004, clv: 0.85 });
    const r = analyzeMoneyFlow(bars);
    assert(r.ok, r.reason);
    assert(r.inflowShare > 55, `نصيب الدخول ${r.inflowShare.toFixed(0)}٪`);
    assert(r.adChange > 0, 'خطّ التراكم صاعد');
    equal(r.verdict.label, 'تجميع', 'الحكم');
  });

  test('هبوط بإغلاقات عند القاع يُقرأ توزيعًا', () => {
    const bars = build(120, { drift: -0.004, clv: 0.15 });
    const r = analyzeMoneyFlow(bars);
    assert(r.inflowShare < 45, `نصيب الدخول ${r.inflowShare.toFixed(0)}٪`);
    assert(r.adChange < 0, 'خطّ التراكم هابط');
    equal(r.verdict.label, 'توزيع', 'الحكم');
  });

  test('يرصد التباعد السلبي: سعر يصعد وتدفّق يهبط', () => {
    const bars = build(120, { drift: 0.005, clv: 0.5 });
    // آخر عشرين جلسة: السعر يواصل الصعود لكن الإغلاق عند القاع
    for (let i = bars.length - 20; i < bars.length; i++) {
      const b = bars[i];
      b.close = +(b.low + (b.high - b.low) * 0.05).toFixed(4);
    }
    const r = analyzeMoneyFlow(bars);
    assert(r.divergence, 'لم يُرصد تباعد');
    equal(r.divergence.kind, 'bearish', 'نوعه');
  });

  test('التدفّق يُوزن بقيمة التداول لا بعدد الأسهم', () => {
    // سهم رخيص بأحجام ضخمة وآخر غالٍ بأحجام صغيرة: النصيب يجب أن يتشابه
    const cheap = analyzeMoneyFlow(build(120, { start: 1, drift: 0.004, clv: 0.85, vol: 1e6 }));
    const dear = analyzeMoneyFlow(build(120, { start: 500, drift: 0.004, clv: 0.85, vol: 1e3 }));
    close(cheap.inflowShare, dear.inflowShare, 12, 'النصيب مستقل عن السعر');
  });

  test('يرصد الجلسات الثقيلة ويصنّفها', () => {
    const bars = build(120, { clv: 0.5, vol: 1000 });
    // جلسة بثلاثة أضعاف الحجم تُغلق عند القمة
    const i = bars.length - 5;
    bars[i].volume = 4000;
    bars[i].close = +(bars[i].low + (bars[i].high - bars[i].low) * 0.95).toFixed(4);
    const r = analyzeMoneyFlow(bars);
    assert(r.heavyCount >= 1, 'لم تُرصد جلسة ثقيلة');
    const h = r.heavy.find((x) => x.time === bars[i].time);
    assert(h, 'الجلسة غير موجودة في القائمة');
    assert(h.times >= 2, `المضاعف ${h.times}`);
    assert(h.clv >= 0.6, `موضع الإغلاق ${h.clv}`);
    assert(r.heavyUp >= 1, 'لم تُحتسب جلسة امتصاص');
  });

  test('تغيّر النشاط يقارن المدّتين', () => {
    const bars = build(120, { vol: 1000 });
    for (let i = bars.length - 20; i < bars.length; i++) bars[i].volume = 2000;
    const r = analyzeMoneyFlow(bars);
    assert(r.activityChange > 50, `التغيّر ${r.activityChange.toFixed(0)}٪`);
  });

  test('تركّز التداول يُرصد', () => {
    const bars = build(120, { vol: 100 });
    // ثلاث جلسات تحمل معظم قيمة الشهر
    for (const i of [bars.length - 3, bars.length - 2, bars.length - 1]) bars[i].volume = 20000;
    const r = analyzeMoneyFlow(bars);
    assert(r.top3Share > 80, `نصيب أكبر ثلاث ${r.top3Share.toFixed(0)}٪`);
  });

  test('أداة بلا أحجام تُرفض لا تُخمَّن', () => {
    const bars = build(120, { vol: 0 });
    equal(analyzeMoneyFlow(bars).ok, false, 'يرفض');
    assert(analyzeMoneyFlow(bars).reason.includes('أحجام'), 'يذكر السبب');
  });

  test('البيانات القصيرة تُرفض', () => {
    equal(analyzeMoneyFlow(build(30)).ok, false, 'قصيرة');
    equal(analyzeMoneyFlow([]).ok, false, 'فارغة');
    equal(analyzeMoneyFlow(null).ok, false, 'null');
  });

  test('التنبيه على حدود القراءة موجود دائمًا', () => {
    const r = analyzeMoneyFlow(build(120));
    assert(r.caveat.includes('مؤسسات'), 'ينبّه أنها ليست تقسيم المتعاملين');
  });
});

suite('أرقام النشرة الرسمية', () => {
  test('يحسب الصافي لكل فئة', () => {
    const r = officialFlow({ instBuy: 300, instSell: 200, indBuy: 200, indSell: 300 });
    assert(r.ok, r.reason);
    const inst = r.rows.find((x) => x.id === 'inst');
    const ind = r.rows.find((x) => x.id === 'ind');
    equal(inst.net, 100, 'صافي المؤسسات');
    equal(ind.net, -100, 'صافي الأفراد');
    equal(inst.side, 'شراء صافٍ', 'الجانب');
    equal(ind.tone, 'bad', 'النبرة');
  });

  test('يرصد خطأ الإدخال حين لا يتوازن الطرفان', () => {
    // المشتري والبائع وجها صفقة واحدة، فمجموع الصافي صفر
    const r = officialFlow({ instBuy: 500, instSell: 100, indBuy: 100, indSell: 100 });
    assert(r.checks.length > 0, 'كان يجب أن يُنبَّه');
    assert(r.checks[0].includes('المؤسسات'), 'يسمّي الفئة');
  });

  test('لا تنبيه حين تتوازن', () => {
    const r = officialFlow({ egyBuy: 800, egySell: 700, arabBuy: 100, arabSell: 150, forBuy: 100, forSell: 150 });
    equal(r.checks.length, 0, 'متوازنة');
  });

  test('يقبل فئة واحدة فقط', () => {
    const r = officialFlow({ forBuy: 50, forSell: 20 });
    equal(r.rows.length, 1, 'صف واحد');
    equal(r.rows[0].net, 30, 'الصافي');
    equal(r.checks.length, 0, 'لا تحقّق على فئة وحدها');
  });

  test('يقرأ الأرقام المكتوبة بفواصل', () => {
    const r = officialFlow({ instBuy: '1,250,000', instSell: '750,000' });
    equal(r.rows[0].net, 500000, 'الصافي');
  });

  test('بلا مدخلات لا نتيجة', () => {
    equal(officialFlow({}).ok, false, 'فارغ');
    equal(officialFlow().ok, false, 'بلا وسيط');
    equal(officialFlow({ instBuy: 'كلام' }).ok, false, 'نص غير رقمي');
  });

  test('العنوان يذكر أكبر صافٍ', () => {
    const r = officialFlow({ instBuy: 1000, instSell: 100, indBuy: 100, indSell: 1000 });
    assert(r.headline.includes('المؤسسات') || r.headline.includes('الأفراد'), r.headline);
  });
});
