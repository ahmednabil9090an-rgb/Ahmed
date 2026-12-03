#!/usr/bin/env node
/*
 * اختبار «الفرص» بأثر رجعي بلا نظر للمستقبل.
 *
 * السؤال: هل سهم يُصنَّف «فرصة حقيقية» أو «تنفع سوينج» اليوم يحقق بعد ذلك صفقة أفضل من سهم
 * عادي؟ يُجاب بالمرور على التاريخ: في كل تاريخ نبني صف الماسح من الشموع حتى ذلك التاريخ فقط
 * (buildRow على شرائح مقطوعة)، ثم نحاكي الصفقة على الشموع التي جاءت بعده.
 *
 *   node tools/validate-scanner.mjs [--port 8099] [--out rows.jsonl] [--step 5] [--hold 10]
 *
 * محاكاة الصفقة (محافظة عمدًا):
 *   • الدخول: إن كان السعر داخل منطقة الدخول فبإغلاق اليوم، وإلا بأمر عند أعلى المنطقة يُملأ
 *     إن لامسه السعر خلال 5 جلسات، وإلا لا صفقة.
 *   • الوقف أولًا عند التعارض في الجلسة نفسها، وسعر خروجه هو الوقف (تفاؤل بغياب الفجوات).
 *   • الهدف: منتصف مدى الهدف. الخروج الزمني: بإغلاق الجلسة رقم HOLD بعد الدخول.
 *   • العمولة 0.2٪ لكل جانب. لا سعر افتتاح في أي حساب.
 *
 * ما لا يصلحه هذا الاختبار: تحيّز البقاء (القائمة أسهم موجودة اليوم) وسوق صاعد عمومًا (يُقاس
 * بخط أساس: متوسط عائد كل الأسهم في المدة نفسها). فالمعيار هنا الفرق عن خط الأساس لا الربح المطلق.
 */

import fs from 'node:fs';
import { buildRow } from '../www/js/scanner.js';
import { MARKETS, MARKET_INDEX } from '../www/js/symbols.js';
import * as I from '../www/js/indicators.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('port', '8099');
const OUT = opt('out', 'validate-scanner.jsonl');
const STEP = +opt('step', 5);
const HOLD = +opt('hold', 10);
const WAIT_FILL = 5;
const FEE = 0.002;
const MIN_BARS = 300;
const FORWARD = HOLD + WAIT_FILL + 1;

const symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX);

function simulate(bars, t, row) {
  const price = bars[t].close;
  const lo = row.entryLow, hi = row.entryHigh, stop = row.stop;
  const target = (row.targetLow + row.targetHigh) / 2;
  if (!(stop < lo) || !(target > hi)) return { filled: false, bad: true };
  let entry = null, fillIdx = null;
  if (price >= lo && price <= hi) { entry = price; fillIdx = t; }
  else {
    for (let k = t + 1; k <= t + WAIT_FILL && k < bars.length; k++) {
      if (bars[k].low <= hi) { entry = Math.min(hi, Math.max(bars[k].high, lo) >= hi ? hi : bars[k].high); fillIdx = k; break; }
    }
  }
  if (entry == null || !(entry > stop)) return { filled: false };
  let exit = null, how = 'time';
  const last = Math.min(bars.length - 1, fillIdx + HOLD);
  if (last < fillIdx + HOLD) return { filled: false, censored: true }; // لا شموع كافية بعد
  // جلسة الملء نفسها: الوقف فقط (قد يسبق أدناها لحظة الملء فنحسبه ضدنا)
  if (fillIdx > t && bars[fillIdx].low <= stop) { exit = stop; how = 'stop'; }
  for (let k = fillIdx + 1; exit == null && k <= last; k++) {
    const b = bars[k];
    if (b.low <= stop) { exit = stop; how = 'stop'; }
    else if (b.high >= target) { exit = target; how = 'target'; }
  }
  if (exit == null) exit = bars[last].close;
  const perShare = entry - stop + entry * FEE + stop * FEE;
  const net = exit - entry - entry * FEE - exit * FEE;
  return { filled: true, entry, exit, how, r: net / perShare, ret: exit / entry - 1, sessions: (how === 'time' ? HOLD : null) };
}

