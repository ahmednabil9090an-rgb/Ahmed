/* اختبارات أدوات الصفقة: حجم المركز ومتابعة الصفقة وسجلّ النتائج */

import { suite, test, assert, equal, close } from './harness.mjs';
import { sizePosition, openTrade, trackTrade, closeTrade, journalStats, wilson } from '../www/js/trading.js';

const base = { capital: 100000, riskPct: 1, feePct: 0, entry: 100, stop: 95 };

suite('حجم المركز', () => {
  test('بلا عمولة: الخسارة عند الوقف = نسبة المخاطرة من رأس المال', () => {
    const r = sizePosition(base);
    equal(r.shares, 200, 'ألف جنيه ÷ خمسة جنيهات = 200');
    close(r.actualRisk, 1000, 1e-9, 'المخاطرة');
    close(r.actualRiskPct, 1, 1e-9, 'نسبتها');
    equal(r.limitedBy, 'risk', 'المحدِّد');
  });
  test('العمولة تصغّر الحجم وتدخل في الخسارة عند الوقف', () => {
    const r = sizePosition({ ...base, feePct: 0.5 });
    // خسارة السهم = 5 + 100×0.005 + 95×0.005 = 5.975
    close(r.perShareRisk, 5.975, 1e-9, 'خسارة السهم');
    equal(r.shares, Math.floor(1000 / 5.975), 'العدد');
    assert(r.actualRisk <= 1000 + 1e-9, 'لا تتجاوز المخاطرة المقصودة');
  });
  test('سقف رأس المال: لا يُشترى بأكثر مما معك', () => {
    const r = sizePosition({ ...base, capital: 10000, riskPct: 5, stop: 99 }); // المخاطرة تسمح بـ500 سهم
    equal(r.limitedBy, 'capital', 'المحدِّد');
    assert(r.value <= 10000, 'القيمة ≤ رأس المال');
    assert(r.warnings.some((w) => w.includes('رأس المال')), 'تنبيه');
  });
  test('سقف السيولة: 1٪ من متوسط التداول اليومي', () => {
    const r = sizePosition({ ...base, adtv: 2e6 }); // 1٪ = 20 ألف جنيه = 200 سهم عند 100؛ والمخاطرة تسمح بـ200
    equal(r.shares, 200, 'تعادل');
    const r2 = sizePosition({ ...base, adtv: 1e6 }); // 10 آلاف جنيه = 100 سهم
    equal(r2.shares, 100, 'السيولة أضيق');
    equal(r2.limitedBy, 'liquidity', 'المحدِّد');
    assert(r2.warnings.some((w) => w.includes('السيولة')), 'تنبيه');
  });
  test('حجم اللوت يُحترم', () => {
    const r = sizePosition({ ...base, lot: 50, riskPct: 0.9 }); // 900/5 = 180 → 150
    equal(r.shares, 150, 'مضاعف 50');
  });
  test('أهداف: صافي بعد العمولة بوحدة R', () => {
    const r = sizePosition({ ...base, targets: [110, 120] });
    close(r.targets[0].rNet, 2, 1e-9, 'هدف +10 على مخاطرة 5');
    close(r.targets[1].rNet, 4, 1e-9, 'هدف +20');
    const f = sizePosition({ ...base, feePct: 0.5, targets: [110] });
    assert(f.targets[0].net < f.targets[0].gross, 'العمولة تخصم');
    close(f.targets[0].cost, f.shares * (100 * 0.005 + 110 * 0.005), 1e-9, 'التكلفة');
  });
  test('نقطة التعادل تغطّي عمولتَي الشراء والبيع', () => {
    const r = sizePosition({ ...base, feePct: 0.5 });
    close(r.breakeven, (100 * 1.005) / 0.995, 1e-9, 'التعادل');
    assert(r.breakeven > 101, 'فوق الدخول بأكثر من 1٪');
  });
  test('هدف أول دون 1.5R: تنبيه', () => {
    const r = sizePosition({ ...base, targets: [105] });
    assert(r.warnings.some((w) => w.includes('1.5R')), 'تنبيه');
  });
  test('وقف أضيق من ATR: تنبيه', () => {
    const r = sizePosition({ ...base, stop: 98, atr: 3 });
    assert(r.warnings.some((w) => w.includes('أضيق')), 'تنبيه');
  });
  test('مدخلات خاطئة تُرفض بسبب مفهوم', () => {
    equal(sizePosition({ ...base, stop: 100 }).ok, false, 'وقف = دخول');
    equal(sizePosition({ ...base, stop: 105 }).ok, false, 'وقف فوق الدخول');
    equal(sizePosition({ ...base, capital: 0 }).ok, false, 'بلا رأس مال');
    equal(sizePosition({ ...base, riskPct: 0 }).ok, false, 'بلا مخاطرة');
    equal(sizePosition({ ...base, capital: 50 }).ok, false, 'لا يكفي لسهم');
    equal(sizePosition({ ...base, entry: '', stop: '' }).ok, false, 'فارغ');
  });
});

