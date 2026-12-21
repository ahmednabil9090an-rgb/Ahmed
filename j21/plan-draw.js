/* رسم المسقط الأفقي.
   المسقط مُدار ٩٠°: الشمال ناحية اليسار والمدخل ناحية اليمين،
   عشان الشقة طولية ويبقى عرض الرسم مريح على الشاشة. */

const DEPTH = 9.30;            // أقصى بُعد في اتجاه x (متر)
const SVGNS = 'http://www.w3.org/2000/svg';

const sx = (x, y) => y * 100;
const sy = (x, y) => (DEPTH - x) * 100;

function el(tag, attrs, parent) {
  const n = document.createElementNS(SVGNS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

function rect(g, x, y, w, h, cls, extra) {
  return el('rect', Object.assign({
    x: sx(x, y), y: sy(x + w, y), width: h * 100, height: w * 100, class: cls
  }, extra || {}), g);
}

function label(g, x, y, text, cls, size) {
  if (!text) return null;
  const t = el('text', {
    x: sx(x, y), y: sy(x, y), class: cls || 'f-lbl',
    'text-anchor': 'middle', 'dominant-baseline': 'central',
    'font-size': size || 21
  }, g);
  t.textContent = text;
  return t;
}

/* بطاقة أثاث: نختار حجم الخط واتجاهه حسب أبعاد الصندوق على الشاشة
   (عرض الصندوق على الشاشة = h، وارتفاعه = w) */
const CW = 0.48;   // متوسط عرض الحرف العربي نسبة لحجم الخط

function fitLabel(g, cx, cy, w, h, txt, base, cls, pad) {
  if (!txt) return null;
  const p = pad == null ? 8 : pad;
  const bw = h * 100, bh = w * 100;          // أبعاد الصندوق بالبيكسل على الشاشة
  const n = txt.length;
  const fitH = Math.min(base, (bw - p) / (n * CW), bh * 0.74);
  const fitV = Math.min(base, (bh - p) / (n * CW), bw * 0.74);
  const rot = fitV > fitH + 1.5;
  const size = Math.max(9, rot ? fitV : fitH);
  if (size < 9.5 && Math.max(bw, bh) < 46) return null;   // صندوق صغير جدًا: من غير بطاقة
  const t = label(g, cx, cy, txt, cls || 'f-lbl', Math.round(size * 10) / 10);
  if (rot) t.setAttribute('transform', `rotate(-90 ${sx(cx, cy)} ${sy(cx, cy)})`);
  return t;
}

const furnLabel = (g, cx, cy, w, h, txt, base) => fitLabel(g, cx, cy, w, h, txt, base, 'f-lbl');

/* اسم الغرفة: ندوّر على أوسع فراغ جوه الغرفة مش مشغول بأثاث */
function placeRoomName(g, r, occ, base) {
  const n = r.name.length;
  const hits = (x, y, w, h) => occ.some(o =>
    x < o.x + o.w - 0.03 && x + w > o.x + 0.03 &&
    y < o.y + o.h - 0.03 && y + h > o.y + 0.03);

  for (const size of [base, base - 3, base - 6, 15, 13, 11]) {
    if (size < 10) break;
    const W = n * CW * size / 100, H = size * 1.15 / 100;
    for (const rot of [false, true]) {
      const ex = rot ? W : H, ey = rot ? H : W;      // الامتداد على محاور المسقط
      if (ex > r.w - 0.20 || ey > r.h - 0.20) continue;
      let best = null, bd = 1e9;
      const cxm = r.x + r.w / 2, cym = r.y + r.h / 2;
      for (let cx = r.x + ex / 2 + 0.10; cx <= r.x + r.w - ex / 2 - 0.10; cx += 0.08) {
        for (let cy = r.y + ey / 2 + 0.10; cy <= r.y + r.h - ey / 2 - 0.10; cy += 0.08) {
          if (hits(cx - ex / 2, cy - ey / 2, ex, ey)) continue;
          const d = Math.abs(cx - cxm) + Math.abs(cy - cym) * 0.6;
          if (d < bd) { bd = d; best = [cx, cy]; }
        }
      }
      if (best) {
        const t = label(g, best[0], best[1], r.name, 'room-name', size);
        if (rot) t.setAttribute('transform',
          `rotate(-90 ${sx(best[0], best[1])} ${sy(best[0], best[1])})`);
        return t;
      }
    }
  }
  return fitLabel(g, r.x + r.w / 2, r.y + r.h / 2, r.w, r.h, r.name, 13, 'room-name', 4);
}

function line(g, x1, y1, x2, y2, cls, extra) {
  return el('line', Object.assign({
    x1: sx(x1, y1), y1: sy(x1, y1), x2: sx(x2, y2), y2: sy(x2, y2), class: cls
  }, extra || {}), g);
}

const AR = s => String(s).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);

/* قوس فتح الباب: نقاط محسوبة حول المفصلة عشان الاتجاه يطلع صح دايمًا */
function swingPath(hx, hy, p0, p1) {
  const H = [sx(hx, hy), sy(hx, hy)];
  const A = [sx(p0[0], p0[1]), sy(p0[0], p0[1])];
  const B = [sx(p1[0], p1[1]), sy(p1[0], p1[1])];
  const r = Math.hypot(A[0] - H[0], A[1] - H[1]);
  let a0 = Math.atan2(A[1] - H[1], A[0] - H[0]);
  let a1 = Math.atan2(B[1] - H[1], B[0] - H[0]);
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const a = a0 + d * i / 10;
    pts.push((H[0] + r * Math.cos(a)).toFixed(1) + ',' + (H[1] + r * Math.sin(a)).toFixed(1));
  }
  return 'M ' + pts.join(' L ');
}

