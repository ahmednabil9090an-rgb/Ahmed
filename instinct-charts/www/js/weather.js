/*
 * طقس السوق — سؤالان قبل أي صفقة، وكل جواب مقيس على تاريخ البورصة المصرية:
 *
 *   1) هل السوق كله في حالة تسمح بالمضاربة؟  (اتّساع السوق واتجاهه)
 *   2) هل أطارد سهمًا تحرّك بالفعل؟            (اليوم التالي لإغلاق قوي أو اختراق قمة سنة)
 *
 * الأرقام في *_HISTORY ناتج دراسة بلا نظر للمستقبل على ~128 سهمًا مصريًا من 2016 إلى ديسمبر 2026
 * (tools/study-edges.mjs). ما لم يعدِّ الاختبار لم يدخل هنا: الزخم والقوة النسبية بين الأسهم
 * لم يُظهرا أي ميزة، ولا نسبة سيولة النزول إلى الصعود في الموجات، ولا «التصحيح الهادئ».
 * حدود عامة: القائمة أسهم موجودة اليوم (تحيّز بقاء)، والماضي لا يضمن المستقبل.
 */

/* ------------------------------------------------------------------ */
/* 1) اتّساع السوق                                                       */
/* ------------------------------------------------------------------ */

/** حدود الحالة: نسبة الأسهم فوق متوسطها الأسّي 50 جلسة */
export const REGIME = { strong: 60, weak: 40, lookback: 20, turn: 5 };

/**
 * ما حدث تاريخيًا في كل حالة (2017–2026، كما تطبعه tools/study-edges.mjs --scanner):
 *   market20 / upShare: عائد المؤشر متساوي الأوزان بعد 20 جلسة ونسبة المرات التي صعد فيها (عيّنة كل 20 جلسة)
 *   trades / r / win / stop: صفقات خطة التطبيق المحاكاة (9,260 صفقة) — متوسط النتيجة بوحدة المخاطرة،
 *   ونسبة الرابحة، ونسبة ما ضُرب وقفه. clean: الخطط «الأنظف» (فوق متوسط 200 وعائد/مخاطرة ≥ 2).
 */
export const REGIME_HISTORY = {
  strong: { market20: 3.5, upShare: 73, trades: 4318, r: -0.12, win: 56, stop: 38, clean: { n: 632, r: 0.01 } },
  mid: { market20: 4.4, upShare: 74, trades: 2285, r: -0.14, win: 57, stop: 38, clean: { n: 226, r: 0.13 } },
  weak: { market20: 0.4, upShare: 53, trades: 2656, r: -0.24, win: 50, stop: 47, clean: { n: 199, r: -0.13 } },
  // الأنظف مع اتّساع ≥ 40٪: الوحيد الموجب بوضوح، وهو ميزة صغيرة لا آلة ربح
  cleanOk: { n: 858, r: 0.04 },
};

/** مضاعف المخاطرة المقترح لكل حالة: يُضرب في نسبة المخاطرة المعتادة في الحاسبة */
export const RISK_MULT = { strong: 1, mid: 0.75, weak: 0.5 };

const LEVEL_LABEL = { strong: 'قوي', mid: 'منقسم', weak: 'ضعيف' };
const DIR_LABEL = { up: 'يتحسّن', flat: 'ثابت', down: 'يتراجع' };

/**
 * @param breadth [[time, pct, n]] من breadthHistory
 * @returns حالة السوق الآن وما حدث تاريخيًا في مثلها، أو { ok:false, reason }
 */
