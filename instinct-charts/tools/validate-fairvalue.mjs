#!/usr/bin/env node
/*
 * هل تتنبأ «القيمة العادلة» بشيء؟ اختبار نقطي-زمني على تاريخ السوق نفسه.
 *
 *   node tools/validate-fairvalue.mjs [--port 8099]
 *
 * لكل سنة مالية Y (قوائم ديسمبر Y): نبني القيمة العادلة بما كان متاحًا وقتها
 * فقط — القوائم حتى Y، ونموذج السوق من أسهم تلك السنة، والسعر بعد ثلاثة
 * أشهر من نهاية السنة (31 مارس Y+1، موعد معقول لنشر القوائم) — ثم نقيس
 * العائد اللاحق على 6 و12 شهرًا. إن كان للفجوة (القيمة العادلة ÷ السعر − 1)
 * قدرة تنبؤية فالأسهم الأرخص من قيمتها يجب أن تتفوّق لاحقًا.
 *
 * المقياس: الارتباط بين رتبة الفجوة ورتبة العائد اللاحق (IC) في كل سنة،
 * ثم متوسطه عبر السنوات ودلالته (لأن مقاطع السنوات الواحدة تتأثر بالسوق
 * كله، فالسنة هي وحدة الاستقلال لا السهم).
 *
 * حدود لا بدّ من ذكرها: الأسهم هي المدرجة الآن بقوائمها (انحياز البقاء)،
 * والمقاطع صغيرة، والفترة قصيرة وفيها صدمات كبرى (تعويم 2022 و2024).
 */

import { readCache } from './scrape-financials.mjs';
import { compactRecord } from './build-fundamentals.mjs';
import { estimateFairValue, buildMarketModel, spearman, bookValue } from '../www/js/fairvalue.js';
import { MARKETS, MARKET_INDEX } from '../www/js/symbols.js';

const port = process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : '8099';
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX);

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

// الأسعار المعدّلة
const prices = {};
for (const s of symbols) {
  try {
    const d = await (await fetch(`http://localhost:${port}/api/chart?symbol=${encodeURIComponent(s)}&tf=1d`)).json();
    if (d.bars?.length) prices[s] = d.bars.map((b) => [iso(b.time), b.close]);
  } catch { /* تُتجاوز */ }
}
const closeAt = (s, date) => {
  const arr = prices[s];
  if (!arr) return null;
  let lo = 0, hi = arr.length - 1, ans = null;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m][0] <= date) { ans = arr[m]; lo = m + 1; } else hi = m - 1; }
  return ans && ans[0] >= date.slice(0, 4) + '-01-01' ? ans[1] : ans?.[1] ?? null;
};
const first = Math.min(...Object.values(prices).map((a) => +a[0][0].slice(0, 4)));
console.log('بيانات الأسعار تبدأ من', first);

const full = {};
for (const s of symbols) { const r = compactRecord(readCache(s), { keep: Infinity }); if (r) full[s] = r; }
console.log('أسهم بقوائم:', Object.keys(full).length);

const rows = [];
for (let Y = first + 1; Y <= 2024; Y++) {
  const fyEnd = `${Y}-12-31`;
  const evalDate = `${Y + 1}-03-31`;
  const d6 = `${Y + 1}-09-30`;
  const d12 = `${Y + 2}-03-31`;
  const nowMs = Date.parse(evalDate);
  const recs = {};
  const px = {};
  for (const [s, rec] of Object.entries(full)) {
    const cut = rec.fy.filter((f) => +f.p.slice(-4) <= Y);
    const L = cut.find((f) => f.p === `Dec ${Y}`);
    if (!L || L.ni == null || !(L.eq > 0) || !(L.sh > 0) || !(L.pb > 0)) continue;
    const bvps = bookValue(L).bvps;
    const implied = L.pb * bvps; // سعر نهاية السنة بوحدة أسهم ذلك الوقت
    const adjEnd = closeAt(s, fyEnd);
    const adjEval = closeAt(s, evalDate);
    if (!adjEnd || !adjEval) continue;
    let r = implied / adjEnd; // يلتقط أثر التقسيمات اللاحقة على السعر المعدّل
    if (Math.abs(r - 1) < 0.04) r = 1;
    recs[s] = { asOf: `Dec ${Y}`, fy: cut };
    px[s] = adjEval * r;
  }
  const market = buildMarketModel(recs, px, { now: nowMs });
  for (const [s, rec] of Object.entries(recs)) {
    const fv = estimateFairValue(rec, px[s], market, { now: nowMs });
    if (!fv.ok || fv.fair == null) continue;
    const a0 = closeAt(s, evalDate);
    const a6 = closeAt(s, d6);
    const a12 = closeAt(s, d12);
    const byM = Object.fromEntries(fv.methods.map((m) => [m.id, m.value != null ? m.value / px[s] - 1 : null]));
    rows.push({
      Y, s, gap: fv.gapPct / 100, conf: fv.confidence.level, nm: fv.methods.filter((m) => m.value != null).length, byM,
      f6: a0 && a6 && Date.parse(d6) <= Date.now() ? a6 / a0 - 1 : null,
      f12: a0 && a12 && Date.parse(d12) <= Date.now() ? a12 / a0 - 1 : null,
    });
  }
}

