/*
 * ماسح الفرص: يمرّ على كل الأدوات ويلخّص صفقة كل واحدة في سطر واحد
 * يُقرأ بنظرة: «من كذا إلى كذا».
 *
 * «من» = منطقة الدخول.  «إلى» = مدى الهدف الأول.
 * ومعهما الوقف، وبُعد الدخول عن السعر، ونسبة تحقّق الهدف تاريخيًا.
 *
 * المسح عملية ثقيلة نسبيًا (تحليل كامل + اختبار تاريخي لكل أداة)، لذلك
 * يسلّم نتائجه تباعًا ويفسح المجال للمتصفح بين كل دفعة حتى لا تتجمّد الواجهة.
 */

import { analyze } from './ict.js';
import { buildPlan } from './strategy.js';
import { backtestPlan } from './backtest.js';
import { analyzeLiquidity } from './liquidity.js';
import { findConfluence } from './confluence.js';
import { assessSwing } from './swing.js';
import { ema } from './indicators.js';

/*
 * شروط «المنطقة القوية»: سهم واقف الآن عند مستوى اجتمعت عنده عدة أسباب، وسبق أن ارتدّ منه
 * أكثر مما كُسر. (تسمّى في الشيفرة isReal لتوافق ما سبق، وتُعرض للمستخدم «منطقة قوية».)
 *
 * تنبيه صريح من الاختبار الرجعي (tools/validate-scanner.mjs، نحو 9 آلاف صفقة محاكاة بلا نظر
 * للمستقبل): هذه الشروط لم تتفوق على الخطة العادية، بل كانت أسوأ — رابحة 37–44٪ لا 55٪، ووقف
 * ضُرب في 54–57٪. قوة المنطقة وعدد التقاءاتها وعدد لمساتها كلها ارتبطت عكسيًا بالنتيجة.
 * فلا تُعرض بوصفها «فرصة حقيقية»، والتصفية الأنظف تاريخيًا هي CLEAN أدناه.
 */
export const REAL = {
  minStrength: 60, // قوة منطقة الالتقاء
  minFactors: 3, // عدد الأسباب المستقلة
  minTouches: 3, // لا حكم على منطقة لم تُختبر
  minBounceRate: 0.6, // ارتدّ منها أكثر مما كُسرت
  minRR: 1.5, // عائد يستحق المخاطرة
  minAdtv: 1e6, // سيولة تسمح بالدخول والخروج
  nearAtr: 0.5, // «واقف عندها» = داخلها أو على بعد نصف مدى يومي
};

/**
 * «الخطة الأنظف»: ما أظهره الاختبار الرجعي أقلّ سوءًا، لا أكثر.
 *  • فوق متوسط 200 يومًا: الخطط تحت المتوسط خسرت أكثر (−0.34٪ عن السوق في 10 جلسات، t=−4.4)
 *  • عائد/مخاطرة ≥ 2: الوحيد الذي بلغت فيه الصفقة المحاكاة حدّ التعادل (R ≈ +0.01) بينما
 *    متوسط كل الخطط −0.16R. ثباته عبر ثلاثة أثلاث الزمن: −0.11 / +0.05 / +0.02 — أي تعادل
 *    لا ميزة مثبتة.
 * هذا فلتر لتجنّب الأسوأ وليس وعدًا بربح؛ الأرقام تتجدد بتشغيل أداة الاختبار.
 */
export const CLEAN = { minRR: 2, trendEma: 200 };

/** نتيجة الاختبار الرجعي بالأرقام، تُعرض كما هي في الواجهة */
export const HISTORY = {
  trades: 9260,
  all: { r: -0.16, win: 54 },
  clean: { r: 0.01, win: 47, n: 1058 },
  strong: { win: 39, stop: 54 },
};

/**
 * مدة الاحتفاظ المعتادة بلغة الأسابيع. الأسبوع في البورصة المصرية خمس جلسات (الأحد–الخميس).
 * المدة = وسيط الجلسات التي احتاجتها خطط هذا السهم السابقة لبلوغ هدفها الأول، فهي ما حدث
 * تاريخيًا لا وعد بما سيحدث.
 */