export function marketWeather(breadth) {
  const list = (breadth || []).filter((r) => r && isFinite(r[1]));
  if (list.length < REGIME.lookback + 1) return { ok: false, reason: 'يلزم تاريخ أطول لأسهم السوق لقياس الاتّساع.' };
  const [time, pct, n] = list[list.length - 1];
  const ago = list[list.length - 1 - REGIME.lookback][1];
  const delta = pct - ago;
  const level = pct >= REGIME.strong ? 'strong' : pct < REGIME.weak ? 'weak' : 'mid';
  const dir = delta >= REGIME.turn ? 'up' : delta <= -REGIME.turn ? 'down' : 'flat';
  const h = REGIME_HISTORY[level];

  let tone, label, advice;
  if (level === 'weak' && dir === 'down') {
    tone = 'bad';
    label = 'السوق ضعيف ويزداد ضعفًا';
    advice = 'الأفضل ألّا تفتح صفقات مضاربة جديدة. إن دخلت فبنصف المخاطرة المعتادة على الأكثر.';
  } else if (level === 'weak') {
    tone = 'bad';
    label = 'السوق ضعيف';
    advice = 'قلّل المخاطرة إلى النصف، واختر «الأنظف» فقط، أو انتظر تحسّن الاتّساع.';
  } else if (level === 'strong') {
    tone = 'good';
    label = dir === 'up' ? 'السوق قوي ويتحسّن' : dir === 'down' ? 'السوق قوي لكنه يتراجع' : 'السوق قوي';
    advice = 'مخاطرتك المعتادة. ركّز على الخطط «الأنظف»: هي الوحيدة التي كانت موجبة تاريخيًا.';
  } else {
    tone = '';
    label = `السوق منقسم و${DIR_LABEL[dir]}`;
    advice = 'ثلاثة أرباع مخاطرتك المعتادة، و«الأنظف» فقط.';
  }

  return {
    ok: true,
    time,
    pct,
    members: n,
    ago,
    delta,
    level,
    dir,
    levelLabel: LEVEL_LABEL[level],
    dirLabel: DIR_LABEL[dir],
    tone,
    label,
    advice,
    riskMult: RISK_MULT[level],
    history: h,
    series: list.slice(-120).map((r) => [r[0], r[1]]),
  };
}

/* ------------------------------------------------------------------ */
/* 2) المطاردة                                                           */
/* ------------------------------------------------------------------ */

/**
 * بعد إغلاق قوي (+9٪ فأكثر عند قمة الجلسة) أو اختراق قمة سنة بحجم ضعف المعتاد، يتفوّق السهم
 * على السوق في الجلسة التالية — لكن من يشتري بإغلاق اليوم التالي (أول جلسة غير مقفولة على الحد)
 * يأخذ متوسط السوق لا أكثر. فالمكسب يُصنع في جلسة الحدث نفسها.
 *   sameSession: العائد الزائد عن السوق بعد 10 جلسات لمن اشترى بإغلاق جلسة الحدث نفسها
 *   nextDay: لمن اشترى بإغلاق الجلسة التالية؛ median الوسيط، win الرابحة، stop ما ضُرب وقفه (قاع جلسة الحدث)
 */
export const CHASE_HISTORY = {
  limit: { n: 1218, day1: 1.97, sameSession: 3.11, nextDay: { excess: 0.15, avg: 2.37, median: -2.22, win: 43, stop: 22 }, recent: '2024: −3.0٪ و2025: −2.4٪ عن السوق' },
  breakout: { n: 2038, day1: 0.59, sameSession: 1.15, nextDay: { excess: 0.17, avg: 2.33, median: -0.86, win: 47, stop: 30 }, recent: '2023: −2.4٪ عن السوق' },
};

const CHASE_MIN_VALUE = 5e5; // قيمة تداول دنيا للجلسة، كما في الدراسة
const sma = (a, i, n) => {
  if (i < n - 1) return null;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += a[k];
  return s / n;
};

/** هل الجلسة i حدث زخم؟ يُرجع نوعه أو null */
export function momentumEvent(bars, i) {
  if (!bars || i < 251 || i >= bars.length) return null;
  const b = bars[i];
  const p = bars[i - 1];
  if (!(b.close > 0) || !(p.close > 0)) return null;
  const r = b.close / p.close - 1;
  if (Math.abs(r) > 0.35) return null;
  const vol = bars.map((x) => x.volume || 0);
  if (b.close * vol[i] < CHASE_MIN_VALUE) return null;
  const range = b.high - b.low;
  const atHigh = range > 0 ? (b.close - b.low) / range : 1;
  if (r >= 0.09 && atHigh >= 0.9) return { kind: 'limit', index: i, ret: r * 100, low: b.low };
  let hi = -Infinity;
  for (let k = i - 250; k < i; k++) hi = Math.max(hi, bars[k].high);
  const v50 = sma(vol, i, 50);
  if (b.close > hi && p.close <= hi && v50 > 0 && vol[i] / v50 >= 2) {
    return { kind: 'breakout', index: i, ret: r * 100, low: b.low, yearHigh: hi, volRatio: vol[i] / v50 };
  }
  return null;
}