const day = 86400;
const T0 = Date.UTC(2026, 0, 4); // يوم الدخول
const mkBars = (rows) => rows.map(([h, l, c], i) => ({ time: T0 / 1000 + i * day, open: c, high: h, low: l, close: c, volume: 1 }));
const mkTrade = (extra = {}) => {
  const size = sizePosition({ ...base, targets: [110, 120] });
  return { ...openTrade({ symbol: 'X.CA', entry: 100, stop: 95, targets: [110, 120], feePct: 0, openedAt: T0 + 3600e3 }, size), ...extra };
};

suite('متابعة الصفقة', () => {
  test('جلسة الدخول لا تُفحص (قد يسبق أدناها لحظة الدخول)', () => {
    const t = mkTrade();
    const r = trackTrade(t, mkBars([[101, 90, 100], [102, 99, 101]]));
    equal(r.stopHit, null, 'لا وقف');
    equal(r.sessions, 1, 'جلسة واحدة بعد الدخول');
    equal(r.status, 'open', 'مفتوحة');
  });
  test('لمس الوقف في جلسة لاحقة', () => {
    const t = mkTrade();
    const r = trackTrade(t, mkBars([[101, 99, 100], [103, 96, 102], [101, 94.5, 96]]));
    equal(r.status, 'stop-hit', 'حالة');
    assert(r.notes.some((n) => n.includes('فجوة')), 'تنبيه الفجوة');
  });
  test('وقف وهدف في الجلسة نفسها: يُفترض الوقف ويُقال ذلك', () => {
    const t = mkTrade();
    const r = trackTrade(t, mkBars([[101, 99, 100], [111, 94, 100]]));
    equal(r.status, 'stop-hit', 'الوقف أولًا');
    assert(r.stopHit.sameBarAsTarget, 'علامة التعارض');
    assert(r.notes.some((n) => n.includes('الأسبق')), 'شرح');
    equal(r.reached[0], null, 'الهدف لا يُحسب مبلوغًا');
  });
  test('بلوغ الهدف الأول ثم الثاني', () => {
    const t = mkTrade();
    const a = trackTrade(t, mkBars([[101, 99, 100], [111, 100, 110]]));
    equal(a.status, 'partial', 'هدف واحد');
    close(a.nextTarget, 120, 1e-9, 'التالي');
    const b = trackTrade(t, mkBars([[101, 99, 100], [111, 100, 110], [121, 108, 120]]));
    equal(b.status, 'target-hit', 'كل الأهداف');
  });
  test('الربح والخسارة بوحدة R بعد العمولة', () => {
    const t = mkTrade({ feePct: 0.5 });
    const r = trackTrade(t, mkBars([[101, 99, 100], [111, 100, 110]]));
    const net = (110 - 100) * t.shares - t.shares * (100 * 0.005 + 110 * 0.005);
    close(r.pnl, net, 1e-9, 'الصافي');
    close(r.rNow, net / t.riskAmount, 1e-9, 'R');
  });
  test('بعد +1R يُقترح التعادل، وبعد +2R يُتبع القمة بالـATR', () => {
    const t = mkTrade();
    const r1 = trackTrade(t, mkBars([[101, 99, 100], [106, 100, 105]]), { atr: 2 });
    close(r1.trail.price, 100, 1e-9, 'التعادل بلا عمولة');
    const r2 = trackTrade(t, mkBars([[101, 99, 100], [112, 100, 111]]), { atr: 2 });
    close(r2.trail.price, 108, 1e-9, 'قمة 112 − 2×2');
    const r0 = trackTrade(t, mkBars([[101, 99, 100], [103, 100, 102]]), { atr: 2 });
    equal(r0.trail, null, 'لا اقتراح قبل +1R');
  });
  test('تأخّر الصفقة عن إيقاعها المعتاد يُنبَّه إليه', () => {
    const t = mkTrade();
    const rows = [[101, 99, 100]];
    for (let i = 0; i < 12; i++) rows.push([102, 99.5, 100.5]);
    const r = trackTrade(t, mkBars(rows), { typicalDays: 5 });
    assert(r.notes.some((n) => n.includes('تأخّرت')), 'تنبيه التأخّر');
  });
  test('لا شموع: لا حالة', () => equal(trackTrade(mkTrade(), []).ok, false, 'فارغ'));
});