/** «جلسة واحدة»، «جلستان»، «3 جلسات»… «11 جلسة»: الجمع العربي الصحيح للعدد */
export function sessionsAr(n) {
  if (n === 1) return 'جلسة واحدة';
  if (n === 2) return 'جلستان';
  return n <= 10 ? `${n} جلسات` : `${n} جلسة`;
}

export function holdWindow(sessions) {
  if (sessions == null || !isFinite(sessions)) return null;
  const n = Math.round(sessions);
  const at = `نحو ${sessionsAr(n)}`;
  if (n < 5) return { sessions: n, band: 'under-week', label: `أقل من أسبوع (${at})`, fitsTwoWeeks: true };
  if (n <= 10) return { sessions: n, band: 'one-two-weeks', label: `أسبوع إلى أسبوعين (${at})`, fitsTwoWeeks: true };
  if (n <= 20) return { sessions: n, band: 'two-four-weeks', label: `أسبوعان إلى أربعة (${at})`, fitsTwoWeeks: false };
  return { sessions: n, band: 'long', label: `أكثر من شهر (${at})`, fitsTwoWeeks: false };
}

/** ملخّص السوينج لسطر الفرصة: الحكم + المدة المعتادة + هل تقع في أسبوع–أسبوعين */
export function swingSummary(res, medianBars) {
  if (!res?.ok) return null;
  const hold = holdWindow(medianBars);
  const level = res.verdict.level;
  const label =
    level === 'yes' ? 'تنفع سوينج'
    : level === 'caution' ? 'تنفع سوينج بحذر'
    : res.verdict.kind === 'method' ? 'لا تناسب خطة التطبيق'
    : 'لا تنفع سوينج';
  return {
    level,
    label,
    tone: res.verdict.tone,
    blockers: res.blockers,
    caution: res.items.filter((i) => i.status === 'warn' || i.status === 'fail').map((i) => i.label),
    hold,
    // «أسبوع–أسبوعين» تحتاج مدة معروفة ضمن عشر جلسات وحكمًا غير سلبي
    fit: level !== 'no' && !!hold?.fitsTwoWeeks,
  };
}

/** يبني سطر الفرصة لأداة واحدة */
export function roundSmart(p) {
  if (p == null || !isFinite(p)) return null;
  const a = Math.abs(p);
  if (a >= 100) return +p.toFixed(2);
  if (a >= 1) return +p.toFixed(3);
  return +p.toFixed(4);
}

/** منطقة الدعم التي يقف عندها السعر الآن (داخلها أو على بعد نصف مدى يومي)، أو null */
export function currentZone(plan, conf) {
  if (!conf || !plan?.ok) return null;
  const side = plan.direction === 'long' ? conf.supports : conf.resistances;
  const tol = (plan.atr || 0) * REAL.nearAtr;
  return side.find((z) => plan.price >= z.low - tol && plan.price <= z.high + tol) || null;
}

/**
 * الصفقة تُبنى من المستوى الذي يقف عنده السعر الآن.
 *
 * الخطة العامة تفترض عودة السعر إلى منطقة ارتداد مثالية قد تكون بعيدة،
 * أما الفرصة الحقيقية فمعناها أن السهم عند مستوى مثبت هذه اللحظة. فلا
 * معنى لأن نقول «واقف على دعم 134» ثم «ادخل من 118» — الدخول من هنا،
 * والوقف خلف المستوى، والهدف أول مستوى بعده.
 *
 * دالة واحدة يستعملها الماسح (قائمة الفرص) ولوحة التحليل والرسم والحاسبة،
 * فلا تختلف أرقام السهم الواحد بين مكان وآخر.
 *
 * @returns {null | { zone, entryLow, entryHigh, stop, target, target2, rr }}
 *   null إن لم يكن السعر عند دعم أو لم يوجد هدف معقول خلفه.
 */
