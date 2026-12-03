#!/usr/bin/env node
/*
 * تقرير PDF لسهم واحد
 *
 *   node tools/report.mjs COMI.CA
 *   node tools/report.mjs COMI.CA TMGH.CA --out ./reports
 *   node tools/report.mjs COMI.CA --eps 20 --bvps 95 --dps 6 --asof "Q3 2026"
 *
 * يحتاج الخادم المحلي شغّالًا (npm start). الأرقام المالية اختيارية لأن
 * المزوّد لا يملك بيانات أساسية للبورصة المصرية: بدونها يُقال ذلك في
 * التقرير صراحةً بدل أن تُخترع قيمة عادلة.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildModel, wilson } from './report-model.mjs';
import { candleChart, rsiChart, adChart, fmtP } from './report-charts.mjs';
import { fetchFinancials, deriveFinancials, crossCheck } from './report-financials.mjs';
import { readCache } from './scrape-financials.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

/* ------------------------------------------------------------------ */
/* أدوات عرض                                                           */
/* ------------------------------------------------------------------ */

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sign = (v, d = 1) => (v == null || !isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}٪`);
const tone = (v) => (v == null ? '' : v >= 0 ? 'up' : 'down');
// dir="ltr" صريح: bdi بلا اتجاه يُحدَّد تلقائيًا، والأرقام لا حرف قوي فيها فيرث RTL وتنعكس النطاقات
const B = (s) => `<bdi dir="ltr">${s}</bdi>`;
// عزل داخل نصوص SVG: LRI … PDI
const L = (s) => `\u2066${s}\u2069`;
const date = (t) => new Date(t * 1000).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dshort = (t) => new Date(t * 1000).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function money(v) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + ' مليار';
  if (a >= 1e6) return (v / 1e6).toFixed(1) + ' مليون';
  if (a >= 1e3) return (v / 1e3).toFixed(0) + ' ألف';
  return v.toFixed(0);
}

const pctDist = (p, ref) => (ref ? ((p - ref) / ref) * 100 : null);

/* ------------------------------------------------------------------ */
/* أقسام التقرير                                                       */
/* ------------------------------------------------------------------ */

function verdictBox(m) {
  const { plan, trends, mf, beh, liq, conf, last, stats, bt } = m;
  const buyable = plan.direction === 'long';
  const t60 = trends[0];
  const t250 = trends[2];

  const bullets = [];

  // الاتجاه على مدّتين
  if (t60?.ok && t250?.ok) {
    bullets.push(
      // التسمية الكاملة (واضح/ضعيف) لا الاتجاه وحده: «صاعد» بدقّة 28٪ مبالغة
      `<b>الاتجاه:</b> ${esc(t250.label)} على سنة ` +
        `(${B(sign(t250.perMonthPct))} شهريًا، دقّة الخط ${B(Math.round(t250.r2 * 100) + '٪')})، و${esc(t60.label)} على 60 جلسة ` +
        `(${B(sign(t60.perMonthPct))} شهريًا، دقّة ${B(Math.round(t60.r2 * 100) + '٪')}).`
    );
  }

  // أقرب دعم موثوق تحت السعر
  const sup = conf.supports
    .filter((z) => z.high <= last.close * 1.01 && z.reliable)
    .sort((a, b) => b.high - a.high)[0];
  if (sup) {
    bullets.push(
      `<b>أقرب دعم موثوق:</b> ${B(fmtP(sup.low) + ' – ' + fmtP(sup.high))} ` +
        `(${B(sign(pctDist(sup.high, last.close)))} من السعر) — ${sup.catCount} عوامل` +
        (sup.reaction.touches ? `، ارتدّ ${sup.reaction.bounces} من ${sup.reaction.touches} اقترابات` : '') +
        '.'
    );
  } else {
    bullets.push('<b>الدعم:</b> لا دعم موثوق قريب تحت السعر بمعايير البرنامج.');
  }

  // قرب الصفقة من السعر
  const ed = plan.entryDistance;
  const ideal0 = plan.entries?.ideal;
  if (ed && ideal0) {
    bullets.push(
      ed.inside
        ? '<b>قرب الصفقة:</b> السعر داخل منطقة الدخول المثالية الآن.'
        : `<b>قرب الصفقة:</b> منطقة الدخول المثالية ${B(fmtP(Math.min(ideal0.bottom, ideal0.top)) + ' – ' + fmtP(Math.max(ideal0.bottom, ideal0.top)))} ` +
          `${B(sign(ed.pct))} من السعر${ed.sessions != null ? ` (نحو ${Math.round(ed.sessions)} جلسة بوتيرة السهم)` : ''}.`
    );
  }

  /* الاختبار التاريخي للخطة نفسها على هذا السهم: هو أصدق من درجة الجودة،
   * فلا يُدفن في صفحة تالية بينما الملخص يقول «جيدة». */
  if (bt?.ok) {
    const t1 = bt.targets[0];
    const ex = bt.expectancyR;
    bullets.push(
      `<b>الاختبار التاريخي:</b> وصل السعر إلى منطقة الدخول في ${B(Math.round(bt.entryReach.rate * 100) + '٪')} من ${bt.setups} خطة سابقة، ` +
        (t1 ? `وبلغ الهدف الأول في ${B(Math.round(t1.rate * 100) + '٪')} من التي دخلت (${B(t1.hits + '/' + t1.sample)}) ` : '') +
        (ex != null ? `بعائد متوقّع ${B((ex >= 0 ? '+' : '−') + Math.abs(ex).toFixed(2))} وحدة مخاطرة` : '') +
        (ex != null && ex <= 0.1 ? ' — <b>لا ميزة إحصائية واضحة لهذه الخطة على هذا السهم</b>' : '') +
        (bt.enough ? '.' : ' — <b>والعيّنة صغيرة</b>.')
    );
  }

  if (m.fin?.ok) {
    const v = m.fin.valuation;
    const L2 = m.fin.latest;
    const bits = [];
    if (v.pb != null) bits.push(`مضاعف الدفترية ${B(v.pb.toFixed(2) + '×')}`);
    if (v.pe != null) bits.push(`معامل الربحية ${B(v.pe.toFixed(0) + '×')}${v.pe > 50 ? ' (غير معبّر)' : ''}`);
    if (v.netCash > 0) bits.push(`سيولة صافية ${B(v.netCashShare.toFixed(0) + '٪')} من القيمة السوقية`);
    const opLoss = L2.operatingIncome < 0 && L2.netIncome > 0 ? ' — الربح من شركات شقيقة لا من التشغيل' : '';
    bullets.push(`<b>المالي (${esc(arPeriod(L2.period))}):</b> ${bits.join('، ')}${opLoss}.`);
  }

  if (mf?.ok) bullets.push(`<b>تدفّق الأموال:</b> ${esc(mf.verdict.label)} — ${esc(mf.verdict.text)}`);
  if (beh?.ok) bullets.push(`<b>طبع السهم:</b> ${esc(beh.character.label)} — ${esc(beh.character.note)}`);
  if (liq?.ok && liq.depth) bullets.push(`<b>السيولة:</b> ${esc(liq.depth.level)} — ${esc(liq.depth.note)}`);

  return `
  <section class="verdict ${buyable ? 'buy' : 'wait'}">
    <div class="vh">
      <span class="vtag">${buyable ? 'نظرة شرائية' : 'لا شراء الآن'}</span>
      <span class="vsub">${buyable ? `جودة الفرصة ${esc(plan.grade)} (${plan.confidence}٪)` : esc(plan.standAside || '')}</span>
    </div>
    <ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>
  </section>`;
}

function kpiGrid(m) {
  const s = m.stats;
  const k = (label, value, sub, cls = '') =>
    `<div class="kpi ${cls}"><span class="l">${label}</span><b class="v">${value}</b>${sub ? `<span class="s">${sub}</span>` : ''}</div>`;
  const rs = m.rsi.now;
  const rsiRead = rs >= 70 ? 'تشبّع شرائي' : rs <= 30 ? 'تشبّع بيعي' : rs >= 55 ? 'زخم إيجابي' : rs <= 45 ? 'زخم سلبي' : 'محايد';
  const pos = s.rangePos ?? 0;
  const vm = m.vsMarket;
  return `
  <section class="kpis">
    ${k('أسبوع', B(sign(s.r5)), '', tone(s.r5))}
    ${k('شهر', B(sign(s.r21)), '', tone(s.r21))}
    ${k('3 شهور', B(sign(s.r63)), '', tone(s.r63))}
    ${k('6 شهور', B(sign(s.r126)), '', tone(s.r126))}
    ${k('سنة', B(sign(s.r252)), '', tone(s.r252))}
    ${k('عن قمة السنة', B(sign(s.fromHigh)), `القمة ${B(fmtP(s.hi52))}`, 'down')}
    ${k('عن قاع السنة', B(sign(s.fromLow)), `القاع ${B(fmtP(s.lo52))}`, 'up')}
    ${k('موضع السعر في مدى السنة', B(pos.toFixed(0) + '٪'), `<span class="meter"><i style="width:${Math.max(2, Math.min(100, pos))}%"></i></span>`)}
    ${k('الحركة اليومية المعتادة (ATR)', B(s.atrPct.toFixed(1) + '٪'), `${B(fmtP(s.atr))} ${esc(m.currency)}`)}
    ${k('التذبذب السنوي', B(s.volAnnual.toFixed(0) + '٪'), `أقصى هبوط خلال سنة ${B(sign(s.maxDd, 0))}`)}
    ${k('RSI 14', B(rs.toFixed(1)), rsiRead)}
    ${vm ? k('بيتا مقابل السوق', B(vm.beta.toFixed(2)), `ارتباط ${B(vm.corr.toFixed(2))} · ${vm.beta < 0.8 ? 'أهدأ من السوق' : vm.beta > 1.2 ? 'أعنف من السوق' : 'يتحرك مع السوق'}`) : ''}
  </section>`;
}

function chartZones(m) {
  const { plan, conf, last, A } = m;
  const zones = [];
  const lines = [];
  const cur = last.close;

  // مناطق الدعم: الأقرب تحت السعر والأقوى
  const sup = conf.supports
    .filter((z) => z.high < cur * 1.01 && z.low > cur * 0.78)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 3);
  for (const z of sup) {
    zones.push({
      low: z.low, high: z.high,
      fill: z.reliable ? 'rgba(15,157,88,.13)' : 'rgba(15,157,88,.06)',
      stroke: z.reliable ? 'rgba(15,157,88,.45)' : 'rgba(15,157,88,.2)',
      color: '#0b7a45',
      label: `دعم ${L(fmtP(z.low) + '–' + fmtP(z.high))} · ${z.catCount} عوامل · قوة ${z.strength}` +
        (z.reaction.touches ? ` · ارتدّ ${L(z.reaction.bounces + '/' + z.reaction.touches)}` : ''),
    });
  }
  // المقاومات القريبة فوق السعر
  const res = conf.resistances
    .filter((z) => z.low > cur * 0.99 && z.high < cur * 1.22)
    .sort((a, b) => a.low - b.low)
    .slice(0, 2);
  for (const z of res) {
    zones.push({
      low: z.low, high: z.high, fill: 'rgba(217,48,37,.08)', stroke: 'rgba(217,48,37,.3)', color: '#b3261e',
      label: `مقاومة ${L(fmtP(z.low) + '–' + fmtP(z.high))} · قوة ${z.strength}`,
    });
  }
  // منطقة الدخول بعد تحسّن البنية
  const ideal = plan.entries?.ideal;
  if (ideal) {
    zones.push({
      low: Math.min(ideal.bottom, ideal.top), high: Math.max(ideal.bottom, ideal.top),
      fill: 'rgba(37,99,235,.10)', stroke: 'rgba(37,99,235,.5)', color: '#1d4ed8',
      label: `منطقة الدخول المثالية ${L(fmtP(Math.min(ideal.bottom, ideal.top)) + '–' + fmtP(Math.max(ideal.bottom, ideal.top)))}`,
    });
  }
  // فجوات القيمة العادلة الصاعدة القريبة
  (A.openFVGs || [])
    .filter((f) => f.dir === 'bull' && f.top < cur * 1.01 && f.bottom > cur * 0.88)
    .slice(-2)
    .forEach((f) => zones.push({
      low: f.bottom, high: f.top, fill: 'rgba(14,165,233,.12)', stroke: null, color: '#0369a1',
      label: `فجوة قيمة عادلة ${L(fmtP(f.bottom) + '–' + fmtP(f.top))}`,
    }));

  if (plan.stop != null) lines.push({ price: plan.stop, color: '#d93025', dash: '6 4', label: `وقف ${fmtP(plan.stop)}`, width: 1.4 });
  (plan.targets || []).forEach((t, i) => lines.push({ price: t.price, color: '#0f9d58', dash: '6 4', label: `هدف ${i + 1} · ${fmtP(t.price)}`, width: 1.3 }));
  if (plan.entries?.confirmed != null) lines.push({ price: plan.entries.confirmed, color: '#2563eb', dash: '2 4', label: `دخول مؤكد ${fmtP(plan.entries.confirmed)}`, width: 1.2 });
  return { zones, lines };
}

function entryPlan(m) {
  const { plan, last, row } = m;
  const e = plan.entries || {};
  const buyable = plan.direction === 'long';
  const mid = e.ideal ? (e.ideal.bottom + e.ideal.top) / 2 : null;
  const rows = [];
  const add = (name, val, sub, rr) =>
    rows.push(`<tr><td class="n">${name}${sub ? `<span class="sub">${sub}</span>` : ''}</td><td class="v">${val}</td><td class="r">${rr ? 'ع/م ' + B(rr) : ''}</td></tr>`);

  if (e.ideal) add('منطقة الدخول المثالية', B(`${fmtP(e.ideal.bottom)} – ${fmtP(e.ideal.top)}`), esc(plan.idealSource || ''), plan.rr?.ideal);
  if (e.early != null) add('دخول مبكر', B(fmtP(e.early)), 'أول مستوى يلمسه السعر في الارتداد', plan.rr?.early);
  if (e.confirmed != null) add('دخول مؤكد (بعد الكسر)', B(fmtP(e.confirmed)), 'بعد كسر آخر مستوى بنيوي', plan.rr?.confirmed);
  if (plan.equilibrium != null) add('التوازن', B(fmtP(plan.equilibrium)), 'منتصف الساق الاندفاعية');
  if (plan.stop != null) add('وقف الخسارة', B(fmtP(plan.stop)), mid ? `يبعد ${B(sign(pctDist(plan.stop, mid)))} عن منتصف منطقة الدخول` : '');
  (plan.targets || []).forEach((t, i) =>
    add(`هدف ${i + 1}`, B(fmtP(t.price)), `${esc(t.label || '')} · ${B(sign(pctDist(t.price, last.close)))} من السعر` +
      (t.sessions != null ? ` · نحو ${Math.round(t.sessions)} جلسة بوتيرة السهم` : '')));

  let narrow = '';
  if (e.ideal && m.stats.atr) {
    const width = Math.abs(e.ideal.top - e.ideal.bottom);
    if (width < m.stats.atr * 0.25) {
      narrow = `<div class="banner warn"><b>منطقة الدخول ضيقة جدًا:</b> عرضها ${B(fmtP(width))} أقل من ربع الحركة اليومية المعتادة للسهم (${B(fmtP(m.stats.atr))}). عمليًا تُقرأ مستوىً لا نطاقًا، وأمر شراء عند سعر بعينه قد لا يُنفَّذ، فالأنسب التعامل معها كمنطقة حول المستوى.</div>`;
    }
  }
  const ed = plan.entryDistance;
  const dist = ed
    ? `<div class="note">${ed.inside ? 'السعر <b>داخل</b> منطقة الدخول الآن.' : `منطقة الدخول ${B(sign(ed.pct))} من السعر${ed.sessions != null ? ` — نحو ${Math.round(ed.sessions)} جلسة بوتيرة السهم` : ''}.`}</div>`
    : '';

  const watchBanner = buyable
    ? ''
    : `<div class="banner warn"><b>للمراقبة لا للتنفيذ.</b> ${esc(plan.standAside || '')} ` +
      `منطقة الدخول هنا تقع <b>بعد</b> أن تتحسّن البنية (شراء الارتداد بعد كسر صاعد)، وليست شراءً على الهبوط. ` +
      `الشراء على الهبوط له جدول الدعوم أدناه.</div>`;

  /* الفرصة كما يقيسها الماسح: الصفقة من المستوى الذي يقف عنده السعر الآن */
  let scanner = '';
  if (row) {
    scanner = `<div class="card"><h4>الصفقة كما يقيسها الماسح ${row.isReal ? '<span class="chip good">فرصة حقيقية</span>' : '<span class="chip">ليست حقيقية</span>'}</h4>
      <p>من ${B(row.entryLow + ' – ' + row.entryHigh)} إلى ${B(row.targetLow + ' – ' + row.targetHigh)} · وقف ${B(row.stop)} · عائد/مخاطرة ${B(row.rr?.toFixed?.(2))} · حركة ${B(sign(row.movePct))}</p>
      ${row.zone ? `<p class="sub">واقف عند مستوى قوّته ${row.zone.strength}، يجتمع عنده ${row.zone.factors} عوامل (${esc((row.zone.topFactors || []).join('، '))})، وارتدّ منه ${row.zone.bounces} من ${row.zone.touches} اقترابات.</p>` : ''}
    </div>`;
  } else {
    scanner = `<div class="card"><h4>الصفقة كما يقيسها الماسح</h4><p class="sub">لا تُحتسب فرصة شراء الآن: البنية غير صاعدة أو لا هدف واضح خلف المستوى.</p></div>`;
  }

  return `<section><h3>خطة الدخول</h3>${watchBanner}
    <table class="plan">${rows.join('')}</table>${narrow}${dist}${scanner}</section>`;
}

function probabilities(m) {
  const { bt, plan, beh } = m;
  if (!bt?.ok) {
    return `<section><h3>الاحتمالات التاريخية</h3><div class="note">${esc(bt?.reason || 'غير متاحة')}</div></section>`;
  }
  const bar = (k, n, label, sub) => {
    const [lo, hi] = wilson(k, n);
    const p = n ? k / n : 0;
    return `<div class="pb"><div class="pt"><span>${label}</span><b>${B((p * 100).toFixed(0) + '٪')} <small>${B('(' + k + '/' + n + ')')}</small></b></div>
      <div class="track"><i class="ci" style="right:${lo * 100}%;width:${(hi - lo) * 100}%"></i><i class="fill" style="width:${p * 100}%"></i></div>
      <div class="ps">المجال المعقول (95٪): ${B((lo * 100).toFixed(0) + '–' + (hi * 100).toFixed(0) + '٪')}${sub ? ' · ' + sub : ''}</div></div>`;
  };
  const reach = bt.entryReach;
  const parts = [bar(reach.count, reach.sample, 'يصل السعر إلى منطقة الدخول', reach.medianBars ? `الوسيط ${reach.medianBars} جلسة` : '')];
  bt.targets.forEach((t) => parts.push(bar(t.hits, t.sample, `يبلغ الهدف ${t.index} بعد الدخول`, t.medianBars ? `الوسيط ${t.medianBars} جلسة` : '')));
  if (bt.stopFirst) parts.push(bar(bt.stopFirst.count, bt.stopFirst.sample, 'يُضرب الوقف قبل الهدف الأول', ''));

  // وقف الخطة مقابل ضجيج السهم
  let noise = '';
  const ideal = plan.entries?.ideal;
  if (ideal && plan.stop != null && beh?.ok && beh.risk.medianAdversePct != null) {
    const mid = (ideal.bottom + ideal.top) / 2;
    const stopPct = ((mid - plan.stop) / mid) * 100;
    const adv = beh.risk.medianAdversePct;
    noise = stopPct < adv
      ? `<div class="banner warn"><b>الوقف أضيق من ضجيج السهم.</b> وقف الخطة يبعد ${B(stopPct.toFixed(1) + '٪')} عن منتصف منطقة الدخول، بينما ينزل السهم عادةً ${B(adv.toFixed(1) + '٪')} (وسيط) خلال ${beh.risk.horizon} جلسات. أي أن الوقف قد يُضرب بالتذبذب العادي قبل أن تتأكد الفكرة. إن كان الدخول من دعم فالضجيج قد يكون أقل، لكن هذا افتراض لم يُثبَت.</div>`
      : `<div class="note">الوقف يبعد ${B(stopPct.toFixed(1) + '٪')} وهو أوسع من الضجيج المعتاد للسهم (${B(adv.toFixed(1) + '٪')}).</div>`;
  }

  const ex = bt.expectancyR;
  return `<section><h3>الاحتمالات التاريخية لهذه الخطة</h3>
    <p class="sub">اختبار على تاريخ هذا السهم وحده: ${bt.setups} خطة سابقة بُنيت كلٌّ منها من بيانات ما قبل إشارتها فقط (بلا نظر للمستقبل)، تُتابَع ${bt.lookahead} جلسة. ${bt.enough ? '' : '<b>العيّنة أصغر من أن يُعتدّ بها.</b>'}</p>
    <div class="pbs">${parts.join('')}</div>
    ${ex != null ? `<div class="note">متوسط العائد المحقَّق لكل صفقة دخلت: ${B((ex >= 0 ? '+' : '−') + Math.abs(ex).toFixed(2))} وحدة مخاطرة (R). رقم تقريبي من عيّنة صغيرة، ولا يخصم العمولات.</div>` : ''}
    ${noise}</section>`;
}

function entryZonesTable(m) {
  const { conf, last, A, profile, nodes } = m;
  const cur = last.close;
  const sup = conf.supports
    .filter((z) => z.low < cur * 1.02 && z.low > cur * 0.7)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 6);

  const rows = sup.map((z) => {
    const r = z.reaction;
    const dist = pctDist(z.high, cur);
    const verdict = z.reliable ? '<span class="chip good">موثوق</span>' : r.touches >= 3 && r.rate < 0.6 ? '<span class="chip bad">ارتداده ضعيف</span>' : '<span class="chip">لم يُختبر كثيرًا</span>';
    return `<tr>
      <td>${B(fmtP(z.low) + ' – ' + fmtP(z.high))}</td>
      <td class="${dist != null && dist > 0 ? 'up' : 'down'}">${B(sign(dist))}</td>
      <td>${B(z.strength)}</td>
      <td class="f">${esc((z.factors || []).slice(0, 4).map((f) => f.label).join('، '))}</td>
      <td>${r.touches ? `${B(r.bounces + '/' + r.touches)}<small> (${B((r.rate * 100).toFixed(0) + '٪')})</small>` : '—'}</td>
      <td>${verdict}</td></tr>`;
  });

  // مستويات إضافية: فيبوناتشي وفجوات وبلوك أوامر وملف أحجام
  const extra = [];
  const imp = A.impulse;
  if (imp?.levels) {
    const names = { r382: '0.382', r5: '0.5', r618: '0.618', r705: '0.705', r79: '0.79' };
    const lv = Object.entries(imp.levels).map(([k, v]) => `فيبو ${names[k]} = ${B(fmtP(v))}`).join(' · ');
    extra.push(`<li><b>مستويات فيبوناتشي للساق الاندفاعية:</b> ${lv}</li>`);
  }
  const fvg = (A.openFVGs || []).filter((f) => f.dir === 'bull' && f.top < cur * 1.02 && f.bottom > cur * 0.85);
  if (fvg.length) extra.push(`<li><b>فجوات قيمة عادلة صاعدة غير مردومة:</b> ${fvg.map((f) => B(fmtP(f.bottom) + ' – ' + fmtP(f.top))).join(' · ')}</li>`);
  if (A.orderBlock && A.orderBlock.dir === 'bull') extra.push(`<li><b>منطقة أوامر صاعدة:</b> ${B(fmtP(A.orderBlock.bottom) + ' – ' + fmtP(A.orderBlock.top))}</li>`);
  if (profile) {
    const where = cur > profile.vah ? 'فوق منطقة القيمة' : cur < profile.val ? 'تحت منطقة القيمة' : 'داخل منطقة القيمة';
    extra.push(`<li><b>ملف الأحجام (آخر ${profile.bars} جلسة):</b> POC ${B(fmtP(profile.poc))} · منطقة القيمة ${B(fmtP(profile.val) + ' – ' + fmtP(profile.vah))} · السعر ${where}.</li>`);
    if (nodes.hvn.length) extra.push(`<li><b>عقد حجم عالٍ (تتباطأ الحركة عندها):</b> ${nodes.hvn.map((n) => B(fmtP(n.price))).join(' · ')}</li>`);
  }

  return `<section><h3>أفضل مناطق الدخول على الهبوط (الدعوم)</h3>
    <p class="sub">مناطق اجتمع عندها أكثر من عامل مستقل. «سجل الارتداد» هو عدد المرات التي ارتدّ فيها السعر منها فعلًا مقابل عدد اقترابه منها — وهو أصدق من درجة القوة وحدها.</p>
    ${rows.length ? `<table class="zones"><thead><tr><th>المنطقة</th><th>البُعد عن السعر</th><th>القوة</th><th>العوامل</th><th>سجل الارتداد</th><th>الحكم</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '<div class="note">لا مناطق دعم بمعايير البرنامج تحت السعر.</div>'}
    <ul class="extra">${extra.join('')}</ul></section>`;
}

