/*
 * المؤشرات الأساسية: معامل الربحية، مضاعف القيمة الدفترية، وتقدير القيمة.
 *
 * لماذا تُدخَل يدويًا؟
 * ------------------
 * مزوّد البيانات الذي يغذّي هذا البرنامج لا يملك بيانات أساسية للبورصة
 * المصرية إطلاقًا: استعلام quoteSummary يُرجع لكل سهم مصري
 * «No fundamentals data found»، بينما يُرجع للأسهم الأمريكية كل الحقول.
 * فليس أمام البرنامج إلا أن يأخذ الرقمين الأساسيين من القوائم المالية
 * المنشورة (ربحية السهم والقيمة الدفترية للسهم) ويحسب الباقي بنفسه.
 *
 * والأرقام المحسوبة تتبع السعر لحظةً بلحظة: تُدخَل ربحية السهم مرة كل
 * ربع سنة، ويُعاد حساب المعامل مع كل تغيّر في السعر.
 *
 * عن «القيمة العادلة»
 * -------------------
 * لا توجد قيمة عادلة موضوعية لسهم: كل تقدير يقوم على افتراضات. فلا
 * يُعرض هنا رقم واحد باسم «القيمة العادلة» وكأنه حقيقة، بل تُعرض
 * تقديرات معلومة الافتراض، كلٌّ باسم صاحبه وشروط صلاحيته.
 */

/** الافتراضات الصريحة لرقم جراهام */
export const GRAHAM = { pe: 15, pb: 1.5, factor: 22.5 }; // 15 × 1.5 = 22.5

/**
 * @param price السعر الحالي
 * @param input  { eps, bvps, dps, asOf }
 *   eps   ربحية السهم لآخر اثني عشر شهرًا (جنيه للسهم)
 *   bvps  القيمة الدفترية للسهم = حقوق الملكية ÷ عدد الأسهم
 *   dps   التوزيع النقدي للسهم (اختياري)
 *   asOf  تاريخ القوائم التي أُخذت منها الأرقام
 */
