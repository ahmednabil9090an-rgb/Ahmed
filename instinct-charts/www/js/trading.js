/*
 * أدوات الصفقة: حجم المركز، متابعة الصفقة المفتوحة، وسجلّ النتائج.
 *
 * ثلاثة أسئلة يطرحها كل متداول ولا يجيب عنها الشارت:
 *   1) كم سهمًا أشتري؟  — الحجم يُشتق من الخسارة التي تتحمّلها لا من الحماس:
 *      خسارة الوقف = نسبة ثابتة من رأس المال، فيخرج عدد الأسهم من المسافة إلى الوقف.
 *   2) أين صفقتي الآن؟ — ربحها وخسارتها بوحدة المخاطرة (R)، وهل ضُرب الوقف أو بلغ هدفًا،
 *      وأين يُرفع الوقف.
 *   3) هل أنا رابح فعلًا؟ — نتائج الصفقات المغلقة بدلالتها الإحصائية لا بنسبة نجاح مجرّدة.
 *
 * قيود صريحة:
 *   • البرنامج شراء فقط، فالوقف دائمًا تحت الدخول.
 *   • العمولة تقديرية يعدّلها المستخدم: تختلف من شركة سمسرة إلى أخرى.
 *   • سعر الافتتاح لا يدخل أي حساب (مصطنع في بيانات البورصة المصرية)، فاكتشاف ضرب
 *     الوقف يعتمد على أدنى الجلسة وأعلاها، وسعر الخروج المفترض هو الوقف نفسه: وهذا
 *     تفاؤل لأن الفجوة قد تنفّذ الوقف أبعد من سعره. يُنبَّه إليه حيث يظهر.
 *   • جلسة الدخول نفسها لا تُفحص: أعلاها وأدناها قد يسبقان لحظة الدخول.
 */

export const DEFAULT_SETTINGS = {
  capital: 100000,
  riskPct: 1, // الخسارة المسموحة في الصفقة الواحدة كنسبة من رأس المال
  feePct: 0.2, // عمولة ورسوم الجانب الواحد، تقديرية
};

const num = (v) => (v == null || v === '' ? null : Number.isFinite(+v) ? +v : null);

/** مجال ويلسون لنسبة النجاح (95٪) */
export function wilson(k, n, z = 1.96) {
  if (!n) return { lo: 0, hi: 1 };
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { lo: Math.max(0, (c - m) / d), hi: Math.min(1, (c + m) / d) };
}

/**
 * يحسب عدد الأسهم المناسب.
 * @param p { capital, riskPct, feePct, entry, stop, targets:[{price}|number], adtv, atr, liqPct, lot }
 */
