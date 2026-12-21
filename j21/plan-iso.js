/* ===========================================================
   منظور ثلاثي الأبعاد (إسقاط أيزومتري) لنفس بيانات المسقط.
   الكاميرا فوق الركن الجنوبي الغربي. الحوائط مقصوصة واطية،
   والأثاث مبني بأشكال مركّبة (ظهر الكنبة، لوح رأس السرير،
   سطح الترابيزة وقاعدتها، ظهر الكرسي، شاشة التلفزيون)
   عشان القطع تتعرف من شكلها مش من لونها بس.
   =========================================================== */

const ISO = {
  WX: 9.30,
  COS: Math.cos(Math.PI / 6),
  SIN: Math.sin(Math.PI / 6),
  WALL_T: 0.17
};

function iso(x, y, z, S) {
  const u = ISO.WX - x;
  return [(u - y) * ISO.COS * S, ((u + y) * ISO.SIN - z) * S];
}

/* ---------- ألوان ---------- */
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const r = f >= 0 ? v + (255 - v) * f : v * (1 + f);
    return Math.max(0, Math.min(255, Math.round(r)));
  });
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

const C = {
  wall:  '#E7E2D6',
  floor: '#FCFBF8',
  soft:  '#AFCCC6',   // قماش الكنب
  softD: '#95B9B2',
  mat:   '#DCEAE6',   // مرتبة
  pillow:'#F4F1E8',
  wood:  '#D7B48B',   // أسطح خشب
  woodD: '#B9915F',
  sto:   '#DED8C9',   // دواليب ووحدات
  stoD:  '#C9C1AD',
  app:   '#C4CFE8',   // أجهزة
  fix:   '#CBD7E6',   // أطقم صحية
  screen:'#2C3238',
  glz:   '#8FBDB8'
};

/* ---------- أي وش ملاصق لحائط ---------- */
function wallSide(x, y, w, h, axis) {
  let best = null, bd = 0.30;
  SHELL.walls.forEach(s => {
    const vert = Math.abs(s[0] - s[2]) < 1e-6;
    if (vert) {
      if (axis === 'y') return;
      const a = Math.min(s[1], s[3]), b = Math.max(s[1], s[3]);
      if (Math.min(b, y + h) - Math.max(a, y) < h * 0.35) return;
      const dw = Math.abs(s[0] - x), de = Math.abs(s[0] - (x + w));
      if (dw < bd) { bd = dw; best = 'w'; }
      if (de < bd) { bd = de; best = 'e'; }
    } else {
      if (axis === 'x') return;
      const a = Math.min(s[0], s[2]), b = Math.max(s[0], s[2]);
      if (Math.min(b, x + w) - Math.max(a, x) < w * 0.35) return;
      const dn = Math.abs(s[1] - y), ds = Math.abs(s[1] - (y + h));
      if (dn < bd) { bd = dn; best = 'n'; }
      if (ds < bd) { bd = ds; best = 's'; }
    }
  });
  return best;
}

/* شريحة على وش معيّن من الصندوق */
function slab(side, x, y, w, h, t) {
  if (side === 'w') return [x, y, t, h];
  if (side === 'e') return [x + w - t, y, t, h];
  if (side === 'n') return [x, y, w, t];
  return [x, y + h - t, w, t];
}
const opposite = s => ({ w:'e', e:'w', n:'s', s:'n' }[s]);

