/*
 * القيمة العادلة التقديرية للسهم
 *
 * لا توجد قيمة عادلة «حقيقية» تُكتشف: كل رقم منها نتيجة طريقة وافتراضاتها.
 * فهذه الوحدة لا تدّعي ذلك، وإنما تُجري أربع طرق مستقلة وتأخذ وسيطها
 * رقمًا واحدًا، وتُظهر المجال بين أدناها وأعلاها، وتحسب لكل تقدير درجة
 * ثقة من أسباب مكتوبة، وتعرض كل طريقة بقيمتها وسبب استبعادها إن استُبعدت.
 *
 * الطرق (كلها نسبية: تقيس السهم بمقياس السوق أو بمقياس نفسه):
 *
 *   أ) المضاعف الدفتري المبرَّر بالعائد على حقوق الملكية
 *      مضاعف الدفترية العادل = a + b × ROE، وخطّ الانحدار مأخوذ من سوق
 *      مصر نفسه (الأسهم كلها معًا) لا من كتاب أجنبي: السوق يدفع أكثر
 *      للدفترية حين يرتفع العائد عليها، وهذا الخطّ يقيس كم.
 *      ROE هنا هو وسيط آخر خمس سنوات لا السنة الأخيرة، فلا تُحدّده سنة
 *      استثنائية.
 *   ب) معامل ربحية السوق (الوسيط) × ربحية السهم
 *   ج) المعامل التاريخي للسهم نفسه (وسيط معاملاته في نهايات سنواته) × ربحية السهم
 *   د) مضاعف الدفترية التاريخي للسهم نفسه × قيمته الدفترية
 *
 * شرط الأرباح (ب وج): جودة الأرباح لا حجمها. تُستبعد حين يكون الدخل
 * التشغيلي سالبًا والتدفق النقدي التشغيلي أقل من نصف الربح — أي حين
 * يكون الربح محاسبيًا لا تشغيليًا ولا نقديًا. هذا بدل شرط «معامل الربحية
 * ≤ 50» القديم الذي كان يُخفي حالات حقيقية من نوع «أغلى من قيمته».
 *
 * الحدود (تُعرض كلها للمستخدم):
 *   • نسبية لا مطلقة: تقول إن السهم رخيص أو غالٍ مقارنة بالسوق وبتاريخه،
 *     وقد يكون السوق كله غاليًا.
 *   • بنيت على قوائم سنوية، ولا ترى ما بعد آخر قائمة.
 *   • لا تتضمّن توقعًا للنمو.
 */

export const METHOD_IDS = ['pbRoe', 'marketPe', 'ownPe', 'ownPb'];

const med = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** هل الأرباح تشغيلية ونقدية بما يكفي لبناء تقدير عليها؟ */
export function earningsQuality(fy) {
  const ni = fy.ni;
  if (!(ni > 0)) return { ok: false, reason: 'لا أرباح موجبة' };
  const opLoss = fy.opInc != null && fy.opInc < 0;
  const weakCash = fy.cfo != null && fy.cfo < 0.5 * ni;
  if (opLoss && weakCash) {
    return { ok: false, reason: 'الربح محاسبي: تشغيل خاسر وتدفق نقدي أقل من نصف الربح' };
  }
  return { ok: true };
}

/**
 * القيمة الدفترية على حقوق المساهمين.
 * «إجمالي حقوق الملكية» يشمل حقوق الأقلية، فيضخّم القيمة الدفترية عند الشركات
 * القابضة ويُنزل العائد على الملكية (وجد أن 31 من 102 سهمًا يختلف حسابها عن
 * رقم المصدر بأكثر من 5٪، و17 بأكثر من 20٪، وTMGH بالضعف). فتُفضَّل القيمة
 * الدفترية للسهم كما يعلنها المصدر (bv)، وإلا فإجمالي الملكية مع التنبيه.
 */
export function bookValue(f) {
  if (f.bv > 0 && f.sh > 0) return { bvps: f.bv, ceq: f.bv * f.sh, source: 'reported' };
  if (f.eq > 0 && f.sh > 0) return { bvps: f.eq / f.sh, ceq: f.eq, source: 'total' };
  return { bvps: null, ceq: null, source: null };
}

