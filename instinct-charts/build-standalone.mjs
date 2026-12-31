#!/usr/bin/env node
/*
 * يبني نسخة واحدة مستقلة من التطبيق في ملف HTML واحد.
 *
 * الغرض: رابط يُفتح مباشرة بلا خادم ولا تثبيت. ولأن الصفحة المنشورة لا
 * تستطيع مخاطبة مزوّد البيانات (قيود المتصفح)، تُحزَم لقطة من الشموع
 * داخل الملف — فالأسعار ثابتة عند لحظة البناء، وهذا موضّح في الصفحة.
 *
 * التشغيل: شغّل الخادم ثم:  node build-standalone.mjs [port]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.join(__dirname, 'www');
const PORT = process.argv[2] || 8099;

/* ------------------------------------------------------------------ */
/* 1) تجميع الوحدات في ملف واحد                                         */
/* ------------------------------------------------------------------ */

/**
 * الوحدات تستخدم import/export، والصفحة الواحدة لا تملك ملفات منفصلة
 * لتستوردها. نلفّ كل وحدة في دالة تُرجع صادراتها، ونحوّل كل import إلى
 * قراءة من سجلّ الوحدات — فتبقى الأسماء معزولة ولا تتصادم.
 */
function bundleModule(name, source) {
  const deps = [];
  let body = source;

  // import * as N from './x.js'
  body = body.replace(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s+['"]\.\/([\w.-]+)['"];?\s*$/gm, (_, ns, file) => {
    deps.push(`  const ${ns} = __m['${file}'];`);
    return '';
  });

  // import { a, b as c } from './x.js'   (قد يمتد على عدة أسطر)
  body = body.replace(
    /^\s*import\s+\{([^}]+)\}\s+from\s+['"]\.\/([\w.-]+)['"];?\s*$/gms,
    (_, names, file) => {
      const clean = names
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean)
        .map((n) => n.replace(/\s+as\s+/, ': '))
        .join(', ');
      deps.push(`  const { ${clean} } = __m['${file}'];`);
      return '';
    }
  );

  // جمع الأسماء المُصدَّرة ثم إزالة الكلمة المفتاحية
  const exported = [];
  body = body.replace(/^\s*export\s+(async\s+)?(function|class|const|let|var)\s+(\w+)/gm, (m, a, kind, id) => {
    exported.push(id);
    return m.replace(/export\s+/, '');
  });

  // export { a, b as c };
  body = body.replace(/^\s*export\s+\{([^}]+)\};?\s*$/gm, (_, names) => {
    names
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
      .forEach((n) => exported.push(n.split(/\s+as\s+/).pop().trim()));
    return '';
  });

  if (/^\s*export\s/m.test(body)) {
    throw new Error(`صيغة تصدير غير مدعومة في ${name}:\n` + body.match(/^\s*export\s.*$/m)[0]);
  }

  return `__m['${name}'] = (() => {
${deps.join('\n')}
${body}
  return { ${exported.join(', ')} };
})();`;
}

const read = (f) => fs.readFileSync(path.join(WWW, 'js', f), 'utf8');

/** بديل طبقة النظام: لا وجود لها خارج تطبيق الهاتف */
const NATIVE_STUB = `
const isNative = false;
const platform = 'web';
async function hydrateStorage() {}
function mirrorStorage() {}
async function prepareNotifications() { return false; }
async function notify() { return false; }
function tap() {}
function buzz() {}
function applyStatusBar() {}
function hideSplash() {}
function onResume(fn) { document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); }); }
function onBackButton() {}
function onNetworkChange(fn) { fn(navigator.onLine); }
async function share() { return false; }
export { isNative, platform, hydrateStorage, mirrorStorage, prepareNotifications, notify, tap, buzz, applyStatusBar, hideSplash, onResume, onBackButton, onNetworkChange, share };
`;

