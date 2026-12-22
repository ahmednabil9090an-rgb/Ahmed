/* اختبارات القيمة العادلة التقديرية */

import { suite, test, assert, equal, close } from './harness.mjs';
import { estimateFairValue, buildMarketModel, earningsQuality, theilSen, spearman, ageMonths } from '../www/js/fairvalue.js';

const NOW = Date.UTC(2026, 11, 3);

/** سنة مالية: ربح وحقوق وأسهم، مع مضاعفات نهاية السنة */
const fy = (year, ni, eq, sh, extra = {}) => ({ p: `Dec ${year}`, ni, eq, sh, opInc: ni * 1.3, cfo: ni * 1.1, pe: null, pb: null, ...extra });

/** سهم صحي: ROE 20٪، ربحية 2، دفترية 10، تاريخ مضاعفات واضح */
const healthy = () => ({
  asOf: 'Dec 2025',
  fy: [2021, 2022, 2023, 2024, 2025].map((y, i) => fy(y, 200 + i * 10, 1000 + i * 50, 100, { pe: 8 + i * 0.5, pb: 1.6 + i * 0.1 })),
});
const market = { medianPE: 9, peN: 60, medianPB: 1.4, pbRoe: { a: 0.8, b: 4, n: 80, rho: 0.55 } };

import { bookValue } from '../www/js/fairvalue.js';

suite('القيمة الدفترية على حقوق المساهمين', () => {
  test('تُفضَّل قيمة المصدر على إجمالي الملكية', () => {
    const b = bookValue({ eq: 157.7e9, sh: 2.06e9, bv: 39.33 });
    close(b.bvps, 39.33, 1e-9, 'bvps'); close(b.ceq, 39.33 * 2.06e9, 1, 'ceq'); equal(b.source, 'reported', 'مصدر');
  });
  test('بلا قيمة المصدر يُرجع إلى الإجمالي', () => {
    const b = bookValue({ eq: 100, sh: 10 });
    close(b.bvps, 10, 1e-9, 'bvps'); equal(b.source, 'total', 'مصدر');
  });
  test('شركة قابضة: العائد على الملكية والتقدير يُبنيان على حصة المساهمين', () => {
    const mk = (withBv) => ({
      asOf: 'Dec 2025',
      fy: [2021, 2022, 2023, 2024, 2025].map((y) => ({ p: `Dec ${y}`, ni: 8e9, eq: 160e9, sh: 2e9, opInc: 9e9, cfo: 9e9, pe: null, pb: null, ...(withBv ? { bv: 40 } : {}) })),
    });
    const market = { medianPE: 12, pbRoe: { a: 1, b: 5, n: 80, rho: 0.4 } };
    const a = estimateFairValue(mk(true), 60, market, { now: Date.UTC(2026, 5, 1) });
    const b = estimateFairValue(mk(false), 60, market, { now: Date.UTC(2026, 5, 1) });
    close(a.inputs.bvps, 40, 1e-9, 'دفترية المساهمين');
    close(b.inputs.bvps, 80, 1e-9, 'دفترية الإجمالي');
    close(a.inputs.roeLatest, 8e9 / 80e9, 1e-9, 'ROE على حصة المساهمين');
    assert(a.methods[0].value !== b.methods[0].value, 'القيمتان تختلفان');
    assert(b.caveats.some((c) => c.includes('الأقلية')), 'تنبيه عند الرجوع للإجمالي');
  });
});

suite('أدوات إحصائية', () => {
  test('ثايل–سين يستعيد خطًا مستقيمًا ولا يجرّه شاذّ', () => {
    const xs = Array.from({ length: 30 }, (_, i) => i / 10);
    const ys = xs.map((x) => 1 + 2 * x);
    ys[5] = 50; // شاذّ ضخم
    const f = theilSen(xs, ys);
    close(f.b, 2, 0.05, 'الميل');
    close(f.a, 1, 0.1, 'التقاطع');
  });
  test('سبيرمان: ارتباط تام وعكسي وصفري', () => {
    close(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1, 1e-9, 'تام');
    close(spearman([1, 2, 3, 4], [40, 30, 20, 10]), -1, 1e-9, 'عكسي');
    assert(Math.abs(spearman([1, 2, 3, 4, 5, 6], [3, 1, 4, 1.5, 5, 2])) < 0.6, 'ضعيف');
  });
  test('عمر القوائم بالأشهر', () => {
    equal(ageMonths('Dec 2025', NOW), 11, 'ديسمبر 2025 من 3 ديسمبر 2026');
    equal(ageMonths('garbage'), null, 'تسمية فاسدة');
  });
});