/** آخر سنة مالية صالحة للتقدير */
function latestFy(rec) {
  const fys = rec?.fy || [];
  for (let i = fys.length - 1; i >= 0; i--) {
    const f = fys[i];
    if (f.ni != null && f.eq > 0 && f.sh > 0) return { ...f, index: i };
  }
  return null;
}

/** أقصى عمر للقوائم يُبنى عليه تقدير */
export const MAX_AGE_MONTHS = 24;

/** عمر آخر قوائم بالأشهر */
export function ageMonths(period, now = Date.now()) {
  const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(period || '');
  if (!m) return null;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[1]);
  const end = Date.UTC(+m[2], mon + 1, 0);
  return Math.round((now - end) / (30.44 * 86400e3));
}

/**
 * @param rec    سجل السهم { asOf, fy: [{p, ni, eq, sh, opInc, cfo, pe, pb}], ... }
 * @param price  السعر الحالي
 * @param market نموذج السوق { medianPE, pbRoe: { a, b, n, rho } }
 */
export function estimateFairValue(rec, price, market, { now = Date.now() } = {}) {
  if (!rec || !rec.fy?.length) return { ok: false, reason: 'لا قوائم مالية لهذا السهم في بيانات التطبيق' };
  if (!(price > 0)) return { ok: false, reason: 'لا سعر حالي' };
  const L = latestFy(rec);
  if (!L) return { ok: false, reason: 'لا سنة مالية صالحة (ربح وحقوق ملكية وعدد أسهم)' };
  // قوائم أقدم من سنتين لا تصف الشركة الآن (الحد نفسه في نموذج السوق)
  const staleMonths = ageMonths(L.p, now);
  if (staleMonths != null && staleMonths > MAX_AGE_MONTHS)
    return { ok: false, stale: true, reason: `آخر قوائم كاملة في المصدر قديمة (${L.p}) — القيمة العادلة منها مضلّلة فلا تُعرض` };

  const eps = L.ni / L.sh;
  const BV = bookValue(L);
  const bvps = BV.bvps;
  const q = earningsQuality(L);

  // ROE المطبَّع: وسيط آخر خمس سنوات صالحة (على حقوق المساهمين)
  const roes = rec.fy
    .slice(0, L.index + 1)
    .slice(-5)
    .filter((f) => f.ni != null && bookValue(f).ceq > 0)
    .map((f) => f.ni / bookValue(f).ceq);
  const roeN = roes.length >= 3 ? med(roes) : L.ni / BV.ceq;
  const roeLatest = L.ni / BV.ceq;

  const methods = [];
  const add = (id, label, formula, value, reason) =>
    methods.push({ id, label, formula, value: value != null && isFinite(value) && value > 0 ? value : null, reason: reason || null });

  /* أ) المضاعف الدفتري المبرَّر بالعائد */
  if (market?.pbRoe && bvps > 0) {
    const { a, b } = market.pbRoe;
    const roeUsed = clamp(roeN, -0.1, 0.6);
    const fairPb = clamp(a + b * roeUsed, 0.25, 5);
    add('pbRoe', 'مضاعف دفتري مبرَّر بالعائد على الملكية',
      `(${a.toFixed(2)} + ${b.toFixed(2)} × ${(roeUsed * 100).toFixed(1)}٪${roeUsed !== roeN ? ` [العائد الفعلي ${(roeN * 100).toFixed(1)}٪ قُصّ إلى حدّ النموذج]` : ''}) = ${fairPb.toFixed(2)}×${fairPb === 5 || fairPb === 0.25 ? ' (حدّ المضاعف)' : ''} × ${bvps.toFixed(3)}`, fairPb * bvps);
    methods[methods.length - 1].meta = { fairPb, roeN };
  } else {
    add('pbRoe', 'مضاعف دفتري مبرَّر بالعائد على الملكية', '', null, 'نموذج السوق غير متاح أو قيمة دفترية غير موجبة');
  }

  /* ب) معامل ربحية السوق */
  if (!q.ok) {
    add('marketPe', 'معامل ربحية السوق × الربحية', '', null, q.reason);
  } else if (market?.medianPE > 0) {
    add('marketPe', 'معامل ربحية السوق × الربحية', `${eps.toFixed(3)} × ${market.medianPE.toFixed(1)}×`, eps * market.medianPE);
  } else {
    add('marketPe', 'معامل ربحية السوق × الربحية', '', null, 'معامل ربحية السوق غير متاح');
  }

  /* ج) المعامل التاريخي للسهم */
  const ownPes = rec.fy.slice(0, L.index + 1).map((f) => f.pe).filter((v) => v != null && v > 2 && v < 60);
  if (!q.ok) {
    add('ownPe', 'معامل ربحية السهم التاريخي × الربحية', '', null, q.reason);
  } else if (ownPes.length >= 4) {
    const m = med(ownPes);
    add('ownPe', 'معامل ربحية السهم التاريخي × الربحية', `${eps.toFixed(3)} × ${m.toFixed(1)}× (وسيط ${ownPes.length} سنوات)`, eps * m);
  } else {
    add('ownPe', 'معامل ربحية السهم التاريخي × الربحية', '', null, `تاريخ المعامل قصير (${ownPes.length} سنوات صالحة، يلزم 4)`);
  }

  /* د) مضاعف الدفترية التاريخي للسهم */
  const ownPbs = rec.fy.slice(0, L.index + 1).map((f) => f.pb).filter((v) => v != null && v > 0.2 && v < 8);
  if (ownPbs.length >= 4 && bvps > 0) {
    const m = med(ownPbs);
    add('ownPb', 'مضاعف دفترية السهم التاريخي × قيمته الدفترية', `${bvps.toFixed(3)} × ${m.toFixed(2)}× (وسيط ${ownPbs.length} سنوات)`, bvps * m);
  } else {
    add('ownPb', 'مضاعف دفترية السهم التاريخي × قيمته الدفترية', '', null, `تاريخ المضاعف قصير (${ownPbs.length} سنوات صالحة، يلزم 4)`);
  }

  const used = methods.filter((m) => m.value != null);
  const age = ageMonths(L.p, now);

  /* القيمة والمجال */
  let fair = null;
  let low = null;
  let high = null;
  if (used.length) {
    const vals = used.map((m) => m.value);
    fair = med(vals);
    low = Math.min(...vals);
    high = Math.max(...vals);
  }

  /* الثقة: كل خصم له سبب مكتوب */
  const reasons = [];
  let level = 'high';
  const downgrade = (to, why) => {
    const order = ['high', 'medium', 'low'];
    if (order.indexOf(to) > order.indexOf(level)) level = to;
    reasons.push(why);
  };
  if (used.length === 0) downgrade('low', 'لا طريقة صالحة');
  else if (used.length === 1) downgrade('low', 'طريقة واحدة فقط صالحة');
  else if (used.length === 2) downgrade('medium', 'طريقتان فقط صالحتان');
  if (used.length >= 2) {
    const spread = (high - low) / fair;
    if (spread > 0.9) downgrade('low', `الطرق متباعدة جدًا (المجال ${Math.round(spread * 100)}٪ من القيمة)`);
    else if (spread > 0.45) downgrade('medium', `الطرق متباعدة نسبيًا (المجال ${Math.round(spread * 100)}٪ من القيمة)`);
  }
  if (age != null && age > 18) downgrade('low', `آخر قوائم عمرها ${age} شهرًا`);
  else if (age != null && age > 12) downgrade('medium', `آخر قوائم عمرها ${age} شهرًا`);
  if (!q.ok) downgrade('medium', 'جودة الأرباح لا تسمح بتقدير مبني عليها: ' + q.reason);
  if (market?.pbRoe && (market.pbRoe.n < 30 || market.pbRoe.rho < 0.2)) {
    downgrade('medium', `قدرة العائد على تفسير المضاعف في السوق ضعيفة (ارتباط ${market.pbRoe.rho.toFixed(2)} على ${market.pbRoe.n} سهمًا)`);
  }

  const gapPct = fair != null ? (fair / price - 1) * 100 : null;
  let verdict = null;
  if (gapPct != null) {
    verdict =
      gapPct >= 25 ? { tone: 'good', label: 'أقل من قيمته العادلة' }
      : gapPct >= 10 ? { tone: 'good', label: 'أقل قليلًا من قيمته' }
      : gapPct > -10 ? { tone: '', label: 'قريب من قيمته العادلة' }
      : gapPct > -25 ? { tone: 'bad', label: 'أعلى قليلًا من قيمته' }
      : { tone: 'bad', label: 'أعلى من قيمته العادلة' };
  }

  const caveats = [
    'تقدير نسبي: يقيس السهم بمقياس السوق وبتاريخه هو، وقد يكون السوق كله غاليًا أو رخيصًا.',
    'مبني على قوائم سنوية ولا يرى ما بعد آخر قائمة ولا توقعات النمو.',
  ];
  if (BV.source === 'total') caveats.push('المصدر لا يوفّر القيمة الدفترية للسهم، فحُسبت من إجمالي حقوق الملكية وقد تشمل حقوق الأقلية فتبدو أعلى من حقيقتها.');
  if (L.index < (rec.fy.length - 1)) caveats.push('آخر سنة في المصدر بلا صافي دخل، فاستُعملت السنة التي قبلها.');

  return {
    ok: true,
    price,
    fair, low, high, gapPct, verdict,
    confidence: { level, reasons },
    methods,
    inputs: { period: L.p, eps, bvps, bvSource: BV.source, roeN, roeLatest, ageMonths: age, quality: q },
    caveats,
  };
}

