#!/usr/bin/env node
/*
 * دراسة «طقس السوق»: مصدر الأرقام في www/js/weather.js، بلا نظر للمستقبل.
 *
 *   node tools/study-edges.mjs [--port 8099] [--scanner validate-scanner.jsonl]
 *
 * تقرأ الشموع اليومية لكل أسهم البورصة المصرية في القائمة من الخادم المحلي، ثم تقيس:
 *   1) اتّساع السوق (نسبة الأسهم فوق متوسطها الأسّي 50) ← عائد المؤشر متساوي الأوزان بعد 20 جلسة.
 *      ومع --scanner (ناتج tools/validate-scanner.mjs) نتيجة صفقات خطة التطبيق في كل حالة.
 *   2) المطاردة: بعد إغلاق +9٪ عند قمة الجلسة أو اختراق قمة سنة بحجم ≥ 2× المتوسط، العائد الزائد عن
 *      السوق لمن اشترى بإغلاق جلسة الحدث ولمن اشترى بإغلاق أول جلسة بعدها غير مقفولة على الحد،
 *      مع وقف عند قاع جلسة الحدث (أو 2 × ATR أيهما أبعد) وخروج بعد 10 جلسات، وعمولة 0.2٪ للجانب.
 *
 * حدود: القائمة أسهم موجودة اليوم (تحيّز بقاء)، والعيّنات المتداخلة تضخّم الدلالة فتُقاس t على
 * متوسطات شهرية أو عيّنات غير متداخلة. الأرقام تتغيّر قليلًا مع كل تحديث للبيانات.
 */
import fs from 'node:fs';
import { MARKETS, MARKET_INDEX } from '../www/js/symbols.js';
import { breadthHistory } from '../www/js/marketindex.js';
import { momentumEvent, squeezeBreak, sessionClose, REGIME } from '../www/js/weather.js';
import * as I from '../www/js/indicators.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('port', '8099');
const SCANNER = opt('scanner', null);
const FEE = 0.002, HOLD = 10;

const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const tOf = (a) => mean(a) / (sd(a) / Math.sqrt(a.length || 1));
const pct = (v, d = 2) => `${(v * 100).toFixed(d)}٪`;
const dayKey = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const month = (t) => dayKey(t).slice(0, 7);
const get = async (s) => (await (await fetch(`http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(s)}&tf=1d`)).json()).bars;

const syms = [...new Set(MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX))];
const members = [];
for (const s of syms) {
  try { const bars = (await get(s)).filter((b) => b.close > 0); if (bars.length > 300) members.push({ symbol: s, bars }); } catch { /* سهم تعذّر */ }
}
console.log(`أسهم: ${members.length}`);

/* مؤشر متساوي الأوزان من متوسط العوائد اليومية */
const byDay = new Map();
for (const { bars } of members) for (let i = 1; i < bars.length; i++) {
  const r = bars[i].close / bars[i - 1].close - 1;
  if (Math.abs(r) > 0.5) continue;
  const k = dayKey(bars[i].time);
  (byDay.get(k) || byDay.set(k, []).get(k)).push(r);
}
const days = [...byDay.keys()].sort();
const level = new Map();
let lv = 1;
for (const d of days) { const l = byDay.get(d); if (l.length >= 10) lv *= 1 + mean(l); level.set(d, lv); }
const idxDays = days.filter((d) => level.has(d));
const pos = new Map(idxDays.map((d, i) => [d, i]));
const fwd = (d, h) => { const i = pos.get(d); return i != null && i + h < idxDays.length ? level.get(idxDays[i + h]) / level.get(d) - 1 : null; };

/* 1) الاتّساع */
const breadth = breadthHistory(members, { keep: 100000 });
const lab = (p) => (p >= REGIME.strong ? 'strong' : p < REGIME.weak ? 'weak' : 'mid');
console.log('\n== 1) الاتّساع ← المؤشر بعد 20 جلسة (عيّنة كل 20 جلسة)');
const samples = breadth.filter((_, i) => i % 20 === 0).map(([t, p]) => ({ p, f: fwd(dayKey(t), 20) })).filter((x) => x.f != null);
for (const k of ['strong', 'mid', 'weak']) {
  const g = samples.filter((x) => lab(x.p) === k).map((x) => x.f);
  console.log(`  ${k.padEnd(6)} n=${g.length}  متوسط ${pct(mean(g), 1)}  صعد ${(mean(g.map((x) => (x > 0 ? 1 : 0))) * 100).toFixed(0)}٪`);
}
const bNow = breadth[breadth.length - 1];
console.log(`  الآن: ${bNow[1]}٪ (${dayKey(bNow[0])})`);