suite('جودة الأرباح', () => {
  test('تشغيل خاسر ونقد ضعيف: محاسبي', () => {
    const q = earningsQuality({ ni: 27e6, opInc: -28e6, cfo: 0.5e6 });
    equal(q.ok, false, 'مستبعد');
    assert(q.reason.includes('محاسبي'), q.reason);
  });
  test('تشغيل خاسر لكن نقد قوي: مقبول', () => {
    equal(earningsQuality({ ni: 27e6, opInc: -5e6, cfo: 20e6 }).ok, true, 'مقبول');
  });
  test('تشغيل رابح ونقد ضعيف: مقبول', () => {
    equal(earningsQuality({ ni: 27e6, opInc: 30e6, cfo: 1e6 }).ok, true, 'مقبول');
  });
  test('لا ربح: مستبعد', () => {
    equal(earningsQuality({ ni: -1e6 }).ok, false, 'خسارة');
  });
  test('بيانات التدفق غير متاحة لا تستبعد', () => {
    equal(earningsQuality({ ni: 10e6, opInc: null, cfo: null }).ok, true, 'مجهول');
  });
});

suite('القيمة العادلة', () => {
  test('سهم صحي: أربع طرق ورقم واحد هو وسيطها', () => {
    const r = estimateFairValue(healthy(), 20, market, { now: NOW });
    assert(r.ok, r.reason);
    const used = r.methods.filter((m) => m.value != null);
    equal(used.length, 4, 'أربع طرق');
    const vals = used.map((m) => m.value).sort((a, b) => a - b);
    close(r.fair, (vals[1] + vals[2]) / 2, 1e-9, 'الوسيط');
    close(r.low, vals[0], 1e-9, 'الأدنى');
    close(r.high, vals[3], 1e-9, 'الأعلى');
  });
  test('طريقة المضاعف الدفتري المبرَّر تطابق الحساب اليدوي', () => {
    const r = estimateFairValue(healthy(), 20, market, { now: NOW });
    const m = r.methods.find((x) => x.id === 'pbRoe');
    // ROE وسيط 5 سنوات: 200/1000, 210/1050, 220/1100, 230/1150, 240/1200 = 0.2 دائمًا
    close(m.meta.roeN, 0.2, 1e-9, 'ROE');
    close(m.meta.fairPb, 0.8 + 4 * 0.2, 1e-9, 'المضاعف العادل');
    close(m.value, (0.8 + 4 * 0.2) * (1200 / 100), 1e-6, 'القيمة = مضاعف × دفترية');
  });
  test('الفجوة والحكم', () => {
    const r = estimateFairValue(healthy(), 5, market, { now: NOW }); // سعر زهيد
    assert(r.gapPct > 25, 'مسعّر بأقل من قيمته');
    equal(r.verdict.tone, 'good', 'نبرة');
    const hi = estimateFairValue(healthy(), 500, market, { now: NOW });
    assert(hi.gapPct < -25, 'مسعّر بأعلى');
    equal(hi.verdict.tone, 'bad', 'نبرة');
  });
  test('شركة ربحها محاسبي: تُستبعد طرق الأرباح ويبقى الدفتري', () => {
    // الحالة الفعلية: خسارة تشغيلية وربح من شركات شقيقة بلا نقد
    const rec = {
      asOf: 'Dec 2025',
      fy: [2021, 2022, 2023, 2024, 2025].map((y) => ({ p: `Dec ${y}`, ni: 26.84e6, eq: 3.1e9, sh: 4.63e9, opInc: -28e6, cfo: 0.5e6, pe: 90, pb: 0.8 })),
    };
    const r = estimateFairValue(rec, 0.74, market, { now: NOW });
    assert(r.ok, r.reason);
    const byId = Object.fromEntries(r.methods.map((m) => [m.id, m]));
    equal(byId.marketPe.value, null, 'معامل السوق مستبعد');
    equal(byId.ownPe.value, null, 'معامل السهم مستبعد');
    assert(byId.marketPe.reason.includes('محاسبي'), 'السبب مكتوب');
    assert(byId.pbRoe.value != null && byId.ownPb.value != null, 'الدفتريتان باقيتان');
    // ROE 0.87٪ → المضاعف العادل 0.8+4×0.0087 ≈ 0.83 → القيمة ≈ 0.55
    assert(r.fair < 0.67, 'أقل من الدفترية لأن العائد ضعيف');
  });
  test('خسارة صافية: طرق الأرباح مستبعدة', () => {
    const rec = { asOf: 'Dec 2025', fy: [2021, 2022, 2023, 2024, 2025].map((y) => ({ p: `Dec ${y}`, ni: -5e6, eq: 100e6, sh: 50e6, opInc: -4e6, cfo: -1e6, pe: null, pb: 1 })) };
    const r = estimateFairValue(rec, 2, market, { now: NOW });
    equal(r.methods.find((m) => m.id === 'marketPe').value, null, 'مستبعد');
  });
  test('تاريخ قصير يستبعد الطرق التاريخية بسبب مكتوب', () => {
    const rec = { asOf: 'Dec 2025', fy: [fy(2024, 200, 1000, 100, { pe: 9, pb: 1.5 }), fy(2025, 210, 1050, 100, { pe: 9, pb: 1.5 })] };
    const r = estimateFairValue(rec, 20, market, { now: NOW });
    const own = r.methods.find((m) => m.id === 'ownPe');
    equal(own.value, null, 'مستبعد');
    assert(own.reason.includes('قصير'), own.reason);
  });
  test('بلا نموذج سوق لا تُحسب طريقة الانحدار', () => {
    const r = estimateFairValue(healthy(), 20, { medianPE: null, pbRoe: null }, { now: NOW });
    equal(r.methods.find((m) => m.id === 'pbRoe').value, null, 'مستبعدة');
  });

  test('الثقة عالية حين تتوافق الطرق والبيانات حديثة', () => {
    // طرق متقاربة: نصمّم السهم ليتوافق
    const rec = { asOf: 'Dec 2025', fy: [2021, 2022, 2023, 2024, 2025].map((y) => fy(y, 200, 1000, 100, { pe: 9, pb: 1.6 })) };
    const r = estimateFairValue(rec, 18, { medianPE: 9, pbRoe: { a: 0.8, b: 4, n: 80, rho: 0.55 } }, { now: NOW });
    equal(r.confidence.level, 'high', r.confidence.reasons.join('؛'));
  });
  test('الثقة تنخفض مع تباعد الطرق ويُكتب السبب', () => {
    const rec = { asOf: 'Dec 2025', fy: [2021, 2022, 2023, 2024, 2025].map((y) => fy(y, 200, 1000, 100, { pe: 30, pb: 0.3 })) };
    const r = estimateFairValue(rec, 18, market, { now: NOW });
    assert(r.confidence.level !== 'high', 'ليست عالية');
    assert(r.confidence.reasons.some((x) => x.includes('متباعدة')), 'سبب التباعد');
  });
  test('الثقة تنخفض مع قدم القوائم', () => {
    const old = { asOf: 'Dec 2024', fy: [2020, 2021, 2022, 2023, 2024].map((y) => fy(y, 200, 1000, 100, { pe: 9, pb: 1.6 })) };
    const r = estimateFairValue(old, 18, market, { now: NOW });
    assert(r.confidence.reasons.some((x) => x.includes('شهرًا')), 'سبب العمر');
    assert(r.confidence.level !== 'high', 'ليست عالية');
  });
  test('بيانات ناقصة تُرفض بسبب مكتوب لا رقمًا مخترعًا', () => {
    equal(estimateFairValue(null, 1, market).ok, false, 'null');
    equal(estimateFairValue({ fy: [] }, 1, market).ok, false, 'فارغة');
    equal(estimateFairValue(healthy(), 0, market).ok, false, 'بلا سعر');
    const noEq = { fy: [{ p: 'Dec 2025', ni: 1, eq: -5, sh: 10 }] };
    equal(estimateFairValue(noEq, 1, market).ok, false, 'حقوق سالبة');
  });
  test('يستعمل آخر سنة فيها صافي دخل لا السنة الفارغة', () => {
    const rec = { asOf: 'Dec 2024', fy: [fy(2023, 200, 1000, 100, { pe: 9, pb: 1.6 }), fy(2024, 210, 1050, 100, { pe: 9, pb: 1.6 }), { p: 'Dec 2025', ni: null, eq: null, sh: null }] };
    const r = estimateFairValue(rec, 20, market, { now: NOW });
    assert(r.ok, r.reason);
    equal(r.inputs.period, 'Dec 2024', 'السنة المستعملة');
  });
});