/* ---------- بناء قطعة أثاث كمجموعة صناديق ---------- */
function itemBoxes(it, list, cut) {
  const [t, x, y, w, h, L = ''] = it;
  const out = [];
  const B = (bx, by, bw, bh, z0, z1, col) =>
    out.push({ x:bx, y:by, w:bw, h:bh, z0, z1:Math.min(z1, cut), col });
  const long = w >= h ? 'x' : 'y';
  const big = Math.max(w, h);

  /* دواليب ووحدات طويلة */
  if (/دولاب|مكتبة|رفوف/.test(L)) {
    B(x, y, w, h, 0, /رفوف/.test(L) ? 1.15 : 2.05, C.sto);
    return out;
  }
  if (/ثلاجة/.test(L)) { B(x, y, w, h, 0, 1.80, C.app); return out; }

  /* تلفزيون: وحدة واطية + شاشة */
  if (/تلفزيون/.test(L)) {
    B(x, y, w, h, 0, 0.42, C.sto);
    const sd = wallSide(x, y, w, h) || (w < h ? 'w' : 'n');
    const s = slab(sd, x, y, w, h, 0.06);
    const inset = 0.20;
    if (sd === 'w' || sd === 'e') B(s[0], y + inset, s[2], h - 2 * inset, 0.62, 1.12, C.screen);
    else                          B(x + inset, s[1], w - 2 * inset, s[3], 0.62, 1.12, C.screen);
    return out;
  }

  /* كنب وفوتيهات */
  if (t === 'seat' && big >= 0.70) {
    const axis = long === 'x' ? 'y' : 'x';       // الظهر على الوش الطويل
    let back = wallSide(x, y, w, h, axis);
    if (!back) back = long === 'x' ? (y < 5 ? 'n' : 's') : (x < 1.7 ? 'w' : 'e');
    const bt = 0.17, at = 0.14;
    const bs = slab(back, x, y, w, h, bt);
    B(x, y, w, h, 0.08, 0.42, C.soft);                 // القاعدة
    B(bs[0], bs[1], bs[2], bs[3], 0, 0.80, C.softD);   // الظهر
    if (back === 'w' || back === 'e') {                // ذراعين
      B(x, y, w, at, 0, 0.62, C.softD);
      B(x, y + h - at, w, at, 0, 0.62, C.softD);
    } else {
      B(x, y, at, h, 0, 0.62, C.softD);
      B(x + w - at, y, at, h, 0, 0.62, C.softD);
    }
    return out;
  }

  /* كراسي: قاعدة + ظهر ناحية بعيد عن الترابيزة */
  if (t === 'seat') {
    let back = null, bd = 9;
    (list || []).forEach(o => {
      if (o[0] !== 'tab' && o[0] !== 'isl') return;
      const ox = o[1] + o[3] / 2, oy = o[2] + o[4] / 2;
      const dx = (x + w / 2) - ox, dy = (y + h / 2) - oy;
      const d = Math.hypot(dx, dy);
      if (d < bd) { bd = d; back = Math.abs(dx) > Math.abs(dy)
        ? (dx > 0 ? 'e' : 'w') : (dy > 0 ? 's' : 'n'); }
    });
    if (!back || bd > 1.6) back = wallSide(x, y, w, h) || 'w';
    const bs = slab(back, x, y, w, h, 0.07);
    B(x + 0.07, y + 0.07, w - 0.14, h - 0.14, 0, 0.42, C.woodD);
    B(x, y, w, h, 0.42, 0.48, C.soft);
    B(bs[0], bs[1], bs[2], bs[3], 0.48, 0.92, C.softD);
    return out;
  }

  /* سراير */
  if (t === 'bed') {
    const headAxis = long === 'x' ? 'x' : 'y';
    let head = wallSide(x, y, w, h, headAxis);
    if (!head || (headAxis === 'x' && head !== 'w' && head !== 'e')
              || (headAxis === 'y' && head !== 'n' && head !== 's'))
      head = headAxis === 'x' ? (x < 5 ? 'w' : 'e') : (y < 5 ? 'n' : 's');
    const hs = slab(head, x, y, w, h, 0.08);
    B(x + 0.04, y + 0.04, w - 0.08, h - 0.08, 0, 0.20, C.woodD);
    B(x, y, w, h, 0.20, 0.52, C.mat);
    B(hs[0], hs[1], hs[2], hs[3], 0, 0.95, C.stoD);
    /* مخدات */
    const ps = slab(head, x, y, w, h, 0.34);
    const narrow = (headAxis === 'x' ? h : w) < 1.2;
    if (headAxis === 'x') {
      const px = head === 'w' ? x + 0.10 : x + w - 0.44;
      if (narrow) B(px, y + h / 2 - 0.22, 0.34, 0.44, 0.52, 0.64, C.pillow);
      else { B(px, y + 0.14, 0.34, 0.52, 0.52, 0.64, C.pillow);
             B(px, y + h - 0.66, 0.34, 0.52, 0.52, 0.64, C.pillow); }
    } else {
      const py = head === 'n' ? y + 0.10 : y + h - 0.44;
      if (narrow) B(x + w / 2 - 0.22, py, 0.44, 0.34, 0.52, 0.64, C.pillow);
      else { B(x + 0.14, py, 0.52, 0.34, 0.52, 0.64, C.pillow);
             B(x + w - 0.66, py, 0.52, 0.34, 0.52, 0.64, C.pillow); }
    }
    void ps;
    return out;
  }

  /* ترابيزات ومكاتب وجزيرة */
  if (t === 'tab' || t === 'isl') {
    const top = t === 'isl' ? 0.95 : (/سفرة|مكتب/.test(L) || big >= 1.30 ? 0.75 : 0.40);
    const inset = Math.min(0.22, Math.min(w, h) * 0.26);
    if (t === 'isl') B(x, y, w, h, 0, top - 0.04, C.sto);
    else B(x + inset, y + inset, w - 2 * inset, h - 2 * inset, 0, top - 0.05, C.woodD);
    B(x, y, w, h, top - 0.05, top, C.wood);
    return out;
  }

  /* مطابخ وأجهزة وأطقم صحية */
  if (t === 'cab') { B(x, y, w, h, 0, 0.88, C.sto); return out; }
  if (t === 'app') { B(x, y, w, h, 0, 0.86, C.app); return out; }
  if (t === 'fix') {
    if (/شاور/.test(L)) { B(x, y, w, h, 0, 0.09, C.fix); return out; }
    if (/بانيو/.test(L)) { B(x, y, w, h, 0, 0.52, C.fix); return out; }
    if (/WC/.test(L))   { B(x, y, w, h, 0, 0.42, C.fix);
                          B(...slab('n', x, y, w, h, 0.14), 0, 0.78, C.fix); return out; }
    B(x, y, w, h, 0, 0.84, C.fix); return out;
  }

  /* وحدات تخزين صغيرة (كومودينو، كونسول، تسريحة) */
  const hh = /كونسول|تسريحة/.test(L) ? 0.80 : 0.52;
  B(x, y, w, h, 0, hh, C.sto);
  return out;
}

