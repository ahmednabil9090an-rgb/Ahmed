/*
 * مؤشر سوق محسوب داخليًا
 *
 * لماذا؟
 * ------
 * مؤشرات البورصة المصرية الرسمية غير متاحة لنا: EGX 30 يصل بقيمة اليوم
 * فقط بلا أي تاريخ، و EGX 70 و EGX 100 لا أثر لهما في أي مصدر نصل إليه.
 * وبناء المؤشر الرسمي مستحيل من جانبنا: أوزانه ومعاملاته من وضع البورصة
 * ولا تُنشر بتفصيل يسمح بإعادة حسابها.
 *
 * فيُحسب بديل صريح: مؤشر متساوي الأوزان من الأسهم التي عندنا. ليس
 * EGX 30 ولا بديلًا عنه، ولا يُسمّى باسمه — هو قياس لحركة السوق كما
 * تظهر في هذه العيّنة، ويُقرأ على هذا الأساس.
 *
 * الفرق المنهجي الذي يجب أن يُعرف: المؤشر الرسمي مرجّح برأس المال
 * السوقي، فالشركات الكبيرة تحرّكه أكثر. وهذا متساوي الأوزان، فسهم
 * صغير فيه كسهم كبير. لذلك يفترقان: في يوم يصعد فيه البنك التجاري
 * وتهبط الصغار يرتفع الرسمي وينخفض هذا — وكلاهما صادق فيما يقيسه.
 */

import { ema } from './indicators.js';

/** أساس المؤشر: رقم اصطلاحي لا معنى له إلا كنقطة بداية */
export const BASE = 1000;

/**
 * تاريخ التثبيت: أول جلسة في 2023 تساوي 1000 دائمًا.
 *
 * كان الأساس يُثبَّت على أول جلسة في النافذة المتاحة، والنافذة تتحرّك مع
 * كل لقطة جديدة، فتتحرّك معها قيمة المؤشر كلها: نفس البيانات بنافذتين
 * تبدآن بفارق جلسة واحدة أعطت قيمتين تختلفان بـ ٢٫١٢٪. فمقارنة قيمة
 * اليوم بقيمة أمس من لقطتين كانت تُنتج حركةً لم تقع — وقد وقع هذا فعلًا.
 * التثبيت على تاريخ ثابت داخل كل نافذة يجعل القيمة مرجعًا ثابتًا.
 */
export const ANCHOR_TIME = Date.UTC(2023, 0, 1) / 1000;

/**
 * يبني مؤشرًا متساوي الأوزان من عدة سلاسل.
 *
 * الطريقة: لكل جلسة يُؤخذ متوسط عوائد الأسهم التي لها بيانات في تلك
 * الجلسة وفي التي قبلها، ثم تُسلسَل العوائد. هذا يحتمل دخول سهم
 * وخروجه من العيّنة بلا قفزة كاذبة — وهو ما يفعله حساب المؤشرات
 * الحقيقي حين تتغيّر مكوّناته.
 *
 * @param seriesList  مصفوفة من { symbol, bars }
 * @param minMembers  أقلّ عدد أسهم تُحتسب به الجلسة
 */
export function buildEqualWeightIndex(seriesList, { minMembers = 5, anchorTime = null } = {}) {
  if (!seriesList || seriesList.length < minMembers) {
    return { ok: false, reason: 'عدد الأسهم غير كافٍ لبناء مؤشر' };
  }

  /* جدول: زمن الجلسة ← الشموع الموجودة فيها، لكل سهم مع شمعته السابقة */
  const byTime = new Map();
  let used = 0;
  for (const s of seriesList) {
    const bars = s?.bars;
    if (!bars || bars.length < 2) continue;
    used++;
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      const prev = bars[i - 1];
      if (!prev.close || !b.close || prev.close <= 0) continue;
      let slot = byTime.get(b.time);
      if (!slot) byTime.set(b.time, (slot = []));
      slot.push({ b, prevClose: prev.close });
    }
  }
  if (used < minMembers) return { ok: false, reason: 'عدد الأسهم غير كافٍ لبناء مؤشر' };

  const times = [...byTime.keys()].sort((a, b) => a - b);
  const out = [];
  let level = BASE;
  let prevLevel = BASE;

  for (const t of times) {
    const rows = byTime.get(t);
    if (rows.length < minMembers) continue;

    let rC = 0;
    let rH = 0;
    let rL = 0;
    let turnover = 0;
    for (const { b, prevClose } of rows) {
      rC += b.close / prevClose;
      // الأعلى والأدنى يُنسبان إلى إغلاق الأمس كالإغلاق تمامًا
      rH += Math.max(b.high, b.close) / prevClose;
      rL += Math.min(b.low, b.close) / prevClose;
      turnover += (b.volume || 0) * b.close;
    }
    const n = rows.length;
    prevLevel = level;
    level = prevLevel * (rC / n);

    out.push({
      time: t,
      // الافتتاح = إغلاق الأمس: لا نصطنع رقمًا لا نملكه
      open: +prevLevel.toFixed(2),
      high: +Math.max(prevLevel * (rH / n), level).toFixed(2),
      low: +Math.min(prevLevel * (rL / n), level).toFixed(2),
      close: +level.toFixed(2),
      // «الحجم» هنا قيمة التداول بالجنيه، وهي أدلّ من عدد الأسهم
      volume: Math.round(turnover),
      members: n,
    });
  }

  if (out.length < 30) return { ok: false, reason: 'جلسات مشتركة غير كافية' };

  /* إعادة التثبيت: تُضرب كل القيم بمعامل واحد يجعل جلسة التثبيت = 1000.
   * النِّسب بين الجلسات لا تتغيّر، وإنما يتحدّد المستوى بتاريخ لا بحافة
   * النافذة. إن لم تقع جلسة التثبيت داخل السلسلة بقي الأساس على أولها
   * ويُعلَم ذلك في `anchored`. */
  let anchored = false;
  if (anchorTime != null) {
    const k = out.findIndex((b) => b.time >= anchorTime);
    if (k > 0 && out[k].close > 0) {
      const f = BASE / out[k].close;
      for (const b of out) {
        b.open = +(b.open * f).toFixed(2);
        b.high = +(b.high * f).toFixed(2);
        b.low = +(b.low * f).toFixed(2);
        b.close = +(b.close * f).toFixed(2);
      }
      anchored = true;
    }
  }

  return {
    ok: true,
    anchored,
    bars: out,
    symbols: used,
    members: out[out.length - 1].members,
    from: out[0].time,
    to: out[out.length - 1].time,
  };
}

