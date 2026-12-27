#!/usr/bin/env node
/*
 * دراسة ثلاث إشارات: التجميع والتصريف (accum.js)، نزل لوحده (weather.js)، المدى المتوقع (range.js).
 *
 *   node tools/validate-signals.mjs [--port 8099] [--cuts] [--cuts-until 2022] [--cache file.json]
 *
 * --cuts يطبع جداول CUTS من جديد (توزيع كل علامة على كل الأسهم منذ 2017) لتُنسخ إلى accum.js.
 * --cuts --cuts-until 2022 يبني الجداول مما قبل 2022 وحده، فتكون سنوات 2022 وما بعدها خارج العيّنة.
 * العائد الزائد = عائد السهم معدّلًا بالكوبونات ناقص متوسط عائد كل الأسهم في الجلسات نفسها. الإشارة
 * تُحسب بإغلاق الجلسة والعائد يبدأ منه. t على متوسطات فترات غير متداخلة (التجميع) أو شهرية (الهبوط).
 * حدود: القائمة أسهم موجودة اليوم (تحيّز بقاء)، وجداول CUTS نفسها مأخوذة من الفترة كلها.
 */
import fs from 'node:fs';
import { MARKETS, MARKET_INDEX, isChartOnly } from '../www/js/symbols.js';
import { withDividends } from '../www/js/coupons.js';
import { accumParts, accumAt, marketReturns, mixOf, CUTS, ACCUM_MIN_BARS, _internals } from '../www/js/accum.js';
import { soloDropAt, SOLO_RULE } from '../www/js/weather.js';
import { analyzeLiquidity } from '../www/js/liquidity.js';
import { analyzeMoneyFlow } from '../www/js/moneyflow.js';
import { dailyVol, expectedRange, RANGE_N, TOUCH } from '../www/js/range.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('port', '8099');
const CACHE = opt('cache', null);
const UNTIL = opt('cuts-until', '9999');

const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const tOf = (a) => mean(a) / (sd(a) / Math.sqrt(a.length || 1));
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const share = (a, f) => (a.filter(f).length / (a.length || 1)) * 100;
const p2 = (v) => (v * 100).toFixed(2);
const day = (t) => Math.floor(t / 86400);
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);

/* البيانات: عشرة طلبات معًا */
let raw = CACHE && fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : null;
if (!raw) {
  raw = {};
  const get = async (s) => { const d = await (await fetch(`http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(s)}&tf=1d`)).json(); return { bars: d.bars, divs: d.meta?.divs || [], adj: (d.meta?.adjustments || []).map((a) => a.date) }; };
  const queue = [...new Set(MARKETS.flatMap((m) => m.items.map((i) => i.symbol)))].filter((s) => (/\.CA$/i.test(s) && !isChartOnly(s)) || s === MARKET_INDEX);
  await Promise.all(Array.from({ length: 10 }, async () => { while (queue.length) { const s = queue.shift(); try { raw[s] = await get(s); } catch { /* سهم تعذّر */ } } }));
  if (CACHE) fs.writeFileSync(CACHE, JSON.stringify(raw));
}
const mkt = marketReturns(raw[MARKET_INDEX].bars);
const S = Object.entries(raw)
  .filter(([s, d]) => s !== MARKET_INDEX && d.bars?.length > 300)
  .map(([sym, d]) => {
    const bars = withDividends(d.bars, d.divs);
    const n = bars.length;
    const jump = new Int32Array(n + 1);
    const value = new Float64Array(n);
    let s = 0;
    for (let i = 0; i < n; i++) {
      jump[i + 1] = jump[i] + (i && Math.abs(bars[i].close / bars[i - 1].close - 1) > 0.35 ? 1 : 0);
      s += bars[i].close * (bars[i].volume || 0);
      if (i >= 20) s -= bars[i - 20].close * (bars[i - 20].volume || 0);
      value[i] = i >= 19 ? s / 20 : 0;
    }
    return { sym, bars, n, jump, value, adj: new Set(d.adj.map((x) => Math.floor(Date.parse(x) / 864e5))), usual: _internals.usualVolume(bars) };
  });