export function sizePosition(p) {
  const capital = num(p.capital);
  const riskPct = num(p.riskPct);
  const entry = num(p.entry);
  const stop = num(p.stop);
  const feePct = num(p.feePct) ?? DEFAULT_SETTINGS.feePct;
  const lot = Math.max(1, Math.floor(num(p.lot) ?? 1));

  if (!(capital > 0)) return { ok: false, reason: 'أدخل رأس المال' };
  if (!(riskPct > 0 && riskPct <= 100)) return { ok: false, reason: 'نسبة المخاطرة يجب أن تكون بين 0 و100٪' };
  if (!(entry > 0) || !(stop > 0)) return { ok: false, reason: 'أدخل سعر الدخول والوقف' };
  if (stop >= entry) return { ok: false, reason: 'الوقف يجب أن يكون تحت سعر الدخول (البرنامج شراء فقط)' };
  if (feePct < 0 || feePct > 5) return { ok: false, reason: 'العمولة خارج المعقول (0 إلى 5٪)' };

  const fee = feePct / 100;
  const riskAmount = (capital * riskPct) / 100;
  // خسارة السهم عند الوقف: فرق السعر + عمولة الشراء + عمولة البيع عند الوقف
  const perShareRisk = entry - stop + entry * fee + stop * fee;

  const floorLot = (x) => Math.floor(x / lot) * lot;
  const byRisk = floorLot(riskAmount / perShareRisk);
  const byCapital = floorLot(capital / (entry * (1 + fee)));
  const adtv = num(p.adtv);
  const liqPct = num(p.liqPct) ?? 1;
  const byLiq = adtv > 0 ? floorLot((adtv * (liqPct / 100)) / entry) : Infinity;

  const shares = Math.max(0, Math.min(byRisk, byCapital, byLiq));
  if (!(shares > 0) && byLiq === 0 && byRisk > 0 && byCapital > 0) {
    return { ok: false, reason: 'سيولة هذا السهم أقل من أن تسمح بمركز واحد بحجم اللوت (1٪ من متوسط التداول اليومي لا تشتري سهمًا)' };
  }
  if (!(shares > 0)) {
    return { ok: false, reason: 'رأس المال أو نسبة المخاطرة لا تكفي لشراء سهم واحد بهذا الوقف' };
  }
  const limitedBy = shares === byRisk ? 'risk' : shares === byCapital ? 'capital' : 'liquidity';

  const value = shares * entry;
  const actualRisk = shares * perShareRisk;
  const breakeven = (entry * (1 + fee)) / (1 - fee);

  const targets = (p.targets || [])
    .map((t) => num(typeof t === 'object' ? t?.price : t))
    .filter((t) => t > entry)
    .map((price) => {
      const gross = (price - entry) * shares;
      const cost = shares * (entry * fee + price * fee);
      const net = gross - cost;
      return { price, gross, cost, net, rNet: net / actualRisk, pct: (price / entry - 1) * 100 };
    });

  const warnings = [];
  const atr = num(p.atr);
  if (atr > 0 && entry - stop < atr) {
    warnings.push(`الوقف (${(entry - stop).toFixed(2)}) أضيق من الحركة اليومية المعتادة ${atr.toFixed(2)}: قد يضربه التذبذب العادي.`);
  }
  const feeShareOfRisk = ((entry + stop) * fee) / perShareRisk;
  if (feeShareOfRisk > 0.2) {
    warnings.push(`العمولة تأكل ${(feeShareOfRisk * 100).toFixed(0)}٪ من المخاطرة؛ الوقف قريب جدًا من الدخول.`);
  }
  if (limitedBy === 'liquidity') {
    warnings.push(`الحجم محدود بالسيولة (${liqPct}٪ من متوسط التداول اليومي) لا بالمخاطرة؛ المركز الأكبر يصعب الخروج منه.`);
  }
  if (limitedBy === 'capital') {
    warnings.push('الحجم محدود برأس المال المتاح، فالمخاطرة الفعلية أقل من المقصودة.');
  }
  if (targets.length && targets[0].rNet < 1.5) {
    warnings.push(`الهدف الأول يعطي ${targets[0].rNet.toFixed(2)}R بعد العمولة، وهو دون 1.5R: العائد لا يكافئ المخاطرة.`);
  }

  return {
    ok: true,
    shares,
    value,
    valuePct: (value / capital) * 100,
    riskAmount,
    actualRisk,
    actualRiskPct: (actualRisk / capital) * 100,
    perShareRisk,
    stopDistancePct: ((entry - stop) / entry) * 100,
    limitedBy,
    caps: { byRisk, byCapital, byLiq: Number.isFinite(byLiq) ? byLiq : null },
    breakeven,
    targets,
    warnings,
  };
}

/** يبني سجلّ صفقة جديدة من نتيجة الحساب */
export function openTrade({ symbol, entry, stop, targets, feePct, openedAt = Date.now() }, size) {
  if (!size?.ok) throw new Error('لا يمكن تسجيل صفقة بلا حجم محسوب');
  return {
    id: 't' + openedAt.toString(36) + Math.random().toString(36).slice(2, 6),
    symbol,
    entry: +entry,
    stop: +stop,
    targets: (targets || []).map(Number).filter((t) => t > entry),
    shares: size.shares,
    feePct: num(feePct) ?? DEFAULT_SETTINGS.feePct, // نفس التطبيع الذي استُعمل في الحساب
    riskAmount: size.actualRisk, // المخاطرة الأولية: مقام كل R لاحقًا
    openedAt,
    exit: null,
  };
}

