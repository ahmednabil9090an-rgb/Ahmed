#!/usr/bin/env node
/*
 * اختبار «الكسر الكاذب»: صعود ← حركة عرضية ← إقفال تحت القاع ← إقفال يرجع جوّاها ← شراء.
 *   node tools/validate-fakebreak.mjs --dir مجلد شموع (SYM.CA.json مصفوفة شموع)
 *
 * الشراء بافتتاح الجلسة التالية للرجوع. الهدف سقف المنطقة، والوقف إقفال تحت أدنى قاع للكسر
 * (الخروج بافتتاح التالية)، وحد زمني. لو الوقف والهدف في نفس الجلسة فالهدف لمس داخلها والوقف إقفال، فالهدف أسبق.
 * المقارنة: نفس يوم الدخول، نفس بُعد الوقف والهدف بوحدة ATR، على كل الأسهم الأخرى.
 * المجال بإعادة معاينة الشهور لأن صفقات الشهر الواحد مرتبطة ببعضها.
 */
import fs from 'node:fs';
import path from 'node:path';
import { atr } from '../www/js/indicators.js';

const DIR = process.argv[process.argv.indexOf('--dir') + 1];
const FEE = 0.002;
const BASE = { tight: 5, minLen: 12, maxLen: 40, impulse: 4, back: 10, hold: 20, vol: 0, trend: 'up' };
const files = fs.readdirSync(DIR).filter((f) => /\.CA\.json$/.test(f)).sort();
const S = files.map((f, k) => {
  const b = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).filter((x) => x.open > 0 && x.low > 0 && x.close > 0);
  const day = b.map((x) => Math.floor(x.time / 86400));
  const jump = new Array(b.length + 1).fill(0); // حركة > 25% في جلسة = تعديل رأسمال غير مضبوط غالبًا
  b.forEach((x, i) => { jump[i + 1] = jump[i] + (i && Math.abs(x.close / b[i - 1].close - 1) > 0.25 ? 1 : 0); });
  const vol = b.map((_, i) => { const w = b.slice(Math.max(0, i - 20), i); return w.reduce((s, x) => s + x.volume, 0) / (w.length || 1); });
  return { sym: f.slice(0, -8), k, b, A: atr(b, 14), at: new Map(day.map((d, i) => [d, i])), day, jump, vol };
});

/** صفقة من افتتاح e؛ null لو ناقصة أو فيها قفزة تعديل */
function trade(s, e, stop, goal, hold) {
  const { b, jump } = s;
  if (e + hold + 1 >= b.length || jump[e + hold + 2] !== jump[e]) return null;
  const buy = b[e].open;
  let out = b[e + hold].close, how = 'time';
  for (let j = e; j <= e + hold; j++) {
    if (b[j].high >= goal) { out = Math.max(goal, j > e ? b[j].open : goal); how = 'goal'; break; }
    if (b[j].close < stop) { out = b[j + 1].open; how = 'stop'; break; }
  }
  return { r: 100 * ((out * (1 - FEE)) / (buy * (1 + FEE)) - 1), how };
}