export function computeFundamentals(price, input = {}) {
  const eps = num(input.eps);
  const bvps = num(input.bvps);
  const dps = num(input.dps);

  if (!price || !isFinite(price)) return { ok: false, reason: 'لا سعر حالي' };
  if (eps == null && bvps == null) {
    return { ok: false, reason: 'أدخل ربحية السهم أو قيمته الدفترية لحساب المؤشرات' };
  }

  const out = { ok: true, price, eps, bvps, dps, asOf: input.asOf || null, notes: [], items: [] };

  /* معامل الربحية */
  if (eps != null) {
    if (eps > 0) {
      out.pe = price / eps;
      out.earningsYield = (eps / price) * 100;
      out.items.push({
        id: 'pe',
        label: 'معامل الربحية (مكرر الربحية)',
        value: out.pe.toFixed(2),
        hint: `السعر ÷ ربحية السهم — أي أن السعر يعادل أرباح ${out.pe.toFixed(1)} سنة`,
        verdict: out.pe < 8 ? 'منخفض' : out.pe > 20 ? 'مرتفع' : 'متوسط',
        tone: out.pe < 8 ? 'good' : out.pe > 20 ? 'bad' : '',
      });
      out.items.push({
        id: 'ey',
        label: 'عائد الأرباح',
        value: out.earningsYield.toFixed(2) + '٪',
        hint: 'مقلوب معامل الربحية — قارنه بعائد أذون الخزانة لتعرف أيهما أجدى',
      });
    } else {
      out.notes.push('ربحية السهم سالبة: الشركة خاسرة، ومعامل الربحية لا معنى له هنا.');
      out.items.push({
        id: 'pe',
        label: 'معامل الربحية',
        value: 'غير محسوب',
        hint: 'الأرباح سالبة',
        verdict: 'خسارة',
        tone: 'bad',
      });
    }
  }

  /* مضاعف القيمة الدفترية */
  if (bvps != null && bvps > 0) {
    out.pb = price / bvps;
    out.items.push({
      id: 'pb',
      label: 'مضاعف القيمة الدفترية',
      value: out.pb.toFixed(2),
      hint: `السعر ÷ القيمة الدفترية للسهم (${bvps}) — أقل من 1 يعني سعرًا دون صافي أصول الشركة دفتريًا`,
      verdict: out.pb < 1 ? 'دون الدفترية' : out.pb > 3 ? 'مرتفع' : 'متوسط',
      tone: out.pb < 1 ? 'good' : out.pb > 3 ? 'bad' : '',
    });
  } else if (bvps != null) {
    out.notes.push('القيمة الدفترية سالبة أو صفر: حقوق الملكية لا تدعم تقديرًا بهذا الأساس.');
  }

  /* العائد التوزيعي */
  if (dps != null && dps > 0) {
    out.divYield = (dps / price) * 100;
    out.items.push({
      id: 'dy',
      label: 'العائد التوزيعي',
      value: out.divYield.toFixed(2) + '٪',
      hint: `التوزيع النقدي للسهم (${dps}) ÷ السعر`,
      verdict: out.divYield >= 8 ? 'مرتفع' : out.divYield >= 4 ? 'جيد' : 'منخفض',
      tone: out.divYield >= 8 ? 'good' : '',
    });
    if (eps != null && eps > 0) {
      out.payout = (dps / eps) * 100;
      out.items.push({
        id: 'po',
        label: 'نسبة التوزيع من الأرباح',
        value: out.payout.toFixed(0) + '٪',
        hint:
          out.payout > 100
            ? 'توزيع يفوق الأرباح: يُموَّل من الاحتياطي أو الاقتراض، وقد لا يستمر'
            : 'ما توزّعه الشركة من أرباحها، والباقي يُعاد استثماره',
        tone: out.payout > 100 ? 'bad' : '',
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* تقديرات القيمة — كلٌّ بافتراضه                                    */
  /* ---------------------------------------------------------------- */

  const estimates = [];

  /* التقديرات المبنية على الأرباح لا تُعرض إذا كان معامل الربحية فوق 50.
   * ربحية ضئيلة نسبةً للسعر (عائد أقل من 2٪) تُنتج «قيمة» تافهة — شركة
   * سعرها 0.74 وربحيتها 0.006 تُعطي رسملةً عند معامل 15 بـ0.09، أي هبوطًا
   * مزعومًا بـ88٪ — وهو لا يقول شيئًا عن الشركة وإنما عن أن أرباحها لا
   * تصلح أساسًا لتقييمها (شركة قابضة، أو سنة ضعيفة، أو أرباح غير تشغيلية).
   * يبقى الأساس الدفتري، ويُقال سبب الاستبعاد. */
  const earningsUsable = out.pe == null || out.pe <= 50;
  if (!earningsUsable) {
    out.earningsBasedSkipped = true;
    out.notes.push(
      `معامل الربحية ${out.pe.toFixed(0)}× مرتفع جدًا (أكثر من 50): الأرباح ضئيلة نسبةً للسعر، ` +
        'فاستُبعدت التقديرات المبنية عليها (رقم جراهام والرسملة) لأنها تُنتج قيمًا لا معنى لها. يبقى الأساس الدفتري.'
    );
  }

  // رقم جراهام: يفترض سهمًا يستحق معامل ربحية 15 ومضاعف دفترية 1.5
  if (earningsUsable && eps != null && eps > 0 && bvps != null && bvps > 0) {
    const g = Math.sqrt(GRAHAM.factor * eps * bvps);
    estimates.push({
      id: 'graham',
      label: 'رقم جراهام',
      value: g,
      assumption: `يفترض أن السهم يستحق معامل ربحية ${GRAHAM.pe} ومضاعف دفترية ${GRAHAM.pb}`,
      caveat: 'تقدير محافظ وُضع لشركات صناعية مستقرة؛ يبخس الشركات سريعة النمو حقّها.',
    });
  }

  // القيمة الدفترية نفسها: أرضية محاسبية لا تقدير قيمة
  if (bvps != null && bvps > 0) {
    estimates.push({
      id: 'book',
      label: 'القيمة الدفترية للسهم',
      value: bvps,
      assumption: 'صافي أصول الشركة دفتريًا مقسومًا على عدد الأسهم',
      caveat: 'ليست تقدير قيمة بل أرضية محاسبية؛ قد تكون الأصول مسجّلة بتكلفة قديمة.',
    });
  }

  // رسملة الأرباح عند معامل ربحية مرجعي
  if (earningsUsable && eps != null && eps > 0) {
    [10, 15].forEach((pe) =>
      estimates.push({
        id: 'pe' + pe,
        label: `السعر عند معامل ربحية ${pe}`,
        value: eps * pe,
        assumption: `ربحية السهم (${eps}) × ${pe}`,
        caveat: `اختيار المعامل ${pe} حكمٌ لا حساب: قارنه بمعاملات شركات القطاع نفسه.`,
      })
    );
  }

  out.estimates = estimates.map((e) => ({
    ...e,
    gapPct: ((e.value - price) / price) * 100,
  }));

  /* خلاصة: أين يقف السعر من هذه التقديرات */
  if (out.estimates.length) {
    const gaps = out.estimates.map((e) => e.gapPct);
    const lo = Math.min(...gaps);
    const hi = Math.max(...gaps);
    const mid = gaps.reduce((s, x) => s + x, 0) / gaps.length;
    out.range = { lo, hi, mid };
    out.verdict =
      mid > 20
        ? { tone: 'good', label: 'السعر دون التقديرات', text: `التقديرات تضع السهم أعلى من سعره بنحو ${mid.toFixed(0)}٪ وسطيًا.` }
        : mid < -20
          ? { tone: 'bad', label: 'السعر فوق التقديرات', text: `التقديرات تضع السهم أدنى من سعره بنحو ${Math.abs(mid).toFixed(0)}٪ وسطيًا.` }
          : { tone: '', label: 'السعر قريب من التقديرات', text: 'لا فجوة واضحة بين السعر وتقديرات القيمة.' };
  }

  out.notes.push(
    'هذه الأرقام محسوبة من بيانات تُدخلها أنت، فصحّتها من صحّتها. ' +
      'حدّثها بعد كل قائمة مالية ربع سنوية.'
  );
  if (out.asOf) out.notes.push(`الأرقام المُدخلة مؤرّخة بـ ${out.asOf}.`);

  return out;
}

/** قراءة رقم مُدخل كنص، مع رفض ما ليس رقمًا */
function num(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^\d.-]/g, ''));
  return isFinite(n) ? n : null;
}

/** هل لهذا الرمز بيانات مُدخلة أصلًا؟ */
export function hasInput(rec) {
  return !!rec && (num(rec.eps) != null || num(rec.bvps) != null);
}
