/* اختبارات شموع داخل اليوم للأسهم المصرية (tvchart.js) — بلا شبكة: WebSocket مزيّف */

import { suite, test, testAsync, assert, equal, close } from './harness.mjs';
import {
  tvSymbol,
  frame,
  parseMessage,
  barsFromSeries,
  fetchTvBars,
  intradayData,
  TV_RES,
  TV_DAILY_RES,
  fetchTvDaily,
  dailyData,
  needsVolumeCheck,
  repairVolumes,
  hasSuspectGap,
  undoFalseAdjustments,
  groupDays,
} from '../www/js/tvchart.js';
import { MARKETS, describe, recommendable, isChartOnly } from '../www/js/symbols.js';

const T = 1796716800; // 8 ديسمبر 2026 08:00 UTC = 10:00 القاهرة

suite('شموع داخل اليوم — البروتوكول', () => {
  test('الرمز بصيغة المصدر', () => {
    equal(tvSymbol('aalr.ca'), 'EGX:AALR');
    equal(tvSymbol('COMI.CA'), 'EGX:COMI');
  });
  test('الطول المعلن يطابق النص', () => {
    const f = frame('set_auth_token', ['x']);
    const body = f.replace(/^~m~\d+~m~/, '');
    equal(+f.match(/^~m~(\d+)~m~/)[1], body.length);
  });
  test('رسالة بعدة أجزاء ونبض، وفاصل داخل نصّ JSON لا يربك الفكّ', () => {
    const a = frame('du', ['cs', { s1: { s: [] } }]);
    const tricky = JSON.stringify({ m: 'note', p: ['~m~5~m~hello'] });
    const raw = a + `~m~${tricky.length}~m~${tricky}` + '~m~4~m~~h~7';
    const { payloads, beats } = parseMessage(raw);
    equal(payloads.length, 2);
    equal(payloads[1].p[0], '~m~5~m~hello');
    equal(beats.join(','), '~h~7');
  });
  test('الشموع مرتّبة بلا تكرار، والفاسد مُسقَط', () => {
    const bars = barsFromSeries([
      { v: [T + 3600, 11, 12, 10, 11.5, 200] },
      { v: [T, 10, 11, 9.5, 10.5, 100] },
      { v: [T + 3600, 11, 12.5, 10, 12, 300] }, // تحديث للشمعة نفسها: الأحدث يغلب
      { v: [T + 7200, 12, 13, 11, 0, 10] }, // إغلاق صفري
      { v: [T + 9000, 12] }, // ناقصة
    ]);
    equal(bars.length, 2);
    equal(bars[0].time, T);
    equal(bars[1].close, 12);
  });
  test('الحجم المعدَّل بكسور يُقرَّب لأسهم كاملة', () => {
    equal(barsFromSeries([{ v: [T, 10, 11, 9, 10, 1137608.28342234] }])[0].volume, 1137608);
  });
  test('الفريمات المدعومة', () => {
    equal(TV_RES['1h'], '60');
    equal(TV_RES['4h'], '240');
    equal(TV_RES['1d'], undefined);
  });
});

/* WebSocket مزيّف يردّ كما يردّ المصدر */
function fakeWs(script) {
  return class {
    constructor(url, opts) {
      this.url = url;
      this.opts = opts;
      this.sent = [];
      fakeWs.last = this;
      setTimeout(() => this.onopen?.(), 0);
    }
    send(m) {
      this.sent.push(m);
      if (/create_series/.test(m)) setTimeout(() => script(this), 0);
    }
    close() {
      this.closed = true;
    }
  };
}

