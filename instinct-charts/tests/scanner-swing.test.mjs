/* اختبارات حكم السوينج داخل الماسح: المدة بالأسابيع والتصفية */

import { suite, test, assert, equal, close } from './harness.mjs';
import { holdWindow, sessionsAr, swingSummary, SORTS } from '../www/js/scanner.js';

suite('مدة الاحتفاظ بلغة الأسابيع', () => {
  test('الحدود: أقل من أسبوع، أسبوع–أسبوعان، أسبوعان–أربعة، أكثر من شهر', () => {
    equal(holdWindow(3).band, 'under-week', '3');
    equal(holdWindow(4).band, 'under-week', '4');
    equal(holdWindow(5).band, 'one-two-weeks', '5 = أسبوع');
    equal(holdWindow(10).band, 'one-two-weeks', '10 = أسبوعان');
    equal(holdWindow(11).band, 'two-four-weeks', '11');
    equal(holdWindow(20).band, 'two-four-weeks', '20');
    equal(holdWindow(21).band, 'long', '21');
  });
  test('«ضمن أسبوعين» حتى عشر جلسات فقط', () => {
    assert(holdWindow(10).fitsTwoWeeks, '10');
    assert(!holdWindow(11).fitsTwoWeeks, '11');
    assert(holdWindow(2).fitsTwoWeeks, 'أقل من أسبوع يدخل أيضًا');
  });
  test('مدة مجهولة: لا مدة', () => {
    equal(holdWindow(null), null, 'null');
    equal(holdWindow(NaN), null, 'NaN');
  });
});

const res = (level, extra = {}) => ({
  ok: true,
  verdict: { level, tone: level === 'yes' ? 'good' : level === 'caution' ? 'warn' : 'bad', ...(extra.verdict || {}) },
  blockers: extra.blockers || [],
  items: extra.items || [],
});

suite('جمع الجلسات بالعربية', () => {
  test('المفرد والمثنى والجمع', () => {
    equal(sessionsAr(1), 'جلسة واحدة', '1'); equal(sessionsAr(2), 'جلستان', '2');
    equal(sessionsAr(4), '4 جلسات', '4'); equal(sessionsAr(10), '10 جلسات', '10'); equal(sessionsAr(11), '11 جلسة', '11');
  });
  test('التسمية لا تقول «1 جلسات» ولا «10 جلسة»', () => {
    assert(!/\b1 جلسات/.test(holdWindow(1).label), holdWindow(1).label);
    assert(holdWindow(10).label.includes('10 جلسات'), holdWindow(10).label);
  });
});

suite('ملخّص السوينج للفرصة', () => {
  test('مناسبة + مدة أسبوعان: تنفع وضمن النافذة', () => {
    const s = swingSummary(res('yes'), 8);
    equal(s.label, 'تنفع سوينج', 'تسمية'); assert(s.fit, 'ضمن أسبوع–أسبوعين');
  });
  test('مناسبة لكن مدتها 15 جلسة: تنفع سوينج لكن خارج أسبوعين', () => {
    const s = swingSummary(res('yes'), 15);
    equal(s.label, 'تنفع سوينج', 'تسمية'); assert(!s.fit, 'ليست ضمن النافذة');
  });
  test('بحذر وضمن المدة: تُعرض بحذر وتدخل التصفية', () => {
    const s = swingSummary(res('caution', { items: [{ label: 'السيولة', status: 'warn' }, { label: 'x', status: 'pass' }] }), 6);
    equal(s.label, 'تنفع سوينج بحذر', 'تسمية'); assert(s.fit, 'ضمن'); equal(s.caution[0], 'السيولة', 'سبب التحفّظ');
  });
  test('غير مناسبة: لا تنفع ولا تدخل التصفية مهما قصرت المدة', () => {
    const s = swingSummary(res('no', { verdict: { kind: 'structural' }, blockers: ['السيولة راسب'] }), 5);
    equal(s.label, 'لا تنفع سوينج', 'تسمية'); assert(!s.fit, 'مستبعدة'); equal(s.blockers[0], 'السيولة راسب', 'السبب');
  });
  test('رسوب الطريقة: «لا تناسب خطة التطبيق» لا «لا تنفع سوينج»', () => {
    equal(swingSummary(res('no', { verdict: { kind: 'method' } }), 5).label, 'لا تناسب خطة التطبيق', 'تسمية');
  });
  test('بلا مدة معروفة: لا تدخل نافذة أسبوع–أسبوعين', () => {
    assert(!swingSummary(res('yes'), null).fit, 'مجهولة');
  });
  test('تقييم غير صالح: لا ملخّص', () => equal(swingSummary({ ok: false }, 5), null, 'null'));
});

