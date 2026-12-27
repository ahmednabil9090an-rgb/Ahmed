/*
 * الكوبونات (التوزيعات النقدية) القادمة للأسهم المصرية.
 *
 * لماذا؟ يوم يتداول السهم بدون الكوبون (الجلسة التالية لآخر يوم شراء بالحق) تخفّض البورصة
 * سعره بقيمة الكوبون. التطبيق لا يعرف ذلك من الأسعار وحدها: يرى نزولًا مفاجئًا فيظنّه كسرًا،
 * ووقف الصفقة قد يُضرب آليًا والمشتري لم يخسر (الكوبون في حسابه). فيُنبَّه قبلها وبعدها.
 *
 * المصدر: إعلانات «نهاية الحق» في أخبار السهم على مباشر، تجمعها tools/coupons.mjs في
 * data/coupons.json (وفي النسخة المستقلة مضمَّنة في الصفحة: window.__COUPONS__).
 */

const MONTHS = {
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, إبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يونيه: 6,
  يوليو: 7, يوليه: 7, أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};
const MONTH_RE = Object.keys(MONTHS).join('|');

/** أرقام عربية-هندية ← لاتينية، وحذف علامات الاتجاه والمسافات الخفية */
export function normalizeDigits(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/[​-‏⁦-⁩ ]/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** «20 ديسمبر» بلا سنة ← تاريخ كامل: سنة الخبر، أو التالية إن وقع قبله بأكثر من شهر */
function resolveDate(day, monthName, publishedIso, explicitYear) {
  const m = MONTHS[monthName];
  if (!m || !(day >= 1 && day <= 31)) return null;
  if (explicitYear) return iso(+explicitYear, m, +day);
  const [py] = publishedIso.split('-').map(Number);
  let d = iso(py, m, +day);
  if (Date.parse(d) < Date.parse(publishedIso) - 31 * 864e5) d = iso(py + 1, m, +day);
  return d;
}

/**
 * يقرأ خبر «نهاية الحق» ويُرجع الكوبون، أو null إن لم يكن خبر توزيع نقدي بتاريخ ومبلغ.
 * @param {{ headline?: string, body?: string, teaser?: string, publishDate: number }} item
 */
export function parseCouponNews(item) {
  if (!item) return null;
  const text = normalizeDigits(`${item.headline || ''} ${item.body || item.teaser || ''}`).replace(/\s+/g, ' ');
  if (!/كوبون|التوزيع النقدي|توزيع نقدي/.test(text) || !/(?:ينتهي|نهاية) الحق/.test(text)) return null;
  const published = new Date(item.publishDate).toISOString().slice(0, 10);

  const amt = text.match(/بواقع\s*([\d.,]+)\s*(جنيه|قرش)/);
  if (!amt) return null;
  let amount = parseFloat(amt[1].replace(/,/g, ''));
  if (amt[2] === 'قرش') amount /= 100;
  if (!(amount > 0)) return null;

  // «حتى نهاية جلسة يوم الأحد 20 ديسمبر» — آخر يوم شراء بالحق
  const last = text.match(new RegExp(`(?:نهاية|بنهاية|إغلاق|بإغلاق)\\s*جلسة\\s*(?:يوم\\s*)?(?:\\S+\\s+)?(\\d{1,2})\\s*(${MONTH_RE})(?:\\s*(\\d{4}))?`));
  if (!last) return null;
  const lastDay = resolveDate(+last[1], last[2], published, last[3]);
  if (!lastDay) return null;

  const pay = text.match(new RegExp(`اعتبار[اًا]*\\s*من\\s*(?:يوم\\s*)?(?:\\S+\\s+)?(\\d{1,2})\\s*(${MONTH_RE})(?:\\s*(\\d{4}))?`));
  const no = text.match(/(?:الكوبون|كوبون)\s*رقم\s*\(?\s*(\d+)/);
  return {
    amount,
    lastDay,
    payFrom: pay ? resolveDate(+pay[1], pay[2], published, pay[3]) : null,
    coupon: no ? +no[1] : null,
    published,
    headline: item.headline ? normalizeDigits(item.headline).trim() : null,
  };
}

/** أحدث كوبون في أخبار سهم واحد (الأحدث نشرًا يغلب: قد تُصحَّح التواريخ في خبر لاحق) */
export function latestCoupon(items) {
  const found = (items || []).map(parseCouponNews).filter(Boolean);
  found.sort((a, b) => (a.published < b.published ? 1 : -1));
  return found[0] || null;
}

/** تاريخ اليوم بتوقيت القاهرة YYYY-MM-DD */
export function cairoDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);
}