/** طبقة بيانات تقرأ من اللقطة المحزومة بدل الشبكة */
const DATA_API = `
import { normalizeAr } from './symbols.js';
import { unpackBars } from './packbars.js';

const SNAP = window.__SNAPSHOT__ || { series: {}, quotes: {}, builtAt: 0 };

/* كل سلسلة مخزَّنة كنصّ JSON مستقل، ولا تُفكّ إلا حين تُفتح أداتها.
 *
 * كانت اللقطة كلها تُفكّ دفعةً واحدة عند الإقلاع — ملايين الأرقام ومئات
 * الآلاف من المصفوفات — فكانت صفحة الملف الواحد تتجاوز حدّ الذاكرة على
 * آيفون فيقتلها النظام وتظهر بيضاء. الآن لا يُفكّ عند الإقلاع إلا جدول
 * نصوص، وتُفكّ السلسلة عند الحاجة وتُحفظ مفكوكة لما بعدها. */
const parsed = new Map();

function get(symbol, tf) {
  const key = symbol + '|' + tf;
  if (parsed.has(key)) return parsed.get(key);
  const raw = SNAP.series[key];
  if (!raw) return null;
  const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
  // الشموع محزومة بفروق بالأساس ٣٦ — انظر packbars.js
  const out = { meta: s.m, bars: unpackBars(s.p), snapshot: true };
  parsed.set(key, out);
  return out;
}

export const api = {
  isNative: false,
  platform: 'web',

  async chart(symbol, tf) {
    const d = get(symbol, tf);
    if (d) return d;
    /* الفريم غير محفوظ في اللقطة (الدقائق مثلًا): يُعرض اليومي مع تنبيه صريح
     * بدل شموع يومية تحت عنوان «ساعة» أو «15 دقيقة». */
    const daily = get(symbol, '1d');
    if (!daily) throw new Error('هذه الأداة غير متاحة في النسخة المحزومة');
    if (tf === '1d') return daily;
    return {
      ...daily,
      meta: {
        ...daily.meta,
        resolutionNote: 'هذا الفريم غير محفوظ في النسخة المحزومة — المعروض شموع يومية. المتاح هنا: ساعة، 4 ساعات، يومي، أسبوعي',
      },
    };
  },

  async multi(symbol, tfs) {
    const out = {};
    for (const tf of tfs) {
      const d = get(symbol, tf);
      if (d) out[tf] = d;
      else out[tf] = { error: 'غير متاح' };
    }
    return out;
  },

  /* تُقرأ من جدول خفيف مستقل: قائمة المتابعة لا تحتاج تاريخ الأداة، وكان
   * بناؤها يفكّ سلسلة كل سهم كاملةً لمجرّد قراءة سعره. */
  async quotes(symbols) {
    return symbols.map((s) => SNAP.quotes[s] || { symbol: s, error: 'غير متاح' });
  },

  async search(q) {
    const n = normalizeAr(q);
    return Object.keys(SNAP.series)
      .map((k) => k.split('|')[0])
      .filter((s, i, a) => a.indexOf(s) === i)
      .filter((s) => normalizeAr(s).includes(n))
      .slice(0, 10)
      .map((s) => ({ symbol: s, name: s, exchange: 'لقطة محزومة' }));
  },
};
`;

const MODULES = [
  ['native.js', NATIVE_STUB],
  ['store.js', read('store.js')],
  ['indicators.js', read('indicators.js')],
  ['liquidity.js', read('liquidity.js')],
  ['moneyflow.js', read('moneyflow.js')],
  ['ict.js', read('ict.js')],
  ['flowzones.js', read('flowzones.js')],
  ['trendlines.js', read('trendlines.js')],
  ['confluence.js', read('confluence.js')],
  ['strategy.js', read('strategy.js')],
  ['trend.js', read('trend.js')],
  ['vprofile.js', read('vprofile.js')],
  ['behavior.js', read('behavior.js')],
  ['waves.js', read('waves.js')],
  ['fundamentals.js', read('fundamentals.js')],
  ['replay.js', read('replay.js')],
  ['chart.js', read('chart.js')],
  ['backtest.js', read('backtest.js')],
  ['swing.js', read('swing.js')],
  ['scanner.js', read('scanner.js')],
  ['alerts.js', read('alerts.js')],
  ['symbols.js', read('symbols.js')],
  ['packbars.js', read('packbars.js')],
  ['marketindex.js', read('marketindex.js')],
  ['weather.js', read('weather.js')],
  ['accum.js', read('accum.js')],
  ['range.js', read('range.js')],
  ['fairvalue.js', read('fairvalue.js')],
  ['fundadata.js', read('fundadata.js')],
  ['lme.js', read('lme.js')],
  ['picks.js', read('picks.js')],
  ['trading.js', read('trading.js')],
  ['coupons.js', read('coupons.js')],
  ['insiders.js', read('insiders.js')],
  ['investorflow.js', read('investorflow.js')],
  ['api.js', DATA_API],
  ['app.js', read('app.js')],
];

