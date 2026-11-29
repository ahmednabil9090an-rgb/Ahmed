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

/** أساس المؤشر: رقم اصطلاحي لا معنى له إلا كنقطة بداية */
export const BASE = 1000;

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
export function buildEqualWeightIndex(seriesList, { minMembers = 5 } = {}) {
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

  return {
    ok: true,
    bars: out,
    symbols: used,
    members: out[out.length - 1].members,
    from: out[0].time,
    to: out[out.length - 1].time,
  };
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
