/*
 * تدفّق الأموال: صافي شراء/بيع كل فئة مستثمرين (مصريين، عرب، أجانب — أفراد ومؤسسات).
 *
 * الأرقام تنشرها البورصة في ختام الجلسة (وفي الصباح لجزء منها)، وتعيد نشرها الصحف المالية
 * نصًّا. نقرأ مقالات جريدة حابي (tools/investorflow.mjs) لأنها تذكر الفئات الست كاملة،
 * ونحفظ الجلسات في data/investorflow.json (وفي النسخة المستقلة مضمَّنة: window.__INVESTORFLOW__).
 *
 * كل المبالغ هنا بالمليون جنيه، والموجب صافي شراء والسالب صافي بيع.
 */

import { normalizeDigits } from './coupons.js';

export const NATIONS = [
  { key: 'eg', name: 'مصريين', re: /المستثمرين\s*المصريين|المصريين/ },
  { key: 'ar', name: 'عرب', re: /المستثمرين\s*العرب|العرب/ },
  { key: 'fr', name: 'أجانب', re: /المستثمرين\s*الأجانب|الأجانب/ },
];

const AMOUNT_RE = /([\d][\d,]*(?:\.\d+)?)\s*(مليار|مليون|ألف|الف)\s*جنيه/g;
const DIR_RE = /(البيعي|البيع|بيع|الشرائي|الشراء|شراء)/g;
const IND_RE = /الأفراد|للأفراد|أفراد|الافراد/;
const INST_RE = /المؤسسات|للمؤسسات|مؤسسات/;

/** مبلغ ← مليون جنيه */
function toMillions(num, unit) {
  const v = parseFloat(String(num).replace(/,/g, ''));
  if (!isFinite(v)) return null;
  if (unit === 'مليار') return v * 1000;
  if (unit === 'ألف' || unit === 'الف') return v / 1000;
  return v;
}

/** «13,404 مليون» قد تكون فاصلة عشرية: القراءة البديلة إن وُجدت فاصلة */
function altMillions(num, unit) {
  const s = String(num);
  if (!/^\d+,\d+$/.test(s)) return null;
  return toMillions(s.replace(',', '.'), unit);
}

const signOf = (word) => (word == null ? 0 : /بيع/.test(word) ? -1 : 1);
const lastDir = (s) => { const m = [...s.matchAll(DIR_RE)]; return m.length ? m[m.length - 1][1] : null; };
const firstDir = (s) => { const m = s.match(new RegExp(DIR_RE.source)); return m ? m[1] : null; };
const near = (a, b) => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 0.005);

/**
 * فقرة فئة واحدة، مثل:
 * «وسيطر الاتجاه البيعي على تعاملات المستثمرين المصريين وسجلوا صافي بقيمة 16.136 مليون جنيه،
 *  بضغط من الأفراد الذين حققوا صافي بيع بقيمة 41.074 مليون جنيه، مقابل 24.938 مليون جنيه صافي شراء من المؤسسات.»
 * أول مبلغ = الإجمالي، والتاليان = الأفراد والمؤسسات. الصحف تخطئ أحيانًا في التسمية أو الاتجاه
 * («صافي بيع من الأفراد» مكررة)، فالتسمية من أول ذكر، والإشارات تُراجَع بأن الجزأين = الإجمالي.
 */
export function parseNationLine(line) {
  const amts = [...line.matchAll(AMOUNT_RE)].map((m) => ({ v: toMillions(m[1], m[2]), alt: altMillions(m[1], m[2]), at: m.index, end: m.index + m[0].length }));
  if (!amts.length || amts[0].v == null) return null;
  const [t, a, b] = amts;
  const totalSign = signOf(lastDir(line.slice(0, t.at))) || signOf(firstDir(line.slice(t.end, a ? a.at : undefined)));
  if (!totalSign) return null;
  let total = totalSign * t.v;
  if (!a || !b) return { total, ind: null, inst: null, ok: false };

  // التسمية: أول كلمة (أفراد/مؤسسات) بين الإجمالي والمبلغ الثالث تخص المبلغ الثاني
  const mid = line.slice(t.end, b.at);
  const iInd = mid.search(IND_RE), iInst = mid.search(INST_RE);
  const aIsInd = iInd >= 0 && (iInst < 0 || iInd < iInst) ? true : iInst >= 0 ? false : true;

  const sa = signOf(lastDir(line.slice(t.end, a.at))) || signOf(firstDir(line.slice(a.end, b.at))) || totalSign;
  const sb = signOf(firstDir(line.slice(b.end))) || signOf(lastDir(line.slice(a.end, b.at))) || totalSign;
  let pa = sa * a.v, pb = sb * b.v, ok = near(pa + pb, total), fixed = false;
  if (!ok) {
    // جرّب باقي الإشارات (والفاصلة العشرية إن وُجدت): إن وافق الإجمالي احتمال واحد فقط فهو الصحيح
    const vals = (x) => [x.v, ...(x.alt != null ? [x.alt] : [])];
    const fits = [];
    for (const tv of vals(t)) for (const av of vals(a)) for (const bv of vals(b))
      for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
        if (near(x * av + y * bv, totalSign * tv)) fits.push([totalSign * tv, x * av, y * bv]);
    if (fits.length === 1) { [total, pa, pb] = fits[0]; ok = fixed = true; }
  }
  const [ind, inst] = aIsInd ? [pa, pb] : [pb, pa];
  return ok ? { total, ind, inst, ok, fixed } : { total, ind: null, inst: null, ok: false };
}

