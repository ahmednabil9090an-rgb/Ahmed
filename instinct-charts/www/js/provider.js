/*
 * طبقة مزوّد البيانات — مشتركة بين خادم الويب والتطبيق على الهاتف.
 *
 * على الويب يستدعيها الخادم (server.js) ليعمل كوسيط يتجاوز قيود CORS.
 * على الهاتف يستدعيها التطبيق مباشرة عبر طبقة الشبكة الأصلية في Capacitor،
 * فلا يحتاج التطبيق إلى أي خادم خلفي.
 */

export const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BASE = 'https://query2.finance.yahoo.com';

/** الفريمات: المدى المطلوب من المزوّد ومدة صلاحية الكاش */
export const TF = {
  '1m': { interval: '1m', range: '5d', ttl: 45e3 },
  '5m': { interval: '5m', range: '1mo', ttl: 60e3 },
  '15m': { interval: '15m', range: '1mo', ttl: 90e3 },
  '30m': { interval: '30m', range: '2mo', ttl: 120e3 },
  '1h': { interval: '1h', range: '2y', ttl: 180e3 },
  '4h': { interval: '1h', range: '2y', ttl: 180e3, aggregate: 4 },
  '1d': { interval: '1d', range: '10y', ttl: 300e3 },
  '1wk': { interval: '1wk', range: '10y', ttl: 600e3 },
  '1mo': { interval: '1mo', range: 'max', ttl: 900e3 },
};

export function chartUrl(symbol, tf) {
  const conf = TF[tf] || TF['1d'];
  return (
    `${BASE}/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?interval=${conf.interval}&range=${conf.range}&includePrePost=false&events=div%2Csplit`
  );
}

export function searchUrl(q) {
  return (
    `${BASE}/v1/finance/search?q=${encodeURIComponent(q)}` +
    '&quotesCount=12&newsCount=0&listsCount=0'
  );
}

/* ------------------------------------------------------------------ */
/* تنقية الجلسات غير الحقيقية                                           */
/* ------------------------------------------------------------------ */

/**
 * يحشو المزوّد أيام إيقاف التداول والعطلات بشمعة مسطّحة بلا حجم: سعرها
 * الأربعة متساوية وتساوي آخر إغلاق. وهي ليست جلسة وقعت، ووجودها يفسد
 * كل ما يُبنى على السلسلة: مداها صفر فينكمش المدى الحقيقي، وتسطّح
 * المتوسطات، وتُظهر أيامًا بسيولة صفر لم تكن أيام تداول أصلًا.
 *
 * بلغت هذه الشموع نحو عُشر البيانات في البورصة المصرية، وتجاوزت ثلاثة
 * أرباعها في بعض الأسهم قليلة التداول.
 *
 * نحذفها إلا إذا كانت الأداة لا تُبلّغ أحجامًا أصلًا — فحينها لا دليل
 * لدينا على أن الشمعة مصطنعة.
 */
export function dropPhantomSessions(bars) {
  if (!bars || bars.length < 10) return 0;
  const hasVolume = bars.some((b) => (b.volume || 0) > 0);
  if (!hasVolume) return 0;

  let removed = 0;
  const kept = [];
  for (const b of bars) {
    const phantom = (b.volume || 0) === 0 && b.high === b.low;
    // شمعة مطابقة حرفيًا لسابقتها بحجمها: تكرار من المزوّد لا جلسة جديدة
    const prev = kept[kept.length - 1];
    const duplicate =
      prev &&
      prev.open === b.open &&
      prev.high === b.high &&
      prev.low === b.low &&
      prev.close === b.close &&
      prev.volume === b.volume &&
      b.volume > 0;
    if (phantom || duplicate) {
      removed++;
      continue;
    }
    kept.push(b);
  }
  if (removed) bars.splice(0, bars.length, ...kept);
  return removed;
}

/* ------------------------------------------------------------------ */
/* تصحيح أحداث رأس المال: التقسيمات والاكتتابات والأسهم المجانية        */
/* ------------------------------------------------------------------ */

