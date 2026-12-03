/*
 * رسوم تقرير السهم — SVG خالص
 *
 * لماذا لا لقطة شاشة من البرنامج؟ لأن لقطة الشاشة تحمل كل ما على الشارت
 * من تسميات وأسهم وأحداث بنية، وهي مفيدة تفاعليًا ومزدحمة مطبوعة. والمتجّه
 * يبقى حادًّا عند أي تكبير، ويُرسم عليه ما يخدم القرار فقط: الاتجاه
 * والمتوسطات ومناطق الدخول والوقف والأهداف وملف الأحجام.
 *
 * الشمعة تُرسم من إغلاق الأمس إلى إغلاق اليوم حين يكون افتتاح السلسلة
 * مصطنعًا (يساوي إغلاق الأمس تقريبًا دائمًا في البورصة المصرية)، فلا
 * يُرسم جسمٌ من رقم لا وجود له.
 */

const FONT = "'IBM Plex Sans Arabic', 'Segoe UI', sans-serif";
const C = {
  up: '#0f9d58',
  down: '#d93025',
  text: '#1f2937',
  muted: '#6b7280',
  grid: '#e5e7eb',
  accent: '#2563eb',
  gold: '#b7791f',
  e20: '#16a34a',
  e50: '#f59e0b',
  e200: '#dc2626',
};

let uid = 0;

export const fmtP = (v) => {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  return v.toFixed(a < 1 ? 3 : a < 1000 ? 2 : 1);
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** يوزّع تسميات رأسيًا بلا تراكب: الأعلى أولوية يثبت، والباقي يُزاح */
function spread(labels, minGap, top, bottom) {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) sorted[i].y = sorted[i - 1].y + minGap;
  }
  // إن تجاوزنا القاع نرجع للخلف
  for (let i = sorted.length - 1; i >= 0; i--) {
    const lim = i === sorted.length - 1 ? bottom : sorted[i + 1].y - minGap;
    if (sorted[i].y > lim) sorted[i].y = lim;
  }
  for (const l of sorted) l.y = Math.max(top, l.y);
  return sorted;
}

/**
 * الشارت اليومي أو الأسبوعي.
 * @param zones  [{ low, high, fill, stroke, label, color }]
 * @param lines  [{ price, color, dash, label, width }]
 */
