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

import { turnoverSeries, turnoverUnit } from './liquidity.js';
import * as I from './indicators.js';

const sum = (a, from, to) => {
  let s = 0;
  for (let i = from; i <= to; i++) s += a[i] || 0;
  return s;
};

/**
 * ZigZag بنسبة ارتداد: يتتبع أعلى سعر وأدنى سعر فعليين، ولا يثبّت القمة إلا بعد أن ينزل السعر
 * عنها بنسبة minMove (والقاع بعد أن يصعد عنه بها). بذلك تكون كل قمة أعلى سعر فعلي بين قاعيها
 * وكل قاع أدنى سعر فعلي بين قمتيه.
 *
 * (النسخة الأولى كانت تبني على قمم «الفراكتل»: شمعة أعلى من شمعتين قبلها وبعدها. قمّتان متساويتان
 *  في يومين متتاليين — وهو شائع في البورصة المصرية — كانتا تُسقطان معًا، فتُختار قمة جانبية أدنى.)
 *
 * كل شمعة تُقرأ نقطتين بترتيب مرجّح داخل الجلسة: إن افتتحت أقرب إلى قمتها فالقمة أولًا ثم القاع،
 * وإلا فالعكس. هكذا تُفهم الشمعة الابتلاعية التي صعدت ونزلت بالحد الأدنى في الجلسة نفسها.
 *
 * @returns [{ index, price, type: 'high'|'low', confirmed }] بالترتيب الزمني؛ آخر نقطة مرشّحة لم تتأكد
 */
export function zigzag(bars, minMove) {
  const ticks = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const H = { index: i, price: b.high, type: 'high' };
    const L = { index: i, price: b.low, type: 'low' };
    const highFirst = Math.abs(b.open - b.high) <= Math.abs(b.open - b.low);
    if (highFirst) ticks.push(H, L);
    else ticks.push(L, H);
  }
  if (!ticks.length) return [];

  const out = [];
  let trend = null; // 'up' يبحث عن قمة، 'down' يبحث عن قاع
  let cand = null; // النقطة المرشّحة الحالية
  let hi = ticks[0];
  let lo = ticks[0];

  for (const t of ticks) {
    if (trend === null) {
      if (t.price > hi.price) hi = t;
      if (t.price < lo.price) lo = t;
      if (t.type === 'high' && t.price >= lo.price * (1 + minMove)) {
        out.push({ ...lo, type: 'low', confirmed: true });
        trend = 'up';
        cand = t;
      } else if (t.type === 'low' && t.price <= hi.price * (1 - minMove)) {
        out.push({ ...hi, type: 'high', confirmed: true });
        trend = 'down';
        cand = t;
      }
      continue;
    }
    // آخر نقطة مؤكَّدة: الرجوع وراءها انعكاس حتى لو كان أقل من الحد بقليل (صعود 10٪ يمحوه نزول 9.1٪)،
    // وإلا بقي «قاع» الساق أعلى من سعر بلغه السوق داخلها
    const prev = out[out.length - 1];
    if (trend === 'up') {
      if (t.type === 'high' && t.price > cand.price) cand = t;
      else if (t.type === 'low' && (t.price <= cand.price * (1 - minMove) || t.price < prev.price)) {
        out.push({ ...cand, confirmed: true });
        trend = 'down';
        cand = t;
      }
    } else {
      if (t.type === 'low' && t.price < cand.price) cand = t;
      else if (t.type === 'high' && (t.price >= cand.price * (1 + minMove) || t.price > prev.price)) {
        out.push({ ...cand, confirmed: true });
        trend = 'up';
        cand = t;
      }
    }
  }
  if (cand) out.push({ ...cand, confirmed: false });
  return out;
}

/**
 * ساق بين نقطتين: كل شمعة تُحسب في الساق التي تنتهي عندها (من بعد نقطة البداية حتى نقطة النهاية).
 * ساق داخل الجلسة نفسها (شمعة ابتلاعية) تأخذ سيولة تلك الجلسة كلها، وهي محسوبة أيضًا في الساق
 * التي سبقتها لأن الجلسة نفسها صنعت الطرفين — ويُعلَّم ذلك بـ sameBar.
 */
function leg(liq, bars, a, b) {
  const same = a.index === b.index;
  const from = same ? a.index : a.index + 1;
  const n = b.index - from + 1;
  const total = sum(liq, from, b.index);
  return {
    from: a.index,
    to: b.index,
    fromTime: bars[a.index].time,
    toTime: bars[b.index].time,
    fromPrice: a.price,
    toPrice: b.price,
    bars: n,
    sameBar: same,
    movePct: (b.price / a.price - 1) * 100,
    total,
    avg: total / n,
  };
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

    const up = leg(liq, bars, lo0, hi);

    // النزول:
    //  • قاع مؤكَّد بعد القمة → ساق مكتملة.
    //  • قاع مرشّح لم يتأكد (السعر لم يرتد عنه بالحد الأدنى) → ساق جارية حتى أدنى سعر بلغه.
    //  • القمة نفسها مرشّحة وما بعدها شموع → نزول جارٍ حتى آخر شمعة.
    //  • القمة هي آخر شمعة → لم يبدأ النزول.
    let down = null;
    if (next) {
      down = leg(liq, bars, hi, next);
      down.complete = !!next.confirmed;
    } else if (hi.index < lastIdx) {
      down = leg(liq, bars, hi, { index: lastIdx, price: bars[lastIdx].close });
      down.complete = false;
    }

    let ratio = null;
    let read = null;
    if (down && up.avg > 0) {
      ratio = down.avg / up.avg;
      read = ratio < 0.7 ? 'weaker' : ratio > 1.3 ? 'stronger' : 'similar';
    }
    waves.push({
      high: { index: hi.index, time: bars[hi.index].time, price: hi.price, confirmed: !!hi.confirmed },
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