await suite('شموع داخل اليوم — الجلب', async () => {
  await testAsync('يرسل الرمز والدقّة ويعيد الشموع ويردّ النبض', async () => {
    const Ws = fakeWs((ws) => {
      ws.onmessage({ data: frame('symbol_resolved', ['cs', 'sym_1', { description: 'Land Reclamation', timezone: 'Africa/Cairo', delay: 900 }]) });
      ws.onmessage({ data: '~m~4~m~~h~3' });
      ws.onmessage({ data: frame('timescale_update', ['cs', { s1: { s: [{ v: [T, 10, 11, 9, 10.5, 5] }, { v: [T + 3600, 10.5, 11, 10, 10.8, 7] }] } }]) });
      ws.onmessage({ data: frame('series_completed', ['cs', 's1']) });
    });
    const r = await fetchTvBars('AALR.CA', '1h', { WebSocketImpl: Ws, n: 50 });
    equal(r.bars.length, 2);
    equal(r.info.delaySeconds, 900);
    const w = fakeWs.last;
    assert(w.sent.some((m) => m.includes('EGX:AALR')), 'الرمز');
    assert(w.sent.some((m) => m.includes('"create_series"') && m.includes('"60",50')), 'الدقّة والعدد');
    assert(w.sent.includes('~m~4~m~~h~3'), 'ردّ النبض');
    equal(w.opts?.headers?.Origin, 'https://www.tradingview.com');
    assert(w.closed, 'أُغلق الاتصال');
  });
  await testAsync('رمز مرفوض = خطأ لا شموع فارغة', async () => {
    const Ws = fakeWs((ws) => ws.onmessage({ data: frame('symbol_error', ['cs', 'sym_1', 'invalid symbol']) }));
    let err = null;
    try {
      await fetchTvBars('XXXX.CA', '1h', { WebSocketImpl: Ws });
    } catch (e) {
      err = e;
    }
    assert(err && /رفض المصدر/.test(err.message), 'رسالة الخطأ');
  });
  await testAsync('فريم غير مدعوم يُرفض قبل الاتصال', async () => {
    let err = null;
    try {
      await fetchTvBars('AALR.CA', '1d', { WebSocketImpl: fakeWs(() => {}) });
    } catch (e) {
      err = e;
    }
    assert(err, 'خطأ');
  });
  await testAsync('مهلة بلا رد', async () => {
    let err = null;
    try {
      await fetchTvBars('AALR.CA', '1h', { WebSocketImpl: fakeWs(() => {}), timeoutMs: 30 });
    } catch (e) {
      err = e;
    }
    assert(err && /مهلة/.test(err.message), 'المهلة');
  });
});

suite('شموع داخل اليوم — الوصف', () => {
  const bars = [
    { time: T, open: 220, high: 226, low: 219, close: 224, volume: 10 },
    { time: T + 3600, open: 224, high: 227, low: 222, close: 222.91, volume: 5 },
  ];
  test('السعر من آخر شمعة والتغيّر مقابل إغلاق الأمس نفسه', () => {
    // اليومي: 220 بتغيّر +10٪ ⇒ إغلاق الأمس 200
    const d = intradayData('AALR.CA', '1h', { bars, info: {} }, { name: 'العامة', currency: 'EGP', price: 220, changePercent: 10 });
    equal(d.meta.price, 222.91);
    close(d.meta.changePercent, 11.455, 1e-6);
    equal(d.meta.name, 'العامة');
    equal(d.meta.resolutionNote, null);
    equal(d.meta.actualIntervalSeconds, 3600);
    equal(d.timeframe, '1h');
  });
  test('بلا وصف يومي: الاسم من المصدر والعملة جنيه', () => {
    const d = intradayData('AALR.CA', '4h', { bars, info: { description: 'Land' } });
    equal(d.meta.name, 'Land');
    equal(d.meta.currency, 'EGP');
    equal(d.meta.changePercent, null);
  });
});

