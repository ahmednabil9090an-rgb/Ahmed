/*
 * نحاس بورصة لندن للمعادن (LME) — الأسعار الرسمية اليومية.
 *
 * مزوّد الأسعار الأساسي لا ينشر أسعار LME (عنده نحاس كومكس الأمريكي فقط، وهو عقد آخر بسعر آخر).
 * فتؤخذ الأسعار الرسمية من جداول Westmetall: لكل يوم عمل سعر التسوية النقدية (Cash) وسعر الثلاثة
 * أشهر (3-month، وهو العقد الذي تتداوله المنصات باسم Copper UK / MCU3)، ومخزون النحاس في مخازن البورصة.
 *
 * حدود ما يُعرض — تُقال للمستخدم ولا تُخفى:
 *   • سعر رسمي واحد في اليوم، فلا قمة ولا قاع ولا شموع داخل اليوم. الشمعة اليومية هنا من سعر أمس الرسمي
 *     إلى سعر اليوم الرسمي، فهي تُظهر الاتجاه والحركة اليومية لا تذبذب الجلسة.
 *   • لا أحجام تداول. بدلها مخزون البورصة، وهو مؤشر عرض وطلب مستقل.
 */

export const LME_SYMBOL = 'LME-CU';
export const LME_FIRST_YEAR = 2008;
export const LME_SOURCE = 'Westmetall — أسعار LME الرسمية';

export const isLme = (symbol) => String(symbol || '').toUpperCase() === LME_SYMBOL;

export function lmeYearUrl(year) {
  return `https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Cu_cash&year=${year}`;
}

const MONTHS = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
};