/* كل وحدة يستوردها أي ملف يجب أن تكون في القائمة. نسيان واحدة يكسر الصفحة المنشورة كلها
 * عند الإقلاع (حدث مع trading.js)، فيُرفض البناء هنا بدل أن يُنشر ملف معطوب. */
{
  const order = new Map(MODULES.map(([n], i) => [n, i]));
  for (const [name, src] of MODULES) {
    for (const m of src.matchAll(/from\s+['"]\.\/([\w.-]+)['"]/g)) {
      if (!order.has(m[1])) throw new Error(`${name} يستورد ${m[1]} وهو غير مدرج في MODULES`);
      // الوحدة تفكّ استيرادها عند تشغيلها، فيجب أن تسبقها وحدتها المستوردة في القائمة
      if (order.get(m[1]) > order.get(name)) throw new Error(`${name} يستورد ${m[1]} وهو مُدرج بعده في MODULES`);
    }
  }
}

const bundled = MODULES.map(([n, src]) => bundleModule(n, src)).join('\n\n');

/* ------------------------------------------------------------------ */
/* 2) جلب لقطة البيانات                                                 */
/* ------------------------------------------------------------------ */

const { MARKETS, MARKET_INDEX, isChartOnly } = await import(path.join(WWW, 'js', 'symbols.js'));
const { packBars, unpackBars, assertRoundTrip } = await import(path.join(WWW, 'js', 'packbars.js'));
const { buildEqualWeightIndex, breadthHistory, ANCHOR_TIME } = await import(path.join(WWW, 'js', 'marketindex.js'));
// المؤشر محسوب لا مجلوب، فيُستثنى من دورة الجلب
const symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol))
  .filter((s) => s !== MARKET_INDEX);

const round = (v) => (Math.abs(v) >= 100 ? +v.toFixed(2) : +v.toFixed(4));
const series = {};
const quotes = {};
let fetched = 0;
let failed = 0;

async function grab(symbol, tf, keep) {
  try {
    const res = await fetch(
      `http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(symbol)}&tf=${tf}`
    );
    const d = await res.json();
    if (d.error || !d.bars || d.bars.length < 30) throw new Error(d.error || 'بيانات قليلة');
    const bars = d.bars
      .slice(-keep)
      .map((b) => ({ ...b, open: round(b.open), high: round(b.high), low: round(b.low), close: round(b.close) }));

    // لقطة فيها خطأ حزم لا تُنشر
    assertRoundTrip(bars, `${symbol} ${tf}`);

    /* كنصّ لا ككائن: الصفحة تفكّ السلسلة عند فتح أداتها لا عند الإقلاع،
     * فلا تتكدّس اللقطة كلها في الذاكرة دفعة واحدة. */
    series[`${symbol}|${tf}`] = JSON.stringify({ m: d.meta, p: packBars(bars) });

    // جدول خفيف لقائمة المتابعة: لا يحتاج تاريخ الأداة
    if (tf === '1d') {
      quotes[symbol] = {
        symbol,
        name: d.meta.name,
        currency: d.meta.currency,
        price: d.meta.price,
        changePercent: d.meta.changePercent,
        spark: bars.slice(-40).map((b) => round(b.close)),
      };
    }
    fetched++;
    return true;
  } catch (e) {
    failed++;
    console.log(`  تعذّر ${symbol} ${tf}: ${e.message}`);
    return false;
  }
}