if (SCANNER && fs.existsSync(SCANNER)) {
  const bMap = new Map(breadth.map(([t, p]) => [dayKey(t), p]));
  const rows = fs.readFileSync(SCANNER, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.sim?.filled);
  console.log(`  صفقات الخطة (${SCANNER}):`);
  for (const k of ['strong', 'mid', 'weak']) {
    const g = rows.filter((r) => bMap.has(dayKey(r.time)) && lab(bMap.get(dayKey(r.time))) === k);
    const c = g.filter((r) => r.f?.a200 && r.row?.rr >= 2);
    const s = (a) => `${a.length} صفقة R ${mean(a.map((r) => r.sim.r)).toFixed(3)} رابحة ${(mean(a.map((r) => (r.sim.r > 0 ? 1 : 0))) * 100).toFixed(0)}٪ وقف ${(mean(a.map((r) => (r.sim.how === 'stop' ? 1 : 0))) * 100).toFixed(0)}٪`;
    console.log(`    ${k.padEnd(6)} كل: ${s(g)} | الأنظف: ${s(c)}`);
  }
}

/* 2) المطاردة */
console.log(`\n== 2) المطاردة (خروج بعد ${HOLD} جلسات)`);
const locked = (b, p) => b.close / p.close - 1 >= 0.09 && b.high - b.close <= 0.1 * (b.high - b.low || 1e-9) + 1e-9;
const out = { limit: { same: [], next: [], day1: [] }, breakout: { same: [], next: [], day1: [] } };
for (const { bars } of members) {
  const at = I.atr(bars, 14);
  for (let i = 260; i < bars.length - 2; i++) {
    const ev = momentumEvent(bars, i);
    if (!ev) continue;
    const o = out[ev.kind];
    const m1 = fwd(dayKey(bars[i].time), 1);
    if (m1 != null) o.day1.push({ t: bars[i].time, x: bars[i + 1].close / bars[i].close - 1 - m1 });
    let e = i + 1;
    while (e < bars.length && e <= i + 3 && locked(bars[e], bars[e - 1])) e++;
    for (const [mode, ei] of [['same', i], ['next', e]]) {
      if (ei > i + 3 || ei + HOLD >= bars.length) continue;
      const entry = bars[ei].close, stop = Math.min(bars[i].low, entry - 2 * at[ei]);
      let exit = bars[ei + HOLD].close, how = 'time';
      for (let k = ei + 1; k <= ei + HOLD; k++) if (bars[k].low <= stop) { exit = Math.min(stop, bars[k].high); how = 'stop'; break; }
      const net = (exit * (1 - FEE)) / (entry * (1 + FEE)) - 1;
      const m = fwd(dayKey(bars[ei].time), HOLD);
      if (m == null) continue;
      o[mode].push({ t: bars[i].time, net, x: net - m, how });
    }
  }
}
const byMonthT = (l) => { const g = new Map(); for (const r of l) (g.get(month(r.t)) || g.set(month(r.t), []).get(month(r.t))).push(r.x); return tOf([...g.values()].map(mean)); };
for (const [k, o] of Object.entries(out)) {
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`  ${k}: اليوم التالي ${pct(mean(o.day1.map((r) => r.x)))} فوق السوق (n=${o.day1.length})`);
  for (const mode of ['same', 'next']) {
    const l = o[mode];
    const yrs = {}; for (const r of l) (yrs[dayKey(r.t).slice(0, 4)] ||= []).push(r.x);
    console.log(`    ${mode === 'same' ? 'بإغلاق جلسة الحدث' : 'بإغلاق اليوم التالي'}: n=${l.length} زائد ${pct(mean(l.map((r) => r.x)))} (t ${byMonthT(l).toFixed(1)}) صافي ${pct(mean(l.map((r) => r.net)))} وسيط ${pct(med(l.map((r) => r.net)))} رابحة ${(mean(l.map((r) => (r.net > 0 ? 1 : 0))) * 100).toFixed(0)}٪ وقف ${(mean(l.map((r) => (r.how === 'stop' ? 1 : 0))) * 100).toFixed(0)}٪`);
    console.log('      ' + Object.entries(yrs).map(([y, a]) => `${y.slice(2)}:${(mean(a) * 100).toFixed(1)}`).join(' '));
  }
}