function setups(s, P) {
  const { b, A, jump, vol } = s;
  const out = [];
  let breaks = 0, returned = 0;
  for (let i = 80; i < b.length - 1; i++) {
    const a = A[i - 1];
    if (!(a > 0)) continue;
    let R = null;
    let hi = -Infinity, lo = Infinity;
    for (let n = 1; n <= P.maxLen; n++) {
      const x = b[i - n];
      hi = Math.max(hi, x.high); lo = Math.min(lo, x.low);
      if (hi - lo > P.tight * a) break;
      if (n >= P.minLen) R = { hi, lo, from: i - n };
    }
    if (!R || !(b[i].close < R.lo) || R.from < 31) continue;
    const pre = b.slice(R.from - 30, R.from);
    const mid = (R.hi + R.lo) / 2;
    const up = mid - Math.min(...pre.map((x) => x.low)) >= P.impulse * a && Math.max(...pre.map((x) => x.high)) <= R.hi + a;
    const down = Math.max(...pre.map((x) => x.high)) - mid >= P.impulse * a && Math.min(...pre.map((x) => x.low)) >= R.lo - a;
    if (P.trend === 'up' ? !up : P.trend === 'down' ? !down : false) continue;
    if (jump[i + 1] !== jump[R.from - 30]) continue;
    breaks++;
    let j = null, low = b[i].low;
    for (let t = i + 1; t <= i + P.back && t < b.length; t++) {
      low = Math.min(low, b[t].low);
      if (b[t].close > R.lo) { j = t; break; }
    }
    if (j == null) { i += P.back; continue; }
    returned++;
    const e = j + 1;
    if (e < b.length && b[e].open < R.hi && b[e].open > low && (!P.vol || b[j].volume >= P.vol * vol[j])) {
      const T = trade(s, e, low, R.hi, P.hold);
      if (T) out.push({ ...T, s, e, dn: (b[e].open - low) / A[j], up: (R.hi - b[e].open) / A[j] });
      i = e + P.hold;
    } else i = j;
  }
  return { out, breaks, returned };
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
let seed = 11;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
function report(name, P, detail) {
  const all = []; let br = 0, rt = 0;
  for (const s of S) { const x = setups(s, P); all.push(...x.out); br += x.breaks; rt += x.returned; }
  for (const t of all) {
    const d = t.s.day[t.e], c = [];
    for (const o of S) {
      if (o === t.s) continue;
      const e = o.at.get(d);
      if (!(e > 20) || !(o.A[e - 1] > 0)) continue;
      const p = o.b[e].open, x = trade(o, e, p - t.dn * o.A[e - 1], p + t.up * o.A[e - 1], P.hold);
      if (x) c.push(x);
    }
    t.ctl = c.length > 10 ? mean(c.map((x) => x.r)) : null;
    t.ctlGoal = c.length > 10 ? mean(c.map((x) => (x.how === 'goal' ? 100 : 0))) : null;
    t.month = new Date(d * 864e5).toISOString().slice(0, 7);
  }
  const R = all.filter((t) => t.ctl != null);
  if (R.length < 5) return console.log(name, 'ن', R.length);
  const by = Object.values(Object.groupBy(R, (t) => t.month));
  const sims = Array.from({ length: 2000 }, () => mean(by.flatMap(() => by[Math.floor(rnd() * by.length)]).map((t) => t.r - t.ctl))).sort((a, b) => a - b);
  const line = (T) => {
    const w = T.filter((t) => t.r > 0), l = T.filter((t) => t.r <= 0), f = (v) => v.toFixed(2);
    const pct = (h) => ((100 * T.filter((t) => t.how === h).length) / T.length).toFixed(0);
    const med = T.map((t) => t.r).sort((a, b) => a - b)[T.length >> 1];
    return `ن ${T.length} | رابحة ${((100 * w.length) / T.length).toFixed(0)}% | هدف ${pct('goal')} وقف ${pct('stop')} وقت ${pct('time')} | متوسط ${f(mean(T.map((t) => t.r)))} وسيط ${f(med)} | ربح ${w.length ? f(mean(w.map((t) => t.r))) : '-'} خسارة ${l.length ? f(mean(l.map((t) => t.r))) : '-'} | مقارنة ${f(mean(T.map((t) => t.ctl)))} هدفها ${mean(T.map((t) => t.ctlGoal)).toFixed(0)}%`;
  };
  console.log(`\n${name}: كسور ${br} رجع ${rt} (${((100 * rt) / br).toFixed(0)}%) أسهم ${new Set(R.map((t) => t.s.sym)).size}\n  ${line(R)}\n  الفرق ${mean(R.map((t) => t.r - t.ctl)).toFixed(2)} مجال 95% [${sims[50].toFixed(2)} , ${sims[1949].toFixed(2)}]`);
  if (detail) {
    console.log('  نصف أ:', line(R.filter((t) => t.s.k % 2 === 0)));
    console.log('  نصف ب:', line(R.filter((t) => t.s.k % 2 === 1)));
    for (const [y, T] of Object.entries(Object.groupBy(R, (t) => t.month.slice(0, 4)))) console.log('  ', y, line(T));
  }
}
console.log('أسهم', S.length);
report('الأساس (ترند صاعد)', BASE, true);
report('+ حجم ≥ المتوسط', { ...BASE, vol: 1 });
report('ترند هابط', { ...BASE, trend: 'down' });
report('أي ترند', { ...BASE, trend: 'any' });
report('منطقة أضيق 4', { ...BASE, tight: 4 });
report('منطقة أوسع 6', { ...BASE, tight: 6 });
report('صعود أقوى 6', { ...BASE, impulse: 6 });
report('رجوع خلال 5', { ...BASE, back: 5 });
report('مدة 40', { ...BASE, hold: 40 });