suite('نموذج السوق', () => {
  /** سوق اصطناعي: P/B = 0.8 + 4 × ROE بضجيج صغير */
  function synthetic(n = 60) {
    const stocks = {};
    const prices = {};
    for (let i = 0; i < n; i++) {
      const roe = -0.02 + (i / n) * 0.4;
      const bvps = 10;
      const noise = Math.sin(i * 7.3) * 0.1;
      const pb = 0.8 + 4 * roe + noise;
      const eq = bvps * 100;
      stocks['S' + i + '.CA'] = { asOf: 'Dec 2025', fy: [2021, 2022, 2023, 2024, 2025].map((y) => fy(y, eq * roe, eq, 100)) };
      prices['S' + i + '.CA'] = pb * bvps;
    }
    return { stocks, prices };
  }
  test('يستعيد علاقة المضاعف بالعائد من السوق', () => {
    const { stocks, prices } = synthetic();
    const m = buildMarketModel(stocks, prices, { now: NOW });
    close(m.pbRoe.b, 4, 0.6, 'الميل');
    close(m.pbRoe.a, 0.8, 0.25, 'التقاطع');
    assert(m.pbRoe.rho > 0.9, 'ارتباط قوي');
    assert(m.n >= 50, 'عدد النقاط');
  });
  test('يتجاهل الأسهم ذات القوائم القديمة', () => {
    const { stocks, prices } = synthetic();
    const m = buildMarketModel(stocks, prices, { now: Date.UTC(2030, 0, 1) });
    equal(m.pbRoe, null, 'كل القوائم أقدم من سنتين');
  });
  test('عدد قليل من الأسهم لا يُنتج نموذجًا', () => {
    const { stocks, prices } = synthetic(8);
    equal(buildMarketModel(stocks, prices, { now: NOW }).pbRoe, null, 'أقل من 15');
  });
  test('معامل ربحية السوق من الأسهم ذات الأرباح الجيدة فقط', () => {
    const { stocks, prices } = synthetic();
    const m = buildMarketModel(stocks, prices, { now: NOW });
    assert(m.medianPE > 0 && m.medianPE < 50, 'معقول');
  });
});