/**
 * حين يُقسَّم السهم خمسة إلى واحد ينزل سعره إلى الخُمس بين ليلة وضحاها،
 * وهذه ليست حركة سوق بل تغيّر في عدد الأسهم. إن بقيت السلسلة بلا تصحيح
 * انكسرت عندها كل الحسابات: المتوسطات تقفز، والمدى الحقيقي ينتفخ، وتظهر
 * قمم وفجوات لم تحدث.
 *
 * ولا يمكن الاعتماد على المزوّد هنا: حقل adjclose عنده مطابق لـ close
 * عند هذه القفزات (أي غير معدَّل)، وتواريخ التقسيمات التي يبلّغ عنها
 * متأخرة نحو تسعة أيام عن القفزة الفعلية، وبعض الأحداث لا يبلّغ عنها
 * أصلًا. لذلك نكتشف الحدث من السلسلة نفسها.
 *
 * الكشف: المقارنة ليست بين إغلاقين بل بين إغلاق الأمس ومدى شمعة اليوم
 * كاملًا. في الحركة العادية — ولو بلغت الحد اليومي — يبقى إغلاق الأمس
 * ملاصقًا للمدى أو داخله. أما في التقسيم فيقع بعيدًا عنه بأضعاف. وقياس
 * ذلك على 128 سهمًا مصريًا أظهر فجوة واضحة: ما دون 1.5 حركات سعر حقيقية
 * (أكبرها 1.37)، وما فوقها أحداث رأس مال.
 */
export const CORPORATE_GAP = 1.5;

function detectGap(prevClose, bar) {
  if (prevClose > bar.high) return prevClose / bar.high;
  if (bar.low > prevClose) return bar.low / prevClose;
  return 1;
}

/**
 * @param bars   الشموع مرتّبة زمنيًا (تُعدَّل في مكانها)
 * @param splits أحداث التقسيم كما يبلّغ عنها المزوّد، للاستئناس لا للاعتماد
 * @returns قائمة بما صُحِّح
 */
export function adjustCorporateActions(bars, splits = []) {
  if (!bars || bars.length < 3) return [];

  // تواريخ التقسيمات المبلّغ عنها مع نسبها، للمطابقة التقريبية
  const reported = splits
    .map((s) => ({
      time: s.date,
      ratio: s.numerator && s.denominator ? s.denominator / s.numerator : null,
    }))
    .filter((s) => s.ratio && isFinite(s.ratio));

  /* البلاغ الواحد حدث واحد: يُربط بالقفزة الأقرب إلى نسبته، لا بكل قفزة حوله. كانت «العربية لحليج الأقطان»
   * تُقسم على 1.08 مرتين (11 و17 أغسطس 2026) لأن في المدة قفزتين */
  const DAY = 86400;
  const claimed = new Map();
  for (const s of reported) {
    let pick = null;
    for (let i = 1; i < bars.length; i++) {
      if (Math.abs(s.time - bars[i].time) > 15 * DAY || !bars[i - 1].close || claimed.has(i)) continue;
      if (detectGap(bars[i - 1].close, bars[i]) < 1.04) continue;
      const off = Math.abs(Math.log(s.ratio / (bars[i].close / bars[i - 1].close)));
      if (off < 0.25 && (!pick || off < pick.off)) pick = { i, off };
    }
    if (pick) claimed.set(pick.i, s);
  }

  // نُجمِّع الأحداث أولًا من الأسعار الخام قبل تعديل أي شيء
  const events = [];
  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1].close;
    if (!prevClose) continue;
    const gap = detectGap(prevClose, bars[i]);
    const rep = claimed.get(i) || null;

    // حدث مؤكّد بحجمه، أو حدث صغير يؤيّده بلاغ من المزوّد
    const isEvent = gap >= CORPORATE_GAP || (rep && gap >= 1.04);
    if (!isEvent) continue;

    const observed = bars[i].close / prevClose;
    // النسبة المبلَّغ عنها أدقّ لأنها لا تخلط الحدث بحركة اليوم،
    // ولا نأخذ بها إلا إذا وافقت المرصود تقريبًا
    const factor = rep ? rep.ratio : observed;
    if (!(factor > 0) || !isFinite(factor)) continue;

    events.push({ index: i, time: bars[i].time, factor, gap, source: rep ? 'مبلَّغ' : 'مكتشَف' });
  }

  if (!events.length) return [];

  // كل شمعة تُضرب في حاصل ضرب نسب الأحداث التي تلتها، فتصير السلسلة
  // كلها على أساس السعر الحالي. والأحجام تُقسَّم على النسبة نفسها لأن
  // عدد الأسهم يتغيّر عكس السعر — فتبقى قيمة التداول كما هي.
  let factor = 1;
  let e = events.length - 1;
  for (let i = bars.length - 1; i >= 0; i--) {
    while (e >= 0 && events[e].index > i) {
      factor *= events[e].factor;
      e--;
    }
    if (factor === 1) continue;
    const b = bars[i];
    b.open *= factor;
    b.high *= factor;
    b.low *= factor;
    b.close *= factor;
    if (b.volume) b.volume = Math.round(b.volume / factor);
  }

  return events.map((x) => ({
    date: new Date(x.time * 1000).toISOString().slice(0, 10),
    factor: +x.factor.toFixed(6),
    ratio: +(1 / x.factor).toFixed(4),
    source: x.source,
  }));
}