/* الاحتياطي اليومي: لأسهم لا يعطيها المزوّد الأساسي سلسلة يومية (بنيان، فالمور) */
await suite('الشموع اليومية الاحتياطية', async () => {
  const D = 86400;
  const daily = [
    { time: T - D, open: 3.9, high: 4.1, low: 3.85, close: 3.95, volume: 1000 },
    { time: T, open: 3.95, high: 4.05, low: 3.9, close: 4, volume: 2000 },
  ];
  test('دقّات منفصلة عن دقّات داخل اليوم', () => {
    equal(TV_DAILY_RES['1d'], 'D');
    equal(TV_DAILY_RES['1wk'], 'W');
    equal(TV_DAILY_RES['1mo'], 'M');
    equal(TV_DAILY_RES['1h'], undefined);
    equal(TV_RES['1d'], undefined); // لا يُوجَّه اليومي لمسار داخل اليوم
  });
  await testAsync('يطلب الدقّة اليومية بتاريخ طويل', async () => {
    const Ws = fakeWs((ws) => {
      ws.onmessage({ data: frame('symbol_resolved', ['cs', 'sym_1', { description: 'Bonyan', timezone: 'Africa/Cairo', delay: 900 }]) });
      ws.onmessage({ data: frame('timescale_update', ['cs', { s1: { s: daily.map((b) => ({ v: [b.time, b.open, b.high, b.low, b.close, b.volume] })) } }]) });
      ws.onmessage({ data: frame('series_completed', ['cs', 's1']) });
    });
    const r = await fetchTvDaily('BONY.CA', '1d', { WebSocketImpl: Ws });
    equal(r.bars.length, 2);
    const w = fakeWs.last;
    assert(w.sent.some((m) => m.includes('EGX:BONY')), 'الرمز');
    assert(w.sent.some((m) => m.includes('"create_series"') && m.includes('"D",3000')), 'الدقّة والعدد');
  });
  await testAsync('فريم داخل اليوم يُرفض في المسار اليومي', async () => {
    let err = null;
    try {
      await fetchTvDaily('BONY.CA', '1h', { WebSocketImpl: fakeWs(() => {}) });
    } catch (e) {
      err = e;
    }
    assert(err, 'خطأ');
  });
  test('الوصف: السعر والتغيّر من آخر شمعتين، والمصدر مذكور', () => {
    const d = dailyData('BONY.CA', '1d', { bars: daily, info: { description: 'Bonyan', delaySeconds: 900 } });
    equal(d.meta.price, 4);
    equal(d.meta.previousClose, 3.95);
    close(d.meta.changePercent, ((4 - 3.95) / 3.95) * 100, 1e-9);
    equal(d.meta.currency, 'EGP');
    equal(d.meta.dailyFrom, 'TradingView');
    equal(d.meta.quoteStale, false);
    equal(d.timeframe, '1d');
    equal(d.bars.length, 2);
  });
  test('العملة من المصدر — خط الدولار لا يُعرض بالجنيه', () => {
    equal(dailyData('VLMR.CA', '1d', { bars: daily, info: { currency: 'USD' } }).meta.currency, 'USD');
    equal(dailyData('BONY.CA', '1d', { bars: daily, info: {} }).meta.currency, 'EGP');
    equal(intradayData('VLMR.CA', '1h', { bars: daily, info: { currency: 'USD' } }).meta.currency, 'USD');
  });
  test('بنيان وفالمور (خط الجنيه) في قائمة الأسهم', () => {
    const all = MARKETS.flatMap((m) => m.items.map((i) => i.symbol));
    assert(all.includes('BONY.CA') && all.includes('VLMRA.CA'), 'موجودان');
    assert(!all.includes('VLMR.CA'), 'لا خط الدولار');
    equal(new Set(all).size, all.length); // بلا تكرار
    equal(describe('bony.ca').ar, 'بنيان للتنمية والتجارة');
  });
});

