/*
 * مناطق الشراء والبيع
 *
 * عند كل قمة أو قاع مؤكد تُرسم منطقة، ويُقدَّر كم من الحجم المتداول داخلها وقت تكوّنها
 * كان شراءً وكم كان بيعًا، والفرق بينهما (الصافي).
 *
 * النسبة تقديرية: المزوّد يعطي سعرًا وحجمًا بلا تقسيم شراء/بيع. نقدّرها من موضع الإغلاق داخل
 * المدى الحقيقي للشمعة (شاملًا إغلاق ما قبلها). ولا نستعمل سعر الفتح لأنه مصطنع في بيانات
 * البورصة المصرية.
 *
 * الحساب سببي: المنطقة لا تُعرف إلا بعد `lookback` شمعات من قمتها/قاعها (confirmedAt)،
 * ونسبتها لا تتغيّر بعد ذلك.
 */

import { atr } from './indicators.js';
import { findSwings } from './ict.js';

/** نصيب الشراء المقدَّر من شمعة: 1 = أغلقت عند أعلى مداها الحقيقي، 0 = عند أدناه */
export function buyShare(bar, prevClose = null) {
  const hi = prevClose == null ? bar.high : Math.max(bar.high, prevClose);
  const lo = prevClose == null ? bar.low : Math.min(bar.low, prevClose);
  return hi > lo ? (bar.close - lo) / (hi - lo) : 0.5;
}

/** حجم الشراء والبيع المقدَّر داخل نطاق سعري (حصة كل شمعة بقدر تداخل مداها معه) */
export function bandFlow(bars, from, to, bottom, top) {
  let buy = 0;
  let sell = 0;
  for (let i = Math.max(0, from); i <= Math.min(bars.length - 1, to); i++) {
    const b = bars[i];
    if (!(b.volume > 0)) continue;
    const range = b.high - b.low;
    const overlap = Math.min(b.high, top) - Math.max(b.low, bottom);
    const part = range > 0 ? Math.max(0, overlap) / range : b.close >= bottom && b.close <= top ? 1 : 0;
    if (!part) continue;
    const s = buyShare(b, i ? bars[i - 1].close : null);
    buy += b.volume * part * s;
    sell += b.volume * part * (1 - s);
  }
  return { buy, sell };
}

/**
 * كل المناطق عبر التاريخ بحالتها.
 * @returns [{ side:'support'|'resistance', top, bottom, index, confirmedAt, buyPct, sellPct, delta, volume, touches, brokenAt }]
 */
export function buildFlowZones(bars, { lookback = 5, heightAtr = 0.6 } = {}) {
  if (!bars || bars.length < 30) return [];
  const A = atr(bars, 14);
  const zones = [];
  for (const s of findSwings(bars, lookback).all) {
    const a = A[s.index];
    if (!(a > 0)) continue;
    const support = s.type === 'low';
    const bottom = support ? s.price : s.price - a * heightAtr;
    const top = support ? s.price + a * heightAtr : s.price;
    const confirmedAt = s.index + lookback;
    const { buy, sell } = bandFlow(bars, s.index - lookback, confirmedAt, bottom, top);
    const volume = buy + sell;
    if (!(volume > 0)) continue;

    let brokenAt = null;
    let touches = 0;
    let inside = true; // لا تُحسب لمسةً إلا بعد أن يغادر السعر المنطقة
    for (let j = confirmedAt + 1; j < bars.length; j++) {
      const b = bars[j];
      if (support ? b.close < bottom : b.close > top) { brokenAt = j; break; }
      const hit = support ? b.low <= top : b.high >= bottom;
      if (hit && !inside) touches++;
      inside = hit;
    }
    zones.push({
      side: support ? 'support' : 'resistance',
      top, bottom, index: s.index, confirmedAt,
      buyPct: (buy / volume) * 100,
      sellPct: (sell / volume) * 100,
      delta: buy - sell,
      volume, touches, brokenAt,
    });
  }
  return zones;
}

/** المناطق القائمة الأقرب للسعر: الأحدث تغلب ما تتداخل معه من نفس الجهة */
export function activeFlowZones(bars, { perSide = 3, ...opt } = {}) {
  const price = bars?.at(-1)?.close;
  const live = buildFlowZones(bars, opt).filter((z) => z.brokenAt == null).reverse();
  const pick = (side) => {
    const kept = [];
    for (const z of live) {
      if (z.side !== side) continue;
      if (kept.some((k) => k.bottom <= z.top && z.bottom <= k.top)) continue;
      kept.push(z);
    }
    const dist = (z) => (side === 'support' ? price - z.top : z.bottom - price);
    return kept.sort((a, b) => dist(a) - dist(b)).slice(0, perSide);
  };
  return { supports: pick('support'), resistances: pick('resistance') };
}
