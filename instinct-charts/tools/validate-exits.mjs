#!/usr/bin/env node
/*
 * اختبار تعديل الهدف والوقف: هل هدف أقرب أو وقف أضيق يحسّن نتيجة صفقات الماسح؟
 *
 *   node tools/validate-exits.mjs [--port 8099] [--out exits.jsonl] [--step 5] [--hold 10]
 *
 * نفس منهج validate-scanner.mjs (صف الماسح من الشموع حتى ذلك التاريخ فقط، والدخول والملء
 * والعمولة 0.2٪ لكل جانب) مع فرق واحد: تُحاكى شبكة من أشكال الخروج على الصفقة نفسها بدل شكل واحد.
 *   الوقف:  orig (وقف الخطة) · s75 / s50 (75٪ و50٪ من مسافته) · a1 / a15 (1 و1.5 × ATR)
 *   الهدف:  orig (منتصف مدى الخطة) · half (نصف مسافته) · r1 / r15 / r2 (مضاعف المخاطرة) · a1 (1 × ATR)
 * ولأن الوقف الضيق تضرّره الفجوات: إن فتحت الشمعة تحت الوقف يُخرج عند الافتتاح لا عند الوقف.
 */
import fs from 'node:fs';
import { buildRow } from '../www/js/scanner.js';
import { MARKETS, MARKET_INDEX } from '../www/js/symbols.js';
import * as I from '../www/js/indicators.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('port', '8099');
const OUT = opt('out', 'validate-exits.jsonl');
const STEP = +opt('step', 5);
const HOLD = +opt('hold', 10);
const WAIT_FILL = 5, FEE = 0.002, MIN_BARS = 300, FORWARD = HOLD + WAIT_FILL + 1;
const symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX);

export const STOPS = ['orig', 's75', 's50', 'a1', 'a15'];
export const TARGETS = ['orig', 'half', 'r1', 'r15', 'r2', 'a1'];

function fill(bars, t, lo, hi) {
  const price = bars[t].close;
  if (price >= lo && price <= hi) return { entry: price, idx: t };
  for (let k = t + 1; k <= t + WAIT_FILL && k < bars.length; k++) {
    if (bars[k].low <= hi) return { entry: Math.min(hi, Math.max(bars[k].high, lo) >= hi ? hi : bars[k].high), idx: k };
  }
  return null;
}

function run(bars, f, stop, target) {
  let exit = null, how = 'time';
  const last = f.idx + HOLD;
  if (f.idx > bars.length - 1 - HOLD) return null;
  if (f.idx > f.idx0 && bars[f.idx].low <= stop) { exit = Math.min(stop, bars[f.idx].open ?? stop); how = 'stop'; }
  for (let k = f.idx + 1; exit == null && k <= last; k++) {
    const b = bars[k];
    if (b.low <= stop) { exit = Math.min(stop, b.open ?? stop); how = 'stop'; }
    else if (b.high >= target) { exit = target; how = 'target'; }
  }
  if (exit == null) exit = bars[last].close;
  const perShare = f.entry - stop + f.entry * FEE + stop * FEE;
  const net = exit - f.entry - f.entry * FEE - exit * FEE;
  return { r: +(net / perShare).toFixed(3), ret: +(net / f.entry).toFixed(4), how };
}

async function main() {
  const out = fs.createWriteStream(OUT);
  const t0 = Date.now();
  let scanned = 0, rows = 0;
  for (const sym of symbols) {
    let d;
    try { d = await (await fetch(`http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(sym)}&tf=1d`)).json(); } catch { continue; }
    const bars = d.bars;
    if (!bars || bars.length < MIN_BARS + FORWARD) continue;
    const at = I.atr(bars, 14);
    for (let t = MIN_BARS; t < bars.length - FORWARD; t += STEP) {
      scanned++;
      let row;
      try { row = buildRow(sym, sym, { bars: bars.slice(0, t + 1), meta: d.meta }, { withBacktest: false, withConfluence: true }); } catch { row = null; }
      if (!row) continue;
      const lo = row.entryLow, hi = row.entryHigh, st0 = row.stop, tg0 = (row.targetLow + row.targetHigh) / 2;
      if (!(st0 < lo) || !(tg0 > hi)) continue;
      const f = fill(bars, t, lo, hi);
      if (!f) continue;
      f.idx0 = t;
      const atr = at[t];
      const risk0 = f.entry - st0;
      if (!(risk0 > 0) || !(atr > 0)) continue;
      const stopOf = { orig: st0, s75: f.entry - 0.75 * risk0, s50: f.entry - 0.5 * risk0, a1: f.entry - atr, a15: f.entry - 1.5 * atr };
      const v = {};
      for (const s of STOPS) {
        const stop = stopOf[s];
        if (!(stop < f.entry)) continue;
        const rk = f.entry - stop;
        const tgtOf = { orig: tg0, half: f.entry + 0.5 * (tg0 - f.entry), r1: f.entry + rk, r15: f.entry + 1.5 * rk, r2: f.entry + 2 * rk, a1: f.entry + atr };
        for (const g of TARGETS) {
          const target = tgtOf[g];
          if (!(target > f.entry)) continue;
          const res = run(bars, f, stop, target);
          if (res) v[`${s}|${g}`] = res;
        }
      }
      if (!Object.keys(v).length) continue;
      rows++;
      out.write(JSON.stringify({
        sym, time: bars[t].time, clean: row.isClean, real: row.isReal, a200: row.aboveTrend, rr: row.rr,
        riskPct: +(risk0 / f.entry).toFixed(4), atrPct: +(atr / f.entry).toFixed(4), adtv: row.adtv, v,
      }) + '\n');
    }
    process.stdout.write(`\r${sym} · ${scanned} تاريخًا · ${rows} صفقة · ${((Date.now() - t0) / 60e3).toFixed(1)} د   `);
  }
  out.end();
  console.log(`\n✓ ${rows} صفقة محاكاة → ${OUT}`);
}
main().catch((e) => { console.error('✗', e.message); process.exit(1); });
