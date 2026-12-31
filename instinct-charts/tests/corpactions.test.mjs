/* أحداث رأس مال فاتت المزوّد الأساسي: كشفها من المصدر الثاني وتطبيقها */

import { suite, test, testAsync, assert, equal, close } from './harness.mjs';
import { findMissedEvents, applyEvents, correctSeries } from '../www/js/corpactions.js';

const T0 = Date.UTC(2026, 0, 4, 8) / 1000;
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);

/** سعر هادئ معدَّل كما يعطيه المصدر الثاني */
function series(n = 120, price = 10) {
  return Array.from({ length: n }, (_, i) => {
    const c = price * (1 + 0.02 * Math.sin(i / 5));
    return { time: T0 + i * 86400, open: c, high: c * 1.01, low: c * 0.99, close: c, volume: 1000 };
  });
}
const copy = (bars) => bars.map((b) => ({ ...b }));
/** يضرب ما قبل k في f: سلسلة لم تُعدَّل للحدث */
function scaleBefore(bars, k, f) {
  const out = copy(bars);
  for (let i = 0; i < k; i++) for (const x of ['open', 'high', 'low', 'close']) out[i][x] *= f;
  return out;
}

suite('أحداث رأس المال الناقصة', () => {
  test('تكشف زيادة رأس مال فاتت المزوّد وتحسب نسبتها ويومها', () => {
    const ref = series();
    const ev = findMissedEvents(scaleBefore(ref, 60, 1 / 0.77), ref);
    equal(ev.length, 1, 'عدد الأحداث');
    equal(ev[0].date, iso(ref[60].time), 'اليوم');
    close(ev[0].factor, 0.77, 0.005, 'النسبة');
  });
  test('قفزة في المصدر الثاني وحده لا تُنقل', () => {
    const bars = series();
    equal(findMissedEvents(bars, scaleBefore(bars, 60, 0.75)).length, 0, 'تعديل خاطئ لأعلى');
    equal(findMissedEvents(bars, scaleBefore(bars, 60, 1.33)).length, 0, 'تعديل خاطئ لأسفل');
  });
  test('هبوط حقيقي في المصدرين، أو فرق يوم عابر، ليس حدثًا', () => {
    const drop = series();
    for (let i = 60; i < 120; i++) for (const f of ['open', 'high', 'low', 'close']) drop[i][f] *= 0.82;
    equal(findMissedEvents(copy(drop), drop).length, 0, 'هبوط حقيقي');
    const odd = series();
    odd[60].close *= 0.9;
    odd[60].high *= 0.9;
    odd[60].low *= 0.9;
    equal(findMissedEvents(odd, series()).length, 0, 'يوم واحد');
  });
  test('حدث عدّلناه بنسبة امتصّت حركة اليوم يُصحَّح بالثاني', () => {
    const ref = series();
    const bars = scaleBefore(ref, 60, 1 / 1.07);
    equal(findMissedEvents(bars, ref).length, 0, 'بلا علم بالحدث لا يُلمس');
    const ev = findMissedEvents(bars, ref, [iso(ref[60].time)]);
    equal(ev.length, 1, 'مع العلم به');
    close(ev[0].factor, 1.07, 0.005, 'النسبة');
  });
  test('التطبيق يطابق المصدر الثاني، وقيمة التداول ثابتة، ولا يتكرر', () => {
    const ref = series();
    const bars = scaleBefore(ref, 60, 1 / 0.77);
    const value = bars[10].close * bars[10].volume;
    const ev = findMissedEvents(bars, ref);
    const divs = [[Math.floor(ref[10].time / 86400), 1], [Math.floor(ref[80].time / 86400), 1]];
    equal(applyEvents(bars, ev, divs).length, 1, 'طُبّق');
    close(bars[10].close, ref[10].close, 0.03, 'السعر القديم');
    equal(bars[80].close, ref[80].close, 'ما بعد الحدث لا يتغيّر');
    close(bars[10].close * bars[10].volume, value, value * 0.002, 'قيمة التداول');
    close(divs[0][1], 0.77, 0.005, 'كوبون قبل الحدث');
    equal(divs[1][1], 1, 'كوبون بعده');
    equal(applyEvents(bars, ev).length, 0, 'مرة ثانية: لا شيء');
  });
});

await testAsync('الأسبوعي يُبنى من اليومي المصحَّح', async () => {
  const ref = series();
  const daily = { meta: { price: ref.at(-1).close }, bars: scaleBefore(ref, 60, 1 / 0.77) };
  const events = findMissedEvents(daily.bars, ref);
  await correctSeries(daily, '1d', events);
  const wk = await correctSeries({ meta: {}, bars: [{ time: 1, close: 1 }] }, '1wk', events, async () => daily);
  assert(wk.bars.length > 15 && wk.bars.length < 22, 'عدد الأسابيع');
  assert(Math.max(...wk.bars.map((b) => b.high)) < 10.5, 'لا سعر قديم أعلى من الحقيقة');
  equal(wk.meta.corrected.length, 1, 'مذكور في الوصف');
});
