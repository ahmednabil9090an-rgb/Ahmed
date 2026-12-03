/*
 * البيانات المالية لسهم مصري — قوائم سنوية ونسب، من صفحات TradingView (FactSet)
 *
 * لماذا هنا لا في التطبيق؟
 * -----------------------
 * المزوّد الأساسي لا يملك بيانات أساسية للبورصة المصرية إطلاقًا. أما
 * صفحات TradingView فعندها قوائم الدخل والميزانية والتدفقات لكثير من
 * الأسهم. ولا نداء مباشرًا يرجعها (الماسح يُرجع أعمدة فارغة لمعظمها)، فتُقرأ
 * الصفحات بمتصفّح — وهذا لا يعمل داخل التطبيق، فهو أداة تقارير فقط.
 *
 * حدود يجب أن تُقال:
 *   • مصدر غير مرخّص لإعادة النشر؛ للاستخدام الشخصي فقط.
 *   • التغطية ناقصة: قد تغيب سنوات (OFH فيه 2021 و2023 و2025 بلا 2022
 *     و2024)، وقد تغيب الأرباع كلها. فنسبة «النمو» التي يعرضها المصدر هي
 *     نسبة إلى العمود السابق الظاهر لا إلى السنة السابقة.
 *   • لا أتحقّق من القوائم مقابل إفصاحات الشركة. أتحقّق فقط من اتساقها
 *     مع أسعار مستقلة (crossCheck): مضاعف الدفترية × القيمة الدفترية
 *     يجب أن يساوي سعر نهاية السنة من مصدر الأسعار.
 */

