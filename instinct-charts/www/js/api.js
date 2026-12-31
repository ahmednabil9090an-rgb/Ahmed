/*
 * طبقة البيانات في الواجهة — تعمل في وضعين:
 *
 *  • على الهاتف (Capacitor): تخاطب المزوّد مباشرة عبر شبكة النظام،
 *    فلا قيود CORS ولا حاجة إلى أي خادم خلفي.
 *  • على الويب: تمرّ عبر وسيط /api في خادم التطوير.
 *
 * وفي الحالتين يُحفظ آخر رد ناجح محليًا، فيفتح التطبيق على بيانات
 * ظاهرة حتى بلا اتصال، مع توضيح أنها بيانات مخزّنة.
 */

import {
  TF,
  USER_AGENT,
  chartUrl,
  searchUrl,
  aggregate,
  annotateResolution,
  completeLiveBar,
  medianGap,
  normalizeChart,
  normalizeSearch,
  createCache,
} from './provider.js';
import { fetchEgxSnapshotNative, appendTodayBar, isEgx, bareSymbol } from './egxlive.js';
import { fetchTvBars, intradayData, TV_RES, TV_DAILY_RES, fetchTvDaily, dailyData, needsVolumeCheck, repairVolumes } from './tvchart.js';
import { correctSeries } from './corpactions.js';
import { isLme, lmeYearUrl, parseWestmetall, mergeRows, lmeSeries, lmeYearsFor } from './lme.js';

export const isNative = !!(
  window.Capacitor &&
  typeof window.Capacitor.isNativePlatform === 'function' &&
  window.Capacitor.isNativePlatform()
);

export const platform = window.Capacitor?.getPlatform?.() || 'web';

const memory = createCache(200);
const OFFLINE_PREFIX = 'bolbol:offline:';

/* لقطة جلسة اليوم للبورصة المصرية: نداء واحد يخدم كل الرموز، يُعاد كل
 * خمس دقائق. الوعد نفسه يُعاد للطلبات المتزامنة فلا ينطلق النداء مرارًا
 * حين تُفتح عدة أسهم معًا. */
let egxSnap = { at: 0, p: null };
function egxSnapshot() {
  const now = Date.now();
  if (!egxSnap.p || now - egxSnap.at > 5 * 60e3) {
    egxSnap = {
      at: now,
      p: fetchEgxSnapshotNative(window.Capacitor.Plugins.CapacitorHttp).catch((e) => {
        egxSnap = { at: 0, p: null }; // الفشل لا يُخزَّن فتُعاد المحاولة
        throw e;
      }),
    };
  }
  return egxSnap.p;
}

/* ------------------------------------------------------------------ */
/* تخزين آخر نسخة ناجحة للعمل بلا اتصال                                 */
/* ------------------------------------------------------------------ */

function saveOffline(key, value) {
  try {
    localStorage.setItem(
      OFFLINE_PREFIX + key,
      JSON.stringify({ at: Date.now(), value })
    );
  } catch {
    /* المساحة ممتلئة أو التخزين معطّل — نتجاهل */
  }
}

function readOffline(key) {
  try {
    const raw = localStorage.getItem(OFFLINE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return { ...parsed.value, offline: true, cachedAt: parsed.at };
  } catch {
    return null;
  }
}

/** يمسح البيانات المخزّنة للعمل بلا اتصال (من الإعدادات) */
export function clearOfflineCache() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(OFFLINE_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* تجاهل */
  }
}

