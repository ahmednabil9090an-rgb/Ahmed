/*
 * بصمة سلوك السهم
 * ================
 *
 * السؤال الذي تجيب عنه هذه الوحدة: هذا السهم ما طبعه؟ هل يُكمل طفراته أم
 * يردّها؟ هل يُشترى هبوطه؟ هل يُغلق جلساته قرب قمتها أم يبيع في آخرها؟
 * هذه صفات تتكرّر في السهم نفسه عبر السنين، وهي أقرب إلى الشخصية من
 * الإشارة اللحظية — ومعرفتها تغيّر طريقة الدخول لا توقيته فقط.
 *
 * ثلاثة قيود منهجية تحكم كل رقم هنا:
 *
 * 1) لا نستخدم سعر الافتتاح. ثبت أن المزوّد يصطنعه للأسهم المصرية (98٪
 *    من الجلسات افتتاحها = إغلاق أمسها حرفيًا)، فكل مقياس يعتمد عليه —
 *    جسم الشمعة، الفجوات، اتجاه الشمعة — يقيس وهمًا. نستخدم الإغلاق
 *    والأعلى والأدنى والحجم فقط، وهي حقيقية.
 *
 * 2) كل عائد شرطي يُقاس بفارقه عن العائد غير الشرطي لا عن الصفر. في سوق
 *    صاعد يصبح «العائد بعد الطفرة موجب» كلامًا فارغًا: العائد موجب بعد
 *    أي جلسة. ما يفيد هو: هل العائد بعد الطفرة أفضل أم أسوأ من المعتاد؟
 *
 * 3) الأحداث المتجاورة لا تُحتسب مرتين. إذا وقعت طفرتان في جلستين
 *    متتاليتين فنافذتا المتابعة تتقاطعان، وحساب كلتيهما يضخّم حجم
 *    العيّنة ويخلق دلالة إحصائية غير موجودة. نشترط أن يفصل بين كل
 *    حدثين محسوبين طولُ نافذة المتابعة على الأقل.
 */

const MIN_BARS = 220; // أقلّ من سنة لا يكفي لوصف طبع
const MIN_EVENTS = 8; // أقلّ من ذلك لا يُستخرج منه حكم

/* ------------------------------------------------------------------ */
/* أدوات إحصائية                                                       */
/* ------------------------------------------------------------------ */

function mean(a) {
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
}

function sd(a) {
  const n = a.length;
  if (n < 2) return null;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1));
}

function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** ارتباط ذاتي بفجوة واحدة */
function autocorr1(a) {
  const n = a.length;
  if (n < 30) return null;
  const m = mean(a);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    den += (a[i] - m) ** 2;
    if (i) num += (a[i] - m) * (a[i - 1] - m);
  }
  return den ? num / den : null;
}

/**
 * دلالة فارق متوسط العيّنة عن خطّ الأساس.
 * قيمة |t| ≥ 2 تُقرأ: الفارق أكبر من أن يُفسَّر بالصدفة وحدها.
 */
function tStat(sample, baselineMean) {
  const n = sample.length;
  if (n < 3) return null;
  const s = sd(sample);
  if (!s) return null;
  return (mean(sample) - baselineMean) / (s / Math.sqrt(n));
}

/* ------------------------------------------------------------------ */
/* عوائد مستقبلية                                                      */
/* ------------------------------------------------------------------ */

/** عائد لوغاريتمي من الشمعة i إلى i+h، أو null إن تجاوز البيانات */
function fwd(closes, i, h) {
  const j = i + h;
  if (j >= closes.length) return null;
  return Math.log(closes[j] / closes[i]);
}

/** العائد المستقبلي غير الشرطي: خطّ الأساس الذي يُقاس عليه كل شيء */
function baseline(closes, h) {
  const out = [];
  for (let i = 0; i < closes.length - h; i++) out.push(fwd(closes, i, h));
  return { mean: mean(out) ?? 0, sd: sd(out) ?? 0, sample: out.length };
}