const num = (s) => {
  const t = String(s || '').replace(/[,\s]/g, '');
  if (!t || t === '-' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return +t;
};

const strip = (s) =>
  String(s)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();

/**
 * يقرأ جدول سنة واحدة.
 * @returns [{ time, cash, m3, stock }] مرتّبة زمنيًا؛ time ظهر ذلك اليوم بتوقيت غرينتش
 */
export function parseWestmetall(html) {
  const out = [];
  for (const tr of String(html).match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || []).map(strip);
    if (cells.length < 3) continue;
    const m = cells[0].match(/^(\d{1,2})\.\s*([A-Za-z]+)\s+(\d{4})$/);
    if (!m) continue;
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon == null) continue;
    const cash = num(cells[1]);
    const m3 = num(cells[2]);
    const stock = cells.length > 3 ? num(cells[3]) : null;
    if (cash == null && m3 == null) continue;
    out.push({ time: Date.UTC(+m[3], mon, +m[1], 12) / 1000, cash, m3, stock });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** يدمج جداول عدة سنوات ويحذف المكرّر */
export function mergeRows(lists) {
  const byTime = new Map();
  for (const list of lists) for (const r of list || []) byTime.set(r.time, r);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** شموع يومية من الأسعار الرسمية: الافتتاح = سعر أمس الرسمي */
export function lmeDailyBars(rows) {
  const bars = [];
  let prev = null;
  for (const r of rows) {
    const c = r.m3 ?? r.cash;
    if (c == null) continue;
    const o = prev ?? c;
    bars.push({ time: r.time, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c, volume: 0 });
    prev = c;
  }
  return bars;
}

/** تجميع تقويمي: أسبوع يبدأ الاثنين، أو شهر */
export function lmeAggregate(bars, unit) {
  const keyOf = (t) => {
    const d = new Date(t * 1000);
    if (unit === 'month') return d.getUTCFullYear() * 12 + d.getUTCMonth();
    const day = (d.getUTCDay() + 6) % 7; // الاثنين = 0
    return Math.floor((t - day * 86400) / 86400);
  };
  const out = [];
  let cur = null;
  let key = null;
  for (const b of bars) {
    const k = keyOf(b.time);
    if (k !== key) {
      if (cur) out.push(cur);
      cur = { ...b };
      key = k;
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** ملخّص المخزون وفرق الكاش عن الثلاثة أشهر — يُعرض بدل القوائم المالية */
export function lmeStats(rows) {
  const withStock = rows.filter((r) => r.stock != null);
  const last = rows[rows.length - 1];
  if (!last) return null;
  const lastStock = withStock[withStock.length - 1] || null;
  const ago = (n) => withStock[withStock.length - 1 - n] || null;
  const pct = (a, b) => (a != null && b ? ((a - b) / b) * 100 : null);
  const yr = new Date(last.time * 1000).getUTCFullYear();
  const firstOfYear = withStock.find((r) => new Date(r.time * 1000).getUTCFullYear() === yr) || null;
  const spread = last.cash != null && last.m3 != null ? last.cash - last.m3 : null;
  return {
    date: last.time,
    cash: last.cash,
    m3: last.m3,
    // موجب = Backwardation (الفوري أغلى: شحّ معروض)، سالب = Contango (وفرة)
    spread,
    stock: lastStock ? lastStock.stock : null,
    stock20Pct: lastStock ? pct(lastStock.stock, ago(20)?.stock) : null,
    stockYtdPct: lastStock && firstOfYear ? pct(lastStock.stock, firstOfYear.stock) : null,
    stockYearStart: firstOfYear ? firstOfYear.stock : null,
    stockSeries: withStock.slice(-60).map((r) => [r.time, r.stock]),
  };
}

const NOTE =
  'بورصة لندن للمعادن تنشر سعرًا رسميًا واحدًا في اليوم، فلا توجد شموع أصغر من اليوم ولا قمة وقاع للجلسة. ' +
  'الشمعة هنا من سعر أمس الرسمي إلى سعر اليوم.';

/**
 * سلسلة بالشكل الذي يستعمله التطبيق لأي أداة.
 * @param rows ناتج parseWestmetall/mergeRows
 * @param tf   الفريم المطلوب؛ ما دون اليومي يعود يوميًا مع تنبيه
 */
export function lmeSeries(rows, tf = '1d') {
  const daily = lmeDailyBars(rows);
  if (daily.length < 2) throw new Error('لم تُقرأ أسعار LME من المصدر');
  const bars = tf === '1wk' ? lmeAggregate(daily, 'week') : tf === '1mo' ? lmeAggregate(daily, 'month') : daily;
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const intraday = !['1d', '1wk', '1mo'].includes(tf);
  return {
    meta: {
      symbol: LME_SYMBOL,
      currency: 'USD',
      unit: 'طن',
      exchange: 'LME',
      type: 'FUTURE',
      timezone: 'Europe/London',
      gmtoffset: 0,
      price: last.close,
      changePercent: prev ? ((last.close - prev.close) / prev.close) * 100 : null,
      previousClose: prev ? prev.close : null,
      lastBarTime: last.time,
      quoteStale: false,
      repairedBars: 0,
      adjustments: [],
      phantomBars: 0,
      adjustedEvents: 0,
      syntheticOpen: true,
      dayHigh: last.high,
      dayLow: last.low,
      marketTime: last.time,
      name: 'LME Copper 3-month',
      source: LME_SOURCE,
      lme: lmeStats(rows),
      officialOnly: true,
      resolutionNote: intraday ? NOTE : null,
      actualIntervalSeconds: tf === '1wk' ? 7 * 86400 : tf === '1mo' ? 30 * 86400 : 86400,
    },
    bars,
    timeframe: tf,
  };
}

/** السنوات اللازمة لفريم: اليومي والأسبوعي عشر سنوات كالمزوّد الأساسي، والشهري كل التاريخ */
export function lmeYearsFor(tf, nowYear = new Date().getUTCFullYear()) {
  const from = tf === '1mo' ? LME_FIRST_YEAR : Math.max(LME_FIRST_YEAR, nowYear - 10);
  const ys = [];
  for (let y = from; y <= nowYear; y++) ys.push(y);
  return ys;
}