// أحداث رأس المال أولًا: حدث جديد لم يعدّله المزوّد يرسم القمم والقنوات في غير مكانها. وفشل الفحص يُبقي الملف السابق
{
  const r = spawnSync(process.execPath, [path.join(WWW, '..', 'tools', 'corpactions.mjs'), '--port', String(PORT)], { encoding: 'utf8', timeout: 120000 });
  console.log((r.stdout || '').trim() || `تعذّر فحص أحداث رأس المال: ${(r.stderr || '').trim().split('\n').pop()}`);
}

console.log(`جلب لقطة لـ ${symbols.length} أداة...`);
async function grabAll(s) {
  /* التاريخ اليومي كله كما يعطيه الخادم (نحو عشر سنوات). كان 1100 جلسة، لكن سجل
   * السهم («وصل لهدفه كام مرة») وقوائم الفرص تُحسب من التاريخ المتاح، فكانت النسخة
   * المحزومة تختار أسهمًا غير التي يختارها الخادم لنفس اليوم. أرقام واحدة في الاثنين. */
  await grab(s, '1d', 2600);
  await grab(s, '1wk', 220);
  /* فريمات داخل اليوم: المعادن من مزوّدها، والأسهم المصرية من بثّ الشارت
   * (tvchart.js) — كانت تُترك فيعرض فريم الساعة شموعًا يومية. 500 ساعة
   * ≈ 100 جلسة، و400 شمعة أربع ساعات ≈ 200 جلسة. */
  if (/=F$/.test(s) || s === 'COPA.L' || /\.CA$/i.test(s)) {
    await grab(s, '1h', 500);
    await grab(s, '4h', 400);
  }
}
// خمسة أسهم معًا: الخادم يخزّن ويعيد المحاولة، فلا يزيد الضغط على المزوّد عمّا يفعله بناء المؤشر
{
  const queue = [...symbols];
  await Promise.all(Array.from({ length: 5 }, async () => { while (queue.length) await grabAll(queue.shift()); }));
}
console.log(`تم: ${fetched} سلسلة، فشل ${failed}`);

/* المؤشر المحسوب: يُبنى بعد جلب الأسهم لأنه مشتقّ منها لا مجلوب.
 * مؤشرات البورصة الرسمية غير متاحة — EGX 30 بقيمة اليوم بلا تاريخ،
 * و 70 و 100 لا أثر لهما في أي مصدر — فهذا بديل صريح لا بديلٌ عنها. */
{
  const members = symbols
    .filter((s) => /\.CA$/i.test(s) && !isChartOnly(s))
    .map((s) => {
      const raw = series[`${s}|1d`];
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return { symbol: s, bars: unpackBars(parsed.p) };
    })
    .filter(Boolean);

  const idx = buildEqualWeightIndex(members, { anchorTime: ANCHOR_TIME });
  if (idx.ok) {
    const bars = idx.bars.slice(-1100);
    assertRoundTrip(bars, MARKET_INDEX);
    const lastB = bars[bars.length - 1];
    const prevB = bars[bars.length - 2];
    const meta = {
      symbol: MARKET_INDEX,
      name: 'مؤشر السوق — متساوي الأوزان',
      currency: 'نقطة',
      price: lastB.close,
      changePercent: prevB ? ((lastB.close - prevB.close) / prevB.close) * 100 : null,
      computed: true,
      members: idx.members,
      // اتّساع السوق جلسةً بجلسة: مقياس «طقس السوق»
      breadth: breadthHistory(members),
      note: 'محسوب من ' + idx.symbols + ' سهمًا في هذه القائمة — ليس مؤشر البورصة الرسمي',
    };
    series[`${MARKET_INDEX}|1d`] = JSON.stringify({ m: meta, p: packBars(bars) });
    quotes[MARKET_INDEX] = {
      symbol: MARKET_INDEX,
      name: meta.name,
      currency: meta.currency,
      price: meta.price,
      changePercent: meta.changePercent,
      spark: bars.slice(-40).map((b) => round(b.close)),
    };
    console.log(`المؤشر المحسوب: ${bars.length} جلسة من ${idx.symbols} سهمًا، آخر قيمة ${lastB.close}`);
  } else {
    console.log('تعذّر بناء المؤشر:', idx.reason);
  }
}