/**
 * حالة كوبون السهم اليوم:
 *   'upcoming' — آخر يوم شراء بالحق اليوم أو بعده: الصفقة تتأثر إن امتدّت بعده.
 *   'recent'   — السعر خُفّض بالكوبون خلال الأيام العشرة الماضية: النزول من الكوبون لا كسر.
 * @returns {null | (object & { state: 'upcoming' | 'recent', sessionsLeft?: number })}
 */
export function couponFor(data, symbol, now = new Date()) {
  const c = data?.items?.[String(symbol || '').toUpperCase()];
  if (!c?.lastDay) return null;
  const today = cairoDate(now);
  if (today <= c.lastDay) return { ...c, state: 'upcoming', sessionsLeft: egxSessionsBetween(today, c.lastDay) };
  if (Date.parse(today) - Date.parse(c.lastDay) <= 10 * 864e5) return { ...c, state: 'recent' };
  return null;
}

/** جلسات البورصة المصرية (الأحد–الخميس) من بعد اليوم حتى آخر يوم شامل — بلا عطلات رسمية */
export function egxSessionsBetween(fromIso, toIso) {
  let n = 0;
  for (let t = Date.parse(fromIso) + 864e5; t <= Date.parse(toIso); t += 864e5) {
    const wd = new Date(t).getUTCDay(); // 0 الأحد … 4 الخميس
    if (wd <= 4) n++;
  }
  return n;
}

/** أول جلسة بعد تاريخ (الأحد–الخميس): يوم يتداول السهم بدون الكوبون */
export function nextSession(isoDate) {
  for (let t = Date.parse(isoDate) + 864e5; ; t += 864e5) {
    if (new Date(t).getUTCDay() <= 4) return new Date(t).toISOString().slice(0, 10);
  }
}

/** «20 ديسمبر» للعرض */
export function arDay(isoDate) {
  if (!isoDate) return '';
  const [, m, d] = isoDate.split('-').map(Number);
  const name = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][m - 1];
  return `${d} ${name}`;
}

let pending = null;
/** data/coupons.json أو النسخة المضمَّنة في الصفحة */
export function loadCoupons() {
  if (!pending) {
    pending = (async () => {
      if (typeof window !== 'undefined' && window.__COUPONS__ !== undefined) return window.__COUPONS__;
      try {
        const res = await fetch('data/coupons.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch {
        pending = null;
        return null;
      }
    })();
  }
  return pending;
}

/**
 * شموع معدّلة بالكوبونات: ما قبل يوم «بدون حق» يُخفَّض بقيمة الكوبون، فلا يُقرأ نزول ذلك اليوم بيعًا.
 * آخر سعر لا يتغيّر. الأسعار الأصلية تبقى للرسم والخطة؛ هذه للمؤشرات التي تقيس البيع والشراء فقط.
 * @param divs [[يوم, قيمة]] من meta.divs في provider.js — اليوم = الوقت ÷ 86400
 * @param coupon كوبون من coupons.json (lastDay آخر يوم لاستحقاقه) لم يصل للمزوّد بعد
 */
export function withDividends(bars, divs = [], coupon = null) {
  if (!bars?.length) return bars || [];
  const day = (b) => Math.floor(b.time / 86400);
  const list = [...(divs || [])];
  if (coupon?.lastDay && coupon.amount > 0) {
    const ex = Math.floor(Date.parse(coupon.lastDay) / 864e5) + 1;
    if (!list.some(([d]) => Math.abs(d - ex) <= 5)) list.push([ex, coupon.amount]);
  }
  const at = new Map();
  for (const [d, amount] of list) {
    const i = bars.findIndex((b) => day(b) >= d);
    if (i < 1 || day(bars[i]) - d > 10) continue;
    const k = 1 - amount / bars[i - 1].close;
    if (!(k > 0.4 && k < 1)) continue; // أكبر من 60٪ من السعر: وحدة مختلفة لا كوبون
    at.set(i, (at.get(i) || 1) * k);
  }
  if (!at.size) return bars;
  const out = new Array(bars.length);
  let f = 1;
  for (let i = bars.length - 1; i >= 0; i--) {
    const b = bars[i];
    out[i] = f === 1 ? b : { ...b, open: b.open * f, high: b.high * f, low: b.low * f, close: b.close * f };
    if (at.has(i)) f *= at.get(i);
  }
  return out;
}