function technical(m) {
  const { trends, ema, last, A, WA, plan, rsi } = m;
  const trow = trends.map((t) => t.ok ? `<tr><td>${t.window} جلسة</td><td>${esc(t.label)}</td><td>${B(sign(t.perMonthPct))}</td><td>${B(Math.round(t.r2 * 100) + '٪')}</td><td>${t.position > 0.6 ? 'أعلى القناة' : t.position < -0.6 ? 'أسفل القناة' : 'وسط القناة'}</td></tr>` : '').join('');
  const rel = (e) => `${last.close >= e ? 'فوق' : 'تحت'} ${B(sign(pctDist(last.close, e)))}`;
  const bias = (a) => (a?.ok ? (a.bias === 'bull' ? 'صاعدة' : a.bias === 'bear' ? 'هابطة' : 'محايدة') : '—');
  const checklist = (plan.checklist || []).map((c) => `<li class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✓' : '✗'} ${esc(c.text)}</li>`).join('');
  const ev = A.lastEvent;
  return `<section><h3>القراءة الفنية</h3>
    <table class="trend"><thead><tr><th>نافذة القياس</th><th>الاتجاه</th><th>الميل</th><th>دقّة الخط</th><th>موضع السعر</th></tr></thead><tbody>${trow}</tbody></table>
    <p class="sub">الميل مقيس على لوغاريتم السعر فهو نسبة شهرية قابلة للمقارنة بين الأسهم. «دقّة الخط» هي مقدار ما يفسّره الخط من حركة السعر: دون 50٪ يعني أن الترند ضعيف الدلالة.</p>
    <div class="two">
      <div class="card"><h4>المتوسطات</h4><p>السعر ${rel(ema.e20)} المتوسط 20 (${B(fmtP(ema.e20))})</p><p>السعر ${rel(ema.e50)} المتوسط 50 (${B(fmtP(ema.e50))})</p><p>السعر ${rel(ema.e200)} المتوسط 200 (${B(fmtP(ema.e200))})</p></div>
      <div class="card"><h4>البنية</h4><p>الإطار اليومي: ${bias(A)} · الأسبوعي: ${bias(WA)}</p><p>${A.zone === 'discount' ? 'السعر في منطقة مخفّضة (تحت التوازن)' : A.zone === 'premium' ? 'السعر في منطقة مرتفعة (فوق التوازن)' : 'السعر قرب التوازن'}</p>${ev ? `<p>آخر حدث بنيوي: ${esc(ev.type || ev.kind || '')} ${ev.dir === 'bull' ? 'صاعد' : 'هابط'} عند ${B(fmtP(ev.level))}</p>` : ''}</div>
    </div>
    ${checklist ? `<h4>قائمة التحقق</h4><ul class="check">${checklist}</ul>` : ''}</section>`;
}

