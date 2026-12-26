/*
 * شموع داخل اليوم للبورصة المصرية — من بثّ الشارت في TradingView
 *
 * لماذا؟
 * ------
 * المزوّد الأساسي لا يعطي الأسهم المصرية إلا شمعة واحدة لكل جلسة حتى حين
 * يُطلب فريم الساعة، فكان فريم الساعة والأربع ساعات والدقائق يعرض شموعًا
 * يومية بعنوان «ساعة». هذا المصدر يعطي شموعًا حقيقية بكل الدقّات: ساعة
 * الأسهم المصرية فيه خمس شموع لكل جلسة (10:00 … 14:00 بتوقيت القاهرة).
 *
 * حدوده — تُقال صراحةً:
 *   • مؤجّل ربع ساعة كبقية مصادر التطبيق المجانية.
 *   • الاستخدام الشخصي شيء والنشر التجاري شيء آخر: للنشر على المتاجر
 *     يلزم مزوّد مرخّص. انظر PUBLISHING.md.
 *   • فريم الأربع ساعات كما يعرضه المصدر: الجلسة أربع ساعات ونصف، فتأتي
 *     شمعة 10:00–14:00 ثم شمعة قصيرة 14:00–14:30.
 *
 * البروتوكول: WebSocket نصّي، كل رسالة «~m~<الطول>~m~<JSON>»، ونبض
 * «~h~<رقم>» يُعاد كما هو وإلا أُغلق الاتصال.
 */

import { medianGap } from './provider.js';

const URL_WS = 'wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart';

/** دقّة المصدر لكل فريم في التطبيق */
export const TV_RES = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240' };

/** عدد الشموع المطلوبة: الساعة ≈ 400 جلسة، والدقائق ما يكفي للرسم والتحليل */
export const TV_BARS = { '1m': 1500, '5m': 2000, '15m': 2000, '30m': 2000, '1h': 2000, '4h': 800 };

/* الفريمات اليومية فما فوق: احتياط فقط. بعض الأسهم المصرية (الحديثة القيد
 * خاصةً، مثل بنيان) لا يعطيها المزوّد الأساسي أي سلسلة يومية، فتُجلب من هنا.
 * منفصلة عن TV_RES عمدًا: TV_RES هو ما يوجّه فريمات داخل اليوم إلى هذا
 * المصدر دائمًا، أما اليومي فيبقى من المزوّد الأساسي متى توفّر. */
export const TV_DAILY_RES = { '1d': 'D', '1wk': 'W', '1mo': 'M' };
const TV_DAILY_BARS = { '1d': 3000, '1wk': 700, '1mo': 200 };

/** رمز السهم المصري بصيغة المصدر: COMI.CA ← EGX:COMI */
export function tvSymbol(symbol) {
  return 'EGX:' + String(symbol || '').replace(/\.CA$/i, '').toUpperCase();
}

/** رسالة بصيغة البروتوكول */
export function frame(m, p) {
  const s = JSON.stringify({ m, p });
  return `~m~${s.length}~m~${s}`;
}

/**
 * يفكّ رسالة قد تحمل عدة أجزاء متلاصقة، بالطول المعلن لا بالبحث عن الفاصل
 * (الفاصل قد يظهر داخل نصّ JSON).
 * @returns {{ payloads: object[], beats: string[] }}
 */
export function parseMessage(raw) {
  const payloads = [];
  const beats = [];
  let i = 0;
  const s = String(raw);
  while (i < s.length) {
    const m = /^~m~(\d+)~m~/.exec(s.slice(i, i + 20));
    if (!m) break;
    const len = +m[1];
    const body = s.substr(i + m[0].length, len);
    i += m[0].length + len;
    if (body.startsWith('~h~')) {
      beats.push(body);
      continue;
    }
    try {
      payloads.push(JSON.parse(body));
    } catch {
      /* جزء غير مفهوم: يُتجاهل */
    }
  }
  return { payloads, beats };
}

