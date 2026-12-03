/*
 * هل السهم مناسب للسوينج؟
 *
 * السوينج: صفقة تُحمَل من أيام إلى أسابيع (نحو 3–20 جلسة) لالتقاط موجة
 * واحدة. فيحتاج السهم إلى خمسة أشياء معًا: سيولة تسمح بالدخول والخروج،
 * وتذبذب كافٍ للوصول إلى الهدف في أيام لا شهور لكن ليس جامحًا فيُضرب
 * الوقف، وحركة قابلة للاستغلال (المكسب المعتاد أكبر من الخسارة المعتادة)،
 * وتاريخ لا يقول إن خطّته خاسرة، وغياب فجوات تتخطّى الوقف.
 *
 * وهنا سؤالان منفصلان لا يُخلَطان:
 *   1) هل هذا السهم مناسب للسوينج عمومًا؟ — صفة تتغيّر ببطء.
 *   2) هل فيه صفقة سوينج الآن؟ — توقيت يتغيّر كل جلسة.
 * فسهم ممتاز للسوينج قد لا يكون فيه ما يُشترى اليوم، والعكس.
 *
 * العتبات في THRESH معايير إرشادية من الممارسة لا قوانين، وهي مكتوبة
 * هنا كلها ومعروضة للمستخدم بجوار كل رقم، فيعرف لماذا نجح المعيار أو فشل.
 */

import { atr } from './indicators.js';

export const THRESH = {
  // السيولة: متوسط قيمة التداول اليومي بالجنيه. السقف المعقول للمركز 1٪ منه.
  liqPass: 20e6,
  liqWarn: 5e6,
  // التذبذب: ATR 14 كنسبة من السعر
  atrPassLo: 2, atrPassHi: 6,
  atrWarnLo: 1.3, atrWarnHi: 9,
  /* الميزة تُقاس بوسيط السوق لا بالصفر.
   *
   * عُوير هذا على 127 سهمًا مصريًا (ديسمبر 2024 – ديسمبر 2026): في تلك الفترة
   * ارتفع أكثر مما هبط خلال 5 جلسات 92٪ من الأسهم، لأن السوق كله صاعد.
   * فعتبة «المكسب أكبر من الخسارة» (>1) تعدّيها الأسهم كلها ولا تفرّق بينها.
   * الوسيط في السوق 1.40، والربع الأدنى 1.21. فالنجاح = بلوغ وسيط السوق
   * فأكثر، والرسوب = دون الربع الأدنى تقريبًا. وبالمثل للعائد المتوقع
   * للخطة: الوسيط 0.41 وحدة مخاطرة، والربع الأدنى 0.15.
   * لإعادة المعايرة: node tools/calibrate-swing.mjs */
  marketMoveEdgeMedian: 1.4,
  marketEdgeMedian: 0.4,
  moveEdgePass: 1.4, moveEdgeWarn: 1.15,
  edgePass: 0.4, edgeWarn: 0.0,
  // نافذة الاحتفاظ: وسيط الجلسات لبلوغ الهدف الأول
  holdLo: 3, holdPassHi: 20, holdWarnHi: 40,
  // الفجوات: نصيب الجلسات التي تحرّك فيها السهم 10٪ فأكثر خلال سنة
  gapPass: 1.5, gapWarn: 4,
  // انتظام التداول: نصيب الجلسات الرقيقة (حجم صفر أو أقل من عُشر المتوسط)
  thinPass: 5, thinWarn: 15,
  // العائد/المخاطرة الحالي للخطة
  rrPass: 2, rrWarn: 1.5,
};

const W = { liquidity: 18, volatility: 14, movement: 14, edge: 14, holding: 10, gaps: 10, continuity: 8, rr: 7, pattern: 5 };
const POINTS = { pass: 1, warn: 0.5, unknown: 0.4, fail: 0 };

/* معايير الأساس شروط لازمة لا نقاط تُعوَّض بغيرها: سهم رقيق لا يُنقذه أن
 * تاريخه جيد، فلا تجد مشتريًا يوم الخروج. */
const GATES = ['liquidity', 'volatility', 'continuity', 'gaps'];

