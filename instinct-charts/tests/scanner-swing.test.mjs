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

import { pickSwingOpportunities } from '../www/js/scanner.js';

const mk = (o) => ({
  symbol: 'S', name: 'اختبار', currency: 'EGP', direction: 'long', price: 100, entryLow: 94, entryHigh: 96, targetLow: 108, targetHigh: 112,
  stop: 90, rr: 2.2, inside: false, sessions: 1.5, adtv: 20e6, aboveTrend: true, isClean: true, quality: 70,
  swing: { fit: true, level: 'yes', label: 'تنفع سوينج', hold: { label: 'أسبوع' } }, ...o,
});

suite('أفضل فرص السوينج القريبة', () => {
  test('تستبعد: غير الشراء، وما لا ينفع سوينج، والبعيد، وضعيف السيولة', () => {
    const rows = [
      mk({ symbol: 'OK' }),
      mk({ symbol: 'SELL', direction: 'short' }),
      mk({ symbol: 'NOFIT', swing: { fit: false, level: 'no' } }),
      mk({ symbol: 'FAR', sessions: 7 }),
      mk({ symbol: 'ILLIQ', adtv: 1e6 }),
    ];
    equal(pickSwingOpportunities(rows).map((x) => x.row.symbol).join(), 'OK', 'الباقي');
  });
  test('«النظيفة» تتقدّم على غيرها مهما كان القرب والحكم', () => {
    const rows = [
      mk({ symbol: 'PLAIN', isClean: false, rr: 1.0, inside: true, sessions: 0, quality: 100 }),
      mk({ symbol: 'CLEAN', sessions: 3.5, swing: { fit: true, level: 'caution', label: 'بحذر', hold: { label: 'أسبوعان' } } }),
    ];
    const r = pickSwingOpportunities(rows);
    equal(r[0].row.symbol, 'CLEAN', 'الأولى');
    equal(r[0].tier, 'clean', 'فئة');
    equal(r[1].tier, 'plain', 'فئة الثانية');
  });
  test('الحدّ الأقصى عشرة، والترتيب يبدأ من 1', () => {
    const rows = Array.from({ length: 14 }, (_, i) => mk({ symbol: 'S' + i, quality: i }));
    const r = pickSwingOpportunities(rows);
    equal(r.length, 10, 'عشرة');
    equal(r[0].rank, 1, 'أول');
    equal(r[9].rank, 10, 'عاشر');
    assert(r.every((x, i) => i === 0 || r[i - 1].score >= x.score), 'مرتّبة تنازليًا');
  });
  test('لا تُملأ القائمة بفرص لا تستوفي الشروط', () => {
    equal(pickSwingOpportunities([mk({}), mk({ swing: { fit: false, level: 'caution' } })]).length, 1, 'واحدة فقط');
    equal(pickSwingOpportunities([]).length, 0, 'فارغة');
  });
  test('السعر داخل المنطقة: أمر معلّق حول منتصفها، وخارجها: أمر عند أعلاها', () => {
    const a = pickSwingOpportunities([mk({ inside: true, price: 95, sessions: 0 })])[0];
    equal(a.action.kind, 'inside', 'داخل');
    close(a.action.price, 95, 0.01, 'منتصف 94–96');
    const b = pickSwingOpportunities([mk({})])[0];
    equal(b.action.kind, 'limit', 'معلّق');
    close(b.action.price, 96, 0.01, 'أعلى المنطقة');
  });
  test('المخاطرة والمكسب بالنسبة من نقطة الدخول', () => {
    const x = pickSwingOpportunities([mk({})])[0];
    close(x.riskPct, ((96 - 90) / 96) * 100, 1e-6, 'مخاطرة حتى الوقف');
    close(x.rewardPct, ((110 - 96) / 96) * 100, 1e-6, 'مكسب حتى منتصف الهدف');
  });
  test('المعادن (غير الجنيه) لا يُطبَّق عليها حدّ السيولة النقدي', () => {
    const m = mk({ symbol: 'GC=F', currency: 'USD', adtv: 5 });
    equal(pickSwingOpportunities([m]).length, 1, 'تبقى');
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