suite('ترتيب الأنسب للسوينج', () => {
  test('المناسبة ضمن النافذة أولًا، ثم بحذر، ثم الباقي، وداخل كل فئة الأقوى تأكيدًا', () => {
    const rows = [
      { n: 'out', quality: 99, swing: { fit: false, level: 'yes' } },
      { n: 'caution', quality: 90, swing: { fit: true, level: 'caution' } },
      { n: 'yes-low', quality: 50, swing: { fit: true, level: 'yes' } },
      { n: 'yes-high', quality: 70, swing: { fit: true, level: 'yes' } },
      { n: 'none', quality: 100 },
    ];
    equal(rows.sort(SORTS.swing.fn).map((r) => r.n).join(','), 'yes-high,yes-low,caution,none,out', 'الترتيب');
  });
});

import { buildRow, CLEAN, HISTORY } from '../www/js/scanner.js';

/* سلسلة اصطناعية: اتجاه (صاعد أو هابط) مع تموّج وتراجع أخير */
function series(n, drift, seed = 1) {
  let s = seed, x = 100;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296 - 0.5);
  const bars = [];
  for (let i = 0; i < n; i++) {
    const wave = Math.sin(i / 7) * 0.012;
    const o = x;
    x = x * (1 + drift + wave + rnd() * 0.02);
    const hi = Math.max(o, x) * (1 + Math.abs(rnd()) * 0.01);
    const lo = Math.min(o, x) * (1 - Math.abs(rnd()) * 0.01);
    bars.push({ time: 1.6e9 + i * 86400, open: o, high: hi, low: lo, close: x, volume: 1e6 + Math.abs(rnd()) * 1e6 });
  }
  return { bars, meta: { currency: 'EGP' } };
}

suite('«الخطة الأنظف»: فوق متوسط 200 وعائد/مخاطرة ≥ 2', () => {
  test('التعريف ثابت ومرتبط بأرقام الاختبار الرجعي', () => {
    equal(CLEAN.minRR, 2, 'rr'); equal(CLEAN.trendEma, 200, 'ema');
    assert(HISTORY.clean.r > HISTORY.all.r, 'الأنظف أفضل من المتوسط');
    assert(HISTORY.strong.win < HISTORY.all.win, 'القوية لم تتفوق');
  });
  test('isClean = فوق المتوسط وعائد ≥ 2 دائمًا، وعلى كل صف', () => {
    let rows = 0, clean = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const drift of [-0.002, 0, 0.002, 0.004]) {
        const r = buildRow('T' + seed, 'اختبار', series(320, drift, seed), { withBacktest: false });
        if (!r) continue;
        rows++;
        equal(r.isClean, r.aboveTrend === true && (r.rr ?? 0) >= 2, `seed ${seed} drift ${drift}`);
        if (r.isClean) clean++;
      }
    }
    assert(rows > 0, 'لا صفوف مبنية');
    assert(clean < rows, 'ليس كل صف نظيفًا');
  });
  test('أقل من 205 شمعة: لا حكم على الاتجاه فلا نظافة', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = buildRow('S' + seed, 'اختبار', series(150, 0.003, seed), { withBacktest: false });
      if (r) { equal(r.aboveTrend, null, 'null'); equal(r.isClean, false, 'ليست نظيفة'); }
    }
  });
});

import { nearTrade, pickNearTrades, NEAR } from '../www/js/scanner.js';

/* سهم بالسعر 100، منطقة الشراء 97–99 (أعلاها تحته بـ 1٪)، وقف 96، الهدف الأول 103–105 */
const mk = (o) => ({
  symbol: 'S', name: 'اختبار', currency: 'EGP', direction: 'long', price: 100, entryLow: 97, entryHigh: 99,
  targetLow: 103, targetHigh: 105, target2: 108, stop: 96, rr: 2, adtv: 20e6, aboveTrend: true, atrPct: 3,
  hitRate: 0.5, hitSample: 10, swing: { fit: true, level: 'yes', hold: { sessions: 6 } }, ...o,
});