/* ------------------------------------------------------------------ */
/* نموذج السوق: يُحسب من كل الأسهم معًا                                  */
/* ------------------------------------------------------------------ */

/** انحدار ثايل–سين: وسيط الميول بين كل زوج، فلا يجرّه شاذّ أو اثنان */
export function theilSen(xs, ys) {
  const slopes = [];
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const dx = xs[j] - xs[i];
      if (Math.abs(dx) > 1e-9) slopes.push((ys[j] - ys[i]) / dx);
    }
  }
  if (slopes.length < 3) return null;
  const b = med(slopes);
  const a = med(xs.map((x, i) => ys[i] - b * x));
  return { a, b };
}

/** ارتباط الرتب (سبيرمان) */
export function spearman(xs, ys) {
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]);
    const r = new Array(v.length);
    for (let k = 0; k < idx.length; ) {
      let e = k;
      while (e + 1 < idx.length && idx[e + 1][0] === idx[k][0]) e++;
      const avg = (k + e) / 2 + 1;
      for (let t = k; t <= e; t++) r[idx[t][1]] = avg;
      k = e + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n;
  const my = ry.reduce((s, v) => s + v, 0) / n;
  let c = 0, vx = 0, vy = 0;
  for (let i = 0; i < n; i++) {
    c += (rx[i] - mx) * (ry[i] - my);
    vx += (rx[i] - mx) ** 2;
    vy += (ry[i] - my) ** 2;
  }
  return vx && vy ? c / Math.sqrt(vx * vy) : 0;
}

