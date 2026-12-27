/* نقطة التشغيل: تربط البيانات والتحليل والرسم والواجهة */

import { api } from './api.js';
import {
  MARKETS,
  describe,
  displayName,
  DEFAULT_WATCHLIST,
  isAllowed,
  normalizeAr,
  MARKET_INDEX,
  recommendable,
  bankExclusionNote,
} from './symbols.js';
import { analyze } from './ict.js';
import { findConfluence } from './confluence.js';
import { analyzeLiquidity, formatActivity, compactNumber } from './liquidity.js';
import { backtestPlan, proximityLabel, MIN_SAMPLE } from './backtest.js';
import { scanAll, SORTS, buildRow, pickNearTrades, nearTrade, NEAR, NEAR_HISTORY, sessionsAr, zoneTrade, roundSmart } from './scanner.js';
import { loadCoupons, couponFor, arDay, nextSession, egxSessionsBetween, withDividends } from './coupons.js';
import { accumAt, accumSeries, marketReturns, ACCUM_HISTORY, CONFIRM } from './accum.js';
import { expectedRange, touchOdds, RANGE_COVER } from './range.js';
import { loadInsiders, insidersFor, INSIDER_LABEL, INSIDER_HISTORY } from './insiders.js';
import { loadInvestorFlow, latestFlow, lastCloses, sumFlows, byType, NATIONS } from './investorflow.js';
import { studyBehavior } from './behavior.js';
import { liquidityWaves, WAVE_READ, shortAmount } from './waves.js';
import { isLme, LME_SYMBOL } from './lme.js';
import { marketWeather, chaseCheck, breakdownCheck, marketDropCheck, soloDropCheck, sessionClose, sessionLive, REGIME, REGIME_HISTORY, CHASE_HISTORY, BREAKDOWN_HISTORY, CLOSE_HISTORY, SOLO_HISTORY } from './weather.js';
import { computeFundamentals, hasInput } from './fundamentals.js';
import { estimateFairValue } from './fairvalue.js';
import { assessSwing, withPattern } from './swing.js';
import { loadFundamentalsData } from './fundadata.js';
import { loadPicksData, pickMetrics, picksAgeDays, scenarios } from './picks.js';
import { DEFAULT_SETTINGS, sizePosition, openTrade, trackTrade, closeTrade, journalStats } from './trading.js';
import { analyzeMoneyFlow } from './moneyflow.js';
import { buildPlan, roundPrice, labelBias } from './strategy.js';
import { activeFlowZones } from './flowzones.js';
import { findTrendlines } from './trendlines.js';
import { ChartManager, renderSubPanes, renderPriceOverlays, renderTrendOverlay } from './chart.js';
import * as Ind from './indicators.js';
import { Replay } from './replay.js';
import * as Alerts from './alerts.js';
import * as Native from './native.js';
import { load, save } from './store.js';

/* ------------------------------------------------------------------ */
/* الحالة                                                               */
/* ------------------------------------------------------------------ */

const TIMEFRAMES = [
  { id: '1m', label: 'د1' },
  { id: '5m', label: 'د5' },
  { id: '15m', label: 'د15' },
  { id: '30m', label: 'د30' },
  { id: '1h', label: 'س1' },
  { id: '4h', label: 'س4' },
  { id: '1d', label: 'يومي' },
  { id: '1wk', label: 'أسبوعي' },
  { id: '1mo', label: 'شهري' },
];

/** اسم الفريم في جملة: «على فريم الساعة» */
const TF_SPOKEN = { '1m': 'الدقيقة', '5m': 'الـ 5 دقايق', '15m': 'الربع ساعة', '30m': 'النص ساعة', '1h': 'الساعة', '4h': 'الـ 4 ساعات', '1d': 'اليومي', '1wk': 'الأسبوعي', '1mo': 'الشهري' };

const LAYERS = [
  { id: 'trendlines', label: '📐 رسمة الترند (قنوات وخطوط)' },
  { id: 'confluence', label: '⭐ نقاط الالتقاء' },
  { id: 'flowzones', label: 'مناطق الشراء والبيع' },
  { id: 'fib', label: 'فيبوناتشي' },
  { id: 'fvg', label: 'فجوات الفريم' },
  { id: 'htf', label: 'فجوات يومي/أسبوعي' },
  { id: 'ote', label: 'منطقة OTE' },
  { id: 'ob', label: 'مناطق الأوامر' },
  { id: 'structure', label: 'MSS / BOS' },
  { id: 'orderpools', label: 'تجمّعات أوامر (قمم/قيعان)' },
  { id: 'plan', label: 'مستويات الخطة' },
  { id: 'cone', label: '🔭 المدى المتوقع 20 جلسة (يومي)' },
];

const INTRADAY_TFS = new Set(['1m', '5m', '15m', '30m', '1h', '4h']);

/** شاشة ضيقة: نعرض عددًا أقل من الشموع والطبقات حتى يبقى الرسم مقروءًا */
const isCompact = () => window.innerWidth <= 1100;
/** عدد الشموع المعروضة ابتداءً — يُشتقّ من عرض الرسم كي يبقى عرض الشمعة
 *  ثابتًا تقريبًا في كل المقاسات. رقم ثابت كان يكدّس الشموع في طرف الشاشة
 *  العريضة ويضغطها في الضيقة. */
const focusBars = () => {
  const el = document.getElementById('chart-price');
  const w = (el && el.clientWidth) || window.innerWidth || 800;
  const perBar = isCompact() ? 9 : 11;
  return Math.max(35, Math.min(180, Math.round(w / perBar)));
};

/** رسمة الترند للشموع المعروضة — تُحسب مرة لكل سلسلة */
let drawingCache = { key: '', value: null };
function trendDrawing(bars) {
  const last = bars[bars.length - 1];
  const key = [state.symbol, state.tf, bars.length, last?.time, last?.close].join('|');
  if (drawingCache.key !== key) drawingCache = { key, value: findTrendlines(bars, { perSide: isCompact() ? 2 : 3 }) };
  return drawingCache.value;
}

/** المدى المعروض ابتداءً: «واسع» يُظهر القناة من أولها، و«قريب» يُظهر آخر الشموع بوضوح */
function viewOptions(bars) {
  const T = state.wideView && state.layers.has('trendlines') ? trendDrawing(bars) : null;
  const cone = coneFor(bars) ? 23 : 0; // مكان للـ 20 جلسة اللي قدّام
  if (!T?.ok) return cone ? { focusLast: focusBars(), ahead: cone } : { focusLast: focusBars() };
  const w = document.getElementById('chart-price')?.clientWidth || window.innerWidth || 800;
  const n = Math.max(focusBars(), Math.min(bars.length - T.viewFrom, Math.round(w / 1.05)));
  return { focusLast: n, ahead: Math.max(cone, Math.round(n * 0.16)) };
}

/**
 * يقرأ مجموعة محفوظة، ويفعّل تلقائيًا أي خيار جديد أُضيف للتطبيق بعد آخر
 * حفظ — حتى لا تختفي الميزات الجديدة عمّن استخدم التطبيق من قبل. إلا ما في optIn: يبدأ مغلقًا
 * عند الجميع حتى لا تزدحم الشاشة.
 */
function loadSet(key, allIds, defaults, optIn = []) {
  const stored = load(key, null);
  const knownKey = key + ':known';
  const known = load(knownKey, null);
  save(knownKey, allIds);
  if (!stored) return new Set(defaults);
  const set = new Set(stored);
  if (known) allIds.filter((id) => !known.includes(id) && !optIn.includes(id)).forEach((id) => set.add(id));
  return set;
}

const INDICATOR_IDS = [
  'trend', 'ema20', 'ema50', 'ema200', 'bb', 'vwap',
  'liquidity', 'waves', 'obv', 'mfi', 'volume', 'rsi', 'macd', 'wt', 'accum',
];

/* الشكل الافتراضي: رسم هادئ. الباقي كله موجود في «المؤشرات» و«طبقات الرسم» لمن أراده */
const CLEAN_INDICATORS = ['volume', 'rsi'];
const CLEAN_LAYERS = ['trendlines', 'flowzones'];

/* مرة واحدة لكل جهاز: الانتقال إلى المظهر الأبيض ثم إلى رسمة الترند وحدها، وبعدها يُحترم اختيار المستخدم */
function applyCleanLook() {
  const seen = load('look', 1);
  if (seen >= 4) return;
  save('look', 4);
  // من وصل لرسمة الترند: تُضاف مناطق الشراء والبيع فقط، وباقي اختياراته كما هي
  if (seen === 3) {
    save('layers', [...new Set([...load('layers', CLEAN_LAYERS), 'flowzones'])]);
    return;
  }
  if (seen < 2) save('theme', 'light');
  save('indicators', CLEAN_INDICATORS);
  save('indicators:known', INDICATOR_IDS);
  save('layers', CLEAN_LAYERS);
  save('layers:known', LAYERS.map((l) => l.id));
}
applyCleanLook();

/** إشارات السهم المفتوح من شموعه اليومية — تملؤها loadSignals */
const signals = { symbol: null, bars: null, series: [], mkt: null, skip: null };
let insiderData = null;

const state = {
  symbol: load('symbol', 'COMI.CA'),
  tf: load('tf', '1d'),
  bars: [],
  meta: null,
  htf: {},
  analysis: null,
  plan: null,
  indicators: loadSet('indicators', INDICATOR_IDS, CLEAN_INDICATORS, ['accum']),
  // المناطق المعروضة افتراضيًا — الباقي يُفعّل من لوحة «طبقات الرسم»
  layers: loadSet('layers', LAYERS.map((l) => l.id), CLEAN_LAYERS, ['cone']),
  profileMode: load('profileMode', 'off'),
  wideView: load('wideView', true),
  confluence: { supports: [], resistances: [], all: [] },
  liquidity: { ok: false },
  waves: { ok: false },
  backtest: { ok: false },
  behavior: { ok: false },
  fundData: null,
  calc: { entry: '', stop: '', t1: '', t2: '', symbol: null },
  trades: load('trades', []),
  tradeSettings: { ...DEFAULT_SETTINGS, ...load('tradeSettings', {}) },
  swing: null,
  swingKey: '',
  scanRows: [],
  scanMode: 'clean',
  theme: load('theme', 'light'),
  watchlist: (() => {
    const w = load('watchlist', DEFAULT_WATCHLIST);
    /* نحاس لندن أُضيف بعد أن حفظ المستخدمون قوائمهم، فيُضاف لهم مرة واحدة بجوار نحاس كومكس.
     * لو حذفه المستخدم بعدها لا يعود. */
    if (!load('watch:lmeAdded', false)) {
      if (!w.includes(LME_SYMBOL)) {
        const at = w.indexOf('HG=F');
        at >= 0 ? w.splice(at, 0, LME_SYMBOL) : w.push(LME_SYMBOL);
        save('watchlist', w);
      }
      save('watch:lmeAdded', true);
    }
    /* بنيان وفالمور أُضيفا بطلب المستخدم: يدخلان المتابعة مرة واحدة، ولو حُذفا لا يعودان.
     * نسخة سابقة أضافت خط الدولار لفالمور (VLMR.CA) خطأً، فيُستبدل بخط الجنيه. */
    if (!load('watch:bonyVlmraAdded', false)) {
      const old = w.indexOf('VLMR.CA');
      if (old >= 0) w.splice(old, 1);
      const before = load('watch:bonyVlmrAdded', false);
      const add = !before ? ['BONY.CA', 'VLMRA.CA'] : old >= 0 ? ['VLMRA.CA'] : [];
      for (const s of add) if (!w.includes(s)) w.push(s);
      save('watchlist', w);
      save('watch:bonyVlmraAdded', true);
    }
    return w;
  })(),
  lastPrice: null,
  loading: false,
};

const $ = (id) => document.getElementById(id);

/* ------------------------------------------------------------------ */
/* تهيئة الرسم                                                          */
/* ------------------------------------------------------------------ */

document.body.dataset.theme = state.theme;

const cm = new ChartManager(
  { price: $('chart-price'), subs: $('chart-subs') },
  state.theme
);

const replay = new Replay({
  onFrame: (bars, { first }) => {
    cm.setBars(bars, first ? viewOptions(bars) : { follow: true });
    if (first) drawIndicators();
    else cutIndicators();
    recompute(bars, { light: true });
    renderHeader();
    cm.onCrosshair?.(null);
  },
  onState: (s) => renderReplayState(s),
});

/** ما يراه المستخدم الآن: في إعادة التشغيل حتى شمعة الإعادة فقط */
const shownBars = () => (replay.active ? replay.visibleBars : state.bars);
/** صفقة الجدول محسوبة على سعر النهارده، فلا مكان لها في إعادة التشغيل */
const nearNow = () => (replay.active ? null : state.near);

/* ------------------------------------------------------------------ */
/* أدوات مساعدة للعرض                                                   */
/* ------------------------------------------------------------------ */

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const nfVol = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function fmtPrice(p) {
  if (p == null || !isFinite(p)) return '—';
  const a = Math.abs(p);
  return a >= 1000 ? nf.format(+p.toFixed(1)) : a >= 1 ? p.toFixed(2) : p.toFixed(4);
}

/** أرقام الصفقة (دخول، وقف، أهداف) بدقّة واحدة في كل مكان: جدول، لوحة، قائمة.
 *  من 10 فأكثر رقمان عشريان، ومن 1 إلى 10 ثلاثة (فرق 0.005 في سهم بجنيه ونص يُحسب). */
function fmtLvl(p) {
  if (p == null || !isFinite(p)) return '—';
  const a = Math.abs(p);
  return a >= 1000 ? nf.format(+(+p).toFixed(1)) : a >= 10 ? (+p).toFixed(2) : a >= 1 ? (+p).toFixed(3) : (+p).toFixed(4);
}

function toast(message, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 6000);
}

/* ------------------------------------------------------------------ */
/* الشريط العلوي: الفريمات والمؤشرات                                    */
/* ------------------------------------------------------------------ */

function buildTimeframes() {
  [$('tf-group'), $('tf-strip')].forEach((wrap) => {
    if (!wrap) return;
    wrap.innerHTML = '';
    TIMEFRAMES.forEach((tf) => {
      const b = document.createElement('button');
      b.textContent = tf.label;
      b.dataset.tf = tf.id;
      if (tf.id === state.tf) b.classList.add('active');
      b.onclick = () => {
        if (replay.active) exitReplay(); // قبل تغيير الفريم: شموع الإعادة من الفريم القديم
        state.tf = tf.id;
        save('tf', tf.id);
        buildTimeframes();
        loadSymbol();
      };
      wrap.appendChild(b);
    });
  });
}

/* ------------------------------------------------------------------ */
/* التنقّل على الهاتف                                                   */
/* ------------------------------------------------------------------ */

function setView(view, tab) {
  Native.tap();
  document.body.dataset.view = view;
  document
    .querySelectorAll('#bottom-nav button')
    .forEach((b) => b.classList.toggle('active', b.dataset.view === view && b.dataset.tab === (tab || '')));
  if (tab) selectSideTab(tab);
  // النافذة كانت مخفية، فنمنح الرسم فرصة لإعادة القياس
  if (view === 'chart')
    requestAnimationFrame(() => {
      // ما رُسم والشارت مخفي لم يجد ارتفاعًا، فأُخفيت نوافذه الفرعية
      if (cm.hiddenPanes?.length) drawIndicators();
      cm.drawOverlay();
    });
}

function selectSideTab(tab) {
  document
    .querySelectorAll('#side-tabs .tab')
    .forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach((p) => (p.hidden = p.dataset.panel !== tab));
  if (tab === 'trades') renderTradesPanel();
  if (tab === 'invest') loadInvest();
  if (tab === 'swing') loadSwingTab();
  if (tab === 'scan') loadBrief();
}

function buildIndicatorMenu() {
  const list = $('ind-list');
  const defs = [
    { id: 'trend', label: 'الترند العام + قناته' },
    { id: 'ema20', label: 'متوسط أسي 20' },
    { id: 'ema50', label: 'متوسط أسي 50' },
    { id: 'ema200', label: 'متوسط أسي 200' },
    { id: 'bb', label: 'بولينجر باند' },
    { id: 'vwap', label: 'VWAP' },
    { id: 'accum', label: '🧲 التجميع والتصريف (يومي)' },
    { id: 'liquidity', label: 'السيولة — قيمة التداول' },
    { id: 'waves', label: '🌊 سيولة كل قمة (▲ صعود / ▼ نزول)' },
    { id: 'obv', label: 'تدفّق السيولة التراكمي (OBV)' },
    { id: 'mfi', label: 'مؤشر تدفّق الأموال (MFI)' },
    { id: 'volume', label: 'الأحجام — أسفل الشارت' },
    { id: 'rsi', label: 'RSI' },
    { id: 'macd', label: 'MACD' },
    { id: 'wt', label: 'WaveTrend' },
  ];
  list.innerHTML = '';

  /* ملف الأحجام ليس مؤشرًا يُفتح ويُغلق بل ثلاث حالات: مغلق، أو محسوب على
   * ما يظهر الآن فيتبع التمرير، أو مثبّت على مدى اخترته فلا يتبعه. */
  const pg = document.createElement('div');
  pg.className = 'ind-group';
  pg.innerHTML = '<div class="ind-group-title">ملف الأحجام حسب السعر</div>';
  [
    ['off', 'مغلق'],
    ['visible', 'على المدى الظاهر'],
    ['fixed', 'مثبّت على المدى الحالي'],
  ].forEach(([mode, label]) => {
    const lab = document.createElement('label');
    const rb = document.createElement('input');
    rb.type = 'radio';
    rb.name = 'vprofile';
    rb.checked = state.profileMode === mode;
    rb.onchange = () => {
      state.profileMode = mode;
      save('profileMode', mode);
      cm.setProfileMode(mode);
      // التثبيت يسجّل المدى الظاهر لحظتَه، فنعيد بناء القائمة لتعكسه
      if (mode === 'fixed') buildIndicatorMenu();
    };
    lab.appendChild(rb);
    lab.appendChild(document.createTextNode(label));
    pg.appendChild(lab);
  });
  list.appendChild(pg);

  defs.forEach((d) => {
    const lab = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.indicators.has(d.id);
    cb.onchange = () => {
      cb.checked ? state.indicators.add(d.id) : state.indicators.delete(d.id);
      save('indicators', [...state.indicators]);
      drawIndicators();
      // تسميات القمم تُرسم على طبقة التحليل لا على سلاسل المؤشرات
      if (d.id === 'waves') drawAnalysisLayers();
      if (d.id === 'accum') renderAccum();
      renderHiddenPaneNote();
    };
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(d.label));
    list.appendChild(lab);
  });

  renderHiddenPaneNote();
}

/* النوافذ التي لم يسعها الارتفاع تُخفى — فيُقال ذلك بدل أن يبحث
 * المستخدم عن مؤشر فعّله ولا يراه. */
const PANE_NAMES = {
  accum: 'التجميع والتصريف',
  liquidity: 'السيولة',
  obv: 'OBV',
  mfi: 'MFI',
  rsi: 'RSI',
  macd: 'MACD',
  wt: 'WaveTrend',
};

function renderHiddenPaneNote() {
  const list = $('ind-list');
  if (!list) return;
  list.querySelector('.ind-hidden')?.remove();
  const hidden = cm?.hiddenPanes || [];
  if (!hidden.length) return;

  const d = document.createElement('div');
  d.className = 'ind-hidden';
  d.textContent =
    `لم يتّسع الارتفاع لـ ${hidden.map((h) => PANE_NAMES[h] || h).join(' و')} — ` +
    'فأُخفيت لتبقى بقيّتها مقروءة والرسم واسعًا. كبّر النافذة أو أطفئ مؤشرًا لتظهر.';
  list.appendChild(d);
}

function buildLayerToggles() {
  const wrap = $('layer-toggles');
  wrap.innerHTML = '';
  LAYERS.forEach((l) => {
    const lab = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.layers.has(l.id);
    cb.onchange = () => {
      cb.checked ? state.layers.add(l.id) : state.layers.delete(l.id);
      save('layers', [...state.layers]);
      if (l.id === 'cone') return refreshCone();
      drawAnalysisLayers();
    };
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(l.label));
    wrap.appendChild(lab);
  });
}

/* ------------------------------------------------------------------ */
/* القوائم الجانبية                                                     */
/* ------------------------------------------------------------------ */

function rowItem(symbol, name, quote) {
  const row = document.createElement('div');
  row.className = 'row-item' + (symbol === state.symbol ? ' active' : '');
  row.onclick = () => selectSymbol(symbol);

  const nm = document.createElement('div');
  nm.className = 'nm';
  const b = document.createElement('b');
  b.textContent = name;
  const s = document.createElement('span');
  s.textContent = symbol;
  nm.append(b, s);

  const px = document.createElement('div');
  px.className = 'px';
  if (quote && quote.price != null) {
    const p = document.createElement('b');
    p.textContent = fmtPrice(quote.price);
    const c = document.createElement('span');
    const ch = quote.changePercent;
    c.className = ch >= 0 ? 'up' : 'down';
    c.textContent = ch == null ? '' : `${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%`;
    px.append(p, c);
  }

  row.append(nm, px);
  return row;
}

let quoteCache = new Map();

function renderWatchlist() {
  const el = $('watchlist');
  el.innerHTML = '';
  if (!state.watchlist.length) {
    const p = document.createElement('div');
    p.className = 'muted small';
    p.style.padding = '14px';
    p.textContent = 'قائمة المراقبة فارغة — أضف أدوات بالنجمة ☆';
    el.appendChild(p);
    return;
  }
  state.watchlist.forEach((sym) => {
    const d = describe(sym);
    el.appendChild(rowItem(sym, d ? d.ar : sym, quoteCache.get(sym)));
  });
}

async function refreshQuotes() {
  if (!state.watchlist.length) return;
  try {
    const rows = await api.quotes(state.watchlist);
    rows.forEach((r) => {
      if (!r.error) quoteCache.set(r.symbol, r);
    });
    renderWatchlist();
  } catch {
    /* تجاهل أخطاء التحديث الدوري */
  }
}

function renderMarkets() {
  const el = $('markets');
  el.innerHTML = '';
  MARKETS.forEach((m) => {
    const t = document.createElement('div');
    t.className = 'group-title';
    t.textContent = m.label;
    el.appendChild(t);
    m.items.forEach((it) => el.appendChild(rowItem(it.symbol, it.ar, quoteCache.get(it.symbol))));
  });
}

/* ------------------------------------------------------------------ */
/* البحث                                                               */
/* ------------------------------------------------------------------ */

function setupSearch() {
  const input = $('search');
  const box = $('search-results');
  let timer = null;

  const localMatches = (q) => {
    const n = normalizeAr(q);
    if (!n) return [];
    const out = [];
    MARKETS.forEach((m) =>
      m.items.forEach((it) => {
        if (
          normalizeAr(it.symbol).includes(n) ||
          normalizeAr(it.ar).includes(n) ||
          normalizeAr(it.en).includes(n)
        )
          out.push({ symbol: it.symbol, name: it.ar, exchange: m.label });
      })
    );
    return out.slice(0, 8);
  };

  const render = (items) => {
    box.innerHTML = '';
    if (!items.length) {
      box.hidden = true;
      return;
    }
    items.forEach((it) => {
      const d = document.createElement('div');
      d.className = 'res';
      const left = document.createElement('div');
      left.innerHTML = `<b>${it.name}</b>`;
      const right = document.createElement('div');
      right.className = 'muted small';
      right.style.direction = 'ltr';
      right.textContent = `${it.symbol} · ${it.exchange || ''}`;
      d.append(left, right);
      d.onclick = () => {
        selectSymbol(it.symbol);
        input.value = '';
        box.hidden = true;
      };
      box.appendChild(d);
    });
    box.hidden = false;
  };

  input.addEventListener('input', () => {
    const q = input.value.trim();
    clearTimeout(timer);
    if (!q) {
      box.hidden = true;
      return;
    }
    render(localMatches(q));
    timer = setTimeout(async () => {
      try {
        // نقصر النتائج على البورصة المصرية والمعادن الثلاثة
        const remote = (await api.search(q)).filter((r) => isAllowed(r.symbol));
        const local = localMatches(q);
        const seen = new Set(local.map((x) => x.symbol));
        render([...local, ...remote.filter((r) => !seen.has(r.symbol))].slice(0, 12));
      } catch {
        /* نكتفي بالنتائج المحلية */
      }
    }, 320);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) box.hidden = true;
  });
}

/* ------------------------------------------------------------------ */
/* تحميل الأداة                                                         */
/* ------------------------------------------------------------------ */

function selectSymbol(symbol) {
  if (replay.active) exitReplay();
  Native.tap();
  state.symbol = symbol;
  save('symbol', symbol);
  renderWatchlist();
  renderMarkets();
  loadSymbol();
  // على الهاتف: اختيار أداة من القائمة ينتقل بك إلى شارتها مباشرة
  if (isCompact()) setView('chart', '');
}

async function loadSymbol() {
  if (replay.active) exitReplay();
  state.loading = true;
  $('chart-loading').hidden = false;
  $('chart-error').hidden = true;

  try {
    const data = await api.chart(state.symbol, state.tf);
    if (!data.bars || data.bars.length < 10) throw new Error('بيانات غير كافية لهذه الأداة');

    state.bars = data.bars;
    state.meta = data.meta;
    cm.symbol = state.symbol;
    state.offline = !!data.offline;
    state.cachedAt = data.cachedAt || null;

    renderHeader();
    cm.setBars(state.bars, viewOptions(state.bars));
    if (signals.symbol !== state.symbol) clearSignals();
    drawIndicators();
    loadSignals(state.symbol);
    // أطر التأكيد لسهم سابق لا تُستعمل لهذا السهم (كانت تعطي اتجاهه وصفقته اليومية لسهم آخر حتى تصل أطره)
    if (state.htfSymbol !== state.symbol) state.htf = {};
    recompute(state.bars);

    // الأطر الأعلى للتأكيد (في الخلفية)
    const tfs = ['1d', '1wk'].filter((t) => t !== state.tf);
    const sym = state.symbol;
    if (tfs.length) {
      api
        .multi(sym, tfs)
        .then((res) => {
          if (state.symbol !== sym) return; // اختار المستخدم سهمًا آخر قبل وصولها
          state.htf = {};
          state.htfSymbol = sym;
          Object.entries(res).forEach(([tf, d]) => {
            if (d && d.bars && d.bars.length > 20) state.htf[tf] = { ...analyze(d.bars), bars: d.bars };
          });
          recompute(shownBars());
        })
        .catch(() => {});
    } else {
      state.htf = {};
      state.htfSymbol = sym;
    }

    checkAlertsFor(state.meta.price ?? state.bars[state.bars.length - 1].close);
  } catch (err) {
    const box = $('chart-error');
    box.hidden = false;
    box.textContent = 'تعذّر تحميل البيانات: ' + (err.message || err);
  } finally {
    state.loading = false;
    $('chart-loading').hidden = true;
  }
}

function renderHeader() {
  const m = state.meta || {};
  const d = describe(state.symbol);
  $('sym-name').textContent = d ? d.ar : m.name || state.symbol;
  $('sym-code').textContent = state.symbol;

  const bars = shownBars();
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const price = replay.active ? last.close : m.price ?? (last ? last.close : null);
  $('price').textContent = fmtPrice(price);

  const ch = replay.active ? (prev ? (last.close / prev.close - 1) * 100 : null) : m.changePercent;
  const chEl = $('change');
  if (ch != null) {
    chEl.textContent = `${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%`;
    chEl.className = 'chg ' + (ch >= 0 ? 'up' : 'down');
  } else {
    chEl.textContent = '';
  }

  $('sym-meta').textContent = [m.exchange, m.unit ? `${m.currency}/${m.unit}` : m.currency]
    .filter(Boolean)
    .join(' · ');

  // تنبيهات عن جودة البيانات: دقّة أقل من المطلوبة، أو نسخة مخزّنة بلا اتصال
  const notes = [];
  if (m.resolutionNote) notes.push('⚠️ ' + m.resolutionNote);
  else if (m.officialOnly && m.lastBarTime) {
    const d = new Date(m.lastBarTime * 1000).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
    notes.push(`ℹ️ سعر LME الرسمي للثلاثة أشهر — آخر سعر منشور ${d}، ولا تنشر البورصة أسعارًا في العطلات ونهاية الأسبوع`);
  }
  if (state.offline) {
    const ago = state.cachedAt ? new Date(state.cachedAt).toLocaleString('ar-EG') : '';
    notes.push(`📴 لا يوجد اتصال — بيانات مخزّنة${ago ? ' من ' + ago : ''}`);
  }
  const note = $('data-note');
  note.textContent = notes.join(' · ');
  note.hidden = notes.length === 0;
  $('btn-fav').classList.toggle('on', state.watchlist.includes(state.symbol));
  $('btn-fav').textContent = state.watchlist.includes(state.symbol) ? '★' : '☆';
}

