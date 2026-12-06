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