const CONF_AR = { high: 'مرتفعة', medium: 'متوسطة', low: 'منخفضة' };

function fairValue(m) {
  const r = m.fair;
  if (!r?.ok) return `<section><h3>القيمة العادلة التقديرية</h3><div class="note">${esc(r?.reason || 'غير متاحة')}</div></section>`;
  const weak = r.confidence.level === 'low';
  const head = r.fair == null
    ? '<div class="banner warn"><b>لا تكفي الطرق لتقدير قيمة.</b> الطرق أدناه توضّح السبب.</div>'
    : `<div class="banner ${weak ? '' : r.verdict.tone === 'good' ? 'ok' : r.verdict.tone === 'bad' ? 'warn' : 'info'}">
        <b>${weak ? 'تقدير ضعيف الثقة (مؤشّر فقط): ' : ''}${B(fmtP(r.fair))} ج</b> — ${esc(r.verdict.label)}.
        السعر ${B(fmtP(r.price))}، والمسافة إلى القيمة ${B(sign(r.gapPct, 0))}. المجال بين أدنى تقدير ${B(fmtP(r.low))} وأعلاه ${B(fmtP(r.high))}.
        <br>الثقة: <b>${CONF_AR[r.confidence.level]}</b>${r.confidence.reasons.length ? ' — ' + esc(r.confidence.reasons.join(' · ')) : ''}.</div>`;
  const rows = r.methods.map((x) => `<tr><td>${esc(x.label)}</td><td>${x.value != null ? B(fmtP(x.value)) : 'مستبعدة'}</td><td class="f">${esc(x.value != null ? x.formula : x.reason)}</td></tr>`).join('');
  return `<section><h3>القيمة العادلة التقديرية</h3>${head}
    <table class="est"><thead><tr><th>الطريقة</th><th>القيمة</th><th>الحساب / سبب الاستبعاد</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="sub">مبنية على قوائم ${esc(r.inputs.period)} (ربحية السهم ${B(r.inputs.eps.toFixed(2))}، قيمته الدفترية ${B(r.inputs.bvps.toFixed(2))})${r.inputs.ageMonths != null ? ` وعمرها ${r.inputs.ageMonths} شهرًا` : ''}. الرقم وسيط ما صلح من الطرق الأربع.</p>
    <div class="note"><b>ما يقوله الاختبار التاريخي:</b> على الأسهم المصرية 2021–2024 بلا نظر للمستقبل، ارتباط الفجوة بالعائد خلال 12 شهرًا موجب في 4 سنوات من 4، وتفوّق الأرخص على الأغلى بنحو 32٪ (فارق غير مؤكد إحصائيًا على عيّنة بهذا الحجم)، وتكاد الإشارة تختفي عند 6 أشهر. فهي مؤشر تقييم بطيء لا أداة توقيت للسوينج. عيّنة أربع سنوات فقط وفيها تحيّز بقاء وتعويم الجنيه.</div>
    ${r.caveats.map((c) => `<p class="sub">• ${esc(c)}</p>`).join('')}</section>`;
}

