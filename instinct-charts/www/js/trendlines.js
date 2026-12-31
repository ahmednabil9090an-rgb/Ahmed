/*
 * رسمة الترند كما يرسمها المتداول بيده:
 *   main    القناة الكبيرة: خطان متوازيان يحصران السعر، وخط وسط منقّط
 *   short   القناة القصيرة: الموجة الأخيرة داخل الكبيرة
 *   counter خط ترند عكس القناة (مقاومة نازلة أو دعم صاعد)، سليمًا كان أو مكسورًا
 *   levels  مستويات أفقية عند قمم وقيعان ارتدّ منها السعر
 *
 * القناة تُختار آليًا: نجرّب كل قاعين (أو قمتين) متباعدين ونمدّ خطًا موازيًا في الجهة المقابلة، ونقبل
 * ما يحصر أغلب الإغلاقات حتى آخر شمعة، ثم نفاضل بعدد اللمسات على الجانبين وطول القناة.
 *
 * الرسم وصف لما حدث ويتغيّر حين تتكوّن قمة أو قاع جديد، ولا يدخل في اختيار الفرص.
 */

import { atr } from './indicators.js';
import { findSwings } from './ict.js';

const GAP = 8; // قمتان متجاورتان بأقل من هذا = لمسة واحدة

/** عدد اللمسات المستقلة بين نقاط مرتّبة زمنيًا */
function touches(points) {
  let n = 0;
  let prev = -Infinity;
  for (const i of points) if (i - prev >= GAP) { n++; prev = i; }
  return n;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 0; };

const CLOSE_OUT = 0.08; // أقصى خروج للإغلاق عن خط القناة، نسبة من عرضها: فوقه الخط يقطع الشموع
const WICK_OUT = 0.12; // ذيل خرج أكثر من هذا = اختراق كاذب، يُحتمل النادر منه
const SPIKE_MAX = 0.6;
const RECENT = 0.5; // آخر لمسة لكل خط تقع في النصف الأخير من القناة: خط لم يلمسه السعر من زمان لا يحدّه

/**
 * أفضل قناة متوازية تصل إلى آخر شمعة. كل خط يمرّ بقيعان (أو قمم) لمسها السعر بذيله، ولا يقفل السعر خارجه
 * طوال القناة. آخر grace شمعة مستثناة: خروجها كسر حديث يُذكر، لا عيب في القناة.
 * وتُفضَّل قناة تبدأ من أصل الحركة: أدنى قاع للصاعدة وأعلى قمة للنازلة.
 * @returns {null | { lower, upper, mid, slope, from, touchesLow, touchesHigh, spikes }}  والدوال تأخذ رقم الشمعة
 */
