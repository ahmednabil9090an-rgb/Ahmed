/*
 * تقرير تدفّق الأموال
 *
 * ما لا تفعله هذه الوحدة
 * ----------------------
 * لا تقول مَن اشترى. تقسيم التداول إلى مؤسسات وأفراد ومصريين وعرب
 * وأجانب تنشره البورصة المصرية في نشرتها اليومية، ولا يمكن استنتاجه من
 * الشموع: الشمعة تحمل سعرًا وحجمًا، لا هويّة متعامل. وموقع البورصة
 * متعذّر الوصول من هنا، فتُدخَل أرقامه يدويًا (انظر officialFlow أدناه).
 *
 * ما تفعله
 * --------
 * تقيس **طبع** التدفّق لا هويّته: هل المال يدخل الورقة أم يخرج منها،
 * وهل الدخول على القوة أم على الضعف، وماذا تفعل الجلسات الثقيلة.
 * وهذه أسئلة تُجاب من السعر والحجم وحدهما إجابةً مشروعة.
 *
 * ثلاثة قيود تحكم الحساب:
 *   • لا يُستخدم سعر الافتتاح: مصطنع في بيانات البورصة المصرية.
 *   • موضع الإغلاق داخل المدى هو الأساس، لا اتجاه الشمعة.
 *   • كل حكم يحمل حجم عيّنته، وما قلّت عيّنته يُقال إنه غير كافٍ.
 */

const MIN_BARS = 60;

function mean(a) {
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
}

/** موضع الإغلاق داخل مدى الجلسة: 1 عند القمة، 0 عند القاع، 0.5 في المنتصف */
function clv(b) {
  const r = b.high - b.low;
  if (!(r > 0)) return 0.5;
  return (b.close - b.low) / r;
}

/**
 * خطّ التراكم والتوزيع.
 * كل جلسة تُضيف حجمها مرجّحًا بموضع الإغلاق: الإغلاق عند القمة يُضيف
 * الحجم كلّه، وعند القاع يطرحه، وفي المنتصف لا يُضيف شيئًا.
 */
export function adLine(bars) {
  const out = [];
  let acc = 0;
  for (const b of bars) {
    acc += (clv(b) * 2 - 1) * (b.volume || 0);
    out.push(acc);
  }
  return out;
}

