#!/usr/bin/env node
/*
 * هل نسبة الشراء/البيع في المنطقة تفرّق بين دعم يصمد ودعم ينكسر؟
 *   node tools/validate-flowzones.mjs [--port 8099] [--dir مجلد شموع محفوظة]
 *
 * لكل منطقة: أول عودة للسعر إليها بعد تأكيدها (بعد أن غادرها). «ارتدّ» = ابتعد 1×ATR عن حافتها
 * قبل أن يُغلق خلفها، خلال 20 جلسة. اللمس والارتداد في جلسة واحدة لا يُحسب (الترتيب مجهول).
 * الأهم: الفرق بين ثلث المناطق الأقوى وثلثها الأضعف، ومجاله بإعادة معاينة الأسهم (bootstrap).
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildFlowZones } from '../www/js/flowzones.js';
import { atr } from '../www/js/indicators.js';
import { MARKETS, MARKET_INDEX } from '../www/js/symbols.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const DIR = opt('dir', null);
const PORT = opt('port', '8099');
const HOLD = 20;
const symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX);

const rows = [];
let used = 0;
for (const sym of symbols) {
  let bars;
  try {
    bars = DIR
      ? JSON.parse(fs.readFileSync(path.join(DIR, sym + '.json'), 'utf8')).bars
      : (await (await fetch(`http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(sym)}&tf=1d`)).json()).bars;
  } catch { continue; }
  if (!bars || bars.length < 300) continue;
  used++;
  const A = atr(bars, 14);
  for (const z of buildFlowZones(bars)) {
    const sup = z.side === 'support';
    let away = false, t = null;
    for (let j = z.confirmedAt + 1; j < bars.length; j++) {
      const hit = sup ? bars[j].low <= z.top : bars[j].high >= z.bottom;
      if (!hit) away = true;
      else if (away) { t = j; break; }
      else if (sup ? bars[j].close < z.bottom : bars[j].close > z.top) break;
    }
    if (t == null || t + HOLD >= bars.length) continue;
    const goal = sup ? z.top + A[t] : z.bottom - A[t];
    let res = 'none';
    for (let j = t; j <= t + HOLD; j++) {
      if (sup ? bars[j].close < z.bottom : bars[j].close > z.top) { res = 'break'; break; }
      if (j > t && (sup ? bars[j].high >= goal : bars[j].low <= goal)) { res = 'bounce'; break; }
    }
    rows.push({ sym, side: z.side, year: new Date(bars[t].time * 1000).getUTCFullYear(), strong: sup ? z.buyPct : z.sellPct, ok: res === 'bounce' ? 1 : 0 });
  }
}

const rate = (a) => (a.length ? (100 * a.reduce((s, r) => s + r.ok, 0)) / a.length : NaN);
const f = (v) => v.toFixed(1);
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
console.log(`أسهم ${used} · عودات ${rows.length}`);
for (const side of ['support', 'resistance']) {
  const R = rows.filter((r) => r.side === side);
  const s = R.map((r) => r.strong).sort((a, b) => a - b);
  const q1 = s[Math.floor(s.length / 3)], q2 = s[Math.floor((2 * s.length) / 3)];
  const weak = (a) => a.filter((r) => r.strong <= q1), strong = (a) => a.filter((r) => r.strong > q2);
  const gap = (a) => rate(strong(a)) - rate(weak(a));
  const by = Object.values(Object.groupBy(R, (r) => r.sym));
  const sims = [];
  for (let k = 0; k < 1000; k++) sims.push(gap(by.flatMap(() => by[Math.floor(rnd() * by.length)])));
  sims.sort((a, b) => a - b);
  console.log(`\n${side}: ن=${R.length} · كل المناطق ${f(rate(R))}% · حدّا الثلثين ${f(q1)} / ${f(q2)}`);
  console.log(`  الأضعف ${f(rate(weak(R)))}% · الأوسط ${f(rate(R.filter((r) => r.strong > q1 && r.strong <= q2)))}% · الأقوى ${f(rate(strong(R)))}%`);
  console.log(`  الفرق ${f(gap(R))} نقطة · مجال 95%: ${f(sims[25])} إلى ${f(sims[974])}`);
  const years = Object.entries(Object.groupBy(R, (r) => r.year)).filter(([, a]) => a.length >= 100);
  console.log('  بالسنة:', years.map(([y, a]) => `${y}: ${f(gap(a))}`).join(' · '));
}