/**
 * يقيس ما يحدث بعد حدث معيّن.
 * @param indices مواضع الحدث
 * @param horizons آفاق المتابعة بعدد الجلسات
 */
function followThrough(closes, indices, horizons = [1, 3, 5]) {
  const out = {};
  for (const h of horizons) {
    const base = baseline(closes, h);
    const vals = [];
    let lastUsed = -Infinity;
    for (const i of indices) {
      // فصل الأحداث بطول النافذة حتى لا تتقاطع عيّناتها
      if (i - lastUsed < h) continue;
      const r = fwd(closes, i, h);
      if (r == null) continue;
      vals.push(r);
      lastUsed = i;
    }
    const m = mean(vals);
    const excess = m == null ? null : m - base.mean;
    out[h] = {
      sample: vals.length,
      // النسب تُعرض مئوية لا لوغاريتمية
      meanPct: m == null ? null : (Math.exp(m) - 1) * 100,
      baselinePct: (Math.exp(base.mean) - 1) * 100,
      excessPct: excess == null ? null : excess * 100,
      winRate: vals.length ? vals.filter((v) => v > 0).length / vals.length : null,
      t: m == null ? null : tStat(vals, base.mean),
      enough: vals.length >= MIN_EVENTS,
    };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* البصمة                                                             */
/* ------------------------------------------------------------------ */

export function studyBehavior(bars, { spikeMinPct = 3 } = {}) {
  if (!bars || bars.length < MIN_BARS) {
    return { ok: false, reason: `يحتاج ${MIN_BARS} جلسة على الأقل، والمتاح ${bars?.length || 0}` };
  }

  const closes = bars.map((b) => b.close);
  const rets = [];
  for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
  const rsd = sd(rets) || 0;
  if (!rsd) return { ok: false, reason: 'لا حركة في السعر' };

  /* ---------------------------------------------------------------- */
  /* 1) الطفرات: هل تُكمل أم تُردّ؟                                     */
  /* ---------------------------------------------------------------- */

  // الطفرة: جلسة عائدها فوق انحراف ونصف، وفوق حدٍّ مطلق حتى لا يُعدّ
  // سهم هادئ جدًا كل تحرّك عادي فيه طفرة
  const spikeThr = Math.max(Math.log(1 + spikeMinPct / 100), 1.5 * rsd);
  const dipThr = -spikeThr;

  const spikeIdx = [];
  const dipIdx = [];
  for (let i = 0; i < rets.length; i++) {
    // rets[i] هو عائد الشمعة i+1، فموضع الحدث في closes هو i+1
    if (rets[i] >= spikeThr) spikeIdx.push(i + 1);
    else if (rets[i] <= dipThr) dipIdx.push(i + 1);
  }

  const afterSpike = followThrough(closes, spikeIdx);
  const afterDip = followThrough(closes, dipIdx);

  /* ---------------------------------------------------------------- */
  /* 2) موضع الإغلاق داخل مدى الجلسة                                   */
  /* ---------------------------------------------------------------- */

  /* (close − low) / (high − low):
   *   قريب من 1 → أُغلقت عند القمة، المشترون أمسكوا الجلسة حتى آخرها
   *   قريب من 0 → أُغلقت عند القاع، صعدت ثم بِيعت — «ذيل علوي»
   * لا يدخل الافتتاح في الحساب، فهو صالح على بيانات البورصة المصرية. */
  const clvs = [];
  for (const b of bars) {
    const range = b.high - b.low;
    if (range > 0) clvs.push((b.close - b.low) / range);
  }
  const clvMean = mean(clvs);
  const upperWickShare = clvs.length ? clvs.filter((v) => v < 0.33).length / clvs.length : null;
  const lowerWickShare = clvs.length ? clvs.filter((v) => v > 0.67).length / clvs.length : null;

  /* ---------------------------------------------------------------- */
  /* 3) الاستمرارية: زخم أم رجوع إلى المتوسط؟                           */
  /* ---------------------------------------------------------------- */

  const ac = autocorr1(rets);

  /* ---------------------------------------------------------------- */
  /* 4) تماثل الصعود والهبوط                                           */
  /* ---------------------------------------------------------------- */

  const ups = rets.filter((r) => r > 0);
  const downs = rets.filter((r) => r < 0);
  const upShare = rets.length ? ups.length / rets.length : null;
  const avgUpPct = ups.length ? (Math.exp(mean(ups)) - 1) * 100 : null;
  const avgDownPct = downs.length ? (Math.exp(mean(downs)) - 1) * 100 : null;

  /* ---------------------------------------------------------------- */
  /* 5) الحجم العالي: دخول أموال أم توزيع؟                              */
  /* ---------------------------------------------------------------- */

  let afterHeavy = null;
  const vols = bars.map((b) => b.volume || 0);
  if (vols.some((v) => v > 0)) {
    // العشير الأعلى حجمًا، مقيسًا على متوسط الخمسين جلسة السابقة حتى لا
    // يُقارن حجم اليوم بحجم سنة مضت فيُخطئ بسبب نموّ السوق
    const rel = [];
    for (let i = 50; i < vols.length; i++) {
      const avg = mean(vols.slice(i - 50, i));
      if (avg > 0) rel.push({ i, x: vols[i] / avg });
    }
    if (rel.length >= 60) {
      const cut = [...rel].sort((a, b) => b.x - a.x)[Math.floor(rel.length * 0.1)].x;
      afterHeavy = followThrough(closes, rel.filter((r) => r.x >= cut).map((r) => r.i), [3, 5]);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 6) المخاطرة العملية بعد الدخول                                    */
  /* ---------------------------------------------------------------- */

  /* من أي جلسة، كم ينزل السعر عن إغلاقها قبل أن يتحرّك خلال 5 جلسات؟
   * الوسيط هنا هو حجم الوقف الواقعي: وقفٌ أضيق منه يُضرب في نصف الحالات
   * بلا أن تكون الصفقة أخطأت. */
  const adverse = [];
  const favorable = [];
  const H = 5;
  for (let i = 0; i < bars.length - H; i++) {
    const entry = closes[i];
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i + 1; j <= i + H; j++) {
      lo = Math.min(lo, bars[j].low);
      hi = Math.max(hi, bars[j].high);
    }
    adverse.push(((entry - lo) / entry) * 100);
    favorable.push(((hi - entry) / entry) * 100);
  }

  /* ---------------------------------------------------------------- */
  /* 7) صمود الاتجاه                                                   */
  /* ---------------------------------------------------------------- */

  // متوسط متحرّك بسيط 50 — طول الفترات التي يصمد فيها السعر فوقه يقول
  // هل اتجاهات هذا السهم تدوم أم تتقطّع
  const sma50 = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < 49) sma50.push(null);
    else sma50.push(mean(closes.slice(i - 49, i + 1)));
  }
  const runs = [];
  let run = 0;
  let aboveCount = 0;
  let counted = 0;
  for (let i = 49; i < closes.length; i++) {
    const above = closes[i] > sma50[i];
    if (above) aboveCount++;
    counted++;
    if (above) run++;
    else if (run) {
      runs.push(run);
      run = 0;
    }
  }
  if (run) runs.push(run);

  const fingerprint = {
    ok: true,
    bars: bars.length,
    spikeThresholdPct: (Math.exp(spikeThr) - 1) * 100,
    dailyVolPct: (Math.exp(rsd) - 1) * 100,

    spike: { count: spikeIdx.length, after: afterSpike },
    dip: { count: dipIdx.length, after: afterDip },

    closeLocation: {
      mean: clvMean,
      upperWickShare,
      lowerWickShare,
    },

    persistence: ac,
    asymmetry: { upShare, avgUpPct, avgDownPct },
    heavyVolume: afterHeavy,

    risk: {
      medianAdversePct: median(adverse),
      p75AdversePct: median(adverse.filter((x) => x >= (median(adverse) ?? 0))),
      medianFavorablePct: median(favorable),
      horizon: H,
    },

    durability: {
      aboveShare: counted ? aboveCount / counted : null,
      medianRun: median(runs),
      longestRun: runs.length ? Math.max(...runs) : 0,
      runs: runs.length,
    },
  };

  fingerprint.traits = describeTraits(fingerprint);
  fingerprint.character = classify(fingerprint);
  fingerprint.playbook = buildPlaybook(fingerprint);
  return fingerprint;
}

