/* اختبارات موجات السيولة: قمم ZigZag وسيولة ساقَي الصعود والنزول */

import { suite, test, assert, equal, close } from './harness.mjs';
import { liquidityWaves, zigzag, shortAmount } from '../www/js/waves.js';
import { turnoverSeries } from '../www/js/liquidity.js';

/** مسار سعري متعرّج: كل مقطع [إلى سعر، عدد الشموع، حجم الشمعة] */
function path(start, segs, volDefault = 100) {
  const bars = [];
  let p = start;
  let t = 1_700_000_000;
  const push = (price, vol) => {
    bars.push({ time: (t += 86400), open: price, high: price * 1.003, low: price * 0.997, close: price, volume: vol });
  };
  push(p, volDefault);
  for (const [to, n, vol] of segs) {
    for (let i = 1; i <= n; i++) push(p + ((to - p) * i) / n, vol);
    p = to;
  }
  return bars;
}

// صعود 10→20 بحجم 1000، نزول →12 بحجم 400، صعود →22 بحجم 800، نزول →14 بحجم 1600، صعود →21 بحجم 500
// يسبقها هبوط قصير حتى يكون للقمة الأولى قاعٌ مؤكَّد قبلها (أول شمعة لا تُعدّ قاعًا)
const SEGS = [
  [10, 8, 100],
  [20, 10, 1000],
  [12, 8, 400],
  [22, 10, 800],
  [14, 8, 1600],
  [21, 8, 500],
];

suite('ZigZag', () => {
  test('يُنتج قممًا وقيعانًا متناوبة بلا تكرار نوع متتالٍ', () => {
    const z = zigzag(path(14, SEGS), 0.1);
    for (let i = 1; i < z.length; i++) assert(z[i].type !== z[i - 1].type, 'نوعان متتاليان عند ' + i);
    assert(z.filter((p) => p.type === 'high').length >= 2, 'قمتان على الأقل');
  });
  test('حركة أصغر من الحدّ الأدنى لا تُحسب قمة', () => {
    // تذبذب 1٪ فوق مسار صاعد: لا يجب أن يصنع قممًا عند حدّ 5٪
    const bars = path(10, [[20, 30, 100]]);
    bars.forEach((b, i) => {
      const k = 1 + (i % 2 ? 0.01 : -0.01);
      b.close *= k; b.high = b.close * 1.003; b.low = b.close * 0.997; b.open = b.close;
    });
    const z = zigzag(bars, 0.05);
    assert(z.filter((p) => p.type === 'high').length <= 1, 'عدد القمم ' + z.filter((p) => p.type === 'high').length);
  });
});

suite('موجات السيولة', () => {
  const bars = path(14, SEGS);
  const R = liquidityWaves(bars, { symbol: 'TEST.CA' });

  test('تعمل وتجد القمم الأربع المتوقعة أو ثلاثًا منها على الأقل', () => {
    assert(R.ok, 'يجب أن تنجح: ' + R.reason);
    assert(R.waves.length >= 2, 'عدد الموجات ' + R.waves.length);
  });

  test('سيولة الصعود = مجموع قيمة التداول بين القاع والقمة (القاع نفسه مستثنى)', () => {
    const liq = turnoverSeries(bars);
    for (const w of R.waves) {
      let s = 0;
      for (let i = w.up.from + 1; i <= w.up.to; i++) s += liq[i];
      close(w.up.total, s, 1e-6 * s, 'مجموع الصعود');
      close(w.up.avg, s / w.up.bars, 1e-6 * s, 'متوسط الصعود');
    }
  });

  test('سيولة النزول تبدأ بعد القمة وتنتهي عند القاع التالي', () => {
    const liq = turnoverSeries(bars);
    const w = R.waves.find((x) => x.down && x.down.complete);
    assert(w, 'موجة بنزول مكتمل');
    let s = 0;
    for (let i = w.down.from + 1; i <= w.down.to; i++) s += liq[i];
    close(w.down.total, s, 1e-6 * s, 'مجموع النزول');
    equal(w.down.from, w.high.index, 'يبدأ من القمة');
  });

  test('نزول بحجم أقل من الصعود يُقرأ أضعف، وبحجم أكبر يُقرأ أقوى', () => {
    // القمة الأولى ≈ 20: صعود بحجم 1000 ثم نزول بحجم 400 (أسعار أقل أيضًا) → أضعف
    const first = R.waves[0];
    equal(first.read, 'weaker', 'الأولى');
    assert(first.ratio < 0.7, 'النسبة ' + first.ratio);
    // القمة الثانية ≈ 22: صعود بحجم 800 ثم نزول بحجم 1600 → أقوى
    const second = R.waves.find((w) => w.high.price > 21);
    assert(second, 'وُجدت قمة 22');
    equal(second.read, 'stronger', 'الثانية');
    assert(second.ratio > 1.3, 'النسبة ' + second.ratio);
  });

  test('النزول الجاري (لم يكتمل) يُعلَّم ولا يُعامَل كساق مكتملة', () => {
    const live = liquidityWaves(path(14, [[10, 10, 100], [20, 20, 1000], [16, 12, 300]]), { symbol: 'TEST.CA' });
    assert(live.ok, 'ok');
    const w = live.waves[live.waves.length - 1];
    assert(w.down && w.down.complete === false, 'النزول غير مكتمل');
  });

  test('آخر قمة بلا قاع بعدها: ساقها الهابطة تُحسب حتى آخر شمعة وتُعلَّم', () => {
    const b2 = path(14, [...SEGS, [16, 6, 300]]);
    const r2 = liquidityWaves(b2, { symbol: 'TEST.CA' });
    const w = r2.waves[r2.waves.length - 1];
    assert(w.down, 'للنزول بيانات');
    close(w.high.price, 21, 0.5, 'القمة الأخيرة');
    equal(w.down.to, b2.length - 1, 'ينتهي عند آخر شمعة');
    equal(w.down.complete, false, 'غير مكتمل');
  });

  test('بلا أحجام: يرفض بسبب واضح', () => {
    const nov = path(14, SEGS).map((b) => ({ ...b, volume: 0 }));
    const r = liquidityWaves(nov, { symbol: 'TEST.CA' });
    equal(r.ok, false, 'ok');
    assert(/أحجام/.test(r.reason), r.reason);
  });

  test('شموع قليلة: يرفض', () => {
    equal(liquidityWaves(path(10, [[11, 5, 100]]), {}).ok, false);
  });

  test('العقود الآجلة تُقاس بعدد العقود لا بالمبلغ', () => {
    const g = path(140, SEGS.map(([p, n, v]) => [p * 10, n, v]));
    const r = liquidityWaves(g, { symbol: 'GC=F' });
    equal(r.unit, 'contracts', 'الوحدة');
    // مجموع الأحجام الخام (لا مضروبًا في السعر)
    const w = r.waves[0];
    let vol = 0;
    for (let i = w.up.from + 1; i <= w.up.to; i++) vol += g[i].volume;
    close(w.up.total, vol, 1e-6, 'عدد العقود');
  });
});

