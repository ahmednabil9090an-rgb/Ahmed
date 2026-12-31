#!/usr/bin/env node
/**
 * خادم التطوير للنسخة الويب — بدون أي اعتماديات خارجية.
 *  - يقدّم ملفات الواجهة من مجلد www
 *  - يعمل كوسيط لبيانات الشموع (المتصفح لا يستطيع مخاطبة المزوّد مباشرة بسبب CORS)
 *
 * نسخة الهاتف لا تحتاج هذا الخادم إطلاقًا: تستدعي المزوّد عبر شبكة النظام.
 *
 * التشغيل:  node server.js  [--port 8080]
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
} from './www/js/provider.js';
import { fetchEgxSnapshot, appendTodayBar, isEgx, bareSymbol } from './www/js/egxlive.js';
import { fetchTvBars, intradayData, TV_RES, TV_DAILY_RES, fetchTvDaily, dailyData, needsVolumeCheck, repairVolumes } from './www/js/tvchart.js';
import { correctSeries } from './www/js/corpactions.js';
import { MARKETS, MARKET_INDEX, isChartOnly } from './www/js/symbols.js';
import { isLme, lmeYearUrl, parseWestmetall, mergeRows, lmeSeries, lmeYearsFor } from './www/js/lme.js';
import { buildEqualWeightIndex, breadthHistory, ANCHOR_TIME } from './www/js/marketindex.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, 'www');

const argPort = (() => {
  const i = process.argv.indexOf('--port');
  if (i !== -1 && process.argv[i + 1]) return Number(process.argv[i + 1]);
  return Number(process.env.PORT) || 8080;
})();

const cache = createCache();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 4) {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json,text/plain,*/*',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error('HTTP ' + res.status);
        await sleep(400 * Math.pow(2, attempt));
        continue;
      }
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        throw new Error('رد غير صالح من مزوّد البيانات');
      }
    } catch (err) {
      lastErr = err;
      await sleep(400 * Math.pow(2, attempt));
    }
  }
  throw lastErr || new Error('فشل الجلب');
}

/* لقطة السوق المصري: طلب واحد يخدم كل الرموز، تُعاد كل خمس دقائق.
 * الوعد نفسه يُعاد للطلبات المتزامنة فلا ينطلق الطلب مرّتين. */
let egxSnap = { at: 0, p: null };
function egxSnapshot() {
  const now = Date.now();
  if (!egxSnap.p || now - egxSnap.at > 5 * 60e3) {
    egxSnap = {
      at: now,
      p: fetchEgxSnapshot().catch((e) => {
        egxSnap = { at: 0, p: null }; // الفشل لا يُخزَّن، فتُعاد المحاولة
        throw e;
      }),
    };
  }
  return egxSnap.p;
}

/* ------------------------------------------------------------------ */
/* المؤشر المحسوب                                                       */
/* ------------------------------------------------------------------ */

/* يُبنى من كل أسهم القائمة، فبناؤه يعني مئة وثمانية وعشرين طلبًا. لا
 * يُحبس عليه الطلب دقائق: يُبنى في الخلفية ويُخدَم حين يجهز، ويُقال
 * للمستخدم صراحةً إنه قيد البناء حتى ذلك الحين. */
let indexState = { bars: null, at: 0, building: false };

async function buildMarketIndex() {
  const syms = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter(
    (s) => /\.CA$/i.test(s) && !isChartOnly(s)
  );
  const members = [];
  for (const s of syms) {
    try {
      const d = await getSeries(s, '1d');
      if (d?.bars?.length) members.push({ symbol: s, bars: d.bars });
    } catch {
      /* سهم تعذّر لا يُسقط المؤشر */
    }
  }
  const idx = buildEqualWeightIndex(members, { anchorTime: ANCHOR_TIME });
  if (!idx.ok) throw new Error(idx.reason);
  indexState = { bars: idx.bars, at: Date.now(), symbols: idx.symbols, breadth: breadthHistory(members), building: false };
  return indexState;
}