function swingSuitability(m) {
  const s = m.swing;
  if (!s?.ok) return `<section><h3>هل يناسب السوينج؟</h3><div class="note">${esc(s?.reason || 'غير متاح')}</div></section>`;
  const cls = s.verdict.tone === 'good' ? 'ok' : s.verdict.tone === 'bad' ? 'warn' : 'info';
  const ic = { pass: '✔', warn: '▲', fail: '✖', unknown: '؟' };
  const items = s.items.map((i) => `<tr><td>${ic[i.status]}</td><td><b>${esc(i.label)}</b></td><td class="f">${esc(i.text)}</td></tr>`).join('');
  return `<section class="wide"><h3>هل يناسب السوينج؟</h3>
    <div class="banner ${cls}"><b>${esc(s.verdict.label)}</b> — درجة الملاءمة ${B(s.score)} من 100. ${esc(s.summary)}
      ${s.verdict.note ? '<br>' + esc(s.verdict.note) : ''}${s.blockers.length ? '<br><b>سبب الرفض:</b> ' + esc(s.blockers.join(' · ')) : ''}</div>
    <div class="banner ${s.timing.tone === 'good' ? 'ok' : s.timing.tone === 'bad' ? 'warn' : 'info'}"><b>هل فيه صفقة الآن؟ ${esc(s.timing.label)}</b> — ${esc(s.timing.text)}</div>
    <table class="est"><tbody>${items}</tbody></table>
    ${s.caveats.map((c) => `<p class="sub">• ${esc(c)}</p>`).join('')}</section>`;
}

function behavior(m) {
  const { beh } = m;
  if (!beh?.ok) return `<section><h3>سلوك السهم</h3><div class="note">${esc(beh?.reason || 'غير متاح')}</div></section>`;
  const order = { high: 0, medium: 1, low: 2 };
  const traits = [...beh.traits].sort((a, b) => order[a.weight] - order[b.weight]).slice(0, 6)
    .map((t) => `<div class="trait ${t.weight}"><b>${esc(t.title)}</b><span>${esc(t.detail)}</span><em>${esc(t.action)}</em></div>`).join('');
  const r = beh.risk;
  return `<section><h3>سلوك السهم — بصمته المتكرّرة</h3>
    <div class="banner ${beh.character.id === 'random' ? '' : 'info'}"><b>${esc(beh.character.label)}</b> — ${esc(beh.character.note)}</div>
    <div class="traits">${traits || '<div class="note">لا صفة متكرّرة ذات دلالة.</div>'}</div>
    <div class="note">على ${beh.bars} جلسة: حدّ الطفرة ${B(beh.spikeThresholdPct.toFixed(1) + '٪')} (${beh.spike.count} طفرة، ${beh.dip.count} هبوط حاد). السهم ينزل عن إغلاق أي جلسة بوسيط ${B(r.medianAdversePct?.toFixed(1) + '٪')} ويرتفع ${B(r.medianFavorablePct?.toFixed(1) + '٪')} خلال ${r.horizon} جلسات.</div>
    <p class="sub">كل صفة مقيسة بفارقها عن المعتاد لا عن الصفر، ومرفقة بحجم عيّنتها. الافتتاح لم يدخل أي حساب لأنه مصطنع في بيانات البورصة المصرية.</p></section>`;
}

function flowAndLiquidity(m) {
  const { mf, liq, bars, adSeries, currency } = m;
  let flow = '<div class="note">تدفّق الأموال غير متاح لهذه الأداة.</div>';
  if (mf?.ok) {
    const heavy = mf.heavy.length
      ? `<table class="heavy"><thead><tr><th>الجلسة</th><th>الحجم مقابل المعتاد</th><th>حركة السعر</th><th>أُغلقت</th></tr></thead><tbody>${mf.heavy.map((h) => `<tr><td>${dshort(h.time)}</td><td>${B('×' + h.times)}</td><td class="${tone(h.pct)}">${B(sign(h.pct))}</td><td>${h.clv >= 0.6 ? 'قرب القمة (امتصاص)' : h.clv <= 0.4 ? 'قرب القاع (توزيع)' : 'في الوسط'}</td></tr>`).join('')}</tbody></table>`
      : '<div class="note">لا جلسة تجاوز حجمها ضعف المعتاد في آخر 20 جلسة.</div>';
    flow = `<div class="banner ${mf.verdict.tone === 'good' ? 'ok' : mf.verdict.tone === 'bad' ? 'warn' : ''}"><b>${esc(mf.verdict.label)}</b> — ${esc(mf.verdict.text)}</div>
      <div class="kv">
        <div><span>داخل / خارج (20 جلسة)</span><b>${B(mf.inflowShare.toFixed(0) + '٪')} داخل</b></div>
        <div><span>صافي التدفّق</span><b class="${tone(mf.netValue)}">${B(money(Math.abs(mf.netValue)))} ${mf.netValue >= 0 ? 'للشراء' : 'للبيع'}</b></div>
        <div><span>خطّ التراكم</span><b class="${tone(mf.adChange)}">${B(sign(mf.adChange, 0))}</b></div>
        <div><span>نشاط المدّة</span><b class="${tone(mf.activityChange)}">${B(sign(mf.activityChange, 0))}</b></div>
        <div><span>تركّز التداول</span><b>${B(mf.top3Share.toFixed(0) + '٪')} في 3 جلسات</b></div>
      </div>
      ${mf.divergence ? `<div class="banner ${mf.divergence.kind === 'bearish' ? 'warn' : 'ok'}"><b>${esc(mf.divergence.label)}:</b> ${esc(mf.divergence.text)}</div>` : ''}
      <div class="chart">${adChart({ bars, ad: adSeries })}</div>
      <h4>الجلسات الثقيلة</h4>${heavy}
      <p class="sub">${esc(mf.caveat)}</p>`;
  }

  let liquidity = '<div class="note">السيولة غير متاحة.</div>';
  if (liq?.ok) {
    const unit = liq.unit === 'currency' ? ` ${currency === 'EGP' ? 'جنيه' : currency}` : ' عقد';
    liquidity = `<div class="kv">
        <div><span>متوسط التداول اليومي</span><b>${B(money(liq.avg20))}${unit}</b></div>
        <div><span>آخر 5 / 20 / 60 جلسة</span><b>${B(money(liq.avg5))} · ${B(money(liq.avg20))} · ${B(money(liq.avg60))}</b></div>
        <div><span>اتجاه السيولة</span><b>${esc(liq.trend.label)}</b></div>
        <div><span>مؤشر تدفّق المال MFI</span><b>${B(liq.mfi?.toFixed?.(0))}</b></div>
        <div><span>تدفّق تشايكن CMF</span><b class="${tone(liq.cmf)}">${B(liq.cmf?.toFixed?.(2))}</b></div>
        ${liq.positionHint ? `<div><span>سقف حجم مركز معقول</span><b>${B(money(liq.positionHint))}${unit}</b></div>` : ''}
      </div>
      ${liq.depth ? `<div class="note"><b>عمق السوق: ${esc(liq.depth.level)}.</b> ${esc(liq.depth.note)}</div>` : ''}
      ${liq.accumulation ? `<div class="banner ${liq.accumulation.tone === 'good' ? 'ok' : liq.accumulation.tone === 'bad' ? 'warn' : ''}"><b>${esc(liq.accumulation.verdict)}:</b> ${esc(liq.accumulation.detail)}</div>` : ''}
      <p class="sub">سقف المركز قاعدة متحفّظة: البقاء تحت 1٪ من متوسط التداول اليومي يقلّل أثرك على السعر.</p>`;
  }
  return `<section><h3>تدفّق الأموال</h3>${flow}</section><section><h3>السيولة</h3>${liquidity}</section>`;
}

