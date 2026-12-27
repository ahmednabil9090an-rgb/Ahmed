/*
 * مين أعلن إنه اشترى أو باع: عناوين «مباشر» عن المساهمين وأسهم الخزينة.
 *
 * الشركة تشتري أسهمها (خزينة)، أو مساهم يرفع حصته أو يخفضها. تُجمع من صفحة أخبار كل سهم
 * (tools/coupons.mjs يقرؤها أصلًا) إلى www/data/insiders.json.
 *
 * هذه معلومة لا إشارة: INSIDER_HISTORY نتيجة فحص الإعلانات المتاحة وقتها (ديسمبر 2026، أغلبها من 2026
 * وحدها، فالعيّنة صغيرة): شراء المساهمين لم يسبق السوق بعده، وشراء الخزينة سبقه بقليل بلا دلالة كافية.
 */

/** بعد 20 جلسة من الإعلان: n عدد الإعلانات، beat نسبة ما سبق السوق، x متوسط الفرق عن السوق ٪ */
export const INSIDER_HISTORY = {
  buy: { n: 28, beat: 32, x: -1.5 },
  treasury: { n: 30, beat: 60, x: 1.7 },
  sell: { n: 43, beat: 33, x: -3.1 },
};

export const INSIDER_LABEL = {
  buy: 'مساهم اشترى',
  sell: 'مساهم باع',
  tbuy: 'الشركة اشترت أسهمها',
  tplan: 'الشركة هتشتري أسهمها',
  tsell: 'الشركة باعت من أسهمها',
};