/* ------------------------------------------------------------------ */
/* 3) تركيب الصفحة                                                      */
/* ------------------------------------------------------------------ */

let html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(WWW, 'styles.css'), 'utf8');
const lwc = fs.readFileSync(
  path.join(WWW, 'vendor', 'lightweight-charts.standalone.production.js'),
  'utf8'
);

// الخط من Google Fonts بدل الملفات المحلية
html = html.replace(
  /<link rel="stylesheet" href="fonts\/plex-arabic\.css" \/>/,
  '<link rel="preconnect" href="https://fonts.googleapis.com" />\n' +
    '    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />\n' +
    '    <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet" />'
);
/* لا وجود لملفات منفصلة في صفحة واحدة، لكن الأيقونة لا تُحذف بل تُضمَّن:
 * «إضافة إلى الشاشة الرئيسية» على آيفون هي السبيل الوحيد لتشغيل البرنامج
 * كتطبيق هناك بلا ماك، وبلا أيقونة يضع النظام لقطة من الصفحة مكانها. */
const iconData =
  'data:image/png;base64,' +
  fs.readFileSync(path.join(WWW, 'icons', 'icon-192.png')).toString('base64');
html = html.replace(
  /<link rel="icon"[^>]*>/,
  `<link rel="icon" href="${iconData}" />`
);
html = html.replace(
  /<link rel="apple-touch-icon"[^>]*>/,
  `<link rel="apple-touch-icon" href="${iconData}" />`
);
html = html.replace(/\s*<link rel="manifest"[^>]*>/, '');
html = html.replace(
  /<link rel="stylesheet" href="styles\.css" \/>/,
  `<style>\n${css}\n</style>`
);
html = html.replace(
  /<script src="vendor\/lightweight-charts\.standalone\.production\.js"><\/script>/,
  `<script>${lwc}</script>`
);

html = html.replace(/<title>[^<]*<\/title>/, '<title>بلبل فيو</title>');

const builtAt = new Date().toISOString();
// ترتيب القائمة مهما كان ترتيب وصول الردود
const rank = new Map([...symbols, MARKET_INDEX].map((s, i) => [s, i]));
const byKey = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => rank.get(a[0].split('|')[0]) - rank.get(b[0].split('|')[0])));
const snapshot = JSON.stringify({ builtAt, series: byKey(series), quotes: byKey(quotes) });
// القوائم المالية مضمَّنة في الصفحة: القيمة العادلة تُحسب بلا شبكة
const fundaPath = path.join(WWW, 'data', 'fundamentals.json');
const funda = fs.existsSync(fundaPath) ? fs.readFileSync(fundaPath, 'utf8') : 'null';
// الكوبونات القادمة (tools/coupons.mjs): تنبيه قبل تخفيض السعر بقيمتها
const couponsPath = path.join(WWW, 'data', 'coupons.json');
const couponsJson = fs.existsSync(couponsPath) ? fs.readFileSync(couponsPath, 'utf8') : 'null';
// تدفّق الأموال حسب فئة المستثمر (tools/investorflow.mjs)
const iflowPath = path.join(WWW, 'data', 'investorflow.json');
const iflowJson = fs.existsSync(iflowPath) ? fs.readFileSync(iflowPath, 'utf8') : 'null';
// إعلانات المساهمين وأسهم الخزينة (tools/coupons.mjs)
const insidersPath = path.join(WWW, 'data', 'insiders.json');
const insidersJson = fs.existsSync(insidersPath) ? fs.readFileSync(insidersPath, 'utf8') : 'null';
const picksPath = path.join(WWW, 'data', 'picks.json');
const picksJson = fs.existsSync(picksPath) ? fs.readFileSync(picksPath, 'utf8') : 'null';