/* ------------------------------------------------------------------ */
/* ترجمة الأرقام إلى صفات مقروءة                                        */
/* ------------------------------------------------------------------ */

const SIG = 2; // حدّ الدلالة على |t|

function verdictOf(cell) {
  if (!cell || !cell.enough) return 'unknown';
  if (cell.t == null) return 'unknown';
  if (cell.t >= SIG && cell.excessPct > 0) return 'positive';
  if (cell.t <= -SIG && cell.excessPct < 0) return 'negative';
  return 'neutral';
}

function describeTraits(f) {
  const out = [];

  /* الطفرة */
  const s3 = f.spike.after[3];
  const sv = verdictOf(s3);
  if (sv === 'negative') {
    out.push({
      id: 'spike-giveback',
      weight: 'high',
      title: 'يردّ طفراته',
      detail:
        `بعد الجلسات التي يصعد فيها ${f.spikeThresholdPct.toFixed(1)}٪ أو أكثر، ` +
        `عائد الثلاث جلسات التالية ${s3.meanPct.toFixed(2)}٪ مقابل ${s3.baselinePct.toFixed(2)}٪ ` +
        `في المعتاد — أسوأ بـ ${Math.abs(s3.excessPct).toFixed(2)}٪ ` +
        `(${s3.sample} حدثًا، دلالة ${Math.abs(s3.t).toFixed(1)}).`,
      action: 'لا تشترِ بعد جلسة قوية — الشراء في الطفرة يدفع ثمنها مرتين.',
    });
  } else if (sv === 'positive') {
    out.push({
      id: 'spike-follow',
      weight: 'high',
      title: 'يُكمل طفراته',
      detail:
        `بعد صعود ${f.spikeThresholdPct.toFixed(1)}٪ أو أكثر، عائد الثلاث جلسات ` +
        `${s3.meanPct.toFixed(2)}٪ مقابل ${s3.baselinePct.toFixed(2)}٪ معتادًا — ` +
        `أفضل بـ ${s3.excessPct.toFixed(2)}٪ (${s3.sample} حدثًا).`,
      action: 'القوة فيه تجرّ قوة: كسر مؤكّد بحجم يصلح للدخول.',
    });
  } else if (s3?.enough) {
    out.push({
      id: 'spike-neutral',
      weight: 'low',
      title: 'الطفرة لا تنبئ بشيء',
      detail:
        `عائد ما بعد الطفرة (${s3.meanPct.toFixed(2)}٪) لا يختلف عن المعتاد ` +
        `(${s3.baselinePct.toFixed(2)}٪) بفارق يُعتدّ به في ${s3.sample} حدثًا.`,
      action: 'لا تبنِ قرارًا على جلسة قوية وحدها في هذا السهم.',
    });
  }

  /* الهبوط */
  const d3 = f.dip.after[3];
  const dv = verdictOf(d3);
  if (dv === 'positive') {
    out.push({
      id: 'dip-bought',
      weight: 'high',
      title: 'هبوطه يُشترى',
      detail:
        `بعد الجلسات التي يهبط فيها ${f.spikeThresholdPct.toFixed(1)}٪ أو أكثر، ` +
        `عائد الثلاث جلسات ${d3.meanPct.toFixed(2)}٪ مقابل ${d3.baselinePct.toFixed(2)}٪ معتادًا — ` +
        `أفضل بـ ${d3.excessPct.toFixed(2)}٪ (${d3.sample} حدثًا، دلالة ${Math.abs(d3.t).toFixed(1)}).`,
      action: 'الهبوط الحادّ فيه فرصة لا خطر: جهّز أوامرك عند الدعوم قبل أن يصلها.',
    });
  } else if (dv === 'negative') {
    out.push({
      id: 'dip-continues',
      weight: 'high',
      title: 'هبوطه يستمر',
      detail:
        `بعد هبوط ${f.spikeThresholdPct.toFixed(1)}٪ أو أكثر، عائد الثلاث جلسات ` +
        `${d3.meanPct.toFixed(2)}٪ مقابل ${d3.baselinePct.toFixed(2)}٪ معتادًا — ` +
        `أسوأ بـ ${Math.abs(d3.excessPct).toFixed(2)}٪ (${d3.sample} حدثًا).`,
      action: 'لا تمسك السكين الهابطة: انتظر توقّف الهبوط وتكوّن قاع قبل الشراء.',
    });
  }

  /* موضع الإغلاق */
  const clv = f.closeLocation;
  if (clv.mean != null) {
    if (clv.mean <= 0.42) {
      out.push({
        id: 'sells-late',
        weight: 'medium',
        title: 'يبيع في آخر الجلسة',
        detail:
          `يُغلق في المتوسط عند ${Math.round(clv.mean * 100)}٪ من مدى الجلسة فقط، ` +
          `و${Math.round(clv.upperWickShare * 100)}٪ من جلساته تُغلق في الثلث الأدنى من مداها — ` +
          'يصعد داخل الجلسة ثم يُبيع قبل إغلاقها.',
        action: 'لا تشترِ في وسط الجلسة عند القمة؛ أوامر الشراء قرب الإغلاق أفضل سعرًا.',
      });
    } else if (clv.mean >= 0.58) {
      out.push({
        id: 'closes-strong',
        weight: 'medium',
        title: 'يُغلق قرب قمته',
        detail:
          `يُغلق في المتوسط عند ${Math.round(clv.mean * 100)}٪ من مدى الجلسة، ` +
          `و${Math.round(clv.lowerWickShare * 100)}٪ من جلساته تُغلق في الثلث الأعلى — ` +
          'المشترون يمسكونه حتى الإغلاق.',
        action: 'ضعفُه داخل الجلسة يُشترى عادةً قبل الإغلاق.',
      });
    }
  }

  /* الاستمرارية */
  if (f.persistence != null) {
    if (f.persistence <= -0.08) {
      out.push({
        id: 'mean-revert',
        weight: 'medium',
        title: 'يرجع إلى متوسطه',
        detail:
          `ارتباط عائد الجلسة بعائد التي قبلها ${f.persistence.toFixed(2)} — سالب، ` +
          'أي أن الجلسة تعكس ما قبلها أكثر مما تُكمله.',
        action: 'اشترِ الضعف وبِع القوة؛ متابعة الاتجاه داخليًا لا تعمل معه.',
      });
    } else if (f.persistence >= 0.08) {
      out.push({
        id: 'momentum',
        weight: 'medium',
        title: 'يحمل زخمه',
        detail:
          `ارتباط عائد الجلسة بعائد التي قبلها ${f.persistence.toFixed(2)} — موجب، ` +
          'أي أن الحركة تميل إلى الاستمرار جلسةً بعد جلسة.',
        action: 'الاتجاه فيه يُتبع لا يُعاكس، والدخول على الكسر مقبول.',
      });
    }
  }

  /* التماثل */
  const a = f.asymmetry;
  if (a.avgUpPct != null && a.avgDownPct != null) {
    const ratio = a.avgUpPct / Math.abs(a.avgDownPct);
    if (ratio >= 1.25) {
      out.push({
        id: 'up-bigger',
        weight: 'low',
        title: 'صعوده أكبر من هبوطه',
        detail:
          `متوسط الجلسة الصاعدة +${a.avgUpPct.toFixed(2)}٪ ومتوسط الهابطة ` +
          `${a.avgDownPct.toFixed(2)}٪، والصاعدة ${Math.round(a.upShare * 100)}٪ من الجلسات.`,
        action: 'يتحمّل انتظارًا أطول للهدف: حركته الصاعدة تأتي دفعات كبيرة.',
      });
    } else if (ratio <= 0.8) {
      out.push({
        id: 'down-bigger',
        weight: 'low',
        title: 'هبوطه أعنف من صعوده',
        detail:
          `متوسط الجلسة الهابطة ${a.avgDownPct.toFixed(2)}٪ ومتوسط الصاعدة ` +
          `+${a.avgUpPct.toFixed(2)}٪ — ينزل أسرع مما يصعد.`,
        action: 'صغّر حجم المركز واحترم الوقف: خروجه مكلف إن تأخّرت.',
      });
    }
  }

  /* الحجم العالي */
  const h3 = f.heavyVolume?.[3];
  const hv = verdictOf(h3);
  if (hv === 'positive') {
    out.push({
      id: 'heavy-accumulation',
      weight: 'medium',
      title: 'الحجم العالي فيه شراء',
      detail:
        `بعد جلسات العشير الأعلى حجمًا، عائد الثلاث جلسات ${h3.meanPct.toFixed(2)}٪ ` +
        `مقابل ${h3.baselinePct.toFixed(2)}٪ معتادًا (${h3.sample} حدثًا).`,
      action: 'الحجم المرتفع تزكية للدخول لا سبب للحذر.',
    });
  } else if (hv === 'negative') {
    out.push({
      id: 'heavy-distribution',
      weight: 'medium',
      title: 'الحجم العالي فيه توزيع',
      detail:
        `بعد جلسات العشير الأعلى حجمًا، عائد الثلاث جلسات ${h3.meanPct.toFixed(2)}٪ ` +
        `مقابل ${h3.baselinePct.toFixed(2)}٪ معتادًا — أسوأ بـ ${Math.abs(h3.excessPct).toFixed(2)}٪ ` +
        `(${h3.sample} حدثًا).`,
      action: 'ارتفاع الحجم فيه علامة بيع كبار لا دخولهم: لا تطارده عند الحجم.',
    });
  }

  /* صمود الاتجاه */
  const du = f.durability;
  if (du.medianRun != null && du.runs >= 5) {
    if (du.medianRun >= 12) {
      out.push({
        id: 'durable-trend',
        weight: 'medium',
        title: 'اتجاهاته تدوم',
        detail:
          `يبقى فوق متوسط الخمسين ${Math.round(du.aboveShare * 100)}٪ من الوقت، ` +
          `ووسيط الفترة المتصلة فوقه ${du.medianRun} جلسة (أطولها ${du.longestRun}).`,
        action: 'يصلح للإمساك: لا تخرج عند أول تعثّر ما دام فوق متوسطه.',
      });
    } else if (du.medianRun <= 5) {
      out.push({
        id: 'choppy',
        weight: 'medium',
        title: 'اتجاهاته متقطّعة',
        detail:
          `وسيط الفترة المتصلة فوق متوسط الخمسين ${du.medianRun} جلسة فقط ` +
          `(${du.runs} فترة) — يعلو متوسطه ثم يهبط تحته سريعًا.`,
        action: 'صفقاته قصيرة: خُذ الربح عند الهدف الأول ولا تنتظر امتدادًا.',
      });
    }
  }

  return out;
}