export function candleChart({
  bars,
  ema = {},
  trend = null,
  zones = [],
  lines = [],
  profile = null,
  volume = true,
  synthOpen = true,
  width = 1000,
  height = 560,
  title = '',
  view = 150,
  live = null,
  extraRight = 0.09,
}) {
  const W = width;
  const H = height;
  const ml = 8;
  const mr = 66;
  const mt = 26;
  const mb = 24;
  const volH = volume ? Math.round(H * 0.15) : 0;
  const gap = volume ? 8 : 0;
  const pTop = mt;
  const pBot = H - mb - volH - gap;
  const vTop = pBot + gap;
  const vBot = H - mb;

  const n = Math.min(view, bars.length);
  const off = bars.length - n;
  const vis = bars.slice(off);
  const extra = Math.round(n * extraRight);
  const plotW = W - ml - mr;
  const step = plotW / (n + extra);
  const x = (i) => ml + (i + 0.5) * step;

  /* مدى السعر: الشموع + المتوسطات الظاهرة + مستويات الخطة القريبة */
  let lo = Math.min(...vis.map((b) => b.low));
  let hi = Math.max(...vis.map((b) => b.high));
  const lastC = bars[bars.length - 1].close;
  const near = (p) => p != null && p > lastC * 0.82 && p < lastC * 1.22;
  for (const l of lines) if (near(l.price)) { lo = Math.min(lo, l.price); hi = Math.max(hi, l.price); }
  for (const z of zones) if (z.include !== false && near(z.low) && near(z.high)) { lo = Math.min(lo, z.low); hi = Math.max(hi, z.high); }
  const padY = (hi - lo) * 0.05 || hi * 0.02;
  lo -= padY;
  hi += padY;
  const y = (p) => pTop + ((hi - p) / (hi - lo)) * (pBot - pTop);
  const inPanel = (yy) => yy >= pTop - 1 && yy <= pBot + 1;

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" font-family="${FONT}">`);
  const cid = `cp${++uid}`; // معرّف فريد: عدة رسوم في صفحة واحدة
  out.push(`<defs><clipPath id="${cid}"><rect x="${ml}" y="${pTop}" width="${plotW}" height="${pBot - pTop}"/></clipPath></defs>`);
  const clip = `clip-path="url(#${cid})"`;
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`);

  /* شبكة أفقية ومحور السعر */
  const ts = niceStep((hi - lo) / 8);
  for (let v = Math.ceil(lo / ts) * ts; v <= hi; v += ts) {
    const yy = y(v);
    out.push(`<line x1="${ml}" x2="${W - mr}" y1="${yy}" y2="${yy}" stroke="${C.grid}" stroke-width="1"/>`);
    out.push(`<text x="${W - mr + 5}" y="${yy + 3.5}" font-size="10.5" fill="${C.muted}" direction="ltr">${fmtP(v)}</text>`);
  }

  /* شبكة رأسية: بداية كل شهر */
  let lastMonth = -1;
  vis.forEach((b, i) => {
    const d = new Date(b.time * 1000);
    const mo = d.getUTCMonth();
    if (mo !== lastMonth) {
      if (lastMonth !== -1 || i > 0) {
        out.push(`<line x1="${x(i)}" x2="${x(i)}" y1="${pTop}" y2="${vBot}" stroke="${C.grid}" stroke-width="1" stroke-dasharray="2 3"/>`);
        out.push(`<text x="${x(i) + 3}" y="${H - 8}" font-size="10" fill="${C.muted}" direction="rtl">${MONTHS[mo]}${mo === 0 ? ' ' + d.getUTCFullYear() : ''}</text>`);
      }
      lastMonth = mo;
    }
  });

  /* المناطق */
  const zoneLabels = [];
  for (const z of zones) {
    const y1 = y(z.high);
    const y2 = y(z.low);
    if (y2 < pTop || y1 > pBot) continue;
    const top = Math.max(pTop, Math.min(y1, y2));
    const h = Math.max(1.5, Math.min(pBot, Math.max(y1, y2)) - top);
    out.push(`<rect x="${ml}" y="${top}" width="${plotW}" height="${h}" fill="${z.fill}" ${z.stroke ? `stroke="${z.stroke}" stroke-width="1"` : ''}/>`);
    if (z.label) zoneLabels.push({ y: top + 11, text: z.label, color: z.color || C.text });
  }

  /* ملف الأحجام على اليمين */
  if (profile && profile.rows) {
    const maxW = plotW * 0.15;
    for (const r of profile.rows) {
      const y1 = y(r.high);
      const y2 = y(r.low);
      if (y2 < pTop || y1 > pBot) continue;
      const w = Math.max(0.5, r.ratio * maxW);
      const fill = r.isPoc ? 'rgba(245,158,11,.55)' : r.inValueArea ? 'rgba(71,85,105,.26)' : 'rgba(148,163,184,.2)';
      out.push(`<rect x="${W - mr - w}" y="${Math.min(y1, y2)}" width="${w}" height="${Math.max(0.8, Math.abs(y2 - y1) - 0.4)}" fill="${fill}"/>`);
    }
    if (inPanel(y(profile.poc))) {
      out.push(`<line x1="${ml}" x2="${W - mr}" y1="${y(profile.poc)}" y2="${y(profile.poc)}" stroke="${C.gold}" stroke-width="1" stroke-dasharray="1 3" opacity=".8"/>`);
    }
  }

  /* قناة الترند */
  if (trend && trend.ok) {
    const rgb = trend.direction === 'up' ? '15,157,88' : trend.direction === 'down' ? '217,48,37' : '107,114,128';
    const pts = [];
    for (let i = 0; i < n + extra; i++) {
      const gi = off + i;
      if (gi < trend.startIndex) continue;
      const mid = trend.value(gi);
      pts.push({ x: x(i), m: y(mid), u: y(mid * Math.exp(2 * trend.sd)), l: y(mid * Math.exp(-2 * trend.sd)), fut: i >= n });
    }
    if (pts.length > 1) {
      const poly = pts.map((p) => `${p.x},${p.u}`).join(' ') + ' ' + [...pts].reverse().map((p) => `${p.x},${p.l}`).join(' ');
      out.push(`<g ${clip}><polygon points="${poly}" fill="rgba(${rgb},.07)"/>`);
      for (const k of ['u', 'l']) {
        out.push(`<polyline points="${pts.map((p) => `${p.x},${p[k]}`).join(' ')}" fill="none" stroke="rgba(${rgb},.4)" stroke-width="1" stroke-dasharray="5 4"/>`);
      }
      const solid = pts.filter((p) => !p.fut);
      const fut = pts.filter((p) => p.fut);
      out.push(`<polyline points="${solid.map((p) => `${p.x},${p.m}`).join(' ')}" fill="none" stroke="rgb(${rgb})" stroke-width="2"/>`);
      if (fut.length && solid.length) {
        out.push(`<polyline points="${[solid[solid.length - 1], ...fut].map((p) => `${p.x},${p.m}`).join(' ')}" fill="none" stroke="rgb(${rgb})" stroke-width="1.6" stroke-dasharray="4 4"/>`);
      }
      out.push('</g>');
    }
  }

  /* المتوسطات */
  const emaCols = { 20: C.e20, 50: C.e50, 200: C.e200 };
  for (const k of [200, 50, 20]) {
    const s = ema[k];
    if (!s) continue;
    const pts = [];
    for (let i = 0; i < n; i++) if (s[off + i] != null) pts.push(`${x(i)},${y(s[off + i])}`);
    if (pts.length > 1) out.push(`<g ${clip}><polyline points="${pts.join(' ')}" fill="none" stroke="${emaCols[k]}" stroke-width="${k === 200 ? 1.6 : 1.2}" opacity=".9"/></g>`);
  }

  /* الشموع */
  out.push(`<g ${clip}>`);
  vis.forEach((b, i) => {
    const gi = off + i;
    const prevC = gi > 0 ? bars[gi - 1].close : b.close;
    const ref = synthOpen ? prevC : b.open;
    const up = b.close >= ref;
    const col = up ? C.up : C.down;
    const cx = x(i);
    const bw = Math.max(1.4, step * 0.62);
    const yT = y(Math.max(ref, b.close));
    const yB = y(Math.min(ref, b.close));
    out.push(`<line x1="${cx}" x2="${cx}" y1="${y(b.high)}" y2="${y(b.low)}" stroke="${col}" stroke-width="1"/>`);
    out.push(`<rect x="${cx - bw / 2}" y="${yT}" width="${bw}" height="${Math.max(1, yB - yT)}" fill="${col}"/>`);
  });
  out.push('</g>');

  /* خطوط الخطة (وقف وأهداف) */
  const lineLabels = [];
  for (const l of lines) {
    if (l.price == null) continue;
    const yy = y(l.price);
    if (!inPanel(yy)) continue;
    out.push(`<line x1="${ml}" x2="${W - mr}" y1="${yy}" y2="${yy}" stroke="${l.color}" stroke-width="${l.width || 1.3}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ''}/>`);
    if (l.label) lineLabels.push({ y: yy - 4, text: l.label, color: l.color });
  }

  /* السعر الحالي (آخر إغلاق) وسعر الجلسة المفتوحة */
  const yLast = y(lastC);
  out.push(`<line x1="${ml}" x2="${W - mr}" y1="${yLast}" y2="${yLast}" stroke="#374151" stroke-width="1" stroke-dasharray="3 3"/>`);
  out.push(`<rect x="${W - mr + 1}" y="${yLast - 8}" width="${mr - 2}" height="16" rx="2" fill="#374151"/>`);
  out.push(`<text x="${W - mr + 5}" y="${yLast + 4}" font-size="10.5" fill="#fff" font-weight="600" direction="ltr">${fmtP(lastC)}</text>`);
  if (live && inPanel(y(live.close))) {
    const yl = y(live.close);
    out.push(`<line x1="${ml}" x2="${W - mr}" y1="${yl}" y2="${yl}" stroke="${C.accent}" stroke-width="1" stroke-dasharray="1 3"/>`);
    out.push(`<rect x="${W - mr + 1}" y="${yl - 8}" width="${mr - 2}" height="16" rx="2" fill="${C.accent}"/>`);
    out.push(`<text x="${W - mr + 5}" y="${yl + 4}" font-size="10.5" fill="#fff" font-weight="600" direction="ltr">${fmtP(live.close)}</text>`);
  }

  /* تسميات المناطق (يسار) وخطوط الخطة (يمين) — موزّعة بلا تراكب */
  for (const l of spread(zoneLabels, 13, pTop + 10, pBot - 4)) {
    out.push(`<text x="${ml + 8}" y="${l.y}" font-size="10.5" font-weight="600" fill="${l.color}" direction="rtl" text-anchor="end" paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round">${esc(l.text)}</text>`);
  }
  for (const l of spread(lineLabels, 13, pTop + 10, pBot - 4)) {
    out.push(`<text x="${W - mr - 8 - plotW * 0.15}" y="${l.y}" font-size="10.5" font-weight="600" fill="${l.color}" direction="rtl" text-anchor="end" paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round">${esc(l.text)}</text>`);
  }

  /* الأحجام */
  if (volume) {
    const vmax = Math.max(...vis.map((b) => b.volume || 0), 1);
    out.push(`<line x1="${ml}" x2="${W - mr}" y1="${vBot}" y2="${vBot}" stroke="${C.grid}"/>`);
    out.push(`<text x="${ml + 6}" y="${vTop + 10}" font-size="10" fill="${C.muted}" direction="rtl">الأحجام</text>`);
    vis.forEach((b, i) => {
      const gi = off + i;
      const prevC = gi > 0 ? bars[gi - 1].close : b.close;
      const h = ((b.volume || 0) / vmax) * (vBot - vTop - 2);
      const bw = Math.max(1.2, step * 0.7);
      out.push(`<rect x="${x(i) - bw / 2}" y="${vBot - h}" width="${bw}" height="${h}" fill="${b.close >= prevC ? C.up : C.down}" opacity=".45"/>`);
    });
    // متوسط عشرين جلسة
    const vpts = [];
    for (let i = 0; i < n; i++) {
      const gi = off + i;
      if (gi < 19) continue;
      let s = 0;
      for (let k = gi - 19; k <= gi; k++) s += bars[k].volume || 0;
      vpts.push(`${x(i)},${vBot - (s / 20 / vmax) * (vBot - vTop - 2)}`);
    }
    if (vpts.length > 1) out.push(`<polyline points="${vpts.join(' ')}" fill="none" stroke="${C.gold}" stroke-width="1.2"/>`);
  }

  /* العنوان وأسطورة المتوسطات */
  if (title) out.push(`<text x="${W - mr - 2}" y="15" font-size="12.5" font-weight="700" fill="${C.text}" direction="rtl" text-anchor="start">${esc(title)}</text>`);
  let lx = ml + 6;
  for (const [k, col] of [[20, C.e20], [50, C.e50], [200, C.e200]]) {
    if (!ema[k]) continue;
    out.push(`<line x1="${lx}" x2="${lx + 14}" y1="14" y2="14" stroke="${col}" stroke-width="2"/>`);
    out.push(`<text x="${lx + 18}" y="17.5" font-size="10.5" fill="${C.muted}" direction="ltr">EMA ${k}</text>`);
    lx += 68;
  }
  out.push('</svg>');
  return out.join('');
}