/** تحليل تدفّق الأموال على ورقة واحدة */
export function analyzeMoneyFlow(bars, { period = 20 } = {}) {
  if (!bars || bars.length < MIN_BARS) {
    return { ok: false, reason: `يحتاج ${MIN_BARS} جلسة على الأقل، والمتاح ${bars?.length || 0}` };
  }
  const vols = bars.map((b) => b.volume || 0);
  if (!vols.some((v) => v > 0)) {
    return { ok: false, reason: 'لا أحجام في هذه الأداة، فلا يُقاس تدفّق' };
  }

  const n = bars.length;
  const recent = bars.slice(-period);
  const prior = bars.slice(-2 * period, -period);

  /* ---------------------------------------------------------------- */
  /* 1) تدفّق المدّة: قيمة التداول على الصعود مقابل الهبوط              */
  /* ---------------------------------------------------------------- */

  /* القسمة بإغلاق اليوم مقارنًا بإغلاق أمس لا بالافتتاح. والوزن قيمة
   * التداول لا عدد الأسهم: مليون سهم بجنيه ليست كمليون سهم بمئة. */
  let inflow = 0;
  let outflow = 0;
  for (let i = n - period; i < n; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!prev) continue;
    const value = (b.volume || 0) * b.close;
    if (b.close > prev.close) inflow += value;
    else if (b.close < prev.close) outflow += value;
  }
  const total = inflow + outflow;
  const inflowShare = total ? (inflow / total) * 100 : 50;
  const netValue = inflow - outflow;

  /* ---------------------------------------------------------------- */
  /* 2) التراكم أم التوزيع: اتجاه خطّ A/D                               */
  /* ---------------------------------------------------------------- */

  const ad = adLine(bars);
  const adNow = ad[n - 1];
  const adThen = ad[n - 1 - period];
  const adSpan = Math.max(...ad.slice(-period * 3)) - Math.min(...ad.slice(-period * 3));
  // التغيّر منسوبًا إلى مدى الخطّ نفسه، فيُقارن بين الأوراق المختلفة
  const adChange = adSpan ? ((adNow - adThen) / adSpan) * 100 : 0;

  /* ---------------------------------------------------------------- */
  /* 3) التباعد: السعر يقول شيئًا والتدفّق يقول غيره                    */
  /* ---------------------------------------------------------------- */

  const priceChange = ((bars[n - 1].close - bars[n - 1 - period].close) / bars[n - 1 - period].close) * 100;
  let divergence = null;
  if (priceChange > 2 && adChange < -8) {
    divergence = {
      kind: 'bearish',
      label: 'تباعد سلبي',
      text:
        `السعر صعد ${priceChange.toFixed(1)}٪ في ${period} جلسة بينما تراجع خطّ التراكم — ` +
        'أي أن الإغلاقات تميل إلى قيعان الجلسات.',
    };
  } else if (priceChange < -2 && adChange > 8) {
    divergence = {
      kind: 'bullish',
      label: 'تباعد إيجابي',
      text:
        `السعر هبط ${Math.abs(priceChange).toFixed(1)}٪ في ${period} جلسة بينما ارتفع خطّ التراكم — ` +
        'أي أن الإغلاقات تميل إلى قمم الجلسات.',
    };
  }

  /* ---------------------------------------------------------------- */
  /* 4) الجلسات الثقيلة: آثار الأقدام الكبيرة                          */
  /* ---------------------------------------------------------------- */

  /* الحجم مقيسًا على متوسط الخمسين السابقة لا على متوسط السلسلة كلها:
   * أحجام السوق تنمو بالسنين، فمقارنة اليوم بسنة مضت تُخطئ. */
  const heavy = [];
  for (let i = 50; i < n; i++) {
    const avg = mean(vols.slice(i - 50, i));
    if (!avg) continue;
    const x = vols[i] / avg;
    if (x >= 2) {
      const b = bars[i];
      const prev = bars[i - 1];
      heavy.push({
        time: b.time,
        times: +x.toFixed(1),
        clv: +clv(b).toFixed(2),
        pct: prev ? ((b.close - prev.close) / prev.close) * 100 : 0,
        value: (b.volume || 0) * b.close,
        close: b.close,
      });
    }
  }
  const heavyRecent = heavy.filter((h) => h.time >= bars[Math.max(0, n - period)].time);

  // الجلسة الثقيلة التي تُغلق عند القمة امتصّت عرضًا، والتي تُغلق عند القاع وزّعت
  const heavyUp = heavyRecent.filter((h) => h.clv >= 0.6).length;
  const heavyDown = heavyRecent.filter((h) => h.clv <= 0.4).length;

  /* ---------------------------------------------------------------- */
  /* 5) تركّز التداول: هل الحركة على أحجام قليلة أم واسعة؟              */
  /* ---------------------------------------------------------------- */

  const recentValues = recent.map((b) => (b.volume || 0) * b.close).sort((a, b) => b - a);
  const recentTotal = recentValues.reduce((s, x) => s + x, 0);
  const top3Share = recentTotal
    ? (recentValues.slice(0, 3).reduce((s, x) => s + x, 0) / recentTotal) * 100
    : 0;

  const avgRecent = mean(recent.map((b) => (b.volume || 0) * b.close));
  const avgPrior = mean(prior.map((b) => (b.volume || 0) * b.close));
  const activityChange = avgPrior ? ((avgRecent - avgPrior) / avgPrior) * 100 : 0;

  /* ---------------------------------------------------------------- */
  /* الحكم                                                             */
  /* ---------------------------------------------------------------- */

  /* وصف لا إشارة: لا تجميع ولا تصريف هنا. جُرّبت هذه القراءات منذ 2017 فلم يسبق السهم السوق بعدها ولم يتأخر
   * بما يُعتدّ به (tools/validate-signals.mjs، 1ب). الحكم لكاشف التجميع accum.js وحده. */
  let verdict;
  if (inflowShare >= 60 && adChange > 5) {
    verdict = { tone: 'good', label: 'الداخل أكتر', text: 'قيمة أيام الطلوع أكبر، والإغلاقات قرب القمم.' };
  } else if (inflowShare <= 40 && adChange < -5) {
    verdict = { tone: 'bad', label: 'الخارج أكتر', text: 'قيمة أيام النزول أكبر، والإغلاقات قرب القيعان.' };
  } else if (divergence) {
    verdict =
      divergence.kind === 'bearish'
        ? { tone: '', label: 'السعر طالع والتدفّق ضعيف', text: divergence.text }
        : { tone: '', label: 'السعر نازل والتدفّق متماسك', text: divergence.text };
  } else {
    verdict = { tone: '', label: 'تدفّق متوازن', text: 'لا تفوّق واضح لجانب على الآخر في هذه المدّة.' };
  }

  return {
    ok: true,
    period,
    bars: n,
    inflow,
    outflow,
    netValue,
    inflowShare,
    adChange,
    priceChange,
    divergence,
    heavy: heavyRecent.sort((a, b) => b.time - a.time).slice(0, 6),
    heavyCount: heavyRecent.length,
    heavyUp,
    heavyDown,
    top3Share,
    activityChange,
    verdict,
    // تنبيه دائم: هذه قراءة طبع لا هويّة
    caveat:
      'هذه قراءة لطبع التدفّق من السعر والحجم. تقسيم التداول إلى مؤسسات ' +
      'وأفراد ومصريين وأجانب تنشره البورصة، ولا يُستنتج من الشموع.',
  };
}

