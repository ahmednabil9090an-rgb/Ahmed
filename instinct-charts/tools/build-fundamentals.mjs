#!/usr/bin/env node
/*
 * يبني www/data/fundamentals.json من التجميع الخام (scrape-financials.mjs).
 *
 *   node tools/build-fundamentals.mjs [--port 8099]
 *
 * الملف هو ما يقرأه التطبيق: سجلّ مضغوط لكل سهم (آخر عشر سنوات مالية) +
 * نموذج السوق (انحدار المضاعف الدفتري على العائد، ومعامل ربحية السوق).
 * يُحمَّل في الويب والموبايل بالطريقة نفسها، فلا يحتاج التطبيق شبكةً ولا
 * متصفّحًا لحساب القيمة العادلة.
 *
 * الأسعار الحالية تُؤخذ من الخادم المحلي لأن نموذج السوق يقيس ما يدفعه
 * السوق الآن مقابل كل وحدة عائد.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCache } from './scrape-financials.mjs';
import { buildMarketModel } from '../www/js/fairvalue.js';
import { MARKETS, MARKET_INDEX, isChartOnly } from '../www/js/symbols.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'www', 'data', 'fundamentals.json');

const FY = /^[A-Z][a-z]{2} \d{4}$/;

/** قيمة صفّ لفترة بعينها: الربط بالتسمية لا بالموضع، فالصفحات قد تختلف أعمدتها */
function byLabel(table, row) {
  const out = {};
  const vals = table?.rows?.[row];
  if (!vals) return out;
  table.periods.forEach((p, i) => {
    if (FY.test(p)) out[p] = vals[i] ?? null;
  });
  return out;
}

/** يحوّل القراءة الخام إلى سجلّ مضغوط */
export function compactRecord(raw, { keep = 10 } = {}) {
  if (!raw?.ok) return null;
  const { income, balance, cashflow, stats, keyStats } = raw;
  const periods = income.periods.filter((p) => FY.test(p));
  if (!periods.length) return null;

  const ni = byLabel(income, 'Net income');
  const sh = byLabel(income, 'Average basic shares outstanding');
  const shStat = byLabel(stats, 'Total common shares outstanding');
  const op = byLabel(income, 'Operating income');
  const rev = byLabel(income, 'Total revenue');
  const eqInc = byLabel(income, 'Equity in earnings');
  const eq = byLabel(balance, 'Total equity');
  const nd = byLabel(balance, 'Net debt');
  const cfo = byLabel(cashflow, 'Cash flow from operating activities');
  const pe = byLabel(stats, 'Price to earnings ratio');
  const pb = byLabel(stats, 'Price to book ratio');
  const bv = byLabel(stats, 'Book value per share');

  const r = (v, d = 4) => (v == null || !isFinite(v) ? null : +v.toFixed(d));
  const fy = periods.map((p) => ({
    p,
    ni: ni[p] ?? null,
    eq: eq[p] ?? null,
    sh: sh[p] ?? shStat[p] ?? null,
    opInc: op[p] ?? null,
    cfo: cfo[p] ?? null,
    pe: r(pe[p], 2),
    pb: r(pb[p], 3),
    // القيمة الدفترية للسهم على حقوق المساهمين (لا إجمالي الملكية بأقليتها)
    bv: r(bv[p], 4),
  }));
  // آخر عشر سنوات تكفي؛ الأقدم لا يضيف للنموذج ويضخّم الملف
  const trimmed = keep === Infinity ? fy : fy.slice(-keep);
  const last = [...trimmed].reverse().find((f) => f.ni != null);
  if (!last) return null;
  const latestP = last.p;
  return {
    asOf: latestP,
    fy: trimmed,
    eqInc: eqInc[latestP] ?? null,
    netDebt: nd[latestP] ?? null,
    revenue: rev[latestP] ?? null,
    divYield: keyStats?.dividendYield ?? null,
    neverPaidDividends: !!keyStats?.neverPaidDividends,
  };
}

async function lastPrice(port, symbol) {
  try {
    const d = await (await fetch(`http://localhost:${port}/api/chart?symbol=${encodeURIComponent(symbol)}&tf=1d`)).json();
    const b = d.bars?.[d.bars.length - 1];
    return b?.close ?? null;
  } catch {
    return null;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const pi = args.indexOf('--port');
  const port = pi >= 0 ? args[pi + 1] : '8099';
  if (!/^\d+$/.test(String(port))) throw new Error('--port يحتاج رقم منفذ');
  const symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX && !isChartOnly(s));

  const stocks = {};
  const prices = {};
  let missing = 0;
  for (const sym of symbols) {
    const rec = compactRecord(readCache(sym));
    if (!rec) { missing++; continue; }
    stocks[sym] = rec;
    prices[sym] = await lastPrice(port, sym);
  }

  /* بلا أسعار لا يُبنى نموذج السوق، وكتابة الملف حينها تُسقط طريقتَي نموذج السوق من كل تقدير
   * في التطبيق بصمت: فيُرفض الحفظ بدل أن يُكتب ملف أعرج ويُعلَن النجاح. */
  const priced = Object.values(prices).filter((v) => v > 0).length;
  if (priced < Math.max(15, Math.ceil(Object.keys(stocks).length / 2))) {
    throw new Error(`أسعار صالحة لـ ${priced} سهمًا فقط من ${Object.keys(stocks).length}: هل الخادم المحلي يعمل على المنفذ ${port}؟ لم يُكتب شيء.`);
  }
  const market = buildMarketModel(stocks, prices);
  const out = {
    generatedAt: new Date().toISOString(),
    source: 'TradingView (FactSet) — قوائم سنوية. غير مرخّص لإعادة النشر؛ للاستخدام الشخصي.',
    market,
    stocks,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out));
  const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
  console.log(`✓ ${Object.keys(stocks).length} سهمًا (${missing} بلا قوائم) → ${path.relative(process.cwd(), OUT)} (${kb} ك.ب)`);
  console.log('نموذج السوق:', JSON.stringify({ n: market.n, medianPE: market.medianPE?.toFixed(1), peN: market.peN, medianPB: market.medianPB?.toFixed(2), pbRoe: market.pbRoe && { a: +market.pbRoe.a.toFixed(3), b: +market.pbRoe.b.toFixed(3), rho: +market.pbRoe.rho.toFixed(2) } }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('✗', e.message); process.exit(1); });
}