function marketIndexSeries() {
  const fresh = indexState.bars && Date.now() - indexState.at < 60 * 60e3;
  if (!fresh && !indexState.building) {
    indexState.building = true;
    buildMarketIndex().catch(() => {
      indexState.building = false;
    });
  }
  if (!indexState.bars) return null;

  const bars = indexState.bars;
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  return {
    meta: {
      symbol: MARKET_INDEX,
      name: 'مؤشر السوق — متساوي الأوزان',
      currency: 'نقطة',
      price: last.close,
      changePercent: prev ? ((last.close - prev.close) / prev.close) * 100 : null,
      computed: true,
      breadth: indexState.breadth,
      note: `محسوب من ${indexState.symbols} سهمًا — ليس مؤشر البورصة الرسمي`,
    },
    bars,
    timeframe: '1d',
  };
}

/* ------------------------------------------------------------------ */
/* نحاس بورصة لندن للمعادن — أسعار رسمية يومية من جداول سنوية           */
/* ------------------------------------------------------------------ */

async function fetchText(url, tries = 3) {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,*/*' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (err) {
      lastErr = err;
      await sleep(400 * Math.pow(2, attempt));
    }
  }
  throw lastErr || new Error('فشل الجلب');
}

// السنوات الماضية لا تتغيّر فتُحفظ يومًا، والسنة الجارية نصف ساعة
const lmeYears = new Map();
async function lmeYear(y) {
  const nowY = new Date().getUTCFullYear();
  const hit = lmeYears.get(y);
  const ttl = y === nowY ? 30 * 60e3 : 24 * 3600e3;
  if (hit && Date.now() - hit.at < ttl) return hit.rows;
  const rows = parseWestmetall(await fetchText(lmeYearUrl(y)));
  lmeYears.set(y, { at: Date.now(), rows });
  return rows;
}

async function getLme(tf) {
  const key = `c:LME:${tf}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const years = lmeYearsFor(tf);
  const lists = [];
  for (let i = 0; i < years.length; i += 4) {
    lists.push(...(await Promise.all(years.slice(i, i + 4).map(lmeYear))));
  }
  const data = lmeSeries(mergeRows(lists), tf);
  cache.set(key, data, 10 * 60e3);
  return data;
}

/** سهم مصري بفريم داخل اليوم: الشموع من مصدرها، والوصف (الاسم والعملة وتغيّر اليوم) من اليومي */
async function egxIntraday(symbol, tf) {
  const tv = await fetchTvBars(symbol, tf);
  let daily = {};
  try {
    daily = (await getSeries(symbol, '1d')).meta;
  } catch {
    /* بلا وصف يومي: يكفي ما يعطيه المصدر */
  }
  return intradayData(symbol, tf, tv, daily);
}

/* أحداث رأس المال التي فاتت المزوّد الأساسي (tools/corpactions.mjs). يُقرأ الملف من جديد حين يتغيّر، وتسقط معه
 * السلاسل المخزّنة لأنها بُنيت على الأحداث السابقة */
const CORP_FILE = path.join(ROOT, 'data', 'corpactions.json');
let corp = { mtime: -1, items: {} };
function corpEvents(symbol) {
  try {
    const { mtimeMs } = fs.statSync(CORP_FILE);
    if (mtimeMs !== corp.mtime) {
      cache.clear();
      corp = { mtime: mtimeMs, items: JSON.parse(fs.readFileSync(CORP_FILE, 'utf8')).items || {} };
    }
  } catch {
    /* لا ملف: السلسلة كما يعطيها المزوّد */
  }
  return corp.items[String(symbol).toUpperCase()];
}

/** @param {{ uncorrected?: boolean }} opts السلسلة قبل تطبيق الأحداث المحفوظة — لأداة كشف الأحداث وحدها */
async function getSeries(symbol, tf, { uncorrected = false } = {}) {
  if (isLme(symbol)) return getLme(tf);
  if (String(symbol).toUpperCase() === MARKET_INDEX) {
    const d = marketIndexSeries();
    if (!d) throw new Error('المؤشر قيد البناء من أسهم السوق — أعد المحاولة بعد دقيقة');
    return d;
  }

  const conf = TF[tf] || TF['1d'];
  const events = isEgx(symbol) && !uncorrected ? corpEvents(symbol) : null;
  const key = `c:${symbol}:${tf}${uncorrected ? ':u' : ''}`;
  const hit = cache.get(key);
  if (hit) return hit;

  /* المزوّد الأساسي لا يعطي الأسهم المصرية إلا شمعة لكل جلسة حتى في فريم
   * الساعة، فتُجلب فريمات داخل اليوم من مصدرها الحقيقي. إن تعذّر بقي
   * المزوّد الأساسي احتياطًا، ومعه تنبيه الدقّة المعتاد. */
  if (isEgx(symbol) && TV_RES[tf]) {
    try {
      const data = await egxIntraday(symbol, tf);
      cache.set(key, data, conf.ttl);
      return data;
    } catch (err) {
      console.log(`  شموع داخل اليوم تعذّرت لـ ${symbol} ${tf}: ${err.message}`);
    }
  }

  let data;
  try {
    data = normalizeChart(await fetchJson(chartUrl(symbol, tf)), tf);
    if (!data.bars.length) throw new Error('سلسلة فارغة من المزوّد الأساسي');
  } catch (err) {
    /* سهم مصري لا يعطيه المزوّد الأساسي سلسلة يومية (حديث القيد مثلًا):
     * تُجلب الشموع اليومية من مصدر داخل اليوم بدقّته اليومية. */
    if (!(isEgx(symbol) && TV_DAILY_RES[tf])) throw err;
    const out = dailyData(symbol, tf, await fetchTvDaily(symbol, tf));
    cache.set(key, out, conf.ttl);
    return out;
  }

  if (events && tf === '1d') await correctSeries(data, tf, events);

  /* المزوّد الأساسي يتأخّر يومًا على البورصة المصرية، فتُلحق جلسة اليوم
   * من لقطة مكمّلة. تُجلب مرة واحدة للسوق كلّه وتُخزَّن، فمسح مئة سهم
   * لا يُطلقها مئة مرة. وفشلها لا يُسقط الطلب: السلسلة تبقى كما جاءت. */
  if (tf === '1d' && isEgx(symbol)) {
    try {
      const snap = await egxSnapshot();
      const appended = appendTodayBar(data.bars, snap.get(bareSymbol(symbol)), { tf });
      if (appended) {
        /* الوصف المرافق حُسب قبل الإلحاق، فيُعاد بناؤه على الشمعة
         * الجديدة — وإلا بقيت نسبة التغيّر تخصّ جلسة أمس. */
        const n = data.bars.length;
        const prev = data.bars[n - 2];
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
      let daily = cache.get(dKey);
      if (!daily) cache.set(dKey, (daily = (await fetchTvDaily(symbol, '1d')).bars), TF['1d'].ttl);
      data.meta.volumeFixed = repairVolumes(data.bars, daily);
    } catch (err) {
      console.log(`  تعذّر فحص أحجام ${symbol} ${tf}: ${err.message}`);
    }
  }

  if (events && tf !== '1d') await correctSeries(data, tf, events, () => getSeries(symbol, '1d'));

  /* شمعة اليوم للعقود قد تأتي بلا افتتاح ولا قاع: تُستكمل من شموع الساعة */
  if (data.meta.incompleteLive && !isEgx(symbol) && ['1d', '1wk', '1mo'].includes(tf)) {
    try {
      completeLiveBar(data.bars, (await getSeries(symbol, '1h')).bars, tf, data.meta.incompleteLive, data.meta.gmtoffset || 0);
    } catch (err) {
      console.log(`  تعذّر استكمال شمعة اليوم لـ ${symbol} ${tf}: ${err.message}`);
    }
  }

  // لا ندمج الشموع إلا إذا كان المصدر فعلًا بدقّة الساعة
  if (conf.aggregate && (medianGap(data.bars) || 0) <= 3600 * 1.5) {
    data.bars = aggregate(data.bars, conf.aggregate);
  }
  data.timeframe = tf;
  annotateResolution(data, tf);
  cache.set(key, data, conf.ttl);
  return data;
}

async function search(q) {
  const key = 's:' + q.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const out = normalizeSearch(await fetchJson(searchUrl(q)));
  cache.set(key, out, 10 * 60e3);
  return out;
}

/* ------------------------------------------------------------------ */
/* ملفات ثابتة                                                          */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('غير موجود');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(buf);
  });
}