suite('الفرص القريبة: دخول قريب وهدف يتلمس', () => {
  test('الدخول عند أعلى المنطقة لو السعر فوقها، والربح والخسارة منه', () => {
    const x = nearTrade(mk({}));
    equal(x.entry, 99);
    equal(x.inside, false);
    close(x.distPct, 1, 1e-9);
    equal(x.t1, 103, 'الهدف = بداية مدى الهدف الأول');
    close(x.gainPct, (103 / 99 - 1) * 100, 1e-9);
    close(x.lossPct, (1 - 96 / 99) * 100, 1e-9);
    assert(x.gainPct > 0 && x.lossPct > 0, 'الاثنان موجبان: الإشارة لا تُكتب');
  });
  test('السعر داخل المنطقة: الدخول بالسعر الحالي لا منتصفها', () => {
    const x = nearTrade(mk({ price: 98.5 }));
    equal(x.inside, true);
    equal(x.entry, 98.5);
    equal(x.distPct, 0);
  });
  test('أمر بعيد يُستبعد (مثل منطقة تحت السعر بـ 16٪)', () => {
    equal(nearTrade(mk({ price: 50.63, entryLow: 39.02, entryHigh: 42.44, stop: 33.87, targetLow: 51.94, targetHigh: 53.54 })), null);
    equal(nearTrade(mk({ price: 102.1 })), null, 'أعلى المنطقة تحت السعر بأكثر من 3٪');
    assert(nearTrade(mk({ price: 102 })), 'على بعد 2.9٪ تبقى');
  });
  test('يُستبعد: مكسب أقل من الخسارة، ووقف بعيد، وهدف بعيد', () => {
    equal(nearTrade(mk({ targetLow: 101.5 })), null, 'مكسب 2.5٪ مقابل خسارة 3٪');
    equal(nearTrade(mk({ stop: 93, targetLow: 106.5, targetHigh: 108 })), null, 'خسارة أكثر من 5٪');
    equal(nearTrade(mk({ targetLow: 108, targetHigh: 110, target2: 112 })), null, 'هدف أبعد من 8٪');
  });
  test('يُستبعد: سجل ضعيف أو عينة صغيرة، وسيولة ضعيفة، وغير الشراء', () => {
    equal(nearTrade(mk({ hitRate: 0.3 })), null);
    equal(nearTrade(mk({ hitSample: 5 })), null);
    equal(nearTrade(mk({ hitRate: null, hitSample: null })), null);
    equal(nearTrade(mk({ adtv: 1e6 })), null);
    equal(nearTrade(mk({ direction: 'short' })), null);
    assert(nearTrade(mk({ symbol: 'GC=F', currency: 'USD', adtv: 5 })), 'المعادن بلا حدّ سيولة نقدي');
  });
  test('يوم أو يومين = الهدف في حدود مدى جلسة ونص، وإلا سوينج', () => {
    equal(nearTrade(mk({ atrPct: 3 })).kind, 'day', '4٪ ÷ 3٪ = 1.35');
    equal(nearTrade(mk({ atrPct: 2 })).kind, 'swing', '4٪ ÷ 2٪ = 2');
    equal(nearTrade(mk({ atrPct: 2, swing: { level: 'no' } })), null, 'سوينج لا ينفع يُستبعد');
    equal(nearTrade(mk({ atrPct: 3, swing: { level: 'no' } })).kind, 'day', 'حكم السوينج لا يخصّ صفقة اليومين');
  });
  test('الهدف الثاني يظهر فقط لو قريب وبعد الأول', () => {
    equal(nearTrade(mk({})).t2, 108);
    equal(nearTrade(mk({ target2: 115 })).t2, null, 'أبعد من 12٪');
    equal(nearTrade(mk({ target2: null })).t2, null);
  });
  test('الجدول: قسمان، وفوق متوسط 200 أولًا ثم السجل الأعلى', () => {
    const t = pickNearTrades([
      mk({ symbol: 'A', aboveTrend: false, hitRate: 0.9 }),
      mk({ symbol: 'B', aboveTrend: true, hitRate: 0.4 }),
      mk({ symbol: 'C', aboveTrend: true, hitRate: 0.6 }),
      mk({ symbol: 'D', atrPct: 2 }),
      mk({ symbol: 'FAR', price: 120 }),
    ]);
    equal(t.day.map((x) => x.row.symbol).join(), 'C,B,A');
    equal(t.swing.map((x) => x.row.symbol).join(), 'D');
    equal(pickNearTrades([]).day.length, 0);
  });
  test('الحدود المعلنة', () => {
    equal(NEAR.maxDistPct, 3);
    equal(NEAR.minRatio, 1);
  });
});