export function zoneTrade(plan, conf, zone = currentZone(plan, conf)) {
  if (!zone || !plan?.ok) return null;
  const long = plan.direction === 'long';
  const pad = (plan.atr || 0) * 0.4;
  const zEntry = (zone.low + zone.high) / 2;
  const zStop = long ? zone.low - pad : zone.high + pad;

  // الهدف: أول هدف في الخطة يقع خلف المستوى، وإلا أقرب منطقة مقابلة
  const beyond = (p) => (long ? p > zone.high : p < zone.low);
  const opposite = (long ? conf.resistances : conf.supports).filter((z) => beyond((z.low + z.high) / 2));
  opposite.sort((a, b) => (long ? a.low - b.low : b.high - a.high));
  const zoneTarget = (z) => ({ low: z.low, high: z.high, price: (z.low + z.high) / 2, label: `منطقة التقاء بقوة ${z.strength}` });

  // نجمع كل الأهداف الممكنة ونأخذ الأقرب: امتداد فيبوناتشي لساق كبيرة
  // قد يبعد عشرات بالمئة، وهدف كهذا ليس صفقة ارتداد بل أمنية.
  const candidates = [];
  plan.targets.forEach((x) => {
    if (beyond(x.price)) candidates.push({ low: x.low, high: x.high, price: x.price, label: x.label });
  });
  if (opposite[0]) candidates.push(zoneTarget(opposite[0]));
  const maxMove = Math.max(0.3, ((plan.atr || 0) * 12) / zEntry); // سقف منطقي للحركة
  const dist = (c) => Math.abs(c.price - zEntry);
  const chosen =
    candidates.filter((c) => dist(c) / zEntry <= maxMove).sort((a, b) => dist(a) - dist(b))[0] || null;

  const risk = Math.abs(zEntry - zStop);
  if (!chosen || !(risk > 0)) return null;

  // الهدف الثاني: المستوى التالي خلف الأول — من أهداف الخطة أو مناطق المقاومة التالية.
  // للمعلومة وجني جزء ثانٍ؛ الصفقة وعائدها محسوبان على الأول كما اختُبرت.
  const past = (c) => (long ? c.low > chosen.high : c.high < chosen.low);
  const more = [...candidates, ...opposite.slice(1, 3).map(zoneTarget)].filter(past).sort((a, b) => dist(a) - dist(b));
  return {
    zone,
    entryLow: zone.low,
    entryHigh: zone.high,
    stop: zStop,
    target: chosen,
    target2: more[0] || null,
    rr: +(dist(chosen) / risk).toFixed(2),
  };
}