suite('اختصار المبالغ', () => {
  test('M وB وK', () => {
    equal(shortAmount(45_000_000), '45.0M');
    equal(shortAmount(1_200_000_000), '1.2B');
    equal(shortAmount(850_000), '850K');
    equal(shortAmount(null), '—');
  });
});

suite('نقاط الساقين للرسم', () => {
  const R2 = liquidityWaves(path(14, SEGS), { symbol: 'TEST.CA' });
  test('كل ساق تحمل سعر بدايتها ونهايتها وفق حركتها', () => {
    for (const w of R2.waves) {
      close((w.up.toPrice / w.up.fromPrice - 1) * 100, w.up.movePct, 1e-6, 'الصعود');
      equal(w.up.toPrice, w.high.price, 'نهاية الصعود = القمة');
      if (w.down) {
        equal(w.down.fromPrice, w.high.price, 'بداية النزول = القمة');
        close((w.down.toPrice / w.down.fromPrice - 1) * 100, w.down.movePct, 1e-6, 'النزول');
      }
    }
  });
});

/* --- حالات كشفتها مراجعة البيانات الحقيقية --- */

const bar = (t, o, h, l, c, v = 1000) => ({ time: 1_700_000_000 + t * 86400, open: o, high: h, low: l, close: c, volume: v });

/** مسار هادئ يمهّد ثم يُلحق به شموع مخصّصة */
function withTail(tail) {
  const bars = [];
  for (let i = 0; i < 40; i++) bars.push(bar(i, 20, 20.1, 19.9, 20));
  tail.forEach((b, k) => bars.push(bar(40 + k, ...b)));
  return bars;
}