/** شموع المصدر [الوقت، فتح، أعلى، أدنى، إغلاق، حجم] ← شكل التطبيق، مرتّبة بلا تكرار */
export function barsFromSeries(points) {
  const byTime = new Map();
  for (const x of points || []) {
    const v = x?.v;
    if (!Array.isArray(v) || v.length < 5) continue;
    const [time, open, high, low, close, volume] = v;
    if (![time, open, high, low, close].every(Number.isFinite) || close <= 0) continue;
    // الحجم المعدَّل بالتجزئة يأتي بكسور: يُقرَّب لأسهم كاملة كبقية مصادر التطبيق
    byTime.set(time, { time, open, high, low, close, volume: Number.isFinite(volume) ? Math.round(volume) : 0 });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * يجلب شموع سهم مصري بفريم داخل اليوم.
 *
 * @param {string} symbol  رمز التطبيق، مثل AALR.CA
 * @param {string} tf      فريم من TV_RES
 * @param {object} [o]
 * @param {string} [o.res]             دقّة المصدر؛ الافتراضي من TV_RES (اليومي عبر fetchTvDaily)
 * @param {number} [o.n]               عدد الشموع
 * @param {number} [o.timeoutMs=15000]
 * @param {Function} [o.WebSocketImpl] للاختبار؛ الافتراضي WebSocket العام
 * @returns {Promise<{ bars: object[], info: { description?: string, timezone?: string, delaySeconds?: number } }>}
 */
export async function fetchTvBars(symbol, tf, opts = {}) {
  const out = await requestBars(symbol, tf, opts);
  if (!hasSuspectGap(out.bars)) return out;
  /* قفزة لا تسمح بها حدود الجلسة: يُسأل المصدر عن السعر الأصلي قبل الحكم عليها.
   * إن تعذّر بقيت الشموع كما جاءت. */
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await requestBars(symbol, tf, { ...opts, adjustment: 'none' });
      const undone = undoFalseAdjustments(out.bars, raw.bars);
      if (undone.length) out.info.undoneAdjustments = undone;
      break;
    } catch {
      /* محاولة ثانية ثم الاكتفاء بالموجود */
    }
  }
  return out;
}

/** طلب واحد للمصدر. adjustment: 'splits' للسعر المعدَّل بالتجزئة، و'none' للسعر الأصلي */
function requestBars(symbol, tf, { res = TV_RES[tf], n = TV_BARS[tf] || 1000, timeoutMs = 15000, WebSocketImpl = globalThis.WebSocket, adjustment = 'splits' } = {}) {
  if (!res) return Promise.reject(new Error(`فريم غير مدعوم: ${tf}`));
  if (typeof WebSocketImpl !== 'function') return Promise.reject(new Error('WebSocket غير متاح في هذه البيئة'));

  return new Promise((resolve, reject) => {
    /* المصدر يرفض اتصالًا بلا Origin. المتصفح وWebView يرسلانه وحدهما؛
     * Node لا يرسله إلا إن مُرّر صراحةً — ولا يقبل المتصفح هذا الوسيط. */
    const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    const ws = inBrowser
      ? new WebSocketImpl(URL_WS)
      : new WebSocketImpl(URL_WS, { headers: { Origin: 'https://www.tradingview.com' } });
    const cs = 'cs_' + Math.random().toString(36).slice(2, 14);
    const points = [];
    const info = {};
    let done = false;

    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* مغلق أصلًا */
      }
      if (err) reject(err);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('انتهت مهلة جلب شموع داخل اليوم')), timeoutMs);

    ws.onopen = () => {
      ws.send(frame('set_auth_token', ['unauthorized_user_token']));
      ws.send(frame('chart_create_session', [cs, '']));
      ws.send(frame('resolve_symbol', [cs, 'sym_1', '=' + JSON.stringify({ symbol: tvSymbol(symbol), adjustment, session: 'regular' })]));
      ws.send(frame('create_series', [cs, 's1', 's1', 'sym_1', res, n, '']));
    };
    ws.onmessage = (ev) => {
      const { payloads, beats } = parseMessage(ev.data);
      for (const b of beats) ws.send(`~m~${b.length}~m~${b}`);
      for (const j of payloads) {
        if (j.m === 'symbol_resolved') {
          const d = j.p?.[2] || {};
          info.description = d.description;
          info.timezone = d.timezone;
          info.delaySeconds = d.delay ?? null;
          // بعض أسهم البورصة المصرية مقوّمة بالدولار (فالمور — المصرية الكويتية سابقًا)
          info.currency = d.currency_code || null;
        } else if (j.m === 'timescale_update' || j.m === 'du') {
          const s = j.p?.[1]?.s1?.s;
          if (Array.isArray(s)) points.push(...s);
        } else if (j.m === 'series_completed') {
          const bars = barsFromSeries(points);
          if (!bars.length) finish(new Error('لا شموع داخل اليوم لهذا السهم'));
          else finish(null, { bars, info });
        } else if (/error/.test(j.m || '')) {
          finish(new Error(`رفض المصدر الطلب (${j.m})`));
        }
      }
    };
    ws.onerror = () => finish(new Error('تعذّر الاتصال بمصدر شموع داخل اليوم'));
    ws.onclose = () => finish(new Error('أُغلق الاتصال قبل اكتمال الشموع'));
  });
}