/** تصنيف الطبع العام من المحورين الأهمّ */
function classify(f) {
  const s = verdictOf(f.spike.after[3]);
  const d = verdictOf(f.dip.after[3]);
  const p = f.persistence ?? 0;

  if (s === 'negative' && d === 'positive') {
    return {
      id: 'mean-revert',
      label: 'سهم ارتدادي',
      note: 'يردّ طفراته ويُشترى هبوطه — الربح فيه من الشراء في الضعف لا في القوة.',
    };
  }
  if (s === 'positive' && d === 'negative') {
    return {
      id: 'momentum',
      label: 'سهم زخم',
      note: 'يُكمل طفراته ويستمر هبوطه — الربح فيه من اتباع الاتجاه لا معاكسته.',
    };
  }
  if (s === 'negative') {
    return {
      id: 'spike-faller',
      label: 'سهم يردّ طفراته',
      note: 'الجلسة القوية فيه ليست بداية موجة بل ذروتها في الغالب.',
    };
  }
  if (d === 'positive') {
    return {
      id: 'dip-buyable',
      label: 'سهم يُشترى هبوطه',
      note: 'الهبوط الحادّ فيه يُعقبه تحسّن أفضل من المعتاد.',
    };
  }
  // دلالة في اتجاه واحد فقط تكفي للتصنيف: الطفرة التي تُكمل، أو الهبوط
  // الذي يستمر، كلتاهما تقول إن الحركة في هذا السهم تجرّ مثلها.
  if (s === 'positive') {
    return {
      id: 'momentum',
      label: 'سهم زخم',
      note: 'طفراته تُكمل أكثر من المعتاد — الدخول مع القوة لا ضدها.',
    };
  }
  if (d === 'negative') {
    return {
      id: 'momentum',
      label: 'سهم زخم',
      note: 'هبوطه يستمر أكثر من المعتاد — لا تشترِ الضعف فيه قبل تكوّن قاع.',
    };
  }
  if (p >= 0.08) {
    return { id: 'momentum-weak', label: 'سهم يميل إلى الزخم', note: 'حركته تستمر جلسةً بعد جلسة بلا إشارة حدثية واضحة.' };
  }
  if (p <= -0.08) {
    return { id: 'revert-weak', label: 'سهم يميل إلى الارتداد', note: 'جلساته تعكس بعضها، بلا إشارة حدثية واضحة.' };
  }
  return {
    id: 'random',
    label: 'بلا نمط واضح',
    note: 'لا الطفرة ولا الهبوط ولا تتابع الجلسات يحمل دلالة تُعتدّ بها — تعامل معه بالمستويات وحدها.',
  };
}