/* ------------------------------------------------------------------ */
/* المؤشرات                                                             */
/* ------------------------------------------------------------------ */

function drawIndicators() {
  const bars = state.bars;
  if (!bars.length) return;
  renderPriceOverlays(cm, bars, state.indicators, { timeframe: state.tf });
  cm.accum = state.tf === '1d' && signals.symbol === state.symbol ? signals.series.filter((r) => r.time <= bars[bars.length - 1].time) : null;
  renderSubPanes(cm, bars, state.indicators);
  if (replay.active) cutIndicators();
  cm.setProfileMode(state.profileMode);
  // ما أُخفي لضيق الارتفاع لا يُعرف إلا بعد الرسم، فيُحدَّث التنويه بعده
  renderHiddenPaneNote();
  if (cm.onCrosshair) cm.onCrosshair(null);
}

/** المؤشرات مرسومة على التاريخ كله؛ إعادة التشغيل لا تُظهر منها ما بعد شمعتها */
function cutIndicators() {
  const bars = shownBars();
  cm.cutIndicators(bars[bars.length - 1].time);
  renderTrendOverlay(cm, bars, state.indicators, { timeframe: state.tf });
}

/* ------------------------------------------------------------------ */
/* التحليل والرسم عليه                                                  */
/* ------------------------------------------------------------------ */

/**
 * أطر التأكيد كما كانت وقت آخر شمعة معروضة: في إعادة التشغيل لا يدخل الأسبوع أو اليوم إلا بعد أن يقفل.
 * يُعاد التحليل فقط عندما تقفل شمعة أكبر جديدة، لا مع كل شمعة.
 */
const HTF_SECONDS = { '1d': 864e2, '1wk': 7 * 864e2 };
let htfCache = { from: null, items: {} };
function htfNow(bars) {
  if (!replay.active) return state.htf;
  if (htfCache.from !== state.htf) htfCache = { from: state.htf, items: {} };
  const end = bars[bars.length - 1].time;
  const out = {};
  Object.entries(state.htf).forEach(([tf, h]) => {
    const closed = (h?.bars || []).filter((b) => b.time + HTF_SECONDS[tf] <= end);
    if (closed.length <= 20) return;
    if (htfCache.items[tf]?.bars.length !== closed.length) htfCache.items[tf] = { ...analyze(closed), bars: closed };
    out[tf] = htfCache.items[tf];
  });
  return out;
}

function recompute(bars, { light = false } = {}) {
  if (!bars || bars.length < 20) return;
  state.analysis = analyze(bars);
  state.confluence = findConfluence(bars, state.analysis, {
    intraday: INTRADAY_TFS.has(state.tf),
  });
  state.liquidity = analyzeLiquidity(bars, {
    symbol: state.symbol,
    currency: state.meta?.currency,
  });
  state.waves = liquidityWaves(bars, { symbol: state.symbol, maxHighs: 12 });

  // الفريم الحالي يُحتسب ضمن أطر التأكيد إن كان يوميًا أو أسبوعيًا
  const htfForPlan = { ...htfNow(bars) };
  if (state.tf === '1d' || state.tf === '1wk') htfForPlan[state.tf] = state.analysis;

  state.plan = buildPlan(bars, state.analysis, htfForPlan, state.confluence);
  // إن كان السعر واقفًا على دعم مثبت فالصفقة منه — بالدالة نفسها التي تبني قائمة الفرص
  state.trade = state.plan?.ok && state.plan.direction === 'long' ? zoneTrade(state.plan, state.confluence) : null;
  // الحاسبة المملوءة آليًا تتبع الخطة كلما تحدّثت؛ ما عدّله المستخدم بيده لا يُمسّ
  if (state.calc.auto && state.calc.symbol === state.symbol) fillCalcFromPlan({ quiet: true });

  // نحسبه مرة واحدة لكل أداة وفريم: المرور على التاريخ كله ليس رخيصًا،
  // ولا يتغيّر بتغيّر الشمعة الأخيرة تغيّرًا يُذكر.
  if (!light) {
    const key = `${state.symbol}|${state.tf}|${bars.length}`;
    if (state.backtestKey !== key) {
      state.backtestKey = key;
      try {
        state.backtest = backtestPlan(bars);
      } catch (err) {
        state.backtest = { ok: false, reason: 'تعذّر الاختبار التاريخي' };
      }
      // بصمة السلوك تمرّ على التاريخ كله كذلك، فتُحسب بالمفتاح نفسه
      try {
        state.behavior = studyBehavior(bars);
      } catch (err) {
        state.behavior = { ok: false, reason: 'تعذّرت دراسة السلوك' };
      }
    }
  }
  if (!light) computeSwing();
  drawAnalysisLayers();
  renderAnalysisPanel();
  renderChaseNote();
  renderSignals();
  if (!light) drawIndicators();
}

/** السوينج يُقاس على الإطار اليومي دائمًا، أيًّا كان الفريم المعروض */
function computeSwing() {
  const daily = state.tf === '1d' ? state.bars : state.htf['1d']?.bars;
  if (!daily || daily.length < 120) {
    state.swing = null;
    state.near = null;
    state.swingKey = '';
    return;
  }
  const key = `${state.symbol}|${daily.length}|${daily[daily.length - 1].time}`;
  if (state.swingKey === key && state.swing) return;
  state.swingKey = key;
  try {
    const onDaily = state.tf === '1d';
    const A = onDaily ? state.analysis : state.htf['1d'];
    const conf = onDaily ? state.confluence : findConfluence(daily, A, {});
    const plan = onDaily ? state.plan : buildPlan(daily, A, {}, conf);
    const bt = onDaily ? state.backtest : backtestPlan(daily);
    const beh = onDaily ? state.behavior : studyBehavior(daily);
    // صف الماسح نفسه على اليومي: منه صفقة «جدول الفرص القريبة» بأرقامها، أيًّا كان الفريم المعروض
    const row = buildRow(state.symbol, displayName(state.symbol), { bars: daily, meta: state.meta }, { withBacktest: true, withConfluence: true });
    state.near = recommendable(state.symbol) ? nearTrade(row) : null;
    state.swing = withPattern(assessSwing({ bars: daily, symbol: state.symbol, plan, bt, row }), beh);
  } catch (err) {
    state.near = null;
    state.swing = { ok: false, reason: 'تعذّر تقييم السوينج' };
  }
}

/** يحوّل وقتًا إلى رقم الشمعة الأقرب في الفريم الحالي */
function indexAtTime(bars, time) {
  if (!bars.length) return 0;
  if (time <= bars[0].time) return 0;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** عدد أسهم بكلمة عربية: حرف M/K داخل تسمية عربية يقفز لأول السطر */
const sharesText = (v) =>
  v >= 1e6 ? `${(v / 1e6).toFixed(1)} مليون` : v >= 1e3 ? `${Math.round(v / 1e3)} ألف` : String(Math.round(v));

/** سطر فوق الشارت يقول الترند بالكلام، وزر الرؤية الواسعة/القريبة */
function renderTrendNote(T) {
  $('trend-note').hidden = !T;
  if (!T) return;
  $('trend-text').textContent = T.ok ? T.summary : T.reason;
  $('btn-view').hidden = !T.ok;
  $('btn-view').textContent = state.wideView ? '🔍 قريب' : '↔ واسع';
}

function toggleView() {
  state.wideView = !state.wideView;
  save('wideView', state.wideView);
  const bars = shownBars();
  if (!bars.length) return;
  cm.setBars(bars, viewOptions(bars));
  drawAnalysisLayers();
}

function drawAnalysisLayers() {
  const bars = shownBars();
  const A = state.analysis;
  const plan = state.plan;
  if (!A || !A.ok || !bars.length) return;

  const zones = [];
  const lines = [];
  const labels = [];
  const segments = [];
  const compact = isCompact();
  // على الشاشة الضيقة نُبقي التسميات للطبقات القابلة للتنفيذ فقط،
  // ويبقى الخط أو الشريط مرسومًا بلا نص — فيقلّ الزحام ولا تضيع المعلومة.
  const quiet = (text) => (compact ? null : text);
  // تعبئة أخف على الشاشة الضيقة: المناطق تتراكب فتحجب الشموع
  const dim = (rgba, factor) => rgba.replace(/,\s*([\d.]+)\)$/, (m, a) => `,${(+a * factor).toFixed(3)})`);
  const F = (c) => (compact ? dim(c, 0.6) : c);

  const drawing = state.layers.has('trendlines') ? trendDrawing(bars) : null;
  renderTrendNote(drawing);

  /* --- فجوات القيمة العادلة على الفريم الحالي --- */
  if (state.layers.has('fvg')) {
    A.openFVGs.slice(-14).forEach((f) => {
      zones.push({
        top: f.top,
        bottom: f.bottom,
        fromIndex: f.index - 1,
        toIndex: null,
        fill: F(f.dir === 'bull' ? 'rgba(23,178,106,.13)' : 'rgba(201,96,102,.13)'),
        stroke: f.dir === 'bull' ? 'rgba(23,178,106,.35)' : 'rgba(201,96,102,.35)',
        label: quiet('FVG'),
        priority: 80,
        labelColor: f.dir === 'bull' ? 'rgba(23,178,106,.9)' : 'rgba(201,96,102,.9)',
      });
    });
  }

  /* --- فجوات الأطر الأعلى --- */
  if (state.layers.has('htf')) {
    const marks = { '1d': { tag: 'D FVG', color: '245,158,11' }, '1wk': { tag: 'W FVG', color: '234,88,12' } };
    Object.entries(htfNow(bars)).forEach(([tf, h]) => {
      if (!h || !h.ok) return;
      const mk = marks[tf];
      if (!mk) return;
      h.openFVGs.slice(compact ? -2 : -4).forEach((f) => {
        zones.push({
          top: f.top,
          bottom: f.bottom,
          fromIndex: indexAtTime(bars, f.startTime),
          toIndex: null,
          fill: F(`rgba(${mk.color},.12)`),
          stroke: `rgba(${mk.color},.3)`,
          label: quiet(mk.tag),
          priority: 70,
          labelColor: `rgba(${mk.color},.95)`,
        });
      });
    });
  }

  /* --- منطقة OTE والتوازن --- */
  if (state.layers.has('ote') && A.impulse) {
    const i = A.impulse;
    zones.push({
      top: i.ote.top,
      bottom: i.ote.bottom,
      fromIndex: Math.min(i.from.index, i.to.index),
      toIndex: null,
      fill: F('rgba(224,179,65,.15)'),
      stroke: 'rgba(224,179,65,.45)',
      label: quiet(
        `منطقة ذهبية OTE ${roundPrice(Math.min(i.ote.top, i.ote.bottom))} – ${roundPrice(
          Math.max(i.ote.top, i.ote.bottom)
        )}`
      ),
      priority: 40,
      labelColor: 'rgba(224,179,65,.95)',
    });
    lines.push({
      price: i.equilibrium,
      fromIndex: Math.min(i.from.index, i.to.index),
      toIndex: null,
      color: 'rgba(148,163,184,.8)',
      dashed: true,
      label: quiet(`توازن ${roundPrice(i.equilibrium)}`),
      priority: 65,
    });
  }

  /* --- شبكة فيبوناتشي على الساق الاندفاعية --- */
  if (state.layers.has('fib') && A.impulse) {
    const imp = A.impulse;
    const up = imp.dir === 'bull';
    const range = imp.range;
    const legStart = Math.min(imp.from.index, imp.to.index);
    const base = (r) => (up ? imp.high.price - range * r : imp.low.price + range * r);

    // النسب الرئيسية فقط تحمل تسمية حتى لا يزدحم الرسم
    const allRatios = [
      { r: 0, label: '0', color: 'rgba(148,163,184,.7)', named: false },
      { r: 0.236, label: '0.236', color: 'rgba(148,163,184,.5)', named: false },
      { r: 0.382, label: '0.382', color: 'rgba(96,165,250,.75)', named: true },
      { r: 0.5, label: '0.5', color: 'rgba(148,163,184,.8)', named: true },
      { r: 0.618, label: '0.618', color: 'rgba(224,179,65,.95)', named: true },
      { r: 0.705, label: '0.705', color: 'rgba(224,179,65,.55)', named: false },
      { r: 0.786, label: '0.786', color: 'rgba(224,179,65,.85)', named: true },
      { r: 1, label: '1', color: 'rgba(148,163,184,.7)', named: false },
    ];
    // على الهاتف: النسب المهمة فقط، وتسمية واحدة لأهمّها
    const ratios = compact
      ? allRatios
          .filter((x) => [0.382, 0.5, 0.618, 0.786].includes(x.r))
          .map((x) => ({ ...x, named: x.r === 0.618 }))
      : allRatios;

    ratios.forEach((x) => {
      lines.push({
        price: base(x.r),
        fromIndex: legStart,
        toIndex: null,
        color: x.color,
        dashed: x.r !== 0 && x.r !== 1,
        width: x.r === 0.618 ? 1.5 : 1,
        label: x.named ? `فيبو ${x.label} · ${roundPrice(base(x.r))}` : null,
        priority: 55,
        labelAt: 'end',
      });
    });

    // امتدادات لأهداف ما بعد الساق
    (compact
      ? []
      : [
          { v: imp.ext.e1272, label: 'امتداد 1.272' },
          { v: imp.ext.e1618, label: 'امتداد 1.618' },
        ]
    ).forEach((x) => {
      lines.push({
        price: x.v,
        fromIndex: Math.max(legStart, bars.length - 80),
        toIndex: null,
        color: 'rgba(167,139,250,.65)',
        dashed: true,
        label: quiet(`${x.label} · ${roundPrice(x.v)}`),
        priority: 75,
        labelAt: 'end',
      });
    });
  }

  /* --- نقاط الالتقاء: أهم ما يميّز التحليل --- */
  if (state.layers.has('confluence')) {
    // على الرسم نكتفي بأقوى منطقة من كل جهة؛ البقية في لوحة التحليل
    const C = state.confluence;
    const n = 1;
    [...C.supports.slice(0, n), ...C.resistances.slice(0, n)].forEach((z) => {
      const strong = z.reliable;
      const isSup = z.side === 'support';
      const rgb = isSup ? '23,178,106' : '201,96,102';
      const alpha = strong ? 0.13 : 0.07;
      zones.push({
        top: z.high,
        bottom: z.low,
        fromIndex: Math.max(0, bars.length - 90),
        toIndex: null,
        fill: `rgba(${rgb},${alpha})`,
        stroke: `rgba(${rgb},${strong ? 0.5 : 0.28})`,
        priority: 20,
        label: compact
          ? `${strong ? '⭐ ' : ''}${isSup ? 'دعم' : 'مقاومة'} ${z.strength} · ارتدّ ${z.reaction.bounces}/${z.reaction.touches}`
          : `${strong ? '⭐ ' : ''}${isSup ? 'دعم' : 'مقاومة'} التقاء ${z.strength} · ` +
            `${z.catCount} عوامل` +
            (z.reaction.touches >= 2 ? ` · ارتدّ ${z.reaction.bounces}/${z.reaction.touches}` : ''),
        labelColor: `rgba(${rgb},1)`,
      });
    });
  }

  /* --- مناطق الشراء والبيع: نسبة تقديرية للحجم داخل كل منطقة --- */
  if (state.layers.has('flowzones')) {
    const fz = activeFlowZones(bars, { perSide: compact ? 1 : 2 });
    [...fz.supports, ...fz.resistances].forEach((z) => {
      const rgb = z.side === 'support' ? '23,178,106' : '201,96,102';
      zones.push({
        top: z.top,
        bottom: z.bottom,
        fromIndex: z.index,
        toIndex: null,
        fill: F(`rgba(${rgb},.06)`),
        stroke: `rgba(${rgb},.22)`,
        flow: { buyPct: z.buyPct, net: sharesText(Math.abs(z.delta)), buyers: z.delta >= 0 },
      });
    });
  }

  /* --- مناطق الأوامر --- */
  if (state.layers.has('ob') && A.orderBlock) {
    const ob = A.orderBlock;
    zones.push({
      top: ob.top,
      bottom: ob.bottom,
      fromIndex: ob.index,
      toIndex: null,
      fill: F(ob.dir === 'bull' ? 'rgba(59,130,246,.14)' : 'rgba(168,85,247,.14)'),
      stroke: 'rgba(59,130,246,.4)',
      label: quiet('منطقة أوامر'),
      priority: 72,
      labelColor: 'rgba(96,165,250,.95)',
    });
  }

  /* --- أحداث البنية --- */
  const markers = [];
  if (state.layers.has('structure')) {
    // تغيّرات البنية (MSS) أهم من الكسور العادية، لذلك نعرض كل MSS حديث
    // وعددًا محدودًا من كسور BOS حتى لا يزدحم الرسم.
    const recent = A.events.slice(-14);
    const mss = recent.filter((e) => e.kind === 'MSS').slice(compact ? -2 : -4);
    const bos = compact ? [] : recent.filter((e) => e.kind === 'BOS').slice(-3);
    const shown = [...mss, ...bos].sort((a, b) => a.breakIndex - b.breakIndex);

    shown.forEach((e) => {
      lines.push({
        price: e.level,
        fromIndex: e.pivotIndex,
        toIndex: e.breakIndex,
        color: e.kind === 'MSS' ? '#3b82f6' : 'rgba(148,163,184,.7)',
        width: e.kind === 'MSS' ? 1.6 : 1,
        label: compact && e.kind !== 'MSS' ? null : e.kind,
        priority: e.kind === 'MSS' ? 45 : 85,
      });
      markers.push({
        time: bars[e.breakIndex].time,
        position: e.dir === 'bull' ? 'belowBar' : 'aboveBar',
        color: e.dir === 'bull' ? '#17b26a' : '#cf5f66',
        shape: e.dir === 'bull' ? 'arrowUp' : 'arrowDown',
        text: e.kind,
      });
    });
  }
  cm.setMarkers(markers);

  /* --- السيولة --- */
  if (state.layers.has('orderpools')) {
    A.liquidity.slice(-4).forEach((l) => {
      lines.push({
        price: l.price,
        fromIndex: indexAtTime(bars, l.firstTime),
        toIndex: null,
        color: l.type === 'buyside' ? 'rgba(201,96,102,.55)' : 'rgba(23,178,106,.55)',
        dashed: true,
        label: quiet(l.type === 'buyside' ? 'أوامر معلّقة أعلى' : 'أوامر معلّقة أسفل'),
        priority: 78,
        labelAt: 'end',
      });
    });
  }

  /* --- سيولة كل موجة: ساق الصعود إلى القمة وساق النزول منها، على كل ساق نسبة الحركة وسيولتها --- */
  if (state.indicators.has('waves') && state.waves && state.waves.ok) {
    const W = state.waves;
    const sgn = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(0) + '%';
    const shown = W.waves.slice(compact ? -3 : -6);
    shown.forEach((w) => {
      // ▲ الصعود: خط أخضر من القاع إلى القمة، وشريحة فوق القمة
      segments.push({
        fromIndex: w.up.from, fromPrice: w.up.fromPrice,
        toIndex: w.up.to, toPrice: w.up.toPrice,
        color: 'rgba(23,178,106,.75)',
      });
      labels.push({
        index: w.high.index,
        price: w.high.price,
        dy: -15,
        text: `▲ ${sgn(w.up.movePct)}  ${shortAmount(w.up.total)}`,
        color: '#fff',
        bg: 'rgba(23,138,86,.93)',
      });
      if (!w.down) return;
      // ▼ النزول: خط أحمر متقطع من القمة إلى القاع، وشريحة تحت القاع (أو تحت آخر شمعة لو لم يكتمل)
      segments.push({
        fromIndex: w.down.from, fromPrice: w.down.fromPrice,
        toIndex: w.down.to, toPrice: w.down.toPrice,
        color: 'rgba(201,96,102,.8)',
        dashed: true,
      });
      labels.push({
        index: w.down.to,
        price: w.down.toPrice,
        dy: 15,
        text:
          `▼ ${sgn(w.down.movePct)}  ${shortAmount(w.down.total)}` +
          (w.ratio != null ? `  ×${w.ratio.toFixed(1)}` : '') +
          (w.down.complete ? '' : ' …'),
        color: '#fff',
        bg: 'rgba(200,52,60,.93)',
      });
    });
  }

  /* --- مستويات خطة التداول كخطوط سعرية على المحور --- */
  cm.clearPriceLines();
  // أسعار المستويات الأفقية على المحور؛ الخط نفسه يُرسم من أول قمة/قاع على الطبقة الإضافية
  (drawing?.levels || []).forEach((l) =>
    cm.addPriceLine({ price: l.price, color: l.side === 'support' ? '#2962ff' : '#cf5f66', title: '', lineVisible: false })
  );
  const zv = zoneView();
  if (state.layers.has('plan') && zv) {
    // السعر على دعم: تُرسم صفقة الدعم نفسها التي في قائمة الفرص ولوحة الخطة
    zones.push({
      top: zv.high,
      bottom: zv.low,
      fromIndex: Math.max(0, bars.length - 60),
      toIndex: null,
      fill: 'rgba(23,178,106,.2)',
      stroke: 'rgba(23,178,106,.55)',
      priority: 10,
      label: `شراء ${zv.low} – ${zv.high}`,
      labelColor: 'rgba(23,178,106,1)',
    });
    cm.addPriceLine({ price: zv.entry1, color: '#f59e0b', title: 'دخول 1', dashed: true });
    if (zv.entry2 != null) cm.addPriceLine({ price: zv.entry2, color: '#3b82f6', title: 'دخول 2', dashed: true });
    cm.addPriceLine({ price: zv.stop, color: '#cf5f66', title: 'وقف', dashed: false });
    zv.targets.forEach((t, i) => {
      cm.addPriceLine({ price: t.price, color: '#17b26a', title: `هدف ${i + 1}`, dashed: true });
      if (t.high > t.low)
        zones.push({
          top: t.high,
          bottom: t.low,
          fromIndex: Math.max(0, bars.length - 45),
          toIndex: null,
          fill: F('rgba(23,178,106,.12)'),
          stroke: 'rgba(23,178,106,.35)',
          priority: 30 + i,
          label: `هدف ${i + 1}: ${t.low} – ${t.high}`,
          labelColor: 'rgba(23,178,106,.95)',
        });
    });
  } else if (state.layers.has('plan') && plan && plan.ok && plan.direction !== 'none') {
    const e = plan.entries;
    if (e.ideal) {
      const long = plan.direction === 'long';
      zones.push({
        top: Math.max(e.ideal.top, e.ideal.bottom),
        bottom: Math.min(e.ideal.top, e.ideal.bottom),
        fromIndex: Math.max(0, bars.length - 60),
        toIndex: null,
        fill: long ? 'rgba(23,178,106,.2)' : 'rgba(201,96,102,.18)',
        stroke: long ? 'rgba(23,178,106,.55)' : 'rgba(201,96,102,.5)',
        priority: 10,
        label: `${plan.sideWord} ${e.ideal.bottom} – ${e.ideal.top}`,
        labelColor: long ? 'rgba(23,178,106,1)' : 'rgba(248,113,113,1)',
      });
    }
    if (e.confirmed != null)
      cm.addPriceLine({ price: e.confirmed, color: '#3b82f6', title: 'مؤكد', dashed: true });
    if (e.early != null)
      cm.addPriceLine({ price: e.early, color: '#f59e0b', title: 'مبكر', dashed: true });
    if (plan.stop != null)
      cm.addPriceLine({ price: plan.stop, color: '#cf5f66', title: 'وقف', dashed: false });
    // الهدف يُرسم كشريط لا كخط: الخروج على مدى أقرب للواقع من سعر بعينه
    plan.targets.forEach((t, i) => {
      cm.addPriceLine({ price: t.price, color: '#17b26a', title: `هدف ${i + 1}`, dashed: true });
      if (t.low != null && t.high != null && t.high > t.low) {
        const rate = state.backtest?.ok && state.backtest.enough ? state.backtest.targets[i] : null;
        zones.push({
          top: t.high,
          bottom: t.low,
          fromIndex: Math.max(0, bars.length - 45),
          toIndex: null,
          fill: F('rgba(23,178,106,.12)'),
          stroke: 'rgba(23,178,106,.35)',
          priority: 30 + i,
          label:
            `هدف ${i + 1}: ${t.low} – ${t.high}` +
            (rate && rate.rate != null ? ` · تحقّق ${Math.round(rate.rate * 100)}٪` : ''),
          labelColor: 'rgba(23,178,106,.95)',
        });
      }
    });
  }

  cm.setOverlayData({ zones, lines, labels, segments, drawing, cone: coneFor(bars) });
}

/* ------------------------------------------------------------------ */
/* لوحة التحليل                                                         */
/* ------------------------------------------------------------------ */

/**
 * صفقة الدعم الحالي بأرقام معروضة (مقرّبة كقائمة الفرص تمامًا)، أو null إن لم يكن السعر
 * على دعم. منها تُبنى لوحة الخطة وخطوط الرسم والحاسبة، فلا يختلف رقم بين مكان وآخر.
 */
function zoneView() {
  const p = state.plan;
  const t = state.trade;
  if (!t || !p?.ok || p.direction !== 'long') return null;
  const inside = p.price >= t.entryLow && p.price <= t.entryHigh;
  const t1 = t.target.price;
  // الدخول المؤكد (كسر آخر قمة) بديل مفيد ما دام تحت الهدف الأول
  const conf = p.entries.confirmed;
  return {
    zone: t.zone,
    low: roundSmart(t.entryLow),
    high: roundSmart(t.entryHigh),
    inside,
    // داخل المنطقة: بالسعر الحالي؛ فوقها: أمر عند أعلاها (انتظار منتصفها كان أسوأ تاريخيًا — NEAR في scanner.js)
    entry1: roundSmart(Math.min(p.price, t.entryHigh)),
    entry2: conf != null && conf > t.entryHigh && conf < t1 ? roundSmart(conf) : null,
    stop: roundSmart(t.stop),
    rr: t.rr,
    targets: [t.target, t.target2].filter(Boolean).map((x) => ({
      price: roundSmart(x.price),
      low: roundSmart(x.low ?? x.price),
      high: roundSmart(x.high ?? x.price),
      label: x.label,
    })),
  };
}

/** يفتح السهم على الإطار اليومي: الجدول والفرص محسوبة عليه، فتطابق الخطة أرقامهما */
function openOnDaily(symbol, view = 'plan') {
  if (replay.active) exitReplay();
  if (state.tf !== '1d') {
    state.tf = '1d';
    save('tf', '1d');
    buildTimeframes();
  }
  if (symbol === state.symbol) loadSymbol();
  else selectSymbol(symbol);
  if (isCompact()) setView(view, '');
}