console.log(`أسهم: ${S.length}، من ${iso(Math.min(...S.map((s) => s.bars[0].time)))} إلى ${iso(Math.max(...S.map((s) => s.bars[s.n - 1].time)))}`);

const usable = (s, i, h) => i >= 120 && i + h < s.n && s.value[i] >= 1e6 && s.jump[i + h + 1] === s.jump[i - 119];
const fwd = (s, i, h) => s.bars[i + h].close / s.bars[i].close - 1;
const MK = {};
const market = (h) => (MK[h] ||= (() => {
  const m = new Map();
  for (const s of S) for (let i = 120; i + h < s.n; i++) if (usable(s, i, h)) { const o = m.get(day(s.bars[i].time)) || [0, 0]; o[0] += fwd(s, i, h); o[1]++; m.set(day(s.bars[i].time), o); }
  return new Map([...m].filter(([, o]) => o[1] >= 15).map(([d, o]) => [d, o[0] / o[1]]));
})());
const excess = (s, i, h) => { const m = market(h).get(day(s.bars[i].time)); return m == null || !usable(s, i, h) ? null : fwd(s, i, h) - m; };

/* 0) الجداول */
if (args.includes('--cuts')) {
  const keys = ['updn', 'bvc', 'absorb', 'hold', 'crowd'];
  const all = Object.fromEntries(keys.map((k) => [k, []]));
  const parts = [];
  for (const s of S) for (let i = ACCUM_MIN_BARS; i < s.n; i += 3) {
    if (iso(s.bars[i].time) >= UNTIL) break;
    const p = accumParts(s.bars, i, mkt, s.usual);
    if (!p) continue;
    parts.push(p);
    for (const k of keys) if (p[k] != null) all[k].push(p[k]);
  }
  const cut = (a) => { const z = a.sort((x, y) => x - y); return Array.from({ length: 21 }, (_, k) => +z[Math.min(z.length - 1, Math.floor((k / 20) * z.length))].toFixed(4)); };
  const cuts = Object.fromEntries(keys.map((k) => [k, cut(all[k])]));
  cuts.mix = cut(parts.map((p) => mixOf(p, cuts)));
  console.log(`جداول من ${parts.length} قراءة`);
  for (const k of ['updn', 'bvc', 'absorb', 'hold', 'mix', 'crowd']) console.log(`  ${k}: [${cuts[k].map((v) => +v.toFixed(k === 'mix' ? 1 : 3 + (k === 'hold'))).join(', ')}],`);
  Object.assign(CUTS, cuts);
}