/** مؤشر القوة النسبية */
export function rsiChart({ rsi, bars, view = 150, width = 1000, height = 110 }) {
  const W = width;
  const H = height;
  const ml = 8;
  const mr = 66;
  const mt = 18;
  const mb = 8;
  const n = Math.min(view, rsi.length);
  const off = rsi.length - n;
  const extra = Math.round(n * 0.09);
  const step = (W - ml - mr) / (n + extra);
  const x = (i) => ml + (i + 0.5) * step;
  const y = (v) => mt + ((100 - v) / 100) * (H - mt - mb);
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" font-family="${FONT}">`);
  o.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
  o.push(`<rect x="${ml}" y="${y(70)}" width="${W - ml - mr}" height="${y(30) - y(70)}" fill="rgba(124,58,237,.06)"/>`);
  for (const v of [30, 50, 70]) {
    o.push(`<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 50 ? C.grid : '#c4b5fd'}" stroke-width="1" ${v === 50 ? '' : 'stroke-dasharray="3 3"'}/>`);
    o.push(`<text x="${W - mr + 5}" y="${y(v) + 3.5}" font-size="10" fill="${C.muted}" direction="ltr">${v}</text>`);
  }
  const pts = [];
  for (let i = 0; i < n; i++) if (rsi[off + i] != null) pts.push(`${x(i)},${y(rsi[off + i])}`);
  o.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#7c3aed" stroke-width="1.6"/>`);
  const lastV = rsi[rsi.length - 1];
  if (lastV != null) {
    o.push(`<rect x="${W - mr + 1}" y="${y(lastV) - 8}" width="${mr - 2}" height="16" rx="2" fill="#7c3aed"/>`);
    o.push(`<text x="${W - mr + 5}" y="${y(lastV) + 4}" font-size="10.5" fill="#fff" font-weight="600" direction="ltr">${lastV.toFixed(1)}</text>`);
  }
  o.push(`<text x="${W - mr - 2}" y="13" font-size="11" font-weight="700" fill="${C.text}" direction="rtl" text-anchor="start">مؤشر القوة النسبية RSI 14</text>`);
  o.push('</svg>');
  return o.join('');
}