function drawPlan(host, plan) {
  host.innerHTML = '';
  const svg = el('svg', {
    viewBox: '-30 -34 1592 1024',
    class: 'plan',
    role: 'img',
    'aria-label': 'مسقط أفقي — ' + plan.title
  }, host);

  const defs = el('defs', {}, svg);
  const mk = el('marker', {
    id: 'arw-' + plan.key, viewBox: '0 0 10 10', refX: 7.5, refY: 5,
    markerWidth: 5, markerHeight: 5, orient: 'auto-start-reverse'
  }, defs);
  el('path', { d: 'M0,1.2 L9,5 L0,8.8 z', class: 'route-head' }, mk);

  const gZone = el('g', {}, svg);
  const gRoom = el('g', {}, svg);
  const gFurn = el('g', {}, svg);
  const gMark = el('g', {}, svg);
  const gWall = el('g', {}, svg);
  const gText = el('g', {}, svg);
  const gRoute = el('g', {}, svg);

  /* ١ — أرضيات الغرف */
  SHELL.rooms.forEach(r => rect(gRoom, r.x, r.y, r.w, r.h, 'room'));

  /* ٢ — شرائط المناطق جوه الريسبشن */
  (plan.zones || []).forEach((z, i) => rect(gZone, 0, z.y, 3.37, z.h, 'zone z' + (i % 3)));

  /* ٣ — الأثاث */
  const occ = [];
  const draw = items => (items || []).forEach(it => {
    const [t, x, y, w, h, txt] = it;
    rect(gFurn, x, y, w, h, 'f f-' + t, { rx: t === 'rug' ? 6 : 3 });
    furnLabel(gText, x + w / 2, y + h / 2, w, h, txt, 20);
    if (t !== 'rug' && t !== 'zone') occ.push({ x, y, w, h });
  });
  draw(plan.rec); draw(plan.kitchen); draw(plan.baths);
  draw(plan.bed3); draw(plan.bed2); draw(plan.master);

  /* ٤ — علامات خاصة (هدم / فتحة تقديم / ساتر) */
  if (plan.extra) {
    const e = plan.extra;
    if (e.removed)   line(gMark, e.removed[0], e.removed[1], e.removed[2], e.removed[3], 'mk-removed');
    if (e.hatch)     line(gMark, e.hatch[0], e.hatch[1], e.hatch[2], e.hatch[3], 'mk-hatch');
    if (e.partition) line(gMark, e.partition[0], e.partition[1], e.partition[2], e.partition[3], 'mk-partition');
  }

  /* ٥ — الحوائط والزجاج والفتحات */
  SHELL.walls.forEach(w => line(gWall, w[0], w[1], w[2], w[3], 'wall'));
  SHELL.glazing.forEach(w => {
    line(gWall, w[0], w[1], w[2], w[3], 'glz-bg');
    line(gWall, w[0], w[1], w[2], w[3], 'glz');
  });
  SHELL.openings.forEach(o => {
    const a = o.ax === 'v' ? [o.pos, o.a, o.pos, o.b] : [o.a, o.pos, o.b, o.pos];
    line(gWall, a[0], a[1], a[2], a[3], 'opening');
  });

  /* ٦ — الأبواب */
  SHELL.doors.forEach(d => {
    const L = Math.abs(d.b - d.a);
    const h = d.hinge === 'a' ? d.a : d.b;
    const sgn = d.hinge === 'a' ? 1 : -1;
    let hinge, tip, far;
    if (d.ax === 'v') {
      hinge = [d.pos, h];
      tip   = [d.pos + d.dir * L, h];
      far   = [d.pos, h + sgn * L];
    } else {
      hinge = [h, d.pos];
      tip   = [h, d.pos + d.dir * L];
      far   = [h + sgn * L, d.pos];
    }
    el('path', { d: swingPath(hinge[0], hinge[1], tip, far), class: 'swing' }, gWall);
    line(gWall, hinge[0], hinge[1], tip[0], tip[1], 'leaf');
  });

  /* ٧ — أسماء الغرف */
  const skipRec = (plan.zones || []).length > 0;
  SHELL.rooms.forEach(r => {
    if (!r.name) return;
    if (r.id === 'rec' && skipRec) return;
    placeRoomName(gText, r, occ, r.w < 1.6 ? 20 : 26);
  });

  /* ٨ — مسارات الحركة */
  (plan.routes || []).forEach(poly => {
    if (!poly || poly.length < 2) return;
    el('polyline', {
      points: poly.map(p => sx(p[0], p[1]) + ',' + sy(p[0], p[1])).join(' '),
      class: 'route', 'marker-end': 'url(#arw-' + plan.key + ')'
    }, gRoute);
  });

  /* ٩ — مقياس الرسم وسهم الشمال */
  const g = el('g', {}, svg);
  const bx = 1290, by = 962;
  el('line', { x1: bx, y1: by, x2: bx + 200, y2: by, class: 'scalebar' }, g);
  el('line', { x1: bx, y1: by - 8, x2: bx, y2: by + 8, class: 'scalebar' }, g);
  el('line', { x1: bx + 200, y1: by - 8, x2: bx + 200, y2: by + 8, class: 'scalebar' }, g);
  const st = el('text', { x: bx + 100, y: by - 14, class: 'scale-lbl', 'text-anchor': 'middle', 'font-size': 22 }, g);
  st.textContent = AR(2) + ' م';

  const nx = 40, ny = 958;
  el('path', { d: `M ${nx + 44} ${ny} L ${nx} ${ny - 12} L ${nx + 10} ${ny} L ${nx} ${ny + 12} Z`, class: 'northarrow' }, g);
  const nt = el('text', { x: nx + 56, y: ny, class: 'scale-lbl', 'font-size': 22, 'dominant-baseline': 'central' }, g);
  nt.textContent = 'شمال';
}
