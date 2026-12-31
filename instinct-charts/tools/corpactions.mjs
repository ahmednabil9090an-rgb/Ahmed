#!/usr/bin/env node
/*
 * يكشف أحداث رأس المال التي لم يعدّلها المزوّد الأساسي (أو عدّلها الكاشف بنسبة خاطئة) ويكتبها في
 * www/data/corpactions.json. الطريقة وحدودها في www/js/corpactions.js.
 *
 *   node tools/corpactions.mjs [--port 8099] [--symbols ARAB,ADIB]
 *
 * سهم تعذّر أحد مصدريه يبقى على ما في الملف. يشغّله build-standalone.mjs قبل كل لقطة.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMissedEvents } from '../www/js/corpactions.js';
import { fetchTvDaily } from '../www/js/tvchart.js';
import { MARKETS } from '../www/js/symbols.js';

const OUT = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'www', 'data', 'corpactions.json');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PORT = opt('port', '8099');
const only = opt('symbols')?.split(',').map((s) => s.toUpperCase().replace(/(\.CA)?$/, '.CA'));
const symbols = [...new Set(MARKETS.flatMap((m) => m.items.map((i) => i.symbol)))].filter((s) => /\.CA$/.test(s) && (!only || only.includes(s)));

const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const items = { ...old.items };
const failed = [];
const queue = [...symbols];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const s = queue.shift();
      try {
        const res = await fetch(`http://localhost:${PORT}/api/chart?symbol=${s}&tf=1d&uncorrected=1`, { signal: AbortSignal.timeout(30000) });
        const d = await res.json();
        if (!d.bars?.length) throw new Error(d.error || 'سلسلة فارغة');
        if (d.meta.dailyFrom) { delete items[s]; continue; } // سلسلته من المصدر الثاني أصلًا
        const ref = await fetchTvDaily(s, '1d');
        const found = findMissedEvents(d.bars, ref.bars, (d.meta.adjustments || []).map((a) => a.date));
        if (found.length) items[s] = found;
        else delete items[s];
      } catch (e) {
        failed.push(`${s} (${e.message})`);
      }
    }
  })
);

const sorted = Object.fromEntries(Object.keys(items).sort().map((s) => [s, items[s]]));
const count = Object.values(sorted).reduce((n, l) => n + l.length, 0);
// لا يُكتب الملف بلا تغيير: كتابته تُسقط السلاسل المخزّنة في الخادم
if (JSON.stringify(sorted) !== JSON.stringify(old.items || {})) {
  fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), items: sorted }, null, 1) + '\n');
  for (const s of new Set([...Object.keys(sorted), ...Object.keys(old.items || {})]))
    if (JSON.stringify(sorted[s]) !== JSON.stringify(old.items?.[s])) console.log(`  ${s}: ${(sorted[s] || []).map((e) => `${e.date} ×${e.factor}`).join(' · ') || 'أُزيل'}`);
}
console.log(`✓ أحداث رأس المال: ${count} في ${Object.keys(sorted).length} سهمًا من ${symbols.length}${failed.length ? ` · تعذّر ${failed.length}: ${failed.join('، ')}` : ''}`);
process.exit(0);