/**
 * تاريخ اتّساع السوق: في كل جلسة، نسبة الأسهم المغلقة فوق متوسطها الأسّي 50 جلسة.
 * هو مقياس «طقس السوق» (weather.js) بالتعريف نفسه الذي اختُبر به، ولا يُعدّ السهم
 * قبل 60 جلسة من تاريخه حتى يستقرّ متوسطه.
 * @returns [[time, pct, n]] لآخر keep جلسة، n = عدد الأسهم المحسوبة فيها
 */
export function breadthHistory(seriesList, { period = 50, warmup = 60, minMembers = 20, keep = 400 } = {}) {
  const byTime = new Map();
  for (const s of seriesList || []) {
    const bars = s?.bars;
    if (!bars || bars.length <= warmup) continue;
    const e = ema(bars.map((b) => b.close), period);
    for (let i = warmup; i < bars.length; i++) {
      const c = bars[i].close;
      if (!(c > 0) || e[i] == null) continue;
      let slot = byTime.get(bars[i].time);
      if (!slot) byTime.set(bars[i].time, (slot = [0, 0]));
      slot[1]++;
      if (c > e[i]) slot[0]++;
    }
  }
  return [...byTime.entries()]
    .filter(([, s]) => s[1] >= minMembers)
    .sort((a, b) => a[0] - b[0])
    .slice(-keep)
    .map(([t, [above, n]]) => [t, +((above / n) * 100).toFixed(1), n]);
}

/**
 * اتّساع السوق: كم سهمًا يصعد وكم يهبط، وكم فوق متوسطه.
 * رقمٌ واحد للمؤشر لا يقول إن كان الصعود عامًّا أم محصورًا في أسهم قليلة.
 */
export function marketBreadth(seriesList, { smaPeriod = 50 } = {}) {
  let up = 0;
  let down = 0;
  let flat = 0;
  let above = 0;
  let counted = 0;

  for (const s of seriesList) {
    const bars = s?.bars;
    if (!bars || bars.length < smaPeriod + 1) continue;
    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 2];
    if (!last?.close || !prev?.close) continue;

    if (last.close > prev.close) up++;
    else if (last.close < prev.close) down++;
    else flat++;

    let sum = 0;
    for (let i = bars.length - smaPeriod; i < bars.length; i++) sum += bars[i].close;
    if (last.close > sum / smaPeriod) above++;
    counted++;
  }

  if (!counted) return { ok: false, reason: 'لا بيانات كافية' };

  const abovePct = (above / counted) * 100;
  return {
    ok: true,
    counted,
    up,
    down,
    flat,
    abovePct,
    smaPeriod,
    // نسبة الصاعد إلى الهابط: أعلى من واحد يعني صعودًا عامًّا
    ratio: down ? up / down : up ? Infinity : 0,
    verdict:
      abovePct >= 65
        ? { tone: 'good', label: 'السوق في صحّة عامة', text: `${Math.round(abovePct)}٪ من الأسهم فوق متوسط ${smaPeriod} جلسة.` }
        : abovePct <= 35
          ? { tone: 'bad', label: 'ضعف عام في السوق', text: `${Math.round(abovePct)}٪ فقط من الأسهم فوق متوسط ${smaPeriod} جلسة.` }
          : { tone: '', label: 'السوق منقسم', text: `${Math.round(abovePct)}٪ من الأسهم فوق متوسط ${smaPeriod} جلسة.` },
  };
}