/** بداية يوم (UTC) لوقت بالميلي ثانية، لمقارنتها بوقت الشمعة اليومية */
const dayStart = (ms) => Math.floor(ms / 86400e3) * 86400e3;

/**
 * حالة صفقة مفتوحة من الشموع اليومية.
 * @param trade سجلّ الصفقة
 * @param bars  شموع يومية مرتّبة تصاعديًا (time بالثواني)
 * @param opts  { atr, typicalDays, price }
 */
export function trackTrade(trade, bars, { atr = null, typicalDays = null, price = null } = {}) {
  if (!bars?.length) return { ok: false, reason: 'لا بيانات سعرية' };
  const fee = (num(trade.feePct) ?? DEFAULT_SETTINGS.feePct) / 100;
  const last = bars[bars.length - 1];
  const px = price ?? last.close;
  const R = trade.entry - trade.stop; // مخاطرة السهم بالسعر الصافي من العمولة
  const cutoff = dayStart(trade.openedAt) + 86400e3; // جلسة الدخول نفسها لا تُفحص
  const after = bars.filter((b) => b.time * 1000 >= cutoff);

  let stopHit = null;
  let highest = trade.entry;
  const reached = trade.targets.map(() => null);
  for (let i = 0; i < after.length; i++) {
    const b = after[i];
    highest = Math.max(highest, b.high);
    // الوقف أولًا عند التعارض في الجلسة نفسها: افتراض متحفظ لا متفائل
    if (stopHit == null && b.low <= trade.stop) {
      stopHit = { time: b.time, sameBarAsTarget: trade.targets.some((t) => b.high >= t) };
      break;
    }
    trade.targets.forEach((t, k) => {
      if (reached[k] == null && b.high >= t) reached[k] = b.time;
    });
  }
  const sessions = after.length;

  /* بعد لمس الوقف تُحسب النتيجة عند الوقف لا عند السعر الحالي: ارتداد السعر بعده
   * لا يُنقذ صفقة كان يجب أن تكون قد أُغلقت */
  const pxEff = stopHit ? trade.stop : px;
  const gross = (pxEff - trade.entry) * trade.shares;
  const cost = trade.shares * (trade.entry * fee + pxEff * fee);
  const pnl = gross - cost;
  const rNow = trade.riskAmount > 0 ? pnl / trade.riskAmount : null;

  const nextTarget = trade.targets.find((t, k) => reached[k] == null) ?? null;

  /* اقتراح رفع الوقف: قاعدة ميكانيكية لا توقّع.
   *   • بعد +1R يُنقل الوقف إلى التعادل (يغطّي العمولة): لا تتحوّل الرابحة إلى خاسرة.
   *   • بعد +2R يُتبع القمة بـ 2×ATR إن توافر ATR. */
  const breakeven = (trade.entry * (1 + fee)) / (1 - fee);
  let trail = null;
  const gainR = R > 0 ? (highest - trade.entry) / R : 0;
  if (!stopHit && R > 0) {
    if (gainR >= 2 && atr > 0) {
      const t = Math.max(breakeven, highest - 2 * atr);
      if (t > trade.stop) trail = { price: t, rule: `قمة الصفقة ${highest.toFixed(2)} ناقص ضعف الحركة اليومية (ATR ${atr.toFixed(2)})` };
    } else if (gainR >= 1 && breakeven > trade.stop) {
      trail = { price: breakeven, rule: 'السعر بلغ +1R: انقل الوقف إلى التعادل شاملًا العمولة' };
    }
  }

  const notes = [];
  if (stopHit) {
    notes.push(
      stopHit.sameBarAsTarget
        ? 'في الجلسة نفسها لامس السعر الوقف وهدفًا؛ لا يمكن معرفة الأسبق من شموع يومية، فافتُرض الوقف.'
        : 'أدنى سعر في جلسة لاحقة لامس الوقف. الخروج الفعلي قد يكون أبعد من الوقف إن كان هناك فجوة.'
    );
  }
  if (typicalDays && sessions > typicalDays * 2) {
    notes.push(`مضت ${sessions} جلسة والمعتاد لهذا السهم نحو ${typicalDays}: الصفقة تأخّرت عن إيقاعها، راجع سبب بقائك فيها.`);
  }

  const status = stopHit
    ? 'stop-hit'
    : reached.length && reached.every((x) => x != null)
      ? 'target-hit'
      : reached.some((x) => x != null)
        ? 'partial'
        : 'open';

  return {
    ok: true,
    status,
    price: px,
    pnl,
    pnlPct: (pxEff / trade.entry - 1) * 100,
    pnlAtStop: !!stopHit,
    rNow,
    sessions,
    reached,
    stopHit,
    highest,
    toStopPct: ((px - trade.stop) / px) * 100,
    toTargetPct: nextTarget ? ((nextTarget - px) / px) * 100 : null,
    nextTarget,
    trail,
    notes,
  };
}