suite('صيغة المضاعف المبرَّر تعكس الحساب الفعلي', () => {
  test('عائد خارج حدّ النموذج: يُعلَن القصّ ولا تُطبع صيغة لا تُنتج رقمها', () => {
    const rec = { asOf: 'Dec 2025', fy: [2021, 2022, 2023, 2024, 2025].map((y) => ({ p: `Dec ${y}`, ni: 85, eq: 100, sh: 10, opInc: 90, cfo: 90, pe: null, pb: null })) };
    const r = estimateFairValue(rec, 10, { medianPE: 10, pbRoe: { a: 1.7, b: 5.6, n: 80, rho: 0.4 } }, { now: Date.UTC(2026, 5, 1) });
    const m = r.methods.find((x) => x.id === 'pbRoe');
    assert(m.formula.includes('قُصّ'), 'ذُكر القصّ: ' + m.formula);
    assert(m.formula.includes('60.0'), 'الرقم المطبوع هو المستعمل');
  });
});

suite('القوائم القديمة لا يُبنى عليها تقدير', () => {
  test('أقدم من سنتين: لا قيمة عادلة، مع ذكر السبب', () => {
    const old = { asOf: 'Dec 2022', fy: [2018, 2019, 2020, 2021].map((y) => fy(y, 200, 1000, 100)) };
    const r = estimateFairValue(old, 10, market, { now: NOW });
    equal(r.ok, false, 'مرفوض'); equal(r.stale, true, 'قديم'); assert(r.reason.includes('Dec 2021'), 'السبب بالتاريخ');
  });
  test('قوائم حديثة: التقدير يعمل', () => {
    equal(estimateFairValue(healthy(), 10, market, { now: NOW }).ok, true, 'مقبول');
  });
});