/* 3) الكسر بعد الانضغاط */
console.log('\n== 3) الخروج من انضغاط (العائد الزائد عن السوق)');
const sq = { down: [], up: [] };
for (const { bars } of members) {
  for (let i = 260; i < bars.length - 21; i++) {
    const ev = squeezeBreak(bars, i);
    if (!ev) continue;
    const d = dayKey(bars[i].time);
    const x = (h) => { const m = fwd(d, h); return m == null ? null : bars[i + h].close / bars[i].close - 1 - m; };
    sq[ev.dir].push({ t: bars[i].time, x1: x(1), x5: x(5), x10: x(10), x20: x(20) });
  }
}
for (const [k, l] of Object.entries(sq)) {
  const cols = ['x1', 'x5', 'x10', 'x20'].map((h) => {
    const g = l.filter((e) => e[h] != null).map((e) => ({ t: e.t, x: e[h] }));
    return `${h.slice(1)}ج ${pct(mean(g.map((e) => e.x)))} (t ${byMonthT(g).toFixed(1)})`;
  });
  const yrs = {}; for (const e of l) if (e.x10 != null) (yrs[dayKey(e.t).slice(0, 4)] ||= []).push(e.x10);
  const neg = Object.values(yrs).filter((a) => mean(a) < 0).length;
  console.log(`  ${k === 'down' ? 'كسر لأسفل' : 'اختراق لأعلى'} n=${l.length}  ${cols.join('  ')}  | سنوات سالبة (10ج) ${neg}/${Object.keys(yrs).length}`);
}

/* 4) يوم هبوط حاد للسوق */
console.log('\n== 4) بعد جلسة هبط فيها المؤشر متساوي الأوزان 2٪ فأكثر');
{
  const ret = idxDays.map((d, i) => (i ? level.get(d) / level.get(idxDays[i - 1]) - 1 : 0));
  const ev = idxDays.filter((d, i) => i > 0 && ret[i] <= -0.02);
  for (const h of [1, 5, 20]) {
    const g = ev.map((d) => fwd(d, h)).filter((x) => x != null);
    const all = idxDays.map((d) => fwd(d, h)).filter((x) => x != null);
    console.log(`  n=${ev.length} بعد ${h}ج: ${pct(mean(g))} (صعد ${(mean(g.map((x) => (x > 0 ? 1 : 0))) * 100).toFixed(0)}٪) مقابل كل الأيام ${pct(mean(all))} (صعد ${(mean(all.map((x) => (x > 0 ? 1 : 0))) * 100).toFixed(0)}٪)`);
  }
  const yrs = {}; for (const d of ev) { const f = fwd(d, 1); if (f != null) (yrs[d.slice(0, 4)] ||= []).push(f); }
  console.log('  الجلسة التالية حسب السنة: ' + Object.entries(yrs).map(([y, a]) => `${y.slice(2)}:${(mean(a) * 100).toFixed(2)}(${a.length})`).join(' '));
}

/* 5) إغلاق الجلسة منذ 2022 */
console.log('\n== 5) رادار الإقفال (الشراء بإغلاق جلسة الحدث، منذ 2022؛ after = الشراء بإغلاق اليوم التالي)');
{
  const res = { strong: [], limit: [] };
  for (const { bars } of members) {
    for (let i = 260; i < bars.length - 6; i++) {
      const k = sessionClose(bars, i);
      if (!k) continue;
      const d = dayKey(bars[i].time);
      if (d < '2022-01-01') continue;
      const x = (h) => { const m = fwd(d, h); return m == null ? null : bars[i + h].close / bars[i].close - 1 - m; };
      const m5 = i + 6 < bars.length ? fwd(dayKey(bars[i + 1].time), 5) : null;
      res[k].push({ t: bars[i].time, x: x(1), x5: x(5), raw: bars[i + 1].close / bars[i].close - 1, after: m5 == null ? null : bars[i + 6].close / bars[i + 1].close - 1 - m5 });
    }
  }
  for (const [k, l] of Object.entries(res)) {
    const g = l.filter((e) => e.x != null);
    const raw = g.map((e) => e.raw).sort((a, b) => a - b);
    const yrs = {}; for (const e of g) (yrs[dayKey(e.t).slice(0, 4)] ||= []).push(e.x);
    const sign = 1;
    console.log(`  ${k.padEnd(6)} n=${g.length} التالية ${pct(mean(g.map((e) => e.x)))} (t ${byMonthT(g).toFixed(1)}) 5ج ${pct(mean(g.filter((e) => e.x5 != null).map((e) => e.x5)), 1)} صعدت ${(mean(raw.map((v) => (v > 0 ? 1 : 0))) * 100).toFixed(0)}٪ وسيط ${pct(raw[Math.floor(raw.length / 2)], 1)} العُشر الأسوأ ${pct(raw[Math.floor(raw.length * 0.1)], 1)} | سنوات في اتجاه الأثر ${Object.values(yrs).filter((a) => sign * mean(a) > 0).length}/${Object.keys(yrs).length}`);
    console.log('      ' + Object.entries(yrs).map(([y, a]) => `${y.slice(2)}:${(mean(a) * 100).toFixed(1)}(${a.length})`).join(' '));
    const af = g.filter((e) => e.after != null).map((e) => e.after);
    console.log(`      after: 5ج ${pct(mean(af), 1)} موجبة ${(mean(af.map((v) => (v > 0 ? 1 : 0))) * 100).toFixed(0)}٪`);
  }
}
