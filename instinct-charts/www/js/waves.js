/*
 * موجات السيولة: لكل قمة، كم سيولة صاحبت الصعود إليها وكم صاحبت النزول منها.
 *
 * السيولة هنا = قيمة التداول (الحجم × السعر النموذجي للشمعة) مجموعةً على ساق الصعود
 * (من القاع السابق إلى القمة) وعلى ساق النزول (من القمة إلى القاع التالي). في العقود الآجلة
 * تُحسب بعدد العقود لأنها لا تُقاس بمبلغ.
 *
 * القمم والقيعان من ZigZag حدّه الأدنى للحركة مشتقّ من تذبذب السهم نفسه (ATR)، فلا تُحسب
 * كل ارتدادة صغيرة قمة. الساقان قد يختلفان طولًا، لذلك يُقارَن متوسط السيولة في الجلسة الواحدة
 * لا المجموع وحده.
 *
 * القراءة المعتادة (وليست قاعدة مضمونة):
 *   • نزول بسيولة أضعف من الصعود: جني أرباح هادئ، لا يدلّ بذاته على تصريف.
 *   • نزول بسيولة أقوى من الصعود: ضغط بيع حقيقي، وقد يكون تصريفًا عند القمة.
 */

import { findSwings } from './ict.js';
import { turnoverSeries, turnoverUnit } from './liquidity.js';
import * as I from './indicators.js';

const sum = (a, from, to) => {
  let s = 0;
  for (let i = from; i <= to; i++) s += a[i] || 0;
  return s;
};

/**
 * يبني قمم/قيعان ZigZag متناوبة بحدّ أدنى للحركة.
 * @returns [{ index, price, type: 'high'|'low' }] بالترتيب الزمني
 */
export function zigzag(bars, minMove) {
  const { all } = findSwings(bars, 2);
  const out = [];
  for (const p of all) {
    const last = out[out.length - 1];
    if (!last) {
      out.push({ ...p });
      continue;
    }
    if (p.type === last.type) {
      // قمتان متتاليتان: نُبقي الأعلى. قاعان: الأدنى.
      if ((p.type === 'high' && p.price > last.price) || (p.type === 'low' && p.price < last.price)) out[out.length - 1] = { ...p };
      continue;
    }
    const move = Math.abs(p.price - last.price) / last.price;
    if (move >= minMove) out.push({ ...p });
    // حركة أصغر من الحد: تُهمَل، فتُدمج مع الساق السابقة
  }
  return out;
}

/**
 * @param bars   الشموع (فيها volume)
 * @param opts   { symbol, atrMult (2), minMovePct (0.015), maxHighs (8) }
 */
export function liquidityWaves(bars, { symbol = '', atrMult = 2, minMovePct = 0.015, maxHighs = 8 } = {}) {
  if (!bars || bars.length < 40) return { ok: false, reason: 'شموع قليلة لرصد موجات' };
  const hasVol = bars.filter((b) => b.volume > 0).length >= bars.length * 0.5;
  if (!hasVol) return { ok: false, reason: 'لا أحجام تداول لهذه الأداة' };

  const unit = turnoverUnit(symbol);
  // «السيولة» للعقود الآجلة = عدد العقود، وللأسهم = قيمة نقدية
  const liq = unit === 'contracts' ? bars.map((b) => b.volume || 0) : turnoverSeries(bars);
  const atr = I.atr(bars, 14);
  const tail = atr.slice(-80).filter((v) => v != null);
  const atrPct = tail.length ? tail.reduce((s, v) => s + v, 0) / tail.length / bars[bars.length - 1].close : 0.03;
  const minMove = Math.max(minMovePct, atrMult * atrPct);

  const zz = zigzag(bars, minMove);
  const lastIdx = bars.length - 1;
  const waves = [];

  for (let k = 1; k < zz.length; k++) {
    const hi = zz[k];
    const lo0 = zz[k - 1];
    if (hi.type !== 'high' || lo0.type !== 'low') continue;
    const next = zz[k + 1] && zz[k + 1].type === 'low' ? zz[k + 1] : null;

    const upFrom = lo0.index + 1;
    const upBars = hi.index - lo0.index;
    const up = {
      from: lo0.index,
      to: hi.index,
      fromPrice: lo0.price,
      toPrice: hi.price,
      bars: upBars,
      movePct: (hi.price / lo0.price - 1) * 100,
      total: sum(liq, upFrom, hi.index),
    };
    up.avg = up.total / upBars;

    // نزول لم يكتمل: يُحسب حتى آخر شمعة ويُعلَّم، فلا يُقارَن بساق مكتملة كأنها مثلها
    const endIdx = next ? next.index : lastIdx;
    const downBars = endIdx - hi.index;
    let down = null;
    if (downBars >= 1) {
      const endPrice = next ? next.price : bars[lastIdx].close;
      down = {
        from: hi.index,
        to: endIdx,
        fromPrice: hi.price,
        toPrice: endPrice,
        bars: downBars,
        movePct: (endPrice / hi.price - 1) * 100,
        total: sum(liq, hi.index + 1, endIdx),
        complete: !!next,
      };
      down.avg = down.total / downBars;
    }

    let ratio = null;
    let read = null;
    if (down && up.avg > 0) {
      ratio = down.avg / up.avg;
      read = ratio < 0.7 ? 'weaker' : ratio > 1.3 ? 'stronger' : 'similar';
    }
    waves.push({
      high: { index: hi.index, time: bars[hi.index].time, price: hi.price },
      up,
      down,
      ratio,
      read,
    });
  }

  return {
    ok: true,
    unit,
    minMove,
    waves: waves.slice(-maxHighs),
    total: waves.length,
  };
}

export const WAVE_READ = {
  weaker: 'نزلت بسيولة أضعف من صعودها — جني أرباح هادئ',
  similar: 'سيولة النزول قريبة من سيولة الصعود',
  stronger: 'نزلت بسيولة أقوى من صعودها — ضغط بيع قد يكون تصريفًا',
};

/** اختصار قصير للتسمية على الشارت: 45M، 1.2B، 800K — بحروف لاتينية كمحور الشارت، فلا يختلط اتجاه النص */
export function shortAmount(v) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(1) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
  if (a >= 1e3) return (v / 1e3).toFixed(0) + 'K';
  return v.toFixed(0);
}