/**
 * يفحص آخر ثلاث جلسات. إن وقع الحدث اليوم فالسؤال «أشتري بكرة؟»، وإن وقع قبل جلسة أو جلستين
 * فالمستخدم يقف الآن في اليوم التالي بالضبط.
 */
export function chaseCheck(bars) {
  if (!bars || bars.length < 260) return null;
  for (let back = 0; back <= 2; back++) {
    const i = bars.length - 1 - back;
    const ev = momentumEvent(bars, i);
    if (!ev) continue;
    const h = CHASE_HISTORY[ev.kind];
    const what = ev.kind === 'limit'
      ? `أغلق ${ev.ret >= 0 ? '+' : ''}${ev.ret.toFixed(1)}٪ عند قمة الجلسة`
      : `اخترق قمة سنة بحجم ${ev.volRatio.toFixed(1)}× المعتاد`;
    const when = back === 0 ? 'اليوم' : back === 1 ? 'في الجلسة السابقة' : 'قبل جلستين';
    return { ...ev, back, when, what, history: h };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 3) الكسر بعد الانضغاط — إشارة خروج لمن يملك السهم                      */
/* ------------------------------------------------------------------ */

/**
 * سهم ضاق مداه (أضيق مدى 20 جلسة في 120 جلسة) ثم أغلق تحت قاع ذلك المدى: تخلّف عن السوق بعدها،
 * وكان سالبًا في 7 سنوات من 9. والاختراق لأعلى من الانضغاط يتفوّق في الجلسة التالية فقط ثم يذوب،
 * فليس إشارة شراء. الأرقام: العائد الزائد عن السوق بعد 5 و10 و20 جلسة.
 */
export const BREAKDOWN_HISTORY = { n: 567, x5: -0.47, x10: -0.67, x20: -0.79, negYears: 7, years: 9 };

const MIN_VALUE20 = 1e6; // متوسط قيمة التداول 20 جلسة، كما في الدراسة
const RANGE_N = 20;
const SQUEEZE_LOOKBACK = 120;

function range20(bars, k) {
  let hi = -Infinity;
  let lo = Infinity;
  for (let j = k - RANGE_N + 1; j <= k; j++) {
    hi = Math.max(hi, bars[j].high);
    lo = Math.min(lo, bars[j].low);
  }
  return { hi, lo, width: (hi - lo) / bars[k].close };
}

/** هل الجلسة i خروج من انضغاط؟ { dir: 'down'|'up', low, high } أو null */
export function squeezeBreak(bars, i) {
  if (!bars || i < SQUEEZE_LOOKBACK + RANGE_N || i >= bars.length) return null;
  let val = 0;
  for (let j = i - 19; j <= i; j++) val += bars[j].close * (bars[j].volume || 0);
  if (val / 20 < MIN_VALUE20) return null;
  const c = bars[i].close;
  const prev = bars[i - 1].close;
  const box = range20(bars, i - 1);
  const dir = c < box.lo && prev >= box.lo ? 'down' : c > box.hi && prev <= box.hi ? 'up' : null;
  if (!dir) return null;
  for (let k = i - SQUEEZE_LOOKBACK; k < i - 1; k += 5) if (range20(bars, k).width < box.width) return null;
  return { dir, index: i, low: box.lo, high: box.hi, width: box.width * 100 };
}

/** كسر لأسفل من انضغاط في آخر ثلاث جلسات، ما لم يرجع السعر داخل المدى */
export function breakdownCheck(bars) {
  if (!bars || bars.length < SQUEEZE_LOOKBACK + RANGE_N + 2) return null;
  for (let back = 0; back <= 2; back++) {
    const i = bars.length - 1 - back;
    const ev = squeezeBreak(bars, i);
    if (!ev || ev.dir !== 'down') continue;
    if (bars[bars.length - 1].close >= ev.low) return null; // عاد داخل المدى
    const when = back === 0 ? 'اليوم' : back === 1 ? 'في الجلسة السابقة' : 'قبل جلستين';
    return { ...ev, back, when, history: BREAKDOWN_HISTORY };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 4) يوم هبوط حاد للسوق كله                                             */
/* ------------------------------------------------------------------ */

/**
 * بعد جلسة هبط فيها المؤشر متساوي الأوزان 2٪ أو أكثر، كانت الجلسة التالية سالبة في المتوسط
 * وصعدت في أقل من نصف المرات — أي أن «شراء الانخفاض» في اليوم التالي مبكر. وبعد 20 جلسة يعود
 * السوق إلى متوسطه المعتاد تقريبًا.
 */
export const MARKET_DROP = { threshold: -2, n: 130, next1: -0.78, up1: 38, all1: 0.12, allUp1: 60, next5: -0.2, all5: 0.64, next20: 2.58, all20: 2.61, negYears: 8, years: 10 };

/** @param indexBars شموع المؤشر المحسوب متساوي الأوزان */
export function marketDropCheck(indexBars) {
  if (!indexBars || indexBars.length < 3) return null;
  for (let back = 0; back <= 1; back++) {
    const i = indexBars.length - 1 - back;
    const r = (indexBars[i].close / indexBars[i - 1].close - 1) * 100;
    if (r <= MARKET_DROP.threshold) {
      return { back, ret: r, time: indexBars[i].time, when: back === 0 ? 'اليوم' : 'في الجلسة السابقة', history: MARKET_DROP };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 5) رادار الإقفال: إغلاق +15٪ عند قمة الجلسة                          */
/* ------------------------------------------------------------------ */

/**
 * منذ 2022 (حدود سعرية أوسع تسمح بالصعود فوق 10٪)، لمن اشترى بإغلاق جلسة الحدث نفسها — العائد
 * الزائد عن السوق في الجلسة التالية وبعد 5 جلسات، ونسبة صعود الجلسة التالية ووسيطها وعُشرها الأسوأ
 * (عائد خام)، وعدد السنوات الموجبة. after: لمن اشترى بإغلاق اليوم التالي بدلًا من ذلك.
 *   strong: أغلق +15٪ فأكثر عند قمة الجلسة — الوحيد الثابت: موجب في السنوات الخمس كلها.
 *   limit:  أغلق +9٪ إلى 15٪ عند القمة — بلا ميزة منذ 2022 حتى لمن اشترى بالإغلاق نفسه.
 * والفئة «صعد ثم بِيع في آخر الجلسة» لم تثبت بالتعريف المحدّد قبل الاختبار فلم تُضَف.
 * تُعيد tools/study-edges.mjs حسابها.
 */
export const CLOSE_HISTORY = {
  strong: { n: 486, next1: 3.37, next5: 5.8, up1: 58, med1: 2.0, p10: -6.6, years: 5, posYears: 5, after: { x5: 2.1, up5: 44 } },
  limit: { n: 483, next1: -0.38, next5: -0.3, up1: 40, med1: -1.0, p10: -5.1, years: 5, posYears: 1 },
};

export const CLOSE_RULE = { strong: 0.15, limit: 0.09, atHigh: 0.9 };

/** تصنيف إغلاق الجلسة i: 'strong' | 'limit' | null */
export function sessionClose(bars, i) {
  if (!bars || i < 1 || i >= bars.length) return null;
  const b = bars[i];
  const p = bars[i - 1];
  if (!(b.close > 0) || !(p.close > 0)) return null;
  const r = b.close / p.close - 1;
  if (r < CLOSE_RULE.limit || r > 0.35) return null;
  if (b.close * (b.volume || 0) < CHASE_MIN_VALUE) return null;
  const range = b.high - b.low;
  const pos = range > 0 ? (b.close - b.low) / range : 1;
  if (pos < CLOSE_RULE.atHigh) return null;
  return r >= CLOSE_RULE.strong ? 'strong' : 'limit';
}

/* ------------------------------------------------------------------ */
/* 6) نزل لوحده: هبوط حاد والسوق لم يهبط                                  */
/* ------------------------------------------------------------------ */

/**
 * سهم خسر 10٪ أو أكثر في 5 جلسات والسوق فسّر أقل من ربع هبوطه. تخلّف بعدها عن السوق 20 جلسة في
 * المتوسط، بعكس من نزل مع السوق كله. rest: من نزل بنفس القدر مع السوق. الأرقام تعيد
 * tools/validate-signals.mjs حسابها (أسعار معدّلة بالكوبونات، بلا أيام تعديل رأس المال).
 */
export const SOLO_HISTORY = { n: 1284, x20: -2.45, med20: -3.62, beat: 37, up: 47, worse: 25, usualWorse: 15, negYears: 9, years: 10, rest: { n: 1991, x20: 1.27 } };

export const SOLO_RULE = { n: 5, drop: -0.1, share: 0.25, techDay: -0.195, keep: 5 };

/**
 * @param bars شموع معدّلة بالكوبونات (withDividends)
 * @param mkt  عوائد السوق اليومية (marketReturns في accum.js): يوم ← عائد لوغاريتمي
 * @param skip أيام تعديل رأس المال (يوم = الوقت ÷ 86400)
 */
export function soloDropAt(bars, i, mkt, skip = null) {
  const N = SOLO_RULE.n;
  if (!bars || !mkt || i < 120 || i >= bars.length) return null;
  const r = Math.log(bars[i].close / bars[i - N].close);
  if (!(r <= Math.log(1 + SOLO_RULE.drop))) return null;
  const day = (k) => Math.floor(bars[k].time / 86400);
  for (let k = i - N + 1; k <= i; k++) {
    if (bars[k].close / bars[k - 1].close - 1 < SOLO_RULE.techDay) return null;
    if (skip?.has(day(k))) return null;
  }
  let val = 0;
  for (let k = i - 19; k <= i; k++) val += bars[k].close * (bars[k].volume || 0);
  if (val / 20 < MIN_VALUE20) return null;
  let m = 0;
  let seen = 0;
  for (let d = day(i - N) + 1; d <= day(i); d++) {
    if (!mkt.has(d)) continue;
    m += mkt.get(d);
    seen++;
  }
  if (!seen) return null;
  const alone = m / r < SOLO_RULE.share;
  return { index: i, time: bars[i].time, drop: (Math.exp(r) - 1) * 100, market: (Math.exp(m) - 1) * 100, alone, from: bars[i - N].close };
}

/** أول يوم في هبوط منفرد وقع خلال آخر `keep` جلسات، ما لم يستعد السهم نصف ما خسره */
export function soloDropCheck(bars, mkt, skip = null) {
  if (!bars || bars.length < 140) return null;
  const last = bars.length - 1;
  let first = null;
  for (let i = last - SOLO_RULE.keep - SOLO_RULE.n; i <= last; i++) {
    const ev = soloDropAt(bars, i, mkt, skip);
    if (!ev?.alone) continue;
    if (!first || i - first.index >= SOLO_RULE.n) first = ev;
  }
  if (!first || last - first.index > SOLO_RULE.keep) return null;
  const low = bars[first.index].close;
  if (bars[last].close >= low + (first.from - low) / 2) return null;
  const back = last - first.index;
  const when = back === 0 ? 'لحد النهارده' : back === 1 ? 'لحد الجلسة اللي فاتت' : `لحد ${back} جلسات فاتت`;
  return { ...first, back, when, history: SOLO_HISTORY };
}

/**
 * هل جلسة البورصة المصرية منعقدة الآن؟ الأحد–الخميس 10:00–14:30 بتوقيت القاهرة.
 * لا تعرف العطلات الرسمية، فيومٌ بلا شمعة اليوم يُعامل كجلسة مغلقة (انظر sessionLive).
 */
export function egxSessionOpen(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value])
  );
  if (!['Sun', 'Mon', 'Tue', 'Wed', 'Thu'].includes(parts.weekday)) return false;
  const m = +parts.hour * 60 + +parts.minute;
  return m >= 600 && m < 870;
}

/** الجلسة منعقدة وآخر شمعة هي شمعة اليوم (بتوقيت القاهرة) */
export function sessionLive(lastBarTime, now = new Date()) {
  if (!egxSessionOpen(now) || !lastBarTime) return false;
  const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
  return day(new Date(lastBarTime * 1000)) === day(now);
}