/** صفقة «جدول الفرص القريبة» للسهم المفتوح — من اليومي دائمًا، بنفس أرقام الجدول */
function renderNearBox() {
  const box = $('an-near');
  if (!box) return;
  const x = nearNow();
  box.innerHTML = '';
  box.hidden = !x;
  if (!x) return;
  const tfName = TF_SPOKEN[state.tf] || state.tf;
  box.appendChild(
    el('div', 'nt-head', `📋 في جدول الفرص القريبة — ${x.kind === 'day' ? 'يوم أو يومين' : 'سوينج'} (على اليومي)`)
  );
  const grid = el('div', 'nt-grid');
  const cell = (label, value, cls = '') => {
    const c = el('div', 'nt-cell ' + cls);
    c.appendChild(el('span', 'l', label));
    const b = document.createElement('bdi');
    b.className = 'v';
    b.textContent = value;
    c.appendChild(b);
    grid.appendChild(c);
  };
  cell(x.inside ? 'ادخل بالسعر الحالي' : 'ادخل عند', fmtLvl(x.entry), 'in');
  cell('الوقف', fmtLvl(x.stop), 'dn');
  cell('هدف 1', fmtLvl(x.t1), 'up');
  cell('هدف 2', x.t2 == null ? '—' : fmtLvl(x.t2), 'up');
  cell('الربح', x.gainPct.toFixed(1) + '٪', 'up');
  cell('الخسارة', x.lossPct.toFixed(1) + '٪', 'dn');
  box.appendChild(grid);
  const notes = [`وصل لهدفه ${Math.round(x.hit * x.hitSample)} من ${x.hitSample} مرة قبل كده${x.above200 ? ' · فوق متوسط 200 ✓' : ''}.`];
  if (state.tf !== '1d') {
    notes.push(`الخطة اللي تحت محسوبة على فريم ${tfName} فأرقامها مختلفة؛ أرقام الصفقة هي اللي فوق.`);
    if (state.plan?.ok && state.plan.direction !== 'long')
      notes.push(`فريم ${tfName} هابط دلوقتي: استنى السعر ينزل لرقم الدخول ومتشتريش قبله. الصفقة بتتلغي بس بقفل يومي تحت الوقف.`);
  } else {
    notes.push('نفس أرقام جدول «سوينج». لو السعر ما نزلش لرقم الدخول متطاردوش، والوقف إلزامي.');
  }
  box.appendChild(el('p', 'nt-note', notes.join(' ')));
  const cp = couponOf(state.symbol);
  if (cp) box.appendChild(el('p', 'nt-note cpn', couponAdvice(cp, x)));
  if (state.tf !== '1d') {
    const b = el('button', 'ghost sm', 'اعرض الخطة والشارت على اليومي');
    b.onclick = () => openOnDaily(state.symbol);
    box.appendChild(b);
  }
}

function renderAnalysisPanel() {
  const plan = state.plan;
  const A = state.analysis;
  if (!plan || !plan.ok) return;

  const grade = $('an-grade');
  const buyable = plan.direction === 'long';
  /* الدخول البعيد ليس صفقة الآن: أمر على بعد أيام نادرًا ما يتنفّذ (NEAR_HISTORY.farFill) */
  const idealTop = plan.entries.ideal ? Math.max(plan.entries.ideal.top, plan.entries.ideal.bottom) : null;
  const farPct = buyable && !state.trade && idealTop != null ? ((plan.price - idealTop) / plan.price) * 100 : null;
  const far = farPct != null && farPct > NEAR.maxDistPct;
  grade.textContent = !buyable ? 'لا شراء الآن' : far ? 'انتظار: الدخول بعيد' : 'فرصة شراء';
  /* صفقة الجدول (يومي) معروضة فوق؟ فكل ما بعدها يخصّ الفريم المفتوح — يُقال ذلك صراحةً حتى لا يتناقضا */
  const onFrame = nearNow() && state.tf !== '1d' ? `على فريم ${TF_SPOKEN[state.tf] || state.tf}: ` : '';
  if (onFrame) grade.textContent = `${TF_SPOKEN[state.tf] || state.tf}: ${grade.textContent}`;
  grade.className = 'badge ' + (buyable && !far ? 'bull' : '');

  // البرنامج شراء فقط: إن لم تكن البنية صاعدة نقول ذلك بدل اختراع صفقة
  const noteEl = $('an-shortnote');
  noteEl.hidden = buyable;
  if (!buyable) noteEl.textContent = onFrame + (plan.standAside || '');

  renderNearBox();

  $('conf-fill').style.width = plan.confidence + '%';
  $('conf-text').textContent = `درجة الثقة ${plan.confidence}% — فرصة ${plan.grade}`;
  const zs = zoneView();
  // ملخص الخطة العامة يسمّي منطقة الارتداد البعيدة؛ إن كان السعر على دعم فالملخص لصفقة الدعم
  $('an-summary').textContent = zs
    ? onFrame +
      `السعر واقف الآن على دعم ${fmtLvl(zs.low)} – ${fmtLvl(zs.high)}. ` +
      (zs.inside ? `الدخول بالسعر الحالي ${fmtLvl(zs.entry1)}` : `الدخول بأمر معلّق عند ${fmtLvl(zs.entry1)}`) +
      `، والوقف تحت ${fmtLvl(zs.stop)}، والهدف الأول ${fmtLvl(zs.targets[0].low)} – ${fmtLvl(zs.targets[0].high)}` +
      (zs.targets[1] ? ` ثم ${fmtLvl(zs.targets[1].price)}` : '') +
      (zs.rr != null ? ` (عائد/مخاطرة ${zs.rr})` : '') +
      (state.tf === '1d' ? '. هي أرقام قائمة الفرص نفسها، وتُحسب من جديد مع كل سعر.' : '. (قائمة الفرص والجدول محسوبين على اليومي.)')
    : onFrame + plan.summary;

  /* المستويات */
  const lv = $('an-levels');
  lv.innerHTML = '';
  const addLevel = (label, value, color, sub) => {
    if (value == null || value === '') return;
    const d = document.createElement('div');
    d.className = 'lvl';
    d.style.borderInlineStartColor = color;
    const left = document.createElement('div');
    left.className = 'left';
    const t = document.createElement('span');
    t.textContent = label;
    left.appendChild(t);
    if (sub) {
      const s = document.createElement('span');
      s.className = 'sub';
      s.textContent = sub;
      left.appendChild(s);
    }
    const v = document.createElement('span');
    v.className = 'v';
    v.textContent = value;
    d.append(left, v);
    lv.appendChild(d);
  };

  const e = plan.entries;
  addLevel('السعر الحالي', fmtPrice(plan.price), '#64748b');
  const cpn = couponOf(state.symbol);
  if (cpn)
    addLevel(
      cpn.state === 'upcoming' ? '🎟️ كوبون قادم' : '🎟️ كوبون (السعر اتخفّض)',
      `${cpn.amount} جنيه`,
      '#d4a017',
      cpn.state === 'upcoming'
        ? `آخر يوم شراء بالحق ${arDay(cpn.lastDay)} · يوم ${arDay(nextSession(cpn.lastDay))} السعر بينزل بقيمته` +
            (cpn.payFrom ? ` · الصرف ${arDay(cpn.payFrom)}` : '')
        : `اتخفّض يوم ${arDay(nextSession(cpn.lastDay))} — النزول ده مش كسر`
    );

  /* الترند العام أول ما يُقرأ: هو سياق كل رقم بعده */
  const tr = cm.trend;
  if (tr?.ok) {
    addLevel(
      'الترند العام',
      tr.label,
      tr.direction === 'up' ? '#17b26a' : tr.direction === 'down' ? '#cf5f66' : '#8a8fa3',
      `${tr.perMonthPct >= 0 ? '+' : '−'}${Math.abs(tr.perMonthPct).toFixed(1)}٪ شهريًا · ` +
        `دقّة ${Math.round(tr.r2 * 100)}٪ · ` +
        (tr.position > 0.6
          ? 'السعر أعلى القناة'
          : tr.position < -0.6
            ? 'السعر أسفل القناة'
            : 'السعر وسط القناة')
    );
  }
  const zv = zoneView();
  if (zv) {
    /* السعر واقف على دعم مثبت: الخطة هي صفقة الدعم نفسها التي في قائمة الفرص،
     * تتحرّك مع السعر كل جلسة. مستويات الساق الكبرى تبقى مرجعًا أسفلها. */
    const z = zv.zone;
    addLevel(
      'منطقة الشراء الآن',
      `${fmtLvl(zv.low)} – ${fmtLvl(zv.high)}`,
      '#17b26a',
      `دعم يقف عنده السعر · قوة ${z.strength} · ارتدّ ${z.reaction.bounces} من ${z.reaction.touches}` +
        (zv.rr != null ? ` · عائد/مخاطرة ${zv.rr}` : '') +
        (state.tf === '1d' ? ' · نفس أرقام «الفرص»' : '')
    );
    addLevel(
      'دخول 1',
      fmtLvl(zv.entry1),
      '#f59e0b',
      zv.inside
        ? 'السعر داخل المنطقة: الشراء بالسعر الحالي — انتظار منتصفها كان أسوأ تاريخيًا (لا يتنفّذ غالبًا إلا والسهم بيضعف)'
        : 'أمر شراء معلّق عند أعلى المنطقة، يُلغى إن لم يتنفّذ خلال 5 جلسات'
    );
    if (zv.entry2 != null) addLevel('دخول 2 (بعد كسر القمة)', fmtLvl(zv.entry2), '#3b82f6', 'بديل: الشراء بعد إغلاق فوق آخر قمة، بالوقف نفسه');
    addLevel(
      'التوازن',
      plan.equilibrium,
      '#94a3b8',
      plan.equilibrium == null ? '' : plan.price > plan.equilibrium ? 'منتصف الساق — السعر فوقه (منطقة مرتفعة)' : 'منتصف الساق — السعر تحته (منطقة مخفّضة)'
    );
    addLevel('وقف الخسارة', fmtLvl(zv.stop), '#cf5f66', 'تحت الدعم بـ 0.4 من متوسط مدى الشمعة — إغلاق تحته يلغي الصفقة');
    // كما في صف الفرصة: الهدف الأول مدى، والثاني رقم واحد (منتصف منطقته) لجني جزء ثانٍ
    zv.targets.forEach((t, i) =>
      i === 0
        ? addLevel('هدف 1', t.high > t.low ? `${fmtLvl(t.low)} – ${fmtLvl(t.high)}` : fmtLvl(t.price), '#17b26a', t.label)
        : addLevel('هدف 2', fmtLvl(t.price), '#17b26a', `${t.label}${t.high > t.low ? ` (${fmtLvl(t.low)} – ${fmtLvl(t.high)})` : ''} · لجني جزء ثانٍ`)
    );
    if (e.ideal && Math.max(e.ideal.top, e.ideal.bottom) < zv.stop)
      addLevel(
        'إن كُسر الدعم: ارتداد أعمق',
        `${e.ideal.bottom} – ${e.ideal.top}`,
        '#64748b',
        'منطقة الارتداد المثالية للساق الكبرى — صفقة أخرى لا تبدأ إلا بعد ضرب الوقف أعلاه'
      );
  } else {
  if (far)
    addLevel(
      'دخول قريب',
      'لا يوجد الآن',
      '#cf5f66',
      `أقرب منطقة شراء تحت السعر بـ ${farPct.toFixed(0)}٪ — أمر بالبعد ده اتنفّذ ${NEAR_HISTORY.farFill}٪ بس من المرات تاريخيًا. استنى السهم يقرب، أو شوف تبويب «سوينج» للفرص القريبة.`
    );
  if (e.ideal)
    addLevel(
      `منطقة ال${plan.sideWord} المثالية`,
      `${e.ideal.bottom} – ${e.ideal.top}`,
      '#17b26a',
      plan.idealSource + (plan.rr.ideal ? ` · عائد/مخاطرة ${plan.rr.ideal}` : '')
    );
  addLevel('دخول مبكر', e.early, '#f59e0b', plan.rr.early ? `عائد/مخاطرة ${plan.rr.early}` : '');
  addLevel(
    'دخول مؤكد (بعد الكسر)',
    e.confirmed,
    '#3b82f6',
    plan.rr.confirmed ? `عائد/مخاطرة ${plan.rr.confirmed}` : e.confirmed != null ? 'مفيش هدف محسوب بعده — للمتابعة بس' : ''
  );
  addLevel('التوازن', plan.equilibrium, '#94a3b8');
  addLevel('وقف الخسارة', plan.stop, '#cf5f66');
  plan.targets.forEach((t, i) => addLevel(`هدف ${i + 1}`, t.price, '#17b26a', t.label));
  }

  /* توافق الأطر */
  const htf = $('an-htf');
  htf.innerHTML = '';
  const mk = (label, bias) => {
    const s = document.createElement('span');
    const txt = bias == null ? '—' : labelBias(bias);
    s.textContent = `${label}: ${txt}`;
    s.className = bias === 'bull' ? 'up' : bias === 'bear' ? 'down' : '';
    htf.appendChild(s);
  };
  mk('الفريم الحالي', plan.bias);
  mk('اليومي', plan.htf.daily);
  mk('الأسبوعي', plan.htf.weekly);
  if (plan.rsi != null) {
    const s = document.createElement('span');
    s.textContent = `RSI: ${plan.rsi}`;
    htf.appendChild(s);
  }

  renderExpectationPanel();
  renderFairPanel();
  renderSwingPanel();
  renderLiquidityPanel();
  renderWavesPanel();
  renderMoneyFlowPanel();
  renderFundaPanel();
  renderBehaviorPanel();
  renderConfluencePanel();

  /* قائمة التحقق */
  const ck = $('an-checklist');
  ck.innerHTML = '';
  plan.checklist.forEach((c) => {
    const li = document.createElement('li');
    li.className = c.ok ? 'yes' : 'no';
    const mkEl = document.createElement('span');
    mkEl.className = 'mk';
    mkEl.textContent = c.ok ? '✅' : '▫️';
    const tx = document.createElement('span');
    tx.textContent = c.text;
    li.append(mkEl, tx);
    ck.appendChild(li);
  });

  /* الأحداث */
  const ev = $('an-events');
  ev.innerHTML = '';
  (A.events || [])
    .slice(-6)
    .reverse()
    .forEach((x) => {
      const li = document.createElement('li');
      const a = document.createElement('span');
      a.textContent = `${x.kind} ${x.dir === 'bull' ? 'صاعد' : 'هابط'}`;
      a.className = x.dir === 'bull' ? 'up' : 'down';
      const b = document.createElement('span');
      b.className = 'muted small';
      b.textContent = `${roundPrice(x.level)} · ${new Date(x.breakTime * 1000).toLocaleDateString('ar-EG')}`;
      li.append(a, b);
      ev.appendChild(li);
    });
}

/* ------------------------------------------------------------------ */
/* ماسح الفرص                                                           */
/* ------------------------------------------------------------------ */

let scanAbort = null;

function opportunityRow(r) {
  const el = document.createElement('div');
  el.className = 'op' + (r.isReal ? ' real' : '') + (r.isClean ? ' clean' : '');
  el.onclick = () => selectSymbol(r.symbol);

  const r1 = document.createElement('div');
  r1.className = 'r1';
  const nm = document.createElement('span');
  nm.className = 'nm';
  nm.textContent = r.name;
  const tag = document.createElement('span');
  tag.className = 'tag buy';
  tag.textContent = 'شراء';
  r1.append(nm, tag);

  // جوهر الصف: الصفقة من أين إلى أين
  const deal = document.createElement('div');
  deal.className = 'deal';
  const part = (cls, label, value) => {
    const w = document.createElement('span');
    w.className = cls;
    const l = document.createElement('span');
    l.className = 'lbl';
    l.textContent = label;
    // الأرقام تبقى بترتيبها اللاتيني داخل نص عربي
    const v = document.createElement('bdi');
    v.textContent = value;
    w.append(l, v);
    return w;
  };
  deal.append(
    part('from', 'من ', `${fmtLvl(r.entryLow)} – ${fmtLvl(r.entryHigh)}`),
    Object.assign(document.createElement('span'), { className: 'arrow', textContent: '←' }),
    part('to', 'إلى ', `${fmtLvl(r.targetLow)} – ${fmtLvl(r.targetHigh)}`),
    ...(r.target2 != null ? [part('to2', 'ثم ', fmtLvl(r.target2))] : []),
    part('stop', 'وقف ', fmtLvl(r.stop))
  );

  el.append(r1, deal);

  if (r.zone && r.tradeFromZone) {
    const zl = document.createElement('div');
    zl.className = 'zoneline';
    zl.innerHTML =
      `واقف عند دعم ` +
      `<b>${r.zone.low.toFixed(r.zone.low < 1 ? 4 : 2)} – ${r.zone.high.toFixed(r.zone.high < 1 ? 4 : 2)}</b>` +
      ` · قوة <b>${r.zone.strength}</b> · <b>${r.zone.factors}</b> عوامل` +
      ` · ارتدّ <b>${r.zone.bounces}</b> من <b>${r.zone.touches}</b>`;
    el.appendChild(zl);
    const f = document.createElement('div');
    f.className = 'factors';
    f.textContent = r.zone.topFactors.join(' · ');
    el.appendChild(f);
  }

  if (r.swing) {
    const sw = document.createElement('div');
    sw.className = 'swingline ' + (r.swing.fit ? 'fit' : r.swing.level === 'no' ? 'no' : 'out');
    const head = document.createElement('b');
    head.textContent = (r.swing.level === 'no' ? '✖ ' : r.swing.level === 'yes' ? '✅ ' : '⚠ ') + r.swing.label;
    const dur = document.createElement('span');
    dur.textContent = r.swing.hold
      ? `المدة المعتادة لبلوغ الهدف: ${r.swing.hold.label}`
      : 'مدة الاحتفاظ المعتادة غير معروفة (اختبار تاريخي غير كافٍ)';
    sw.append(head, dur);
    if (r.swing.level === 'no' && r.swing.blockers?.length) {
      const why = document.createElement('span');
      why.className = 'why';
      why.textContent = r.swing.blockers.join(' · ');
      sw.appendChild(why);
    } else if (r.swing.level === 'caution' && r.swing.caution?.length) {
      const why = document.createElement('span');
      why.className = 'why';
      why.textContent = 'تحفّظات: ' + r.swing.caution.slice(0, 3).join(' · ');
      sw.appendChild(why);
    }
    el.appendChild(sw);
  }

  const r3 = document.createElement('div');
  r3.className = 'r3';
  const bits = [];
  if (r.inside) bits.push('<b class="hot">السعر داخل المنطقة</b>');
  else if (r.sessions != null)
    bits.push(`يبعد <b>${Math.abs(r.distancePct).toFixed(1)}٪</b> · ${r.sessions.toFixed(1)} جلسة`);
  bits.push(`حركة <b>${Math.abs(r.movePct).toFixed(1)}٪</b>`);
  if (r.rr != null) bits.push(`عائد <b>${r.rr}</b>`);
  if (r.hitRate != null) bits.push(`تحقّق <b>${Math.round(r.hitRate * 100)}٪</b>`);
  r3.innerHTML = bits.join(' · ');

  el.appendChild(r3);
  return el;
}

function renderScanList() {
  const el = $('scan-list');
  el.innerHTML = '';
  const rows = (state.scanRows || []).filter((r) => recommendable(r.symbol));
  const mode = state.scanMode || 'clean';
  const MODE_NAME = { clean: 'خطة نظيفة', real: 'منطقة قوية', all: 'خطة' };
  const wantBuy = $('scan-buy').checked;
  const wantSell = $('scan-sell').checked;
  const nearOnly = $('scan-near').checked;
  const swingOnly = $('scan-swing').checked;

  const afterMode = rows.filter((r) => (mode === 'real' ? r.isReal : mode === 'clean' ? r.isClean : true));
  const filtered = afterMode
    .filter((r) => !swingOnly || r.swing?.fit)
    .filter((r) => (r.direction === 'long' ? wantBuy : wantSell))
    .filter((r) => !nearOnly || r.inside || (r.sessions != null && r.sessions <= 4))
    .sort(SORTS[$('scan-sort').value || 'quality'].fn);

  if (!filtered.length) {
    const p = document.createElement('div');
    p.className = 'scan-empty';
    if (!rows.length) {
      p.innerHTML = '<b>اضغط «افحص كل الأسهم»</b>يعرض صفقة كل أداة في سطر واحد.';
    } else if (swingOnly && afterMode.length) {
      const hidden = afterMode.filter((r) => !r.swing?.fit).length;
      p.innerHTML =
        `<b>لا فرصة تنفع سوينج أسبوع–أسبوعين الآن.</b>` +
        `${hidden} ${MODE_NAME[mode]} خارج هذه النافذة: مدتها المعتادة أطول، أو الحكم سلبي، أو لا اختبار تاريخي يكفي. ` +
        'ألغِ «سوينج أسبوع–أسبوعين فقط» لرؤيتها مع سبب كل منها.';
    } else if (mode === 'clean') {
      p.innerHTML =
        '<b>لا توجد خطة نظيفة الآن.</b>' +
        'لا سهم فوق متوسط 200 يومًا وخطته عائدها/مخاطرتها ≥ 2 في هذه اللحظة. ' +
        'هذه إجابة صحيحة لا خلل — اضغط «كل الخطط» لرؤية الباقي مع العلم أن الأضعف تاريخيًا فيها.';
    } else if (mode === 'real') {
      p.innerHTML =
        '<b>لا توجد منطقة قوية يقف عندها سهم الآن.</b>' +
        'اضغط «كل الخطط» لرؤية الخطط التي تنتظر عودة السعر.';
    } else {
      p.innerHTML = '<b>لا توجد فرص تطابق هذه التصفية.</b>جرّب إلغاء «القريبة فقط».';
    }
    el.appendChild(p);
    return;
  }
  filtered.forEach((r) => el.appendChild(opportunityRow(r)));
}

async function runScan() {
  if (scanAbort) {
    scanAbort.abort();
    scanAbort = null;
  }
  const ctrl = new AbortController();
  scanAbort = ctrl;

  const btn = $('scan-run');
  const prog = $('scan-progress');
  const bar = prog.querySelector('i');
  const txt = prog.querySelector('span');
  btn.disabled = true;
  btn.textContent = 'جارٍ الفحص…';
  prog.hidden = false;

  // المؤشر المحسوب ليس أداة تُشترى، والبنوك التقليدية مستبعدة بطلب المستخدم: لا تُعرض «فرصة»
  const items = MARKETS.flatMap((m) => m.items).filter((i) => recommendable(i.symbol));
  state.scanRows = [];

  try {
    const rows = await scanAll(items, (sym, tf) => api.chart(sym, tf), {
      tf: '1d', // السوينج يُقاس بالأيام، فالفحص يوميًا أيًّا كان الفريم المعروض
      signal: ctrl.signal,
      onProgress: (done, total, found) => {
        bar.style.width = (done / total) * 100 + '%';
        txt.textContent = `${done} من ${total} · ${found} فرصة`;
      },
    });
    if (ctrl.signal.aborted) return;
    state.scanRows = rows;
    state.scanAt = Date.now();
    renderScanList();
    if (swingTab.rendered) renderSwingTab();
    const cleanCount = rows.filter((r) => r.isClean).length;
    toast(`اكتمل الفحص: ${cleanCount} خطة نظيفة · ${rows.length} خطة من ${items.length} أداة`);
  } catch (err) {
    toast('تعذّر إكمال الفحص: ' + (err.message || err));
  } finally {
    btn.disabled = false;
    btn.textContent = 'افحص كل الأسهم';
    prog.hidden = true;
    if (scanAbort === ctrl) scanAbort = null;
  }
}

function setupScanner() {
  const sel = $('scan-sort');
  Object.entries(SORTS).forEach(([k, v]) => {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = v.label;
    sel.appendChild(o);
  });
  sel.value = 'swing';
  sel.onchange = renderScanList;
  $('scan-mode').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.scanMode = b.dataset.mode;
    document.querySelectorAll('#scan-mode button').forEach((x) => x.classList.toggle('active', x === b));
    renderScanList();
  });
  ['scan-buy', 'scan-sell', 'scan-near', 'scan-swing'].forEach((id) => ($(id).onchange = renderScanList));
  $('scan-run').onclick = runScan;
  renderScanList();
}

function renderExpectationPanel() {
  const el = $('an-expect');
  el.innerHTML = '';
  const plan = state.plan;
  const bt = state.backtest;

  if (!plan || !plan.ok || plan.direction === 'none') {
    const p = document.createElement('div');
    p.className = 'none';
    p.textContent = 'لا توجد خطة قائمة لقياس قربها.';
    el.appendChild(p);
    return;
  }

  /* ---- قرب منطقة الدخول ---- */
  const d = plan.entryDistance;
  if (d) {
    const lab = d.inside ? { text: 'السعر داخل منطقة الدخول الآن', tone: 'now' } : proximityLabel(d.sessions);
    const box = document.createElement('div');
    box.className = 'prox ' + (lab?.tone || '');
    const icon = document.createElement('span');
    icon.style.fontSize = '18px';
    icon.textContent = d.inside ? '🎯' : d.sessions <= 4 ? '⏳' : '🕓';
    const t = document.createElement('div');
    const b = document.createElement('span');
    b.className = 'big';
    b.textContent = lab ? lab.text : '—';
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = d.inside
      ? `منطقة ال${plan.sideWord} ${plan.entries.ideal.bottom} – ${plan.entries.ideal.top}`
      : `يبعد ${Math.abs(d.pct).toFixed(1)}٪ عن السعر` +
        (d.sessions != null ? ` · نحو ${d.sessions.toFixed(1)} جلسة بالحركة المعتادة` : '');
    t.append(b, sub);
    box.append(icon, t);
    el.appendChild(box);
  }

  /* ---- احتمال وصول السعر إلى منطقة الدخول ---- */
  const enough = bt && bt.ok && bt.enough;
  if (enough) {
    const r = bt.entryReach;
    const box = document.createElement('div');
    box.className = 'trow';
    const top = document.createElement('div');
    top.className = 'top';
    const nm = document.createElement('span');
    nm.className = 'name';
    nm.textContent = 'وصول السعر لمنطقة الدخول';
    const pct = document.createElement('span');
    pct.className = 'pct';
    pct.textContent = Math.round(r.rate * 100) + '٪';
    top.append(nm, pct);
    const bar = document.createElement('div');
    bar.className = 'hitbar';
    const fill = document.createElement('i');
    fill.style.width = r.rate * 100 + '%';
    bar.appendChild(fill);
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent =
      `${r.count} من ${r.sample} إشارة سابقة` +
      (r.medianBars != null ? ` · وسيط الانتظار ${r.medianBars} جلسة` : '');
    box.append(top, bar, meta);
    el.appendChild(box);
  }

  /* ---- الأهداف كمديات مع نسبة التحقّق ---- */
  plan.targets.forEach((t, i) => {
    const box = document.createElement('div');
    box.className = 'trow';

    const top = document.createElement('div');
    top.className = 'top';
    const nm = document.createElement('span');
    nm.className = 'name';
    nm.textContent = `هدف ${i + 1}`;
    const range = document.createElement('span');
    range.className = 'range';
    range.textContent = `${t.low} – ${t.high}`;
    top.append(nm, range);
    box.appendChild(top);

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent =
      `${t.distancePct >= 0 ? 'فوق' : 'تحت'} السعر بـ ${Math.abs(t.distancePct).toFixed(1)}٪` +
      (t.sessions != null ? ` · نحو ${t.sessions.toFixed(1)} جلسة` : '') +
      ` · ${t.fromZone ? `منطقة التقاء بقوة ${t.zoneStrength}` : t.label}`;
    box.appendChild(meta);

    const st = enough ? bt.targets[i] : null;
    if (st && st.sample >= MIN_SAMPLE && st.rate != null) {
      const bar = document.createElement('div');
      bar.className = 'hitbar';
      const fill = document.createElement('i');
      fill.style.width = st.rate * 100 + '%';
      bar.appendChild(fill);
      const line = document.createElement('div');
      line.className = 'meta';
      line.innerHTML =
        `<span class="pct">${Math.round(st.rate * 100)}٪</span> تحقّق تاريخيًا ` +
        `(${st.hits} من ${st.sample} دخول)` +
        (st.medianBars != null ? ` · وسيط ${st.medianBars} جلسة للوصول` : '');
      box.append(bar, line);
    }
    el.appendChild(box);
  });

  /* ---- خلاصة الاختبار ---- */
  if (bt && bt.ok) {
    const sum = document.createElement('div');
    sum.className = 'trow';
    if (bt.enough) {
      const bits = [`${bt.setups} إشارة مُختبرة`];
      if (bt.stopFirst.rate != null)
        bits.push(`الوقف أولًا في ${Math.round(bt.stopFirst.rate * 100)}٪`);
      if (bt.expectancyR != null)
        bits.push(`متوسط العائد ${bt.expectancyR.toFixed(2)} ضعف المخاطرة`);
      sum.innerHTML = `<div class="meta">${bits.join(' · ')}</div>`;
    } else {
      sum.innerHTML = `<div class="meta">الإشارات السابقة أقل من ${MIN_SAMPLE}، والنسب تحتها لا تعني شيئًا فأُخفيت.</div>`;
    }
    el.appendChild(sum);
  } else if (bt && bt.reason) {
    const p = document.createElement('div');
    p.className = 'meta';
    p.textContent = bt.reason;
    el.appendChild(p);
  }

  const cav = document.createElement('div');
  cav.className = 'caveat';
  cav.textContent =
    'النسب مقيسة على تاريخ هذه الأداة بنفس قواعد الخطة، ومتابَعة ' +
    `${(bt && bt.lookahead) || 60} جلسة بعد كل إشارة. القواعد صيغت بعد رؤية هذا التاريخ ` +
    'فالنتيجة متفائلة بطبعها، والماضي لا يضمن المستقبل.';
  el.appendChild(cav);
}