// شريط يوضّح أن الأسعار لقطة ثابتة
const banner = `
    <div class="snapshot-note">
      📦 نسخة تجريبية ببيانات محفوظة بتاريخ <b id="snap-date"></b> — الأسعار ثابتة ولا تتحدّث.
      للأسعار الحيّة شغّل النسخة الكاملة على جهازك.
      <button class="snapshot-x" onclick="this.parentElement.remove();window.dispatchEvent(new Event('resize'))">✕</button>
    </div>`;
html = html.replace('<main class="layout">', `${banner}\n    <main class="layout">`);

const extraCss = `
.snapshot-note {
  position: relative;
  background: color-mix(in srgb, var(--gold) 18%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--gold) 40%, transparent);
  color: var(--text);
  font-size: 10.5px;
  padding: 3px 26px 3px 14px;
  text-align: center;
  line-height: 1.5;
}
.snapshot-x {
  position: absolute;
  inset-inline-end: 6px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: 0;
  color: var(--muted);
  font-size: 13px;
  cursor: pointer;
  padding: 2px 6px;
}
@media (max-width: 820px) {
  .snapshot-note { font-size: 10.5px; padding: 5px 24px 5px 10px; }
  .layout { height: calc(100% - var(--header) - 30px - env(safe-area-inset-top)); }
}
`;
html = html.replace('</style>', `${extraCss}\n</style>`);

html = html.replace(
  /<script type="module" src="js\/app\.js"><\/script>/,
  `<script id="snapshot-data" type="application/json">${snapshot.replace(/</g, '\\u003c')}</script>
    <script id="funda-data" type="application/json">${funda.replace(/</g, '\\u003c')}</script>
    <script id="picks-data" type="application/json">${picksJson.replace(/</g, '\\u003c')}</script>
    <script id="coupons-data" type="application/json">${couponsJson.replace(/</g, '\\u003c')}</script>
    <script id="insiders-data" type="application/json">${insidersJson.replace(/</g, '\\u003c')}</script>
    <script id="iflow-data" type="application/json">${iflowJson.replace(/</g, '\\u003c')}</script>
    <script>
      window.__SNAPSHOT__ = JSON.parse(document.getElementById('snapshot-data').textContent);
      window.__FUNDA__ = JSON.parse(document.getElementById('funda-data').textContent);
      window.__PICKS__ = JSON.parse(document.getElementById('picks-data').textContent);
      window.__COUPONS__ = JSON.parse(document.getElementById('coupons-data').textContent);
      window.__INSIDERS__ = JSON.parse(document.getElementById('insiders-data').textContent);
      window.__INVESTORFLOW__ = JSON.parse(document.getElementById('iflow-data').textContent);
      const __m = {};
${bundled}
      /* التاريخ وحده يوحي بأن آخر شمعة إغلاق نهائي. فإن بُنيت اللقطة أثناء
         جلسة البورصة (الأحد–الخميس، ١٠:٠٠–١٤:٣٠ بتوقيت القاهرة) يُكتب الوقت
         وأن الجلسة لم تُغلق، فتُقرأ شمعة اليوم على أنها جزئية. */
      {
        const at = new Date(window.__SNAPSHOT__.builtAt);
        const cairo = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Cairo', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
        }).formatToParts(at);
        const part = (t) => cairo.find((x) => x.type === t)?.value;
        const mins = +part('hour') * 60 + +part('minute');
        const tradingDay = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'].includes(part('weekday'));
        const open = tradingDay && mins >= 10 * 60 && mins < 14 * 60 + 30;
        const el = document.getElementById('snap-date');
        el.textContent =
          at.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }) +
          ' الساعة ' + part('hour') + ':' + part('minute') +
          (open ? ' — الجلسة لم تُغلق بعد، وشمعة اليوم جزئية' : '');
        if (open) el.style.color = 'var(--gold)';
      }
    </script>`
);

const out = path.join(__dirname, 'standalone.html');
fs.writeFileSync(out, html);
const mb = (fs.statSync(out).size / 1024 / 1024).toFixed(2);
console.log(`\nالناتج: ${out}  (${mb} ميجابايت)`);