function findChannel(bars, sw, { minLen, maxLen, tol, grace, lengthWeight, minOpp = 2 }) {
  const last = bars.length - 1;
  const price = bars[last].close;
  const end = last - grace;
  let best = null;

  // هل الشمعة أصل حركة؟ أدنى (أو أعلى) ما وصله السعر منها حتى الآن ومن قبلها بثلاثة أسابيع
  const originLow = new Uint8Array(bars.length);
  const originHigh = new Uint8Array(bars.length);
  let floor = Infinity;
  let top = -Infinity;
  for (let i = last; i >= 0; i--) {
    const before = bars.slice(Math.max(0, i - 15), i);
    if (bars[i].low <= floor) {
      floor = bars[i].low;
      if (before.every((b) => b.low >= floor - tol)) originLow[i] = 1;
    }
    if (bars[i].high >= top) {
      top = bars[i].high;
      if (before.every((b) => b.high <= top + tol)) originHigh[i] = 1;
    }
  }
  const nearOrigin = (flags, i) => { for (let k = Math.max(0, i - 3); k <= Math.min(last, i + 3); k++) if (flags[k]) return true; return false; };

  const wickIn = new Float64Array(bars.length); // بُعد الذيل المواجه لخط الأساس (سالب = خرج عنه)
  const wickOut = new Float64Array(bars.length); // بُعد الذيل المقابل
  for (const side of ['low', 'high']) {
    const base = (side === 'low' ? sw.lows : sw.highs).filter((p) => p.index >= last - maxLen);
    const opp = (side === 'low' ? sw.highs : sw.lows).filter((p) => p.index >= last - maxLen);
    const sign = side === 'low' ? 1 : -1;
    const near = side === 'low' ? 'low' : 'high';
    const far = side === 'low' ? 'high' : 'low';
    for (let a = 0; a < base.length - 1; a++) {
      const p = base[a];
      const len = last - p.index;
      if (len < minLen) break;
      const recent = last - len * RECENT;
      const maxSpikes = Math.max(1, Math.round(len / 150));
      for (let b = a + 1; b < base.length; b++) {
        const q = base[b];
        if (q.index - p.index < len * 0.3) continue;
        const slope = (q.price - p.price) / (q.index - p.index);
        const at = (i) => p.price + slope * (i - p.index);
        if (!(at(last) > 0)) continue;
        const hits = base.filter((v) => v.index >= p.index && Math.abs(v.price - at(v.index)) <= tol).map((v) => v.index);
        if (hits[hits.length - 1] < recent) continue;

        let closeUnder = 0; // أبعد إغلاق خارج خط الأساس
        let closeReach = 0; // أبعد إغلاق في الجهة المقابلة
        for (let i = p.index; i <= end; i++) {
          const line = at(i);
          const c = sign * (bars[i].close - line);
          if (-c > closeUnder) closeUnder = -c;
          if (c > closeReach) closeReach = c;
          wickIn[i] = sign * (bars[i][near] - line);
          wickOut[i] = sign * (bars[i][far] - line);
        }
        if (closeUnder > closeReach * CLOSE_OUT) continue;
        const dir = (slope * 250) / price;
        const origin = dir > 0.05 ? nearOrigin(originLow, p.index) : dir < -0.05 ? nearOrigin(originHigh, p.index) : false;
        const room = Math.min(touches(hits), 5) + lengthWeight * (len / maxLen) + (origin ? 1.5 : 0);
        if (best && room + 5 <= best.score) continue;

        // الخط الموازي: يمرّ بقمة مقابلة ولا يقفل السعر وراءه
        const e = sign * (price - at(last));
        const across = opp.filter((v) => v.index >= p.index).map((v) => ({ i: v.index, d: sign * (v.price - at(v.index)) }));
        for (const c of across) {
          const w = c.d;
          if (!(w >= tol * 4) || closeUnder > w * CLOSE_OUT || closeReach > w * (1 + CLOSE_OUT)) continue;
          if (e < -w * 0.35 || e > w * 1.35) continue;
          if (side === 'high' && at(p.index) - w <= 0) continue;
          const oppIdx = across.filter((r) => Math.abs(r.d - w) <= tol).map((r) => r.i);
          const oppHits = touches(oppIdx);
          if (oppHits < minOpp || oppIdx[oppIdx.length - 1] < recent) continue;
          const most = room + Math.min(oppHits, 5);
          if (best && most <= best.score) continue;
          let spikes = 0;
          let prev = -9;
          for (let i = p.index; i <= end && spikes <= maxSpikes; i++) {
            const out = Math.max(-wickIn[i], wickOut[i] - w);
            if (out <= Math.max(tol, w * WICK_OUT)) continue;
            if (out > w * SPIKE_MAX) spikes = Infinity;
            else if (i - prev > 2) spikes++;
            prev = i;
          }
          if (spikes > maxSpikes) continue;
          const score = most - spikes * 0.75;
          if (best && score <= best.score) continue;
          const o = slope * -p.index + p.price;
          const [l0, h0] = side === 'low' ? [o, o + w] : [o - w, o];
          const own = touches(hits);
          best = { score, slope, lo: l0, hi: h0, from: p.index, spikes, touchesLow: side === 'low' ? own : oppHits, touchesHigh: side === 'low' ? oppHits : own };
        }
      }
    }
  }
  if (!best) return null;
  const { lo, hi, slope } = best;
  const yearly = (slope * 250) / price;
  const lower = (i) => lo + slope * i;
  const upper = (i) => hi + slope * i;
  const now = { lower: lower(last), upper: upper(last) };
  const pos = (price - now.lower) / (now.upper - now.lower);
  return { ...best, lower, upper, mid: (i) => (lo + hi) / 2 + slope * i, now, position: pos, dir: yearly > 0.05 ? 'up' : yearly < -0.05 ? 'down' : 'flat', monthPct: ((slope * 21) / price) * 100 };
}