suite('انحدارات رصدتها المراجعة', () => {
  test('عمولة فارغة تُطبَّع إلى الافتراضي في تسجيل الصفقة كما في الحساب', () => {
    const size = sizePosition({ ...base, feePct: '' });
    const t = openTrade({ symbol: 'X.CA', entry: 100, stop: 95, targets: [110], feePct: '', openedAt: T0 }, size);
    equal(t.feePct, 0.2, 'الافتراضي لا صفر');
    assert(Number.isFinite(trackTrade(t, mkBars([[101, 99, 100], [103, 99.5, 102]])).pnl), 'لا NaN');
    const u = openTrade({ symbol: 'X.CA', entry: 100, stop: 95, targets: [110], openedAt: T0 }, size);
    assert(Number.isFinite(closeTrade(u, 105).exit.rMultiple), 'بلا عمولة مُمرَّرة: لا NaN');
  });
  test('بعد لمس الوقف تُحسب النتيجة عند الوقف حتى لو ارتدّ السعر', () => {
    const t = mkTrade();
    const r = trackTrade(t, mkBars([[101, 99, 100], [101, 94, 96], [108, 100, 107]]));
    equal(r.status, 'stop-hit', 'حالة');
    assert(r.pnl < 0 && r.pnlAtStop, 'خسارة عند الوقف لا ربح من الارتداد');
    close(r.rNow, -1, 1e-9, '−1R');
  });
  test('بلوغ هدف ثم لمس الوقف: الحالة وقف وتبقى الأهداف المبلوغة ظاهرة', () => {
    const t = mkTrade();
    const r = trackTrade(t, mkBars([[101, 99, 100], [111, 100, 110], [105, 94, 96]]));
    equal(r.status, 'stop-hit', 'حالة');
    assert(r.reached[0] != null, 'الهدف الأول مبلوغ');
  });
  test('سيولة لا تسمح بلوت واحد: سبب خاص بالسيولة لا «زد رأس مالك»', () => {
    const r = sizePosition({ ...base, adtv: 50000, lot: 100 });
    equal(r.ok, false, 'مرفوض');
    assert(r.reason.includes('سيولة'), r.reason);
  });
});

suite('سجلّ النتائج', () => {
  test('إغلاق الصفقة يحسب R صافيًا', () => {
    const c = closeTrade(mkTrade({ feePct: 0 }), 110);
    close(c.exit.rMultiple, 2, 1e-9, '+2R');
    close(closeTrade(mkTrade({ feePct: 0 }), 95).exit.rMultiple, -1, 1e-9, '−1R');
  });
  test('إحصاءات بعيّنة صغيرة تُنبَّه ولا يُعتدّ بها', () => {
    const trades = [110, 95, 110].map((p) => closeTrade(mkTrade({ feePct: 0 }), p));
    const s = journalStats(trades);
    equal(s.n, 3, 'العدد'); equal(s.wins, 2, 'الرابحة');
    close(s.avgR, (2 - 1 + 2) / 3, 1e-9, 'متوسط R');
    equal(s.enough, false, 'غير كافية');
    assert(s.note.includes('20'), 'التنبيه');
    assert(s.winRateCI.hi - s.winRateCI.lo > 0.5, 'مجال عريض');
  });
  test('بلا صفقات مغلقة', () => equal(journalStats([mkTrade()]).ok, false, 'فارغ'));
  test('مجال ويلسون: 6 من 10 ≠ 60٪ مؤكدة', () => {
    const w = wilson(6, 10);
    assert(Math.abs(w.lo - 0.313) < 0.01 && Math.abs(w.hi - 0.832) < 0.01, `بين ${(w.lo * 100).toFixed(0)} و${(w.hi * 100).toFixed(0)}`);
  });
});