/* 1) التجميع والتصريف: لقطة كل H جلسة بأربع بدايات، لكل لقطة متوسط كل حالة، وt عليها */
console.log('\n== 1) التجميع والتصريف (العائد الزائد عن السوق)');
const days = [...market(5).keys()].sort((a, b) => a - b);
const read = new Map();
const zoneAt = (s, i) => { const k = s.sym + i; if (!read.has(k)) read.set(k, accumAt(s.bars, i, mkt, s.usual)); return read.get(k); };
const NAMES = { dist: 'تصريف', crowded: 'زحمة', accum: 'تجميع', none: 'لا شيء' };
for (const s of S) s.at = new Map(s.bars.map((b, i) => [day(b.time), i]));
for (const H of [5, 20, 60]) {
  const offs = [0, 0.25, 0.5, 0.75].map((f) => Math.round(f * H)).filter((v, i, a) => a.indexOf(v) === i);
  const res = {};
  for (const off of offs) for (let k = off; k < days.length; k += H) {
    const g = {};
    for (const s of S) {
      const i = s.at.get(days[k]);
      if (i == null) continue;
      const x = excess(s, i, H);
      if (x == null) continue;
      const r = zoneAt(s, i);
      if (!r) continue;
      (g[r.zone] ||= []).push([x, fwd(s, i, H)]);
    }
    for (const z in g) if (g[z].length >= 3) (res[z] ||= []).push({ off, d: days[k], x: mean(g[z].map((r) => r[0])), rows: g[z] });
  }
  for (const z of ['accum', 'crowded', 'none', 'dist']) {
    const l = res[z] || [];
    const rows = l.flatMap((p) => p.rows);
    const ts = offs.map((o) => tOf(l.filter((p) => p.off === o).map((p) => p.x)).toFixed(1));
    const half = (a, b) => p2(mean(l.filter((p) => iso(p.d * 86400) >= a && iso(p.d * 86400) < b).map((p) => p.x)));
    const yrs = {};
    for (const p of l) (yrs[iso(p.d * 86400).slice(0, 4)] ||= []).push(p.x);
    const pos = Object.values(yrs).filter((a) => mean(a) > 0).length;
    console.log(`  ${String(H).padStart(2)}ج ${NAMES[z].padEnd(7)} n=${String(rows.length).padStart(6)} زائد ${p2(mean(l.map((p) => p.x)))} (t ${ts.join('/')}) وسيط ${p2(med(rows.map((r) => r[0])))} سبق السوق ${share(rows, (r) => r[0] > 0).toFixed(0)}٪ صعد ${share(rows, (r) => r[1] > 0).toFixed(0)}٪ خسر +10٪ ${share(rows, (r) => r[1] < -0.1).toFixed(0)}٪ | حتى 2021 ${half('2000', '2022')} منذ 2022 ${half('2022', '2100')} | سنوات موجبة ${pos}/${Object.keys(yrs).length}`);
    if (H === 20 && z !== 'none') console.log('       ' + Object.entries(yrs).map(([y, a]) => `${y}: ${p2(mean(a))}`).join('  '));
  }
}

/* 1ب) أول يوم في الحالة مقابل ما استمر، وقراءتا «السيولة» و«تدفّق الأموال» في صفحة الخطة (وصف حجم، لا إشارة) */
console.log('\n== 1ب) أول يوم أم مستمر، ولوحتا السيولة والتدفّق (20 جلسة، كل القراءات معًا)');
{
  const H = 20;
  const g = {};
  for (const off of [0, 5, 10, 15]) for (let k = off; k < days.length; k += H) for (const s of S) {
    const i = s.at.get(days[k]);
    if (i == null || i < 130) continue;
    const x = excess(s, i, H);
    if (x == null) continue;
    const add = (name) => (g[name] ||= []).push({ x, y: iso(s.bars[i].time).slice(0, 4) });
    const r = zoneAt(s, i);
    if (r && (r.zone === 'accum' || r.zone === 'dist')) add(`${NAMES[r.zone]} (الكل)`);
    if (r && (r.zone === 'accum' || r.zone === 'dist')) add(`${NAMES[r.zone]} — ${zoneAt(s, i - 1)?.zone === r.zone ? 'مستمر' : 'أول يوم'}`);
    const w = s.bars.slice(i - 110, i + 1); // أطول نافذة تحتاجها اللوحتان
    const L = analyzeLiquidity(w, { symbol: s.sym, currency: 'EGP' });
    const M = analyzeMoneyFlow(w);
    if (L.ok) add('السيولة: ' + L.volumeRead.verdict);
    if (M.ok) add('التدفّق: ' + M.verdict.label);
  }
  for (const name of Object.keys(g).sort()) {
    const l = g[name];
    const yrs = {};
    for (const e of l) (yrs[e.y] ||= []).push(e.x);
    console.log(`  ${name.padEnd(42)} n=${String(l.length).padStart(5)} زائد ${p2(mean(l.map((e) => e.x)))} وسيط ${p2(med(l.map((e) => e.x)))} سبق السوق ${share(l, (e) => e.x > 0).toFixed(0)}٪ سنوات موجبة ${Object.values(yrs).filter((a) => mean(a) > 0).length}/${Object.keys(yrs).length}`);
  }
}