/* ------------------------------------------------------------------ */
/* لوحة تدفّق الأموال                                                  */
/* ------------------------------------------------------------------ */

function renderMoneyFlowPanel() {
  const el = $('an-moneyflow');
  el.innerHTML = '';
  const bars = shownBars();
  const mf = analyzeMoneyFlow(bars);

  if (!mf.ok) {
    const d = document.createElement('div');
    d.className = 'none';
    d.textContent = mf.reason;
    el.appendChild(d);
    return;
  }

  /* الحكم */
  const head = document.createElement('div');
  head.className = 'mf-head ' + (mf.verdict.tone || '');
  const hb = document.createElement('b');
  hb.textContent = mf.verdict.label;
  const hs = document.createElement('span');
  hs.textContent = mf.verdict.text;
  head.append(hb, hs);
  el.appendChild(head);

  /* ميزان الداخل والخارج */
  const inPct = Math.max(0, Math.min(100, mf.inflowShare));
  const bal = document.createElement('div');
  bal.className = 'mf-bal';
  bal.innerHTML =
    `<div class="bar"><i class="in" style="width:${inPct}%"></i><i class="out" style="width:${100 - inPct}%"></i></div>`;
  const lbl = document.createElement('div');
  lbl.className = 'mf-ballbl';
  const unit = state.liquidity?.unit;
  const cur = state.meta?.currency;
  lbl.innerHTML =
    `<span class="up">داخل ${formatActivity(mf.inflow, unit, cur)} · ${inPct.toFixed(0)}٪</span>` +
    `<span class="down">خارج ${formatActivity(mf.outflow, unit, cur)}</span>`;
  el.append(bal, lbl);

  /* الأرقام */
  const grid = document.createElement('div');
  grid.className = 'mf-grid';
  const cell = (label, value, sub, tone) => {
    const c = document.createElement('div');
    c.className = 'mf-cell ' + (tone || '');
    c.innerHTML =
      `<span class="l">${label}</span><bdi class="v">${value}</bdi>` +
      (sub ? `<span class="s">${sub}</span>` : '');
    return c;
  };
  const sign = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(0) + '٪';
  grid.append(
    cell('صافي التدفّق', formatActivity(Math.abs(mf.netValue), unit, cur),
      `${mf.period} جلسة · ${mf.netValue >= 0 ? 'لصالح الشراء' : 'لصالح البيع'}`,
      mf.netValue >= 0 ? 'good' : 'bad'),
    cell('خطّ التراكم', sign(mf.adChange),
      `السعر ${sign(mf.priceChange)} في المدّة نفسها`,
      mf.adChange >= 0 ? 'good' : 'bad'),
    cell('جلسات ثقيلة', String(mf.heavyCount),
      mf.heavyCount ? `${mf.heavyUp} قفلت فوق · ${mf.heavyDown} قفلت تحت` : 'لا جلسة تجاوزت ضعف المعتاد'),
    cell('نشاط المدّة', sign(mf.activityChange), 'مقابل المدّة السابقة',
      mf.activityChange >= 0 ? 'good' : ''),
    cell('تركّز التداول', mf.top3Share.toFixed(0) + '٪',
      'نصيب أكبر ثلاث جلسات من قيمة المدّة',
      mf.top3Share > 50 ? 'bad' : '')
  );
  el.appendChild(grid);

  /* التباعد */
  if (mf.divergence) {
    const d = document.createElement('div');
    d.className = 'mf-div ' + (mf.divergence.kind === 'bullish' ? 'good' : 'bad');
    d.innerHTML = `<b>${mf.divergence.label}</b><span>${mf.divergence.text}</span>`;
    el.appendChild(d);
  }

  /* آثار الجلسات الثقيلة */
  if (mf.heavy.length) {
    const t = document.createElement('div');
    t.className = 'mf-sub';
    t.textContent = 'الجلسات التي تجاوز حجمها ضعف المعتاد';
    el.appendChild(t);
    mf.heavy.forEach((h) => {
      const row = document.createElement('div');
      row.className = 'mf-heavy';
      const d = new Date(h.time * 1000).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' });
      const verdict = h.clv >= 0.6 ? 'أُغلقت قرب القمة' : h.clv <= 0.4 ? 'أُغلقت قرب القاع' : 'أُغلقت في الوسط';
      row.innerHTML =
        `<span class="d">${d}</span>` +
        `<span class="x">×${h.times}</span>` +
        `<span class="p ${h.pct >= 0 ? 'up' : 'down'}">${h.pct >= 0 ? '+' : ''}${h.pct.toFixed(1)}٪</span>` +
        `<span class="c">${verdict}</span>`;
      el.appendChild(row);
    });
  }

  /* التنبيه على حدود القراءة */
  const cav = document.createElement('div');
  cav.className = 'mf-caveat';
  cav.textContent = mf.caveat;
  el.appendChild(cav);

  renderOfficialFlow(el);
}

/* فئات المستثمرين: البورصة تنشر التقسيم للسوق كله لا لكل سهم، فتُعرض أرقام السوق آليًا
 * (tools/investorflow.mjs) بدل خانات الإدخال اليدوي القديمة. */
function renderOfficialFlow(box) {
  box.appendChild(el('div', 'mf-sub', 'مين بيشتري في السوق كله؟ مصريين وعرب وأجانب'));
  const line = investorFlowLine();
  box.appendChild(
    el(
      'div',
      'mf-note',
      line
        ? `${flowWhen(line.s)}: ${line.text}. البورصة بتنشر التقسيم ده للسوق كله مش لكل سهم، والتفاصيل (أفراد ومؤسسات وآخر 5 جلسات) في تبويب «سوينج».`
        : 'أرقام فئات المستثمرين لسه ما وصلتش.'
    )
  );
}

/* ------------------------------------------------------------------ */
/* لوحة المؤشرات الأساسية                                              */
/* ------------------------------------------------------------------ */

const FUNDA_KEY = 'funda';

function fundaAll() {
  return load(FUNDA_KEY, {}) || {};
}
function fundaFor(symbol) {
  return fundaAll()[symbol] || null;
}
function saveFunda(symbol, rec) {
  const all = fundaAll();
  if (rec) all[symbol] = rec;
  else delete all[symbol];
  save(FUNDA_KEY, all);
}

/** بيانات بورصة لندن للمعادن: المخزون، وفرق سعر الكاش عن الثلاثة أشهر */
function renderLmePanel(box) {
  const L = state.meta?.lme;
  if (!L) {
    box.appendChild(el('div', 'none', 'بيانات مخزون LME غير متاحة الآن.'));
    return;
  }
  const n0 = (v) => (v == null ? '—' : Math.round(v).toLocaleString('en-US'));
  const p1 = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}٪`);
  const card = el('div', 'lme');
  card.appendChild(
    el('div', 'lme-date', 'آخر أسعار رسمية: ' + new Date(L.date * 1000).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }))
  );
  const grid = el('div', 'lme-grid');
  const cell = (k, v, cls) => {
    const c = el('div', 'lme-cell');
    c.append(el('span', 'k', k), el('span', 'v ' + (cls || ''), v));
    grid.appendChild(c);
  };
  cell('الثلاثة أشهر (3M)', n0(L.m3) + ' دولار للطن');
  cell('الكاش (فوري)', n0(L.cash) + ' دولار للطن');
  cell('مخزون LME', n0(L.stock) + ' طن');
  cell('المخزون خلال 20 جلسة', p1(L.stock20Pct), L.stock20Pct > 0 ? 'down' : L.stock20Pct < 0 ? 'up' : '');
  cell('المخزون منذ أول السنة', p1(L.stockYtdPct), L.stockYtdPct > 0 ? 'down' : L.stockYtdPct < 0 ? 'up' : '');
  card.appendChild(grid);

  if (L.spread != null) {
    const back = L.spread > 0;
    const v = el('div', 'lme-read');
    v.append(
      el('b', '', `الكاش ${back ? 'أغلى' : 'أرخص'} من الثلاثة أشهر بـ ${n0(Math.abs(L.spread))} دولار — ${back ? 'باكورديشن' : 'كونتانجو'}`),
      el(
        'span',
        '',
        back
          ? 'المشترون يدفعون زيادة للتسليم الفوري، وهي علامة شحّ في المعروض الحاضر.'
          : 'التسليم الفوري أرخص من الآجل، وهي الحالة المعتادة حين يكون المعروض مريحًا.'
      )
    );
    card.appendChild(v);
  }
  if (L.stockYtdPct != null) {
    const up = L.stockYtdPct > 0;
    card.appendChild(
      el(
        'p',
        'hint',
        `المخزون ${up ? 'زاد' : 'قلّ'} ${Math.abs(L.stockYtdPct).toFixed(0)}٪ منذ أول السنة (${n0(L.stockYearStart)} ← ${n0(L.stock)} طن). ` +
          'زيادة المخزون تعني معروضًا متاحًا أكثر وتضغط على السعر عادةً، ونقصه يدعمه — قراءة عامة تتأثر أيضًا بنقل المعدن بين البورصات، لا قاعدة.'
      )
    );
  }
  card.appendChild(el('p', 'hint', 'المصدر: جداول Westmetall لأسعار LME الرسمية.'));
  box.appendChild(card);
}

function renderFundaPanel() {
  const el = $('an-funda');
  el.innerHTML = '';
  const sym = state.symbol;
  const rec = fundaFor(sym);
  const price = state.lastPrice ?? state.bars[state.bars.length - 1]?.close ?? null;

  /* نحاس لندن: بدل القوائم المالية بيانات البورصة نفسها — المخزون وفرق الفوري عن الآجل */
  if (isLme(sym)) {
    renderLmePanel(el);
    return;
  }

  /* المعادن لا قوائم مالية لها، فالقسم كله لا يعنيها */
  if (/=F$/.test(sym) || sym === 'COPA.L') {
    const n = document.createElement('div');
    n.className = 'none';
    n.textContent = 'المؤشرات الأساسية تخصّ الشركات؛ المعادن سلع لا قوائم مالية لها.';
    el.appendChild(n);
    return;
  }

  const res = hasInput(rec) ? computeFundamentals(price, rec) : null;

  /* سبب الإدخال اليدوي — يُقال مرة واحدة حين لا تكون هناك بيانات */
  if (!res) {
    const n = document.createElement('div');
    n.className = 'none';
    n.innerHTML =
      'مزوّد البيانات لا يوفّر أي بيانات أساسية للبورصة المصرية — جُرّب على ستة أسهم ' +
      'فردّ على كلٍّ منها بأنه لا يملك لها بيانات، بينما يوفّرها كاملةً للأسهم الأمريكية. ' +
      '<b>أدخل رقمين من آخر قائمة مالية</b> ويحسب البرنامج الباقي ويحدّثه مع السعر.';
    el.appendChild(n);
  }

  /* النتائج */
  if (res && res.ok) {
    if (res.verdict) {
      const v = document.createElement('div');
      v.className = 'fd-head ' + (res.verdict.tone || '');
      const b = document.createElement('b');
      b.textContent = res.verdict.label;
      const s = document.createElement('span');
      s.textContent = res.verdict.text;
      v.append(b, s);
      el.appendChild(v);
    }

    const grid = document.createElement('div');
    grid.className = 'fd-grid';
    res.items.forEach((it) => {
      const c = document.createElement('div');
      c.className = 'fd-cell ' + (it.tone || '');
      const l = document.createElement('span');
      l.className = 'l';
      l.textContent = it.label;
      const v = document.createElement('bdi');
      v.className = 'v';
      v.textContent = it.value;
      c.append(l, v);
      if (it.verdict) {
        const t = document.createElement('span');
        t.className = 'tag';
        t.textContent = it.verdict;
        c.appendChild(t);
      }
      const hint = document.createElement('span');
      hint.className = 's';
      hint.textContent = it.hint;
      c.appendChild(hint);
      grid.appendChild(c);
    });
    el.appendChild(grid);

    /* التقديرات: لا رقم واحد باسم «القيمة العادلة» بل تقديرات بافتراضاتها */
    if (res.estimates.length) {
      const t = document.createElement('div');
      t.className = 'fd-est-title';
      t.textContent = 'تقديرات القيمة — لا قيمة عادلة واحدة، بل تقدير لكل افتراض';
      el.appendChild(t);

      res.estimates.forEach((e) => {
        const row = document.createElement('div');
        row.className = 'fd-est';
        const top = document.createElement('div');
        top.className = 'top';
        const nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = e.label;
        const val = document.createElement('bdi');
        val.className = 'val';
        val.textContent = fmtPrice(e.value);
        top.append(nm, val);

        const gap = document.createElement('div');
        gap.className = 'gap ' + (e.gapPct >= 0 ? 'up' : 'down');
        gap.textContent =
          e.gapPct >= 0
            ? `أعلى من السعر بـ ${e.gapPct.toFixed(0)}٪`
            : `أدنى من السعر بـ ${Math.abs(e.gapPct).toFixed(0)}٪`;

        const as = document.createElement('div');
        as.className = 'as';
        as.textContent = e.assumption;
        const cv = document.createElement('div');
        cv.className = 'cv';
        cv.textContent = e.caveat;

        row.append(top, gap, as, cv);
        el.appendChild(row);
      });
    }

    res.notes.forEach((n) => {
      const d = document.createElement('div');
      d.className = 'fd-note';
      d.textContent = n;
      el.appendChild(d);
    });
  } else if (res && !res.ok) {
    const d = document.createElement('div');
    d.className = 'fd-note';
    d.textContent = res.reason;
    el.appendChild(d);
  }

  /* نموذج الإدخال */
  const form = document.createElement('div');
  form.className = 'fd-form';
  const mk = (key, label, ph) => {
    const w = document.createElement('label');
    const l = document.createElement('span');
    l.textContent = label;
    const i = document.createElement('input');
    i.type = key === 'asOf' ? 'text' : 'number';
    if (key !== 'asOf') i.step = 'any';
    i.placeholder = ph;
    i.value = rec?.[key] ?? '';
    i.dataset.key = key;
    w.append(l, i);
    return w;
  };
  form.append(
    mk('eps', 'ربحية السهم (آخر ١٢ شهرًا)', 'مثال 8.4'),
    mk('bvps', 'القيمة الدفترية للسهم', 'مثال 52'),
    mk('dps', 'التوزيع النقدي للسهم', 'اختياري'),
    mk('asOf', 'تاريخ القائمة', 'مثال Q3 2026')
  );

  const actions = document.createElement('div');
  actions.className = 'fd-actions';
  const okBtn = document.createElement('button');
  okBtn.className = 'primary sm';
  okBtn.textContent = 'احسب واحفظ';
  okBtn.onclick = () => {
    const next = {};
    form.querySelectorAll('input').forEach((i) => {
      if (i.value !== '') next[i.dataset.key] = i.value;
    });
    saveFunda(sym, hasInput(next) ? next : null);
    renderFundaPanel();
  };
  actions.appendChild(okBtn);

  if (hasInput(rec)) {
    const del = document.createElement('button');
    del.className = 'ghost sm';
    del.textContent = 'مسح';
    del.onclick = () => {
      saveFunda(sym, null);
      renderFundaPanel();
    };
    actions.appendChild(del);
  }
  form.appendChild(actions);
  el.appendChild(form);
}

/* ------------------------------------------------------------------ */
/* القيمة العادلة وملاءمة السوينج                                      */
/* ------------------------------------------------------------------ */

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const CONF_AR = { high: 'مرتفعة', medium: 'متوسطة', low: 'منخفضة' };

function renderFairPanel() {
  const box = $('an-fair');
  box.innerHTML = '';
  const sym = state.symbol;
  if (/=F$/.test(sym) || sym === 'COPA.L' || !/\.CA$/i.test(sym)) {
    box.appendChild(el('div', 'none', 'القيمة العادلة تخصّ أسهم الشركات المصرية التي لها قوائم مالية؛ المعادن والمؤشر لا قوائم لها.'));
    return;
  }
  if (!state.fundData) {
    if (state.fundFailed) {
      box.appendChild(el('div', 'none', 'تعذّر تحميل ملف القوائم المالية، فلا تُحسب القيمة العادلة الآن.'));
      const retry = el('button', 'ghost sm', 'أعد المحاولة');
      retry.onclick = () => loadFunda();
      box.appendChild(retry);
    } else {
      box.appendChild(el('div', 'none', 'جارٍ تحميل القوائم المالية…'));
    }
    return;
  }
  const rec = state.fundData.stocks?.[sym];
  const price = state.lastPrice ?? state.meta?.price ?? state.bars[state.bars.length - 1]?.close ?? null;
  if (!rec) {
    box.appendChild(el('div', 'none', 'لا قوائم مالية لهذا السهم في بيانات التطبيق (المصدر لا يغطّيه)، فلا يُقدَّر له قيمة عادلة.'));
    return;
  }
  const r = estimateFairValue(rec, price, state.fundData.market, { now: Date.now() });
  if (!r.ok) {
    box.appendChild(el('div', 'none', r.reason));
    return;
  }

  if (r.fair == null) {
    box.appendChild(el('div', 'none', 'لا تكفي الطرق المتاحة لتقدير قيمة لهذا السهم (الأرباح أو القيمة الدفترية غير صالحة). الطرق أدناه توضّح السبب.'));
  } else {
    /* ثقة منخفضة (طريقة واحدة غالبًا): الرقم يُعرض لكن بلا لون ولا لهجة حسم */
    const weak = r.confidence.level === 'low';
    const head = el('div', 'fv-head ' + (weak ? 'weak' : r.verdict?.tone || ''));
    head.appendChild(el('div', 'fv-label', weak ? 'تقدير ضعيف الثقة — لا يُعتمد عليه وحده' : 'القيمة العادلة التقديرية'));
    head.appendChild(el('div', 'fv-num', fmtPrice(r.fair) + ' ج'));
    head.appendChild(el('div', 'fv-gap', `${weak ? 'مؤشّر فقط: ' : ''}${r.verdict.label}`));
    head.appendChild(el('div', 'fv-sub', `السعر الحالي ${fmtPrice(r.price)} · المسافة إلى القيمة العادلة ${r.gapPct >= 0 ? '+' : '−'}${Math.abs(r.gapPct).toFixed(0)}٪`));
    box.appendChild(head);

    /* شريط المجال: أين السعر بين أدنى تقدير وأعلاه */
    if (r.low != null && r.high != null && r.high > r.low) {
      const lo = Math.min(r.low, r.price);
      const hi = Math.max(r.high, r.price);
      const pos = (v) => ((v - lo) / (hi - lo)) * 100;
      const bar = el('div', 'fv-range');
      const span = el('div', 'fv-span');
      span.style.left = pos(r.low) + '%';
      span.style.width = pos(r.high) - pos(r.low) + '%';
      const fm = el('i', 'fv-fair');
      fm.style.left = pos(r.fair) + '%';
      const pm = el('i', 'fv-px');
      pm.style.left = pos(r.price) + '%';
      bar.append(span, fm, pm);
      box.appendChild(bar);
      const lg = el('div', 'fv-legend');
      lg.append(el('span', '', `أدنى تقدير ${fmtPrice(r.low)}`), el('span', '', `السعر ▲ ${fmtPrice(r.price)}`), el('span', '', `أعلى تقدير ${fmtPrice(r.high)}`));
      box.appendChild(lg);
    }

    const cf = el('div', 'fv-conf ' + r.confidence.level);
    cf.appendChild(el('b', '', `الثقة في التقدير: ${CONF_AR[r.confidence.level]}`));
    if (r.confidence.reasons.length) cf.appendChild(el('span', '', r.confidence.reasons.join(' · ')));
    box.appendChild(cf);
  }

  /* الطرق: القيمة أو سبب الاستبعاد */
  box.appendChild(el('div', 'fd-est-title', 'الطرق الأربع (الرقم أعلاه وسيط ما صلح منها):'));
  r.methods.forEach((m) => {
    const row = el('div', 'fv-method' + (m.value == null ? ' off' : ''));
    const top = el('div', 'top');
    top.append(el('span', 'nm', m.label), el('span', 'val', m.value != null ? fmtPrice(m.value) : 'مستبعدة'));
    row.appendChild(top);
    row.appendChild(el('div', 'as', m.value != null ? m.formula : m.reason));
    box.appendChild(row);
  });

  const i = r.inputs;
  box.appendChild(el('div', 'fd-note',
    `مبنية على قوائم ${i.period} (ربحية السهم ${i.eps.toFixed(2)}، قيمته الدفترية ${i.bvps.toFixed(2)})` +
      (i.ageMonths != null ? ` — عمرها ${i.ageMonths} شهرًا` : '') + '.'));

  const ev = el('div', 'fv-evidence');
  ev.appendChild(el('b', '', 'ما الذي يقوله الاختبار التاريخي؟'));
  ev.appendChild(el('span', '',
    'عند قياس الإشارة على الأسهم المصرية 2021–2024 بلا نظر للمستقبل: ارتباط الفجوة بالعائد خلال 12 شهرًا موجب في 4 سنوات من 4، والأرخص تفوّق على الأغلى بنحو 32٪ (فارق غير مؤكد إحصائيًا على عيّنة بهذا الحجم). ' +
    'لكن الإشارة تكاد تختفي عند 6 أشهر. فهي مؤشر تقييم بطيء يُقاس بالسنة، وليست أداة توقيت للسوينج. ' +
    'العيّنة أربع سنوات فقط وفيها تحيّز بقاء وتعويم الجنيه، فلا تُؤخذ حجّة قاطعة.'));
  box.appendChild(ev);
  r.caveats.forEach((c) => box.appendChild(el('div', 'fd-note', '• ' + c)));
  if (state.fundData.generatedAt) {
    box.appendChild(el('div', 'fd-note', 'مصدر القوائم: TradingView (FactSet) — بيانات محدّثة في ' + new Date(state.fundData.generatedAt).toLocaleDateString('ar-EG') + '.'));
  }
}

const STATUS_ICON = { pass: '✔', warn: '▲', fail: '✖', unknown: '؟' };

function renderSwingPanel() {
  const box = $('an-swing');
  box.innerHTML = '';
  const sym = state.symbol;
  if (sym === (MARKET_INDEX)) {
    box.appendChild(el('div', 'none', 'المؤشر المحسوب لا يُتداول؛ التقييم للأسهم والمعادن.'));
    return;
  }
  const s = state.swing;
  if (!s) {
    box.appendChild(el('div', 'none', 'يلزم الإطار اليومي بتاريخ كافٍ (نحو 120 جلسة) لتقييم السوينج.'));
    return;
  }
  if (!s.ok) {
    box.appendChild(el('div', 'none', s.reason));
    return;
  }

  const head = el('div', 'sw-head ' + s.verdict.tone);
  head.appendChild(el('b', '', s.verdict.label));
  head.appendChild(el('span', '', `درجة الملاءمة ${s.score} من 100`));
  box.appendChild(head);
  if (s.verdict.note) box.appendChild(el('div', 'sw-note', s.verdict.note));
  box.appendChild(el('p', 'sw-sum', s.summary));
  if (s.blockers?.length) box.appendChild(el('div', 'sw-block', 'سبب الرفض: ' + s.blockers.join(' · ')));

  /* التوقيت سؤال منفصل: ملاءمة السهم صفة، والصفقة الآن حدث */
  const tm = el('div', 'sw-timing ' + s.timing.tone);
  tm.appendChild(el('b', '', 'هل فيه صفقة الآن؟ ' + s.timing.label));
  tm.appendChild(el('span', '', s.timing.text));
  box.appendChild(tm);

  const list = el('div', 'sw-items');
  s.items.forEach((it) => {
    const row = el('div', 'sw-item ' + it.status);
    row.appendChild(el('span', 'ic', STATUS_ICON[it.status]));
    const body = el('div', 'bd');
    body.appendChild(el('b', '', it.label));
    body.appendChild(el('span', '', it.text));
    row.appendChild(body);
    list.appendChild(row);
  });
  box.appendChild(list);
  s.caveats.forEach((c) => box.appendChild(el('div', 'fd-note', '• ' + c)));
}

/* ------------------------------------------------------------------ */
/* صفقاتي: حاسبة الحجم، متابعة الصفقات، سجلّ النتائج                   */
/* ------------------------------------------------------------------ */

const tradeBars = new Map(); // الرمز → { at, bars }
const fmtMoney = (v) => (v == null || !isFinite(v) ? '—' : `${v < 0 ? '−' : ''}${nf.format(Math.round(Math.abs(v)))}`);
// LRI…PDI: عزل الأرقام ذات الإشارة داخل النص العربي كي لا تنقلب الإشارة إلى الطرف الآخر
const fmtR = (v) => (v == null || !isFinite(v) ? '—' : `\u2066${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}R\u2069`);
const fmtPct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : `\u2066${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}٪\u2069`);

function saveTrades() {
  save('trades', state.trades);
}

/**
 * يملأ الحاسبة من خطة السهم المفتوح الآن: صفقة الدعم الحالي إن وُجدت (أرقام «الفرص»)،
 * وإلا منتصف منطقة الخطة العامة. الملء الآلي يتجدّد مع كل تحديث للخطة حتى يعدّل المستخدم خانة بيده.
 */
function fillCalcFromPlan({ quiet = false } = {}) {
  const p = state.plan;
  const zv = zoneView();
  const before = JSON.stringify(state.calc);
  if (zv) {
    state.calc = {
      symbol: state.symbol,
      auto: true,
      entry: zv.entry1,
      stop: zv.stop,
      t1: zv.targets[0]?.price ?? '',
      t2: zv.targets[1]?.price ?? '',
    };
  } else if (!p?.ok || p.direction !== 'long' || !p.entries?.ideal) {
    if (quiet) return; // لا تُمسح أرقام الحاسبة بصمت لأن البنية تغيّرت أثناء التحديث
    toast('لا خطة شراء لهذا السهم الآن (بنيته غير صاعدة)؛ وُضع السعر الحالي كدخول، أدخل الوقف والأهداف بنفسك.');
    const px = state.lastPrice ?? state.bars[state.bars.length - 1]?.close ?? '';
    state.calc = { entry: px === '' ? '' : +roundPrice(px), stop: '', t1: '', t2: '', symbol: state.symbol, auto: false };
    return;
  } else {
    const z = p.entries.ideal;
    const mid = (z.bottom + z.top) / 2;
    state.calc = {
      symbol: state.symbol,
      auto: true,
      entry: +roundPrice(mid),
      stop: +roundPrice(p.stop),
      t1: p.targets[0] ? +roundPrice(p.targets[0].price) : '',
      t2: p.targets[1] ? +roundPrice(p.targets[1].price) : '',
    };
  }
  // الحاسبة معروضة: تُعاد رسمها إن تغيّر رقم فعلًا (لا مع كل تحديث فيضيع موضع المؤشر)
  if (quiet && JSON.stringify(state.calc) !== before && document.getElementById('calc-weather')) renderTradesPanel();
}

function openCalculator() {
  if (state.calc.symbol !== state.symbol) fillCalcFromPlan();
  if (isCompact()) setView('side', 'trades');
  else selectSideTab('trades');
}

function calcInput(label, key, store, { step = 'any', unit = '' } = {}) {
  const w = el('label', 'calc-f');
  w.appendChild(el('span', '', label + (unit ? ` (${unit})` : '')));
  const i = document.createElement('input');
  i.type = 'number';
  i.step = step;
  i.inputMode = 'decimal';
  i.value = store[key] ?? '';
  i.oninput = () => {
    store[key] = i.value === '' ? '' : Number(i.value);
    // رقم عدّله المستخدم بيده لا يطغى عليه تحديث الخطة
    if (store === state.calc) store.auto = false;
    if (store === state.tradeSettings) save('tradeSettings', state.tradeSettings);
    renderCalcResult();
  };
  w.appendChild(i);
  return w;
}

function currentSize() {
  const c = state.calc;
  const S = state.tradeSettings;
  const isEgx = /\.CA$/i.test(c.symbol || state.symbol);
  return sizePosition({
    capital: S.capital,
    riskPct: S.riskPct,
    feePct: S.feePct,
    entry: c.entry,
    stop: c.stop,
    targets: [c.t1, c.t2],
    adtv: isEgx && state.liquidity?.ok && c.symbol === state.symbol ? state.liquidity.avg20 : null,
    atr: c.symbol === state.symbol ? state.plan?.atr : null,
  });
}

function renderTradesPanel() {
  const box = $('trade-calc');
  box.innerHTML = '';
  const c = state.calc;
  const sym = c.symbol || state.symbol;
  const d = describe(sym);

  box.appendChild(el('h4', '', `🧮 حاسبة الحجم — ${d ? d.ar : sym}`));
  box.appendChild(el('p', 'calc-hint', 'الحجم يُشتق من خسارتك عند الوقف لا من حماسك: تحدّد كم تقبل أن تخسر، فيخرج عدد الأسهم.'));
  const g1 = el('div', 'calc-grid');
  g1.append(
    calcInput('رأس المال', 'capital', state.tradeSettings, { unit: 'ج' }),
    calcInput('المخاطرة في الصفقة', 'riskPct', state.tradeSettings, { unit: '٪' }),
    calcInput('عمولة الجانب', 'feePct', state.tradeSettings, { unit: '٪ تقديرية' })
  );
  box.appendChild(g1);
  const wx = el('p', 'calc-hint wx-calc');
  wx.id = 'calc-weather';
  wx.hidden = true;
  box.appendChild(wx);
  const g2 = el('div', 'calc-grid');
  g2.append(calcInput('الدخول', 'entry', c), calcInput('الوقف', 'stop', c), calcInput('الهدف 1', 't1', c), calcInput('الهدف 2', 't2', c));
  box.appendChild(g2);

  const row = el('div', 'calc-actions');
  const fill = el('button', 'ghost sm', 'املأ من خطة السهم المفتوح');
  fill.onclick = () => {
    fillCalcFromPlan();
    renderTradesPanel();
  };
  row.appendChild(fill);
  box.appendChild(row);

  box.appendChild(el('div', 'calc-result', ''));
  box.lastChild.id = 'calc-result';
  box.appendChild(el('p', 'calc-hint', 'العمولة 0.2٪ للجانب افتراض تقريبي: عدّلها حسب شركة السمسرة. ليست توصية؛ القرار قرارك.'));
  renderCalcResult();
  renderWeatherCalcLine();
  renderOpenTrades();
  renderTradeStats();
}

function renderCalcResult() {
  const out = $('calc-result');
  if (!out) return;
  out.innerHTML = '';
  const r = currentSize();
  if (!r.ok) {
    out.appendChild(el('div', 'none', r.reason));
    return;
  }
  const kv = el('div', 'calc-kv');
  const add = (l, v, cls) => {
    const d = el('div', cls || '');
    d.append(el('span', '', l), el('b', '', v));
    kv.appendChild(d);
  };
  add('عدد الأسهم', nf.format(r.shares), 'big');
  add('قيمة المركز', `${fmtMoney(r.value)} ج (${r.valuePct.toFixed(0)}٪ من رأس المال)`);
  add('أقصى خسارة عند الوقف', `${fmtMoney(r.actualRisk)} ج (${r.actualRiskPct.toFixed(2)}٪)`, 'down');
  add('بعد الوقف يبعد', `${r.stopDistancePct.toFixed(1)}٪ عن الدخول`);
  add('تعادل الصفقة (بعد العمولة)', fmtPrice(r.breakeven));
  r.targets.forEach((t, i) => add(`هدف ${i + 1}: ${fmtPrice(t.price)} (${fmtPct(t.pct)})`, `${fmtMoney(t.net)} ج صافي = ${fmtR(t.rNet)}`, t.rNet >= 1.5 ? 'up' : ''));
  out.appendChild(kv);
  r.warnings.forEach((w) => out.appendChild(el('div', 'calc-warn', '⚠ ' + w)));

  const b = el('button', 'primary sm wide', '✅ سجّل الصفقة وتابعها');
  b.onclick = () => {
    const c = state.calc;
    const t = openTrade(
      { symbol: c.symbol || state.symbol, entry: c.entry, stop: c.stop, targets: [c.t1, c.t2].filter(Boolean), feePct: state.tradeSettings.feePct },
      r
    );
    state.trades = [t, ...state.trades];
    saveTrades();
    toast('سُجّلت الصفقة. تُتابَع في الأسفل كلما فتحت هذا التبويب.');
    renderOpenTrades();
    renderTradeStats();
  };
  out.appendChild(b);
}

async function barsForTrade(symbol) {
  const hit = tradeBars.get(symbol);
  if (hit && Date.now() - hit.at < 60e3) return hit.bars;
  try {
    const data = await api.chart(symbol, '1d');
    tradeBars.set(symbol, { at: Date.now(), bars: data.bars || [] });
    return data.bars || [];
  } catch {
    return hit?.bars || [];
  }
}

async function renderOpenTrades() {
  const box = $('trade-open');
  const open = state.trades.filter((t) => !t.exit);
  box.innerHTML = '';
  box.appendChild(el('h4', 'sec-sub', `الصفقات المفتوحة (${open.length})`));
  if (!open.length) {
    box.appendChild(el('div', 'muted small calc-empty', 'لا صفقات مفتوحة. احسب حجم صفقة ثم «سجّل الصفقة وتابعها».'));
    return;
  }
  box.appendChild(el('div', 'calc-hint', 'المتابعة تجري وقت فتح هذا التبويب لا في الخلفية: التطبيق لا يراقب أسعارك وهو مغلق.'));
  for (const t of open) {
    const card = el('div', 'trade-card');
    box.appendChild(card);
    const bars = await barsForTrade(t.symbol);
    const atrArr = bars.length > 20 ? Ind.atr(bars, 14) : null;
    const typical = t.symbol === state.symbol && state.backtest?.ok ? state.backtest.targets?.[0]?.medianBars : null;
    const tr = trackTrade(t, bars, { atr: atrArr ? atrArr[atrArr.length - 1] : null, typicalDays: typical });
    renderTradeCard(card, t, tr);
  }
}

function renderTradeCard(card, t, tr) {
  card.innerHTML = '';
  const d = describe(t.symbol);
  const head = el('div', 'tc-head');
  const nm = el('b', '', d ? d.ar : t.symbol);
  nm.onclick = () => selectSymbol(t.symbol);
  const x = el('button', 'x', '×');
  x.title = 'حذف السجل';
  x.onclick = () => {
    if (!confirm('حذف هذه الصفقة من السجل؟')) return;
    state.trades = state.trades.filter((z) => z.id !== t.id);
    saveTrades();
    renderOpenTrades();
    renderTradeStats();
  };
  head.append(nm, x);
  card.appendChild(head);

  const sub = `${nf.format(t.shares)} سهم · دخول ${fmtPrice(t.entry)} · وقف ${fmtPrice(t.stop)}` +
    (t.targets.length ? ` · أهداف ${t.targets.map(fmtPrice).join(' / ')}` : '');
  card.appendChild(el('div', 'tc-sub', sub));
  if (!tr.ok) {
    card.appendChild(el('div', 'none', tr.reason));
    return;
  }

  const STATUS = {
    open: ['مفتوحة', ''],
    partial: ['بلغت هدفًا', 'up'],
    'target-hit': ['بلغت كل الأهداف', 'up'],
    'stop-hit': ['لامست الوقف', 'down'],
  };
  const [stLabelBase, stCls] = STATUS[tr.status];
  const stLabel = tr.status === 'stop-hit' && tr.reached?.some((x) => x != null) ? 'لامست الوقف بعد أن بلغت هدفًا' : stLabelBase;
  const line = el('div', 'tc-line');
  line.append(
    el('span', 'tc-pnl ' + (tr.pnl >= 0 ? 'up' : 'down'), `${fmtMoney(tr.pnl)} ج · ${fmtPct(tr.pnlPct)} · ${fmtR(tr.rNow)}`),
    el('span', 'tc-st ' + stCls, stLabel)
  );
  card.appendChild(line);
  card.appendChild(el('div', 'tc-sub',
    `السعر ${fmtPrice(tr.price)} · يبعد عن الوقف ${tr.toStopPct.toFixed(1)}٪` +
      (tr.toTargetPct != null ? ` · عن الهدف التالي ${tr.toTargetPct.toFixed(1)}٪` : '') +
      ` · ${tr.sessions} جلسة`));
  tr.notes.forEach((n) => card.appendChild(el('div', 'calc-warn', '⚠ ' + n)));

  if (tr.trail) {
    const row = el('div', 'tc-trail');
    row.appendChild(el('span', '', `اقتراح: ارفع الوقف إلى ${fmtPrice(tr.trail.price)} — ${tr.trail.rule}`));
    const ap = el('button', 'ghost sm', 'طبّق');
    ap.onclick = () => {
      t.stop = +roundPrice(tr.trail.price);
      saveTrades();
      renderOpenTrades();
    };
    row.appendChild(ap);
    card.appendChild(row);
  }

  const act = el('div', 'tc-actions');
  const close = el('button', 'ghost sm', 'أغلق الصفقة');
  close.onclick = () => {
    act.innerHTML = '';
    const defPx = tr.status === 'stop-hit' ? t.stop : tr.price;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.step = 'any';
    inp.value = defPx;
    const ok = el('button', 'primary sm', 'تأكيد سعر الخروج');
    ok.onclick = () => {
      const px = Number(inp.value);
      if (!(px > 0)) return toast('أدخل سعر خروج صحيحًا.');
      state.trades = state.trades.map((z) => (z.id === t.id ? closeTrade(z, px) : z));
      saveTrades();
      renderOpenTrades();
      renderTradeStats();
    };
    act.append(el('span', 'muted small', 'سعر الخروج الفعلي:'), inp, ok);
  };
  act.appendChild(close);
  card.appendChild(act);
}

function renderTradeStats() {
  const box = $('trade-stats');
  box.innerHTML = '';
  const closed = state.trades.filter((t) => t.exit);
  box.appendChild(el('h4', 'sec-sub', `سجلّ الصفقات المغلقة (${closed.length})`));
  const s = journalStats(state.trades);
  if (!s.ok) {
    box.appendChild(el('div', 'muted small calc-empty', 'لا صفقات مغلقة بعد. نتائجك الحقيقية هنا هي أصدق تقييم لطريقتك.'));
    return;
  }
  const kv = el('div', 'calc-kv');
  const add = (l, v, cls) => {
    const dd = el('div', cls || '');
    dd.append(el('span', '', l), el('b', '', v));
    kv.appendChild(dd);
  };
  add('نسبة النجاح', `${(s.winRate * 100).toFixed(0)}٪ (بين ${(s.winRateCI.lo * 100).toFixed(0)} و${(s.winRateCI.hi * 100).toFixed(0)}٪)`);
  add('متوسط الصفقة', fmtR(s.avgR) + (s.avgRCI ? ` (بين ${fmtR(s.avgRCI.lo)} و${fmtR(s.avgRCI.hi)})` : ''), s.avgR >= 0 ? 'up' : 'down');
  add('الصافي الكلي', `${fmtMoney(s.totalPnl)} ج`, s.totalPnl >= 0 ? 'up' : 'down');
  if (s.profitFactor != null) add('عامل الربح', s.profitFactor.toFixed(2));
  add('الأفضل / الأسوأ', `${fmtR(s.bestR)} / ${fmtR(s.worstR)}`);
  box.appendChild(kv);
  if (s.note) box.appendChild(el('div', 'calc-warn', '⚠ ' + s.note));

  closed.slice(0, 8).forEach((t) => {
    const d = describe(t.symbol);
    const r = el('div', 'trade-row');
    r.append(
      el('span', '', d ? d.ar : t.symbol),
      el('span', t.exit.pnl >= 0 ? 'up' : 'down', `${fmtMoney(t.exit.pnl)} ج · ${fmtR(t.exit.rMultiple)}`)
    );
    box.appendChild(r);
  });
}

/* ------------------------------------------------------------------ */
/* لوحة سلوك السهم                                                     */
/* ------------------------------------------------------------------ */

function renderBehaviorPanel() {
  const el = $('an-behavior');
  el.innerHTML = '';
  const f = state.behavior;

  if (!f || !f.ok) {
    const p = document.createElement('div');
    p.className = 'none';
    p.textContent = (f && f.reason) || 'دراسة السلوك غير متاحة.';
    el.appendChild(p);
    return;
  }

  /* الطبع العام */
  const head = document.createElement('div');
  head.className = 'bh-head ' + f.character.id;
  const b = document.createElement('b');
  b.textContent = f.character.label;
  const note = document.createElement('span');
  note.textContent = f.character.note;
  head.append(b, note);
  el.appendChild(head);

  /* الصفات، الأقوى أولًا */
  const order = { high: 0, medium: 1, low: 2 };
  [...f.traits]
    .sort((x, y) => order[x.weight] - order[y.weight])
    .forEach((t) => {
      const row = document.createElement('div');
      row.className = 'bh-trait w-' + t.weight;
      const h = document.createElement('div');
      h.className = 'bh-title';
      h.textContent = t.title;
      const d = document.createElement('div');
      d.className = 'bh-detail';
      d.textContent = t.detail;
      const a = document.createElement('div');
      a.className = 'bh-action';
      a.textContent = t.action;
      row.append(h, d, a);
      el.appendChild(row);
    });

  /* الأرقام الخام لمن يريد التحقّق */
  const grid = document.createElement('div');
  grid.className = 'bh-grid';
  const cell = (label, value, sub) => {
    const c = document.createElement('div');
    c.className = 'bh-cell';
    const l = document.createElement('span');
    l.className = 'l';
    l.textContent = label;
    const v = document.createElement('bdi');
    v.className = 'v';
    v.textContent = value;
    c.append(l, v);
    if (sub) {
      const s = document.createElement('span');
      s.className = 's';
      s.textContent = sub;
      c.appendChild(s);
    }
    return c;
  };
  const pct = (x) => (x == null ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}٪`);
  const s3 = f.spike.after[3];
  const d3 = f.dip.after[3];
  grid.append(
    cell('تقلّب الجلسة', f.dailyVolPct.toFixed(2) + '٪', `حدّ الطفرة ${f.spikeThresholdPct.toFixed(1)}٪`),
    cell(
      'بعد الطفرة (3 جلسات)',
      pct(s3?.excessPct),
      s3?.enough ? `فارقًا عن المعتاد · ${s3.sample} حدثًا · دلالة ${Math.abs(s3.t).toFixed(1)}` : 'عيّنة غير كافية'
    ),
    cell(
      'بعد الهبوط (3 جلسات)',
      pct(d3?.excessPct),
      d3?.enough ? `فارقًا عن المعتاد · ${d3.sample} حدثًا · دلالة ${Math.abs(d3.t).toFixed(1)}` : 'عيّنة غير كافية'
    ),
    cell(
      'موضع الإغلاق في المدى',
      f.closeLocation.mean == null ? '—' : Math.round(f.closeLocation.mean * 100) + '٪',
      '100٪ = يُغلق عند القمة'
    ),
    cell(
      'تتابع الجلسات',
      f.persistence == null ? '—' : f.persistence.toFixed(2),
      f.persistence == null ? '' : f.persistence > 0 ? 'موجب = زخم' : 'سالب = ارتداد'
    ),
    cell(
      'وقف واقعي (5 جلسات)',
      f.risk.medianAdversePct == null ? '—' : f.risk.medianAdversePct.toFixed(1) + '٪',
      f.risk.medianFavorablePct == null
        ? ''
        : `مقابل ارتفاع ${f.risk.medianFavorablePct.toFixed(1)}٪`
    ),
    cell(
      'فوق متوسط 50',
      f.durability.aboveShare == null ? '—' : Math.round(f.durability.aboveShare * 100) + '٪',
      f.durability.medianRun == null ? '' : `وسيط الفترة ${f.durability.medianRun} جلسة`
    ),
    cell('العيّنة', `${f.bars} جلسة`, `${f.spike.count} طفرة · ${f.dip.count} هبوط`)
  );
  el.appendChild(grid);

  /* الخلاصة العملية */
  if (f.playbook.length) {
    const pb = document.createElement('div');
    pb.className = 'bh-playbook';
    const t = document.createElement('div');
    t.className = 'bh-pb-title';
    t.textContent = 'كيف تتعامل معه شراءً';
    pb.appendChild(t);
    const ul = document.createElement('ul');
    f.playbook.forEach((line) => {
      const li = document.createElement('li');
      li.textContent = line;
      ul.appendChild(li);
    });
    pb.appendChild(ul);
    el.appendChild(pb);
  }
}

