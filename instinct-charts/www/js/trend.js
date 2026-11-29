/*
 * الترند العام: خط انحدار على اللوغاريتم الطبيعي للسعر، وقناة حوله.
 *
 * لماذا اللوغاريتم؟ لأن الحركة في الأسهم نسبية لا مطلقة: ارتفاع من 10
 * إلى 11 كارتفاع من 100 إلى 110. الانحدار على السعر الخام يعطي ميلًا
 * بالجنيه في اليوم فلا يُقارَن بين سهم وآخر، وعلى اللوغاريتم يعطي نسبة
 * مئوية في اليوم — وهي قابلة للمقارنة ومستقرة عبر النطاقات السعرية.
 */

/** انحدار خطي بسيط: y = a + b·x */
function regress(ys) {
  const n = ys.length;
  const xBar = (n - 1) / 2;
  let yBar = 0;
  for (const y of ys) yBar += y;
  yBar /= n;

  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (i - xBar) * (ys[i] - yBar);
    sxx += (i - xBar) ** 2;
  }
  const b = sxx ? sxy / sxx : 0;
  const a = yBar - b * xBar;

  // معامل التحديد: كم من تغيّر السعر يفسّره الخط
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const fit = a + b * i;
    ssTot += (ys[i] - yBar) ** 2;
    ssRes += (ys[i] - fit) ** 2;
  }
  const r2 = ssTot ? 1 - ssRes / ssTot : 0;
  return { a, b, r2, residuals: ys.map((y, i) => y - (a + b * i)) };
}

/**
 * @param bars   الشموع
 * @param window عدد الشموع التي يُقاس عليها الترند
 * @param barsPerMonth عدد الشموع في الشهر للفريم الحالي (لعرض النسبة شهريًا)
 */
export function computeTrend(bars, { window: win = 120, barsPerMonth = 21 } = {}) {
  if (!bars || bars.length < 20) return { ok: false, reason: 'عدد الشموع غير كافٍ' };

  const n = Math.min(win, bars.length);
  const slice = bars.slice(bars.length - n);
  const startIndex = bars.length - n;

  const logs = slice.map((b) => Math.log(Math.max(b.close, 1e-9)));
  const { a, b, r2, residuals } = regress(logs);

  // انحراف معياري للبواقي: عرض القناة
  const sd = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / residuals.length);

  const at = (i) => Math.exp(a + b * i);
  const perBarPct = (Math.exp(b) - 1) * 100;
  const perMonthPct = (Math.exp(b * barsPerMonth) - 1) * 100;

  // الترند يُعتدّ به إذا كان الميل معتبرًا والتبعثر حوله محدودًا
  const strong = r2 >= 0.5 && Math.abs(perMonthPct) >= 2;
  const direction =
    Math.abs(perMonthPct) < 1 ? 'flat' : perMonthPct > 0 ? 'up' : 'down';

  const label =
    direction === 'flat'
      ? 'عرضي'
      : (direction === 'up' ? 'صاعد' : 'هابط') + (strong ? ' واضح' : ' ضعيف');

  // موضع السعر داخل القناة: −1 عند الحد الأدنى، +1 عند الأعلى
  const last = logs[logs.length - 1];
  const fitLast = a + b * (n - 1);
  const position = sd ? (last - fitLast) / (2 * sd) : 0;

  return {
    ok: true,
    window: n,
    startIndex,
    r2,
    perBarPct,
    perMonthPct,
    direction,
    strong,
    label,
    sd,
    position: Math.max(-2, Math.min(2, position)),
    // قيم الخط والقناة لكل شمعة في النافذة
    line: slice.map((_, i) => at(i)),
    upper: slice.map((_, i) => at(i) * Math.exp(2 * sd)),
    lower: slice.map((_, i) => at(i) * Math.exp(-2 * sd)),
    value: (i) => at(i - startIndex),
    summary:
      direction === 'flat'
        ? `السهم في نطاق عرضي: الميل أقل من 1٪ شهريًا على آخر ${n} شمعة.`
        : `ترند ${direction === 'up' ? 'صاعد' : 'هابط'} بمعدّل ` +
          `${Math.abs(perMonthPct).toFixed(1)}٪ شهريًا على آخر ${n} شمعة، ` +
          `والسعر يتبع الخط بدقّة ${Math.round(r2 * 100)}٪.` +
          (strong ? '' : ' والتبعثر حوله كبير، فالترند غير موثوق.'),
  };
}

/** عدد الشموع في الشهر تقريبًا لكل فريم */
export const BARS_PER_MONTH = {
  '1m': 20 * 6 * 60,
  '5m': 20 * 6 * 12,
  '15m': 20 * 6 * 4,
  '30m': 20 * 6 * 2,
  '1h': 20 * 6,
  '4h': 20 * 2,
  '1d': 21,
  '1wk': 4.3,
  '1mo': 1,
};