function sendJson(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  try {
    if (p === '/api/chart') {
      const symbol = url.searchParams.get('symbol');
      const tf = url.searchParams.get('tf') || '1d';
      if (!symbol) return sendJson(res, 400, { error: 'الرمز مطلوب' });
      return sendJson(res, 200, await getSeries(symbol, tf, { uncorrected: url.searchParams.get('uncorrected') === '1' }));
    }

    if (p === '/api/multi') {
      const symbol = url.searchParams.get('symbol');
      const tfs = (url.searchParams.get('tfs') || '1d,1wk').split(',');
      if (!symbol) return sendJson(res, 400, { error: 'الرمز مطلوب' });
      const out = {};
      for (const tf of tfs) {
        try {
          out[tf] = await getSeries(symbol, tf.trim());
        } catch (e) {
          out[tf] = { error: String(e.message || e) };
        }
      }
      return sendJson(res, 200, out);
    }

    if (p === '/api/quotes') {
      const symbols = (url.searchParams.get('symbols') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40);
      const out = [];
      for (const s of symbols) {
        try {
          const d = await getSeries(s, '1d');
          out.push({
            symbol: s,
            name: d.meta.name,
            currency: d.meta.currency,
            price: d.meta.price,
            changePercent: d.meta.changePercent,
            spark: d.bars.slice(-40).map((b) => b.close),
          });
        } catch (e) {
          out.push({ symbol: s, error: String(e.message || e) });
        }
      }
      return sendJson(res, 200, out);
    }

    if (p === '/api/search') {
      const q = url.searchParams.get('q') || '';
      if (q.trim().length < 1) return sendJson(res, 200, []);
      return sendJson(res, 200, await search(q.trim()));
    }

    if (p === '/api/health') {
      return sendJson(res, 200, { ok: true, cache: cache.size, time: Date.now() });
    }

    return serveStatic(req, res, p);
  } catch (err) {
    return sendJson(res, 502, { error: String((err && err.message) || err) });
  }
});