/* ------------------------------------------------------------------ */
/* الجلب                                                                */
/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** جلب عبر الشبكة الأصلية للنظام (على الهاتف فقط) */
async function nativeGetJson(url) {
  const { CapacitorHttp } = window.Capacitor.Plugins;
  const res = await CapacitorHttp.get({
    url,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json,text/plain,*/*',
    },
    readTimeout: 20000,
    connectTimeout: 15000,
  });
  if (res.status >= 400) throw new Error('HTTP ' + res.status);
  return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
}

/** نص صفحة عبر شبكة النظام — جداول أسعار LME صفحات HTML لا JSON */
async function nativeGetText(url) {
  const { CapacitorHttp } = window.Capacitor.Plugins;
  const res = await CapacitorHttp.get({
    url,
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,*/*' },
    responseType: 'text',
    readTimeout: 20000,
    connectTimeout: 15000,
  });
  if (res.status >= 400) throw new Error('HTTP ' + res.status);
  return typeof res.data === 'string' ? res.data : String(res.data || '');
}

/* على الهاتف: جداول LME السنوية تُجلب مباشرة، والسنوات الماضية تُحفظ يومًا */
const lmeYears = new Map();
async function lmeNative(tf) {
  const nowY = new Date().getUTCFullYear();
  const lists = [];
  for (const y of lmeYearsFor(tf, nowY)) {
    const hit = lmeYears.get(y);
    const ttl = y === nowY ? 30 * 60e3 : 24 * 3600e3;
    if (hit && Date.now() - hit.at < ttl) {
      lists.push(hit.rows);
      continue;
    }
    const rows = parseWestmetall(await nativeGetText(lmeYearUrl(y)));
    lmeYears.set(y, { at: Date.now(), rows });
    lists.push(rows);
  }
  return lmeSeries(mergeRows(lists), tf);
}

/**
 * على الهاتف: شموع داخل اليوم للأسهم المصرية من مصدرها مباشرة (WebSocket من الـWebView).
 * يُرجع null عند الفشل فيكمل المسار المعتاد بالمزوّد الأساسي وتنبيه الدقّة.
 */
async function egxIntradayNative(symbol, tf) {
  try {
    const tv = await fetchTvBars(symbol, tf);
    let daily = {};
    try {
      daily = (await series(symbol, '1d')).meta;
    } catch {
      /* بلا وصف يومي */
    }
    return intradayData(symbol, tf, tv, daily);
  } catch {
    return null;
  }
}

/* ما عُرف في الجلسة عن كل سهم مصري: هل يعطيه المزوّد الأساسي سلسلة يومية أم
 * لا — كي لا يُسأل عنه مرّة إضافية مع كل فريم. */
const primaryDaily = new Map();

/**
 * على الهاتف: إن لم يعطِ المزوّد الأساسي سلسلة يومية لسهم مصري، تُجلب من مصدر
 * شموع داخل اليوم بدقّته اليومية. يُرجع null لكل ما عدا ذلك فيكمل المسار
 * المعتاد. السؤال الأول للمزوّد الأساسي يجري مرّة واحدة لكل سهم في الجلسة.
 */
async function egxDailyFallbackNative(symbol, tf) {
  if (!isEgx(symbol) || !TV_DAILY_RES[tf]) return null;
  const sym = String(symbol).toUpperCase();
  if (!primaryDaily.has(sym)) {
    let ok = false;
    try {
      ok = normalizeChart(await getJson(chartUrl(symbol, '1d'), { tries: 1 })).bars.length > 0;
    } catch {
      /* المزوّد الأساسي لا يعرف السهم (وإن كان انقطاعًا عابرًا فالمصدر
       * الاحتياطي يعطي شموعًا حقيقية أيضًا) */
    }
    primaryDaily.set(sym, ok);
  }
  if (primaryDaily.get(sym)) return null;
  try {
    return dailyData(symbol, tf, await fetchTvDaily(symbol, tf));
  } catch {
    return null;
  }
}

/** أحداث رأس المال التي فاتت المزوّد الأساسي — data/corpactions.json، كما يطبّقها الخادم */
let corp = null;
async function corpEvents(symbol) {
  corp ||= fetch('data/corpactions.json').then((r) => r.json()).then((d) => d.items || {}).catch(() => { corp = null; return {}; });
  return (await corp)[String(symbol).toUpperCase()];
}

async function webGetJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({ error: 'رد غير صالح' }));
  if (!res.ok || data.error) throw new Error(data.error || `خطأ ${res.status}`);
  return data;
}

/** جلب مع إعادة محاولة — المزوّد يرفض أحيانًا عند الازدحام */
async function getJson(url, { native = isNative, tries = 3 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      return native ? await nativeGetJson(url) : await webGetJson(url);
    } catch (err) {
      lastErr = err;
      if (attempt < tries - 1) await sleep(500 * Math.pow(2, attempt));
    }
  }
  throw lastErr;
}

/* ------------------------------------------------------------------ */
/* الواجهة العامة                                                       */
/* ------------------------------------------------------------------ */

async function series(symbol, tf) {
  const key = `${symbol}:${tf}`;
  const hit = memory.get(key);
  if (hit) return hit;

  const conf = TF[tf] || TF['1d'];
  try {
    let data;
    if (isNative && isLme(symbol)) {
      data = await lmeNative(tf);
    } else if (isNative && isEgx(symbol) && TV_RES[tf] && (data = await egxIntradayNative(symbol, tf))) {
      /* شموع داخل اليوم الحقيقية للأسهم المصرية — كما يفعل الخادم */
    } else if (isNative && (data = await egxDailyFallbackNative(symbol, tf))) {
      /* سهم مصري لا يعطيه المزوّد الأساسي سلسلة يومية — كما يفعل الخادم */
    } else if (isNative) {
      data = normalizeChart(await getJson(chartUrl(symbol, tf)), tf);

      const events = isEgx(symbol) ? await corpEvents(symbol) : null;
      if (events && tf === '1d') await correctSeries(data, tf, events);

      /* على الهاتف لا يمرّ الطلب بخادمنا، فإلحاق جلسة اليوم يجري هنا
       * أيضًا — وإلا رأى مستخدم التطبيق إغلاق أمس بينما تراه النسخة
       * الويب محدَّثًا. */
      if (tf === '1d' && isEgx(symbol)) {
        try {
          const snap = await egxSnapshot();
          const appended = appendTodayBar(data.bars, snap.get(bareSymbol(symbol)), { tf });
          if (appended) {
            const prev = data.bars[data.bars.length - 2];
            data.meta.todayFrom = appended.source;
            data.meta.price = appended.close;
            data.meta.quoteStale = false;
            data.meta.changePercent =
              prev && prev.close ? ((appended.close - prev.close) / prev.close) * 100 : null;
          }
        } catch {
          /* اللقطة تعذّرت — نكتفي بما لدى المزوّد الأساسي */
        }
      }

      if (isEgx(symbol) && TV_DAILY_RES[tf] && needsVolumeCheck(data.bars)) {
        try {
          const dKey = `tvd:${symbol}`;
          let daily = memory.get(dKey);
          if (!daily) memory.set(dKey, (daily = (await fetchTvDaily(symbol, '1d')).bars), TF['1d'].ttl);
          data.meta.volumeFixed = repairVolumes(data.bars, daily);
        } catch {
          /* تعذّر المصدر الثاني — تبقى الأحجام كما جاءت */
        }
      }

      if (events && tf !== '1d') await correctSeries(data, tf, events, () => series(symbol, '1d'));

      if (data.meta.incompleteLive && !isEgx(symbol) && ['1d', '1wk', '1mo'].includes(tf)) {
        try {
          completeLiveBar(data.bars, (await series(symbol, '1h')).bars, tf, data.meta.incompleteLive, data.meta.gmtoffset || 0);
        } catch {
          /* تبقى الشمعة على إغلاق أمس وسعر اللحظة */
        }
      }

      if (conf.aggregate && (medianGap(data.bars) || 0) <= 3600 * 1.5) {
        data.bars = aggregate(data.bars, conf.aggregate);
      }
      data.timeframe = tf;
      annotateResolution(data, tf);
    } else {
      data = await getJson(
        `/api/chart?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}`,
        { native: false }
      );
    }
    memory.set(key, data, conf.ttl);
    saveOffline(key, data);
    return data;
  } catch (err) {
    const stale = readOffline(key);
    if (stale) return stale;
    throw err;
  }
}

export const api = {
  isNative,
  platform,

  chart: (symbol, tf) => series(symbol, tf),

  async multi(symbol, tfs) {
    const out = {};
    await Promise.all(
      tfs.map(async (tf) => {
        try {
          out[tf] = await series(symbol, tf);
        } catch (e) {
          out[tf] = { error: String(e.message || e) };
        }
      })
    );
    return out;
  },

  async quotes(symbols) {
    if (!isNative) {
      return getJson(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}`, {
        native: false,
      });
    }
    // على الهاتف نجلب الرموز على دفعات صغيرة حتى لا يرفض المزوّد الطلبات
    const out = [];
    const batchSize = 4;
    for (let i = 0; i < symbols.length; i += batchSize) {
      const batch = symbols.slice(i, i + batchSize);
      const rows = await Promise.all(
        batch.map(async (s) => {
          try {
            const d = await series(s, '1d');
            return {
              symbol: s,
              name: d.meta.name,
              currency: d.meta.currency,
              price: d.meta.price,
              changePercent: d.meta.changePercent,
              spark: d.bars.slice(-40).map((b) => b.close),
            };
          } catch (e) {
            return { symbol: s, error: String(e.message || e) };
          }
        })
      );
      out.push(...rows);
    }
    return out;
  },

  async search(q) {
    if (!isNative) return getJson(`/api/search?q=${encodeURIComponent(q)}`, { native: false });
    const key = 'search:' + q.toLowerCase();
    const hit = memory.get(key);
    if (hit) return hit;
    const out = normalizeSearch(await getJson(searchUrl(q)));
    memory.set(key, out, 10 * 60e3);
    return out;
  },
};
