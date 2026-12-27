/* اختبارات إشارات اليومي: التجميع والتصريف، نزل لوحده، المدى المتوقع، الكوبونات، إعلانات المساهمين */

import { suite, test, assert, equal, close } from './harness.mjs';
import { withDividends } from '../www/js/coupons.js';
import { analyzeLiquidity } from '../www/js/liquidity.js';
import { analyzeMoneyFlow } from '../www/js/moneyflow.js';
import { accumAt, accumParts, accumSeries, marketReturns, pctOf, zoneOf, CUTS, ACCUM_MIN_BARS } from '../www/js/accum.js';
import { soloDropAt, soloDropCheck, SOLO_RULE } from '../www/js/weather.js';
import { expectedRange, touchOdds, dailyVol, RANGE_N } from '../www/js/range.js';
import { classifyInsider, isAbout, parseInsiders, mergeInsiders, insidersFor } from '../www/js/insiders.js';

const DAY = 86400;
const T0 = Date.UTC(2025, 0, 1) / 1000;
/** عشوائي ثابت حتى لا تتغيّر النتيجة بين تشغيل وآخر */
function rng(seed) {
  let z = seed;
  return () => (z = (z * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}
function walk(n, { seed = 7, vol = 0.02, volume = () => 1e6, drift = 0 } = {}) {
  const r = rng(seed);
  const out = [];
  let c = 10;
  for (let i = 0; i < n; i++) {
    const p = c;
    c = p * Math.exp((r() + r() - 1) * vol * 2 + drift);
    out.push({ time: T0 + i * DAY, open: p, high: Math.max(p, c) * 1.004, low: Math.min(p, c) * 0.996, close: c, volume: volume(c > p, i, r()) });
  }
  return out;
}
const flatIndex = (n, step = () => 0) => {
  let c = 1000;
  return Array.from({ length: n }, (_, i) => ({ time: T0 + i * DAY, close: (c *= 1 + (i ? step(i) : 0)) }));
};

suite('الشموع المعدّلة بالكوبونات', () => {
  const bars = Array.from({ length: 10 }, (_, i) => ({ time: T0 + i * DAY, open: 10, high: 10, low: 10, close: i < 6 ? 10 : 9, volume: 1 }));
  const d = Math.floor(T0 / DAY);
  test('نزول يوم الكوبون يختفي وآخر سعر لا يتغيّر', () => {
    const b = withDividends(bars, [[d + 6, 1]]);
    close(b[5].close, 9, 1e-9);
    equal(b[9].close, 9);
    close(b[6].close / b[5].close, 1, 1e-9);
    equal(bars[5].close, 10);
  });
  test('كوبون من الأخبار لم يصل للمزوّد، بلا خصم مرتين', () => {
    const lastDay = new Date((d + 5) * 864e5).toISOString().slice(0, 10);
    close(withDividends(bars, [], { lastDay, amount: 1 })[5].close, 9, 1e-9);
    close(withDividends(bars, [[d + 6, 1]], { lastDay, amount: 1 })[5].close, 9, 1e-9);
  });
  test('قيمة أكبر من 60٪ من السعر تُهمل، والقديم قبل أول شمعة كذلك', () => {
    equal(withDividends(bars, [[d + 6, 8]]), bars);
    equal(withDividends(bars, [[d - 50, 1]]), bars);
    equal(withDividends(bars, undefined), bars);
  });
});

suite('التجميع والتصريف', () => {
  const N = 320;
  const idx = marketReturns(flatIndex(N, (i) => (i % 3 === 0 ? -0.008 : 0.005)));
  test('جداول الحدود مرتّبة وكاملة', () => {
    for (const [k, c] of Object.entries(CUTS)) {
      equal(c.length, 21, k);
      for (let i = 1; i < c.length; i++) assert(c[i] >= c[i - 1], `${k} غير مرتّب عند ${i}`);
    }
  });
  test('الترتيب المئوي: الطرفان والوسط', () => {
    equal(pctOf(-9, CUTS.updn), 0);
    equal(pctOf(9, CUTS.updn), 100);
    close(pctOf(CUTS.updn[10], CUTS.updn), 50, 0.01);
    equal(pctOf(null, CUTS.updn), null);
  });
  test('الحالات الأربع', () => {
    equal(zoneOf(80, 30), 'accum');
    equal(zoneOf(80, 90), 'crowded');
    equal(zoneOf(20, 90), 'dist');
    equal(zoneOf(20, 30), 'none');
    equal(zoneOf(50, 90), 'none');
    equal(zoneOf(null, 50), null);
  });
  test('حجم الصعود أكبر = ضغط شراء أعلى من حجم النزول أكبر', () => {
    const buy = walk(N, { volume: (up) => (up ? 3e6 : 1e6) });
    const sell = walk(N, { volume: (up) => (up ? 1e6 : 3e6) });
    const a = accumAt(buy, N - 1, idx);
    const b = accumAt(sell, N - 1, idx);
    assert(a.flow > b.flow + 40, `${a.flow} مقابل ${b.flow}`);
    assert(a.parts.updn > 0 && b.parts.updn < 0);
  });
  test('حجم متزايد = دوشة عالية', () => {
    const loud = accumAt(walk(N, { volume: (_, i) => (i > N - 21 ? 6e6 : 1e6) }), N - 1, idx);
    const quiet = accumAt(walk(N, { volume: (_, i) => (i > N - 21 ? 3e5 : 1e6) }), N - 1, idx);
    assert(loud.crowd > 90 && quiet.crowd < 10, `${loud.crowd} / ${quiet.crowd}`);
  });
  test('لا نظر للمستقبل: قراءة الجلسة لا تتغيّر بما بعدها', () => {
    const b = walk(N, { volume: (up, _, r) => 1e6 * (1 + r) });
    const i = 250;
    const cut = accumAt(b.slice(0, i + 1), i, idx);
    const full = accumSeries(b, idx, 1000).find((r) => r.index === i);
    close(cut.flow, full.flow, 1e-9);
    close(cut.crowd, full.crowd, 1e-9);
  });
  test('لوحتا السيولة والتدفّق وصف فقط: لا تجميع ولا تصريف خارج الكاشف', () => {
    for (const volume of [(up) => (up ? 3e6 : 1e6), (up) => (up ? 1e6 : 3e6), () => 1e6]) {
      const b = walk(N, { volume });
      for (let i = 60; i < N; i += 7) {
        const w = b.slice(0, i + 1);
        const text = JSON.stringify([analyzeLiquidity(w, { symbol: 'X.CA' }).volumeRead.verdict, analyzeMoneyFlow(w).verdict, analyzeMoneyFlow(w).divergence]);
        assert(!/تجميع|تصريف|توزيع/.test(text), text);
      }
    }
  });
  test('بلا قراءة: تاريخ قصير، تداول ضعيف، قفزة غير معدّلة', () => {
    equal(accumParts(walk(N), ACCUM_MIN_BARS - 1, idx), null);
    equal(accumAt(walk(N, { volume: () => 1000 }), N - 1, idx), null);
    const j = walk(N);
    for (let i = 280; i < N; i++) for (const k of ['open', 'high', 'low', 'close']) j[i][k] /= 2;
    equal(accumAt(j, N - 1, idx), null);
  });
  test('بلا بيانات سوق تبقى القراءة بالعلامات الثلاث الأخرى', () => {
    const r = accumAt(walk(N), N - 1, null);
    equal(r.parts.hold, null);
    assert(r.flow >= 0 && r.flow <= 100);
  });
});

suite('نزل لوحده', () => {
  const N = 200;
  const base = () => Array.from({ length: N }, (_, i) => ({ time: T0 + i * DAY, open: 10, high: 10.1, low: 9.9, close: 10, volume: 1e6 }));
  const fall = (from, to, end = N) => {
    const b = base();
    for (let i = from; i < end; i++) b[i].close = Math.max(to, 10 - ((10 - to) * (i - from + 1)) / 5);
    return b;
  };
  const flat = marketReturns(flatIndex(N));
  test('هبوط 12٪ والسوق ثابت', () => {
    const c = soloDropCheck(fall(N - 5, 8.8), flat);
    assert(c && c.alone);
    close(c.drop, -12, 0.01);
    equal(c.back, 0);
  });
  test('السوق نزل معه: لا تحذير', () => {
    const mkt = marketReturns(flatIndex(N, (i) => (i >= N - 5 ? -0.02 : 0)));
    equal(soloDropCheck(fall(N - 5, 8.8), mkt), null);
    equal(soloDropAt(fall(N - 5, 8.8), N - 1, mkt).alone, false);
  });
  test('يوم تعديل رأس مال أو نزول يوم واحد 20٪ ليس بيعًا', () => {
    const b = fall(N - 5, 8.8);
    equal(soloDropCheck(b, flat, new Set([Math.floor(b[N - 2].time / DAY)])), null);
    const t = base();
    t[N - 1].close = 7.9;
    equal(soloDropCheck(t, flat), null);
  });
  test('يختفي بعد جلسات، أو إن استعاد السهم نصف ما خسره', () => {
    assert(soloDropCheck(fall(N - 5 - SOLO_RULE.keep, 8.8), flat));
    equal(soloDropCheck(fall(N - 25, 8.8), flat), null);
    const b = fall(N - 7, 8.8);
    b[N - 1].close = 9.6;
    equal(soloDropCheck(b, flat), null);
  });
  test('بلا بيانات سوق لا حكم', () => equal(soloDropCheck(fall(N - 5, 8.8), null), null));
});

suite('المدى المتوقع', () => {
  test('سهم أكثر تذبذبًا = مدى أوسع، والسعر بداخله', () => {
    const a = expectedRange(walk(300, { vol: 0.01 }));
    const b = expectedRange(walk(300, { vol: 0.03 }));
    assert(b.hi / b.lo > a.hi / a.lo);
    assert(a.lo < a.close && a.close < a.hi);
    equal(a.path.length, RANGE_N + 1);
    close(a.path[0].lo, a.close, 1e-9);
    for (let j = 1; j < a.path.length; j++) assert(a.path[j].hi > a.path[j - 1].hi && a.path[j].lo < a.path[j - 1].lo);
  });
  test('قفزة تعديل رأس المال لا توسّع المدى', () => {
    const b = walk(300);
    const v = dailyVol(b)[299];
    for (let i = 290; i < 300; i++) for (const k of ['open', 'high', 'low', 'close']) b[i][k] /= 3;
    assert(dailyVol(b)[299] <= v * 1.05);
  });
  test('احتمال اللمس ينقص كلما بَعُد المستوى', () => {
    const r = expectedRange(walk(300));
    equal(touchOdds(r, r.close * 1.01), null);
    const near = touchOdds(r, r.close * Math.exp(-0.5 * r.week));
    const far = touchOdds(r, r.close * Math.exp(-2 * r.week));
    close(near, 63, 0.01);
    close(far, 21, 0.01);
    equal(touchOdds(r, r.close * Math.exp(-9 * r.week)), 10);
  });
  test('تاريخ قصير = لا مدى', () => equal(expectedRange(walk(60)), null));
});

suite('إعلانات المساهمين وأسهم الخزينة', () => {
  test('تصنيف العناوين', () => {
    const is = (t, k) => equal(classifyInsider(t), k, t);
    is('مساهم يرفع حصته في القاهرة للزيوت والصابون إلى 4.96%', 'buy');
    is('مساهم يخفض حصته في رأسمال "هيبكو" إلى 48.025%', 'sell');
    is('شركة تتخارج من كامل حصتها في بنك البركة مصر بقيمة 623.3 مليون جنيه', 'sell');
    is('مدينة مصر للإسكان تشتري مليون سهم خزينة', 'tbuy');
    is('إيديتا تقرر شراء 30 مليون سهم خزينة لدعم السهم في السوق', 'tplan');
    is('العربية لإدارة الأصول تبيع 2 مليون سهم خزينة', 'tsell');
    is('راية لمراكز الاتصالات تقرر زيادة رأس المال وإعدام أسهم خزينة', null);
    is('3 شركات مصرية تشتري 5.85 مليون سهم خزينة', null);
    is('القابضة للنقل ترفض بيع حصتها في أسهم الإسكندرية لتداول الحاويات', null);
    is('أرباح دومتي ترتفع 20% خلال 9 أشهر', null);
  });
  test('المقصود هو الشركة المبيعة لا البائع', () => {
    const t = 'جدوى للتنمية الصناعية تخفض حصتها في رأسمال يونيباك إلى 13.87%';
    equal(isAbout('sell', t, ['جدوى للتنمية الصناعية']), false);
    equal(parseInsiders([{ id: 1, date: '2026-09-13T10:00:00Z', headline: t }], 'UNIP.CA', 'العالمية للورق ومواد التعبئة').length, 1);
  });
  test('شركة تشتري أسهمها بلا كلمة خزينة، والتاريخ رقمًا أو نصًا', () => {
    const l = parseInsiders([{ id: 5, date: Date.UTC(2026, 8, 23, 9), headline: 'مدينة مصر للإسكان تشتري 36.5 مليون سهم' }], 'MASR.CA', 'مدينة مصر للإسكان والتعمير');
    equal(l[0].k, 'tbuy');
    equal(l[0].d, '2026-09-23');
  });
  test('الدمج بلا تكرار، ويحذف الأقدم من سنة', () => {
    const a = { id: 1, d: '2026-12-01', k: 'buy', t: 'س' };
    const m = mergeInsiders([a, { id: 2, d: '2025-01-01', k: 'buy', t: 'ص' }], [a, { id: 3, d: '2026-12-20', k: 'sell', t: 'ع' }], '2026-12-27');
    equal(m.map((r) => r.id).join(), '3,1');
    equal(insidersFor({ items: { 'X.CA': m } }, 'x.ca', { days: 10, now: new Date('2026-12-27') }).length, 1);
    equal(insidersFor(null, 'X.CA').length, 0);
  });
});