suite('أحجام مليارية يسقط المزوّد الأساسي جزءًا منها', () => {
  const day = 86400;
  const ref = Array.from({ length: 40 }, (_, i) => ({ time: T + i * day, volume: 4e8 + i * 1e6 }));
  ref[30].volume = 1566647367;
  ref[35].volume = 2309069469;
  const copy = (k = 1) => ref.map((b) => ({ ...b, volume: Math.round(b.volume * k) }));

  test('الجلسة الناقصة تُصحَّح والسليمة لا تُمسّ', () => {
    const bars = copy();
    bars[30].volume -= 2 ** 30;
    bars[35].volume = 2717;
    equal(repairVolumes(bars, ref), 2);
    equal(bars[30].volume, 1566647367);
    equal(bars[35].volume, 2309069469);
    equal(bars[10].volume, ref[10].volume);
  });
  test('نسبة تعديل ثابتة بين المصدرين ليست خطأً، والتصحيح يحترمها', () => {
    const bars = copy(0.8);
    equal(repairVolumes(bars, ref), 0);
    bars[30].volume = 5;
    equal(repairVolumes(bars, ref), 1);
    close(bars[30].volume, 1566647367 * 0.8, 1e4);
  });
  test('يوم غائب عن المزوّد الأساسي لا يُضاف إلى الجلسة السابقة', () => {
    const bars = copy();
    bars.splice(20, 1);
    equal(repairVolumes(bars, ref), 0);
    equal(bars[19].volume, ref[19].volume);
  });
  test('الأسبوعي يُقارن بمجموع أيامه', () => {
    const weeks = [];
    for (let i = 0; i < 40; i += 5) weeks.push({ time: ref[i].time, volume: ref.slice(i, i + 5).reduce((s, b) => s + b.volume, 0) });
    const right = weeks[7].volume;
    weeks[7].volume = 492908260;
    equal(repairVolumes(weeks, ref), 1);
    equal(weeks[7].volume, right);
  });
  test('يُسأل المصدر الثاني عن أصحاب الأحجام الضخمة وحدهم', () => {
    assert(needsVolumeCheck(ref));
    assert(!needsVolumeCheck([{ volume: 5e6 }]));
    assert(!needsVolumeCheck([]));
  });
});

/* هيبكو، سبتمبر 2026: المصدر عدّل كل ما قبل 27 سبتمبر على اكتتاب أجّلته الرقابة المالية،
 * وأعطى جلسة 21 سبتمبر بمقياس غير مقياس جاراتها. الأرقام من المصدر نفسه. */