/** خط يصل قممًا نازلة (أو قيعانًا صاعدة) عكس اتجاه القناة */
function findCounter(bars, sw, side, tol, minSpan) {
  const last = bars.length - 1;
  const price = bars[last].close;
  const piv = side === 'resistance' ? sw.highs : sw.lows;
  const sign = side === 'resistance' ? -1 : 1;
  let best = null;
  for (let a = 0; a < piv.length - 1; a++) {
    for (let b = a + 1; b < piv.length; b++) {
      const p = piv[a];
      const q = piv[b];
      if (q.index - p.index < minSpan) continue;
      const slope = (q.price - p.price) / (q.index - p.index);
      if (sign * slope <= 0) continue;
      const at = (i) => p.price + slope * (i - p.index);
      const hit = piv.filter((v) => v.index >= p.index && v.index <= q.index && Math.abs(v.price - at(v.index)) <= tol).map((v) => v.index);
      const n = touches(hit);
      if (n < 3) continue;
      let wrong = 0;
      for (let i = p.index; i <= q.index; i++) if (sign * (bars[i].close - at(i)) < -tol) wrong++;
      const share = wrong / (q.index - p.index + 1);
      if (share > 0.02) continue;
      const now = at(last);
      const dist = Math.abs(now - price) / price;
      const score = Math.min(n, 5) + ((q.index - p.index) / bars.length) * 4 - share * 40 - Math.min(dist, 0.6) * 8 - ((last - q.index) / bars.length) * 3;
      if (best && score <= best.score) continue;
      let brokenAt = null;
      for (let i = q.index + 1; i <= last; i++) if (sign * (bars[i].close - at(i)) < -tol * 1.5) { brokenAt = i; break; }
      best = { side, slope, from: p.index, touches: n, lastTouch: q.index, at, now, brokenAt, near: dist < 0.08, score };
    }
  }
  return best && best.score > 1.5 ? best : null;
}

/** مستويات أفقية: قمم وقيعان متقاربة السعر، الأقرب للسعر من كل جهة */
function findLevels(bars, sw, tol, perSide) {
  const last = bars.length - 1;
  const price = bars[last].close;
  const pts = sw.all.filter((p) => p.index >= last - 260);
  const used = new Set();
  const groups = [];
  const near = (p) => pts.filter((v, k) => !used.has(k) && Math.abs(v.price - p.price) <= tol);
  while (used.size < pts.length) {
    let top = null;
    pts.forEach((p, k) => {
      if (used.has(k)) return;
      const g = near(p);
      if (!top || g.length > top.length) top = g;
    });
    pts.forEach((v, k) => { if (top.includes(v)) used.add(k); });
    const p = top.reduce((s, v) => s + v.price, 0) / top.length;
    const idx = top.map((v) => v.index).sort((x, y) => x - y);
    groups.push({ price: p, touches: touches(idx), from: idx[0], last: idx[idx.length - 1] });
  }
  const minGap = Math.max(tol * 2.2, price * 0.018);
  const pick = (list) => {
    const out = [];
    // الأكثر لمسات أولًا ثم الأقرب، مع مسافة بين كل مستويين حتى لا تتزاحم
    for (const g of list.sort((x, y) => (Math.min(y.touches, 3) - Math.abs(y.price / price - 1) * 9) - (Math.min(x.touches, 3) - Math.abs(x.price / price - 1) * 9)))
      if (out.length < perSide && out.every((o) => Math.abs(o.price - g.price) >= minGap)) out.push(g);
    return out;
  };
  const inReach = groups.filter((g) => Math.abs(g.price / price - 1) < 0.35);
  return [
    ...pick(inReach.filter((g) => g.price > price)).map((g) => ({ ...g, side: 'resistance' })),
    ...pick(inReach.filter((g) => g.price <= price)).map((g) => ({ ...g, side: 'support' })),
  ].sort((x, y) => y.price - x.price);
}