/** السعر مقابل خطّ التراكم والتوزيع: التباعد بينهما هو المقصود */
export function adChart({ bars, ad, view = 120, width = 1000, height = 150 }) {
  const W = width;
  const H = height;
  const ml = 8;
  const mr = 8;
  const mt = 26;
  const mb = 10;
  const n = Math.min(view, bars.length);
  const off = bars.length - n;
  const norm = (arr) => {
    const s = arr.slice(off);
    const mn = Math.min(...s);
    const mx = Math.max(...s);
    return s.map((v) => (mx > mn ? (v - mn) / (mx - mn) : 0.5));
  };
  const p = norm(bars.map((b) => b.close));
  const a = norm(ad);
  const step = (W - ml - mr) / (n - 1);
  const x = (i) => ml + i * step;
  const y = (v) => mt + (1 - v) * (H - mt - mb);
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" font-family="${FONT}">`);
  o.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
  for (const v of [0.25, 0.5, 0.75]) o.push(`<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" stroke="${C.grid}"/>`);
  o.push(`<polyline points="${p.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" fill="none" stroke="#111827" stroke-width="1.8"/>`);
  o.push(`<polyline points="${a.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" fill="none" stroke="${C.accent}" stroke-width="1.8"/>`);
  // وسيلة الإيضاح من اليمين إلى اليسار بلا تداخل
  o.push(`<line x1="${W - 34}" x2="${W - 14}" y1="14" y2="14" stroke="#111827" stroke-width="2"/><text x="${W - 40}" y="17.5" font-size="11" fill="${C.text}" direction="rtl" text-anchor="start">السعر</text>`);
  o.push(`<line x1="${W - 150}" x2="${W - 130}" y1="14" y2="14" stroke="${C.accent}" stroke-width="2"/><text x="${W - 156}" y="17.5" font-size="11" fill="${C.text}" direction="rtl" text-anchor="start">خطّ التراكم والتوزيع</text>`);
  o.push('</svg>');
  return o.join('');
}