suite('مراجعة: قمم وقيعان حقيقية', () => {
  test('قمتان متساويتان في يومين متتاليين: تُلتقط القمة لا قمة جانبية أدنى', () => {
    // قمة الفراكتل القديمة كانت تُسقط الاثنتين (≥ لا >) فتختار 22 بدل 24
    const bars = withTail([
      [20, 21, 19.5, 21], [21, 22, 20.5, 22], [22, 22.2, 21, 21.5],
      [21.5, 24, 21.4, 23.8], [23.8, 24, 23, 23.2], // 24 مرتين
      [23.2, 23.3, 21, 21.2], [21.2, 21.3, 19.5, 19.6], [19.6, 19.8, 19, 19.2],
      [19.2, 19.5, 19, 19.3], [19.3, 21, 19.2, 20.9],
    ]);
    const r = liquidityWaves(bars, { symbol: 'TEST.CA', minMovePct: 0.05, atrMult: 0 });
    // 22.2 قمة صحيحة أيضًا (نزل بعدها 5.4٪ إلى 21)؛ المهم أن تُلتقط 24 ولا تحلّ محلها قمة أدنى
    const top = Math.max(...r.waves.map((x) => x.high.price));
    equal(top, 24, 'القمة الحقيقية');
    assert(!r.waves.some((x) => x.high.price > 22.2 && x.high.price < 24), 'لا قمة جانبية بين 22.2 و24');
  });

  test('شمعة ابتلاعية (قمة وقاع في الجلسة نفسها): النزول جلسة واحدة لا «لم يبدأ»', () => {
    // نسخة من النساجون 2 نوفمبر: افتتاح 25 قرب القمة 25.4 ثم قاع 22.2
    const bars = withTail([
      [20, 21, 19.9, 21], [21, 22.6, 20.8, 22.5], [22.5, 23, 22.4, 22.6],
      [22.6, 22.7, 22.62, 22.65], [22.65, 25.24, 22.64, 25], [25, 25.4, 22.2, 24.2],
      [24.2, 25, 24, 24.8], [24.8, 26.75, 24.7, 26.5], [26.5, 26.6, 24, 24.1], [24.1, 24.2, 23.6, 23.7],
    ]);
    const r = liquidityWaves(bars, { symbol: 'TEST.CA', minMovePct: 0.079, atrMult: 0 });
    const w = r.waves.find((x) => x.high.price === 25.4);
    assert(w, 'قمة 25.4 موجودة');
    assert(w.down, 'للنزول بيانات');
    equal(w.down.sameBar, true, 'في الجلسة نفسها');
    equal(w.down.bars, 1, 'جلسة واحدة');
    equal(w.down.toPrice, 22.2, 'إلى قاع الجلسة');
    const nxt = r.waves.find((x) => x.high.price === 26.75);
    assert(nxt, 'القمة التالية');
    equal(nxt.up.fromPrice, 22.2, 'الصعود التالي يبدأ من قاع الشمعة الابتلاعية');
  });

  test('شمعة ابتلاعية افتتحت قرب قاعها: القاع أولًا ثم القمة', () => {
    const bars = withTail([
      [20, 20.2, 18, 18.2], [18.2, 18.4, 17, 17.2], [17.2, 21, 16.5, 20.8], // تفتح 17.2 قرب القاع 16.5
      [20.8, 21.2, 20.5, 20.6], [20.6, 20.7, 18.5, 18.6], [18.6, 18.7, 18.4, 18.5],
    ]);
    const z = zigzag(bars, 0.08);
    const at = z.filter((p) => p.index === 42);
    assert(at.length >= 1, 'نقطة عند الشمعة الابتلاعية');
    const lowAt = z.find((p) => p.index === 42 && p.type === 'low');
    assert(lowAt && lowAt.price === 16.5, 'القاع 16.5 عند الشمعة');
    const hi = z.find((p) => p.type === 'high' && p.index > 42 - 1 && p.price >= 21);
    assert(hi && hi.price === 21.2, 'القمة بعدها 21.2 لا قمة الشمعة نفسها');
  });

  test('على مسار عشوائي طويل: كل قمة أعلى سعر بين قاعيها وكل قاع أدنى سعر بين قمتيه', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const bars = [];
    let p = 50;
    for (let i = 0; i < 1500; i++) {
      const o = p;
      const c = Math.max(1, o * (1 + (rnd() - 0.5) * 0.06));
      const h = Math.max(o, c) * (1 + rnd() * 0.02);
      const l = Math.min(o, c) * (1 - rnd() * 0.02);
      // قمم متساوية متكرّرة كما في البورصة المصرية
      bars.push(bar(i, o, rnd() < 0.15 && i ? Math.max(h, bars[i - 1].high) : h, l, c, 1000 + rnd() * 5000));
      p = c;
    }
    const z = zigzag(bars, 0.06);
    const hf = bars.map((b) => Math.abs(b.open - b.high) <= Math.abs(b.open - b.low));
    const pos = (pt) => pt.index * 2 + (hf[pt.index] ? (pt.type === 'high' ? 0 : 1) : (pt.type === 'low' ? 0 : 1));
    const tick = (q) => { const i = q >> 1; const t = hf[i] ? ((q & 1) ? 'low' : 'high') : ((q & 1) ? 'high' : 'low'); return [t, bars[i][t]]; };
    for (let k = 1; k + 1 < z.length; k++) {
      const a = pos(z[k - 1]), b = pos(z[k + 1]);
      for (let q = a; q <= b; q++) {
        const [t, v] = tick(q);
        if (z[k].type === 'high' && t === 'high') assert(v <= z[k].price + 1e-9, `قمة ${k} ليست الأعلى`);
        if (z[k].type === 'low' && t === 'low') assert(v >= z[k].price - 1e-9, `قاع ${k} ليس الأدنى`);
      }
    }
    for (let k = 1; k < z.length; k++) assert(z[k].type !== z[k - 1].type, 'تناوب');
  });

  test('لا ساق فارغة في وسط التاريخ (لم يبدأ النزول للقمة الأخيرة فقط)', () => {
    const r = liquidityWaves(path(14, SEGS), { symbol: 'TEST.CA' });
    r.waves.slice(0, -1).forEach((w) => assert(w.down && w.down.bars >= 1, 'قمة بلا نزول قبل الأخيرة'));
  });
});