export function buildRow(symbol, name, data, { withBacktest = true, withConfluence = true } = {}) {
  const bars = data && data.bars;
  if (!bars || bars.length < 60) return null;

  const A = analyze(bars);
  if (!A.ok) return null;

  const conf = withConfluence ? findConfluence(bars, A, {}) : null;
  const plan = buildPlan(bars, A, {}, conf);
  if (!plan.ok || plan.direction === 'none') return null;
  if (!plan.entries.ideal || !plan.targets.length) return null;

  const t1 = plan.targets[0];
  const entryMid = (plan.entries.ideal.bottom + plan.entries.ideal.top) / 2;
  // صفقة حركتها أقل من 1٪ لا تستحق العرض: العمولات والفروق تأكلها
  if (!entryMid || Math.abs((t1.price - entryMid) / entryMid) * 100 < 1) return null;
  const bt = withBacktest ? backtestPlan(bars) : null;
  const liq = analyzeLiquidity(bars, { symbol, currency: data.meta?.currency });

  /* ---- هل السهم واقف الآن عند مستوى مثبت؟ ---- */
  const zone = currentZone(plan, conf);

  const adtv = liq.ok ? liq.avg20 : null;

  /* الصفقة من الدعم الحالي إن وُجد، وإلا الخطة العامة — بالدالة نفسها التي تعرضها لوحة التحليل */
  const zt = zoneTrade(plan, conf, zone);
  let entryLow = Math.min(plan.entries.ideal.bottom, plan.entries.ideal.top);
  let entryHigh = Math.max(plan.entries.ideal.bottom, plan.entries.ideal.top);
  let stop = plan.stop;
  let target = plan.targets[0];
  // الهدف الثاني خلف مدى الأول لا داخله (أهداف الخطة قد تتجاور فيقع الثاني داخل منطقة الأول)
  let target2 = plan.targets.slice(1).find((t) => t.price > plan.targets[0].high) || null;
  let rr = plan.rr.ideal;
  const fromZone = !!zt;
  if (zt) ({ entryLow, entryHigh, stop, target, target2, rr } = zt);

  const isReal =
    !!zone &&
    fromZone &&
    zone.strength >= REAL.minStrength &&
    zone.catCount >= REAL.minFactors &&
    zone.reaction.touches >= REAL.minTouches &&
    zone.reaction.rate >= REAL.minBounceRate &&
    (rr ?? 0) >= REAL.minRR &&
    // المعادن تُقاس بالعقود فلا يصح قياس سيولتها بحدّ نقدي
    (liq.unit !== 'currency' || (adtv ?? 0) >= REAL.minAdtv);

  /* الاتجاه: السعر فوق متوسط 200 يومًا؟ (null إن قلّت الشموع عن 200 فلا حكم) */
  let aboveTrend = null;
  if (bars.length >= CLEAN.trendEma + 5) {
    const e = ema(bars.map((b) => b.close), CLEAN.trendEma);
    const last = e[bars.length - 1];
    aboveTrend = Number.isFinite(last) ? bars[bars.length - 1].close > last : null;
  }
  const isClean = aboveTrend === true && (rr ?? 0) >= CLEAN.minRR;

  const entryMidFinal = (entryLow + entryHigh) / 2;

  // ترتيب الفرص الحقيقية: قوة المستوى، ثم سجل ارتداده، ثم العائد
  const quality = zone
    ? Math.round(
        zone.strength * 0.5 + zone.reaction.rate * 100 * 0.3 + (Math.min(rr ?? 0, 5) / 5) * 100 * 0.2
      )
    : 0;

  // الماسح شراء فقط: الخطة تُرجع direction = 'none' لكل بنية غير صاعدة،
  // والصف يُهمَل أعلاه، فلا تصل إلى هنا إلا فرص الشراء.
  const out = {
    zone: zone
      ? {
          low: zone.low,
          high: zone.high,
          strength: zone.strength,
          factors: zone.catCount,
          bounces: zone.reaction.bounces,
          touches: zone.reaction.touches,
          rate: zone.reaction.rate,
          topFactors: zone.factors.slice(0, 3).map((f) => f.label),
        }
      : null,
    isReal,
    isClean,
    aboveTrend,
    quality,
    symbol,
    name,
    currency: data.meta?.currency,
    price: plan.price,
    direction: plan.direction,
    side: plan.sideWord,
    entryLow: roundSmart(entryLow),
    entryHigh: roundSmart(entryHigh),
    targetLow: roundSmart(target.low),
    targetHigh: roundSmart(target.high),
    target2: target2 ? roundSmart(target2.price) : null,
    stop: roundSmart(stop),
    rr,
    tradeFromZone: fromZone,
    confidence: plan.confidence,
    distancePct: ((entryMidFinal - plan.price) / plan.price) * 100,
    sessions: plan.atr ? Math.abs(entryMidFinal - plan.price) / plan.atr : null,
    atrPct: plan.atr && plan.price ? (plan.atr / plan.price) * 100 : null,
    inside: plan.price >= entryLow && plan.price <= entryHigh,
    movePct: ((target.price - entryMidFinal) / entryMidFinal) * 100,
    hitRate: bt && bt.ok && bt.enough && bt.targets[0] ? bt.targets[0].rate : null,
    hitSample: bt && bt.ok && bt.enough && bt.targets[0] ? bt.targets[0].sample : null,
    reachRate: bt && bt.ok && bt.enough ? bt.entryReach.rate : null,
    liquidityTrend: liq.ok ? liq.trend.direction : null,
    adtv: liq.ok ? liq.avg20 : null,
  };

  /* السوينج يُقاس على الشموع اليومية وبخطة هذا السهم التاريخية، فلا معنى له بلا اختبار تاريخي */
  if (bt) {
    try {
      const sw = assessSwing({ bars, symbol, plan, bt, row: out });
      out.swing = swingSummary(sw, bt.ok ? bt.targets?.[0]?.medianBars : null);
    } catch {
      out.swing = null;
    }
  }
  return out;
}