/** يغلق الصفقة بسعر خروج، ويحسب ناتجها الصافي بوحدة R */
export function closeTrade(trade, exitPrice, time = Date.now()) {
  const fee = (num(trade.feePct) ?? DEFAULT_SETTINGS.feePct) / 100;
  const gross = (exitPrice - trade.entry) * trade.shares;
  const cost = trade.shares * (trade.entry * fee + exitPrice * fee);
  const pnl = gross - cost;
  return {
    ...trade,
    exit: { price: +exitPrice, time, pnl, rMultiple: trade.riskAmount > 0 ? pnl / trade.riskAmount : null },
  };
}

/** نتائج الصفقات المغلقة بدلالتها، لا بنسبة نجاح مجرّدة */
export function journalStats(trades) {
  const closed = (trades || []).filter((t) => t.exit && t.exit.rMultiple != null);
  const n = closed.length;
  if (!n) return { ok: false, n: 0, reason: 'لا صفقات مغلقة بعد' };
  const rs = closed.map((t) => t.exit.rMultiple);
  const wins = rs.filter((r) => r > 0).length;
  const avgR = rs.reduce((s, x) => s + x, 0) / n;
  const winRate = wins / n;
  const ci = wilson(wins, n);
  const totalPnl = closed.reduce((s, t) => s + t.exit.pnl, 0);
  const grossWin = closed.filter((t) => t.exit.pnl > 0).reduce((s, t) => s + t.exit.pnl, 0);
  const grossLoss = -closed.filter((t) => t.exit.pnl < 0).reduce((s, t) => s + t.exit.pnl, 0);
  const sd = n > 1 ? Math.sqrt(rs.reduce((s, x) => s + (x - avgR) ** 2, 0) / (n - 1)) : null;
  // مجال تقريبي لمتوسط R: ±2 خطأ معياري، ومعناه عند العيّنة الصغيرة ضعيف
  const se = sd != null ? sd / Math.sqrt(n) : null;
  const enough = n >= 20;
  return {
    ok: true,
    n,
    wins,
    winRate,
    winRateCI: ci,
    avgR,
    avgRCI: se != null ? { lo: avgR - 2 * se, hi: avgR + 2 * se } : null,
    totalPnl,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    bestR: Math.max(...rs),
    worstR: Math.min(...rs),
    enough,
    note: enough
      ? null
      : `${n} صفقة فقط: النسب أدناه لا يُعتدّ بها بعد (تلزم 20 صفقة على الأقل، ويفضّل 30).`,
  };
}