/** خلاصة عملية للشراء فقط */
function buildPlaybook(f) {
  const lines = [];
  const risk = f.risk;

  if (risk.medianAdversePct != null) {
    lines.push(
      `حجم الوقف الواقعي: السعر ينزل عن إغلاق أي جلسة بوسيط ` +
        `${risk.medianAdversePct.toFixed(1)}٪ خلال ${risk.horizon} جلسات — ` +
        `وقفٌ أضيق من ذلك يُضرب في نصف الحالات بلا خطأ في الفكرة.`
    );
  }
  if (risk.medianFavorablePct != null && risk.medianAdversePct) {
    const edge = risk.medianFavorablePct / risk.medianAdversePct;
    lines.push(
      `وسيط أقصى ارتفاع في ${risk.horizon} جلسات ${risk.medianFavorablePct.toFixed(1)}٪ ` +
        `مقابل ${risk.medianAdversePct.toFixed(1)}٪ هبوطًا — ` +
        (edge >= 1.15
          ? 'الحركة لصالح المشتري.'
          : edge <= 0.87
            ? 'الحركة ضد المشتري على المدى القصير، فالصفقة تحتاج أفقًا أطول.'
            : 'الحركة متوازنة الاتجاهين.')
    );
  }

  const high = f.traits.filter((t) => t.weight === 'high');
  (high.length ? high : f.traits).slice(0, 2).forEach((t) => lines.push(t.action));

  if (!f.traits.length) {
    lines.push('لا صفة متكرّرة ذات دلالة في هذا السهم: اعتمد على المستويات ونقاط الالتقاء وحدها.');
  }
  return lines;
}