async function main() {
  const out = fs.createWriteStream(OUT);
  let rows = 0, scanned = 0;
  const t0 = Date.now();
  for (const sym of symbols) {
    let d;
    try { d = await (await fetch(`http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(sym)}&tf=1d`)).json(); } catch { continue; }
    const bars = d.bars;
    if (!bars || bars.length < MIN_BARS + FORWARD) continue;
    /* المؤشرات سببية (قيمتها عند t لا تتأثر بما بعدها) فتُحسب مرة واحدة على السلسلة كلها */
    const cl = bars.map((b) => b.close);
    const e50 = I.ema(cl, 50), e200 = I.ema(cl, 200), rs = I.rsi(cl, 14), at = I.atr(bars, 14);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const feats = (t) => {
      const c = cl[t];
      const ret = (n) => c / cl[t - n] - 1;
      const hi60 = Math.max(...bars.slice(t - 59, t + 1).map((b) => b.high));
      const hi250 = Math.max(...bars.slice(Math.max(0, t - 249), t + 1).map((b) => b.high));
      const hi10 = Math.max(...cl.slice(t - 9, t + 1));
      const v5 = mean(bars.slice(t - 4, t + 1).map((b) => b.volume || 0));
      const v60 = mean(bars.slice(t - 59, t + 1).map((b) => b.volume || 0));
      return {
        r5: ret(5), r20: ret(20), r60: ret(60), r120: ret(120),
        a50: c > e50[t], a200: c > e200[t], s50: e50[t] / e50[t - 20] - 1,
        h60: c / hi60 - 1, h250: c / hi250 - 1, rsi: rs[t], atrp: at[t] / c,
        adtv: mean(bars.slice(t - 19, t + 1).map((b) => b.close * (b.volume || 0))),
        vr: v60 > 0 ? v5 / v60 : null, pull: at[t] > 0 ? (hi10 - c) / at[t] : null,
      };
    };
    for (let t = MIN_BARS; t < bars.length - FORWARD; t += STEP) {
      scanned++;
      const slice = bars.slice(0, t + 1);
      let row;
      try { row = buildRow(sym, sym, { bars: slice, meta: d.meta }, { withBacktest: true, withConfluence: true }); } catch { row = null; }
      // خط الأساس: عائد السهم بعد HOLD جلسات من إغلاق اليوم، سواء وُجدت خطة أم لا
      const base = bars[t + HOLD].close / bars[t].close - 1;
      const rec = { sym, t, time: bars[t].time, base, b5: bars[t + 5].close / bars[t].close - 1, b20: t + 20 < bars.length ? bars[t + 20].close / bars[t].close - 1 : null, f: feats(t) };
      if (row) {
        rec.row = {
          real: row.isReal, q: row.quality, str: row.zone?.strength ?? null, fac: row.zone?.factors ?? null,
          touches: row.zone?.touches ?? null, rate: row.zone?.rate ?? null, fromZone: row.tradeFromZone,
          rr: row.rr, move: row.movePct, inside: row.inside, sess: row.sessions, hit: row.hitRate, adtv: row.adtv,
          sw: row.swing ? { lvl: row.swing.level, fit: row.swing.fit, hold: row.swing.hold?.sessions ?? null, kind: row.swing.label } : null,
        };
        rec.sim = simulate(bars, t, row);
        rows++;
      }
      out.write(JSON.stringify(rec) + '\n');
    }
    process.stdout.write(`\r${sym} · ${scanned} تاريخًا · ${rows} صفًّا · ${((Date.now() - t0) / 60e3).toFixed(1)} د   `);
  }
  out.end();
  console.log(`\n✓ ${scanned} مشاهدة، ${rows} فيها خطة → ${OUT}`);
}

main().catch((e) => { console.error('✗', e.message); process.exit(1); });