const MON_AR = { Jan: 'يناير', Feb: 'فبراير', Mar: 'مارس', Apr: 'أبريل', May: 'مايو', Jun: 'يونيو', Jul: 'يوليو', Aug: 'أغسطس', Sep: 'سبتمبر', Oct: 'أكتوبر', Nov: 'نوفمبر', Dec: 'ديسمبر' };
const arPeriod = (p) => String(p).replace(/^([A-Z][a-z]{2}) (\d{4})$/, (_, a, y) => `${MON_AR[a] || a} ${y}`);

/** مبالغ كبيرة بالعربية: ‎−28.3 مليون */
function mny(v) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  const sg = v < 0 ? '−' : '';
  if (a >= 1e9) return sg + (a / 1e9).toFixed(2) + ' مليار';
  if (a >= 1e6) return sg + (a / 1e6).toFixed(1) + ' مليون';
  if (a >= 1e3) return sg + (a / 1e3).toFixed(0) + ' ألف';
  return sg + a.toFixed(2);
}

function financialStatements(m) {
  const f = m.fin;
  const L = f.latest;
  const v = f.valuation;
  const S = f.series;
  const P = f.periods;
  const cell = (val, kind) => {
    if (val == null || !isFinite(val)) return '<td>—</td>';
    const txt = kind === 'x' ? val.toFixed(2) + '×' : kind === 'p3' ? val.toFixed(3) : kind === 'p4' ? val.toFixed(4) : mny(val);
    return `<td class="${kind === 'x' || kind === 'p3' || kind === 'p4' ? '' : val < 0 ? 'down' : ''}">${B(txt)}</td>`;
  };
  // ربحية السهم تُحسب من صافي الدخل والأسهم (المصدر يقرّبها: يعرض 0.01 لما قيمته 0.0058)
  const epsCalc = P.map((_, i) => (S.netIncome[i] != null && S.shares[i] ? S.netIncome[i] / S.shares[i] : null));
  const spec = [
    ['الإيرادات', S.revenue, 'm'],
    ['الدخل التشغيلي', S.operatingIncome, 'm'],
    ['حصة الأرباح من شركات شقيقة', S.equityIncome, 'm'],
    ['صافي الدخل', S.netIncome, 'm', true],
    ['ربحية السهم (محسوبة)', epsCalc, 'p4'],
    ['إجمالي الأصول', S.assets, 'm'],
    ['إجمالي الالتزامات', S.liabilities, 'm'],
    ['حقوق الملكية', S.equity, 'm', true],
    ['صافي الدين (السالب = سيولة صافية)', S.netDebt, 'm'],
    ['التدفق التشغيلي', S.cfo, 'm'],
    ['التدفق الاستثماري', S.cfi, 'm'],
    ['التدفق التمويلي', S.cff, 'm'],
    ['التدفق النقدي الحر', S.fcf, 'm'],
    ['القيمة الدفترية للسهم', S.bvps, 'p3'],
    ['مضاعف الدفترية عند نهاية السنة', S.pb, 'x'],
    ['معامل الربحية عند نهاية السنة', S.pe, 'x'],
  ].filter(([, arr]) => arr && arr.some((x) => x != null));

  const table = `<table class="fin"><thead><tr><th>القوائم السنوية (جنيه)</th>${P.map((p) => `<th>${esc(arPeriod(p))}</th>`).join('')}</tr></thead><tbody>
    ${spec.map(([label, arr, kind, bold]) => `<tr${bold ? ' class="b"' : ''}><td class="n">${label}</td>${arr.slice(0, P.length).map((x) => cell(x, kind)).join('')}</tr>`).join('')}</tbody></table>`;

  const stat = (label, value, sub, cls = '') =>
    `<div class="kpi ${cls}"><span class="l">${label}</span><b class="v">${value}</b>${sub ? `<span class="s">${sub}</span>` : ''}</div>`;
  const cards = [
    stat('القيمة السوقية (محسوبة)', B(mny(v.marketCap)), `${B(fmtP(v.price))} × ${B(mny(L.shares))} سهم`),
    v.pb != null ? stat('مضاعف الدفترية', B(v.pb.toFixed(2) + '×'), `القيمة الدفترية ${B(fmtP(L.bvps))} للسهم · ${v.bookPremiumPct >= 0 ? 'علاوة' : 'خصم'} ${B(Math.abs(v.bookPremiumPct).toFixed(1) + '٪')}`, v.pb < 1 ? 'up' : '') : '',
    v.pe != null ? stat('معامل الربحية', B(v.pe.toFixed(1) + '×'), `عائد الأرباح ${B(v.earningsYield.toFixed(2) + '٪')} · ربحية ${B(L.eps.toFixed(4))}`, v.pe > 50 ? 'down' : '') : stat('معامل الربحية', '—', 'لا أرباح موجبة'),
    v.netCash != null ? stat('صافي السيولة', B(mny(v.netCash)), `${B(v.netCashPerShare.toFixed(3))} للسهم · ${B(v.netCashShare.toFixed(0) + '٪')} من القيمة السوقية`, v.netCash > 0 ? 'up' : 'down') : '',
    v.ev != null ? stat('قيمة المنشأة (EV)', B(mny(v.ev)), 'القيمة السوقية − صافي السيولة') : '',
    stat('التوزيعات', f.neverPaidDividends ? 'لم يوزّع قط' : f.dividendYield != null ? B(f.dividendYield.toFixed(2) + '٪') : '—', f.neverPaidDividends ? 'بحسب المصدر' : 'عائد توزيعي'),
  ].filter(Boolean).join('');

  // إعادة التسعير: السعر مقابل القيمة الدفترية منذ أول سنة متاحة
  let rerate = '';
  const chk = m.finCheck || [];
  if (chk.length >= 2) {
    const a = chk[0];
    const z = chk[chk.length - 1];
    const ia = P.indexOf(a.period);
    const iz = P.indexOf(z.period);
    const b0 = S.bvps[ia];
    const b1 = S.bvps[iz];
    if (b0 > 0 && b1 > 0 && a.actual > 0) {
      const priceNow = v.price;
      const gp = (priceNow / a.actual - 1) * 100;
      const gb = (L.bvps / b0 - 1) * 100;
      if (gp > gb * 1.5 && gp > 30) {
        rerate = `<div class="banner info"><b>أغلب الصعود إعادة تسعير لا نموّ في الأصول.</b> منذ نهاية ${esc(arPeriod(a.period))} ارتفع السعر ${B(sign(gp, 0))} (من ${B(fmtP(a.actual))} إلى ${B(fmtP(priceNow))}) بينما ارتفعت القيمة الدفترية للسهم ${B(sign(gb, 0))} فقط (من ${B(fmtP(b0))} إلى ${B(fmtP(L.bvps))})؛ فمضاعف الدفترية انتقل من ${B(S.pb[ia]?.toFixed(2) + '×')} إلى ${B(v.pb?.toFixed(2) + '×')}.</div>`;
      }
    }
  }

  // تقدير القيمة: الأساس الدفتري أولًا، والأرباح فقط إن صلحت
  const rows = [];
  if (L.bvps > 0) {
    rows.push(`<tr><td>القيمة الدفترية للسهم</td><td>${B(fmtP(L.bvps))}</td><td class="${v.price >= L.bvps ? 'down' : 'up'}">${B(sign((L.bvps / v.price - 1) * 100, 0))}</td><td class="f">حقوق الملكية ÷ عدد الأسهم. أرضية محاسبية لا تقدير قيمة، وقد تكون الأصول مسجّلة بتكلفة قديمة.</td></tr>`);
  }
  if (v.netCashPerShare > 0) {
    rows.push(`<tr><td>صافي السيولة للسهم</td><td>${B(v.netCashPerShare.toFixed(3))}</td><td>${B(sign((v.netCashPerShare / v.price - 1) * 100, 0))}</td><td class="f">لو اعتُبرت السيولة وحدها: ${B(v.netCashShare.toFixed(0) + '٪')} من السعر. باقي السعر يقابل الأصول غير النقدية.</td></tr>`);
    const nonCashBV = L.bvps - v.netCashPerShare;
    const nonCashPx = v.price - v.netCashPerShare;
    if (nonCashBV > 0) {
      rows.push(`<tr><td>الأصول غير النقدية (بعد خصم السيولة)</td><td>${B(nonCashBV.toFixed(3))}</td><td>—</td><td class="f">دفتريًا ${B(nonCashBV.toFixed(3))} للسهم والسوق يسعّرها ${B(nonCashPx.toFixed(3))}، أي ${B((nonCashPx / nonCashBV).toFixed(2) + '×')} دفترية.</td></tr>`);
    }
  }
  if (v.graham != null) {
    const usable = v.pe == null || v.pe <= 50;
    rows.push(`<tr class="${usable ? '' : 'na'}"><td>رقم جراهام</td><td>${B(v.graham.toFixed(3))}</td><td>${B(sign((v.graham / v.price - 1) * 100, 0))}</td><td class="f">${usable ? '√(22.5 × ربحية × دفترية). تقدير محافظ يبخس الشركات سريعة النمو.' : '<b>لا ينطبق هنا:</b> الربحية ضئيلة (معامل ' + v.pe.toFixed(0) + '×) فالرقم يقيس ضعف الأرباح لا قيمة الشركة.'}</td></tr>`);
  }

  const notes = f.notes.map((n) => `<div class="banner ${n.tone === 'warn' ? 'warn' : n.tone === 'good' ? 'ok' : 'info'}">${esc(n.text)}</div>`).join('');
  const check = (m.finCheck || []).length
    ? `<p class="sub"><b>اتساق المصدر مع أسعار مستقلة:</b> مضاعف الدفترية × القيمة الدفترية للسهم يجب أن يساوي سعر نهاية السنة في مصدر الأسعار. ${m.finCheck.map((c) => `${esc(arPeriod(c.period))}: ${B(c.implied.toFixed(3))} مقابل ${B(c.actual.toFixed(3))} (${B(sign(c.diffPct))})`).join(' · ')}.${m.finCheck.every((c) => Math.abs(c.diffPct) < 3) ? ' الأرقام متّسقة، ما يرجّح سلامتها وسلامة عدد الأسهم المستعمل.' : ' <b>فجوة تستدعي الحذر.</b>'}</p>`
    : '';
  const srcCap = f.sourceMarketCap && v.marketCap && Math.abs(f.sourceMarketCap / v.marketCap - 1) > 0.02
    ? `<p class="sub">المصدر يعرض قيمة سوقية ${B(mny(f.sourceMarketCap))}؛ والمحسوبة هنا ${B(mny(v.marketCap))} (السعر × عدد الأسهم). الفرق ${B(sign((f.sourceMarketCap / v.marketCap - 1) * 100))}.</p>`
    : '';

  return `<h4>مؤشرات التقييم عند السعر الحالي</h4><div class="kpis fin3">${cards}</div>${srcCap}
    ${notes}${rerate}
    <h4>القوائم المالية السنوية</h4>${table}
    <h4>تقدير القيمة — على أساس الأصول أولًا</h4>
    <table class="est"><thead><tr><th>التقدير</th><th>القيمة</th><th>عن السعر</th><th>ملاحظة</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    ${check}
    <p class="sub">المصدر: ${esc(f.source)}. أحدث قوائم: ${esc(arPeriod(L.period))}. مصدر غير مرخّص لإعادة النشر ولا أُراجعه مقابل إفصاحات الشركة، فللتحقق من أي رقم تُراجَع القوائم المنشورة.</p>`;
}