function renderLiquidityPanel() {
  const el = $('an-liquidity');
  el.innerHTML = '';
  const L = state.liquidity;

  if (!L || !L.ok) {
    const p = document.createElement('div');
    p.className = 'none';
    p.textContent = (L && L.reason) || 'تحليل السيولة غير متاح.';
    el.appendChild(p);
    return;
  }

  const fmt = (v) => formatActivity(v, L.unit, L.currency);

  /* العنوان: هل السيولة تزيد أم تنقص؟ */
  const head = document.createElement('div');
  head.className =
    'headline ' + (L.trend.direction === 'up' ? 'up' : L.trend.direction === 'down' ? 'down' : '');
  const arrow = document.createElement('span');
  arrow.className = 'arrow ' + (L.trend.direction === 'up' ? 'up' : L.trend.direction === 'down' ? 'down' : 'muted');
  arrow.textContent = L.trend.direction === 'up' ? '▲' : L.trend.direction === 'down' ? '▼' : '■';
  const txt = document.createElement('div');
  txt.className = 'txt';
  const b = document.createElement('b');
  b.textContent = L.trend.label;
  const sp = document.createElement('span');
  sp.textContent =
    `آخر 5 جلسات ${L.trend.pct5v20 >= 0 ? '+' : ''}${L.trend.pct5v20.toFixed(0)}٪ ` +
    `مقابل متوسط 20 جلسة · والعشرون ${L.trend.pct20v60 >= 0 ? '+' : ''}${L.trend.pct20v60.toFixed(0)}٪ مقابل الستين`;
  txt.append(b, sp);
  head.append(arrow, txt);
  el.appendChild(head);

  /* أرقام أساسية */
  const grid = document.createElement('div');
  grid.className = 'grid';
  const cell = (k, v, cls) => {
    const d = document.createElement('div');
    d.className = 'cell';
    const kk = document.createElement('span');
    kk.className = 'k';
    kk.textContent = k;
    const vv = document.createElement('span');
    vv.className = 'v ' + (cls || '');
    vv.textContent = v;
    d.append(kk, vv);
    grid.appendChild(d);
  };

  cell('تداول آخر جلسة', fmt(L.today));
  cell(
    'مقابل المتوسط',
    `${L.todayVsAvgPct >= 0 ? '+' : ''}${L.todayVsAvgPct.toFixed(0)}٪`,
    L.todayVsAvgPct >= 0 ? 'up' : 'down'
  );
  cell('متوسط 20 جلسة', fmt(L.avg20));
  cell('متوسط 60 جلسة', fmt(L.avg60));
  if (L.cmf != null)
    cell('تدفّق تشايكن', L.cmf.toFixed(2), L.cmf > 0.05 ? 'up' : L.cmf < -0.05 ? 'down' : '');
  if (L.mfi != null)
    cell('مؤشر التدفّق', L.mfi.toFixed(0), L.mfi > 55 ? 'up' : L.mfi < 45 ? 'down' : '');
  el.appendChild(grid);

  /* ميزان الأموال الداخلة والخارجة */
  const bar = document.createElement('div');
  bar.className = 'flowbar';
  const inEl = document.createElement('i');
  inEl.className = 'in';
  inEl.style.width = L.flow.inflowShare + '%';
  const outEl = document.createElement('i');
  outEl.className = 'out';
  outEl.style.width = 100 - L.flow.inflowShare + '%';
  bar.append(inEl, outEl);
  const lbl = document.createElement('div');
  lbl.className = 'flowlabel';
  const a1 = document.createElement('span');
  a1.textContent = `على جلسات صاعدة ${L.flow.inflowShare.toFixed(0)}٪`;
  const a2 = document.createElement('span');
  a2.textContent = `هابطة ${(100 - L.flow.inflowShare).toFixed(0)}٪`;
  lbl.append(a1, a2);
  el.append(bar, lbl);

  const net = document.createElement('div');
  net.className = 'cell';
  const nk = document.createElement('span');
  nk.className = 'k';
  nk.textContent = `صافي التدفّق خلال ${L.flow.window} جلسة`;
  const nv = document.createElement('span');
  nv.className = 'v ' + (L.flow.netFlow >= 0 ? 'up' : 'down');
  nv.textContent = (L.flow.netFlow >= 0 ? '+' : '−') + fmt(Math.abs(L.flow.netFlow));
  net.append(nk, nv);
  el.appendChild(net);

  /* السعر والحجم: وصف بلا لون. الحكم بالتجميع أو التصريف للكارت في أول الصفحة وحده */
  const v = document.createElement('div');
  v.className = 'verdict';
  const vb = document.createElement('b');
  vb.textContent = L.volumeRead.verdict;
  const vt = document.createElement('span');
  vt.textContent =
    L.volumeRead.detail +
    (L.volumeRead.kind === 'diverge' && /\.CA$/i.test(state.symbol) ? ' اتجرّب على كل الأسهم من 2017 والسهم بعده مسبقش السوق. الحكم في كارت التجميع والتصريف فوق.' : '');
  v.append(vb, vt);
  el.appendChild(v);

  /* عمق السوق وحجم المركز المريح — للأسهم فقط */
  if (L.depth) {
    const d = document.createElement('div');
    d.className = 'verdict';
    const db = document.createElement('b');
    db.textContent = `عمق السيولة: ${L.depth.level}`;
    const dt = document.createElement('span');
    dt.textContent =
      `${L.depth.note} كمرجع تقريبي، البقاء تحت ${fmt(L.positionHint)} في الصفقة ` +
      'يقلّل أثرك على السعر.';
    d.append(db, dt);
    el.appendChild(d);
  }

  /* جلسات السيولة الاستثنائية */
  if (L.bigDays.length) {
    const t = document.createElement('div');
    t.className = 'k';
    t.style.cssText = 'font-size:10.5px;color:var(--muted);margin-top:4px';
    t.textContent = 'جلسات دخلت فيها سيولة استثنائية';
    el.appendChild(t);
    L.bigDays.slice(0, 3).forEach((d) => {
      const row = document.createElement('div');
      row.className = 'bigday';
      const left = document.createElement('span');
      left.className = d.dir === 'up' ? 'up' : 'down';
      left.textContent = `${d.dir === 'up' ? '▲' : '▼'} ${fmt(d.value)}`;
      const right = document.createElement('span');
      right.className = 'muted';
      right.textContent = `${d.times.toFixed(1)}× المتوسط · ${new Date(d.time * 1000).toLocaleDateString('ar-EG')}`;
      row.append(left, right);
      el.appendChild(row);
    });
  }
}