/**
 * يمسح قائمة أدوات.
 * @param getSeries  دالة تُرجع بيانات الأداة (من الشبكة أو من اللقطة)
 */
export async function scanAll(items, getSeries, { tf = '1d', withBacktest = true, withConfluence = true, onProgress, signal } = {}) {
  const rows = [];
  let done = 0;

  for (const it of items) {
    if (signal && signal.aborted) break;
    try {
      const data = await getSeries(it.symbol, tf);
      const row = buildRow(it.symbol, it.ar || it.symbol, data, { withBacktest, withConfluence });
      if (row) rows.push(row);
    } catch {
      /* أداة تعذّر جلبها — نتخطاها بهدوء */
    }
    done++;
    if (onProgress) onProgress(done, items.length, rows.length);
    // نفسح المجال للمتصفح كي يبقى التمرير والضغط سلسين أثناء المسح
    if (done % 3 === 0) await new Promise((r) => setTimeout(r, 0));
  }

  return rows;
}

/**
 * الفرص القريبة: دخول قريب وهدف يتلمس — جدول «يوم أو يومين» و«سوينج».
 *
 * القواعد كلها من محاكاة تاريخية بلا نظر للمستقبل (2018–2026، كل 5 جلسات، أسهم سائلة):
 *   • الدخول = أعلى منطقة الشراء، أو السعر الحالي إن كان داخلها. الشراء من منتصف المنطقة
 *     كان أسوأ بوضوح (−0.24R إلى −0.31R مقابل −0.08R إلى −0.12R حين يكون السعر داخلها):
 *     الأمر الأعمق لا يتنفّذ إلا والسعر يضعف، فيضرب الوقف أكثر.
 *   • الأمر البعيد نادرًا ما يتنفّذ: أوامر على بعد 1–4 جلسات اتنفّذت 8٪ فقط من المرات.
 *     فالدخول هنا على بعد 3٪ تحت السعر على الأكثر.
 *   • الهدف = بداية مدى الهدف الأول (أول رقم يتلمس)، والمكسب حتاه ≥ الخسارة حتى الوقف.
 *   • «يوم أو يومين» = الهدف في حدود 1.5 من متوسط مدى الجلسة؛ أبعد من ذلك حتى 8٪ = «سوينج».
 * لا شيء من هذا يثبت ربحًا: النتيجة قريبة من التعادل (انظر NEAR_HISTORY).
 */
export const NEAR = {
  maxDistPct: 3, // أعلى منطقة الشراء على بعد 3٪ تحت السعر على الأكثر
  minRatio: 1, // المكسب حتى بداية الهدف الأول ≥ الخسارة حتى الوقف
  maxLossPct: 5,
  maxGainPct: 8,
  dayReachAtr: 1.5, // هدف في حدود مدى جلسة ونصف = يوم أو يومين
  maxT2Pct: 12, // الهدف الثاني يُعرض فقط إن كان قريبًا
  minHit: 0.35, // السهم بلغ هدفه الأول في أكثر من ثلث خططه السابقة
  minHitSample: 8,
  minAdtv: 5e6,
};

/** نتيجة المحاكاة لهذه القاعدة بالأرقام، تُعرض كما هي (tgt/stop = نسبة الصفقات المنفّذة) */
export const NEAR_HISTORY = {
  since: 2018,
  all: { tgt: 38, stop: 54, r: -0.11 },
  above200: { tgt: 44, stop: 45, r: 0.05 },
  farFill: 8,
};