/** اتجاه آخر فعل قبل موضع: −1 هبوط، +1 صعود */
function moveSign(s) {
  const m = [...s.matchAll(/(ارتفع|ارتفاع|صعد|صعود|زاد|ربح|مكاسب|تراجع|انخفض|انخفاض|هبط|هبوط|خسر|خسائر|فقد|يفقد)/g)];
  if (!m.length) return 0;
  return /تراجع|انخفض|انخفاض|هبط|هبوط|خسر|خسائر|فقد|يفقد/.test(m[m.length - 1][1]) ? -1 : 1;
}

/** «51,152.4» أو «51.152»: النقطة قبل ثلاث خانات بالضبط فاصل آلاف في بعض الأخبار لا كسر — المؤشر بعشرات الآلاف */
function indexLevel(raw) {
  return +(/^\d{1,3}\.\d{3}$/.test(raw) ? raw.replace('.', '') : raw.replace(/,/g, ''));
}

function parseIndices(text) {
  const out = {};
  const i30 = text.search(/EGX\s*30/);
  if (i30 >= 0) {
    const after = text.slice(i30, i30 + 220);
    const pct = after.match(/بنسبة\s*([\d.]+)\s*[%٪]/);
    const lvl = after.match(/مستوى\s*([\d,]+(?:\.\d+)?)\s*نقطة/);
    const sign = moveSign(text.slice(Math.max(0, i30 - 60), i30)) || moveSign(after.slice(0, pct ? pct.index : 40));
    out.egx30 = { pct: pct && sign ? sign * +pct[1] : null, level: lvl ? indexLevel(lvl[1]) : null };
  }
  // «وتراجع المؤشران EGX70 وEGX100 متساويا الأوزان بنسبة 0.98% و0.86% على الترتيب»
  const both = text.match(/EGX\s*70\s*و\s*EGX\s*100[^.\n]*?بنسبة\s*([\d.]+)\s*[%٪]\s*و\s*([\d.]+)\s*[%٪]/);
  if (both) {
    const sign = moveSign(text.slice(Math.max(0, both.index - 40), both.index));
    if (sign) { out.egx70 = { pct: sign * +both[1] }; out.egx100 = { pct: sign * +both[2] }; }
  } else {
    for (const [k, re] of [['egx70', /EGX\s*70/], ['egx100', /EGX\s*100/]]) {
      const i = text.search(re);
      if (i < 0) continue;
      const pct = text.slice(i, i + 160).match(/بنسبة\s*([\d.]+)\s*[%٪]/);
      const sign = moveSign(text.slice(Math.max(0, i - 40), i));
      if (pct && sign) out[k] = { pct: sign * +pct[1] };
    }
  }
  return out;
}

function parseMarket(text) {
  const m = {};
  const val = text.match(/تداولات\s*البورصة(?:\s*المصرية)?\s*([\d.,]+)\s*(مليار|مليون)\s*جنيه/) || text.match(/قيمة\s*(?:التداول|تداول)[^\d]{0,20}([\d.,]+)\s*(مليار|مليون)\s*جنيه/);
  if (val) m.value = toMillions(val[1], val[2]);
  const co = text.match(/على\s*(\d+)\s*شرك/);
  if (co) m.companies = +co[1];
  const tr = text.match(/من\s*خلال\s*([\d.,]+)\s*(ألف)?\s*عملي/);
  if (tr) m.trades = Math.round(parseFloat(tr[1].replace(/,/g, '')) * (tr[2] ? 1000 : 1));
  const up = text.match(/(?:ارتفعت|ارتفاع|صعدت|صعود)\s*(?:الأسعار\s*السوقية\s*)?(?:لأسهم\s*)?(\d+)\s*شرك/);
  const down = text.match(/(?:تراجعت|تراجع|انخفضت|انخفاض|هبطت|هبوط)\s*(?:الأسعار\s*السوقية\s*)?(?:لأسهم\s*)?(\d+)\s*شرك/);
  const flat = text.match(/(?:لم\s*تتغير|استقرت)\s*(?:الأسعار\s*السوقية\s*)?(?:أسعار\s*)?(?:لأسهم\s*)?(\d+)\s*شرك/);
  if (up) m.up = +up[1];
  if (down) m.down = +down[1];
  if (flat) m.flat = +flat[1];
  return m;
}