/** جدول موجات السيولة: لكل قمة، ما صاحب الصعود إليها وما صاحب النزول منها */
function renderWavesPanel() {
  const el = $('an-waves');
  if (!el) return;
  el.innerHTML = '';
  const W = state.waves;
  if (!W || !W.ok) {
    const p = document.createElement('div');
    p.className = 'none';
    p.textContent = (W && W.reason) || 'موجات السيولة غير متاحة.';
    el.appendChild(p);
    return;
  }
  if (!W.waves.length) {
    const p = document.createElement('div');
    p.className = 'none';
    p.textContent = 'لا توجد قمم بحركة كافية على هذا الفريم.';
    el.appendChild(p);
    return;
  }
  const unit = W.unit;
  const cur = state.meta?.currency;
  const fmt = (v) => formatActivity(v, unit, cur);
  const dateOf = (t) => new Date(t * 1000).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: '2-digit' });
  const pct = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}٪`;
  const dayOf = (t) => new Date(t * 1000).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  const mm = (W.minMove * 100).toFixed(1);

  /* خلاصة: كم مرة نزلت القمة بسيولة أضعف أو أقوى من صعودها — على الموجات المكتملة وحدها */
  const done = W.waves.filter((w) => w.read && w.down && w.down.complete);
  if (done.length >= 3) {
    const n = (k) => done.filter((w) => w.read === k).length;
    const sum = document.createElement('div');
    sum.className = 'wv-sum';
    sum.textContent =
      `من آخر ${done.length} قمة: النزول جاء بسيولة أضعف من الصعود في ${n('weaker')}، ` +
      `وأقوى في ${n('stronger')}، ومتقاربة في ${n('similar')}.`;
    el.appendChild(sum);
  }

  const tf = state.tf;
  // [مفرد، مثنى، جمع]: «جلسة، جلستان، 3 جلسات، 11 جلسة»
  const forms = { '1d': ['جلسة', 'جلستان', 'جلسات'], '1wk': ['أسبوع', 'أسبوعان', 'أسابيع'], '1mo': ['شهر', 'شهران', 'أشهر'] }[tf] || ['شمعة', 'شمعتان', 'شموع'];
  const count = (n) => (n === 1 ? forms[0] : n === 2 ? forms[1] : n <= 10 ? `${n} ${forms[2]}` : `${n} ${forms[0]}`);
  const per = forms[0];
  [...W.waves].reverse().forEach((w) => {
    const card = document.createElement('div');
    card.className = 'wv ' + (w.read || '');

    const head = document.createElement('div');
    head.className = 'wv-head';
    const h1 = document.createElement('b');
    h1.textContent = `قمة ${roundPrice(w.high.price)}` + (w.high.confirmed ? '' : ' (لم تتأكد بعد)');
    const h2 = document.createElement('span');
    h2.textContent = dateOf(w.high.time);
    head.append(h1, h2);
    card.appendChild(head);

    const row = (cls, sign, leg, extra, sub) => {
      const r = document.createElement('div');
      r.className = 'wv-row ' + cls;
      const a = document.createElement('span');
      a.className = 'wv-k';
      a.textContent = `${sign} ${extra}`;
      const b = document.createElement('span');
      b.className = 'wv-v';
      b.textContent = fmt(leg.total);
      const c = document.createElement('span');
      c.className = 'wv-avg';
      c.textContent = sub || `${fmt(leg.avg)} / ${per} · من ${dayOf(leg.fromTime)} إلى ${dayOf(leg.toTime)}`;
      r.append(a, b, c);
      card.appendChild(r);
    };
    row('up', '▲ صعود', w.up, `${pct(w.up.movePct)} في ${count(w.up.bars)}`);
    if (w.down && w.down.sameBar) {
      // شمعة ابتلاعية: صعدت إلى القمة ثم نزلت بالحد الأدنى في الجلسة نفسها
      row(
        'down',
        '▼ نزول',
        w.down,
        `${pct(w.down.movePct)} في نفس ${per} القمة`,
        `سيولة ${per} ${dayOf(w.down.toTime)} كلها، وهي محسوبة أيضًا في الصعود لأنها صنعت الطرفين`
      );
    } else if (w.down) {
      row(
        'down',
        '▼ نزول',
        w.down,
        `${pct(w.down.movePct)} في ${count(w.down.bars)}` + (w.down.complete ? '' : ' — جارٍ'),
        w.down.complete
          ? null
          : `${fmt(w.down.avg)} / ${per} · من ${dayOf(w.down.fromTime)} حتى ${dayOf(w.down.toTime)}، ` +
              `ولا يكتمل إلا بارتداد ${mm}٪ من أدنى نقطة`
      );
    } else {
      const r = document.createElement('div');
      r.className = 'wv-row muted';
      r.textContent = '▼ لم يبدأ النزول بعد';
      card.appendChild(r);
    }

    if (w.read) {
      const f = document.createElement('div');
      f.className = 'wv-read';
      f.textContent =
        `${WAVE_READ[w.read]}${w.down.complete ? '' : ' حتى الآن'} ` +
        `(متوسط النزول ${w.ratio.toFixed(1)}× متوسط الصعود لكل ${per})`;
      card.appendChild(f);
    }
    el.appendChild(card);
  });

  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent =
    '▲ الصعود من القاع السابق إلى القمة، و▼ النزول من القمة إلى القاع التالي، وعلى كل ساق نسبة حركة السعر وسيولتها. ' +
    'الرقم ×0.4 على الشارت = متوسط سيولة الجلسة في النزول مقارنة بالصعود. ' +
    'السيولة = قيمة التداول (الحجم × السعر) في كل ساق، والمقارنة العادلة بالمتوسط في الجلسة الواحدة لأن الساقين يختلفان في الطول. ' +
    `القمة أعلى سعر فعلي بين قاعين، والقاع أدنى سعر فعلي بين قمتين، ولا تُحسب الحركة قمة أو قاعًا إلا إذا ارتد السعر عنها ${mm}٪ على الأقل ` +
    '(حدّ يتناسب مع تذبذب هذه الأداة)، أو رجع وراء بداية الساق. ' +
    'وهي قراءة وصفية لما حدث وليست إشارة بحد ذاتها: ' +
    'نزول بسيولة هادئة لا يضمن أن القمة لن تتكرر، ونزول بسيولة عالية لا يؤكد تصريفًا.' +
    (unit === 'contracts' ? ' الأرقام هنا بعدد العقود لأن الخام والمعادن لا تُقاس بمبلغ.' : '');
  el.appendChild(note);
}

function renderConfluencePanel() {
  const el = $('an-confluence');
  el.innerHTML = '';
  const zones = state.confluence.all;

  if (!zones.length) {
    const p = document.createElement('div');
    p.className = 'muted small';
    p.textContent = 'لا توجد نقاط التقاء معتبرة قريبة من السعر الآن.';
    el.appendChild(p);
    return;
  }

  zones.forEach((z) => {
    const isSup = z.side === 'support';
    const d = document.createElement('div');
    d.className = 'conf-item ' + (isSup ? 'sup' : 'res');
    d.title = 'اضغط لضبط تنبيه عند دخول هذه المنطقة';

    const head = document.createElement('div');
    head.className = 'ch';
    const zone = document.createElement('span');
    zone.className = 'zone';
    zone.textContent = `${roundPrice(z.low)} – ${roundPrice(z.high)}`;
    const verdict = document.createElement('span');
    verdict.className = 'verdict ' + (isSup ? 'up' : 'down');
    verdict.textContent = `${isSup ? 'دعم' : 'مقاومة'} · ${z.strength}`;
    head.append(zone, verdict);

    const meter = document.createElement('div');
    meter.className = 'meter';
    const fill = document.createElement('i');
    fill.style.width = z.strength + '%';
    fill.style.background = isSup ? 'var(--up)' : 'var(--down)';
    meter.appendChild(fill);

    const verdictLine = document.createElement('div');
    verdictLine.className = 'small';
    verdictLine.style.marginBottom = '4px';
    verdictLine.textContent =
      z.verdict + ` · ${z.distancePct >= 0 ? 'فوق' : 'تحت'} السعر بـ ${Math.abs(z.distancePct).toFixed(1)}٪`;

    const chips = document.createElement('div');
    chips.className = 'chips';
    z.factors.forEach((f) => {
      const s = document.createElement('span');
      s.textContent = f.label;
      chips.appendChild(s);
    });

    d.append(head, meter, verdictLine, chips);

    if (z.reaction.touches >= 2) {
      const r = document.createElement('div');
      r.className = 'react';
      r.textContent =
        `تاريخيًا: اقترب منها السعر ${z.reaction.touches} مرات، ارتدّ ${z.reaction.bounces}` +
        (z.reaction.breaks ? ` واخترقها ${z.reaction.breaks}` : '') +
        ` (${Math.round(z.reaction.rate * 100)}٪ ارتداد)`;
      d.appendChild(r);
    }

    d.onclick = async () => {
      await Alerts.requestPermission();
      Alerts.add({
        symbol: state.symbol,
        type: 'zone',
        low: roundPrice(z.low),
        high: roundPrice(z.high),
      });
      toast(`تنبيه عند دخول منطقة ${roundPrice(z.low)} – ${roundPrice(z.high)}`);
    };

    el.appendChild(d);
  });
}

/* ------------------------------------------------------------------ */
/* مؤشر OHLC أعلى الرسم                                                 */
/* ------------------------------------------------------------------ */

/** قيم المتوسطات عند آخر شمعة — تُعرض بجوار بيانات الشمعة */
function maLegend(bars) {
  // على الشاشة الضيقة يُقطع السطر، والمتوسطات مرسومة على الشارت بألوانها
  if (isCompact() && !document.body.classList.contains('chart-max')) return '';
  const defs = [
    ['ema20', 20, '#2bb673', 'EMA20'],
    ['ema50', 50, '#f0a33c', 'EMA50'],
    ['ema200', 200, '#e05c5c', 'EMA200'],
  ].filter(([id]) => state.indicators.has(id));
  if (!defs.length) return '';

  const cl = bars.map((b) => b.close);
  return defs
    .map(([, period, color, label]) => {
      if (bars.length < period) return '';
      const v = Ind.ema(cl, period);
      const last = v[v.length - 1];
      if (last == null) return '';
      return ` <span style="color:${color}">${label} <b style="color:${color}">${fmtPrice(
        last
      )}</b></span>`;
    })
    .join('');
}

cm.onCrosshair = (param) => {
  const bars = shownBars();
  if (!bars.length) return;
  let bar = bars[bars.length - 1];
  if (param && param.time) {
    const found = bars.find((b) => b.time === param.time);
    if (found) bar = found;
  }
  const up = bar.close >= bar.open;
  $('ohlc').innerHTML =
    `<span class="${up ? 'up' : 'down'}">` +
    `O <b>${fmtPrice(bar.open)}</b> H <b>${fmtPrice(bar.high)}</b> ` +
    `L <b>${fmtPrice(bar.low)}</b> C <b>${fmtPrice(bar.close)}</b> ` +
    `V <b>${nfVol.format(bar.volume || 0)}</b></span>` +
    maLegend(bars);
};

/* ------------------------------------------------------------------ */
/* التنبيهات                                                            */
/* ------------------------------------------------------------------ */

function renderAlerts() {
  const list = $('alerts-list');
  list.innerHTML = '';
  const all = Alerts.all();
  const fired = all.filter((a) => a.triggeredAt).length;
  $('alerts-count').textContent = fired ? String(fired) : '';
  $('nav-alerts').classList.toggle('on', fired > 0);

  if (!all.length) {
    const p = document.createElement('div');
    p.className = 'muted small';
    p.style.padding = '14px';
    p.textContent = 'لا توجد تنبيهات بعد.';
    list.appendChild(p);
    return;
  }

  all.forEach((a) => {
    const d = document.createElement('div');
    d.className = 'alert-item' + (a.triggeredAt ? ' fired' : '');
    const left = document.createElement('div');
    const dd = describe(a.symbol);
    left.innerHTML =
      `<b>${dd ? dd.ar : a.symbol}</b><br><span class="muted small">${Alerts.describe(a)}` +
      (a.triggeredAt ? ' · انطلق ✅' : a.active ? '' : ' · موقوف') +
      '</span>';
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.onclick = (ev) => {
      ev.stopPropagation();
      Alerts.remove(a.id);
    };
    d.onclick = () => selectSymbol(a.symbol);
    d.append(left, x);
    list.appendChild(d);
  });
}

function checkAlertsFor(price) {
  const prev = state.lastPrice;
  state.lastPrice = price;
  const fired = Alerts.check(state.symbol, price, prev);
  fired.forEach((a) => {
    const d = describe(a.symbol);
    const title = `تنبيه: ${d ? d.ar : a.symbol}`;
    const body = `${Alerts.describe(a)} — السعر الآن ${fmtPrice(price)}`;
    Alerts.notify(title, body);
    toast(`${title} — ${body}`, 'warn');
  });
}

Alerts.onChange(renderAlerts);

/* ------------------------------------------------------------------ */
/* إعادة التشغيل                                                        */
/* ------------------------------------------------------------------ */

function enterReplay() {
  if (isCompact() && document.body.dataset.view !== 'chart') setView('chart', '');
  showReplayBar(true); // قبل البدء: الشريط يأخذ من ارتفاع الشارت
  if (!replay.start(state.bars)) {
    showReplayBar(false);
    return toast('الشموع هنا أقل من إنها تتعاد. جرّب فريم تاني.');
  }
  toast('رجعنا لورا: كل اللي على الشاشة محسوب لحد الشمعة دي بس. دوس ▶ وشوف اللي بعدها.');
}

function exitReplay() {
  replay.stop();
  showReplayBar(false);
  renderHeader();
  cm.setBars(state.bars, viewOptions(state.bars));
  recompute(state.bars);
}

function showReplayBar(on) {
  $('replay-bar').hidden = !on;
  $('btn-replay').classList.toggle('active', on);
  document.body.classList.toggle('replaying', on);
}

function renderReplayState(s) {
  if (!s.active) return;
  $('rp-play').textContent = s.playing ? '⏸' : '▶';
  $('rp-seek').value = String(Math.round((s.index / Math.max(1, s.total - 1)) * 1000));
  if (s.bar) {
    const d = new Date(s.bar.time * 1000);
    $('rp-info').textContent = `${d.toLocaleDateString('ar-EG')} · شمعة ${s.index + 1} من ${s.total}`;
  }
}

/* ------------------------------------------------------------------ */
/* ربط الأزرار                                                          */
/* ------------------------------------------------------------------ */

function wireUI() {
  $('btn-view').onclick = toggleView;
  // التبويبات الجانبية
  $('side-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (btn) selectSideTab(btn.dataset.tab);
  });

  // شريط التنقّل السفلي على الهاتف
  $('bottom-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) setView(btn.dataset.view, btn.dataset.tab);
  });

  // المفضلة
  $('btn-fav').onclick = () => {
    const i = state.watchlist.indexOf(state.symbol);
    if (i === -1) state.watchlist = [state.symbol, ...state.watchlist];
    else state.watchlist = state.watchlist.filter((s) => s !== state.symbol);
    save('watchlist', state.watchlist);
    renderHeader();
    renderWatchlist();
    refreshQuotes();
  };

  // المؤشرات
  $('btn-indicators').onclick = (e) => {
    e.stopPropagation();
    $('ind-menu').hidden = !$('ind-menu').hidden;
  };
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ind-menu') && !e.target.closest('#btn-indicators'))
      $('ind-menu').hidden = true;
  });

  // المظهر
  $('btn-theme').onclick = () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    save('theme', state.theme);
    document.body.dataset.theme = state.theme;
    $('btn-theme').textContent = state.theme === 'dark' ? '🌙' : '☀️';
    Native.applyStatusBar(state.theme);
    cm.setTheme(state.theme);
    drawIndicators();
    drawAnalysisLayers();
  };
  $('btn-theme').textContent = state.theme === 'dark' ? '🌙' : '☀️';

  $('btn-refresh').onclick = () => loadSymbol();

  // تكبير الشارت: إخفاء كل ما حوله ومنحه الشاشة كاملة
  const setMax = (on) => {
    document.body.classList.toggle('chart-max', on);
    $('btn-unmax').hidden = !on;
    $('btn-max').classList.toggle('active', on);
    // الرسم يقيس نفسه تلقائيًا، لكن الطبقة المرسومة فوقه تحتاج إعادة رسم
    requestAnimationFrame(() => {
      if (cm.onCrosshair) cm.onCrosshair(null); // سطر الشمعة يتغيّر بتغيّر المساحة
      cm.drawOverlay();
      requestAnimationFrame(() => cm.drawOverlay());
    });
  };
  $('btn-max').onclick = () => {
    const on = !document.body.classList.contains('chart-max');
    if (on && isCompact()) setView('chart', '');
    setMax(on);
  };
  $('btn-unmax').onclick = () => setMax(false);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('chart-max')) setMax(false);
  });

  // إعادة التشغيل
  $('btn-replay').onclick = () => (replay.active ? exitReplay() : enterReplay());
  // على الهاتف لا مكان للزر في الشريط العلوي، فهو داخل قائمة المؤشرات
  $('ind-replay').onclick = () => {
    $('ind-menu').hidden = true;
    if (!replay.active) enterReplay();
  };
  $('rp-play').onclick = () => replay.toggle();
  $('rp-fwd').onclick = () => replay.step(1);
  $('rp-back').onclick = () => replay.step(-1);
  $('rp-exit').onclick = exitReplay;
  $('rp-seek').oninput = (e) => replay.seekRatio(Number(e.target.value) / 1000);
  $('rp-speed').onchange = (e) => replay.setSpeed(Number(e.target.value));

  // التنبيهات
  $('btn-calc').onclick = openCalculator;

  $('alert-add').onclick = async () => {
    const price = Number($('alert-price').value);
    if (!price) return toast('أدخل سعرًا صحيحًا للتنبيه.');
    await Alerts.requestPermission();
    Alerts.add({ symbol: state.symbol, price, direction: $('alert-dir').value, type: 'price' });
    $('alert-price').value = '';
    toast('تم ضبط التنبيه.');
  };

  $('alert-zone').onclick = async () => {
    const z = state.plan && state.plan.ok && state.plan.entries.ideal;
    if (!z) return toast('لا توجد منطقة مثالية محددة حاليًا.');
    await Alerts.requestPermission();
    Alerts.add({
      symbol: state.symbol,
      type: 'zone',
      low: Math.min(z.bottom, z.top),
      high: Math.max(z.bottom, z.top),
    });
    toast(`تنبيه عند دخول المنطقة ${z.bottom} – ${z.top}`);
  };

  // اختصارات لوحة المفاتيح
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === ' ' && replay.active) {
      e.preventDefault();
      replay.toggle();
    }
    if (e.key === 'ArrowLeft' && replay.active) replay.step(-1);
    if (e.key === 'ArrowRight' && replay.active) replay.step(1);
    if (e.key === 'r') replay.active ? exitReplay() : enterReplay();
  });
}

/* ------------------------------------------------------------------ */
/* التشغيل                                                              */
/* ------------------------------------------------------------------ */

/** عند الدوران يتغيّر العرض كثيرًا، فنعيد ضبط عدد الشموع ونعيد بناء
 *  النوافذ الفرعية (عددها يتبع الارتفاع). */
function wireResize() {
  let lastW = window.innerWidth;
  let t = null;
  const onResize = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const w = window.innerWidth;
      const changed = Math.abs(w - lastW) > 60;
      lastW = w;
      const bars = shownBars();
      if (!bars.length) return;
      if (changed) cm.setBars(bars, viewOptions(bars));
      drawIndicators();
      drawAnalysisLayers();
    }, 220);
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
}

function wireNative() {
  Native.applyStatusBar(state.theme);

  // عودة التطبيق للواجهة: تحديث فوري بدل انتظار الدورة
  Native.onResume(() => {
    if (!replay.active) {
      refreshQuotes();
      loadSymbol();
    }
  });

  // زر الرجوع في أندرويد يعود لتبويب الشارت قبل أن يُغلق التطبيق
  Native.onBackButton(() => {
    if (document.body.dataset.view !== 'chart') {
      setView('chart', '');
      return true;
    }
    if (replay.active) {
      exitReplay();
      return true;
    }
    return false;
  });

  Native.onNetworkChange((connected) => {
    if (connected && state.wasOffline) {
      state.wasOffline = false;
      loadSymbol();
      toast('عاد الاتصال — يجري التحديث');
    } else if (!connected) {
      state.wasOffline = true;
      toast('لا يوجد اتصال — سيتم عرض آخر بيانات محفوظة', 'warn');
    }
  });

  // إخفاء الشاشة الافتتاحية بعد أول رسم فعلي
  setTimeout(() => Native.hideSplash(), 400);
}

function loadFunda() {
  state.fundFailed = false;
  renderFairPanel(); // «جارٍ التحميل» فورًا: الضغط على إعادة المحاولة يُرى أثره
  return loadFundamentalsData()
    .catch(() => null)
    .then((d) => {
      state.fundData = d;
      state.fundFailed = !d;
      renderFairPanel();
    });
}


/* ------------------------------------------------------------------ */
/* استثمار سنة: ترشيحات مرتّبة                                          */
/* ------------------------------------------------------------------ */

const MONTH_AR = { Jan: 'يناير', Feb: 'فبراير', Mar: 'مارس', Apr: 'أبريل', May: 'مايو', Jun: 'يونيو', Jul: 'يوليو', Aug: 'أغسطس', Sep: 'سبتمبر', Oct: 'أكتوبر', Nov: 'نوفمبر', Dec: 'ديسمبر' };
const periodAr = (p) => (p || '').replace(/^([A-Z][a-z]{2}) (\d{4})$/, (_, m, y) => `${MONTH_AR[m] || m} ${y}`);

const investState = { loading: false, data: null, rows: null, failed: false, at: 0 };

/** يجلب الترشيحات والأسعار والقوائم، ثم يرسم. الأسعار حيّة فتُعاد الأرقام المحسوبة عند كل فتح بعد 5 دقائق. */
async function loadInvest(force = false) {
  const fresh = investState.rows && Date.now() - investState.at < 5 * 60e3;
  if (investState.loading || (fresh && !force)) return renderInvestPanel();
  investState.loading = true;
  investState.failed = false;
  renderInvestPanel();
  try {
    const [picks, funda] = await Promise.all([loadPicksData(), state.fundData ? Promise.resolve(state.fundData) : loadFundamentalsData()]);
    if (!picks || !funda) throw new Error('تعذّر تحميل الترشيحات أو القوائم المالية');
    state.fundData = state.fundData || funda;
    const rows = await Promise.all(
      picks.picks.map(async (pick) => {
        let data = null;
        try {
          data = await api.chart(pick.symbol, '1d');
        } catch {
          /* سهم تعذّر جلبه: تُرسم بطاقته بما توفّر */
        }
        const bars = data?.bars || null;
        const price = data?.meta?.price ?? bars?.[bars.length - 1]?.close ?? null;
        return { pick, price, m: pickMetrics(pick, funda.stocks?.[pick.symbol], price, funda.market, bars) };
      })
    );
    investState.data = picks;
    investState.rows = rows;
    investState.at = Date.now();
  } catch (e) {
    investState.failed = true;
    investState.error = e.message || String(e);
  } finally {
    investState.loading = false;
    renderInvestPanel();
  }
}

function investCard(r) {
  const { pick, m, price } = r;
  const d = MARKETS.flatMap((x) => x.items).find((i) => i.symbol === pick.symbol);
  const card = el('div', 'inv-card');
  const head = el('div', 'inv-head');
  head.appendChild(el('span', 'inv-rank', String(pick.rank)));
  const who = el('div', 'inv-who');
  who.appendChild(el('b', '', d ? d.ar : pick.symbol));
  who.appendChild(el('span', 'inv-tag', `${pick.symbol.replace('.CA', '')} · ${pick.tag}`));
  head.appendChild(who);
  const px = el('div', 'inv-px');
  px.appendChild(el('b', '', price != null ? fmtPrice(price) : '—'));
  px.appendChild(el('span', '', 'جنيه'));
  head.appendChild(px);
  card.appendChild(head);

  if (!m.ok) {
    card.appendChild(el('div', 'none', m.reason || 'تعذّر حساب المقاييس'));
  } else {
    const g = el('div', 'inv-grid');
    const cell = (k, v, sub, tone) => {
      const c = el('div', 'inv-cell' + (tone ? ' ' + tone : ''));
      c.appendChild(el('span', 'k', k));
      const b = el('bdi', 'v', v);
      c.appendChild(b);
      if (sub) c.appendChild(el('span', 'sub', sub));
      g.appendChild(c);
    };
    const x = (v, d = 1) => (v == null ? '—' : v.toFixed(d));
    cell('مضاعف الربحية (آخر 12 شهرًا)', x(m.peTtm), m.peFy != null ? `على أرباح ${periodAr(m.fyPeriod)}: ${x(m.peFy)}` : null);
    cell('السعر ÷ القيمة الدفترية', x(m.pb, 2));
    cell('نمو أرباح الفترة المعلنة', m.growthQ == null ? '—' : fmtPct(m.growthQ * 100, 0), pick.q?.label, m.growthQ > 0 ? 'up' : 'down');
    cell('العائد على الملكية', m.roe == null ? '—' : `${(m.roe * 100).toFixed(0)}٪`, 'وسيط 5 سنوات');
    const weak = m.fairConf === 'low';
    cell(
      'القيمة العادلة التقديرية',
      m.fair == null ? '—' : fmtPrice(m.fair),
      m.gapPct == null ? null : `${m.gapPct >= 0 ? '+' : '−'}${Math.abs(m.gapPct).toFixed(0)}٪ عن السعر${weak ? ' · ثقة منخفضة' : ''}`,
      weak ? 'weak' : m.gapPct > 0 ? 'up' : ''
    );
    cell('توزيعات الأرباح', m.div ? `${m.div.toFixed(1)}٪` : '—', 'عائد سنوي مُعلَن');
    cell('تغيّر 12 شهرًا', m.ret12 == null ? '—' : fmtPct(m.ret12 * 100, 0), m.fromHigh == null ? null : `${fmtPct(m.fromHigh * 100, 0)} عن قمة السنة`);
    cell('سيولة يومية', m.adtv == null ? '—' : `${compactNumber(m.adtv)} ج`, 'متوسط 60 جلسة');
    card.appendChild(g);

    const sc = scenarios(pick, m, investState.data?.scenario);
    if (sc) {
      const box = el('div', 'inv-scn');
      box.appendChild(el('div', 'inv-scn-h', 'العائد المتوقع بعد سنة (سيناريوهات، سعر + توزيعات)'));
      const row = el('div', 'inv-scn-row');
      [['متحفظ', sc.bear, 'down'], ['أساسي', sc.base, sc.base >= 0 ? 'up' : 'down'], ['متفائل', sc.bull, 'up']].forEach(([k, v, tone]) => {
        const c = el('div', 'inv-scn-c ' + tone);
        c.appendChild(el('span', 'k', k));
        c.appendChild(el('bdi', 'v', fmtPct(v * 100, 0)));
        row.appendChild(c);
      });
      box.appendChild(row);
      box.appendChild(el('div', 'inv-scn-why', `افتراض النمو ${sc.g * 100}٪: ${pick.fwd.why}`));
      card.appendChild(box);
    }
  }

  card.appendChild(el('p', 'inv-thesis', pick.thesis));
  card.appendChild(el('p', 'inv-risk', '⚠ ' + pick.risk));
  const foot = el('div', 'inv-foot');
  if (pick.q?.src?.url) {
    const a = el('a', 'inv-src', 'المصدر: ' + pick.q.src.title);
    a.href = pick.q.src.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    foot.appendChild(a);
  }
  const open = el('button', 'ghost sm', 'افتح الشارت');
  open.onclick = () => selectSymbol(pick.symbol);
  foot.appendChild(open);
  card.appendChild(foot);
  return card;
}

function renderInvestPanel() {
  const box = $('invest-box');
  if (!box) return;
  box.innerHTML = '';
  if (investState.loading && !investState.rows) {
    box.appendChild(el('div', 'none', 'جارٍ تحميل الترشيحات والأسعار…'));
    return;
  }
  if (investState.failed && !investState.rows) {
    box.appendChild(el('div', 'none', 'تعذّر تحميل الترشيحات: ' + (investState.error || '')));
    const retry = el('button', 'ghost sm', 'أعد المحاولة');
    retry.onclick = () => loadInvest(true);
    box.appendChild(retry);
    return;
  }
  const P = investState.data;
  if (!P) return;

  box.appendChild(el('h4', 'inv-title', `📈 أفضل ${P.picks.length} أسهم لاستثمار ${P.horizon} — بالترتيب`));
  const age = picksAgeDays(P.asOf);
  const stale = age != null && age > 45;
  const note = el('div', 'inv-note' + (stale ? ' stale' : ''));
  note.appendChild(
    el(
      'p',
      '',
      `ترشيح بتاريخ ${P.asOf}${age == null ? '' : age <= 0 ? ' (اليوم)' : age === 1 ? ' (أمس)' : ` (قبل ${age} يومًا)`}. ` +
        (stale ? 'القائمة قديمة: الأرباح والأسعار تغيّرت على الأرجح، فاطلب تحديثها قبل الاعتماد عليها. ' : '') +
        'الأسعار والمضاعفات أدناه تُحسب حيّةً من سعر اليوم.'
    )
  );
  note.appendChild(
    el(
      'p',
      '',
      'هذه نتيجة فحص بيانات لا نصيحة استثمار، ولا يوجد اختبار تاريخي يثبت أن هذا الترتيب يكسب. اختبارنا للماسح الفني لم يجد ميزة، وطريقة القيمة العادلة ارتباطها بالنتيجة موجب لكنه غير مؤكد إحصائيًا. وزّع المبلغ ولا تضع في سهم واحد أكثر من 20–25٪.'
    )
  );
  box.appendChild(note);

  box.appendChild(el('p', 'inv-foot-note', bankExclusionNote()));

  const det = el('details', 'inv-method');
  det.appendChild(el('summary', '', 'كيف رُتّبت؟'));
  det.appendChild(el('p', '', P.method));
  box.appendChild(det);

  const refresh = el('button', 'ghost sm', investState.loading ? 'جارٍ التحديث…' : 'حدّث الأسعار');
  refresh.disabled = investState.loading;
  refresh.onclick = () => loadInvest(true);
  box.appendChild(refresh);

  if (P.scenarioNote) box.appendChild(el('p', 'inv-scn-note', P.scenarioNote));

  investState.rows.forEach((r) => box.appendChild(investCard(r)));

  if (P.reviewed?.length) {
    box.appendChild(el('h4', 'inv-sub', 'أسهم سألت عنها'));
    P.reviewed.forEach((rv) => {
      const it = MARKETS.flatMap((x) => x.items).find((i) => i.symbol === rv.symbol);
      const c = el('div', 'inv-rev');
      const h = el('div', 'inv-rev-h');
      h.appendChild(el('b', '', it ? it.ar : rv.symbol));
      h.appendChild(el('span', 'inv-verdict', rv.verdict));
      c.appendChild(h);
      c.appendChild(el('p', '', rv.why));
      const open = el('button', 'ghost sm', 'افتح الشارت');
      open.onclick = () => selectSymbol(rv.symbol);
      c.appendChild(open);
      box.appendChild(c);
    });
  }

  if (P.dropped?.length) {
    box.appendChild(el('h4', 'inv-sub', 'اتشالوا بعد التحقق'));
    const ul = el('ul', 'inv-dropped');
    P.dropped.forEach((dd) => {
      const it = MARKETS.flatMap((x) => x.items).find((i) => i.symbol === dd.symbol);
      ul.appendChild(el('li', '', dd.why || (it ? it.ar : dd.symbol)));
    });
    box.appendChild(ul);
  }
}


/* ------------------------------------------------------------------ */
/* سوينج: جدول الفرص القريبة — يوم أو يومين، وسوينج                       */
/* ------------------------------------------------------------------ */

const swingTab = { loading: false, rendered: false, progress: null, error: null };
const SWING_FRESH_MS = 30 * 60e3;

/** يستعمل نتيجة آخر فحص إن كانت حديثة، وإلا يفحص السوق كله (اليومي دائمًا) */
async function loadSwingTab(force = false) {
  if (swingTab.loading) return renderSwingTab();
  const fresh = state.scanRows?.length && Date.now() - (state.scanAt || 0) < SWING_FRESH_MS;
  if (fresh && !force) return renderSwingTab();
  swingTab.loading = true;
  swingTab.error = null;
  swingTab.progress = { done: 0, total: 1 };
  renderSwingTab();
  try {
    const items = MARKETS.flatMap((m) => m.items).filter((i) => recommendable(i.symbol));
    const rows = await scanAll(items, (sym, tf) => api.chart(sym, tf), {
      tf: '1d',
      onProgress: (done, total) => {
        swingTab.progress = { done, total };
        const i = document.querySelector('#swing-box .bar i');
        const t = document.querySelector('#swing-box .swp-prog-txt');
        if (i) i.style.width = (done / total) * 100 + '%';
        if (t) t.textContent = `${done} من ${total}`;
      },
    });
    state.scanRows = rows;
    state.scanAt = Date.now();
    if (document.querySelector('#scan-list')) renderScanList();
  } catch (e) {
    swingTab.error = e.message || String(e);
  } finally {
    swingTab.loading = false;
    renderSwingTab();
  }
}

/* ---- الكوبونات: البورصة تخفّض السعر بقيمة الكوبون في أول جلسة بعد آخر يوم شراء بالحق ---- */
let couponData = null;
loadCoupons().then((d) => {
  couponData = d;
  if (swingTab.rendered) renderSwingTab();
  if (state.plan?.ok) renderAnalysisPanel();
});
const couponOf = (symbol) => couponFor(couponData, symbol);

/* ---- تدفّق الأموال: صافي كل فئة مستثمرين للسوق كله (نشرة البورصة عبر جريدة حابي) ---- */
let iflowData = null;
loadInvestorFlow().then((d) => {
  iflowData = d;
  if (swingTab.rendered) renderSwingTab();
  if (state.bars?.length) renderMoneyFlowPanel();
});

const AR_WEEKDAY = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const weekdayOf = (iso) => AR_WEEKDAY[new Date(iso + 'T12:00:00Z').getUTCDay()];
const clock12 = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};
/** مليون جنيه بلا إشارة: الاتجاه بالكلمة واللون (الإشارة تنقلب في النص العربي) */
const fmtMil = (v) => {
  const a = Math.abs(v);
  return a >= 1000 ? nf.format(Math.round(a)) : a.toFixed(2);
};
/** «6.72 مليار» / «535 مليون» */
const fmtValue = (mil) => (mil >= 1000 ? `${(mil / 1000).toFixed(2)} مليار` : `${Math.round(mil)} مليون`);

function flowCell(v) {
  const td = el('td', 'n');
  if (v == null || !isFinite(v)) { td.textContent = '—'; return td; }
  if (Math.abs(v) < 0.005) { td.textContent = 'متعادل'; return td; }
  td.classList.add(v > 0 ? 'up' : 'dn');
  td.append(el('span', 'w', v > 0 ? 'شراء ' : 'بيع '), el('bdi', '', fmtMil(v)));
  return td;
}

/** عنوان الجلسة: «ختام الثلاثاء 8 ديسمبر» أو «بداية جلسة الثلاثاء (حتى 10:46 ص)» */
function flowWhen(s) {
  const day = `${weekdayOf(s.date)} ${arDay(s.date)}`;
  if (s.kind === 'close') return `ختام ${day}`;
  return `${s.kind === 'midday' ? 'منتصف' : 'بداية'} جلسة ${day} (حتى ${clock12(s.time)})`;
}

/** قسم «تدفّق الأموال» في تبويب سوينج */
function renderInvestorFlow(box) {
  const s = latestFlow(iflowData);
  if (!s) return;
  const open = load('iflowOpen', true) !== false;
  const card = el('details', 'weather compact iflow');
  card.open = open;
  card.addEventListener('toggle', () => save('iflowOpen', card.open));
  const sum = el('summary', 'iflow-sum');
  sum.append(el('b', '', '💰 تدفّق الأموال'), el('span', 'iflow-when', flowWhen(s)));
  card.appendChild(sum);

  // تنبيه لو البيانات قديمة (مثلًا الجريدة ما نشرتش)
  const ageDays = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(s.date)) / 864e5);
  if (ageDays > 4) card.appendChild(el('p', 'wx-drop', `آخر أرقام متاحة من ${arDay(s.date)} — ما اتنشرش جديد من ساعتها.`));

  // المؤشرات
  const ix = s.indices || {};
  const chips = el('div', 'iflow-ix');
  const chip = (name, o) => {
    if (!o || o.pct == null) return;
    const c = el('span', 'iflow-chip ' + (o.pct > 0 ? 'up' : o.pct < 0 ? 'dn' : ''));
    c.append(el('b', '', name));
    if (o.level) c.append(el('bdi', '', nf.format(o.level)));
    c.append(el('bdi', '', `${o.pct > 0 ? '▲' : o.pct < 0 ? '▼' : ''}${Math.abs(o.pct).toFixed(2)}٪`));
    chips.appendChild(c);
  };
  chip('EGX30', ix.egx30);
  chip('EGX70', ix.egx70);
  chip('EGX100', ix.egx100);
  if (chips.childNodes.length) card.appendChild(chips);

  // إحصائيات السوق
  if (s.up != null || s.down != null) {
    const g = el('div', 'iflow-stats');
    const st = (l, v, tone) => {
      const c = el('div', 'iflow-stat ' + (tone || ''));
      c.append(el('span', 'l', l), el('bdi', 'v', v));
      g.appendChild(c);
    };
    if (s.up != null) st('صاعد', String(s.up), 'up');
    if (s.down != null) st('هابط', String(s.down), 'dn');
    if (s.flat != null) st('ثابت', String(s.flat));
    if (s.value != null) st('قيمة التداول', fmtValue(s.value));
    if (s.trades != null) st('العمليات', `${Math.round(s.trades / 1000)} ألف`);
    card.appendChild(g);
  }

  // جدول الفئات
  const prev = lastCloses(iflowData, 5, s.kind === 'close' ? s.date : undefined).filter((x) => s.kind === 'close' || x.date < s.date);
  const five = prev.length >= 2 ? sumFlows(prev) : null;
  const wrap = el('div', 'ntab-wrap');
  const t = el('table', 'ntab iflow-tab');
  const hr = el('tr');
  const heads = ['', 'أفراد', 'مؤسسات', 'الإجمالي'];
  if (five) heads.push(`آخر ${prev.length} جلسات`);
  heads.forEach((h) => hr.appendChild(el('th', '', h)));
  const thead = el('thead');
  thead.appendChild(hr);
  const tb = el('tbody');
  for (const n of NATIONS) {
    const f = s.flows?.[n.key];
    const tr = el('tr');
    tr.appendChild(el('td', 'nm', n.name));
    tr.append(flowCell(f?.ok ? f.ind : null), flowCell(f?.ok ? f.inst : null), flowCell(f?.total));
    tr.lastChild.classList.add('tot');
    if (five) tr.appendChild(flowCell(five[n.key].total));
    tb.appendChild(tr);
  }
  t.append(thead, tb);
  wrap.appendChild(t);
  card.appendChild(el('div', 'iflow-unit', 'صافي بالمليون جنيه'));
  card.appendChild(wrap);

  // الخلاصة: المؤسسات مقابل الأفراد
  const bt = byType(s);
  const lines = [];
  if (bt && Math.abs(bt.inst) >= 0.01) {
    lines.push(
      bt.inst > 0
        ? `المؤسسات (مصرية وعربية وأجنبية) اشترت بصافي ${fmtMil(bt.inst)} مليون، والأفراد باعوا بنفس الرقم.`
        : `المؤسسات (مصرية وعربية وأجنبية) باعت بصافي ${fmtMil(bt.inst)} مليون، والأفراد اشتروا بنفس الرقم.`
    );
  }
  if (five) {
    const fr = five.fr.total;
    const from = prev[prev.length - 1].date, to = prev[0].date;
    // جلسة ما اتنشرتش أرقامها (أو إجازة) بين أول وآخر يوم
    const gap = egxSessionsBetween(from, to) - (prev.length - 1);
    if (Math.abs(fr) >= 0.01) {
      lines.push(
        `الأجانب في آخر ${prev.length} جلسات (${arDay(from)} – ${arDay(to)}): صافي ${fr > 0 ? 'شراء' : 'بيع'} ${fmtMil(fr)} مليون` +
          (gap > 0 ? ` — ناقص ${gap === 1 ? 'جلسة واحدة' : gap + ' جلسات'} ما لقيناش أرقامها.` : '.')
      );
    }
  }
  lines.forEach((l) => card.appendChild(el('p', 'wx-adv', l)));

  const foot = el('p', 'wx-sub');
  foot.append(
    'المصدر: أرقام البورصة زي ما نشرتها ',
    Object.assign(el('a', '', 'جريدة حابي'), { href: s.url, target: '_blank', rel: 'noopener' }),
    ' · بتتحدّث كل يوم بعد الإغلاق. دي بتقول مين اشترى ومين باع، ومش إشارة دخول لوحدها.'
  );
  card.appendChild(foot);
  box.appendChild(card);
}

/** سطر للسوق كله داخل لوحة السهم (البورصة لا تنشر التقسيم لكل سهم) */
function investorFlowLine() {
  const s = latestFlow(iflowData);
  if (!s) return null;
  const part = (k, name) => {
    const v = s.flows?.[k]?.total;
    return v == null ? '' : `${name} ${v > 0 ? 'شراء' : 'بيع'} ${fmtMil(v)}`;
  };
  return { s, text: [part('eg', 'المصريين'), part('ar', 'العرب'), part('fr', 'الأجانب')].filter(Boolean).join(' · ') + ' مليون' };
}

/** سطر قصير للجدول */
function couponShort(c) {
  if (!c) return '';
  return c.state === 'upcoming'
    ? `🎟️ كوبون ${c.amount} — آخر يوم ${arDay(c.lastDay)}`
    : `🎟️ نزل ${c.amount} بالكوبون يوم ${arDay(nextSession(c.lastDay))}`;
}

/** شرح الكوبون لصفقة: متى تخرج، وأرقامها بعد التخفيض */
function couponAdvice(c, x) {
  if (!c) return '';
  const a = c.amount;
  const ex = arDay(nextSession(c.lastDay));
  if (c.state === 'recent')
    return `🎟️ السعر اتخفّض ${a} جنيه يوم ${ex} بسبب الكوبون — النزول ده مش كسر دعم.`;
  const left = c.sessionsLeft === 0 ? 'النهارده آخر يوم' : `فاضل ${sessionsAr(c.sessionsLeft)}`;
  let t =
    `🎟️ كوبون ${a} جنيه: آخر يوم شراء بالحق ${arDay(c.lastDay)} (${left})، ويوم ${ex} السعر بينزل ${a}` +
    (c.payFrom ? `، والصرف من ${arDay(c.payFrom)}` : '') + '. ';
  if (x) {
    const m = (v) => (v == null ? null : fmtLvl(v - a));
    t +=
      `اخرج قبل إغلاق ${arDay(c.lastDay)}، وإلا الوقف هيضرب من التخفيض. لو هتكمّل وتاخد الكوبون، من ${ex} الأرقام تبقى: ` +
      `الوقف ${m(x.stop)}، هدف 1 ${m(x.t1)}` + (x.t2 != null ? `، هدف 2 ${m(x.t2)}` : '') + '.';
  }
  return t;
}

/** جدول فرص قريبة: سطر لكل سهم، الربح والخسارة في عمودين منفصلين بلا إشارات */
function nearTable(list, kind) {
  const wrap = el('div', 'ntab-wrap');
  const t = document.createElement('table');
  t.className = 'ntab';
  const head = ['السهم', 'ادخل عند', 'الوقف', 'هدف 1', 'هدف 2', 'الربح', 'الخسارة', 'وصل لهدفه'];
  const tr0 = document.createElement('tr');
  head.forEach((h) => tr0.appendChild(el('th', '', h)));
  const thead = document.createElement('thead');
  thead.appendChild(tr0);
  const tbody = document.createElement('tbody');
  const num = (v, cls = '') => {
    const td = el('td', 'n ' + cls);
    const b = document.createElement('bdi');
    b.textContent = v == null ? '—' : String(v);
    td.appendChild(b);
    return td;
  };
  for (const x of list) {
    const r = x.row;
    const tr = document.createElement('tr');
    tr.onclick = () => openOnDaily(r.symbol);
    const name = el('td', 'nm');
    name.appendChild(el('b', '', r.name));
    const sub = el('span', 'sub');
    const bits = [`الآن ${fmtPrice(r.price)}`, x.inside ? 'جوه منطقة الشراء' : `الدخول أقل بـ ${x.distPct.toFixed(1)}٪`];
    if (kind === 'swing' && x.hold) bits.push(`عادةً ${sessionsAr(x.hold)}`);
    if (x.above200) bits.push('فوق متوسط 200 ✓');
    sub.textContent = bits.join(' · ');
    name.appendChild(sub);
    const cp = couponOf(r.symbol);
    if (cp) name.appendChild(el('span', 'sub cpn', couponShort(cp)));
    tr.append(
      name,
      num(x.inside ? `${fmtLvl(x.entry)} (الآن)` : fmtLvl(x.entry), 'in'),
      num(fmtLvl(x.stop), 'dn'),
      num(fmtLvl(x.t1), 'up'),
      num(x.t2 == null ? null : fmtLvl(x.t2), 'up'),
      num(x.gainPct.toFixed(1) + '٪', 'up'),
      num(x.lossPct.toFixed(1) + '٪', 'dn'),
      num(`${Math.round(x.hit * x.hitSample)} من ${x.hitSample}`)
    );
    tbody.appendChild(tr);
  }
  t.append(thead, tbody);
  wrap.appendChild(t);
  return wrap;
}

function renderSwingTab() {
  const box = $('swing-box');
  if (!box) return;
  swingTab.rendered = true;
  box.innerHTML = '';
  const wx = el('div', 'weather compact');
  wx.id = 'weather-swing';
  box.appendChild(wx);
  renderWeather(wx, { compact: true });
  renderInvestorFlow(box);
  box.appendChild(el('h4', 'inv-title', '🎯 الفرص القريبة: يوم أو يومين، وسوينج'));

  const note = el('div', 'inv-note');
  note.appendChild(
    el(
      'p',
      '',
      `أرقام قريبة بس: الدخول عند أعلى منطقة الشراء (أو بالسعر الحالي لو السهم جواها) وعلى بعد ${NEAR.maxDistPct}٪ تحت السعر على الأكثر، ` +
        `والهدف أول رقم في منطقة الهدف الأول، ومكسبه أكبر من خسارة الوقف، وأقل من ${NEAR.maxGainPct}٪. ` +
        `«يوم أو يومين» = الهدف في حدود مدى جلسة ونص من حركة السهم المعتادة. والسهم لازم يكون وصل لهدفه في أكتر من تلت خططه اللي فاتت. ` +
        'بيتحسب من آخر إغلاق، فبيتحدّث لوحده كل يوم بعد الجلسة.'
    )
  );
  const H = NEAR_HISTORY;
  note.appendChild(
    el(
      'p',
      '',
      `صراحةً: جرّبنا القاعدة دي على صفقات من ${H.since}: الهدف الأول اتلمس في ${H.all.tgt}٪ والوقف ضرب في ${H.all.stop}٪ — يعني قريب من التعادل، مش ربح مضمون. ` +
        `الأسهم اللي فوق متوسط 200 يوم كانت أحسن (هدف ${H.above200.tgt}٪ مقابل وقف ${H.above200.stop}٪) فبتيجي الأول. ` +
        `ودخول أعمق من كده مش بيتنفّذ غالبًا: الأوامر البعيدة اتنفّذت ${H.farFill}٪ بس من المرات.`
    )
  );

  if (swingTab.loading) {
    const p = swingTab.progress || { done: 0, total: 1 };
    box.appendChild(el('div', 'none', 'جارٍ فحص السوق على الإطار اليومي… (قد يستغرق دقيقة)'));
    const prog = el('div', 'scan-progress');
    const bar = el('div', 'bar');
    const i = document.createElement('i');
    i.style.width = (p.done / p.total) * 100 + '%';
    bar.appendChild(i);
    prog.append(bar, el('span', 'swp-prog-txt', `${p.done} من ${p.total}`));
    box.appendChild(prog);
    return;
  }
  if (swingTab.error) {
    box.appendChild(el('div', 'none', 'تعذّر الفحص: ' + swingTab.error));
  }

  const rows = state.scanRows || [];
  if (!rows.length) {
    const go = el('button', 'primary sm', 'افحص السوق الآن');
    go.onclick = () => loadSwingTab(true);
    box.appendChild(go);
    return;
  }

  const age = Math.max(0, Math.round((Date.now() - (state.scanAt || Date.now())) / 60000));
  const bar = el('div', 'swp-bar');
  bar.appendChild(el('span', 'inv-foot-note', `آخر فحص قبل ${age} دقيقة · ${rows.length} خطة`));
  const refresh = el('button', 'ghost sm', 'أعد الفحص');
  refresh.onclick = () => loadSwingTab(true);
  bar.appendChild(refresh);
  box.appendChild(bar);

  const picks = pickNearTrades(rows.filter((r) => recommendable(r.symbol)));
  const section = (title, list, kind, empty) => {
    box.appendChild(el('h4', 'ntab-title', `${title} (${list.length})`));
    if (!list.length) box.appendChild(el('div', 'none', empty));
    else box.appendChild(nearTable(list, kind));
  };
  section('⚡ يوم أو يومين', picks.day, 'day', 'مفيش النهارده فرصة يوم أو يومين بأرقام قريبة. دي إجابة صحيحة مش خلل.');
  section('📈 سوينج', picks.swing, 'swing', 'مفيش النهارده سوينج بدخول قريب وهدف قريب.');
  box.appendChild(
    el(
      'p',
      'inv-foot-note',
      'لو السعر ما نزلش لرقم الدخول متطاردوش. الوقف إلزامي: إغلاق تحته = اخرج. ونص حجمك المعتاد لما السوق ضعيف. اضغط على السهم تفتح خطته على اليومي بنفس الأرقام.'
    )
  );
  // الجدول أولًا، وشرح القاعدة ونتيجتها التاريخية بعده
  box.appendChild(note);
  box.appendChild(el('p', 'inv-foot-note', bankExclusionNote()));
}

/* ------------------------------------------------------------------ */
/* طقس السوق: اتّساع السوق وتحذير المطاردة                                 */
/* ------------------------------------------------------------------ */

const weather = { market: null, drop: null, at: 0, pending: null };

function loadWeather(force = false) {
  if (weather.pending) return weather.pending;
  const fresh = weather.at && Date.now() - weather.at < 10 * 60e3 && weather.market?.ok;
  if (fresh && !force) return Promise.resolve();
  weather.pending = (async () => {
    const idx = await api.chart(MARKET_INDEX, '1d').catch((e) => ({ error: String(e.message || e) }));
    weather.drop = idx?.bars ? marketDropCheck(idx.bars) : null;
    weather.market = idx?.meta?.breadth
      ? marketWeather(idx.meta.breadth)
      : { ok: false, reason: idx?.error || 'اتّساع السوق يُحسب من أسهم السوق كلها، وهو غير متاح بعد.' };
    weather.at = Date.now();
  })()
    .catch(() => {})
    .finally(() => {
      weather.pending = null;
      if (!weather.at) weather.at = Date.now(); // لا إعادة محاولة فورية بلا نهاية
      renderWeatherAll();
    });
  return weather.pending;
}

const wxR = (r) => `⁦${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}⁩`;
const wxDate = (t) => new Date(t * 1000).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });

/** خط صغير لسلسلة [[time, value]] مع خطوط أفقية مرجعية */
function miniLine(series, { lines = [], min = null, max = null, cls = '' } = {}) {
  const W = 300, H = 56, P = 3;
  const vals = series.map((r) => r[1]);
  const lo = min ?? Math.min(...vals, ...lines);
  const hi = max ?? Math.max(...vals, ...lines);
  const span = hi - lo || 1;
  const x = (i) => P + (i / Math.max(1, series.length - 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - lo) / span) * (H - 2 * P);
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const refs = lines
    .map((v) => `<line x1="${P}" x2="${W - P}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="wx-ref"/>` +
      `<text x="${W - P}" y="${(y(v) - 2).toFixed(1)}" class="wx-reflbl" text-anchor="end">${v}٪</text>`)
    .join('');
  const last = vals.length ? `<circle cx="${x(vals.length - 1).toFixed(1)}" cy="${y(vals[vals.length - 1]).toFixed(1)}" r="3" class="wx-dot"/>` : '';
  const box = el('div', 'wx-spark ' + cls);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">${refs}<polyline points="${pts}" class="wx-line"/>${last}</svg>`;
  return box;
}