function financial(m) {
  const { fund, vsMarket, stats, manual, fin } = m;
  let market = '';
  if (vsMarket) {
    const rel = vsMarket.rel;
    market = `<h4>الأداء مقابل السوق</h4><table class="rel"><thead><tr><th></th><th>السهم</th><th>مؤشر السوق المحسوب</th><th>الفرق</th></tr></thead><tbody>
      ${[[21, 'شهر'], [63, '3 شهور'], [126, '6 شهور']].map(([n, l]) => {
        const s = n === 21 ? stats.r21 : n === 63 ? stats.r63 : stats.r126;
        return `<tr><td>${l}</td><td class="${tone(s)}">${B(sign(s))}</td><td class="${tone(vsMarket.marketRet[n])}">${B(sign(vsMarket.marketRet[n]))}</td><td class="${tone(rel[n])}"><b>${B(sign(rel[n]))}</b></td></tr>`;
      }).join('')}</tbody></table>
      <p class="sub">مؤشر السوق هنا متساوي الأوزان محسوب من أسهم البرنامج، وليس EGX 30 الرسمي.</p>`;
  }

  let body;
  if (fin?.ok) {
    body = financialStatements(m);
  } else if (fund?.ok) {
    body = `<h4>المؤشرات الأساسية (من أرقام أُدخلت يدويًا${manual.asOf ? ' — ' + esc(manual.asOf) : ''})</h4>
      <div class="kv">${fund.items.map((i) => `<div><span>${esc(i.label)}</span><b>${B(esc(i.value))}${i.verdict ? ` <small>(${esc(i.verdict)})</small>` : ''}</b></div>`).join('')}</div>
      ${fund.verdict ? `<div class="banner ${fund.verdict.tone === 'good' ? 'ok' : fund.verdict.tone === 'bad' ? 'warn' : ''}"><b>${esc(fund.verdict.label)}</b> — ${esc(fund.verdict.text)}</div>` : ''}
      ${fund.estimates.length ? `<h4>تقديرات القيمة — لا قيمة عادلة واحدة</h4><table class="est"><thead><tr><th>التقدير</th><th>القيمة</th><th>عن السعر</th><th>افتراضه وتحفّظه</th></tr></thead><tbody>${fund.estimates.map((e) => `<tr><td>${esc(e.label)}</td><td>${B(fmtP(e.value))}</td><td class="${tone(e.gapPct)}">${B(sign(e.gapPct, 0))}</td><td class="f">${esc(e.assumption)}<br><small>${esc(e.caveat)}</small></td></tr>`).join('')}</tbody></table>` : ''}
      ${fund.notes.map((n) => `<p class="sub">${esc(n)}</p>`).join('')}`;
  } else {
    body = `<div class="banner warn"><b>لا بيانات مالية متاحة لهذا السهم.</b> ${esc(fin?.reason || 'المصدر لا يملك قوائم له')}. ولهذا لا يحمل هذا التقرير قيمة عادلة ولا معامل ربحية ولا قيمة دفترية: اختراعها أسوأ من غيابها.</div>
      <div class="note">لإضافتها يدويًا من آخر قائمة مالية: <code dir="ltr">node tools/report.mjs ${esc(m.symbol)} --eps 8.4 --bvps 52 --dps 2 --asof "Q3 2026"</code></div>`;
  }
  return `<section class="wide"><h3>الجانب المالي</h3>${market}${body}</section>`;
}

function sizing(m) {
  const { plan, beh, liq, currency } = m;
  const e = plan.entries?.ideal;
  if (!e || plan.stop == null) return '';
  const mid = (e.bottom + e.top) / 2;
  const risk1 = mid - plan.stop;
  if (!(risk1 > 0)) return '';
  const adv = beh?.ok ? beh.risk.p75AdversePct : null;
  const stop2 = adv ? mid * (1 - adv / 100) : null;
  const caps = [50000, 100000, 250000];
  const adtv = liq?.ok && liq.unit === 'currency' ? liq.avg20 : null;

  const rowFor = (cap, riskPct, stop) => {
    const rps = mid - stop;
    const shares = Math.floor((cap * riskPct) / rps);
    const val = shares * mid;
    const over = val > cap;
    const shown = over ? Math.floor(cap / mid) : shares;
    const v = shown * mid;
    return `<tr><td>${B(cap.toLocaleString('en-US'))}</td><td>${B((riskPct * 100).toFixed(0) + '٪')}</td><td>${B(shown.toLocaleString('en-US'))}</td><td>${B(Math.round(v).toLocaleString('en-US'))}${over ? ' <small>(مقيَّد برأس المال)</small>' : ''}</td><td>${B(((shown * rps) / cap * 100).toFixed(2) + '٪')}</td><td>${adtv ? B(((v / adtv) * 100).toFixed(3) + '٪') : '—'}</td></tr>`;
  };

  const blocks = [];
  blocks.push(`<h4>بوقف الخطة (${B(fmtP(plan.stop))} — يبعد ${B(((risk1 / mid) * 100).toFixed(1) + '٪')})</h4>
    <table class="size"><thead><tr><th>رأس المال</th><th>مخاطرة</th><th>عدد الأسهم</th><th>قيمة المركز</th><th>الخسارة عند الوقف</th><th>من متوسط التداول</th></tr></thead><tbody>
    ${caps.map((c) => rowFor(c, 0.01, plan.stop)).join('')}</tbody></table>`);
  if (stop2 && stop2 < plan.stop) {
    blocks.push(`<h4>بوقف أوسع على مقياس ضجيج السهم (${B(fmtP(stop2))} — يبعد ${B(adv.toFixed(1) + '٪')})</h4>
      <table class="size"><thead><tr><th>رأس المال</th><th>مخاطرة</th><th>عدد الأسهم</th><th>قيمة المركز</th><th>الخسارة عند الوقف</th><th>من متوسط التداول</th></tr></thead><tbody>
      ${caps.map((c) => rowFor(c, 0.01, stop2)).join('')}</tbody></table>
      <p class="sub">الوقف الأوسع يعني مركزًا أصغر لنفس المخاطرة. هذا الوقف يُضرب في نحو ربع الحالات (75٪ من الجلسات تنزل أقل منه).</p>`);
  }
  const hypothetical = plan.direction !== 'long'
    ? `<div class="banner warn"><b>الحساب افتراضي.</b> الخطة الآن للمراقبة لا للتنفيذ (${esc(plan.standAside || 'البنية غير صاعدة')}). الأرقام تُظهر حجم المركز لو دخلت من منطقة الدخول بعد أن تتحسّن البنية.</div>`
    : '';
  return `<section><h3>حجم المركز — مثال توضيحي</h3>${hypothetical}
    <p class="sub">معادلة بسيطة: الأسهم = (رأس المال × نسبة المخاطرة) ÷ (سعر الدخول − الوقف). الأرقام أمثلة لرؤوس أموال افتراضية بمخاطرة 1٪ للصفقة، وليست توصية بحجم.</p>
    ${blocks.join('')}
    <div class="banner warn"><b>الوقف لا يضمن الخروج بسعره.</b> حدّ التحرك اليومي في هذه البيانات ±20٪، وفي أيام الانهيار (مثل 25 أكتوبر حين نزل 17 سهمًا أكثر من 15٪) قد يُقفل السهم على الحد الأدنى بلا مشترين، فلا يُنفَّذ الوقف. الخسارة الفعلية قد تتجاوز المحسوبة.</div></section>`;
}

