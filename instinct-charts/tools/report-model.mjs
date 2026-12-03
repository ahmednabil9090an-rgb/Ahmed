/*
 * نموذج تقرير السهم
 *
 * يجمع كل تحليلات البرنامج لسهم واحد في كائن واحد، ولا يرسم شيئًا. الفصل
 * مقصود: ما يُحسب هنا يُختبر ويُقرأ، وما يُرسم في ملف آخر يُراجَع بالعين.
 *
 * قاعدتان تحكمان كل ما فيه:
 *  1) التحليل على الجلسات المقفولة فقط. شمعة اليوم أثناء الجلسة جزئية —
 *     أعلاها وأدناها وحجمها ناقصة — فبناء خطة عليها يبني على رقم سيتغيّر.
 *     وتُعرض منفصلةً باسمها: «السعر الآن».
 *  2) كل نسبة تحقّق تأتي بمجال ثقتها. «٥٠٪» من اثنتي عشرة حالة ليست
 *     «٥٠٪»؛ هي «بين ٢٥ و٧٥».
 */

import { analyze } from '../www/js/ict.js';
import { findConfluence } from '../www/js/confluence.js';
import { buildPlan } from '../www/js/strategy.js';
import { backtestPlan } from '../www/js/backtest.js';
import { analyzeLiquidity } from '../www/js/liquidity.js';
import { studyBehavior } from '../www/js/behavior.js';
import { analyzeMoneyFlow, adLine } from '../www/js/moneyflow.js';
import { computeTrend, BARS_PER_MONTH } from '../www/js/trend.js';
import { fixedRangeProfile, profileNodes } from '../www/js/vprofile.js';
import { buildRow } from '../www/js/scanner.js';
import { computeFundamentals, hasInput } from '../www/js/fundamentals.js';
import { MARKETS } from '../www/js/symbols.js';
import { estimateFairValue } from '../www/js/fairvalue.js';
import { assessSwing, withPattern } from '../www/js/swing.js';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as I from '../www/js/indicators.js';