function renderWeather(box, { compact = false } = {}) {
  if (!box) return;
  box.innerHTML = '';
  box.appendChild(el('h4', 'wx-title', '🌦️ طقس السوق — قبل ما تفتح صفقة'));
  if (!weather.at) {
    box.appendChild(el('p', 'wx-muted', 'جارٍ القياس من أسهم السوق كلها…'));
    loadWeather();
    return;
  }

  /* 1) اتّساع السوق */
  const m = weather.market;
  const s1 = el('div', 'wx-sec');
  if (m?.ok) {
    const top = el('div', 'wx-row');
    top.append(el('span', 'wx-badge ' + m.tone, m.label), el('b', 'wx-num', `${Math.round(m.pct)}٪`));
    s1.appendChild(top);
    s1.appendChild(
      el('p', 'wx-sub', `من الأسهم فوق متوسط 50 جلسة، وكانت ${Math.round(m.ago)}٪ قبل 20 جلسة · ${m.members} سهمًا · ${wxDate(m.time)}`)
    );
    if (!compact) s1.appendChild(miniLine(m.series, { lines: [REGIME.weak, REGIME.strong], min: 0, max: 100 }));
    const adv = el('p', 'wx-adv');
    adv.innerHTML = `<b>المقترح:</b> ${m.advice} <span class="wx-mult">المخاطرة ×${m.riskMult}</span>`;
    s1.appendChild(adv);
    if (weather.drop) s1.appendChild(dropNote(weather.drop));
    if (!compact) {
      const h = m.history;
      const more = el('details', 'wx-more');
      more.appendChild(el('summary', '', 'ماذا حدث تاريخيًا في سوق مثل اليوم؟'));
      s1.appendChild(more);
      more.appendChild(
        el(
          'p',
          'wx-hist',
          `ماذا حدث تاريخيًا في سوق ${m.levelLabel}؟ صفقات خطة التطبيق ربحت ${h.win}٪ منها وضُرب وقف ${h.stop}٪، ` +
            `ومتوسطها ${wxR(h.r)} من المخاطرة (${h.trades.toLocaleString('en-US')} صفقة). ` +
            `والسوق نفسه بعد 20 جلسة: ${fmtPct(h.market20)} في المتوسط، وصعد في ${h.upShare}٪ من المرات.`
        )
      );
    }
  } else {
    s1.appendChild(el('p', 'wx-muted', m?.reason || 'اتّساع السوق غير متاح.'));
  }
  box.appendChild(s1);

  if (!compact) {
    const C = REGIME_HISTORY.cleanOk;
    const foot = el('details', 'wx-more wx-foot');
    foot.appendChild(el('summary', '', 'صراحةً: هل يكفي هذا للربح؟'));
    box.appendChild(foot);
    foot.appendChild(
      el(
        'p',
        'wx-hist',
        `صراحةً: متوسط خطط التطبيق خاسر في كل الحالات، والطقس الجيد ينقص الخسارة ولا يخلق ربحًا. ` +
          `الشيء الوحيد الذي كان موجبًا: «الأنظف» حين يكون الاتّساع 40٪ فأكثر — ${wxR(C.r)} من المخاطرة على ${C.n.toLocaleString('en-US')} صفقة، ميزة صغيرة لا آلة ربح. ` +
          `واختُبرت أفكار لم تنجح فلم تُضَف: الزخم والقوة النسبية بين الأسهم، ونسبة سيولة النزول إلى الصعود.`
      )
    );
  }
}

function renderWeatherCalcLine() {
  const line = $('calc-weather');
  if (!line) return;
  const m = weather.market;
  if (!m?.ok) {
    line.hidden = true;
    return;
  }
  const base = +state.tradeSettings.riskPct || 0;
  line.hidden = false;
  line.innerHTML =
    `🌦️ طقس السوق: <b>${m.label}</b> (${Math.round(m.pct)}٪ من الأسهم فوق متوسط 50). ` +
    `المخاطرة المقترحة ×${m.riskMult} = <b>${(base * m.riskMult).toFixed(2)}٪</b> بدل ${base}٪.` +
    (weather.drop ? ` والسوق هبط ${fmtPct(weather.drop.ret)} ${weather.drop.when}: انتظر جلسة قبل الشراء.` : '');
}

function renderWeatherAll() {
  renderWeather($('weather-scan'));
  renderBrief();
  renderWeather($('weather-swing'), { compact: true });
  renderWeatherCalcLine();
}

/** تحذير هبوط السوق الحاد: الجلسة التالية كانت سالبة في المتوسط */
function dropNote(d) {
  const h = d.history;
  const p = el('p', 'wx-drop');
  p.innerHTML =
    `⚠️ <b>السوق كله هبط ${fmtPct(d.ret)} ${d.when}.</b> بعد ${h.n} جلسة مثلها كانت الجلسة التالية ${fmtPct(h.next1)} في المتوسط ` +
    `وصعدت ${h.up1}٪ فقط من المرات (المعتاد ${fmtPct(h.all1)} و${h.allUp1}٪)، وسالبة في ${h.negYears} سنوات من ${h.years}. ` +
    (d.back === 0 ? 'فلا تستعجل «شراء الانخفاض» غدًا؛ ' : 'وأنت الآن في اليوم التالي أو بعده؛ ') +
    `وبعد 20 جلسة عاد السوق إلى معتاده (${fmtPct(h.next20)}).`;
  return p;
}

/** إشارة خروج: كسر لأسفل بعد انضغاط */
function renderExitNote(daily) {
  const box = $('an-exit');
  if (!box) return;
  const c = /\.CA$/i.test(state.symbol) && daily ? breakdownCheck(daily) : null;
  box.hidden = !c;
  box.innerHTML = '';
  if (!c) return;
  const h = c.history;
  box.appendChild(el('b', 'chase-title', `🔻 إشارة خروج: السهم كسر ${c.when} قاع مدى ضيّق (${fmtPrice(c.low)}) بعد انضغاط.`));
  box.appendChild(
    el(
      'p',
      '',
      `كان مداه في آخر 20 جلسة ${c.width.toFixed(1)}٪ فقط، أضيق ما كان في 120 جلسة، ثم أغلق تحته. في ${h.n} حالة مماثلة كان السهم أضعف من السوق ` +
        `بـ ${Math.abs(h.x10).toFixed(1)}٪ بعد 10 جلسات و${Math.abs(h.x20).toFixed(1)}٪ بعد 20، وكان سالبًا في ${h.negYears} سنوات من ${h.years}.`
    )
  );
  box.appendChild(
    el('p', 'chase-adv', `إن كنت تملكه: راجع وقفك أو خفّف. وإن عاد وأغلق فوق ${fmtPrice(c.low)} تسقط الإشارة.`)
  );
}

