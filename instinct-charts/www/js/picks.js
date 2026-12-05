/*
 * ترشيحات الاستثمار لمدة سنة.
 *
 * القائمة نفسها (data/picks.json) تُكتب يدويًا بعد فحص وتحقّق، وتحمل تاريخها.
 * أما الأرقام المعروضة بجانب كل سهم فتُحسب هنا حيّةً من السعر الحالي والقوائم المالية
 * المضمَّنة، فلا تتقادم مع تحرّك السعر:
 *   • الربحية على أرباح السنة المالية الأخيرة، وعلى أرباح «آخر 12 شهرًا»
 *     = أرباح آخر سنة مالية − أرباح فترة الربع/التسعة أشهر المقابلة العام الماضي + الفترة الحالية.
 *   • السعر إلى القيمة الدفترية، والعائد على الملكية المطبَّع، والقيمة العادلة التقديرية.
 *
 * لا تتنبّأ هذه الوحدة بشيء: هي تحسب نسبًا من أرقام معلنة فقط.
 */

import { estimateFairValue, bookValue } from './fairvalue.js';

let pending = null;

export function loadPicksData() {
  if (!pending) {
    pending = (async () => {
      if (window.__PICKS__) return window.__PICKS__;
      try {
        const res = await fetch('data/picks.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch {
        pending = null; // الفشل لا يُخزَّن فتُعاد المحاولة
        return null;
      }
    })();
  }
  return pending;
}

const GIGA = 1e9;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** آخر سنة مالية فيها ربح وحقوق وأسهم */
function lastFy(rec) {
  const fy = (rec?.fy || []).filter((f) => num(f.ni) != null && num(f.sh) > 0 && num(f.eq) != null);
  return fy.length ? fy[fy.length - 1] : null;
}

/** عمر الترشيح بالأيام (للتحذير من القِدم) */
export function picksAgeDays(asOf, now = Date.now()) {
  const t = Date.parse(asOf);
  return Number.isFinite(t) ? Math.floor((now - t) / 86400000) : null;
}

/**
 * يحسب مقاييس سهم مرشَّح.
 * @param pick    عنصر من picks.json
 * @param rec     سجلّ السهم من fundamentals.json
 * @param price   السعر الحالي
 * @param market  نموذج السوق (fundamentals.market)
 * @param bars    شموع يومية (اختياري) لعائد 12 شهرًا وبُعد القمة والسيولة
 */
export function pickMetrics(pick, rec, price, market, bars = null) {
  const out = { ok: false, symbol: pick.symbol, price: num(price) };
  const L = lastFy(rec);
  if (!L || !(price > 0)) return { ...out, reason: L ? 'لا سعر حالي' : 'لا قوائم مالية لهذا السهم' };

  const mcap = price * L.sh;
  const fyNi = L.ni;
  const q = pick.q;
  const hasQ = q && num(q.cur) != null && num(q.prev) != null;
  const ttmNi = hasQ ? fyNi - q.prev * GIGA + q.cur * GIGA : null;
  const bv = bookValue(L);

  const m = {
    ok: true,
    symbol: pick.symbol,
    price,
    fyPeriod: L.p,
    mcap,
    peFy: fyNi > 0 ? mcap / fyNi : null,
    peTtm: ttmNi > 0 ? mcap / ttmNi : null,
    ttmNi,
    fyNi,
    pb: bv.bvps > 0 ? price / bv.bvps : null,
    growthQ: hasQ && q.prev > 0 ? q.cur / q.prev - 1 : null,
    div: num(rec?.divYield),
    fair: null,
    gapPct: null,
    fairConf: null,
    roe: null,
  };

  try {
    const f = estimateFairValue(rec, price, market);
    if (f.ok && f.fair != null) {
      m.fair = f.fair;
      m.gapPct = f.gapPct;
      m.fairConf = f.confidence?.level ?? null;
      m.roe = f.inputs?.roeN ?? null;
    }
  } catch {
    /* التقدير اختياري: غيابه لا يُسقط البطاقة */
  }

  if (bars && bars.length > 130) {
    const cl = bars.map((b) => b.close);
    const last = cl[cl.length - 1];
    m.ret12 = cl.length > 250 ? last / cl[cl.length - 251] - 1 : null;
    const hi = Math.max(...bars.slice(-250).map((b) => b.high));
    m.fromHigh = hi > 0 ? last / hi - 1 : null;
    const tail = bars.slice(-60);
    m.adtv = tail.reduce((s, b) => s + b.close * (b.volume || 0), 0) / tail.length;
  }
  return m;
}

/**
 * سيناريوهات سنة قادمة. افتراضات مكتوبة لا تنبؤات:
 *   أساسي:  الأرباح تنمو g والمضاعف ثابت، فعائد السعر = g، ويضاف عائد التوزيعات.
 *   متحفظ:  الأرباح −15٪ والمضاعف −15٪.
 *   متفائل: الأرباح تنمو ضعف g (15٪ على الأقل) والمضاعف +15٪.
 * @param pick  عنصر من picks.json وفيه fwd: { g (٪), div (٪ اختياري) }
 * @param m     ناتج pickMetrics (للعائد التوزيعي المُعلَن)
 * @param conf  إعدادات السيناريو (picks.scenario) — افتراضياتها هنا إن غابت
 */
export function scenarios(pick, m, conf = {}) {
  const g = num(pick?.fwd?.g);
  if (g == null) return null;
  const bearEarn = (conf.bear?.earn ?? -15) / 100;
  const bearMult = (conf.bear?.mult ?? -15) / 100;
  const bullMin = (conf.bullMinG ?? 15) / 100;
  const bullMult = (conf.bullMult ?? 15) / 100;
  const div = (num(pick.fwd.div) ?? num(m?.div) ?? 0) / 100;
  const base = g / 100;
  const bull = (1 + Math.max(2 * base, bullMin)) * (1 + bullMult) - 1;
  const bear = (1 + bearEarn) * (1 + bearMult) - 1;
  const r = (priceRet) => priceRet + div;
  return { g: base, div, bear: r(bear), base: r(base), bull: r(bull) };
}
