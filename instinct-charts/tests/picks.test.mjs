/* اختبارات ترشيحات الاستثمار: سلامة القائمة وصحة الحساب */

import fs from 'node:fs';
import { suite, test, assert, equal, close } from './harness.mjs';
import { pickMetrics, picksAgeDays } from '../www/js/picks.js';
import { MARKETS } from '../www/js/symbols.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL('../www/data/' + f, import.meta.url), 'utf8'));
const P = read('picks.json');
const F = read('fundamentals.json');
const known = new Set(MARKETS.flatMap((m) => m.items.map((i) => i.symbol)));

suite('سلامة قائمة الترشيحات', () => {
  test('عشرة أسهم مرتّبة 1 إلى 10 بلا تكرار', () => {
    equal(P.picks.length, 10, 'العدد');
    equal(P.picks.map((p) => p.rank).join(), '1,2,3,4,5,6,7,8,9,10', 'الترتيب');
    equal(new Set(P.picks.map((p) => p.symbol)).size, 10, 'بلا تكرار');
  });
  test('المستبعد بطلب المستخدم (البنك التجاري) غائب عن القائمة', () => {
    assert(P.excluded.includes('COMI.CA'), 'مدرج في المستبعدين');
    assert(!P.picks.some((p) => p.symbol === 'COMI.CA'), 'غير موجود في الترشيحات');
  });
  test('كل سهم له رمز معروف وقوائم مالية وسبب وخطر ومصدر ونتيجة فترة', () => {
    for (const p of P.picks) {
      assert(known.has(p.symbol), p.symbol + ' غير معروف في القوائم');
      assert(F.stocks[p.symbol]?.fy?.length, p.symbol + ' بلا قوائم مالية');
      assert(p.thesis && p.risk && p.tag, p.symbol + ' ينقصه نص');
      assert(/^https:\/\//.test(p.q?.src?.url || ''), p.symbol + ' بلا مصدر');
      assert(p.q.cur > 0 && p.q.prev > 0, p.symbol + ' أرقام الفترة');
    }
  });
  test('تاريخ الترشيح صالح، والمستبعَدون لهم سبب', () => {
    assert(picksAgeDays(P.asOf) != null, 'asOf');
    P.dropped.forEach((d) => assert(known.has(d.symbol) && d.why.length > 20, d.symbol));
  });
  test('لا سهم مرشَّح مذكور بين المشطوبين', () => {
    const top = new Set(P.picks.map((p) => p.symbol));
    P.dropped.forEach((d) => assert(!top.has(d.symbol), d.symbol));
  });
});

suite('حساب مقاييس السهم المرشَّح', () => {
  const rec = { fy: [{ p: 'Dec 2025', ni: 1e9, eq: 8e9, sh: 1e9, opInc: null, cfo: 1.2e9, bv: 8 }] };
  const pick = { symbol: 'X.CA', q: { cur: 0.9, prev: 0.6 } };
  test('أرباح آخر 12 شهرًا = السنة المالية − الفترة المقابلة + الفترة الحالية', () => {
    const m = pickMetrics(pick, rec, 10, null);
    assert(m.ok, 'ok');
    close(m.ttmNi, 1.3e9, 1, 'ttm');
    close(m.peFy, 10, 1e-9, 'P/E على السنة');
    close(m.peTtm, 10 / 1.3, 1e-9, 'P/E على 12 شهرًا');
    close(m.pb, 10 / 8, 1e-9, 'P/B على القيمة الدفترية المعلنة');
    close(m.growthQ, 0.5, 1e-9, 'نمو الفترة');
  });
  test('بلا سعر أو بلا قوائم: لا مقاييس بدل رقم مختلَق', () => {
    equal(pickMetrics(pick, rec, null, null).ok, false, 'بلا سعر');
    equal(pickMetrics(pick, null, 10, null).ok, false, 'بلا قوائم');
  });
  test('أرباح 12 شهرًا غير موجبة: لا مضاعف', () => {
    const bad = { symbol: 'X.CA', q: { cur: 0.1, prev: 5 } };
    equal(pickMetrics(bad, rec, 10, null).peTtm, null, 'سالب');
  });
  test('بلا نتيجة فترة: يبقى مضاعف السنة فقط', () => {
    const m = pickMetrics({ symbol: 'X.CA' }, rec, 10, null);
    equal(m.peTtm, null, 'ttm');
    close(m.peFy, 10, 1e-9, 'سنة');
    equal(m.growthQ, null, 'نمو');
  });
  test('كل ترشيحات القائمة تُحسب بسعر وهمي دون أخطاء', () => {
    for (const p of P.picks) {
      const m = pickMetrics(p, F.stocks[p.symbol], 50, F.market);
      assert(m.ok && m.peFy > 0 && m.peTtm > 0, p.symbol);
    }
  });
  test('عمر الترشيح بالأيام', () => {
    equal(picksAgeDays('2026-12-05', Date.parse('2026-12-15')), 10, '10 أيام');
    equal(picksAgeDays('نص', Date.now()), null, 'تاريخ غير صالح');
  });
});