function icByYear(getGap, horizon) {
  const out = [];
  const years = [...new Set(rows.map((r) => r.Y))].sort();
  for (const Y of years) {
    const R = rows.filter((r) => r.Y === Y && getGap(r) != null && r[horizon] != null);
    if (R.length < 12) continue;
    out.push({ Y, n: R.length, ic: spearman(R.map(getGap), R.map((r) => r[horizon])) });
  }
  return out;
}
function summarize(name, getGap, horizon) {
  const ics = icByYear(getGap, horizon);
  if (ics.length < 3) { console.log(name.padEnd(30), horizon, 'سنوات غير كافية'); return; }
  const v = ics.map((x) => x.ic);
  const t = mean(v) / (sd(v) / Math.sqrt(v.length));
  const pos = v.filter((x) => x > 0).length;
  console.log(`${name.padEnd(30)} ${horizon.padEnd(4)} IC متوسط ${mean(v) >= 0 ? '+' : ''}${mean(v).toFixed(3)} | موجب في ${pos}/${v.length} سنوات | t=${t.toFixed(2)} | n/سنة ${Math.round(mean(ics.map((x) => x.n)))}`);
  return ics;
}

console.log(`\nمشاهدات: ${rows.length} (سهم-سنة)  | سنوات: ${[...new Set(rows.map((r) => r.Y))].join(', ')}\n`);
console.log('=== القدرة التنبؤية: ارتباط رتبة الفجوة بالعائد اللاحق (IC) ===');
for (const h of ['f6', 'f12']) {
  summarize('الفجوة المركّبة (الوسيط)', (r) => r.gap, h);
  for (const [id, lbl] of [['pbRoe', 'مضاعف دفتري مبرَّر'], ['ownPb', 'مضاعف السهم التاريخي (دفترية)'], ['ownPe', 'معامل السهم التاريخي (ربحية)'], ['marketPe', 'معامل ربحية السوق']]) {
    summarize('  ' + lbl, (r) => r.byM[id], h);
  }
  console.log('');
}

// خماسيات: العائد اللاحق حسب خُمس الفجوة داخل كل سنة، ثم المتوسط
function quintiles(horizon) {
  const years = [...new Set(rows.map((r) => r.Y))].sort();
  const acc = [[], [], [], [], []];
  const spreads = [];
  for (const Y of years) {
    const R = rows.filter((r) => r.Y === Y && r[horizon] != null).sort((a, b) => a.gap - b.gap);
    if (R.length < 20) continue;
    const m = mean(R.map((r) => r[horizon]));
    const per = R.length / 5;
    const q = [0, 1, 2, 3, 4].map((k) => R.slice(Math.floor(k * per), Math.floor((k + 1) * per)));
    q.forEach((g, k) => acc[k].push(mean(g.map((r) => r[horizon])) - m));
    spreads.push(mean(q[4].map((r) => r[horizon])) - mean(q[0].map((r) => r[horizon])));
  }
  return { acc: acc.map((a) => (a.length ? mean(a) : null)), spreads };
}
for (const h of ['f6', 'f12']) {
  const { acc, spreads } = quintiles(h);
  console.log(`=== العائد اللاحق الزائد عن متوسط السنة حسب خُمس الفجوة (${h === 'f6' ? '6 شهور' : '12 شهرًا'}) ===`);
  console.log('  الخُمس الأول = الأغلى من قيمته … الخامس = الأرخص من قيمته');
  console.log('  ', acc.map((v, i) => `خ${i + 1}: ${v == null ? '—' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '٪'}`).join('  '));
  if (spreads.length >= 3) {
    const t = mean(spreads) / (sd(spreads) / Math.sqrt(spreads.length));
    console.log(`   فارق (الأرخص − الأغلى): ${(mean(spreads) * 100).toFixed(1)}٪ | موجب في ${spreads.filter((x) => x > 0).length}/${spreads.length} سنوات | t=${t.toFixed(2)}`);
  }
  console.log('');
}

// حسب الثقة
for (const lvl of ['high', 'medium', 'low']) {
  const R = rows.filter((r) => r.conf === lvl && r.f12 != null);
  if (R.length >= 15) console.log(`ثقة ${lvl.padEnd(6)}: n=${String(R.length).padStart(3)} | IC مجمّع (12ش) ${spearman(R.map((r) => r.gap), R.map((r) => r.f12)).toFixed(3)}`);
}