/* ---------- رسم صندوق ---------- */
function isoBox(g, b, S) {
  const { x, y, w, h, z0, z1, col, op } = b;
  const x1 = x + w, y1 = y + h;
  const P = (X, Y, Z) => iso(X, Y, Z, S).map(v => v.toFixed(1)).join(',');
  const top   = [P(x, y, z1), P(x1, y, z1), P(x1, y1, z1), P(x, y1, z1)].join(' ');
  const west  = [P(x, y, z0), P(x, y, z1), P(x, y1, z1), P(x, y1, z0)].join(' ');
  const south = [P(x, y1, z0), P(x, y1, z1), P(x1, y1, z1), P(x1, y1, z0)].join(' ');
  const mk = (pts, f) => {
    const p = document.createElementNS(SVGNS, 'polygon');
    p.setAttribute('points', pts);
    p.setAttribute('fill', shade(col, f));
    p.setAttribute('stroke', shade(col, -0.40));
    p.setAttribute('stroke-width', '0.6');
    p.setAttribute('stroke-linejoin', 'round');
    if (op != null) p.setAttribute('fill-opacity', op);
    g.appendChild(p);
  };
  if (z1 - z0 > 0.02) { mk(south, -0.24); mk(west, -0.09); }
  mk(top, 0.15);
}

