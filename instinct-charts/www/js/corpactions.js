/*
 * أحداث رأس مال فاتت المزوّد الأساسي (زيادة رأس مال بحق اكتتاب، أسهم مجانية).
 *
 * الكشف من القفزة وحدها (provider.js) لا يرى إلا ما فوق 1.5، وما دونه قد يكون حركة سعر. فـ«المطورون العرب» في
 * 24 مارس 2026 نزل نظريًا 23٪ يوم فصل الحق، وبقي كل ما قبله أعلى من الحقيقة 30٪: قمم وقيعان وقنوات في غير مكانها.
 *
 * الحَكَم مصدر ثانٍ معدَّل: إن نزل السهم في المزوّد الأساسي بقدر لم ينزله في الثاني، وثبت الفرق بينهما بعدها،
 * فهو تعديل ناقص. والعكس (قفزة في الثاني وحده) تعديل خاطئ عنده لا يُنقل — «هيبكو» مثال (tvchart.js).
 *
 * الأحداث تُحفظ في data/corpactions.json (tools/corpactions.mjs) فلا تتغيّر السلسلة بتعذّر المصدر الثاني.
 */

import { groupDays } from './tvchart.js';

const day = (t) => Math.floor((t + 3 * 3600) / 86400);
const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

const MIN_STEP = 0.035; // أقل فرق يُعدّ حدثًا (لوغاريتم)
const WINDOW = 10; // جلسات تُقاس عليها النسبة بين المصدرين قبل الحدث وبعده
const SESSION_LIMIT = 0.2; // حدّ الجلسة في البورصة المصرية تقريبًا (لوغاريتم 1.22)
const LONG = 40; // ونافذة أطول: فرق ظهر ثم اختفى خلال أسابيع خطأ تسجيل عابر، والنسبة تؤخذ منها
const STEADY = 0.012; // أقصى تذبذب وسطي للنسبة في النافذة: ما فوقه اختلاف تسجيل لا حدث

/**
 * @param bars شموع يومية من المزوّد الأساسي
 * @param ref  شموع يومية معدَّلة من المصدر الثاني
 * @param own  أيام عدّلناها نحن (meta.adjustments): نسبتنا فيها مأخوذة من الإغلاقين فتمتص حركة اليوم نفسه، فتُصحَّح بالثاني
 * @returns {{ date: string, factor: number, move: number }[]} factor ما تُضرب فيه الأسعار قبل date، وmove تغيّر الإغلاق المرصود يومها
 */
export function findMissedEvents(bars, ref, own = []) {
  const other = new Map((ref || []).map((b) => [day(b.time), b]));
  const p = (bars || []).map((b) => ({ b, o: other.get(day(b.time)) })).filter((x) => x.o && x.o.close > 0 && x.b.close > 0);
  const r = p.map((x) => Math.log(x.b.close / x.o.close));
  const steady = (w, m) => median(w.map((v) => Math.abs(v - m))) <= STEADY;
  const out = [];
  for (let i = WINDOW; i < p.length - 1; i++) {
    const jump = r[i] - r[i - 1];
    const ours = own.includes(iso(day(p[i].b.time)));
    if (ours ? Math.abs(jump) < MIN_STEP : jump > -MIN_STEP) continue;
    const move = Math.log(p[i].b.close / p[i - 1].b.close);
    const moveRef = Math.log(p[i].o.close / p[i - 1].o.close);
    // النازل هو المزوّد الأساسي لا الثاني، والجلسة كلها تحت إغلاق ما قبلها
    if (ours && Math.abs(moveRef) > SESSION_LIMIT) continue;
    if (!ours && (move >= 0 || Math.abs(moveRef) >= Math.abs(move) || p[i].b.high >= p[i - 1].b.close)) continue;
    const before = r.slice(i - WINDOW, i);
    const after = r.slice(i, i + WINDOW);
    const a = median(before);
    const z = median(after);
    if (Math.abs(z - a) < MIN_STEP || Math.abs(z - a - jump) > 0.03 || !steady(before, a) || !steady(after, z)) continue;
    const step = median(r.slice(i, i + LONG)) - median(r.slice(Math.max(0, i - LONG), i));
    if (Math.abs(step) < MIN_STEP || step * jump < 0) continue;
    out.push({ date: iso(day(p[i].b.time)), factor: +Math.exp(step).toFixed(4), move: +Math.exp(move).toFixed(4) });
  }
  return out;
}

/**
 * يطبّق الأحداث المحفوظة في المكان. لا يُطبَّق حدث إلا والقفزة ما زالت في السلسلة: إن عدّلها المزوّد بنفسه لاحقًا
 * فلا تُعدَّل مرتين.
 * @param divs كوبونات [[يوم, قيمة]] تُعدَّل بالنسبة نفسها
 * @returns {{ date, factor }[]} ما طُبِّق
 */
export function applyEvents(bars, events, divs = []) {
  const done = [];
  for (const e of events || []) {
    const at = Math.round(Date.parse(e.date) / 864e5);
    const i = bars.findIndex((b) => day(b.time) >= at);
    if (i < 1 || day(bars[i].time) !== at) continue;
    if (Math.abs(Math.log(bars[i].close / bars[i - 1].close / e.move)) > 0.02) continue;
    for (let k = 0; k < i; k++) {
      const b = bars[k];
      for (const f of ['open', 'high', 'low', 'close']) b[f] = +(b[f] * e.factor).toPrecision(8);
      // عدد الأسهم يتغيّر عكس السعر، فتبقى قيمة التداول كما هي
      if (b.volume) b.volume = Math.round(b.volume / e.factor);
    }
    for (const d of divs) if (d[0] < at) d[1] = +(d[1] * e.factor).toFixed(4);
    done.push({ date: e.date, factor: e.factor });
  }
  return done;
}

/**
 * يصحّح سلسلة سهم كما جاءت من المزوّد الأساسي. اليومي في مكانه؛ والأسبوعي والشهري يُعاد بناؤهما من اليومي المصحَّح
 * لأن شمعة الفترة التي وقع فيها الحدث تخلط سعرين.
 * @param daily دالة تعيد السلسلة اليومية المصحَّحة (للأسبوعي والشهري فقط)
 */
export async function correctSeries(data, tf, events, daily) {
  if (!events?.length || !data?.bars?.length) return data;
  if (tf === '1d') {
    const done = applyEvents(data.bars, events, data.meta.divs);
    if (done.length) data.meta.corrected = done;
    return data;
  }
  if (tf !== '1wk' && tf !== '1mo') return data;
  const d = await daily();
  if (!d.meta?.corrected?.length) return data;
  data.bars = groupDays(d.bars.map((b) => ({ ...b })), tf);
  const [prev, last] = data.bars.slice(-2);
  Object.assign(data.meta, {
    corrected: d.meta.corrected,
    price: d.meta.price,
    previousClose: prev?.close ?? null,
    changePercent: prev?.close ? (last.close / prev.close - 1) * 100 : null,
    lastBarTime: last.time,
    dayHigh: last.high,
    dayLow: last.low,
  });
  return data;
}
