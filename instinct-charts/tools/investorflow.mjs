#!/usr/bin/env node
/*
 * يجمع «تدفّق الأموال» (صافي شراء/بيع المصريين والعرب والأجانب، أفراد ومؤسسات) من مقالات
 * الجلسة في جريدة حابي إلى www/data/investorflow.json.
 *
 *   node tools/investorflow.mjs [--pages 1]
 *
 * --pages: عدد صفحات خلاصة وسم «البورصة المصرية» (كل صفحة ≈ 3–4 أيام). 1 يكفي يوميًا؛
 * 8 تقريبًا لملء آخر شهر أول مرة. المقالات المقروءة قبل كده لا تُجلب ثانية.
 * الملف لا يُكتب فارغًا فوق جلسات معروفة.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFlowArticle } from '../www/js/investorflow.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'www', 'data', 'investorflow.json');
const FEED = 'https://hapijournal.com/tag/%D8%A7%D9%84%D8%A8%D9%88%D8%B1%D8%B5%D8%A9-%D8%A7%D9%84%D9%85%D8%B5%D8%B1%D9%8A%D8%A9/feed/';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const PAGES = +opt('pages', 1);
const KEEP_DAYS = 60;
const HEADERS = { 'user-agent': 'Mozilla/5.0', accept: 'text/html,application/rss+xml' };

const unesc = (s) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#8211;/g, '–')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');

async function get(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.text();
      if (r.status === 404) return null;
    } catch { /* إعادة */ }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw new Error('تعذّر: ' + url);
}

// مقالات الجلسة: عناوينها عن المؤشرات أو السيولة
const SESSION_TITLE = /البورصة|مؤشر|EGX|الثلاثيني|السبعيني/;

const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { sessions: [] };
const known = new Set((old.sessions || []).map((s) => s.url));

const items = [];
for (let p = 1; p <= PAGES; p++) {
  const xml = await get(p === 1 ? FEED : `${FEED}?paged=${p}`);
  if (!xml) break;
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const title = unesc((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
    const link = unesc((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim();
    const pub = (it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
    if (title && link && pub && SESSION_TITLE.test(title)) items.push({ title, link, published: new Date(pub).toISOString() });
  }
}
const fresh = items.filter((x) => !known.has(x.link));
console.log(`خلاصة حابي: ${items.length} مقال جلسة، ${fresh.length} جديد`);

const found = [];
for (const it of fresh) {
  try {
    const html = await get(it.link);
    if (!html) continue;
    const paras = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => unesc(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()).filter(Boolean);
    const s = parseFlowArticle({ title: it.title, text: paras.join('\n'), published: it.published });
    if (!s) continue;
    found.push({ ...s, title: it.title, url: it.link, source: 'حابي' });
    const f = s.flows;
    console.log(`  ${s.date} ${s.time} ${s.kind}: مصريين ${f.eg?.total?.toFixed(2)} · عرب ${f.ar?.total?.toFixed(2)} · أجانب ${f.fr?.total?.toFixed(2)}${['eg', 'ar', 'fr'].some((k) => !f[k]?.ok) ? ' (تفصيل ناقص)' : ''}`);
  } catch (e) {
    console.log(`  تعذّر ${it.title}: ${e.message}`);
  }
}

// دمج: جلسة واحدة لكل (تاريخ، نوع) — الأحدث نشرًا يغلب
const byKey = new Map();
for (const s of [...(old.sessions || []), ...found]) {
  const k = s.date + ':' + s.kind;
  const prev = byKey.get(k);
  if (!prev || prev.time <= s.time) byKey.set(k, s);
}
const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
const intradayCut = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
const sessions = [...byKey.values()]
  .filter((s) => s.date >= cutoff && (s.kind === 'close' || s.date >= intradayCut))
  .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));

if (!sessions.length) {
  console.log('لا جلسات — لن يُكتب الملف');
  process.exit(old.sessions?.length ? 0 : 1);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), source: 'جريدة حابي — بيانات البورصة المصرية', sessions }, null, 1) + '\n');
const last = sessions[0];
console.log(`✓ ${sessions.length} جلسة · الأحدث ${last.date} ${last.time} (${last.kind}) → ${path.relative(process.cwd(), OUT)}`);