/** تحذير شراء سهم تحرّك بالفعل: الميزة في جلسة الحدث، لا في اليوم التالي */
function renderChaseNote() {
  const box = $('an-chase');
  if (!box) return;
  const daily = state.tf === '1d' ? shownBars() : htfNow(shownBars())['1d']?.bars;
  renderExitNote(daily);
  const egx = /\.CA$/i.test(state.symbol) && daily?.length > 1;
  box.innerHTML = '';
  box.classList.remove('radarnote');
  if (egx && sessionClose(daily, daily.length - 1) === 'strong') {
    const R = CLOSE_HISTORY.strong;
    const L = daily.length - 1;
    const live = sessionLive(daily[L].time);
    box.hidden = false;
    box.classList.add('radarnote');
    box.appendChild(el('b', 'chase-title', `⚡ رادار الإقفال: السهم ${live ? 'الآن' : 'أغلق اليوم'} ${fmtPct((daily[L].close / daily[L - 1].close - 1) * 100)} عند قمة الجلسة.`));
    box.appendChild(
      el(
        'p',
        '',
        `منذ 2022، في ${R.n} حالة أغلقت +15٪ فأكثر عند القمة، كسب من اشترى بالإغلاق نفسه ${fmtPct(R.next1)} فوق السوق في الجلسة التالية ` +
          `(الوسيط ${fmtPct(R.med1)}، صعدت ${R.up1}٪، أسوأ عُشر ${fmtPct(R.p10)})، و${fmtPct(R.next5)} بعد 5 جلسات، وموجبة في كل سنة.`
      )
    );
    box.appendChild(
      el(
        'p',
        'chase-adv',
        live
          ? 'الميزة لمن يشتري قرب الإقفال إن ظلّ السهم عند قمته؛ ووقفك تحت قاع الجلسة. البيانات متأخرة ربع ساعة: راجع سعر السمسار.'
          : `فاتت جلسة الشراء. الشراء غدًا: ${fmtPct(R.after.x5)} في 5 جلسات في المتوسط لكن ${R.after.up5}٪ فقط من الصفقات ربحت.`
      )
    );
    return;
  }
  const c = egx ? chaseCheck(daily) : null;
  box.hidden = !c;
  if (!c) return;
  const h = c.history;
  const nd = h.nextDay;
  box.appendChild(el('b', 'chase-title', `🏃 انتبه للمطاردة: السهم ${c.what} ${c.when}.`));
  box.appendChild(
    el(
      'p',
      '',
      `في ${h.n.toLocaleString('en-US')} حالة مماثلة في البورصة المصرية، التفوّق على السوق حدث في جلسة الحدث والتي تليها ` +
        `(${fmtPct(h.day1)} فوق السوق في اليوم التالي). أما من اشترى بإغلاق اليوم التالي فأخذ متوسط السوق تقريبًا: ` +
        `${fmtPct(nd.excess)} عنه بعد 10 جلسات، وربحت ${nd.win}٪ فقط من صفقاته، ووسيطها ${fmtPct(nd.median)}، ` +
        `ومتوسطها الموجب (${fmtPct(nd.avg)}) جاء من قلّة ربحت كثيرًا ومن صعود السوق نفسه. وفي ${h.recent}.`
    )
  );
  box.appendChild(
    el(
      'p',
      'chase-adv',
      c.back === 0
        ? 'إن فاتتك الجلسة فلا تطارده غدًا؛ انتظر رجوعه إلى منطقة دخول في خطته، ووقفك تحت قاع جلسة الحدث.'
        : 'أنت الآن في اليوم التالي أو بعده: الشراء هنا تاريخيًا = السوق بمخاطرة أعلى. انتظر رجوعًا إلى منطقة دخول.'
    )
  );
}

/* ------------------------------------------------------------------ */
/* إشارات اليومي: التجميع والتصريف، نزل لوحده، المدى المتوقع                */
/* ------------------------------------------------------------------ */

loadInsiders().then((d) => {
  insiderData = d;
  renderAccum();
});

/** أيام تعديل رأس المال: نزولها أو صعودها ليس بيعًا ولا شراءً */
const splitDays = (meta) => new Set((meta?.adjustments || []).map((a) => Math.floor(Date.parse(a.date) / 864e5)));

function clearSignals() {
  Object.assign(signals, { symbol: null, bars: null, series: [], mkt: null, skip: null });
}

/** تُحسب من الشموع اليومية دائمًا أيًّا كان الفريم المعروض، والشموع معدّلة بالكوبونات */
async function loadSignals(symbol) {
  if (!/\.CA$/i.test(symbol) || /^EGX/i.test(symbol)) {
    clearSignals();
    renderSignals();
    return;
  }
  try {
    const [d, idx] = await Promise.all([api.chart(symbol, '1d'), api.chart(MARKET_INDEX, '1d').catch(() => null), loadCoupons()]);
    if (state.symbol !== symbol || !d?.bars?.length) return;
    const bars = withDividends(d.bars, d.meta?.divs, couponData?.items?.[symbol]);
    const mkt = idx?.bars ? marketReturns(idx.bars) : null;
    Object.assign(signals, { symbol, bars, mkt, skip: splitDays(d.meta), series: accumSeries(bars, mkt, 1500) });
  } catch {
    if (state.symbol === symbol) clearSignals();
  }
  if (state.symbol !== symbol) return;
  renderSignals();
  if (state.indicators.has('accum')) drawIndicators();
  if (state.layers.has('cone')) refreshCone();
}

/** الشموع اليومية حتى آخر شمعة معروضة (إعادة التشغيل لا ترى المستقبل) */
function signalBars() {
  if (signals.symbol !== state.symbol || !signals.bars) return null;
  if (!replay.active) return signals.bars;
  const end = replay.visibleBars[replay.visibleBars.length - 1]?.time;
  return signals.bars.filter((b) => b.time <= end);
}

/** المدى المتوقع مرسومًا من آخر شمعة، على اليومي فقط */
function coneFor(bars) {
  if (!state.layers.has('cone') || state.tf !== '1d' || !bars?.length) return null;
  const r = expectedRange(signalBars());
  const last = bars[bars.length - 1];
  if (!r || r.time !== last.time) return null;
  const k = last.close / r.close; // الأسعار القديمة معدّلة بالكوبونات في إعادة التشغيل
  return { index: bars.length - 1, path: r.path.map((p) => ({ j: p.j, lo: p.lo * k, mid: p.mid * k, hi: p.hi * k })) };
}

function refreshCone() {
  const bars = shownBars();
  if (!bars.length) return;
  cm.setBars(bars, viewOptions(bars));
  drawAnalysisLayers();
  renderRange();
}

function renderSignals() {
  renderSolo();
  renderAccum();
  renderRange();
}

/** تحذير: نزل لوحده والسوق لم ينزل مثله */
function renderSolo() {
  const box = $('an-solo');
  if (!box) return;
  const c = signals.mkt ? soloDropCheck(signalBars(), signals.mkt, signals.skip) : null;
  box.hidden = !c;
  box.innerHTML = '';
  if (!c) return;
  const h = c.history;
  const m = Math.abs(c.market);
  const market = m < 0.5 ? 'السوق في نفس الأيام واقف مكانه' : c.market < 0 ? `السوق في نفس الأيام نزل ${m.toFixed(1)}٪ بس` : `السوق في نفس الأيام طلع ${m.toFixed(1)}٪`;
  box.append(
    el('b', 'chase-title', `📉 نزل لوحده: خسر ${Math.abs(c.drop).toFixed(0)}٪ في 5 جلسات (${c.when})، و${market}.`),
    el(
      'p',
      '',
      `في ${h.n.toLocaleString('en-US')} حالة زيها السهم اتأخر عن السوق ${Math.abs(h.x20).toFixed(1)}٪ في المتوسط بعد 20 جلسة، وواحد من كل أربعة نزل أكتر من 10٪ كمان، ` +
        `والنتيجة سالبة في ${h.negYears} سنين من ${h.years}. اللي بينزل مع السوق كله بيعمل العكس وبيرجع أحسن.`
    ),
    el('p', 'chase-adv', 'متشتريهوش عشان رخص: دوّر على الخبر الأول. ولو مالكه راجع وقفك.')
  );
}

const ACCUM_TEXT = {
  accum: { icon: '🧲', title: 'تجميع: حد بيلمّ السهم بهدوء', tone: 'good' },
  crowded: { icon: '📣', title: 'شراء قوي بس كله شايفه', tone: '' },
  dist: { icon: '📤', title: 'تصريف: بيتباع وسط الدوشة', tone: 'bad' },
  none: { icon: '⚪', title: 'مفيش تجميع ولا تصريف واضح', tone: '' },
};

/** عدد الجلسات المتتالية على الحالة نفسها حتى آخر جلسة */
function zoneStreak(series) {
  const z = series[series.length - 1]?.zone;
  let n = 0;
  for (let i = series.length - 1; i >= 0 && series[i].zone === z; i--) n++;
  return n;
}

function meter(label, value, cls) {
  const row = el('div', 'ac-meter');
  const bar = el('div', 'ac-bar');
  const fill = el('i', cls);
  fill.style.width = `${Math.max(2, Math.round(value))}%`;
  bar.appendChild(fill);
  row.append(el('span', '', label), bar, el('b', '', String(Math.round(value))));
  return row;
}

function renderAccum() {
  const box = $('an-accum');
  if (!box) return;
  const last = signalBars()?.at(-1)?.time;
  const series = last ? signals.series.filter((r) => r.time <= last) : [];
  const r = series[series.length - 1];
  const now = replay.active && last ? new Date(last * 1000) : new Date();
  const news = signals.symbol ? insidersFor(insiderData, signals.symbol, { now }).filter((x) => Date.parse(x.d) <= now.getTime()) : [];
  const fresh = r && r.time === last;
  box.hidden = !fresh && !news.length;
  box.innerHTML = '';
  box.className = 'accum';
  if (box.hidden) return;

  if (fresh) {
    const T = ACCUM_TEXT[r.zone];
    const n = zoneStreak(series);
    // أول يوم في الحالة تاريخيًا كالمعتاد: لا لون ولا حكم حتى تستمر
    const early = (r.zone === 'accum' || r.zone === 'dist') && n < CONFIRM && series.length > n;
    if (T.tone && !early) box.classList.add('ac-' + T.tone);
    const since = r.zone === 'none' ? '' : n === 1 ? ' — من النهارده' : n >= series.length ? '' : ` — من ${n} جلسة`;
    box.appendChild(el('b', 'ac-title', early ? `${T.icon} ${r.zone === 'accum' ? 'ممكن يكون بداية تجميع' : 'ممكن يكون بداية تصريف'} — أول يوم، لسه مش مؤكد` : `${T.icon} ${T.title}${since}`));
    box.append(meter('ضغط الشراء', r.flow, r.zone === 'dist' ? 'dn' : r.zone === 'accum' ? 'up' : ''), meter('دوشة التداول', r.crowd, ''));
    const H = ACCUM_HISTORY;
    const h = H[r.zone];
    if (early)
      box.appendChild(el('p', '', `استنى بكرة: لو كمّل يبقى ${r.zone === 'accum' ? 'تجميع' : 'تصريف'}. بعد أول يوم لوحده السهم سبق السوق في ${h.first}٪ من المرات والعادي ${H.usual}٪، يعني مفيش فرق.`));
    else if (r.zone === 'accum')
      box.appendChild(el('p', '', `الأيام اللي بيطلع فيها حجمها أكبر، وبيمسك نفسه لما السوق ينزل، والتداول لسه هادي. تاريخيًا سبق السوق ${h.x20.toFixed(1)}٪ في 20 جلسة، في ${h.posYears} سنين من ${h.years}. ميزة صغيرة: تساعدك تختار، ومش سبب شراء لوحدها.`));
    else if (r.zone === 'dist')
      box.appendChild(el('p', '', `التداول أعلى من عادته، والشراء أضعف من اللي بنشوفه في السوق. تاريخيًا اتأخر عن السوق ${Math.abs(h.x20).toFixed(1)}٪ في 20 جلسة، في ${h.years - h.posYears} سنين من ${h.years}. لو مالكه راجع وقفك، ولو لأ استنى يهدى.`));
    if (r.zone === 'crowded') box.appendChild(el('p', '', 'الشراء ظاهر والتداول زحمة. تاريخيًا مفيش ميزة هنا: السعر غالبًا أخد حقه.'));

    const more = el('details', 'wx-more');
    more.append(
      el('summary', '', 'بيتحسب إزاي؟'),
      el('p', 'wx-hist', 'ضغط الشراء من 100: حجم أيام الطلوع قصاد النزول، وقوة الحركة مع الحجم، ومكان القفل في الأيام التقيلة، وصمود السهم لما السوق ينزل. و«دوشة التداول»: حجم آخر 20 جلسة قصاد اللي قبلها. الرقم 80 يعني أعلى من 80٪ من اللي شفناه في السوق من 2017.'),
      el('p', 'wx-hist', `الصراحة: التجميع بيسبق السوق في ${H.accum.beat}٪ من المرات والسهم العادي ${H.usual}٪. التصريف ${H.dist.beat}٪ بس. الإشارة من السعر والحجم، ومفيش حد يقدر يشوف مين اللي بيشتري فعلًا غير الإعلانات.`)
    );
    box.appendChild(more);
  }

  if (news.length) {
    const d = el('details', 'wx-more');
    const buys = news.filter((x) => x.k === 'buy' || x.k === 'tbuy').length;
    const sells = news.filter((x) => x.k === 'sell' || x.k === 'tsell').length;
    const parts = [buys && `${buys} شراء`, sells && `${sells} بيع`].filter(Boolean).join(' و');
    d.appendChild(el('summary', '', `مين أعلن إنه اشترى أو باع؟ ${parts ? `(${parts} في آخر 4 شهور)` : '(خطة شراء)'}`));
    for (const x of news.slice(0, 6)) {
      const row = el('div', 'ac-news');
      row.append(el('span', 'ac-tag ' + (/sell/.test(x.k) ? 'dn' : 'up'), INSIDER_LABEL[x.k]), el('span', 'ac-date', arDay(x.d)), el('p', '', x.t));
      d.appendChild(row);
    }
    const I = INSIDER_HISTORY;
    d.appendChild(el('p', 'wx-hist', `معلومة مش إشارة: بعد شراء المساهمين السهم سبق السوق في ${I.buy.beat}٪ بس من ${I.buy.n} إعلان، وبعد شراء الشركة لأسهمها ${I.treasury.beat}٪ من ${I.treasury.n}. العدد قليل. المصدر: مباشر.`));
    box.appendChild(d);
  }

  if (fresh && state.tf === '1d') {
    const on = state.indicators.has('accum');
    const b = el('button', 'ghost sm', on ? 'شيله من تحت الشارت' : 'اعرضه تحت الشارت');
    b.onclick = () => {
      on ? state.indicators.delete('accum') : state.indicators.add('accum');
      save('indicators', [...state.indicators]);
      drawIndicators();
      buildIndicatorMenu();
      renderAccum();
      if (!on && isCompact()) setView('chart', '');
    };
    box.appendChild(b);
  }
}

/** أرقام المدى المتوقع بالكلام، ومعها احتمال ضرب الوقف. تظهر فقط لمن شغّل الطبقة */
function renderRange() {
  const box = $('an-range');
  if (!box) return;
  const r = state.layers.has('cone') ? expectedRange(signalBars()) : null;
  box.hidden = !r;
  box.innerHTML = '';
  if (!r) return;
  box.append(
    el('b', 'ac-title', `🔭 المدى المتوقع في 20 جلسة: من ${fmtPrice(r.lo)} لـ ${fmtPrice(r.hi)}`),
    el('p', '', `${RANGE_COVER.inside / 10} مرات من 10 السهم قفل جوّه المدى ده (اتجرّب على كل الأسهم من 2017). ده حجم الحركة مش اتجاهها.`)
  );
  const plan = nearNow() || state.trade || (state.tf === '1d' && state.plan?.ok && state.plan.direction === 'long' ? state.plan : null);
  const odds = plan ? touchOdds(r, plan.stop) : null;
  if (odds != null)
    box.appendChild(
      el('p', 'chase-adv', `وقف الخطة ${fmtPrice(plan.stop)}: احتمال يقفل عنده أو تحته في 20 جلسة حوالي ${Math.round(odds / 5) * 5}٪${odds >= 40 ? '. ده وقف قريب، ممكن يتضرب من حركة عادية: صغّر الكمية.' : '.'}`)
    );
}

/* ------------------------------------------------------------------ */
/* ملخص الجلسة: من لا تطارده غدًا، ومن تخرج منه                            */
/* ------------------------------------------------------------------ */

const brief = { at: 0, loading: false, radar: [], chase: [], exit: [], accum: [], dist: [], solo: [], done: 0, total: 0, lastTime: null };
const BRIEF_FRESH_MS = 20 * 60e3;

async function loadBrief(force = false) {
  if (brief.loading) return;
  if (!force && brief.at && Date.now() - brief.at < BRIEF_FRESH_MS) return renderBrief();
  brief.loading = true;
  const items = MARKETS.flatMap((m) => m.items).filter((i) => /\.CA$/i.test(i.symbol) && recommendable(i.symbol));
  brief.total = items.length;
  brief.done = 0;
  const radar = [];
  const chase = [];
  const exit = [];
  const accum = [];
  const dist = [];
  const solo = [];
  const idx = await api.chart(MARKET_INDEX, '1d').catch(() => null);
  const mkt = idx?.bars ? marketReturns(idx.bars) : null;
  let lastTime = null;
  renderBrief();
  for (const it of items) {
    try {
      const d = await api.chart(it.symbol, '1d');
      const bars = d?.bars;
      if (bars?.length) {
        lastTime = Math.max(lastTime || 0, bars[bars.length - 1].time);
        const L = bars.length - 1;
        const strong = sessionClose(bars, L) === 'strong';
        if (strong) radar.push({ symbol: it.symbol, name: it.ar || it.symbol, ret: (bars[L].close / bars[L - 1].close - 1) * 100, time: bars[L].time });
        const c = chaseCheck(bars);
        if (c && c.back <= 1 && !(strong && c.back === 0)) chase.push({ symbol: it.symbol, name: it.ar || it.symbol, ...c });
        const x = breakdownCheck(bars);
        if (x) exit.push({ symbol: it.symbol, name: it.ar || it.symbol, ...x });
        const adj = withDividends(bars, d.meta?.divs, couponData?.items?.[it.symbol]);
        const a = accumAt(adj, adj.length - 1, mkt);
        if (a && (a.zone === 'accum' || a.zone === 'dist')) {
          const n = zoneStreak(accumSeries(adj, mkt, 40));
          if (n >= CONFIRM) (a.zone === 'accum' ? accum : dist).push({ symbol: it.symbol, name: it.ar || it.symbol, flow: a.flow, crowd: a.crowd, streak: n, time: a.time });
        }
        const s = mkt ? soloDropCheck(adj, mkt, splitDays(d.meta)) : null;
        if (s) solo.push({ symbol: it.symbol, name: it.ar || it.symbol, ...s });
      }
    } catch {
      /* سهم تعذّر جلبه */
    }
    brief.done++;
    if (brief.done % 8 === 0) {
      renderBrief();
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  radar.sort((a, b) => b.ret - a.ret);
  chase.sort((a, b) => a.back - b.back || b.ret - a.ret);
  exit.sort((a, b) => a.back - b.back);
  // سهم لم يتداول في آخر جلسة لا يُعرض على أنه قراءة اليوم
  const current = (l) => l.filter((r) => lastTime - r.time < 4 * 86400);
  accum.sort((a, b) => b.flow - a.flow);
  dist.sort((a, b) => a.flow - b.flow);
  solo.sort((a, b) => a.back - b.back || a.drop - b.drop);
  Object.assign(brief, { radar, chase, exit, accum: current(accum), dist: current(dist), solo: current(solo), lastTime, at: Date.now(), loading: false });
  renderBrief();
}

function briefRow(item, sub) {
  const row = el('button', 'br-row');
  row.type = 'button';
  row.append(el('span', 'br-name', displayName(item.symbol, item.name)), el('span', 'br-sub', sub));
  row.onclick = () => selectSymbol(item.symbol);
  return row;
}

function renderBrief() {
  const box = $('brief-scan');
  if (!box) return;
  box.innerHTML = '';
  box.appendChild(el('h4', 'wx-title', '📋 ملخص الجلسة — قبل جلسة الغد'));
  if (brief.loading || !brief.at) {
    box.appendChild(el('p', 'wx-muted', brief.loading ? `جارٍ فحص الأسهم… ${brief.done} من ${brief.total}` : 'يُفحص عند فتح هذا التبويب.'));
    return;
  }
  if (weather.drop) box.appendChild(dropNote(weather.drop));

  const R = CLOSE_HISTORY.strong;
  const live = sessionLive(brief.lastTime);
  const s0 = el('div', 'wx-sec');
  s0.appendChild(el('h5', 'wx-h5', `⚡ رادار الإقفال: +15٪ عند قمة الجلسة (${brief.radar.length})`));
  s0.appendChild(
    el(
      'p',
      'wx-sub',
      (live
        ? 'الجلسة منعقدة والبيانات متأخرة ربع ساعة؛ هذه الأسهم الآن +15٪ فأكثر قرب قمة جلستها. إن أغلقت هكذا: '
        : 'أغلقت اليوم +15٪ فأكثر عند قمة الجلسة. ') +
        `منذ 2022 من اشترى بإغلاق الجلسة نفسها كسب في الجلسة التالية ${fmtPct(R.next1)} فوق السوق في المتوسط (الوسيط ${fmtPct(R.med1)}، وصعدت ${R.up1}٪ من المرات، ` +
        `وأسوأ عُشر ${fmtPct(R.p10)})، وموجبة في السنوات الخمس كلها، على ${R.n} حالة. ` +
        (live
          ? 'القرار على سعر شاشة السمسار قبل الإقفال، والوقف تحت قاع الجلسة.'
          : `أما الشراء غدًا: ${fmtPct(R.after.x5)} في 5 جلسات في المتوسط لكن ${R.after.up5}٪ فقط ربحت — أقرب إلى اليانصيب.`)
    )
  );
  if (!brief.radar.length) s0.appendChild(el('p', 'wx-muted', live ? 'لا أسهم بهذه القوة الآن.' : 'لا أسهم أغلقت بهذه القوة اليوم.'));
  for (const r of brief.radar) s0.appendChild(briefRow(r, `${fmtPct(r.ret)} · ${live ? 'الآن' : 'إغلاق اليوم'}`));
  s0.appendChild(
    el('p', 'wx-sub', `ملاحظة: من +9٪ إلى +15٪ عند القمة لم يعد فيها شيء منذ 2022 (${fmtPct(CLOSE_HISTORY.limit.next1)} في الجلسة التالية).`)
  );
  box.appendChild(s0);

  const C = CHASE_HISTORY;
  const s1 = el('div', 'wx-sec');
  s1.appendChild(el('h5', 'wx-h5', `🏃 لا تطاردها غدًا (${brief.chase.length})`));
  s1.appendChild(
    el(
      'p',
      'wx-sub',
      `أغلقت +9٪ عند قمة الجلسة أو اخترقت قمة سنة بحجم مضاعف. التفوّق تاريخيًا كان في جلسة الحدث والتي تليها؛ من اشترى بإغلاق اليوم التالي ` +
        `أخذ متوسط السوق تقريبًا وربح ${C.limit.nextDay.win}–${C.breakout.nextDay.win}٪ فقط من صفقاته. انتظر رجوعًا إلى منطقة دخول.`
    )
  );
  if (!brief.chase.length) s1.appendChild(el('p', 'wx-muted', 'لا أسهم من هذا النوع في آخر جلستين.'));
  for (const c of brief.chase) s1.appendChild(briefRow(c, `${c.what} · ${c.when}`));
  box.appendChild(s1);

  const B = BREAKDOWN_HISTORY;
  const s2 = el('div', 'wx-sec');
  s2.appendChild(el('h5', 'wx-h5', `🔻 إشارات خروج لمن يملكها (${brief.exit.length})`));
  s2.appendChild(
    el(
      'p',
      'wx-sub',
      `كسرت قاع مدى ضيّق بعد انضغاط. تاريخيًا كانت أضعف من السوق بـ ${Math.abs(B.x10).toFixed(1)}٪ في 10 جلسات و${Math.abs(B.x20).toFixed(1)}٪ في 20، وسالبة في ${B.negYears} سنوات من ${B.years}.`
    )
  );
  if (!brief.exit.length) s2.appendChild(el('p', 'wx-muted', 'لا إشارات خروج في آخر ثلاث جلسات.'));
  for (const x of brief.exit) s2.appendChild(briefRow(x, `كسر ${fmtPrice(x.low)} · ${x.when}`));
  box.appendChild(s2);

  const A = ACCUM_HISTORY;
  const streak = (r) => (r.streak >= 40 ? 'من أكتر من 40 جلسة' : `من ${r.streak} جلسة`);
  const listOf = (sec, rows, sub, show = 6) => {
    rows.slice(0, show).forEach((r) => sec.appendChild(briefRow(r, sub(r))));
    if (rows.length <= show) return;
    const d = el('details', 'wx-more');
    d.appendChild(el('summary', '', `باقي القائمة (${rows.length - show})`));
    rows.slice(show).forEach((r) => d.appendChild(briefRow(r, sub(r))));
    sec.appendChild(d);
  };
  const s3 = el('div', 'wx-sec');
  s3.append(
    el('h5', 'wx-h5', `🧲 بتتجمّع بهدوء (${brief.accum.length})`),
    el('p', 'wx-sub', `ضغط شراء عالي والتداول لسه هادي. تاريخيًا سبقت السوق ${A.accum.x20.toFixed(1)}٪ في 20 جلسة، في ${A.accum.posYears} سنين من ${A.accum.years}. ميزة صغيرة تساعدك تختار، مش سبب شراء لوحدها.`)
  );
  if (!brief.accum.length) s3.appendChild(el('p', 'wx-muted', 'مفيش أسهم بتتجمّع دلوقتي.'));
  listOf(s3, brief.accum, (r) => `ضغط الشراء ${Math.round(r.flow)} · ${streak(r)}`);
  box.appendChild(s3);

  const s4 = el('div', 'wx-sec');
  s4.append(
    el('h5', 'wx-h5', `📤 بتتصرّف وسط الدوشة (${brief.dist.length})`),
    el('p', 'wx-sub', `تداول أعلى من عادتها والشراء أضعف من المعتاد في السوق. تاريخيًا اتأخرت عن السوق ${Math.abs(A.dist.x20).toFixed(1)}٪ في 20 جلسة، في ${A.dist.years - A.dist.posYears} سنين من ${A.dist.years}.`)
  );
  if (!brief.dist.length) s4.appendChild(el('p', 'wx-muted', 'مفيش أسهم بتتصرّف دلوقتي.'));
  listOf(s4, brief.dist, (r) => `ضغط الشراء ${Math.round(r.flow)} · ${streak(r)}`);
  box.appendChild(s4);

  if (brief.solo.length) {
    const s5 = el('div', 'wx-sec');
    s5.append(
      el('h5', 'wx-h5', `📉 نزلت لوحدها (${brief.solo.length})`),
      el('p', 'wx-sub', `خسرت 10٪ أو أكتر في 5 جلسات والسوق منزلش زيها. تاريخيًا اتأخرت عن السوق ${Math.abs(SOLO_HISTORY.x20).toFixed(1)}٪ في 20 جلسة: دوّر على الخبر قبل ما تشتري الرخيص.`)
    );
    listOf(s5, brief.solo, (r) => `خسر ${Math.abs(r.drop).toFixed(0)}٪ · ${r.when}`);
    box.appendChild(s5);
  }

  const foot = el('p', 'wx-sub');
  foot.textContent =
    (brief.lastTime ? `آخر جلسة: ${wxDate(brief.lastTime)} · ` : '') +
    `فُحص ${brief.total} سهمًا (بلا البنوك غير الإسلامية). المعايير مختبرة على تاريخ البورصة المصرية 2017–2026.`;
  box.appendChild(foot);
  const again = el('button', 'ghost sm', 'أعد الفحص');
  again.onclick = () => loadBrief(true);
  box.appendChild(again);
}

async function init() {
  // منفذ تشخيص: يسهّل فحص حالة الرسم من أدوات المطوّر
  window.bolbol = { cm, state, focusBars };

  // على الهاتف نستعيد التفضيلات من تخزين النظام قبل قراءة أي إعداد
  await Native.hydrateStorage();
  if (Native.isNative) {
    state.symbol = load('symbol', state.symbol);
    state.tf = load('tf', state.tf);
    state.theme = load('theme', state.theme);
    state.watchlist = load('watchlist', state.watchlist);
    document.body.dataset.theme = state.theme;
    cm.setTheme(state.theme);
    document.body.classList.add('native');
  }

  document.body.dataset.view = 'chart';
  buildTimeframes();
  buildIndicatorMenu();
  { const sb = $('scan-banks'); if (sb) sb.textContent = bankExclusionNote(); }
  buildLayerToggles();
  renderMarkets();
  renderWatchlist();
  renderAlerts();
  setupSearch();
  setupScanner();
  wireUI();
  wireNative();
  wireResize();
  loadSymbol();
  refreshQuotes();
  loadFunda();
  loadWeather();

  // تحديث دوري
  setInterval(() => {
    if (!replay.active && !document.hidden) {
      refreshQuotes();
      loadWeather();
      api
        .chart(state.symbol, state.tf)
        .then((d) => {
          if (!d.bars || !d.bars.length || replay.active) return;
          state.bars = d.bars;
          state.meta = d.meta;
          renderHeader();
          cm.setBars(state.bars, { keepView: true });
          recompute(state.bars);
          checkAlertsFor(d.meta.price ?? d.bars[d.bars.length - 1].close);
        })
        .catch(() => {});
    }
  }, 60000);
}

init();