await suite('تعديل السعر على حدث لم يقع', async () => {
  const day = 86400;
  const S = 1789887600; // الأحد 20 سبتمبر 2026 10:00 القاهرة
  const row = (d, open, high, low, close, volume) => ({ time: S + d * day, open, high, low, close, volume });
  const adjusted = () => [
    row(0, 10.78804757, 10.98393949, 10.36827918, 10.4242483, 3598360),
    row(1, 7.29295033, 7.29295033, 6.8034906, 6.95522288, 6431611),
    row(2, 9.94151466, 10.48721356, 8.9480628, 8.9480628, 4728452),
    row(3, 8.948063, 8.948063, 8.059553, 8.059553, 181076),
    row(4, 8.05955305, 8.05955305, 7.25499697, 7.25499697, 168696),
    row(7, 10.37, 11.35, 9.34, 9.34, 15168867),
    row(8, 9.34, 9.34, 8.41, 8.46, 8869236),
  ];
  const raw = () => [
    row(0, 15.42, 15.7, 14.82, 14.9, 2517463),
    row(1, 10.424249, 10.424249, 9.724635, 9.941515, 4499645),
    row(2, 14.21, 14.99, 12.79, 12.79, 3308091),
    row(3, 12.79, 12.79, 11.52, 11.52, 126683),
    row(4, 11.52, 11.52, 10.37, 10.37, 118022),
    row(7, 10.37, 11.35, 9.34, 9.34, 15168867),
    row(8, 9.34, 9.34, 8.41, 8.46, 8869236),
  ];
  const wire = (bars) => ({ s1: { s: bars.map((b) => ({ v: [b.time, b.open, b.high, b.low, b.close, b.volume] })) } });
  const source = (ws) => {
    const none = ws.sent.some((m) => m.includes('adjustment\\":\\"none'));
    ws.onmessage({ data: frame('symbol_resolved', ['cs', 'sym_1', {}]) });
    ws.onmessage({ data: frame('timescale_update', ['cs', wire(none ? raw() : adjusted())]) });
    ws.onmessage({ data: frame('series_completed', ['cs', 's1']) });
  };

  test('يعود السعر الأصلي والحجم الأصلي، وجلسة المقياس الشاذ تلحق بجاراتها', () => {
    const bars = adjusted();
    const undone = undoFalseAdjustments(bars, raw());
    equal(undone.map((u) => u.date).join(), '2026-09-27,2026-09-21');
    raw().forEach((r, i) => {
      if (i === 1) return;
      close(bars[i].close, r.close, 1e-4, `إغلاق ${i}`);
      close(bars[i].volume, r.volume, 1, `حجم ${i}`);
    });
    close(bars[1].open, 14.9, 1e-3, 'افتتاحها = إغلاق ما قبلها');
    close(bars[1].close, 14.21, 1e-3, 'إغلاقها = افتتاح ما بعدها');
    assert(!hasSuspectGap(bars), 'لا قفزة باقية');
  });
  test('تجزئة حقيقية لا تُمسّ: السعر الأصلي قفز معها', () => {
    // سهم مجاني لكل سهم: الأصلي نزل للنصف، والمصدر لم يعدّل ما قبله
    const bars = [row(0, 20, 20.2, 19.8, 20, 10), row(1, 10, 10.1, 9.9, 10, 20), row(2, 10, 10.2, 9.9, 10.1, 20)];
    assert(hasSuspectGap(bars));
    const before = JSON.stringify(bars);
    equal(undoFalseAdjustments(bars, JSON.parse(before)).length, 0);
    equal(JSON.stringify(bars), before);
  });
  test('حركة بالحد اليومي ليست مشبوهة', () => {
    assert(!hasSuspectGap([row(0, 10, 10, 10, 10, 1), row(1, 12, 12, 12, 12, 1), row(2, 9.6, 9.6, 9.6, 9.6, 1)]));
    assert(!hasSuspectGap([]));
  });
  await testAsync('الجلب يسأل عن السعر الأصلي عند القفزة ويصحّح', async () => {
    const { bars, info } = await fetchTvDaily('HBCO.CA', '1d', { WebSocketImpl: fakeWs(source) });
    close(bars[4].close, 10.37, 1e-4);
    equal(info.undoneAdjustments.length, 2);
    equal(dailyData('HBCO.CA', '1d', { bars, info }).meta.undoneAdjustments.length, 2);
  });
  await testAsync('بلا قفزة: طلب واحد لا اثنان', async () => {
    let requests = 0;
    await fetchTvDaily('BONY.CA', '1d', {
      WebSocketImpl: fakeWs((ws) => {
        requests++;
        ws.onmessage({ data: frame('timescale_update', ['cs', wire(raw().slice(2))]) });
        ws.onmessage({ data: frame('series_completed', ['cs', 's1']) });
      }),
    });
    equal(requests, 1);
  });
  await testAsync('الأسبوع الذي وقع الخطأ في وسطه يُبنى من أيامه المصحّحة', async () => {
    const { bars } = await fetchTvDaily('HBCO.CA', '1wk', { WebSocketImpl: fakeWs(source) });
    equal(bars.length, 2);
    close(bars[0].open, 15.42, 1e-3);
    close(bars[0].low, 10.37, 1e-3); // لا 9.72 كما في السعر الأصلي للمصدر
    close(bars[0].close, 10.37, 1e-3);
    equal(bars[1].open, 10.37);
  });
  test('الشهر يبدأ بأول جلسة فيه', () => {
    const m = groupDays([row(9, 8, 9, 7, 8.5, 1), row(10, 8.5, 9.5, 8, 9, 2), row(11, 9, 10, 8, 9.5, 3)], '1mo');
    equal(m.length, 2); // 29 و30 سبتمبر، ثم 1 أكتوبر
    equal(m[0].close, 9);
    equal(m[0].volume, 3);
  });
  test('هيبكو في القائمة للعرض فقط، بلا ترشيح', () => {
    assert(describe('HBCO.CA') && isChartOnly('HBCO.CA'));
    assert(!recommendable('HBCO.CA') && recommendable('BONY.CA'));
  });
});
