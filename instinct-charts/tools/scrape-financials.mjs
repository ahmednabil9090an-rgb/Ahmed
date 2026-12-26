#!/usr/bin/env node
/*
 * يجمع القوائم المالية الخام لكل أسهم البورصة المصرية في البرنامج ويخزّنها.
 *
 *   node tools/scrape-financials.mjs            # ما انتهت صلاحيته فقط
 *   node tools/scrape-financials.mjs --force    # الكل من جديد
 *   node tools/scrape-financials.mjs COMI.CA    # رموز بعينها
 *
 * المخزَّن في tools/.cache/financials/<الرمز>.json ويُتجاهَل في git.
 * صلاحية الناجح سبعة أيام (القوائم تتغيّر ربعيًا)، والفاشل يومان.
 * ثم يبني tools/build-fundamentals.mjs منها ملف التطبيق.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchFinancialsMany } from './report-financials.mjs';
import { MARKETS, MARKET_INDEX, isChartOnly } from '../www/js/symbols.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CACHE_DIR = path.join(HERE, '.cache', 'financials');
const DAY = 86400e3;

export function cachePath(symbol) {
  return path.join(CACHE_DIR, symbol.replace(/[^A-Za-z0-9]/g, '_') + '.json');
}

export function readCache(symbol) {
  try {
    return JSON.parse(fs.readFileSync(cachePath(symbol), 'utf8'));
  } catch {
    return null;
  }
}

function fresh(rec) {
  if (!rec) return false;
  const age = Date.now() - new Date(rec.fetchedAt || rec.at || 0).getTime();
  return age < (rec.ok ? 7 : 2) * DAY;
}

async function loadPlaywright() {
  for (const spec of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright/index.js'].filter(Boolean)) {
    try {
      const mod = await import(spec.startsWith('/') ? pathToFileURL(spec).href : spec);
      return mod.chromium ?? mod.default?.chromium;
    } catch { /* التالي */ }
  }
  throw new Error('Playwright غير متاح');
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const named = args.filter((a) => !a.startsWith('--'));
  const all = MARKETS.flatMap((m) => m.items.map((i) => i.symbol)).filter((s) => /\.CA$/i.test(s) && s !== MARKET_INDEX && !isChartOnly(s));
  const targets = (named.length ? named : all).filter((s) => force || !fresh(readCache(s)));

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`أسهم: ${all.length} | تحتاج قراءة: ${targets.length}`);
  if (!targets.length) return;

  const chromium = await loadPlaywright();
  let ok = 0;
  let bad = 0;
  const t0 = Date.now();
  await fetchFinancialsMany(targets, chromium, {
    concurrency: 4,
    onDone: (sym, rec, i, n) => {
      const out = rec.ok ? rec : { ...rec, at: new Date().toISOString() };
      fs.writeFileSync(cachePath(sym), JSON.stringify(out));
      rec.ok ? ok++ : bad++;
      if (i % 10 === 0 || !rec.ok) {
        console.log(`${String(i).padStart(3)}/${n} ${sym.padEnd(9)} ${rec.ok ? 'ok' : 'فشل: ' + rec.reason} · ${((Date.now() - t0) / 60e3).toFixed(1)} د`);
      }
    },
  });
  console.log(`انتهى: نجح ${ok} · فشل ${bad} · ${((Date.now() - t0) / 60e3).toFixed(1)} دقيقة`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('✗', e.message); process.exit(1); });
}
