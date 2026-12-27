#!/usr/bin/env node
/*
 * يجمع الكوبونات القادمة من أخبار الأسهم على «مباشر» إلى www/data/coupons.json، ومن الصفحات نفسها
 * إعلانات المساهمين وأسهم الخزينة (مين اشترى ومين باع) إلى www/data/insiders.json.
 *
 *   node tools/coupons.mjs [--port 8099] [--symbols ARCC,EGAL] [--all] [--concurrency 3]
 *
 * بلا --symbols: أسهم جدول الفرص القريبة اليوم (يحسبه من الخادم المحلي) + قائمة المتابعة
 * الافتراضية + ما في الملف من كوبونات لم تنتهِ بعد. --all: كل الأسهم المصرية (أبطأ).
 *
 * صفحة الأخبار تُبنى بجافاسكربت وواجهتها ترفض الطلب المباشر، فتُفتح في متصفح بلا واجهة
 * ويُلتقط ردّ واجهة الأخبار نفسه (العنوان والنص وتاريخ النشر). الفشل في سهم لا يوقف الباقي،
 * والملف لا يُكتب فارغًا فوق كوبونات معروفة.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { latestCoupon, cairoDate } from '../www/js/coupons.js';
import { parseInsiders, mergeInsiders } from '../www/js/insiders.js';
import { MARKETS, MARKET_INDEX, DEFAULT_WATCHLIST, recommendable } from '../www/js/symbols.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'www', 'data', 'coupons.json');
const OUT_INS = path.join(ROOT, 'www', 'data', 'insiders.json');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('port', '8099');
const CONC = +opt('concurrency', 3);

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  for (const p of ['playwright', '/opt/node-tools/node_modules/playwright']) {
    try { return req(p); } catch { /* التالي */ }
  }
  throw new Error('Playwright غير متاح');
}

const egx = (s) => /\.CA$/i.test(s) && s !== MARKET_INDEX;

async function tableSymbols() {
  const { scanAll, pickNearTrades } = await import('../www/js/scanner.js');
  const items = MARKETS.flatMap((m) => m.items).filter((i) => egx(i.symbol) && recommendable(i.symbol));
  const rows = await scanAll(items, async (s, tf) => (await fetch(`http://localhost:${PORT}/api/chart?symbol=${encodeURIComponent(s)}&tf=${tf}`)).json(), { tf: '1d' });
  const t = pickNearTrades(rows);
  return [...t.day, ...t.swing].map((x) => x.row.symbol);
}

const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { items: {} };
const today = cairoDate();
const stillRelevant = (c) => c?.lastDay && Date.parse(today) - Date.parse(c.lastDay) <= 10 * 864e5;

let symbols;
if (opt('symbols')) symbols = opt('symbols').split(',').map((s) => (s.includes('.') ? s : s + '.CA').toUpperCase());
else if (args.includes('--all')) symbols = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter(egx);
else {
  let table = [];
  try { table = await tableSymbols(); } catch (e) { console.log('تعذّر حساب الجدول:', e.message); }
  symbols = [...table, ...DEFAULT_WATCHLIST.filter(egx), ...Object.keys(old.items || {}).filter((s) => stillRelevant(old.items[s]))];
}
symbols = [...new Set(symbols)];
console.log(`فحص كوبونات ${symbols.length} سهم من أخبار مباشر: ${symbols.join(' ')}`);

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'ar-EG' });

async function newsFor(symbol) {
  const bare = symbol.replace(/\.CA$/i, '');
  const page = await ctx.newPage();
  try {
    const got = new Promise((resolve) => {
      page.on('response', async (r) => {
        if (!/\/api\/v1\/tadawuly\/news\/all\//.test(r.url())) return;
        try { resolve((await r.json())?.data?.content || []); } catch { /* ردّ غير مفهوم */ }
      });
      setTimeout(() => resolve(null), 40000);
    });
    await page.goto(`https://www.mubasher.info/markets/EGX/stocks/${bare}/news`, { waitUntil: 'domcontentloaded', timeout: 40000 }).catch(() => {});
    // الموقع صار يضمّن أول صفحة أخبار داخل الصفحة نفسها (ng-state) بدل طلب مستقل
    const embedded = await page.evaluate(() => {
      try {
        const st = JSON.parse(document.getElementById('ng-state')?.textContent || '{}');
        const hit = Object.values(st).map((v) => v?.b?.data?.content).find((c) => Array.isArray(c) && c.some((x) => x?.newsId && x?.publishDate));
        return hit || null;
      } catch { return null; }
    }).catch(() => null);
    const items = embedded || (await got);
    if (!items) throw new Error('لم يصل ردّ الأخبار');
    return items.filter((x) => !x.stockCodes || x.stockCodes.includes(bare));
  } finally {
    await page.close().catch(() => {});
  }
}

const found = {};
const insiders = fs.existsSync(OUT_INS) ? JSON.parse(fs.readFileSync(OUT_INS, 'utf8')).items || {} : {};
const nameOf = Object.fromEntries(MARKETS.flatMap((m) => m.items.map((i) => [i.symbol.toUpperCase(), i.ar])));
let ok = 0, failed = 0, declared = 0;
const queue = [...symbols];
await Promise.all(
  Array.from({ length: Math.min(CONC, queue.length) }, async () => {
    while (queue.length) {
      const s = queue.shift();
      try {
        const news = await newsFor(s);
        const c = latestCoupon(news);
        const ins = parseInsiders(news.map((x) => ({ id: x.newsId, date: x.publishDate, headline: x.headline || x.title })), s, nameOf[s]);
        const merged = mergeInsiders(insiders[s], ins, today);
        if (merged.length) insiders[s] = merged; else delete insiders[s];
        declared += ins.length;
        ok++;
        if (c && stillRelevant(c)) {
          found[s] = { ...c, source: 'مباشر' };
          console.log(`  ${s}: كوبون ${c.amount} — آخر يوم ${c.lastDay}${c.payFrom ? ' — الصرف ' + c.payFrom : ''}`);
        }
      } catch (e) {
        failed++;
        console.log(`  ${s}: تعذّر (${e.message})`);
      }
    }
  })
);
await browser.close();

// ما لم يُفحص اليوم أو تعذّر فحصه يبقى من الملف القديم ما دام لم ينتهِ
const items = {};
for (const [s, c] of Object.entries(old.items || {})) if (stillRelevant(c)) items[s] = c;
Object.assign(items, found);
// فشل الكل: لا يُجدَّد التاريخ فيبدو الملف مفحوصًا اليوم
const stamp = ok ? new Date().toISOString() : old.generatedAt || null;
fs.writeFileSync(OUT, JSON.stringify({ generatedAt: stamp, source: 'مباشر — إعلانات نهاية الحق', items }, null, 1) + '\n');
console.log(`✓ ${ok} سهمًا فُحص، ${failed} تعذّر · ${Object.keys(items).length} كوبون قادم/حديث → ${path.relative(process.cwd(), OUT)}`);
if (ok) {
  const sorted = Object.fromEntries(Object.keys(insiders).sort().map((s) => [s, insiders[s]]));
  fs.writeFileSync(OUT_INS, JSON.stringify({ generatedAt: stamp, source: 'مباشر — أخبار المساهمين وأسهم الخزينة', items: sorted }, null, 1) + '\n');
  console.log(`✓ ${declared} إعلان شراء أو بيع في أخبار اليوم · ${Object.keys(sorted).length} سهمًا → ${path.relative(process.cwd(), OUT_INS)}`);
}
