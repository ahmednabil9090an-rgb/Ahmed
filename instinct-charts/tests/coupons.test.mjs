/* الكوبونات: قراءة إعلان «نهاية الحق» وحالته يوم العرض (coupons.js) */

import { suite, test, assert, equal } from './harness.mjs';
import { parseCouponNews, latestCoupon, couponFor, egxSessionsBetween, nextSession, normalizeDigits, arDay } from '../www/js/coupons.js';

// إعلان حقيقي من أخبار مباشر (6 ديسمبر 2026)
const ARCC = {
  headline: 'البورصة تعلن نهاية حق وموعد توزيع كوبون العربية للأسمنت',
  publishDate: Date.parse('2026-12-06T12:03:07Z'),
  body:
    '<div><p>القاهرة - مباشر: أعلنت البورصة المصرية نهاية حق وموعد التوزيع النقدي لشركة العربية للأسمنت.</p>' +
    '<p>​وبحسب إفصاح لبورصة مصر، اليوم الأحد؛ ينتهي الحق في التوزيع النقدي لمشتري السهم حتى نهاية جلسة يوم الأحد 20 ديسمبر الجاري.</p>' +
    '<p>​ومن المقرر توزيع الكوبون رقم (19) بواقع 4.250 جنيه للسهم الواحد، وذلك اعتباراً من 23 ديسمبر الجاري.</p></div>',
};

suite('الكوبونات — قراءة الإعلان', () => {
  test('المبلغ وآخر يوم والصرف ورقم الكوبون', () => {
    const c = parseCouponNews(ARCC);
    equal(c.amount, 4.25);
    equal(c.lastDay, '2026-12-20');
    equal(c.payFrom, '2026-12-23');
    equal(c.coupon, 19);
    equal(c.published, '2026-12-06');
  });
  test('المبلغ بالقروش والأرقام العربية', () => {
    const c = parseCouponNews({
      headline: 'نهاية حق كوبون', publishDate: Date.parse('2026-03-01'),
      body: 'ينتهي الحق في التوزيع النقدي بنهاية جلسة يوم الخميس ١٢ مارس، بواقع ٦٦ قرشًا للسهم اعتبارًا من ١٧ مارس',
    });
    equal(c.amount, 0.66);
    equal(c.lastDay, '2026-03-12');
    equal(c.payFrom, '2026-03-17');
    equal(normalizeDigits('٤٫٢٥'), '4.25');
  });
  test('إعلان في آخر السنة عن يناير = السنة التالية', () => {
    const c = parseCouponNews({
      headline: 'نهاية حق كوبون', publishDate: Date.parse('2026-12-28'),
      body: 'ينتهي الحق في التوزيع النقدي حتى نهاية جلسة يوم الأحد 10 يناير بواقع 1.5 جنيه للسهم اعتباراً من 13 يناير',
    });
    equal(c.lastDay, '2027-01-10');
    equal(c.payFrom, '2027-01-13');
  });
  test('خبر غير التوزيع، أو توزيع بلا تاريخ أو مبلغ = لا شيء', () => {
    equal(parseCouponNews({ headline: 'أرباح العربية للأسمنت ترتفع 20%', publishDate: 0, body: 'ارتفعت الأرباح' }), null);
    equal(parseCouponNews({ headline: 'العربية للأسمنت تقترح توزيع كوبون نقدي', publishDate: 0, body: 'اقترح المجلس توزيع كوبون' }), null);
    equal(parseCouponNews(null), null);
  });
  test('الأحدث نشرًا يغلب', () => {
    const older = { ...ARCC, publishDate: Date.parse('2026-03-31'), body: ARCC.body.replace('20 ديسمبر', '9 أبريل').replace('4.250', '5.340') };
    equal(latestCoupon([older, ARCC]).amount, 4.25);
  });
});

suite('الكوبونات — حالته يوم العرض', () => {
  const data = { items: { 'ARCC.CA': parseCouponNews(ARCC) } };
  test('قبل آخر يوم: قادم وعدد الجلسات الباقية (الأحد–الخميس)', () => {
    const c = couponFor(data, 'ARCC.CA', new Date('2026-12-08T15:00:00Z'));
    equal(c.state, 'upcoming');
    equal(c.sessionsLeft, 8, '9 و10 و13–17 و20 ديسمبر');
  });
  test('يوم آخر حق نفسه ما زال قادمًا، وبعده حديث ثم يختفي', () => {
    equal(couponFor(data, 'ARCC.CA', new Date('2026-12-20T09:00:00Z')).state, 'upcoming');
    equal(couponFor(data, 'ARCC.CA', new Date('2026-12-21T09:00:00Z')).state, 'recent');
    equal(couponFor(data, 'ARCC.CA', new Date('2027-01-05T09:00:00Z')), null);
    equal(couponFor(data, 'EGAL.CA'), null);
    equal(couponFor(null, 'ARCC.CA'), null);
  });
  test('أول جلسة بعد آخر يوم تتخطّى الجمعة والسبت', () => {
    equal(nextSession('2026-12-20'), '2026-12-21');
    equal(nextSession('2026-12-17'), '2026-12-20', 'الخميس ← الأحد');
    equal(egxSessionsBetween('2026-12-17', '2026-12-20'), 1);
    equal(arDay('2026-12-20'), '20 ديسمبر');
  });
});