/** صفقة قريبة لسطر الجدول، أو null إن لم تستوفِ الشروط */
export function nearTrade(r, o = NEAR) {
  if (!r || r.direction !== 'long' || !(r.price > 0)) return null;
  if (r.currency === 'EGP' && !((r.adtv ?? 0) >= o.minAdtv)) return null;
  const low = Math.min(r.entryLow, r.entryHigh);
  const top = Math.max(r.entryLow, r.entryHigh);
  const inside = r.price >= low && r.price <= top;
  const distPct = ((r.price - top) / r.price) * 100; // موجب = السعر فوق المنطقة
  if (!inside && distPct > o.maxDistPct) return null;
  const entry = Math.min(r.price, top);
  const t1 = r.targetLow;
  const gainPct = (t1 / entry - 1) * 100;
  const lossPct = (1 - r.stop / entry) * 100;
  if (!(lossPct > 0) || !(gainPct >= o.minRatio * lossPct)) return null;
  if (lossPct > o.maxLossPct || gainPct > o.maxGainPct) return null;
  if (!(r.hitRate >= o.minHit && r.hitSample >= o.minHitSample)) return null;
  const reach = r.atrPct > 0 ? gainPct / r.atrPct : null;
  const kind = reach != null && reach <= o.dayReachAtr ? 'day' : 'swing';
  if (kind === 'swing' && r.swing?.level === 'no') return null;
  const t2Pct = r.target2 != null ? (r.target2 / entry - 1) * 100 : null;
  return {
    kind,
    row: r,
    inside,
    distPct: Math.max(0, distPct),
    entry: roundSmart(entry),
    stop: r.stop,
    t1,
    t2: t2Pct != null && t2Pct > gainPct && t2Pct <= o.maxT2Pct ? r.target2 : null,
    gainPct,
    lossPct,
    hit: r.hitRate,
    hitSample: r.hitSample,
    above200: r.aboveTrend === true,
    hold: kind === 'swing' ? r.swing?.hold?.sessions ?? null : null,
  };
}

/** جدول الفرص القريبة: { day, swing }، فوق متوسط 200 أولًا (الأفضل تاريخيًا)، ثم سجل السهم */
export function pickNearTrades(rows, o = NEAR) {
  const all = (rows || []).map((r) => nearTrade(r, o)).filter(Boolean);
  const order = (a, b) => b.above200 - a.above200 || b.hit - a.hit || b.gainPct / b.lossPct - a.gainPct / a.lossPct;
  return {
    day: all.filter((x) => x.kind === 'day').sort(order),
    swing: all.filter((x) => x.kind === 'swing').sort(order),
  };
}

export const SORTS = {
  swing: {
    label: 'الأنسب للسوينج',
    fn: (a, b) => {
      const rank = (r) => (r.swing?.fit ? (r.swing.level === 'yes' ? 0 : 1) : 2);
      return rank(a) - rank(b) || (b.quality ?? 0) - (a.quality ?? 0);
    },
  },
  quality: {
    label: 'الأقوى تأكيدًا',
    fn: (a, b) => (b.quality ?? 0) - (a.quality ?? 0),
  },
  nearest: {
    label: 'الأقرب للدخول',
    fn: (a, b) => Math.abs(a.sessions ?? 99) - Math.abs(b.sessions ?? 99),
  },
  hit: {
    label: 'الأعلى تحقّقًا',
    fn: (a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1),
  },
  rr: {
    label: 'الأعلى عائدًا',
    fn: (a, b) => (b.rr ?? -1) - (a.rr ?? -1),
  },
  move: {
    label: 'الأكبر حركة',
    fn: (a, b) => Math.abs(b.movePct ?? 0) - Math.abs(a.movePct ?? 0),
  },
  liquidity: {
    label: 'الأعلى سيولة',
    fn: (a, b) => (b.adtv ?? 0) - (a.adtv ?? 0),
  },
};
