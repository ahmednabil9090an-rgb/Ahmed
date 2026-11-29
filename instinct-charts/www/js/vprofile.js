/*
 * ملف الأحجام على مدى محدّد (Fixed Range Volume Profile)
 *
 * يوزّع حجم كل شمعة على شرائح سعرية بين أدنى سعرها وأعلاه، ثم يستخرج:
 *   POC        شريحة أعلى حجم — السعر الذي تركّز عنده التداول فعلًا
 *   منطقة القيمة  أضيق نطاق يحوي 70٪ من الحجم حول POC
 *   VAH / VAL  حدّا منطقة القيمة
 *
 * التوزيع داخل الشمعة متساوٍ على شرائحها. البديل (ترجيح الإغلاق) يفترض
 * معرفةً بتوزيع التداول داخل الجلسة لا تصل من المزوّد — والافتراض
 * المتساوي لا يخترع معلومة.
 */

/**
 * @param bars  الشموع
 * @param from  أول شمعة في المدى (ضمنًا)
 * @param to    آخر شمعة في المدى (ضمنًا)
 * @param bins  عدد الشرائح السعرية
 * @param valueArea نسبة الحجم التي تعرّف منطقة القيمة
 */
export function fixedRangeProfile(bars, { from = 0, to = null, bins = 60, valueArea = 0.7 } = {}) {
  const end = to == null ? bars.length - 1 : to;
  const a = Math.max(0, Math.min(from, end));
  const z = Math.min(bars.length - 1, Math.max(a, end));
  const slice = bars.slice(a, z + 1);
  if (slice.length < 2) return null;

  let lo = Infinity;
  let hi = -Infinity;
  for (const b of slice) {
    lo = Math.min(lo, b.low);
    hi = Math.max(hi, b.high);
  }
  if (!(hi > lo)) return null;

  const n = Math.max(8, Math.min(240, Math.round(bins)));
  const step = (hi - lo) / n;
  const vol = new Array(n).fill(0);
  const up = new Array(n).fill(0); // حجم الشموع الصاعدة: يفرّق بين الشراء والبيع تقريبًا
  let total = 0;

  for (const b of slice) {
    const v = b.volume || 0;
    if (!v) continue;
    const i0 = Math.max(0, Math.min(n - 1, Math.floor((b.low - lo) / step)));
    const i1 = Math.max(0, Math.min(n - 1, Math.floor((b.high - lo) / step)));
    const share = v / (i1 - i0 + 1);
    const bull = b.close >= b.open;
    for (let i = i0; i <= i1; i++) {
      vol[i] += share;
      if (bull) up[i] += share;
    }
    total += v;
  }
  if (!total) return null;

  // POC
  let poc = 0;
  for (let i = 1; i < n; i++) if (vol[i] > vol[poc]) poc = i;

  /* منطقة القيمة: نبدأ من POC ونضمّ في كل خطوة الجارَ الأعلى حجمًا
   * حتى نبلغ النسبة المطلوبة. هذا هو تعريف CME المتعارف عليه. */
  let lowI = poc;
  let highI = poc;
  let acc = vol[poc];
  const target = total * valueArea;
  while (acc < target && (lowI > 0 || highI < n - 1)) {
    const below = lowI > 0 ? vol[lowI - 1] : -1;
    const above = highI < n - 1 ? vol[highI + 1] : -1;
    if (above >= below) acc += vol[++highI];
    else acc += vol[--lowI];
  }

  const priceAt = (i) => lo + step * (i + 0.5);
  const maxVol = vol[poc];

  return {
    from: a,
    to: z,
    bars: slice.length,
    low: lo,
    high: hi,
    step,
    bins: n,
    total,
    maxVol,
    poc: priceAt(poc),
    pocIndex: poc,
    vah: lo + step * (highI + 1),
    val: lo + step * lowI,
    valueAreaPct: acc / total,
    /** كل شريحة: حدودها، حجمها، نسبتها من الأقصى، ونصيب الصاعد منها */
    rows: vol.map((v, i) => ({
      low: lo + step * i,
      high: lo + step * (i + 1),
      mid: priceAt(i),
      volume: v,
      ratio: maxVol ? v / maxVol : 0,
      bullShare: v ? up[i] / v : 0,
      inValueArea: i >= lowI && i <= highI,
      isPoc: i === poc,
    })),
  };
}

/** عقد عالية ومنخفضة الحجم: HVN تقاوم المرور، LVN يُمرّ عبرها سريعًا */
export function profileNodes(profile, { topN = 3 } = {}) {
  if (!profile) return { hvn: [], lvn: [] };
  const rows = profile.rows;
  /* القمم والقيعان المحلية مع معالجة الهِضاب: شرائح متساوية الحجم
   * متجاورة لا تنتج قمة بمقارنة صارمة من الطرفين، فنتساهل في طرف
   * واحد لتُختار آخر شريحة في الهضبة بدل أن تُهمل الهضبة كلها. */
  const isLocalMax = (i) =>
    rows[i].volume >= (rows[i - 1]?.volume ?? -1) && rows[i].volume > (rows[i + 1]?.volume ?? -1);
  const isLocalMin = (i) =>
    rows[i].volume <= (rows[i - 1]?.volume ?? Infinity) && rows[i].volume < (rows[i + 1]?.volume ?? Infinity);

  const hvn = rows
    .map((r, i) => ({ r, i }))
    .filter(({ i }) => isLocalMax(i) && rows[i].ratio >= 0.45)
    .sort((x, y) => y.r.volume - x.r.volume)
    .slice(0, topN)
    .map(({ r }) => ({ price: r.mid, volume: r.volume }));

  const lvn = rows
    .map((r, i) => ({ r, i }))
    .filter(({ i }) => isLocalMin(i) && rows[i].ratio <= 0.25 && rows[i].inValueArea === false)
    .sort((x, y) => x.r.volume - y.r.volume)
    .slice(0, topN)
    .map(({ r }) => ({ price: r.mid, volume: r.volume }));

  return { hvn, lvn };
}