const CAIRO = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function cairoNow(at = new Date()) {
  const p = Object.fromEntries(CAIRO.formatToParts(at).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: +p.hour * 60 + +p.minute,
    weekday: p.weekday,
    stamp: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`,
  };
}

const dstr = (t) => new Date(t * 1000).toISOString().slice(0, 10);

/** فاصل ثقة ويلسون ٩٥٪ لنسبة k من n */
export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const a = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - a) / d), Math.min(1, (c + a) / d)];
}

async function getJson(base, path, { waitBuild = false } = {}) {
  /* مؤشر السوق المحسوب يُبنى على الخادم في الخلفية عند أول طلب (مئة وثمانية
   * وعشرون طلبًا)، ويردّ «قيد البناء» حتى يجهز. فيُنتظر بدل أن يُسقَط القسم
   * الذي يعتمد عليه، وبحدّ أقصى حتى لا يتعلّق التقرير إلى ما لا نهاية. */
  const deadline = Date.now() + 120_000;
  for (;;) {
    const res = await fetch(base + path);
    const d = await res.json();
    if (!d.error) return d;
    if (waitBuild && /قيد البناء/.test(d.error) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 4000));
      continue;
    }
    throw new Error(d.error);
  }
}

/** هل افتتاح هذه السلسلة مصطنع (يساوي إغلاق الأمس)؟ */
function syntheticOpen(bars) {
  let same = 0;
  let n = 0;
  for (let i = Math.max(1, bars.length - 250); i < bars.length; i++) {
    n++;
    if (Math.abs(bars[i].open - bars[i - 1].close) / bars[i - 1].close < 0.0015) same++;
  }
  return n ? same / n >= 0.9 : false;
}

function nameOf(symbol) {
  for (const m of MARKETS) for (const it of m.items) if (it.symbol === symbol) return it.ar;
  return symbol;
}

/**
 * @param base    عنوان الخادم المحلي
 * @param symbol  الرمز
 * @param manual  أرقام مالية يدخلها المستخدم: { eps, bvps, dps, asOf }
 */
export async function buildModel(base, symbol, manual = {}) {
  const now = cairoNow();
  const [dailyRaw, weeklyRaw] = await Promise.all([
    getJson(base, `/api/chart?symbol=${encodeURIComponent(symbol)}&tf=1d`),
    getJson(base, `/api/chart?symbol=${encodeURIComponent(symbol)}&tf=1wk`).catch(() => null),
  ]);

  const all = dailyRaw.bars;
  const lastBar = all[all.length - 1];
  const tradingDay = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'].includes(now.weekday);
  const isEgx = /\.CA$/i.test(symbol);
  // الجلسة مفتوحة حتى الثانية والنصف، واللقطة مؤجّلة ربع ساعة
  const sessionOpen = isEgx && tradingDay && now.minutes >= 10 * 60 && now.minutes < 14 * 60 + 45;
  const livePartial = sessionOpen && dstr(lastBar.time) === now.date;

  const bars = livePartial ? all.slice(0, -1) : all;
  const live = livePartial ? lastBar : null;
  if (bars.length < 120) throw new Error('التاريخ المتاح أقصر من أن يُحلَّل');

  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const meta = dailyRaw.meta || {};
  const currency = meta.currency || (isEgx ? 'EGP' : '');

  /* ---------------- التحليل ---------------- */
  const A = analyze(bars);
  const wBars = weeklyRaw?.bars?.length > 60 ? weeklyRaw.bars : null;
  const WA = wBars ? analyze(wBars) : null;
  const conf = findConfluence(bars, A, { intraday: false });
  const htf = { '1d': A, ...(WA ? { '1wk': WA } : {}) };
  const plan = buildPlan(bars, A, htf, conf);
  const bt = backtestPlan(bars);
  const liq = analyzeLiquidity(bars, { symbol, currency });
  const beh = studyBehavior(bars);
  const mf = analyzeMoneyFlow(bars);
  const row = buildRow(symbol, nameOf(symbol), { bars, meta }, { withBacktest: true, withConfluence: true });

  /* ---------------- عوائد ومخاطر ---------------- */
  const cl = bars.map((b) => b.close);
  const ret = (n) => (cl.length > n ? (last.close / cl[cl.length - 1 - n] - 1) * 100 : null);
  const yr = bars.slice(-252);
  const hi52 = Math.max(...yr.map((b) => b.high));
  const lo52 = Math.min(...yr.map((b) => b.low));
  const rets = [];
  for (let i = 1; i < cl.length; i++) rets.push(Math.log(cl[i] / cl[i - 1]));
  const rYear = rets.slice(-252);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => {
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
  };
  const atrArr = I.atr(bars, 14);
  const atrNow = atrArr[atrArr.length - 1];

  // أقصى هبوط من قمّة إلى قاع خلال السنة
  let peak = -Infinity;
  let maxDd = 0;
  for (const b of yr) {
    peak = Math.max(peak, b.close);
    maxDd = Math.min(maxDd, (b.close / peak - 1) * 100);
  }

  /* ---------------- مقارنة بالسوق: بيتا وقوة نسبية ---------------- */
  let vsMarket = null;
  if (isEgx) {
    try {
      const idx = await getJson(base, `/api/chart?symbol=EGX-EW&tf=1d`, { waitBuild: true });
      let ib = idx.bars;
      if (livePartial && dstr(ib[ib.length - 1].time) === now.date) ib = ib.slice(0, -1);
      const imap = new Map(ib.map((b) => [b.time, b.close]));
      const pairs = [];
      for (let i = Math.max(1, bars.length - 252); i < bars.length; i++) {
        const a0 = imap.get(bars[i - 1].time);
        const a1 = imap.get(bars[i].time);
        if (a0 && a1) pairs.push([Math.log(a1 / a0), Math.log(bars[i].close / bars[i - 1].close)]);
      }
      if (pairs.length >= 120) {
        const mx = mean(pairs.map((p) => p[0]));
        const my = mean(pairs.map((p) => p[1]));
        let cxy = 0;
        let vx = 0;
        let vy = 0;
        for (const [x, y] of pairs) {
          cxy += (x - mx) * (y - my);
          vx += (x - mx) ** 2;
          vy += (y - my) ** 2;
        }
        const idxRet = (n) => (ib.length > n ? (ib[ib.length - 1].close / ib[ib.length - 1 - n].close - 1) * 100 : null);
        vsMarket = {
          beta: cxy / vx,
          corr: cxy / Math.sqrt(vx * vy),
          sample: pairs.length,
          // نقص أحد الطرفين يعني «غير متاح» لا صفرًا
          rel: Object.fromEntries([21, 63, 126].map((n) => [n, ret(n) == null || idxRet(n) == null ? null : ret(n) - idxRet(n)])),
          marketRet: { 21: idxRet(21), 63: idxRet(63), 126: idxRet(126) },
        };
      }
    } catch {
      /* المؤشر المحسوب غير متاح — يُترك القسم */
    }
  }

  /* ---------------- الاتجاه ---------------- */
  const bpm = BARS_PER_MONTH['1d'];
  const trends = [60, 120, 250].map((w) => ({ window: w, ...computeTrend(bars, { window: Math.min(w, bars.length), barsPerMonth: bpm }) }));
  const trendWeekly = wBars ? computeTrend(wBars, { window: Math.min(100, wBars.length), barsPerMonth: BARS_PER_MONTH['1wk'] }) : null;
  const ema = { 20: I.ema(cl, 20), 50: I.ema(cl, 50), 200: I.ema(cl, 200) };
  const at = (arr) => arr[arr.length - 1];
  const rsiArr = I.rsi(cl, 14);

  /* ---------------- ملف الأحجام ---------------- */
  const profile = fixedRangeProfile(bars, { from: Math.max(0, bars.length - 120), to: bars.length - 1, bins: 48 });
  const nodes = profileNodes(profile, { topN: 3 });

  /* ---------------- المالي ---------------- */
  const priceNow = live ? live.close : last.close;
  const fund = hasInput(manual) ? computeFundamentals(priceNow, manual) : null;

  /* ---------------- القيمة العادلة والسوينج: نفس وحدتَي التطبيق بلا نسخة ثانية ---------------- */
  let fair = { ok: false, reason: 'لا قوائم مالية لهذا الرمز' };
  let fundaAt = null;
  let funda = null;
  try {
    funda = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../www/data/fundamentals.json', import.meta.url)), 'utf8'));
  } catch {
    fair = { ok: false, reason: 'ملف القوائم المالية غير موجود — شغّل tools/build-fundamentals.mjs' };
  }
  if (funda) {
    fundaAt = funda.generatedAt;
    const rec = funda.stocks?.[symbol];
    // خطأ المقدِّر نفسه يظهر باسمه: لا يُنسب إلى ملف مفقود
    if (rec) {
      try {
        fair = estimateFairValue(rec, priceNow, funda.market);
      } catch (e) {
        fair = { ok: false, reason: 'تعذّر حساب القيمة العادلة: ' + e.message };
      }
    } else if (isEgx) fair = { ok: false, reason: 'المصدر لا يغطّي هذا السهم، فلا قوائم يُبنى عليها تقدير' };
  }
  const swing = withPattern(assessSwing({ bars, symbol, plan, bt, row }), beh);

  return {
    symbol,
    name: nameOf(symbol),
    currency,
    generatedAt: now.stamp,
    isEgx,
    sessionOpen,
    livePartial,
    syntheticOpen: syntheticOpen(bars),
    meta,
    bars,
    weeklyBars: wBars,
    live,
    last,
    prev,
    priceNow,
    A,
    WA,
    conf,
    plan,
    bt,
    liq,
    beh,
    mf,
    row,
    stats: {
      r5: ret(5), r21: ret(21), r63: ret(63), r126: ret(126), r252: ret(252),
      hi52, lo52,
      fromHigh: (last.close / hi52 - 1) * 100,
      fromLow: (last.close / lo52 - 1) * 100,
      rangePos: hi52 > lo52 ? ((last.close - lo52) / (hi52 - lo52)) * 100 : null,
      volAnnual: sd(rYear) * Math.sqrt(252) * 100,
      volDaily: sd(rYear.slice(-60)) * 100,
      atr: atrNow,
      atrPct: (atrNow / last.close) * 100,
      maxDd,
      dayChange: (last.close / prev.close - 1) * 100,
    },
    vsMarket,
    trends,
    trendWeekly,
    ema: { e20: at(ema[20]), e50: at(ema[50]), e200: at(ema[200]), series: ema },
    rsi: { now: at(rsiArr), series: rsiArr },
    profile,
    nodes,
    adSeries: adLine(bars),
    fund,
    fair,
    fundaAt,
    swing,
    manual,
  };
}
