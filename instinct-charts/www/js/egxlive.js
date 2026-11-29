/*
 * جلسة اليوم للبورصة المصرية — مصدر مكمّل
 *
 * لماذا؟
 * ------
 * مزوّد البيانات الأساسي يتأخّر يومًا كاملًا على البورصة المصرية: جلسة
 * تُقفل الثانية والنصف ظهرًا تبقى خانتها فارغة حتى اليوم التالي. وفيدُه
 * اللحظي لهذا السوق متوقّف منذ 23 يوليو 2024 ويُعيد أسعار ذلك اليوم.
 *
 * فتُجلب جلسة اليوم وحدها من مصدر آخر وتُلحَق بالسلسلة، ويبقى التاريخ
 * كله من المزوّد الأساسي. طلب واحد يكفي للسوق كلّه.
 *
 * حدوده — تُقال صراحةً:
 *   • سعر الافتتاح فيه مصطنع كذلك: قيس على 115 سهمًا فكان مساويًا
 *     لإغلاق الأمس في 90٪ منها. فلا يُبنى عليه شيء، كما في الأصل.
 *   • البيانات مؤجّلة ربع ساعة، وهو ما لا يضرّ إغلاقًا نهائيًا.
 *   • الاستخدام الشخصي شيء والنشر التجاري شيء آخر: للنشر على المتاجر
 *     يلزم مزوّد مرخّص. انظر PUBLISHING.md.
 */

const ENDPOINT = 'https://scanner.tradingview.com/egypt/scan';
const COLS = ['name', 'open', 'high', 'low', 'close', 'volume', 'time'];

/** هل هذا رمز سهم مصري؟ */
export function isEgx(symbol) {
  return /\.CA$/i.test(symbol || '');
}

/** الرمز المجرّد بلا لاحقة السوق */
export function bareSymbol(symbol) {
  return String(symbol || '').replace(/\.CA$/i, '').toUpperCase();
}

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

/** جسم الطلب: السوق كلّه في نداء واحد */
export function requestBody() {
  return {
    filter: [{ left: 'exchange', operation: 'equal', right: 'EGX' }],
    columns: COLS,
    sort: { sortBy: 'volume', sortOrder: 'desc' },
    range: [0, 400],
  };
}

/**
 * يجلب لقطة السوق كلّه في طلب واحد.
 * @param fetchImpl دالة الجلب (تُحقن في الاختبارات وفي نسخة الهاتف)
 * @returns Map من الرمز المجرّد إلى الشمعة
 */
export async function fetchEgxSnapshot(fetchImpl = fetch) {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify(requestBody()),
  });
  if (!res.ok) throw new Error(`لقطة السوق: ${res.status}`);
  return parseSnapshot(await res.json());
}

/**
 * نسخة الهاتف: المتصفح داخل التطبيق يمنعه CORS من مخاطبة المصدر،
 * فيمرّ الطلب عبر شبكة النظام.
 */
export async function fetchEgxSnapshotNative(CapacitorHttp) {
  const res = await CapacitorHttp.post({
    url: ENDPOINT,
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    data: requestBody(),
    readTimeout: 20000,
    connectTimeout: 15000,
  });
  if (res.status >= 400) throw new Error(`لقطة السوق: ${res.status}`);
  return parseSnapshot(typeof res.data === 'string' ? JSON.parse(res.data) : res.data);
}

/** يحوّل ردّ المصدر إلى خريطة شموع، ويُسقط ما نقص أو فسد */
export function parseSnapshot(json) {
  const out = new Map();
  for (const row of json?.data || []) {
    const d = row?.d;
    if (!Array.isArray(d)) continue;
    const o = Object.fromEntries(COLS.map((c, i) => [c, d[i]]));
    const name = String(o.name || '').toUpperCase();
    const close = +o.close;
    const time = +o.time;
    if (!name || !isFinite(close) || close <= 0 || !isFinite(time) || time <= 0) continue;

    // الإغلاق هو المرجع: الأعلى لا يقلّ عنه والأدنى لا يزيد عليه
    const high = Math.max(isFinite(+o.high) ? +o.high : close, close);
    const low = Math.min(isFinite(+o.low) ? +o.low : close, close);
    let open = isFinite(+o.open) ? +o.open : close;
    if (open > high || open < low) open = Math.min(Math.max(open, low), high);

    out.set(name, {
      time,
      open,
      high,
      low,
      close,
      volume: isFinite(+o.volume) ? Math.round(+o.volume) : 0,
    });
  }
  return out;
}

/**
 * يُلحق شمعة اليوم بسلسلة يومية إن كانت أحدث من آخر ما فيها.
 *
 * لا يستبدل شمعة موجودة ولا يُدرج في المنتصف: إن كانت جلسة اللقطة هي
 * نفسها آخر جلسة في السلسلة فالمزوّد الأساسي قد لحق بها، وبياناته أولى.
 *
 * @returns وصف ما جرى: null إن لم يتغيّر شيء
 */
export function appendTodayBar(bars, bar, { tf = '1d' } = {}) {
  if (tf !== '1d' || !Array.isArray(bars) || !bars.length || !bar) return null;
  const last = bars[bars.length - 1];
  if (!(bar.time > last.time)) return null;

  /* حارس التقسيمات: قفزة بحجم حدث رأس مال بين آخر شمعة وهذه تعني أن
   * الاثنتين على أساسين مختلفين، وإلحاقها يخلق فجوة كاذبة تُفسد
   * المتوسطات. في هذه الحالة نترك السلسلة للمزوّد الأساسي، فهو الذي
   * يُعيد بناء التاريخ على الأساس الجديد. */
  const ratio = bar.close > last.close ? bar.close / last.close : last.close / bar.close;
  if (ratio >= 1.5) return null;

  bars.push({ ...bar });
  return { time: bar.time, close: bar.close, source: 'لقطة جلسة اليوم' };
}