/** شموع يومية/أسبوعية/شهرية لسهم مصري من المصدر نفسه — الاحتياط حين يخلو المزوّد الأساسي */
export async function fetchTvDaily(symbol, tf, opts = {}) {
  const res = TV_DAILY_RES[tf];
  if (!res) throw new Error(`فريم غير مدعوم: ${tf}`);
  if (tf === '1d') return fetchTvBars(symbol, tf, { ...opts, n: opts.n ?? TV_DAILY_BARS[tf], res });

  /* الأسبوع أو الشهر الذي وقع التعديل الخاطئ في وسطه يخلط مقياسين في شمعة واحدة
   * فلا يُصلَح من داخله، فيُعاد بناؤه من الأيام بعد تصحيحها. */
  const [out, daily] = await Promise.all([
    requestBars(symbol, tf, { ...opts, n: opts.n ?? TV_DAILY_BARS[tf], res }),
    fetchTvDaily(symbol, '1d', { ...opts, n: undefined }).catch(() => null),
  ]);
  if (daily?.info.undoneAdjustments) {
    out.bars = groupDays(daily.bars, tf);
    out.info.undoneAdjustments = daily.info.undoneAdjustments;
  }
  return out;
}

/**
 * بيانات الفريم اليومي بشكل التطبيق من شموع المصدر، بنفس حقول وصف المزوّد
 * الأساسي (normalizeChart) كي لا يفرّق باقي التطبيق بين المصدرين.
 * الافتتاح هنا حقيقي، لا مساوٍ لإغلاق الجلسة السابقة كما في المزوّد الأساسي.
 */
export function dailyData(symbol, tf, { bars, info = {} }) {
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  return {
    meta: {
      symbol,
      name: info.description || symbol,
      currency: info.currency || 'EGP',
      exchange: 'EGX',
      timezone: info.timezone || 'Africa/Cairo',
      price: last.close,
      changePercent: prev && prev.close ? (last.close / prev.close - 1) * 100 : null,
      previousClose: prev ? prev.close : null,
      lastBarTime: last.time,
      marketTime: last.time,
      quoteStale: false,
      repairedBars: 0,
      adjustments: [],
      phantomBars: 0,
      adjustedEvents: 0,
      syntheticOpen: false,
      dayHigh: last.high,
      dayLow: last.low,
      dailyFrom: 'TradingView',
      undoneAdjustments: info.undoneAdjustments || [],
      delaySeconds: info.delaySeconds ?? 900,
      resolutionNote: null,
    },
    bars,
    timeframe: tf,
  };
}

/** طول الشمعة بالثواني لكل فريم من فريمات المصدر */
const RES_SECONDS = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400 };

/**
 * يبني بيانات الفريم بشكل التطبيق: الشموع من المصدر، والوصف (الاسم والعملة وتغيّر اليوم)
 * من السلسلة اليومية إن توفّرت. يستعمله الخادم وتطبيق الهاتف معًا.
 */
export function intradayData(symbol, tf, { bars, info = {} }, dailyMeta = {}) {
  const meta = { ...dailyMeta };
  const last = bars[bars.length - 1];
  // التغيّر مقابل إغلاق الأمس نفسه الذي يقيس عليه اليومي، بآخر سعر من شموع داخل اليوم
  const prevClose =
    meta.price != null && meta.changePercent != null ? meta.price / (1 + meta.changePercent / 100) : null;
  return {
    meta: {
      ...meta,
      symbol,
      name: meta.name || info.description || symbol,
      currency: meta.currency || info.currency || 'EGP',
      price: last.close,
      changePercent: prevClose ? (last.close / prevClose - 1) * 100 : (meta.changePercent ?? null),
      intradayFrom: 'TradingView',
      undoneAdjustments: info.undoneAdjustments || [],
      delaySeconds: info.delaySeconds ?? 900,
      /* الدقّة هنا حقيقية بالتعريف. لا يُقاس الفارق الوسيط بين الشموع: في فريم
       * الأربع ساعات تتناوب فجوة 4 ساعات وفجوة الليل، فيُظنّ الفريم يوميًا خطأً. */
      resolutionNote: null,
      actualIntervalSeconds: RES_SECONDS[tf] ?? null,
    },
    bars,
    timeframe: tf,
  };
}