/* 2) نزل لوحده */
console.log('\n== 2) نزل لوحده (5 جلسات −10٪ والسوق يفسّر أقل من ربعها)');
const byMonth = (rows) => { const g = {}; for (const r of rows) (g[iso(r.t).slice(0, 7)] ||= []).push(r.x); return tOf(Object.values(g).map(mean)); };
for (const h of [5, 20, 60]) {
  const out = { true: [], false: [] };
  for (const s of S) {
    let last = -99;
    for (let i = 130; i < s.n - h; i++) {
      if (i - last < SOLO_RULE.n) continue;
      const ev = soloDropAt(s.bars, i, mkt, s.adj);
      if (!ev) continue;
      const x = excess(s, i, h);
      if (x == null) continue;
      last = i;
      out[ev.alone].push({ t: s.bars[i].time, x, r: fwd(s, i, h) });
    }
  }
  for (const k of ['true', 'false']) {
    const l = out[k];
    const yrs = {};
    for (const e of l) (yrs[iso(e.t).slice(0, 4)] ||= []).push(e.x);
    console.log(`  ${String(h).padStart(2)}ج ${k === 'true' ? 'لوحده  ' : 'مع السوق'} n=${l.length} زائد ${p2(mean(l.map((e) => e.x)))} (t ${byMonth(l).toFixed(1)}) وسيط ${p2(med(l.map((e) => e.x)))} سبق السوق ${share(l, (e) => e.x > 0).toFixed(0)}٪ صعد ${share(l, (e) => e.r > 0).toFixed(0)}٪ نزل +10٪ كمان ${share(l, (e) => e.r < -0.1).toFixed(0)}٪ سنوات سالبة ${Object.values(yrs).filter((a) => mean(a) < 0).length}/${Object.keys(yrs).length}`);
  }
}
{
  const l = [];
  for (const s of S) for (let i = 130; i < s.n - 20; i += 5) { const x = excess(s, i, 20); if (x != null) l.push([x, fwd(s, i, 20)]); }
  console.log(`  المعتاد 20ج: سبق السوق ${share(l, (r) => r[0] > 0).toFixed(0)}٪ صعد ${share(l, (r) => r[1] > 0).toFixed(0)}٪ نزل +10٪ ${share(l, (r) => r[1] < -0.1).toFixed(0)}٪`);
}

/* 3) المدى المتوقع */
console.log('\n== 3) المدى المتوقع (20 جلسة)');
{
  const yr = {};
  const touch = TOUCH.slice(1).map(() => [0, 0]);
  for (const s of S) {
    const vol = dailyVol(s.bars);
    for (let i = 130; i < s.n - RANGE_N; i += 5) {
      if (!usable(s, i, RANGE_N)) continue;
      const r = expectedRange(s.bars, i, vol);
      if (!r) continue;
      const e = s.bars[i + RANGE_N].close;
      const y = (yr[iso(s.bars[i].time).slice(0, 4)] ||= [0, 0, 0, 0]);
      y[e < r.lo ? 0 : e > r.hi ? 2 : 1]++;
      y[3]++;
      let lo = Infinity;
      for (let k = i + 1; k <= i + RANGE_N; k++) lo = Math.min(lo, s.bars[k].close);
      TOUCH.slice(1).forEach(([d], k) => { touch[k][1]++; if (lo <= r.close * Math.exp(-d * r.week)) touch[k][0]++; });
    }
  }
  const tot = Object.values(yr).reduce((a, y) => a.map((v, k) => v + y[k]), [0, 0, 0, 0]);
  console.log(`  داخل المدى ${((tot[1] / tot[3]) * 100).toFixed(1)}٪ تحته ${((tot[0] / tot[3]) * 100).toFixed(1)}٪ فوقه ${((tot[2] / tot[3]) * 100).toFixed(1)}٪ (n=${tot[3]})`);
  console.log('  ' + Object.entries(yr).map(([y, v]) => `${y}: ${((v[1] / v[3]) * 100).toFixed(0)}٪`).join('  '));
  console.log('  إقفال تحت مستوى خلال 20 جلسة: ' + TOUCH.slice(1).map(([d, p], k) => `${d}→${((touch[k][0] / touch[k][1]) * 100).toFixed(0)}٪ (الجدول ${p}٪)`).join('  '));
}