function scenarios(m) {
  const { plan, last, ema, conf, A } = m;
  const confirm = plan.entries?.confirmed ?? (ema.e50 > last.close ? ema.e50 : null);
  const sup = conf.supports.filter((z) => z.high < last.close && z.reliable).sort((a, b) => b.high - a.high)[0];
  const inval = plan.stop ?? sup?.low ?? null;
  const items = [];
  items.push(`<div class="sc up"><h4>ما يؤكد القراءة الإيجابية</h4><ul>
    ${confirm ? `<li>إغلاق يومي فوق ${B(fmtP(confirm))} (${B(sign(pctDist(confirm, last.close)))} من السعر).</li>` : ''}
    <li>إغلاق فوق المتوسط 50 (${B(fmtP(ema.e50))}) مع حجم أعلى من المتوسط.</li>
    <li>تحوّل خطّ التراكم إلى الصعود مع السعر لا ضدّه.</li></ul></div>`);
  items.push(`<div class="sc down"><h4>ما يلغيها</h4><ul>
    ${inval ? `<li>إغلاق يومي تحت ${B(fmtP(inval))} (${B(sign(pctDist(inval, last.close)))} من السعر).</li>` : ''}
    ${sup ? `<li>كسر الدعم ${B(fmtP(sup.low) + ' – ' + fmtP(sup.high))} بعد اقتراب منه يُفقده قيمته.</li>` : ''}
    <li>استمرار الإغلاقات قرب القيعان على أحجام مرتفعة (توزيع).</li></ul></div>`);
  return `<section><h3>السيناريوهات</h3><div class="two">${items.join('')}</div></section>`;
}

function disclaimers(m) {
  const items = [
    'مصدر الأسعار مزوّد غير رسمي لا يرخّص إعادة النشر التجاري، وجلسة اليوم للبورصة المصرية تُلحق من لقطة مؤجّلة ربع ساعة. للاستخدام الشخصي.',
    'سعر الافتتاح في البورصة المصرية مصطنع في هذه البيانات (يساوي إغلاق الأمس في نحو 90–98٪ من الجلسات)، فلم يدخل أي حساب، وتُرسم الشمعة من إغلاق الأمس إلى إغلاق اليوم.',
    'الاحتمالات التاريخية من عيّنات صغيرة على سهم واحد، ومجالاتها واسعة. هي وصف للماضي لا وعد بالمستقبل.',
    'تقسيم التداول إلى مؤسسات وأفراد وأجانب تنشره البورصة ولا يُستنتج من الشموع، فقراءة تدفّق الأموال هنا قراءة طبع لا هويّة.',
    'هذا التقرير قراءة بيانات وليس توصية استثمارية أو نصيحة مالية. القرار والمخاطرة لصاحبهما.',
  ];
  return `<section class="disc"><h3>حدود هذا التقرير</h3><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></section>`;
}

/* ------------------------------------------------------------------ */
/* الصفحة                                                              */
/* ------------------------------------------------------------------ */

const CSS = `
@page { size: A4; }
* { box-sizing: border-box; }
html { direction: rtl; }
body { margin: 0; font-family: 'IBM Plex Sans Arabic', 'Segoe UI', sans-serif; color: #1f2937; font-size: 11.5px; line-height: 1.75; background: #fff; }
h1 { font-size: 22px; margin: 0; }
h3 { font-size: 14.5px; margin: 0 0 8px; padding-bottom: 5px; border-bottom: 2px solid #e5e7eb; color: #111827; }
h4 { font-size: 12px; margin: 10px 0 5px; color: #111827; }
b { font-weight: 600; }
bdi { direction: ltr; unicode-bidi: isolate; }
small { color: #6b7280; font-size: 10px; }
section { margin: 0 0 13px; }
.verdict, .card, .banner, .trait, .kpi, .sc, .pb, .chart, tr, .kv > div { break-inside: avoid; }
h3, h4 { break-after: avoid; }
.sub { color: #6b7280; font-size: 10.5px; margin: 4px 0 8px; }
.up { color: #0f9d58; } .down { color: #d93025; }
.head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #2563eb; padding-bottom: 10px; margin-bottom: 12px; }
.head .sym { color: #6b7280; font-size: 12px; direction: ltr; display: inline-block; }
.head .px { text-align: left; direction: ltr; }
.head .px .big { font-size: 26px; font-weight: 700; line-height: 1.1; }
.head .px .chg { font-size: 13px; font-weight: 600; margin-inline-start: 8px; }
.head .px .small { font-size: 10.5px; color: #6b7280; }
.live { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 5px 9px; font-size: 10.5px; margin-bottom: 10px; }
.verdict { border-radius: 10px; padding: 10px 14px; border: 1px solid #e5e7eb; border-inline-start: 5px solid #9ca3af; background: #f9fafb; }
.verdict.buy { border-inline-start-color: #0f9d58; background: #f0fdf4; }
.verdict.wait { border-inline-start-color: #d93025; background: #fef2f2; }
.verdict .vh { display: flex; gap: 10px; align-items: baseline; margin-bottom: 4px; }
.verdict .vtag { font-size: 15px; font-weight: 700; }
.verdict .vsub { color: #4b5563; font-size: 11px; }
.verdict ul { margin: 4px 0 0; padding-inline-start: 18px; } .verdict li { margin: 2px 0; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.kpi { border: 1px solid #e5e7eb; border-radius: 8px; padding: 5px 8px; background: #fff; }
.kpi .l { display: block; font-size: 9.5px; color: #6b7280; } .kpi .v { font-size: 14px; } .kpi .s { display: block; font-size: 9.5px; color: #6b7280; }
.kpi.up .v { color: #0f9d58; } .kpi.down .v { color: #d93025; }
.meter { display: block; height: 5px; background: #e5e7eb; border-radius: 3px; margin-top: 3px; overflow: hidden; } .meter i { display: block; height: 100%; background: #2563eb; float: right; }
.chart { border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; margin: 6px 0; }
table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; font-size: 11px; }
th { text-align: right; background: #f3f4f6; font-weight: 600; font-size: 10px; color: #4b5563; padding: 4px 7px; }
td { padding: 4px 7px; border-bottom: 1px solid #eef0f3; vertical-align: top; }
table.plan td.n { width: 52%; } table.plan td.n .sub { display: block; margin: 0; } table.plan td.v { font-weight: 600; } table.plan td.r { color: #4b5563; font-size: 10.5px; }
td.f { font-size: 10px; color: #4b5563; }
.chip { display: inline-block; font-size: 9.5px; padding: 0 7px; border-radius: 9px; background: #f3f4f6; color: #4b5563; font-weight: 600; }
.chip.good { background: #dcfce7; color: #166534; } .chip.bad { background: #fee2e2; color: #991b1b; }
.banner { border-radius: 7px; padding: 7px 11px; margin: 6px 0; font-size: 11px; border: 1px solid #e5e7eb; background: #f9fafb; }
.banner.warn { background: #fffbeb; border-color: #fde68a; } .banner.ok { background: #f0fdf4; border-color: #bbf7d0; } .banner.info { background: #eff6ff; border-color: #bfdbfe; }
.note { color: #4b5563; font-size: 10.8px; margin: 5px 0; }
.card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 7px 11px; margin: 6px 0; } .card h4 { margin-top: 0; } .card p { margin: 2px 0; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pbs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; }
.pb .pt { display: flex; justify-content: space-between; font-size: 11px; } .pb .ps { font-size: 9.5px; color: #6b7280; }
.track { position: relative; height: 9px; background: #eef0f3; border-radius: 5px; margin: 3px 0; overflow: hidden; }
.track .fill { position: absolute; top: 0; bottom: 0; right: 0; background: #2563eb; border-radius: 5px; opacity: .85; }
.track .ci { position: absolute; top: 2px; bottom: 2px; background: rgba(37,99,235,.25); border-radius: 3px; z-index: 2; }
.kv { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; margin: 4px 0; }
.kv > div { display: flex; justify-content: space-between; border-bottom: 1px dashed #e5e7eb; padding: 2px 0; } .kv span { color: #6b7280; font-size: 10.5px; }
.traits { display: grid; gap: 6px; } .trait { border: 1px solid #e5e7eb; border-inline-start: 4px solid #d1d5db; border-radius: 7px; padding: 5px 10px; }
.trait.high { border-inline-start-color: #2563eb; } .trait b { display: block; } .trait span { display: block; color: #6b7280; font-size: 10.3px; } .trait em { display: block; font-style: normal; font-size: 10.8px; margin-top: 2px; border-top: 1px dashed #e5e7eb; padding-top: 2px; }
ul.check { list-style: none; padding: 0; margin: 4px 0; columns: 2; } ul.check li { font-size: 10.8px; } ul.check li.ok { color: #166534; } ul.check li.no { color: #9ca3af; }
ul.extra { margin: 6px 0; padding-inline-start: 18px; font-size: 10.8px; }
.sc { border-radius: 8px; padding: 6px 12px; border: 1px solid #e5e7eb; } .sc.up { background: #f0fdf4; } .sc.down { background: #fef2f2; } .sc h4 { margin-top: 0; } .sc ul { margin: 0; padding-inline-start: 16px; }
.disc ul { margin: 0; padding-inline-start: 16px; font-size: 9.6px; line-height: 1.6; color: #4b5563; columns: 2; column-gap: 20px; }
.disc li { break-inside: avoid; margin-bottom: 3px; }
.disc { break-inside: avoid; }
code { background: #f3f4f6; padding: 1px 5px; border-radius: 4px; font-size: 10px; }
.pagebreak { break-before: page; }
.kpis.fin3 { grid-template-columns: repeat(3, 1fr); margin: 6px 0; }
table.fin td.n { width: 34%; } table.fin tr.b td { font-weight: 700; background: #fafafa; } table.fin td { text-align: right; }
table.est tr.na td { color: #9ca3af; } table.est tr.na td.f { color: #b45309; }
`;