/* ---------- المشهد ---------- */
function drawIso(host, plan, opt) {
  opt = opt || {};
  const S  = opt.scale || 58;
  const WH = opt.wallH || 1.05;
  const CUT = opt.furnMax || 1.25;
  const LZ = Math.max(WH, CUT) + 0.55;
  const yr = opt.yRange || [-0.6, 16.0];
  const xr = opt.xRange || [-0.6, 10.0];
  host.innerHTML = '';

  const svg = el('svg', { class:'iso', role:'img',
    'aria-label':'منظور ثلاثي الأبعاد — ' + plan.title }, host);
  const gFloor = el('g', {}, svg);
  const gBox   = el('g', {}, svg);
  const gTxt   = el('g', {}, svg);

  const pts = [];
  const note = (X, Y, Z) => { const p = iso(X, Y, Z, S); pts.push(p); return p; };
  const inY = (a, b) => b > yr[0] && a < yr[1];
  const inX = (a, b) => b > xr[0] && a < xr[1];
  const clip = (a, b, r) => [Math.max(a, r[0]), Math.min(b, r[1])];
  const poly = (g, p, at) => el('polygon', Object.assign({
    points: p.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ') }, at), g);

  /* ١ — أرضيات */
  SHELL.rooms.forEach(r => {
    if (!inY(r.y, r.y + r.h) || !inX(r.x, r.x + r.w)) return;
    const [y0, y1] = clip(r.y, r.y + r.h, yr), [x0, x1] = clip(r.x, r.x + r.w, xr);
    poly(gFloor, [note(x0, y0, 0), note(x1, y0, 0), note(x1, y1, 0), note(x0, y1, 0)],
      { fill:C.floor, stroke:'#E8E3D7', 'stroke-width':.8 });
  });

  /* ٢ — شرائط المناطق */
  const ZC = ['#15635E', '#A3541D', '#3C5080'];
  (plan.zones || []).forEach((zn, i) => {
    if (!inY(zn.y, zn.y + zn.h)) return;
    const [y0, y1] = clip(zn.y, zn.y + zn.h, yr), [x0, x1] = clip(0, 3.37, xr);
    poly(gFloor, [iso(x0, y0, .005, S), iso(x1, y0, .005, S),
                  iso(x1, y1, .005, S), iso(x0, y1, .005, S)],
      { fill:ZC[i % 3], 'fill-opacity':.075, stroke:'none' });
  });

  /* ٣ — صناديق: حوائط + زجاج + أثاث */
  const boxes = [];
  const push = b => {
    if (!inY(b.y, b.y + b.h) || !inX(b.x, b.x + b.w)) return;
    const [cy0, cy1] = clip(b.y, b.y + b.h, yr), [cx0, cx1] = clip(b.x, b.x + b.w, xr);
    boxes.push(Object.assign({}, b, { x:cx0, y:cy0, w:cx1 - cx0, h:cy1 - cy0 }));
  };

  const nearX = Math.max(xr[0], 0), nearY = Math.min(yr[1], 15.30);
  SHELL.walls.forEach(s => {
    const vert = Math.abs(s[0] - s[2]) < 1e-6, t = ISO.WALL_T / 2;
    const x = vert ? s[0] - t : Math.min(s[0], s[2]);
    const w = vert ? ISO.WALL_T : Math.abs(s[2] - s[0]);
    const y = vert ? Math.min(s[1], s[3]) : s[1] - t;
    const h = vert ? Math.abs(s[3] - s[1]) : ISO.WALL_T;
    const near = (x + w / 2 < nearX + 0.25) || (y + h / 2 > nearY - 0.25);
    push({ x, y, w, h, z0:0, z1: near ? 0.40 : WH, col:C.wall });
  });

  SHELL.glazing.forEach(s => {
    const vert = Math.abs(s[0] - s[2]) < 1e-6, t = 0.045;
    const x = vert ? s[0] - t : Math.min(s[0], s[2]);
    const w = vert ? 2 * t : Math.abs(s[2] - s[0]);
    const y = vert ? Math.min(s[1], s[3]) : s[1] - t;
    const h = vert ? 2 * t : ISO.WALL_T * 0 + 2 * t;
    push({ x, y, w, h, z0:0.02, z1:WH + 0.06, col:C.glz, op:.5 });
  });

  const labels = [];
  const addItems = items => (items || []).forEach(it => {
    const [t, x, y, w, h, txt] = it;
    if (!inY(y, y + h) || !inX(x, x + w)) return;
    if (t === 'rug') {
      const [cy0, cy1] = clip(y, y + h, yr), [cx0, cx1] = clip(x, x + w, xr);
      poly(gFloor, [iso(cx0, cy0, .008, S), iso(cx1, cy0, .008, S),
                    iso(cx1, cy1, .008, S), iso(cx0, cy1, .008, S)],
        { fill:'#15635E', 'fill-opacity':.055, stroke:'#B3AA96',
          'stroke-dasharray':'5 4', 'stroke-width':.9 });
      return;
    }
    itemBoxes(it, items, CUT).forEach(push);
    if (txt && opt.furnLabels && Math.max(w, h) >= (opt.labelMin || 0.80))
      labels.push([x + w / 2, y + h / 2, txt]);
  });

  addItems(plan.rec); addItems(plan.kitchen); addItems(plan.baths);
  addItems(plan.bed3); addItems(plan.bed2); addItems(plan.master);

  /* ٤ — ترتيب من البعيد للقريب */
  const key = b => (ISO.WX - (b.x + b.w)) + b.y + b.z0 * 0.001;
  boxes.sort((a, b) => (key(a) - key(b)) || (a.z0 - b.z0));
  boxes.forEach(b => {
    isoBox(gBox, b, S);
    note(b.x, b.y, b.z1); note(b.x + b.w, b.y + b.h, b.z1);
    note(b.x, b.y + b.h, 0); note(b.x + b.w, b.y, 0);
  });

  /* ٥ — لافتات عايمة */
  const flo = (cx, cy, txt, cls, size, z) => {
    const [sxp, syp] = note(cx, cy, z);
    const [bxp, byp] = iso(cx, cy, Math.min(WH, 0.85), S);
    el('line', { x1:sxp, y1:syp + 5, x2:bxp, y2:byp, stroke:'#B3AA96',
      'stroke-width':.8, 'stroke-dasharray':'3 3' }, gTxt);
    const e = el('text', { x:sxp, y:syp, 'text-anchor':'middle',
      'dominant-baseline':'central', class:cls, 'font-size':size }, gTxt);
    e.textContent = txt;
  };

  const LS = opt.labelSize || 15;
  if (opt.labels !== false) {
    (plan.zones || []).forEach(zn => {
      if (!zn.label) return;
      const cy = zn.y + zn.h / 2;
      if (cy < yr[0] || cy > yr[1]) return;
      flo(1.70, cy, zn.label, 'iso-zone', LS + 1, LZ + 0.75);
    });
    const zoned = (plan.zones || []).length > 0;
    SHELL.rooms.forEach(r => {
      if (!r.name || (r.id === 'rec' && zoned)) return;
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      if (cy < yr[0] || cy > yr[1] || cx < xr[0] || cx > xr[1]) return;
      flo(cx, cy, r.name, 'iso-lbl', LS, LZ + 0.75);
    });
  }
  labels.forEach(l => flo(l[0], l[1], l[2], 'iso-furn', LS - 2, LZ));

  /* ٦ — إطار العرض */
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  pts.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
                     y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
  const m = 28;
  svg.setAttribute('viewBox',
    `${(x0 - m).toFixed(0)} ${(y0 - m).toFixed(0)} ${(x1 - x0 + 2 * m).toFixed(0)} ${(y1 - y0 + 2 * m).toFixed(0)}`);
  return svg;
}