/* ------------------------------------------------------------------ */
/* بدء التشغيل                                                          */
/* ------------------------------------------------------------------ */

/** عنوان الجهاز على الشبكة المحلية — لفتح التطبيق من الموبايل */
function localNetworkAddress() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return null;
}

function openBrowser(url) {
  const cmd =
    process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    // لا بد من معالج للخطأ: غياب أمر الفتح يُطلق حدثًا غير متزامن
    // يُسقط العملية كلها إن لم يُلتقط — والعنوان مطبوع على أي حال.
    child.on('error', () => {});
    child.unref();
  } catch {
    /* تعذّر فتح المتصفح */
  }
}

server.listen(argPort, () => {
  const lan = localNetworkAddress();
  const line = '─'.repeat(46);
  console.log(`\n${line}`);
  console.log('  بلبل فيو يعمل الآن');
  console.log(line);
  console.log(`  على هذا الجهاز:   http://localhost:${argPort}`);
  if (lan) {
    console.log(`  من الموبايل:      http://${lan}:${argPort}`);
    console.log('  (لا بد أن يكون الموبايل على نفس شبكة الواي فاي)');
  }
  console.log(`${line}`);
  console.log('  للإيقاف: اضغط Ctrl + C\n');

  if (process.argv.includes('--open')) openBrowser(`http://localhost:${argPort}`);
});