/**
 * الحكم بقواعد صريحة لا بمجموع نقاط. المجموع كان يُخفي الفرق: معايير الأساس
 * تُعطي نقاطًا ثابتة لمعظم الأسهم، فكان الوسيط 84 من 100 و107 من 131 «مناسبًا».
 *   غير مناسب: أي شرط أساسي راسب، أو الميزة التاريخية راسبة، أو مدة الاحتفاظ
 *             فوق 40 جلسة، أو الحركة راسبة بلا ميزة تعوّضها.
 *   مناسب:    الشروط الأساسية ناجحة (يُغتفر تحذير واحد) والحركة والميزة
 *             ومدة الاحتفاظ كلها ناجحة، والميزة بعيّنة كافية.
 *   غير ذلك:  مناسب بحذر.
 */
export function decide(items) {
  const st = (id) => items.find((i) => i.id === id)?.status;
  const gates = GATES.map(st);
  const gateFail = GATES.filter((id) => st(id) === 'fail');
  const gateWarn = gates.filter((x) => x === 'warn').length;
  /* سببان من نوعين مختلفين لا يصحّ خلطهما:
   *  بنيوي: السهم نفسه لا يصلح للسوينج (سيولة أو تذبذب أو فجوات أو مدة احتفاظ).
   *  طريقة: السهم قابل للتداول لكن خطة هذا التطبيق لا تنجح عليه تاريخيًا. */
  const structural = [];
  const method = [];
  gateFail.forEach((id) => structural.push(items.find((i) => i.id === id).label + ' راسب'));
  if (st('holding') === 'fail') structural.push('يحتاج أكثر من 40 جلسة لبلوغ الهدف (استثمار لا سوينج)');
  if (st('edge') === 'fail') method.push('خطّته خاسرة تاريخيًا على هذا السهم');
  if (st('movement') === 'fail' && st('edge') !== 'pass') method.push('حركته القصيرة لا تصبّ في صالح المشتري');
  const reasons = [...structural, ...method];

  let level;
  if (reasons.length) level = 'no';
  else if (gateWarn <= 1 && st('movement') === 'pass' && st('edge') === 'pass' && st('holding') === 'pass') level = 'yes';
  else level = 'caution';
  const kind = structural.length ? 'structural' : method.length ? 'method' : null;
  const verdict =
    level === 'yes' ? { level, label: 'مناسب للسوينج', tone: 'good' }
    : level === 'caution' ? { level, label: 'مناسب بحذر', tone: 'warn' }
    : kind === 'method'
      ? { level, kind, label: 'غير مناسب لخطة التطبيق', tone: 'bad',
          note: 'السهم نفسه قابل للتداول، لكن خطّة هذا التطبيق لم تنجح عليه تاريخيًا.' }
      : { level, kind, label: 'غير مناسب للسوينج', tone: 'bad' };
  return { verdict, blockers: reasons };
}

const med = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

function money(v) {
  if (v == null) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + ' مليار';
  if (v >= 1e6) return (v / 1e6).toFixed(1) + ' مليون';
  return (v / 1e3).toFixed(0) + ' ألف';
}

/** مقاييس تُقاس من الشموع مباشرة */
export function swingMetrics(bars, symbol) {
  const n = bars.length;
  const isEgx = /\.CA$/i.test(symbol || '');
  const last = bars[n - 1];

  const atrArr = atr(bars, 14);
  const atrNow = atrArr[atrArr.length - 1];
  const atrPct = atrNow && last.close ? (atrNow / last.close) * 100 : null;

  const tail = (k) => bars.slice(Math.max(0, n - k));
  const turnover = (b) => (b.volume || 0) * b.close;
  const adtv20 = mean(tail(20).map(turnover));

  // الجلسات الرقيقة في آخر 60
  const t60 = tail(60);
  const adtv60 = mean(t60.map(turnover)) || 0;
  const thin = t60.filter((b) => !(b.volume > 0) || turnover(b) < 0.1 * adtv60).length;
  const thinShare = t60.length ? (thin / t60.length) * 100 : null;

  // الفجوات الكبيرة خلال سنة
  const y = tail(251);
  let big = 0;
  for (let i = 1; i < y.length; i++) if (Math.abs(y[i].close / y[i - 1].close - 1) >= 0.1) big++;
  const bigShare = y.length > 1 ? (big / (y.length - 1)) * 100 : null;

  // أقصى ارتفاع وهبوط خلال 5 جلسات من إغلاق كل يوم (آخر 500 جلسة)
  const fav = [];
  const adv = [];
  const from = Math.max(0, n - 505);
  for (let i = from; i < n - 5; i++) {
    const e = bars[i].close;
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i + 1; j <= i + 5; j++) {
      lo = Math.min(lo, bars[j].low);
      hi = Math.max(hi, bars[j].high);
    }
    fav.push((hi - e) / e);
    adv.push((e - lo) / e);
  }
  const mf = med(fav);
  const ma = med(adv);

  return {
    isEgx,
    atrPct,
    adtv20,
    thinShare,
    bigShare,
    favMedianPct: mf != null ? mf * 100 : null,
    advMedianPct: ma != null ? ma * 100 : null,
    moveEdge: mf != null && ma ? mf / ma : null,
    sample: fav.length,
  };
}