/* ------------------------------------------------------------------ */
/* تعديلات سعر على حدث لم يقع                                           */
/* ------------------------------------------------------------------ */

/* المصدر يعدّل الأسعار القديمة عند زيادات رأس المال، وقد يعدّلها على زيادة أُعلن
 * موعدها ثم أُجِّلت: «هيبكو» قُسمت أسعاره قبل 27 سبتمبر 2026 على 1.43 لاكتتاب أجّلته
 * الرقابة المالية، فظهرت قفزة 43% لم تحدث وصار كل ما قبلها أرخص من الحقيقة.
 *
 * الحد اليومي في البورصة 20%، فافتتاح يبعد عن إغلاق الجلسة السابقة أكثر من هذا
 * الهامش ليس حركة سعر. والحَكَم هو السعر الأصلي: إن لم يقفز هو الآخر فالتعديل خاطئ
 * ويُلغى، وإن قفز فالحدث حقيقي ولا يُمسّ. وينطبق هذا على حدث حقيقي عدّله المصدر مرتين
 * في شموع الساعة (EXPA قبل 18 سبتمبر 2025): الأصلي فيها معدَّل سلفًا فلا يقفز. */
export const SESSION_GAP = 1.27;

const beyondLimit = (a, b) => a > b * SESSION_GAP || b > a * SESSION_GAP;

/** هل في السلسلة قفزة افتتاح أكبر مما تسمح به الجلسة؟ */
export function hasSuspectGap(bars) {
  for (let i = 1; i < (bars?.length || 0); i++) {
    if (beyondLimit(bars[i].open, bars[i - 1].close)) return true;
  }
  return false;
}

function rescale(bar, k) {
  for (const f of ['open', 'high', 'low', 'close']) bar[f] = +(bar[f] * k).toPrecision(8);
  // عدد الأسهم يتغيّر عكس السعر، فتبقى قيمة التداول كما هي
  bar.volume = Math.round((bar.volume || 0) / k);
}

/**
 * يلغي في المكان كل تعديل لا يقابله قفزة في السعر الأصلي، ثم يعيد إلى مقياس جاراتها
 * أي شمعة انفردت بمقياس غيرها (جلسة 21 سبتمبر 2026 في «هيبكو»).
 * @param {object[]} bars شموع معدَّلة بالتجزئة
 * @param {object[]} raw  شموع الفترة نفسها بالسعر الأصلي
 * @returns {{ date: string, factor: number }[]} ما أُلغي
 */
export function undoFalseAdjustments(bars, raw) {
  const original = new Map((raw || []).map((b) => [b.time, b]));
  const day = (t) => new Date((t + 3 * 3600) * 1000).toISOString().slice(0, 10);
  const undone = [];

  // تُجمع الأحداث أولًا من السلسلة كما جاءت قبل تعديل أي شيء
  const steps = [];
  for (let i = 1; i < bars.length; i++) {
    if (!beyondLimit(bars[i].open, bars[i - 1].close)) continue;
    const a = original.get(bars[i - 1].time);
    const b = original.get(bars[i].time);
    if (!a || !b || beyondLimit(b.open, a.close) || beyondLimit(b.close, a.close)) continue;
    const k = a.close / bars[i - 1].close / (b.close / bars[i].close);
    if (Math.abs(k - 1) > 0.05) steps.push({ index: i, k });
  }
  for (const { index, k } of steps) {
    for (let i = 0; i < index; i++) rescale(bars[i], k);
    undone.push({ date: day(bars[index].time), factor: +k.toFixed(4) });
  }

  for (let i = 1; i < bars.length - 1; i++) {
    const into = bars[i].open / bars[i - 1].close;
    const out = bars[i + 1].open / bars[i].close;
    if (!beyondLimit(into, 1) || !beyondLimit(out, 1) || Math.abs(into * out - 1) > 0.03) continue;
    rescale(bars[i], out);
    undone.push({ date: day(bars[i].time), factor: +out.toFixed(4), single: true });
  }
  return undone;
}