/** الطول الزمني المتوقّع للشمعة في كل فريم (بالثواني) */
export const TF_SECONDS = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1wk': 604800,
  '1mo': 2592000,
};

/** الفارق الزمني الوسيط بين الشموع — يكشف الدقّة الحقيقية للبيانات */
export function medianGap(bars, sample = 30) {
  if (!bars || bars.length < 4) return null;
  const gaps = [];
  for (let i = Math.max(1, bars.length - sample); i < bars.length; i++) {
    const g = bars[i].time - bars[i - 1].time;
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

function describeInterval(seconds) {
  if (seconds >= 6.5 * 86400) return 'أسبوعية';
  if (seconds >= 1.5 * 86400) return `كل ${Math.round(seconds / 86400)} أيام`;
  if (seconds >= 0.8 * 86400) return 'يومية';
  if (seconds >= 3600) return `كل ${Math.round(seconds / 3600)} ساعة`;
  return `كل ${Math.round(seconds / 60)} دقيقة`;
}

/**
 * المزوّد لا يوفّر بيانات داخل اليوم لكل الأدوات — فالأسهم المصرية مثلًا
 * تعود بشمعة واحدة لكل جلسة حتى عند طلب فريم الساعة. نكشف ذلك بمقارنة
 * الفارق الزمني الفعلي بالمتوقّع، ونبلّغ المستخدم بدل عرض شارت مضلِّل.
 */
export function annotateResolution(data, tf) {
  const actual = medianGap(data.bars);
  const expected = TF_SECONDS[tf] || 86400;
  data.meta.actualIntervalSeconds = actual;
  data.meta.resolutionNote =
    actual && actual >= expected * 3
      ? `المزوّد لا يوفّر شموعًا بهذه الدقّة لهذه الأداة — المعروض شموع ${describeInterval(actual)}`
      : null;
  return data;
}

/** يدمج شموع الساعة في شموع أربع ساعات */
export function aggregate(bars, factor) {
  const out = [];
  for (let i = 0; i < bars.length; i += factor) {
    const chunk = bars.slice(i, i + factor);
    if (!chunk.length) continue;
    out.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((b) => b.high)),
      low: Math.min(...chunk.map((b) => b.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((s, b) => s + (b.volume || 0), 0),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* شمعة اليوم الحيّة للعقود الآجلة                                       */
/* ------------------------------------------------------------------ */

/* جلسة العقود تبدأ السادسة مساء اليوم السابق بتوقيت نيويورك */
const SESSION_LEAD = 6 * 3600;

const samePeriod = (a, b, tf, offset) => {
  const d = (t) => new Date((t + offset) * 1000);
  if (tf === '1mo') return d(a).toISOString().slice(0, 7) === d(b).toISOString().slice(0, 7);
  const monday = (t) => Math.floor(((t + offset) / 86400 + 3) / 7);
  return tf === '1wk' && monday(a) === monday(b);
};

/**
 * في الأسبوعي والشهري يُلحق المزوّد سعر اللحظة سطرًا مستقلًّا بعد شمعة الفترة نفسها، فتظهر شمعتان
 * لأسبوع واحد. يُدمج السطر في شمعة فترته.
 */
export function foldLiveRow(bars, tf, offset = 0) {
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  if (!prev || !samePeriod(prev.time, last.time, tf, offset)) return false;
  prev.high = Math.max(prev.high, last.high);
  prev.low = Math.min(prev.low, last.low);
  prev.close = last.close;
  prev.volume = Math.max(prev.volume || 0, last.volume || 0);
  bars.pop();
  return true;
}

/**
 * يستكمل شمعة اليوم من شموع الساعة حين يرسلها المزوّد بلا افتتاح أو قاع (صفرًا). الحجم يبقى كما جاء:
 * حجم الساعات من عقد آخر غير الذي تُحسب عليه الأيام السابقة، فخلطهما يرسم قفزة لم تحدث.
 * @param liveTime وقت السطر الناقص كما أرسله المزوّد (قبل الدمج)
 */
export function completeLiveBar(bars, hours, tf, liveTime, offset = 0) {
  const last = bars[bars.length - 1];
  const from = Math.floor((liveTime + offset) / 86400) * 86400 - offset - SESSION_LEAD;
  const day = (hours || []).filter((h) => h.time >= from && h.low > 0);
  if (!last || !day.length) return false;
  if (tf === '1d') {
    last.open = day[0].open;
    last.low = last.close;
  }
  last.high = Math.max(last.high, last.close, ...day.map((h) => h.high));
  last.low = Math.min(last.low, last.close, ...day.map((h) => h.low));
  return true;
}

/** يحوّل رد المزوّد إلى الشكل الذي يستخدمه التطبيق */
export function normalizeChart(json, tf = '1d') {
  const chart = json && json.chart;
  if (!chart) throw new Error('رد غير متوقع من مزوّد البيانات');
  if (chart.error) throw new Error(chart.error.description || chart.error.code);
  const r = chart.result && chart.result[0];
  if (!r) throw new Error('لا توجد بيانات لهذا الرمز');

  const ts = r.timestamp || [];
  const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
  const bars = [];
  const rawOpens = [];
  let repaired = 0;
  let incomplete = null; // وقت آخر سطر إن جاء ناقصًا

  for (let i = 0; i < ts.length; i++) {
    let o = q.open ? q.open[i] : null;
    let h = q.high ? q.high[i] : null;
    let l = q.low ? q.low[i] : null;
    const c = q.close ? q.close[i] : null;
    if (o == null || h == null || l == null || c == null) continue;
    if (!(+c > 0)) continue;

    // صفر في الافتتاح أو القاع أو القمة = خانة لم تُملأ لا سعر. بلا ذلك تُرسم الشمعة ذيلًا حتى الصفر
    if (!(+o > 0 && +h > 0 && +l > 0)) {
      if (!(+o > 0)) o = bars.length ? bars[bars.length - 1].close : c;
      if (!(+h > 0)) h = Math.max(+o, +c);
      if (!(+l > 0)) l = Math.min(+o, +c);
      h = Math.max(+h, +o);
      repaired++;
      if (i === ts.length - 1) incomplete = ts[i];
    }

    let open = +o;
    const cls = +c;
    rawOpens.push(open);
    // الإغلاق والقمة والقاع أسعار حقيقية جرى تداولها، فنجعل المدى يسعها
    let high = Math.max(+h, cls);
    let low = Math.min(+l, cls);

    // أما سعر الافتتاح فغير موثوق: في البورصة المصرية يضعه المزوّد مساويًا
    // لإغلاق الجلسة السابقة في نحو 98٪ من الجلسات، أي أنه مُصطنَع لا مُتداوَل.
    // لذلك حين يقع خارج مدى الجلسة نحصره داخله بدل توسيع المدى — فتوسيعه
    // يخترع قمة أو قاعًا لم يحدث، وتلك القمة المخترعة تُنتج قمم وقيعان
    // وفجوات قيمة عادلة وهمية وتضخّم المدى الحقيقي.
    if (open > high || open < low) {
      open = Math.min(Math.max(open, low), high);
      repaired++;
    }

    bars.push({
      time: ts[i],
      open,
      high,
      low,
      close: cls,
      volume: q.volume && q.volume[i] != null ? +q.volume[i] : 0,
    });
  }

  // ترتيب مقصود: تُحذف الجلسات الوهمية أولًا كي تُحسب الفجوات بين
  // جلسات حقيقية، ثم تُصحَّح أحداث رأس المال.
  const phantoms = dropPhantomSessions(bars);
  foldLiveRow(bars, tf, (r.meta && r.meta.gmtoffset) || 0);

  // تصحيح التقسيمات والاكتتابات قبل أي حساب يعتمد على السلسلة
  const splitEvents = r.events && r.events.splits ? Object.values(r.events.splits) : [];
  // الكوبونات: تُحفظ مع الوصف ليُعرف أن نزول يوم «بدون حق» ليس بيعًا — [يوم، قيمة]
  const divs = Object.values((r.events && r.events.dividends) || {})
    .filter((d) => d.amount > 0 && bars.length && d.date >= bars[0].time)
    .map((d) => [Math.floor(d.date / 86400), +(+d.amount).toFixed(4)])
    .sort((x, y) => x[0] - y[0]);
  const adjustments = adjustCorporateActions(bars, splitEvents);

  // هل أسعار الافتتاح مُصطنَعة؟ يُقاس على الأسعار الخام قبل الحصر،
  // لأن الحصر نفسه يغيّر بعضها. المزوّد يضع في البورصة المصرية افتتاح
  // الجلسة مساويًا لإغلاق سابقتها، فلا يحمل الافتتاح أي معلومة حقيقية.
  let sameAsPrev = 0;
  for (let i = 1; i < bars.length; i++) {
    if (Math.abs(rawOpens[i] - bars[i - 1].close) < 1e-9) sameAsPrev++;
  }
  const syntheticOpen = bars.length > 30 && sameAsPrev / (bars.length - 1) > 0.8;

  const m = r.meta || {};
  const lastBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];

  // بعض الأدوات (خاصة في البورصة المصرية) يرجع لها المزوّد سعرًا قديمًا في
  // بيانات الـ meta بينما سلسلة الشموع محدّثة — نثق بالشموع عند الاختلاف.
  const metaPrice = m.regularMarketPrice;
  const metaTime = m.regularMarketTime;
  const metaTrusted =
    metaPrice != null &&
    lastBar != null &&
    (metaTime == null || metaTime >= lastBar.time) &&
    Math.abs(metaPrice - lastBar.close) / lastBar.close < 0.25;

  const price = metaTrusted ? metaPrice : lastBar ? lastBar.close : null;
  let changePercent = metaTrusted ? m.regularMarketChangePercent : null;
  if (changePercent == null && lastBar && prevBar && prevBar.close) {
    changePercent = ((lastBar.close - prevBar.close) / prevBar.close) * 100;
  }

  return {
    meta: {
      symbol: m.symbol,
      currency: m.currency,
      exchange: m.fullExchangeName || m.exchangeName,
      type: m.instrumentType,
      divs: divs.length ? divs : undefined,
      timezone: m.exchangeTimezoneName,
      gmtoffset: m.gmtoffset,
      price,
      changePercent,
      previousClose: prevBar ? prevBar.close : m.chartPreviousClose,
      lastBarTime: lastBar ? lastBar.time : null,
      quoteStale: !metaTrusted,
      repairedBars: repaired,
      incompleteLive: incomplete || undefined,
      adjustments,
      phantomBars: phantoms,
      adjustedEvents: adjustments.length,
      syntheticOpen: syntheticOpen,
      dayHigh: lastBar ? lastBar.high : m.regularMarketDayHigh,
      dayLow: lastBar ? lastBar.low : m.regularMarketDayLow,
      marketTime: metaTrusted ? metaTime : lastBar ? lastBar.time : null,
      name: m.longName || m.shortName || m.symbol,
    },
    bars,
  };
}

export function normalizeSearch(json) {
  return (json.quotes || [])
    .filter((x) => x.symbol)
    .map((x) => ({
      symbol: x.symbol,
      name: x.longname || x.shortname || x.symbol,
      exchange: x.exchDisp || x.exchange,
      type: x.typeDisp || x.quoteType,
    }));
}

/** كاش بسيط في الذاكرة يصلح للخادم وللمتصفح */
export function createCache(maxEntries = 400) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return null;
      if (Date.now() > hit.expires) {
        map.delete(key);
        return null;
      }
      return hit.value;
    },
    set(key, value, ttlMs) {
      map.set(key, { value, expires: Date.now() + ttlMs });
      if (map.size > maxEntries) {
        [...map.keys()].slice(0, Math.floor(maxEntries / 4)).forEach((k) => map.delete(k));
      }
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
  };
}