/**
 * @param ctx { bars, symbol, plan, bt, row }
 *   plan: ناتج buildPlan، bt: ناتج backtestPlan، row: ناتج buildRow (الماسح)
 */
export function assessSwing({ bars, symbol, plan, bt, row }) {
  if (!bars || bars.length < 120) return { ok: false, reason: 'التاريخ أقصر من أن يُقيَّم' };
  const m = swingMetrics(bars, symbol);
  const T = THRESH;
  const items = [];
  const add = (id, label, status, value, text) => items.push({ id, label, status, value, text, weight: W[id], points: W[id] * POINTS[status] });

  /* 1) السيولة */
  if (!m.isEgx) {
    add('liquidity', 'السيولة', 'pass', null, 'عقود آجلة عالمية عالية السيولة، فلا قيد على حجم المركز.');
  } else {
    const v = m.adtv20;
    const cap = v * 0.01;
    const st = v >= T.liqPass ? 'pass' : v >= T.liqWarn ? 'warn' : 'fail';
    add('liquidity', 'السيولة', st, v,
      `متوسط التداول اليومي ${money(v)} جنيه، فالسقف المعقول للمركز نحو ${money(cap)} (1٪ منه). ` +
        (st === 'pass' ? `يسمح بدخول وخروج مريحين (المعيار: ${money(T.liqPass)} فأكثر).`
          : st === 'warn' ? `محدود (المعيار الجيد ${money(T.liqPass)}؛ دون ${money(T.liqWarn)} يُعدّ رقيقًا).`
          : `رقيق: دون ${money(T.liqWarn)} يصعب الخروج بسعر قريب من السعر الظاهر.`));
  }

  /* 2) التذبذب */
  {
    const a = m.atrPct;
    const st = a == null ? 'unknown' : a >= T.atrPassLo && a <= T.atrPassHi ? 'pass' : a >= T.atrWarnLo && a <= T.atrWarnHi ? 'warn' : 'fail';
    add('volatility', 'التذبذب اليومي', st, a,
      a == null ? 'غير متاح.'
        : `الحركة اليومية المعتادة (ATR) ${a.toFixed(1)}٪. ` +
          (st === 'pass' ? `ضمن النطاق الجيد (${T.atrPassLo}–${T.atrPassHi}٪): يكفي للوصول للهدف في أيام ولا يجعل الوقف ضيّقًا.`
            : a < T.atrWarnLo ? `أهدأ من أن يتحرك مسافة تغطي التكلفة في أيام (المعيار ${T.atrWarnLo}٪ فأكثر).`
            : a < T.atrPassLo ? `هادئ نسبيًا؛ الأهداف ستحتاج وقتًا أطول.`
            : a <= T.atrWarnHi ? `مرتفع؛ يلزم وقف واسع ومركز أصغر.`
            : `جامح (فوق ${T.atrWarnHi}٪): الوقف الواقعي بعيد جدًا.`));
  }

  /* 3) قابلية الحركة للاستغلال */
  {
    const e = m.moveEdge;
    const st = e == null ? 'unknown' : e >= T.moveEdgePass ? 'pass' : e >= T.moveEdgeWarn ? 'warn' : 'fail';
    add('movement', 'المكسب المعتاد مقابل الخسارة المعتادة', st, e,
      e == null ? 'غير متاح.'
        : `خلال 5 جلسات يرتفع السهم عادةً ${m.favMedianPct.toFixed(1)}٪ وينزل ${m.advMedianPct.toFixed(1)}٪ (النسبة ${e.toFixed(2)}). ` +
          (st === 'pass' ? `أفضل من وسيط السوق (${T.marketMoveEdgeMedian.toFixed(2)}).`
            : st === 'warn' ? `أضعف من وسيط السوق (${T.marketMoveEdgeMedian.toFixed(2)}) لكنها في صالح المشتري.`
            : `في الربع الأضعف من السوق (الوسيط ${T.marketMoveEdgeMedian.toFixed(2)}).`));
  }

  /* 4) ميزة الخطة تاريخيًا */
  {
    const ex = bt?.ok ? bt.expectancyR : null;
    const enough = !!bt?.ok && bt.enough;
    let st = 'unknown';
    if (ex != null) {
      st = !enough ? 'unknown' : ex >= T.edgePass ? 'pass' : ex >= T.edgeWarn ? 'warn' : 'fail';
    }
    add('edge', 'أداء الخطة على تاريخ السهم', st, ex,
      ex == null ? 'لا اختبار تاريخي كافٍ.'
        : `من ${bt.setups} خطة سابقة: عائد متوقّع ${ex >= 0 ? '+' : '−'}${Math.abs(ex).toFixed(2)} وحدة مخاطرة` +
          (!enough ? ' (عيّنة صغيرة فلا يُعتدّ به).'
            : st === 'pass' ? ` — أفضل من وسيط السوق (+${T.marketEdgeMedian.toFixed(2)}).`
            : st === 'warn' ? ` — دون وسيط السوق (+${T.marketEdgeMedian.toFixed(2)}).`
            : ' — خاسرة تاريخيًا.'));
  }

  /* 5) نافذة الاحتفاظ */
  {
    const t1 = bt?.ok ? bt.targets?.[0] : null;
    const bars1 = t1?.medianBars;
    const st = bars1 == null ? 'unknown' : bars1 <= T.holdPassHi ? 'pass' : bars1 <= T.holdWarnHi ? 'warn' : 'fail';
    add('holding', 'مدّة الاحتفاظ المعتادة', st, bars1,
      bars1 == null ? 'لا بيانات كافية عن الوقت لبلوغ الهدف.'
        : `وسيط ${bars1} جلسة لبلوغ الهدف الأول بعد الدخول. ` +
          (st === 'pass' ? (bars1 < T.holdLo ? 'أسرع من نافذة السوينج المعتادة (أقل من 3 جلسات): الهدف قريب جدًا من الدخول، فتأكد أنه يغطّي العمولة.' : 'داخل نافذة السوينج (3–20 جلسة).') : st === 'warn' ? 'أطول من السوينج المعتاد (20–40 جلسة).' : 'فوق 40 جلسة: استثمار متوسط الأجل لا سوينج.'));
  }

  /* 6) مخاطر الفجوات */
  {
    const g = m.bigShare;
    const st = g == null ? 'unknown' : g <= T.gapPass ? 'pass' : g <= T.gapWarn ? 'warn' : 'fail';
    add('gaps', 'مخاطر الفجوات', st, g,
      g == null ? 'غير متاح.'
        : `${g.toFixed(1)}٪ من جلسات آخر سنة تحرّك فيها السهم 10٪ أو أكثر. ` +
          (st === 'pass' ? 'نادرة؛ الوقف يُنفَّذ غالبًا قرب سعره.' : st === 'warn' ? 'متكرّرة نسبيًا؛ قد يُنفَّذ الوقف أبعد من سعره.' : 'كثيرة: الوقف قد لا يحميك، فالخسارة قد تتخطّاه.'));
  }

  /* 7) انتظام التداول */
  if (m.isEgx) {
    const t = m.thinShare;
    const st = t == null ? 'unknown' : t <= T.thinPass ? 'pass' : t <= T.thinWarn ? 'warn' : 'fail';
    add('continuity', 'انتظام التداول', st, t,
      t == null ? 'غير متاح.'
        : `${t.toFixed(0)}٪ من آخر 60 جلسة رقيقة (بلا حجم أو أقل من عُشر المعتاد). ` +
          (st === 'pass' ? 'يتداول بانتظام.' : st === 'warn' ? 'فيه أيام تجمّد.' : 'يتجمّد كثيرًا: قد لا تجد مشتريًا يوم تريد الخروج.'));
  } else {
    add('continuity', 'انتظام التداول', 'pass', null, 'عقود آجلة تتداول باستمرار.');
  }

  /* 8) العائد/المخاطرة الحالي */
  {
    const rr = plan?.ok ? plan.rr?.ideal ?? plan.rr?.confirmed : null;
    const st = rr == null ? 'unknown' : rr >= T.rrPass ? 'pass' : rr >= T.rrWarn ? 'warn' : 'fail';
    add('rr', 'العائد/المخاطرة الحالي', st, rr,
      rr == null ? 'لا خطة محسوبة الآن.'
        : `عائد/مخاطرة ${rr.toFixed(2)} للخطة الحالية. ` + (st === 'pass' ? 'مجزٍ.' : st === 'warn' ? 'مقبول.' : 'ضعيف: الهدف قريب من الوقف.'));
  }

  /* 9) نمط السلوك */
  add('pattern', 'وضوح نمط السلوك', 'unknown', null, 'يُقرأ من بصمة السلوك.');

  const score = Math.round(items.reduce((s, i) => s + i.points, 0));
  const { verdict, blockers } = decide(items);
  const level = verdict.level;

  /* التوقيت: هل فيه صفقة الآن؟ — سؤال منفصل */
  let timing;
  if (!plan?.ok) timing = { tone: 'bad', label: 'لا خطة الآن', text: 'تعذّر بناء خطة.' };
  else if (plan.direction !== 'long') {
    timing = { tone: 'bad', label: 'لا صفقة الآن', text: plan.standAside || 'البنية غير صاعدة.' };
  } else {
    const ed = plan.entryDistance;
    if (row?.isReal) timing = { tone: 'good', label: 'فرصة الآن', text: 'السعر عند مستوى مثبت الارتداد (منطقة قوية بمعيار الماسح — لم يثبت تاريخيًا أنها أفضل من غيرها).' };
    else if (ed?.inside) timing = { tone: 'good', label: 'فرصة الآن', text: 'السعر داخل منطقة الدخول.' };
    else if (ed?.sessions != null && ed.sessions <= 3) timing = { tone: 'warn', label: 'قريبة — انتظر', text: `منطقة الدخول على بُعد نحو ${Math.round(ed.sessions)} جلسة، انتظر وصول السعر لها.` };
    else timing = { tone: 'warn', label: 'بعيدة — لا صفقة قبل الوصول', text: ed?.sessions != null ? `منطقة الدخول على بُعد نحو ${Math.round(ed.sessions)} جلسة.` : 'لا منطقة دخول قريبة.' };
  }

  const bad = items.filter((i) => i.status === 'fail').map((i) => i.label);
  const good = items.filter((i) => i.status === 'pass' && i.id !== 'pattern').map((i) => i.label);
  const summary =
    (level === 'yes' ? 'تتوافر فيه معظم شروط السوينج'
      : level === 'caution' ? 'تتوافر فيه بعض الشروط لا كلّها'
      : verdict.kind === 'method' ? 'السهم نفسه قابل للتداول، لكن خطّة التطبيق لم تنجح عليه تاريخيًا'
      : 'لا تتوافر فيه شروط السوينج')
    + (good.length ? `. نقاط القوة: ${good.slice(0, 3).join('، ')}` : '')
    + (bad.length ? `. نقاط الضعف: ${bad.slice(0, 3).join('، ')}` : '')
    + '.';

  const caveats = [
    'المعايير إرشادية من الممارسة لا قوانين، وكل عتبة معروضة بجوار رقمها.',
    'الأرقام التاريخية مقيسة في فترة صاعدة عمومًا (ارتفع أكثر مما هبط 92٪ من الأسهم في 5 جلسات)، فهي متفائلة قليلًا؛ ولذلك قيست الميزة بوسيط السوق لا بالصفر.',
  ];
  return { ok: true, score, verdict, items, blockers, timing, summary, caveats, metrics: m, thresholds: T };
}

/** يُضاف نمط السلوك بعد حسابه (بصمة السلوك تُحسب منفصلةً وأثقل). يؤثر في الدرجة لا في الحكم */
export function withPattern(res, beh) {
  if (!res?.ok || !beh?.ok) return res;
  const it = res.items.find((i) => i.id === 'pattern');
  const c = beh.character;
  const exploitable = ['momentum', 'mean-revert', 'spike-faller', 'dip-buyable', 'momentum-weak', 'revert-weak'].includes(c.id);
  it.status = exploitable ? 'pass' : 'warn';
  it.text = `${c.label}: ${c.note}`;
  it.points = it.weight * POINTS[it.status];
  res.score = Math.round(res.items.reduce((s, i) => s + i.points, 0));
  return res;
}