/** ينقل أرقام الشموع من النافذة إلى السلسلة كاملة */
function shift(o, s) {
  if (!o) return null;
  const r = { ...o };
  for (const k of ['from', 'last', 'lastTouch', 'brokenAt']) if (r[k] != null) r[k] += s;
  for (const k of ['lower', 'upper', 'mid', 'at']) if (o[k]) r[k] = (i) => o[k](i - s);
  return r;
}

const DIR = { up: 'صاعدة', down: 'نازلة', flat: 'عرضية' };

/** @returns {{ ok, main, short, counter, levels, viewFrom, summary }} */
export function findTrendlines(all, { maxBars = 620, perSide = 3 } = {}) {
  if (!all || all.length < 80) return { ok: false, reason: 'عدد الشموع غير كافٍ', levels: [] };
  const start = Math.max(0, all.length - maxBars);
  const bars = all.slice(start);
  const last = bars.length - 1;
  const price = bars[last].close;
  const range = atr(bars, 14);
  const tolOf = (n) => Math.max(median(range.slice(-n).filter((v) => v > 0)) * 0.5, price * 0.004);
  const big = findSwings(bars, 6);
  const small = findSwings(bars, 3);

  const longLen = Math.min(120, Math.round(last * 0.5));
  const wide = { maxLen: last, tol: tolOf(250), grace: 10, lengthWeight: 1 };
  const main = findChannel(bars, big, { ...wide, minLen: longLen }) || findChannel(bars, big, { ...wide, minLen: Math.round(longLen * 0.6) });
  let short = findChannel(bars, small, { minLen: 24, maxLen: 80, tol: tolOf(60) * 0.8, grace: 4, lengthWeight: 1.5, minOpp: 1 });
  // قناة قصيرة بميل القناة الكبيرة نفسه لا تضيف شيئًا
  if (short && main && Math.abs(short.monthPct - main.monthPct) < 0.8 && Math.abs(short.now.lower - main.now.lower) < tolOf(60) * 2) short = null;

  const sides = main?.dir === 'up' ? ['resistance'] : main?.dir === 'down' ? ['support'] : ['resistance', 'support'];
  const counter = sides.map((s) => findCounter(bars, big, s, tolOf(250), Math.max(30, Math.round(last * 0.12)))).filter(Boolean).sort((a, b) => b.score - a.score)[0] || null;
  const levels = findLevels(bars, big, tolOf(120), perSide);
  if (!main && !short && !counter) return { ok: false, reason: 'لا قناة واضحة لهذا السهم على هذا الفريم', levels: levels.map((l) => shift(l, start)) };

  const parts = [];
  if (main) {
    const p = main.position;
    const where = p > 1.02 ? 'فوق سقفها (كسر لفوق)' : p < -0.02 ? 'تحت قاعها (كسر لتحت)' : p > 0.8 ? 'قرب السقف' : p < 0.2 ? 'قرب القاع' : p > 0.58 ? 'في نصها الأعلى' : p < 0.42 ? 'في نصها الأسفل' : 'في وسطها';
    parts.push(`القناة الكبيرة ${DIR[main.dir]} والسعر ${where}`);
  }
  if (short) parts.push(`الموجة الأخيرة ${DIR[short.dir]}`);
  if (counter) parts.push(`${counter.side === 'resistance' ? 'خط المقاومة النازل' : 'خط الدعم الصاعد'} ${counter.brokenAt != null ? 'اتكسر' : 'لسه سليم'}`);
  const viewFrom = start + Math.max(0, Math.min(main ? main.from : last - 200, last - 160) - 15);
  return { ok: true, main: shift(main, start), short: shift(short, start), counter: shift(counter, start), levels: levels.map((l) => shift(l, start)), viewFrom, summary: parts.join(' · ') };
}