/** يجمع الأيام في أسابيع (من الأحد) أو شهور بتوقيت القاهرة */
export function groupDays(bars, tf) {
  const out = [];
  let last = null;
  for (const b of bars) {
    const d = new Date((b.time + 3 * 3600) * 1000);
    // 1 يناير 1970 خميس، فإضافة 4 تجعل بداية كل أسبوع الأحد
    const key = tf === '1mo' ? d.getUTCFullYear() * 12 + d.getUTCMonth() : Math.floor((cairoDay(b.time) + 4) / 7);
    if (key !== last) {
      out.push({ ...b });
      last = key;
      continue;
    }
    const g = out[out.length - 1];
    g.high = Math.max(g.high, b.high);
    g.low = Math.min(g.low, b.low);
    g.close = b.close;
    g.volume += b.volume || 0;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* تصحيح أحجام المزوّد الأساسي عند الأحجام المليارية                     */
/* ------------------------------------------------------------------ */

/* المزوّد الأساسي يُسقط 2^30 سهم (1.07 مليار) من حجم الجلسة التي تتجاوزها:
 * «المطورون العرب» يوم 21 ديسمبر 2026 جاء 493 مليونًا وحجمه 1,567 مليونًا.
 * والأسبوعي والشهري يرثان الخطأ. */
const HUGE_VOLUME = 2 ** 28;

/** هل السهم من أصحاب الأحجام الضخمة؟ وحده يُسأل عنه المصدر الثاني، لا السوق كله */
export function needsVolumeCheck(bars) {
  return (bars || []).slice(-500).some((b) => b.volume >= HUGE_VOLUME);
}

const cairoDay = (t) => Math.floor((t + 3 * 3600) / 86400);

/**
 * يصحّح في المكان حجم كل شمعة تخالف مجموع أيامها في المصدر الثاني بأكثر من 20%.
 * تُقاس المخالفة على النسبة المعتادة حول الشمعة (وسيط 31 شمعة)، لأن المصدرين قد
 * يعدّلان الأحجام القديمة للتقسيمات بنسبتين مختلفتين وليس ذلك خطأً.
 * @param {object[]} bars  شموع يومية أو أسبوعية أو شهرية
 * @param {object[]} daily شموع يومية من المصدر الثاني
 * @returns {number} عدد ما صُحِّح
 */
export function repairVolumes(bars, daily) {
  if (!bars?.length || !daily?.length) return 0;
  const ref = daily.map((b) => [cairoDay(b.time), b.volume || 0]);
  const isDaily = (medianGap(bars) || 86400) < 4 * 86400;
  const sums = [];
  let j = 0;
  for (let i = 0; i < bars.length; i++) {
    const from = cairoDay(bars[i].time);
    // اليومي يومه وحده: يوم غائب عن المزوّد الأساسي لا يُضاف حجمه إلى الجلسة السابقة
    const to = isDaily ? from + 1 : i + 1 < bars.length ? cairoDay(bars[i + 1].time) : Infinity;
    while (j < ref.length && ref[j][0] < from) j++;
    // شمعة تسبق أول يوم في المصدر الثاني: مجموعها ناقص فلا يُقارن به
    let sum = ref[0][0] > from ? NaN : 0;
    for (; j < ref.length && ref[j][0] < to; j++) sum += ref[j][1];
    sums.push(sum);
  }
  const ratio = bars.map((b, i) => (sums[i] > 0 && b.volume > 0 ? b.volume / sums[i] : null));
  let fixed = 0;
  bars.forEach((b, i) => {
    if (!(sums[i] > 0)) return;
    const near = ratio.slice(Math.max(0, i - 15), i + 16).filter((r) => r != null).sort((a, c) => a - c);
    if (near.length < 5) return;
    const mid = near[near.length >> 1];
    // التقريب إلى 1 حين يتفق المصدران عادةً، فيخرج الحجم المعلن بلا كسور
    const want = Math.round(sums[i] * (Math.abs(mid - 1) < 0.02 ? 1 : mid));
    if (Math.abs(b.volume - want) > 0.2 * want) {
      b.volume = want;
      fixed++;
    }
  });
  return fixed;
}