export const plainAr = (t) =>
  String(t || '')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069ـ]/g, '')
    .replace(/["«»“”'().،:]/g, ' ')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();

const NOT_TRADE =
  /اعدام|تخفيض راس|زياده راس|ينفي|تنفي|توضح|يوضح|رخصه|ارباح|اراضي|ارض |قطعه|الحدود السعريه|سندات|توريق|شركات مصريه|شركتين|مصنع|وحده |مبني|ترفض|عدم بيع|عرض شراء|مهله|شركات عقاريه|مشروعات (انفينيتي|القابضه)|تعتمد بيع|تكلف |عقد بيع|توافق علي بيع|فتنس/;

/** نوع الخبر من عنوانه: buy / sell / tbuy / tplan / tsell أو null */
export function classifyInsider(headline) {
  const n = plainAr(headline);
  if (NOT_TRADE.test(n)) return null;
  const buys = /(^| )(تشتري|يشتري|شراء|لشراء|بشراء|مشتريات)( |$)/.test(n);
  const sells = /(^| )(تبيع|يبيع|بيع|ببيع|لبيع)( |$)/.test(n);
  if (/خزينه/.test(n)) {
    if (sells) return 'tsell';
    if (/تقرر|يقرر|تعتزم|تقر |توافق|تدرس|لشراء|برنامج/.test(n) && !/تشتري/.test(n)) return 'tplan';
    return buys ? 'tbuy' : null;
  }
  if (!/حصت|ملكيت|مساهمت|سهم|اسهم|يتخارج|تتخارج/.test(n)) return null;
  const up = /(يرفع|ترفع|رفع|يزيد|تزيد|يعزز|تعزز|يضاعف|تضاعف).{0,14}(حصت|ملكيت|مساهمت)/.test(n);
  const down = /(يخفض|تخفض|خفض|يقلص|تقلص).{0,14}(حصت|ملكيت|مساهمت)|يتخارج|تتخارج/.test(n);
  const buy = up || (buys && !sells);
  const sell = down || (sells && !buys);
  return buy === sell ? null : buy ? 'buy' : 'sell';
}

const GENERIC = new Set(
  ('مصر المصري المصريه العربي العربيه الدولي الدوليه الوطنيه القابضه شركه للاستثمار الاستثمار للاستثمارات استثمار والتنميه للتنميه التنميه ' +
    'والتعمير للصناعات الصناعات للصناعه للتجاره والتجاره الماليه المالي العقاري العقاريه للاسكان الاسكان بنك جروب مجموعه المجموعه الاسلامي والاستثمار ' +
    'الحديثه العامه المتحده لخدمات خدمات')
    .split(' ')
);
/** أسماء شائعة في العناوين لا يحملها اسم السهم في القائمة */
const ALIASES = {
  AMOC: ['أموك'], RMDA: ['راميدا'], RREI: ['أليكو', 'إليكو'], UNIP: ['يونيباك', 'يونيفرسال'], GBCO: ['جي بي آي للنمو', 'جي بي أوتو'],
  DAPH: ['التعمير والاستشارات'], GMCI: ['جي إم سي'], ETRS: ['إيجيترانس'], PRCL: ['العامة لمنتجات الخزف'], CCRS: ['الخليجية للاستثمار العقاري', 'الخليجية الكندية'],
  EFID: ['ايديتا'], ISPH: ['إبن سينا فارما'],
};
const words = (t) => plainAr(t).split(/[ —/-]+/).filter((w) => w.length >= 3);
const bare = (w) => w.replace(/^(بال|وال|لل|ال|ب|ل|و)(?=.{3})/, '');

/**
 * هل الخبر عن أسهم هذه الشركة؟ صفحة أخبار السهم تضم أيضًا أخبار حصصها في شركات أخرى
 * («جدوى تخفض حصتها في يونيباك» يظهر عند جدوى): المقصود هو ما بعد آخر «في».
 * @param names أسماء السهم المعروفة
 */
export function isAbout(kind, headline, names) {
  const phrases = names.map(plainAr).filter((x) => x.length >= 4);
  const known = new Set(names.flatMap(words).filter((w) => !GENERIC.has(w)).map(bare));
  const generic = new Set(names.flatMap(words).map(bare));
  const n = plainAr(headline);
  let target = n;
  if (kind === 'buy' || kind === 'sell') {
    const at = n.lastIndexOf(' في ') >= 0 ? n.lastIndexOf(' في ') : /تخارج|سهم من /.test(n) ? n.lastIndexOf(' من ') : -1;
    const tail = at >= 0 ? n.slice(at + 4) : n;
    target = tail.replace(/^(حق اكتتاب|اسهم راسمال|راسمال|راس مال|اسهم)( |$)/, '');
    target = target.split(/ (?:الي|لصالح|بقيمه|بصفقه|عبر|ببيع|بشراء|ب \d|بـ|ب\d)/)[0];
  }
  if (phrases.some((x) => ` ${target} `.includes(` ${x} `))) return true;
  const w = words(target).map(bare);
  if (w.some((x) => known.has(x))) return true;
  // اسم كله كلمات عامة («القاهرة للإسكان»): يلزم تطابق كلمتين
  return known.size === 0 && w.filter((x) => generic.has(x)).length >= 2;
}

/**
 * أخبار سهم من «مباشر» ← قائمة إعلانات مرتّبة من الأحدث
 * @param items [{ id, date, headline }]
 * @param name  اسم السهم في القائمة
 */
export function parseInsiders(items, symbol, name) {
  const names = [name, ...(ALIASES[String(symbol).replace(/\.CA$/i, '').toUpperCase()] || [])].filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const it of items || []) {
    const t = String(it.headline || '').replace(/[\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
    let k = classifyInsider(t);
    if (!k || !it.date || !isAbout(k, t, names)) continue;
    // «مدينة مصر تشتري 36.5 مليون سهم»: الشركة نفسها هي المشتري
    if (k === 'buy' && /^\S+( \S+){0,4} تشتري /.test(plainAr(t)) && !/ في /.test(plainAr(t))) k = 'tbuy';
    const at = new Date(isNaN(+it.date) ? it.date : +it.date);
    if (isNaN(at)) continue;
    const d = at.toISOString().slice(0, 10);
    const key = it.id ? String(it.id) : d + plainAr(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ d, k, t, id: it.id || undefined });
  }
  return out.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
}

/** دمج القديم بالجديد: لا يضيع خبر خرج من الصفحة الأولى، ويُحذف ما مضى عليه أكثر من سنة */
export function mergeInsiders(old, fresh, today, keep = 14) {
  const byId = new Map();
  for (const r of [...(old || []), ...(fresh || [])]) byId.set(r.id ? String(r.id) : r.d + r.t, r);
  const limit = new Date(Date.parse(today) - 366 * 864e5).toISOString().slice(0, 10);
  return [...byId.values()].filter((r) => r.d >= limit).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)).slice(0, keep);
}

/** إعلانات سهم خلال آخر `days` يومًا */
export function insidersFor(data, symbol, { days = 120, now = new Date() } = {}) {
  const list = data?.items?.[String(symbol || '').toUpperCase()] || [];
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const from = day(now.getTime() - days * 864e5);
  const to = day(now.getTime()); // إعادة التشغيل تسأل عن يوم قديم: لا نريها إعلانات بعده
  return list.filter((r) => r.d >= from && r.d <= to);
}

let pending = null;
/** data/insiders.json أو النسخة المضمَّنة في الصفحة */
export function loadInsiders() {
  if (!pending) {
    pending = (async () => {
      if (typeof window !== 'undefined' && window.__INSIDERS__ !== undefined) return window.__INSIDERS__;
      try {
        const res = await fetch('data/insiders.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch {
        return null;
      }
    })();
  }
  return pending;
}