/** نوع المقال: ختام الجلسة (نُشر بعد 2:30 م بتوقيت القاهرة) أو منتصفها أو بدايتها */
export function sessionKind(title, text, time) {
  if (time && time >= '14:30') return 'close';
  const s = `${title || ''} ${String(text || '').slice(0, 400)}`;
  if (/منتصف/.test(s)) return 'midday';
  if (time || /الصباحية|استهلت|مستهل|بداية\s*تعاملات|الدقائق\s*الأولى/.test(s)) return 'morning';
  return 'close';
}

/**
 * مقال جلسة كامل (نص بفقرات مفصولة بأسطر) ← بيانات الجلسة، أو null إن لم يذكر صافي الفئات.
 * @param {{ title?: string, text: string, published: string }} art  published = ISO
 */
export function parseFlowArticle(art) {
  const text = normalizeDigits(art.text).replace(/[ \t]+/g, ' ');
  const flows = {};
  for (const line of text.split(/\n+/)) {
    if (!/صافي/.test(line) || !/المستثمرين|تعاملات/.test(line)) continue;
    // الفئة: أول جنسية تُذكر في الفقرة
    let best = null;
    for (const n of NATIONS) {
      const i = line.search(n.re);
      if (i >= 0 && (!best || i < best.i)) best = { n, i };
    }
    if (!best || flows[best.n.key]) continue;
    const f = parseNationLine(line);
    if (f) flows[best.n.key] = f;
  }
  const keys = Object.keys(flows);
  if (keys.length < 2) return null;
  // صافي السوق كله صفر: الناقصة (أو الوحيدة غير المتسقة) = سالب مجموع الاثنتين
  const others = (k) => -NATIONS.filter((n) => n.key !== k).reduce((s, n) => s + flows[n.key].total, 0);
  if (keys.length === 2) {
    const miss = NATIONS.find((n) => !flows[n.key]).key;
    flows[miss] = { total: 0, ind: null, inst: null, ok: false, inferred: true };
    flows[miss].total = others(miss);
  } else {
    const sum = NATIONS.reduce((s, n) => s + flows[n.key].total, 0);
    const gross = NATIONS.reduce((s, n) => s + Math.abs(flows[n.key].total), 0);
    const bad = NATIONS.filter((n) => !flows[n.key].ok);
    if (Math.abs(sum) > Math.max(0.05, gross * 0.01) && bad.length === 1) {
      flows[bad[0].key] = { total: others(bad[0].key), ind: null, inst: null, ok: false, inferred: true };
    }
  }
  const time = cairoTime(art.published);
  return {
    date: cairoDay(art.published),
    time,
    kind: sessionKind(art.title, text, time),
    indices: parseIndices(text),
    ...parseMarket(text),
    flows,
  };
}

const cairoDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(iso));
const cairoTime = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

const KIND_RANK = { morning: 0, midday: 1, close: 2 };

/** أحدث جلسة للعرض: ختام اليوم، أو آخر قراءة خلال اليوم لو أحدث من آخر ختام */
export function latestFlow(data) {
  const list = (data?.sessions || []).slice().sort((a, b) => (a.date + KIND_RANK[a.kind] + a.time < b.date + KIND_RANK[b.kind] + b.time ? 1 : -1));
  return list[0] || null;
}

/** ختام آخر n جلسات حتى تاريخ (شامل) */
export function lastCloses(data, n, untilDate) {
  return (data?.sessions || [])
    .filter((s) => s.kind === 'close' && (!untilDate || s.date <= untilDate))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, n);
}

/** مجموع صافي كل فئة على جلسات */
export function sumFlows(sessions) {
  const out = {};
  for (const n of NATIONS) {
    let total = 0, ind = 0, inst = 0, partsOk = true;
    for (const s of sessions) {
      const f = s.flows?.[n.key];
      if (!f) { partsOk = false; continue; }
      total += f.total;
      if (f.ok) { ind += f.ind; inst += f.inst; } else partsOk = false;
    }
    out[n.key] = { total, ind: partsOk ? ind : null, inst: partsOk ? inst : null };
  }
  return out;
}

/** إجمالي الأفراد مقابل المؤسسات (كل الجنسيات) — null لو جزء ناقص */
export function byType(session) {
  let ind = 0, inst = 0;
  for (const n of NATIONS) {
    const f = session?.flows?.[n.key];
    if (!f?.ok) return null;
    ind += f.ind; inst += f.inst;
  }
  return { ind, inst };
}

let pending = null;
/** data/investorflow.json أو النسخة المضمَّنة في الصفحة */
export function loadInvestorFlow() {
  if (!pending) {
    pending = (async () => {
      if (typeof window !== 'undefined' && window.__INVESTORFLOW__ !== undefined) return window.__INVESTORFLOW__;
      try {
        const res = await fetch('data/investorflow.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch {
        pending = null;
        return null;
      }
    })();
  }
  return pending;
}
