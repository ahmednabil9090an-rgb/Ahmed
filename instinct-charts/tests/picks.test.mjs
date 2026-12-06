/* اختبارات ترشيحات الاستثمار: سلامة القائمة وصحة الحساب */

import fs from 'node:fs';
import { suite, test, assert, equal, close } from './harness.mjs';
import { pickMetrics, picksAgeDays } from '../www/js/picks.js';
import { MARKETS, CONVENTIONAL_BANKS, ISLAMIC_BANKS, recommendable, isConventionalBank } from '../www/js/symbols.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL('../www/data/' + f, import.meta.url), 'utf8'));
const P = read('picks.json');
const F = read('fundamentals.json');
const known = new Set(MARKETS.flatMap((m) => m.items.map((i) => i.symbol)));

suite('سلامة قائمة الترشيحات', () => {
  test('الأسهم مرتّبة من 1 بلا فجوة ولا تكرار', () => {
    const n = P.picks.length;
    assert(n >= 5 && n <= 10, 'العدد ' + n);
    equal(P.picks.map((p) => p.rank).join(), Array.from({ length: n }, (_, i) => i + 1).join(), 'الترتيب');
    equal(new Set(P.picks.map((p) => p.symbol)).size, n, 'بلا تكرار');
  });
  test('لا بنك غير إسلامي في الترشيحات، وكلها مدرجة في المستبعدين بسبب', () => {
    for (const s of CONVENTIONAL_BANKS) {
      assert(!P.picks.some((p) => p.symbol === s), s + ' ما زال مرشّحًا');
      assert(P.excluded.includes(s) && P.excludedWhy[s], s + ' بلا سبب استبعاد');
    }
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

import { scenarios } from '../www/js/picks.js';

suite('سيناريوهات السنة', () => {
  test('الأساسي = نمو + توزيعات، والمتحفظ أقل منه والمتفائل أعلى منه', () => {
    const s = scenarios({ fwd: { g: 10 } }, { div: 4 });
    close(s.base, 0.14, 1e-9, 'أساسي');
    close(s.bear, 0.85 * 0.85 - 1 + 0.04, 1e-9, 'متحفظ');
    close(s.bull, 1.2 * 1.15 - 1 + 0.04, 1e-9, 'متفائل');
    assert(s.bear < s.base && s.base < s.bull, 'الترتيب');
  });
  test('توزيعات مخصّصة تتغلّب على المعلنة، ونمو صفر يبقى متفائله 15٪ على الأقل', () => {
    const s = scenarios({ fwd: { g: 0, div: 8 } }, { div: 14 });
    close(s.div, 0.08, 1e-9, 'التوزيع المخصّص');
    close(s.bull, 1.15 * 1.15 - 1 + 0.08, 1e-9, 'متفائل بحدّ أدنى');
  });
  test('بلا افتراض نمو: لا سيناريوهات', () => {
    equal(scenarios({}, {}), null, 'null');
  });
  test('كل ترشيح له افتراض نمو وسبب مكتوب، وسيناريوهاته مرتّبة', () => {
    for (const p of P.picks) {
      assert(p.fwd && typeof p.fwd.g === 'number' && p.fwd.why?.length > 15, p.symbol + ' بلا افتراض');
      const s = scenarios(p, { div: null }, P.scenario);
      assert(s.bear < s.base && s.base < s.bull, p.symbol + ' ترتيب السيناريوهات');
    }
  });
  test('الأسهم التي سأل عنها المستخدم لها رأي مكتوب وليست بين المرشَّحين', () => {
    const top = new Set(P.picks.map((p) => p.symbol));
    for (const r of P.reviewed) {
      assert(known.has(r.symbol) && r.verdict && r.why.length > 40, r.symbol);
      assert(!top.has(r.symbol), r.symbol + ' مرشَّح ومراجَع معًا');
    }
  });
});

suite('تصنيف البنوك', () => {
  test('كل بنك مدرج في القوائم مصنّف إسلاميًا أو تقليديًا', () => {
    const banks = MARKETS.flatMap((m) => m.items).filter((i) => /بنك|مصرف/.test(i.ar) || /\bbank\b/i.test(i.en || ''));
    for (const b of banks) {
      if (/Banking Technology/i.test(b.en || '')) continue; // فوري شركة مدفوعات لا بنك
      assert(ISLAMIC_BANKS.includes(b.symbol) || CONVENTIONAL_BANKS.includes(b.symbol), b.symbol + ' غير مصنّف');
    }
  });
  test('التقليدي لا يُرشَّح، والإسلامي يُرشَّح، والأسهم الأخرى كالعادة', () => {
    equal(recommendable('HDBK.CA'), false);
    equal(recommendable('COMI.CA'), false);
    equal(recommendable('ADIB.CA'), true);
    equal(recommendable('FAIT.CA'), true);
    equal(recommendable('ORWE.CA'), true);
    equal(isConventionalBank('cieb.ca'), true);
  });
});