/** «26.84 M» ← 26840000 ، «−52.78%» ← -52.78 ، «—» ← null */
export function parseValue(raw) {
  if (raw == null) return null;
  let s = String(raw)
    .replace(/[‪-‮⁦-⁩‎‏]/g, '')
    .replace(/−/g, '-')
    .replace(/,/g, '')
    .trim();
  if (!s || s === '—' || s === '-') return null;
  const m = s.match(/^([+-]?\d*\.?\d+)\s*([KMBT])?\s*(%)?$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[(m[2] || '').toUpperCase()] || 1;
  return parseFloat(m[1]) * mult;
}

const PERIOD = /^[A-Z][a-z]{2} \d{4}$|^TTM$|^Current$/;

/** يقرأ جدول القوائم في الصفحة المفتوحة: رؤوس الفترات وصفوفها */
async function scrapeTable(page) {
  return page.evaluate(() => {
    const norm = (s) => s.replace(/[‪-‮⁦-⁩‎‏]/g, '').replace(/\s+/g, ' ').trim();
    const heads = [...document.querySelectorAll('[class*="header"] [class*="value"], [class*="Header"] [class*="value"]')]
      .map((e) => norm(e.textContent))
      .filter(Boolean);
    const rows = {};
    for (const row of document.querySelectorAll('[data-name]')) {
      const box = row.querySelector('[class*="values"]');
      if (!box) continue;
      // الخلية: القيمة في السطر الأول، ونسبة النمو (إن وُجدت) في الثاني
      const cells = [...box.children].map((c) => norm((c.innerText || '').split('\n')[0] || ''));
      rows[row.getAttribute('data-name')] = cells;
    }
    return { heads, rows };
  });
}

function cleanTable(t) {
  const periods = t.heads.filter((h) => PERIOD.test(h));
  const rows = {};
  for (const [label, cells] of Object.entries(t.rows)) rows[label] = cells.map(parseValue);
  return { periods, rows };
}

/* ينتظر ظهور الصفوف نفسها لا زمنًا ثابتًا: القراءة الجماعية لمئة وثمانية
 * وعشرين سهمًا تتضاعف كلفتها بكل ثانية ثابتة تُنتظر بلا حاجة. */
async function settleRows(page) {
  await page.waitForSelector('[data-name]', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
}

async function scrapePage(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await settleRows(page);
  return cleanTable(await scrapeTable(page));
}

/** مفاتيح الصفحة الرئيسية: القيمة السوقية والعائد وغيرها */
async function scrapeKeyStats(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => document.body.innerText.includes('Market capitalization'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
  const text = await page.evaluate(() =>
    document.body.innerText.replace(/[‪-‮⁦-⁩‎‏]/g, '').replace(/[ \t]+/g, ' ')
  );
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const after = (label) => {
    const i = lines.findIndex((l) => l === label || l.startsWith(label));
    return i >= 0 ? lines[i + 1] : null;
  };
  return {
    marketCap: parseValue((after('Market capitalization') || '').replace(/\s*EGP.*/, '')),
    dividendYield: parseValue(after('Dividend yield (indicated)')),
    peTtm: parseValue(after('Price to earnings Ratio (TTM)')),
    epsTtm: parseValue(after('Basic EPS (TTM)')),
    neverPaidDividends: /has never paid dividends/i.test(text),
    noDividends: /No dividends/i.test(text),
  };
}

/** قراءة سهم واحد بمتصفّح موجود (يُغلَق سياقه فقط) */
export async function fetchFinancialsWith(browser, symbol) {
  if (!/\.CA$/i.test(symbol)) return { ok: false, reason: 'ليست ورقة مصرية — لا قوائم مالية لها في هذا المصدر' };
  const bare = symbol.replace(/\.CA$/i, '').toUpperCase();
  const base = `https://www.tradingview.com/symbols/EGX-${bare}`;
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
    locale: 'en-US',
  });
  try {
    const page = await ctx.newPage();
    const keyStats = await scrapeKeyStats(page, `${base}/financials-overview/`);
    const stats = await scrapePage(page, `${base}/financials-statistics-and-ratios/`);
    const income = await scrapePage(page, `${base}/financials-income-statement/`);
    const balance = await scrapePage(page, `${base}/financials-balance-sheet/`);
    const cashflow = await scrapePage(page, `${base}/financials-cash-flow/`);
    const hasAny = Object.values(income.rows).some((r) => r.some((v) => v != null));
    if (!hasAny) return { ok: false, reason: 'المصدر لا يملك قوائم مالية لهذا السهم' };
    return { ok: true, source: 'TradingView (FactSet)', fetchedAt: new Date().toISOString(), keyStats, stats, income, balance, cashflow };
  } catch (e) {
    return { ok: false, reason: 'تعذّرت قراءة الصفحات المالية: ' + String(e.message).slice(0, 80) };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** يقرأ كل ما يلزم لسهم مصري. يُرجع { ok:false, reason } لا استثناءً */
export async function fetchFinancials(symbol, chromium) {
  const browser = await chromium.launch();
  try {
    return await fetchFinancialsWith(browser, symbol);
  } finally {
    await browser.close();
  }
}

/**
 * قراءة جماعية بمتصفّح واحد وعدد محدود من العمّال المتوازيين.
 * العدد المحدود مقصود: الإغراق بطلبات متزامنة يستدعي حجب المصدر، وهو
 * ما لا يُعالَج بإعادة المحاولة.
 */
export async function fetchFinancialsMany(symbols, chromium, { concurrency = 4, onDone } = {}) {
  const browser = await chromium.launch();
  const out = {};
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= symbols.length) return;
      const sym = symbols[i];
      out[sym] = await fetchFinancialsWith(browser, sym);
      onDone?.(sym, out[sym], i + 1, symbols.length);
    }
  }
  try {
    await Promise.all(Array.from({ length: concurrency }, worker));
  } finally {
    await browser.close();
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* الاشتقاق — دوال خالصة تُختبر                                         */
/* ------------------------------------------------------------------ */

const pick = (table, ...labels) => {
  for (const l of labels) if (table?.rows?.[l]) return table.rows[l];
  return null;
};

/**
 * يحوّل ما قُرئ إلى كائن للتقرير.
 * @param raw   ناتج fetchFinancials
 * @param price السعر الحالي
 */
export function deriveFinancials(raw, price) {
  if (!raw?.ok) return raw;
  const { income, balance, cashflow, stats, keyStats } = raw;

  // الفترات السنوية فقط (بلا TTM ولا Current)
  const periods = (income.periods.length ? income.periods : stats.periods).filter((p) => /^[A-Z][a-z]{2} \d{4}$/.test(p));
  const n = periods.length;
  const take = (row) => (row ? row.slice(0, n) : new Array(n).fill(null));

  const ni = take(pick(income, 'Net income'));
  const shares = take(pick(income, 'Average basic shares outstanding'));
  const eq = take(pick(balance, 'Total equity'));
  const series = {
    revenue: take(pick(income, 'Total revenue')),
    operatingIncome: take(pick(income, 'Operating income')),
    pretax: take(pick(income, 'Pretax income')),
    equityIncome: take(pick(income, 'Equity in earnings')),
    netIncome: ni,
    eps: take(pick(income, 'Basic earnings per share (basic EPS)')),
    shares,
    assets: take(pick(balance, 'Total assets')),
    liabilities: take(pick(balance, 'Total liabilities')),
    equity: eq,
    netDebt: take(pick(balance, 'Net debt')),
    cfo: take(pick(cashflow, 'Cash flow from operating activities')),
    cfi: take(pick(cashflow, 'Cash flow from investing activities')),
    cff: take(pick(cashflow, 'Cash flow from financing activities')),
    fcf: take(pick(cashflow, 'Free cash flow')),
    pe: take(pick(stats, 'Price to earnings ratio')),
    pb: take(pick(stats, 'Price to book ratio')),
    bvps: take(pick(stats, 'Book value per share')),
    cashPerShare: take(pick(stats, 'Cash per share')),
  };

  // آخر سنة فيها صافي دخل
  let li = -1;
  for (let i = n - 1; i >= 0; i--) if (ni[i] != null) { li = i; break; }
  if (li < 0) return { ok: false, reason: 'لا صافي دخل في أي فترة' };

  const at = (arr) => arr[li];
  const sh = at(shares) ?? raw.stats.rows['Total common shares outstanding']?.[li] ?? null;
  const latest = {
    period: periods[li],
    netIncome: at(ni),
    shares: sh,
    eps: sh ? at(ni) / sh : null, // الربحية الفعلية بلا تقريب المصدر (يعرض 0.01 لما قيمته 0.0058)
    equity: at(eq),
    /* القيمة الدفترية للسهم من المصدر نفسه: هي على حقوق المساهمين فقط. حسابها من
     * «إجمالي حقوق الملكية» يُدخل حقوق الأقلية فيها فتتضخّم عند الشركات القابضة
     * (TMGH مثلًا: الضعف تقريبًا) ويتضخّم معها مضاعف الدفترية المحسوب. */
    bvps: at(series.bvps) > 0 ? at(series.bvps) : sh && at(eq) != null ? at(eq) / sh : null,
    bvSource: at(series.bvps) > 0 ? 'reported' : 'total',
    netDebt: at(series.netDebt),
    revenue: at(series.revenue),
    operatingIncome: at(series.operatingIncome),
    equityIncome: at(series.equityIncome),
    cfo: at(series.cfo),
    cfi: at(series.cfi),
    fcf: at(series.fcf),
    assets: at(series.assets),
    liabilities: at(series.liabilities),
  };

  /* التقييم عند السعر الحالي */
  const valuation = { price };
  if (price && sh) {
    valuation.marketCap = price * sh;
    valuation.pe = latest.eps > 0 ? price / latest.eps : null;
    valuation.earningsYield = latest.eps > 0 ? (latest.eps / price) * 100 : null;
    valuation.pb = latest.bvps > 0 ? price / latest.bvps : null;
    valuation.bookPremiumPct = latest.bvps > 0 ? (price / latest.bvps - 1) * 100 : null;
    if (latest.netDebt != null) {
      valuation.netCash = -latest.netDebt;
      valuation.netCashPerShare = -latest.netDebt / sh;
      valuation.netCashShare = ((-latest.netDebt) / valuation.marketCap) * 100;
      valuation.ev = valuation.marketCap + latest.netDebt;
    }
    // رقم جراهام: √(22.5 × ربحية × دفترية) — يصلح للربحية المعتبرة فقط
    if (latest.eps > 0 && latest.bvps > 0) valuation.graham = Math.sqrt(22.5 * latest.eps * latest.bvps);
  }

  /* ما يلفت: كل ملاحظة مشروطة بدليلها في الأرقام */
  const notes = [];
  if (latest.bvSource === 'reported' && sh && latest.equity > 0) {
    const minorityPct = (1 - (latest.bvps * sh) / latest.equity) * 100;
    latest.minorityPct = minorityPct;
    if (minorityPct > 10) {
      notes.push({
        tone: '',
        text: `حقوق الأقلية والبنود غير المنسوبة للمساهمين نحو ${minorityPct.toFixed(0)}٪ من إجمالي حقوق الملكية؛ لذلك القيمة الدفترية للسهم ${latest.bvps.toFixed(2)} محسوبة على حصة المساهمين فقط لا على الإجمالي.`,
      });
    }
  } else if (latest.bvSource === 'total') {
    notes.push({ tone: 'warn', text: 'المصدر لا يوفّر القيمة الدفترية للسهم، فحُسبت من إجمالي حقوق الملكية وقد تشمل حقوق الأقلية فتبدو أعلى من حقيقتها.' });
  }
  const M = (v) => (v == null ? '—' : (Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(2) + ' مليار' : (v / 1e6).toFixed(1) + ' مليون'));
  if (latest.operatingIncome != null && latest.operatingIncome < 0 && latest.netIncome > 0) {
    notes.push({
      tone: 'warn',
      text: `الربح لا يأتي من التشغيل: الدخل التشغيلي خسارة ${M(Math.abs(latest.operatingIncome))}، وصافي الربح ${M(latest.netIncome)} موجب` +
        (latest.equityIncome > 0 ? ` بفضل حصة في أرباح شركات شقيقة (${M(latest.equityIncome)}).` : '.'),
    });
  }
  if (latest.cfo != null && latest.netIncome > 0 && Math.abs(latest.cfo) < 0.25 * latest.netIncome) {
    notes.push({
      tone: 'warn',
      text: `الربح غير مسنود بنقد تشغيلي: التدفق التشغيلي ${M(latest.cfo)} مقابل صافي ربح ${M(latest.netIncome)}.`,
    });
  }
  if (valuation.netCash > 0) {
    notes.push({
      tone: 'good',
      text: `سيولة صافية (نقد بعد الديون) ${M(valuation.netCash)} = ${valuation.netCashPerShare.toFixed(3)} للسهم، أي ${valuation.netCashShare.toFixed(0)}٪ من القيمة السوقية.`,
    });
  }
  if (valuation.pe != null && valuation.pe > 50) {
    notes.push({
      tone: 'warn',
      text: `معامل الربحية ${valuation.pe.toFixed(0)}× مرتفع جدًا: العائد على السعر ${valuation.earningsYield.toFixed(2)}٪ فقط. الأرباح ضئيلة نسبةً للسعر فلا تُبنى عليها قيمة؛ الأنسب الأساس الدفتري.`,
    });
  }
  // فجوات السنوات
  const years = periods.map((p) => +p.slice(-4));
  const gaps = [];
  for (let i = 1; i < years.length; i++) for (let y = years[i - 1] + 1; y < years[i]; y++) gaps.push(y);
  if (gaps.length) {
    notes.push({ tone: 'info', text: `بيانات سنوات ${gaps.join(' و')} غير متاحة في المصدر، فنسب «النمو» بين الأعمدة هي تغيّر على أكثر من سنة.` });
  }
  /* العمر من شهر الفترة نفسه لا من 31 ديسمبر: بعض الشركات سنتها المالية تنتهي في يونيو أو غيره */
  const lastYear = years[li];
  const lastMon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(periods[li]?.slice(0, 3));
  const fyEnd = lastYear && lastMon >= 0 ? Date.UTC(lastYear, lastMon + 1, 0) : null;
  const ageMonths = fyEnd ? Math.round((Date.now() - fyEnd) / (30.44 * 86400e3)) : null;
  if (ageMonths != null && ageMonths > 6) {
    notes.push({ tone: 'info', text: `أحدث قوائم سنوية متاحة هي ${periods[li]}؛ لا قوائم أحدث منها في المصدر، فالأرقام عمرها نحو ${ageMonths} شهرًا.` });
  }

  return {
    ok: true,
    source: raw.source,
    fetchedAt: raw.fetchedAt,
    periods,
    lastIndex: li,
    series,
    latest,
    valuation,
    notes,
    neverPaidDividends: !!keyStats?.neverPaidDividends,
    dividendYield: keyStats?.dividendYield ?? null,
    sourceMarketCap: keyStats?.marketCap ?? null,
  };
}

/**
 * اتساق النسب مع أسعار مستقلة.
 * مضاعف الدفترية × القيمة الدفترية للسهم = سعر نهاية السنة. فإن طابق ما في
 * مصدر الأسعار فالقيمتان (المالية والسعرية) من عالم واحد سليم؛ وإلا فأحدهما
 * معطوب أو مبني على عدد أسهم مختلف.
 * @param closeAt  دالة: تاريخ yyyy-mm-dd ← آخر إغلاق حتى ذلك اليوم
 */
export function crossCheck(fin, closeAt) {
  if (!fin?.ok) return [];
  const out = [];
  fin.periods.forEach((p, i) => {
    const pb = fin.series.pb[i];
    const bvps = fin.series.bvps[i];
    if (!(pb > 0) || !(bvps > 0)) return;
    const implied = pb * bvps;
    const [mon, year] = p.split(' ');
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(mon);
    const lastDay = new Date(Date.UTC(+year, month + 1, 0)).toISOString().slice(0, 10);
    const actual = closeAt(lastDay);
    if (!(actual > 0)) return;
    out.push({ period: p, implied, actual, diffPct: (implied / actual - 1) * 100 });
  });
  return out;
}