/* ------------------------------------------------------------------ */
/* الأرقام الرسمية — تُدخَل يدويًا                                     */
/* ------------------------------------------------------------------ */

/**
 * يحسب صافي التداول لكل فئة من أرقام نشرة البورصة.
 * @param rec { date, instBuy, instSell, indBuy, indSell,
 *              egyBuy, egySell, arabBuy, arabSell, forBuy, forSell }
 */
export function officialFlow(rec = {}) {
  const num = (v) => {
    if (v == null || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^\d.-]/g, ''));
    return isFinite(n) ? n : null;
  };

  const pairs = [
    ['inst', 'المؤسسات', rec.instBuy, rec.instSell],
    ['ind', 'الأفراد', rec.indBuy, rec.indSell],
    ['egy', 'المصريون', rec.egyBuy, rec.egySell],
    ['arab', 'العرب', rec.arabBuy, rec.arabSell],
    ['for', 'الأجانب', rec.forBuy, rec.forSell],
  ];

  const rows = [];
  for (const [id, label, buyRaw, sellRaw] of pairs) {
    const buy = num(buyRaw);
    const sell = num(sellRaw);
    if (buy == null && sell == null) continue;
    const net = (buy ?? 0) - (sell ?? 0);
    rows.push({
      id,
      label,
      buy,
      sell,
      net,
      side: net > 0 ? 'شراء صافٍ' : net < 0 ? 'بيع صافٍ' : 'متعادل',
      tone: net > 0 ? 'good' : net < 0 ? 'bad' : '',
    });
  }

  if (!rows.length) return { ok: false, reason: 'أدخل أرقام النشرة لعرض التقسيم الرسمي' };

  /* تحقّق داخلي: المشتري والبائع وجهان لصفقة واحدة، فمجموع صافي
   * المجموعات المتقابلة صفر. انحرافٌ كبير يعني خطأ في الإدخال. */
  const checks = [];
  const sumOf = (ids) =>
    ids.map((i) => rows.find((r) => r.id === i)).filter(Boolean).reduce((s, r) => s + r.net, 0);
  const scale = Math.max(...rows.map((r) => Math.abs(r.buy ?? 0) + Math.abs(r.sell ?? 0)), 1);

  const instInd = rows.filter((r) => r.id === 'inst' || r.id === 'ind');
  if (instInd.length === 2 && Math.abs(sumOf(['inst', 'ind'])) > scale * 0.02) {
    checks.push('صافي المؤسسات والأفراد لا يساوي صفرًا — راجع الأرقام.');
  }
  const nat = rows.filter((r) => ['egy', 'arab', 'for'].includes(r.id));
  if (nat.length === 3 && Math.abs(sumOf(['egy', 'arab', 'for'])) > scale * 0.02) {
    checks.push('صافي المصريين والعرب والأجانب لا يساوي صفرًا — راجع الأرقام.');
  }

  const biggest = [...rows].sort((a, b) => Math.abs(b.net) - Math.abs(a.net))[0];

  return {
    ok: true,
    date: rec.date || null,
    rows,
    checks,
    headline: biggest
      ? `${biggest.label}: ${biggest.side}` +
        (biggest.net ? ` بمقدار ${Math.abs(biggest.net).toLocaleString('en-US')}` : '')
      : null,
  };
}