function html(m, fontCss) {
  const { plan } = m;
  const zl = chartZones(m);
  const synth = m.syntheticOpen;
  const dayCh = m.stats.dayChange;
  const main = candleChart({
    bars: m.bars, ema: m.ema.series, trend: m.trends[1].ok ? computeForChart(m) : null, zones: zl.zones, lines: zl.lines,
    profile: m.profile, synthOpen: synth, title: `${m.name} — يومي، آخر ${Math.min(150, m.bars.length)} جلسة`, live: m.live, view: 150, height: 470,
  });
  const weekly = m.weeklyBars
    ? candleChart({
        bars: m.weeklyBars, ema: { 20: ema(m.weeklyBars, 20), 50: ema(m.weeklyBars, 50) }, trend: m.trendWeekly?.ok ? withWeeklyTrend(m) : null,
        volume: false, synthOpen: synth, title: 'الإطار الأسبوعي — آخر 80 أسبوعًا', view: 80, height: 270, zones: [], lines: [],
      })
    : '';
  const rsi = rsiChart({ rsi: m.rsi.series, bars: m.bars });

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير ${esc(m.name)}</title>
  <link rel="stylesheet" href="${fontCss}"><style>${CSS}</style></head><body>
  <div class="page">
  <div class="head">
    <div><h1>${esc(m.name)}</h1><span class="sym">${esc(m.symbol)}</span> <span class="sub">· تقرير بلبل فيو · ${esc(m.generatedAt)} بتوقيت القاهرة</span></div>
    <div class="px"><span class="big">${B(fmtP(m.last.close))}</span><span class="chg ${tone(dayCh)}">${B(sign(dayCh, 2))}</span>
      <div class="small">آخر إغلاق: ${date(m.last.time)} · ${esc(m.currency)}</div></div>
  </div>
  ${m.live ? `<div class="live"><b>الجلسة مفتوحة الآن.</b> السعر الحالي ${B(fmtP(m.live.close))} (${B(sign(pctDist(m.live.close, m.last.close), 2))} عن آخر إغلاق) ببيانات متأخرة ربع ساعة. التحليل كله مبني على الجلسات <b>المقفولة</b> لأن شمعة اليوم جزئية.</div>` : ''}
  ${verdictBox(m)}
  <section style="margin-top:12px">${kpiGrid(m)}</section>
  <section class="wide"><h3>الشارت اليومي بالخطة</h3><div class="chart">${main}</div><div class="chart">${rsi}</div>
    <p class="sub">${synth ? 'الشمعة مرسومة من إغلاق الأمس إلى إغلاق اليوم لأن افتتاح هذا السوق مصطنع في البيانات. ' : ''}الأخضر: دعوم ومنطقة الدخول · الأحمر: مقاومات ووقف · الخطوط المنقّطة: أهداف · الأشرطة الأفقية على اليمين: ملف الأحجام (الكهرماني = POC) · القناة المظلّلة: الترند العام بامتداده المنقّط.</p></section>
  </div>
  ${entryPlan(m)}
  ${probabilities(m)}
  ${entryZonesTable(m)}
  ${fairValue(m)}
  ${swingSuitability(m)}
  ${technical(m)}
  ${weekly ? `<section><h3>الإطار الأكبر</h3><div class="chart">${weekly}</div></section>` : ''}
  ${behavior(m)}
  ${flowAndLiquidity(m)}
  ${financial(m)}
  ${sizing(m)}
  ${scenarios(m)}
  ${disclaimers(m)}
  </body></html>`;
}

/* ---- مساعدات الرسم التي تحتاج بيانات النموذج ---- */
import { computeTrend, BARS_PER_MONTH } from '../www/js/trend.js';
import * as I from '../www/js/indicators.js';
const ema = (bars, p) => I.ema(bars.map((b) => b.close), p);
const computeForChart = (m) => computeTrend(m.bars, { window: Math.min(160, m.bars.length), barsPerMonth: BARS_PER_MONTH['1d'] });
const withWeeklyTrend = (m) => computeTrend(m.weeklyBars, { window: Math.min(80, m.weeklyBars.length), barsPerMonth: BARS_PER_MONTH['1wk'] });

/* ------------------------------------------------------------------ */
/* التشغيل                                                             */
/* ------------------------------------------------------------------ */

async function loadPlaywright() {
  for (const spec of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright/index.js'].filter(Boolean)) {
    try {
      const mod = await import(spec.startsWith('/') ? pathToFileURL(spec).href : spec);
      return mod.chromium ?? mod.default?.chromium;
    } catch {
      /* التالي */
    }
  }
  throw new Error('Playwright غير متاح — ثبّته أو حدّد PLAYWRIGHT_PATH');
}

export async function renderPdf(model, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const stem = `${model.symbol.replace(/[^A-Za-z0-9]/g, '_')}-${model.generatedAt.slice(0, 10)}`;
  const htmlPath = path.join(outDir, `${stem}.html`);
  const pdfPath = path.join(outDir, `${stem}.pdf`);
  const fontCss = pathToFileURL(path.join(ROOT, 'www', 'fonts', 'plex-arabic.css')).href;
  fs.writeFileSync(htmlPath, html(model, fontCss));

  const chromium = await loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({
      path: pdfPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '11mm', bottom: '13mm', left: '10mm', right: '10mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:8px;color:#9ca3af;text-align:center;direction:rtl;padding:0 10mm">بلبل فيو — تقرير ${model.symbol} — قراءة بيانات وليست توصية — صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></div>`,
    });
  } finally {
    await browser.close();
  }
  fs.rmSync(htmlPath, { force: true });
  return pdfPath;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, def = null) => {
    const i = args.indexOf('--' + name);
    if (i === -1) return def;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const port = opt('port', '8099');
  const outDir = path.resolve(opt('out', path.join(ROOT, 'reports')));
  const noFin = args.includes('--no-fin');
  if (noFin) args.splice(args.indexOf('--no-fin'), 1);
  const manual = { eps: opt('eps'), bvps: opt('bvps'), dps: opt('dps'), asOf: opt('asof') };
  const symbols = args.filter((a) => !a.startsWith('--'));
  if (!symbols.length) {
    console.error('الاستعمال: node tools/report.mjs COMI.CA [TMGH.CA ...] [--eps N --bvps N --dps N --asof "Q3 2026"] [--out dir] [--port 8099]');
    process.exit(1);
  }
  for (const sym of symbols) {
    const model = await buildModel(`http://localhost:${port}`, sym.toUpperCase(), manual);
    if (!noFin) {
      /* القراءة المخزَّنة أولًا (نفس مصدر القيمة العادلة)، والحيّة عند غيابها:
       * المصدر قد يتعثّر في نداء بعينه فلا يصح أن يضيع الجانب المالي به */
      let raw = readCache(sym.toUpperCase());
      if (!raw?.ok) {
        const chromium = await loadPlaywright();
        raw = await fetchFinancials(sym.toUpperCase(), chromium);
      }
      model.fin = deriveFinancials(raw, model.priceNow);
      const closeAt = (d) => {
        const x = model.bars.filter((b) => new Date(b.time * 1000).toISOString().slice(0, 10) <= d).pop();
        return x?.close;
      };
      model.finCheck = crossCheck(model.fin, closeAt);
      if (model.fin?.ok) console.log('  مالي:', model.fin.latest.period, '— مضاعف الدفترية', model.fin.valuation.pb?.toFixed(2));
      else console.log('  مالي: غير متاح —', model.fin?.reason);
    }
    const pdf = await renderPdf(model, outDir);
    console.log('✓', model.name, '→', pdf);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('✗', e.message);
    process.exit(1);
  });
}