/**
 * يبني نموذج السوق من سجلات الأسهم وأسعارها.
 * @param stocks  { رمز: سجل }
 * @param prices  { رمز: السعر الحالي }
 */
export function buildMarketModel(stocks, prices, { now = Date.now() } = {}) {
  const pts = [];
  const pes = [];
  for (const [sym, rec] of Object.entries(stocks)) {
    const price = prices[sym];
    const L = latestFy(rec);
    if (!L || !(price > 0)) continue;
    const age = ageMonths(L.p, now);
    if (age != null && age > MAX_AGE_MONTHS) continue; // قوائم قديمة لا تمثّل السوق الآن
    const BV = bookValue(L);
    const bvps = BV.bvps;
    const eps = L.ni / L.sh;
    const roes = rec.fy.slice(0, L.index + 1).slice(-5).filter((f) => f.ni != null && bookValue(f).ceq > 0).map((f) => f.ni / bookValue(f).ceq);
    const roeN = roes.length >= 3 ? med(roes) : L.ni / BV.ceq;
    const pb = price / bvps;
    if (bvps > 0 && pb > 0.1 && pb < 12 && isFinite(roeN)) pts.push([clamp(roeN, -0.1, 0.6), pb]);
    const q = earningsQuality(L);
    if (q.ok && eps > 0) {
      const pe = price / eps;
      if (pe > 2 && pe < 50) pes.push(pe);
    }
  }
  const fit = pts.length >= 15 ? theilSen(pts.map((p) => p[0]), pts.map((p) => p[1])) : null;
  return {
    n: pts.length,
    medianPE: pes.length >= 10 ? med(pes) : null,
    peN: pes.length,
    pbRoe: fit ? { ...fit, n: pts.length, rho: spearman(pts.map((p) => p[0]), pts.map((p) => p[1])) } : null,
    medianPB: pts.length ? med(pts.map((p) => p[1])) : null,
  };
}