import { zoneTrade, roundSmart } from '../www/js/scanner.js';
import { analyze } from '../www/js/ict.js';
import { buildPlan } from '../www/js/strategy.js';
import { findConfluence } from '../www/js/confluence.js';

suite('أرقام واحدة للسهم: قائمة الفرص = لوحة الخطة', () => {
  test('صفقة الدعم في الخطة هي صف الفرصة نفسه (الدخول والوقف والهدفان)', () => {
    let zoned = 0, withT2 = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const drift of [0, 0.002, 0.004]) {
        const d = series(320, drift, seed);
        const r = buildRow('Z' + seed, 'اختبار', d, { withBacktest: false });
        if (!r) continue;
        const A = analyze(d.bars);
        const plan = buildPlan(d.bars, A, {}, findConfluence(d.bars, A, {}));
        const t = zoneTrade(plan, findConfluence(d.bars, A, {}));
        equal(!!t, r.tradeFromZone, `seed ${seed} drift ${drift}: وجود صفقة الدعم`);
        if (!t) continue;
        zoned++;
        equal(roundSmart(t.entryLow), r.entryLow, 'بداية المنطقة');
        equal(roundSmart(t.entryHigh), r.entryHigh, 'نهاية المنطقة');
        equal(roundSmart(t.stop), r.stop, 'الوقف');
        equal(roundSmart(t.target.low), r.targetLow, 'الهدف 1');
        equal(t.rr, r.rr, 'العائد/المخاطرة');
        equal(t.target2 ? roundSmart(t.target2.price) : null, r.target2, 'الهدف 2');
        assert(t.stop < t.entryLow, 'الوقف تحت المنطقة');
        assert(t.target.price > t.entryHigh, 'الهدف 1 فوق المنطقة');
        if (t.target2) {
          withT2++;
          assert(t.target2.low > t.target.high, 'الهدف 2 خلف الهدف 1');
        }
      }
    }
    assert(zoned > 0, 'لا صفقات دعم في العيّنة');
    assert(withT2 > 0, 'لا هدف ثانٍ في العيّنة');
  });
  test('الهدف الثاني في كل صف خلف مدى الهدف الأول', () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const drift of [0, 0.002, 0.004]) {
        const r = buildRow('Q' + seed, 'اختبار', series(320, drift, seed), { withBacktest: false });
        if (r?.target2 != null) assert(r.target2 > r.targetHigh, `seed ${seed}: ${r.target2} ≤ ${r.targetHigh}`);
      }
    }
  });
});

suite('الدخول المؤكد أقرب كسر حقيقي', () => {
  test('للشراء: لا يتجاوز قمة الساق الحالية حين تكون فوق السعر، ولا عائد بعد آخر هدف', () => {
    let seen = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const drift of [0, 0.002, 0.004]) {
        const d = series(320, drift, seed);
        const A = analyze(d.bars);
        const p = buildPlan(d.bars, A, {}, null);
        if (!p.ok || p.direction !== 'long' || p.entries.confirmed == null) continue;
        const h = A.impulse?.high?.price;
        if (h > p.price) { seen++; assert(p.entries.confirmed <= h + p.atr * 0.05 + h * 0.002, `seed ${seed}: التأكيد بعد قمة الساق`); }
        if (p.targets.length && p.entries.confirmed > p.targets.at(-1).price) equal(p.rr.confirmed, null, 'لا عائد بعد آخر هدف');
      }
    }
    assert(seen > 5, 'حالات كافية');
  });
});
