/*
 * إدارة الرسم البياني:
 *  - نافذة السعر (شموع) + نوافذ فرعية متزامنة (أحجام / RSI / MACD / WaveTrend)
 *  - طبقة رسم إضافية فوق نافذة السعر للمناطق (FVG / OTE / أوردر بلوك) وتسمياتها
 */

import * as I from './indicators.js';
import { turnoverSeries, obv, moneyFlowIndex, turnoverUnit } from './liquidity.js';
import { fixedRangeProfile } from './vprofile.js';
import { computeTrend, BARS_PER_MONTH } from './trend.js';
import { followRange } from './replay.js';

const LWC = window.LightweightCharts;

/** تنسيق سعر مختصر للتسميات على الرسم */
function fmtPrice(p) {
  if (p == null || !isFinite(p)) return '—';
  const a = Math.abs(p);
  return p.toFixed(a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : 4);
}

export const THEMES = {
  dark: {
    bg: '#0e1117',
    grid: '#1b2130',
    text: '#9aa4b8',
    border: '#222a3a',
    up: '#17b26a',
    down: '#d9686e',
    crosshair: '#5b6478',
  },
  light: {
    bg: '#ffffff',
    grid: '#eef1f6',
    text: '#5b6478',
    border: '#dfe4ec',
    up: '#1f9d76',
    down: '#d4727a',
    crosshair: '#98a2b3',
  },
};

function baseOptions(theme) {
  const t = THEMES[theme];
  return {
    layout: {
      background: { type: 'solid', color: t.bg },
      textColor: t.text,
      fontFamily:
        "'IBM Plex Sans Arabic', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontSize: 11,
    },
    grid: {
      vertLines: { color: t.grid },
      horzLines: { color: t.grid },
    },
    /* هوامش ضيّقة: الهامش 0.12 من الطرفين كان يترك ٣٧٪ من ارتفاع النافذة
       فراغًا، فتنكمش الشموع إلى ٦٣٪ منها. الهامش العلوي يبقى أكبر قليلًا
       لأن سطر بيانات الشمعة وتسميات الطبقة الإضافية تُرسم في أعلى الرسم. */
    rightPriceScale: { borderColor: t.border, scaleMargins: { top: 0.06, bottom: 0.04 } },
    timeScale: { borderColor: t.border, rightOffset: 6, barSpacing: 8 },
    crosshair: {
      mode: LWC.CrosshairMode.Normal,
      vertLine: { color: t.crosshair, width: 1, style: 2, labelBackgroundColor: t.crosshair },
      horzLine: { color: t.crosshair, width: 1, style: 2, labelBackgroundColor: t.crosshair },
    },
    handleScale: { axisPressedMouseMove: { time: true, price: true } },
    localization: {
      locale: 'ar-EG',
      priceFormatter: (p) =>
        Math.abs(p) >= 1000 ? p.toFixed(1) : Math.abs(p) >= 1 ? p.toFixed(2) : p.toFixed(4),
    },
  };
}

export class ChartManager {
  constructor(containers, theme = 'light') {
    this.theme = theme;
    this.containers = containers; // { price, sub1, sub2 }
    this.syncing = false;
    this.bars = [];
    this.indicatorBars = []; // ما رُسمت عليه المؤشرات: في إعادة التشغيل أطول من الشموع المعروضة
    this._fullData = new WeakMap(); // series -> بياناتها قبل القصّ
    this.priceLines = [];
    this.overlays = { zones: [], lines: [], labels: [], segments: [] };
    this.subPanes = new Map(); // id -> { chart, series:[] }

    this.priceChart = LWC.createChart(containers.price, {
      ...baseOptions(theme),
      autoSize: true,
    });
    this.candles = this.priceChart.addCandlestickSeries({
      upColor: THEMES[theme].up,
      downColor: THEMES[theme].down,
      borderUpColor: THEMES[theme].up,
      borderDownColor: THEMES[theme].down,
      wickUpColor: THEMES[theme].up,
      wickDownColor: THEMES[theme].down,
      priceLineVisible: true,
      lastValueVisible: true,
    });

    this.overlaySeries = new Map(); // id -> series (على نافذة السعر)

    this._buildOverlayCanvas();
    this._wireSync(this.priceChart);
    this._wireCrosshair();
  }

  /* ---------------------------------------------------------- */
  /* طبقة الرسم الإضافية                                          */
  /* ---------------------------------------------------------- */

  _buildOverlayCanvas() {
    const el = document.createElement('canvas');
    el.className = 'chart-overlay';
    this.containers.price.appendChild(el);
    this.overlayCanvas = el;
    this.ctx = el.getContext('2d');

    const redraw = () => this.drawOverlay();
    this.priceChart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    this.priceChart.subscribeCrosshairMove(() => {}); // يبقي التفاعل سلسًا
    this._lastWidth = 0;
    this._ro = new ResizeObserver(() => {
      const w = this.containers.price.clientWidth;
      // الحاوية اتّسعت بعد أن كانت شبه معدومة: المدى المحفوظ لم يعد صالحًا
      if (this._pendingFocus && w >= 120 && this._lastWidth < 120) this._applyFocus();
      this._lastWidth = w;
      this._sizeOverlay();
      this.drawOverlay();
    });
    this._ro.observe(this.containers.price);
    this._sizeOverlay();

    /* مقياس السعر يتغيّر وحده دون حدث: ضبط تلقائي بعد إضافة سلسلة مؤشر، أو تغيّر ارتفاع اللوحة بعد
     * ظهور لوحة فرعية. لا تتيح المكتبة اشتراكًا فيه، فكانت الطبقة تبقى مرسومة على المقياس القديم
     * (المناطق والتسميات مزاحة عن محور السعر، وضح ذلك على الهاتف). نقارن كل إطار موضعَ سعرين
     * مرجعيين بما رُسم عليه آخر مرة ونعيد الرسم عند الاختلاف — نداءان رخيصان لكل إطار. */
    const watch = () => {
      if (!document.hidden && this._scaleSig() !== this._drawnSig) this.drawOverlay();
      this._raf = requestAnimationFrame(watch);
    };
    this._raf = requestAnimationFrame(watch);
  }

  /** بصمة مقياس السعر الحالي: سعرا أعلى اللوحة وعند 100 بكسل، وعرض محور السعر */
  _scaleSig() {
    try {
      const a = this.candles?.coordinateToPrice(0);
      const b = this.candles?.coordinateToPrice(100);
      const pw = this.priceChart.priceScale('right').width();
      return `${a}|${b}|${pw}|${this.overlayCanvas?.width}|${this.overlayCanvas?.height}`;
    } catch {
      return '';
    }
  }

  _sizeOverlay() {
    const r = this.containers.price.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.overlayCanvas.width = Math.max(1, Math.floor(r.width * dpr));
    this.overlayCanvas.height = Math.max(1, Math.floor(r.height * dpr));
    this.overlayCanvas.style.width = r.width + 'px';
    this.overlayCanvas.style.height = r.height + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** يحوّل رقم الشمعة إلى إحداثي أفقي */
  _x(index) {
    const c = this.priceChart.timeScale().logicalToCoordinate(index);
    return c == null ? null : c;
  }

  _y(price) {
    const c = this.candles.priceToCoordinate(price);
    return c == null ? null : c;
  }

  setOverlayData({ zones = [], lines = [], labels = [], segments = [], drawing = null, cone = null } = {}) {
    this.overlays = { zones, lines, labels, segments, drawing, cone };
    this.drawOverlay();
  }

  /* ---------------------------------------------------------- */
  /* ملف الأحجام على مدى محدّد                                    */
  /* ---------------------------------------------------------- */

  /**
   * @param mode  'off' | 'visible' | 'fixed'
   *   visible: يُحتسب على ما يظهر الآن، فيتغيّر مع التمرير والتكبير
   *   fixed:   يُثبّت على المدى الظاهر لحظة التثبيت فلا يتغيّر بعدها
   */
  setProfileMode(mode) {
    if (mode === 'off' || !mode) {
      this.profile = null;
    } else if (mode === 'fixed') {
      const r = this._visibleRange();
      this.profile = r ? { mode: 'fixed', from: r.from, to: r.to } : { mode: 'visible' };
    } else {
      this.profile = { mode: 'visible' };
    }
    this._profileCache = null;
    this.drawOverlay();
  }

  profileMode() {
    return this.profile ? this.profile.mode : 'off';
  }

  /**
   * يحفظ الترند المحسوب ويعيده كما هو.
   * يُحسب دائمًا ليقرأه التقرير الجانبي، و`visible` تحكم رسمه على الشارت
   * وحدها — فإطفاء المؤشر يخفي الخط ولا يحذف السطر من التقرير.
   */
  setTrend(t, visible = true) {
    this.trend = t;
    this.trendVisible = visible;
    return t;
  }

  _drawTrend(ctx, right, h) {
    const t = this.trend;
    if (!t?.ok || !this.trendVisible || !this.bars?.length) return;

    const last = this.bars.length - 1;
    // يمتدّ الخط قليلًا إلى ما بعد آخر شمعة: الترند توقّعٌ لا وصفٌ للماضي
    const project = Math.round(t.window * 0.08);
    const pts = [];
    for (let i = t.startIndex; i <= last + project; i++) {
      const x = this._x(i);
      if (x == null || x < -50 || x > right + 50) continue;
      const mid = t.value(i);
      const yM = this._y(mid);
      const yU = this._y(mid * Math.exp(2 * t.sd));
      const yL = this._y(mid * Math.exp(-2 * t.sd));
      if (yM == null || yU == null || yL == null) continue;
      pts.push({ x: Math.min(x, right), yM, yU, yL, future: i > last });
    }
    if (pts.length < 2) return;

    const up = t.direction === 'up';
    const down = t.direction === 'down';
    const rgb = up ? '23,178,106' : down ? '201,96,102' : '138,143,163';

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, right, h);
    ctx.clip();

    /* القناة مظلّلة لا محدّدة بخطين: التظليل يُقرأ من نظرة واحدة،
     * والخطان المنقّطان كانا يختلطان بباقي الخطوط على الرسم. */
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.yU) : ctx.moveTo(p.x, p.yU)));
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].yL);
    ctx.closePath();
    ctx.fillStyle = `rgba(${rgb},0.07)`;
    ctx.fill();

    // حدّا القناة: خفيفان لكن ظاهران
    for (const key of ['yU', 'yL']) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p[key]) : ctx.moveTo(p.x, p[key])));
      ctx.strokeStyle = `rgba(${rgb},0.38)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
    }

    /* خط الترند متّصل دائمًا وبسُمك ظاهر، حتى حين يكون الترند ضعيفًا:
     * ضعف الترند يُقال بالتسمية ودقّتها، لا بإخفاء الخط عن العين. */
    ctx.setLineDash([]);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = `rgba(${rgb},0.95)`;
    ctx.beginPath();
    const solid = pts.filter((p) => !p.future);
    solid.forEach((p, i) => (i ? ctx.lineTo(p.x, p.yM) : ctx.moveTo(p.x, p.yM)));
    ctx.stroke();

    // الامتداد المستقبلي منقّط: هو استقراء لا بيانات
    const fut = pts.filter((p) => p.future);
    if (fut.length && solid.length) {
      ctx.beginPath();
      ctx.moveTo(solid[solid.length - 1].x, solid[solid.length - 1].yM);
      fut.forEach((p) => ctx.lineTo(p.x, p.yM));
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    /* التسمية عند طرف الخط، بخلفية صلبة حتى تُقرأ فوق الشموع */
    const end = pts[pts.length - 1];
    /* بلا علامة + أو − : رسم النص على اللوحة لا يعيد ترتيب الإشارة مع
     * العربية ترتيبًا صحيحًا، فتظهر بعد الرقم. الكلمة أوضح من الإشارة. */
    const word = up ? 'صعود' : down ? 'تراجع' : 'حركة';
    const text =
      `الترند العام: ${t.label} · ${word} ${Math.abs(t.perMonthPct).toFixed(1)}٪ شهريًا · ` +
      `دقّة ${Math.round(t.r2 * 100)}٪`;
    ctx.font = '600 10.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const bx = Math.max(4, Math.min(end.x - tw - 10, right - tw - 10));
    const by = Math.max(26, Math.min(end.yM, h - 14));
    ctx.fillStyle = this.theme === 'dark' ? 'rgba(11,14,20,.9)' : 'rgba(255,255,255,.92)';
    ctx.fillRect(bx - 5, by - 8, tw + 10, 16);
    ctx.strokeStyle = `rgba(${rgb},0.6)`;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx - 5.5, by - 8.5, tw + 11, 17);
    ctx.fillStyle = `rgb(${rgb})`;
    ctx.fillText(text, bx, by);
  }

  /** المدى الظاهر بأرقام شموع صالحة */
  _visibleRange() {
    const n = this.bars?.length || 0;
    if (!n) return null;
    let lr = null;
    try {
      lr = this.priceChart.timeScale().getVisibleLogicalRange();
    } catch {
      return null;
    }
    if (!lr) return null;
    const from = Math.max(0, Math.ceil(lr.from));
    const to = Math.min(n - 1, Math.floor(lr.to));
    return to - from >= 2 ? { from, to } : null;
  }

  /** الملف المحسوب للمدى الحالي، مع تخزين مؤقّت حتى لا يُعاد الحساب كل إطار */
  _currentProfile() {
    if (!this.profile || !this.bars?.length) return null;
    let from;
    let to;
    if (this.profile.mode === 'fixed') {
      ({ from, to } = this.profile);
      from = Math.max(0, Math.min(from, this.bars.length - 1));
      to = Math.max(from, Math.min(to, this.bars.length - 1));
    } else {
      const r = this._visibleRange();
      if (!r) return null;
      ({ from, to } = r);
    }
    const key = `${from}:${to}:${this.bars.length}`;
    if (this._profileCache?.key === key) return this._profileCache.value;
    const value = fixedRangeProfile(this.bars, { from, to, bins: 64 });
    this._profileCache = { key, value };
    return value;
  }

  _drawProfile(ctx, right, h, queueLabel) {
    const p = this._currentProfile();
    if (!p) return;

    const dark = this.theme === 'dark';
    const maxW = Math.max(40, Math.min(right * 0.3, 190));

    ctx.save();
    for (const row of p.rows) {
      if (!row.volume) continue;
      const yTop = this._y(row.high);
      const yBot = this._y(row.low);
      if (yTop == null || yBot == null) continue;
      const top = Math.min(yTop, yBot);
      const height = Math.max(1, Math.abs(yBot - yTop) - 0.6);
      if (top + height < 0 || top > h) continue;

      const wd = Math.max(1, row.ratio * maxW);
      // الشرائح داخل منطقة القيمة أغمق: هي حيث جرى معظم التداول
      const alpha = row.inValueArea ? 0.4 : 0.17;
      // تدرّج بين البيع والشراء حسب نصيب الشموع الصاعدة من الشريحة
      const bull = row.bullShare >= 0.5;
      ctx.fillStyle = bull
        ? `rgba(43,182,115,${alpha})`
        : `rgba(224,92,92,${alpha * 0.9})`;
      ctx.fillRect(right - wd, top, wd, height);

      if (row.isPoc) {
        ctx.fillStyle = dark ? 'rgba(240,163,60,.55)' : 'rgba(217,119,6,.5)';
        ctx.fillRect(right - maxW, top, maxW, height);
      }
    }

    // خطوط POC وحدّي منطقة القيمة
    const guide = (price, color, dash, text, priority) => {
      const y = this._y(price);
      if (y == null || y < 0 || y > h) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(right, y + 0.5);
      ctx.stroke();
      ctx.restore();
      if (text) queueLabel(text, 6, y - 14, color, priority);
    };

    guide(p.poc, dark ? '#f0a33c' : '#b45309', null, `POC ${fmtPrice(p.poc)}`, 18);
    guide(p.vah, dark ? '#8a8fa3' : '#6b7280', [4, 4], `VAH ${fmtPrice(p.vah)}`, 72);
    guide(p.val, dark ? '#8a8fa3' : '#6b7280', [4, 4], `VAL ${fmtPrice(p.val)}`, 72);

    // بطاقة توضّح المدى المحسوب عليه
    const tag =
      (this.profile.mode === 'fixed' ? 'مدى مثبّت' : 'المدى الظاهر') + ` · ${p.bars} شمعة`;
    ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
    ctx.textBaseline = 'top';
    const tw = ctx.measureText(tag).width;
    const bx = right - tw - 12;
    const by = h - 20;
    ctx.fillStyle = dark ? 'rgba(11,14,20,.8)' : 'rgba(255,255,255,.85)';
    ctx.fillRect(bx - 4, by, tw + 8, 14);
    ctx.fillStyle = dark ? '#8a8fa3' : '#6b7280';
    ctx.fillText(tag, bx, by + 1.5);
    ctx.restore();
  }

  drawOverlay() {
    const ctx = this.ctx;
    if (!ctx) return;
    this._drawnSig = this._scaleSig();
    const w = this.overlayCanvas.width / (window.devicePixelRatio || 1);
    const h = this.overlayCanvas.height / (window.devicePixelRatio || 1);
    ctx.clearRect(0, 0, w, h);
    let priceAxisWidth = 58;
    try {
      const pw = this.priceChart.priceScale('right').width();
      if (pw && isFinite(pw)) priceAxisWidth = pw;
    } catch {
      /* نستخدم القيمة الافتراضية */
    }
    const right = w - priceAxisWidth;

    /* ------------------------------------------------------------
     * التسميات تُجمع أولًا ثم تُرسم في جولة ثانية مرتّبة بالأهمية،
     * مع منع التراكب. تراكمُها فوق بعضها كان يجعل الرسم غير مقروء،
     * والأولى أن تختفي تسمية ثانوية من أن تطمس تسمية أهم منها.
     * ---------------------------------------------------------- */
    const labelQueue = [];
    const placed = [];
    const LH = 13; // ارتفاع شريحة التسمية

    const collides = (x, y, wd) =>
      placed.some(
        (p) => !(x + wd < p.x - 2 || x > p.x + p.w + 2 || y + LH < p.y || y > p.y + (p.h ?? LH))
      );

    // الشريط العلوي محجوز لسطر بيانات الشمعة المرسوم فوق الرسم
    placed.push({ x: 0, y: 0, w: right, h: 20 });

    const queueLabel = (text, x, y, color, priority, bg) =>
      labelQueue.push({ text, x, y, color, priority, bg });

    const flushLabels = () => {
      ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
      ctx.textBaseline = 'top';
      labelQueue.sort((a, b) => a.priority - b.priority);
      for (const L of labelQueue) {
        const tw = ctx.measureText(L.text).width;
        let x = Math.min(Math.max(L.x, 4), Math.max(4, right - tw - 6));
        let y = Math.max(L.y, 2);
        let ok = !collides(x, y, tw);
        // محاولات إزاحة رأسية بسيطة قبل التخلّي عن التسمية
        for (let k = 1; k <= 3 && !ok; k++) {
          y = L.y + k * (LH + 2);
          ok = !collides(x, y, tw);
        }
        if (!ok || y + LH > h - 4) continue;
        ctx.fillStyle = L.bg || (this.theme === 'dark' ? 'rgba(11,14,20,.82)' : 'rgba(255,255,255,.86)');
        ctx.fillRect(x - 3, y, tw + 6, LH);
        ctx.fillStyle = L.color;
        ctx.fillText(L.text, x, y + 1.5);
        placed.push({ x: x - 3, y, w: tw + 6, h: LH });
      }
    };

    /* ملف الأحجام يُرسم قبل المناطق ليبقى خلفها، وبعد تعريف queueLabel
     * ليستطيع إضافة تسميات POC وحدّي منطقة القيمة إلى الطابور نفسه. */
    this._drawProfile(ctx, right, h, queueLabel);
    this._drawTrend(ctx, right, h);
    this._drawCone(ctx, right, queueLabel);
    this._drawTrendlines(ctx, right, h, queueLabel);

    // المناطق المستطيلة
    for (const z of this.overlays.zones) {
      const yTop = this._y(z.top);
      const yBottom = this._y(z.bottom);
      if (yTop == null || yBottom == null) continue;
      let x1 = this._x(z.fromIndex);
      if (x1 == null) x1 = 0;
      x1 = Math.max(0, x1);
      let x2 = z.toIndex != null ? this._x(z.toIndex) : right;
      if (x2 == null) x2 = right;
      x2 = Math.min(right, Math.max(x1 + 2, x2));
      if (x2 <= 0 || x1 >= right) continue;

      const top = Math.min(yTop, yBottom);
      const height = Math.max(1.5, Math.abs(yBottom - yTop));

      ctx.fillStyle = z.fill;
      ctx.fillRect(x1, top, x2 - x1, height);

      if (z.stroke) {
        ctx.strokeStyle = z.stroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(x1 + 0.5, top + 0.5, x2 - x1 - 1, height - 1);
      }

      if (z.flow) this._drawFlow(z.flow, x1, x2, top, height, queueLabel);

      if (z.label && height > 12) {
        queueLabel(z.label, x1 + 5, top + 1.5, z.labelColor || '#c7cede', z.priority ?? 50);
      }
    }

    // الخطوط الأفقية القصيرة (مثل مستوى الكسر في MSS)
    for (const l of this.overlays.lines) {
      const y = this._y(l.price);
      if (y == null) continue;
      let x1 = this._x(l.fromIndex);
      let x2 = l.toIndex != null ? this._x(l.toIndex) : right;
      if (x1 == null) x1 = 0;
      if (x2 == null) x2 = right;
      x1 = Math.max(0, x1);
      x2 = Math.min(right, x2);
      if (x2 - x1 < 2) continue;

      ctx.save();
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.width || 1.2;
      if (l.dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y + 0.5);
      ctx.lineTo(x2, y + 0.5);
      ctx.stroke();
      ctx.restore();

      if (l.label) {
        // "end" يضع التسمية عند نهاية الخط بدل منتصفه — أقل ازدحامًا
        const cx = l.labelAt === 'end' ? right - 140 : (x1 + x2) / 2 - 20;
        queueLabel(l.label, cx, y - 14, l.color, l.priority ?? 60, l.labelBg);
      }
    }

    flushLabels();

    // قطع مائلة بين نقطتين (سعر، شمعة): ساقا الصعود والنزول
    for (const g of this.overlays.segments || []) {
      const x1 = this._x(g.fromIndex);
      const x2 = this._x(g.toIndex);
      const y1 = this._y(g.fromPrice);
      const y2 = this._y(g.toPrice);
      if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
      ctx.save();
      ctx.strokeStyle = g.color || 'rgba(148,163,184,.7)';
      ctx.lineWidth = g.width || 1.4;
      ctx.setLineDash(g.dashed ? [5, 4] : []);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // تسميات حرة عند شمعة/سعر محدد
    for (const t of this.overlays.labels) {
      const x = this._x(t.index);
      const y0 = this._y(t.price);
      if (x == null || y0 == null) continue;
      const y = y0 + (t.dy || 0);
      ctx.save();
      ctx.font = '600 10px "IBM Plex Sans Arabic", sans-serif';
      // الصفحة RTL فيرث الكانفس اتجاهها، وعندها «start» تعني اليمين ويختلط ترتيب الأرقام والرموز.
      // التسمية أرقام ورموز فنرسمها يسار→يمين من حافتها اليسرى.
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      const tw = ctx.measureText(t.text).width;
      // تبقى الشريحة داخل منطقة الرسم: عند آخر شمعة كانت تُقصّ تحت محور السعر
      const cx = Math.min(Math.max(x, tw / 2 + 6), right - tw / 2 - 6);
      ctx.fillStyle = t.bg || 'rgba(37,99,235,.9)';
      ctx.fillRect(cx - tw / 2 - 5, y - 8, tw + 10, 16);
      ctx.fillStyle = t.color || '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.text, cx - tw / 2, y);
      ctx.restore();
    }
  }

  /**
   * المدى المتوقع (range.js): قمع مظلل من آخر شمعة إلى 20 جلسة قدّام، وخط الوسط منقّط.
   * cone = { index, path: [{ j, lo, mid, hi }] }
   */
  _drawCone(ctx, right, queueLabel) {
    const C = this.overlays.cone;
    if (!C?.path?.length) return;
    const dark = this.theme === 'dark';
    const ink = dark ? '148,170,255' : '41,98,255';
    const pts = C.path
      .map((p) => ({ x: this._x(C.index + p.j), lo: this._y(p.lo), mid: this._y(p.mid), hi: this._y(p.hi) }))
      .filter((p) => p.x != null && p.lo != null && p.hi != null);
    if (pts.length < 2 || pts[0].x > right) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, right, this.overlayCanvas.height);
    ctx.clip();
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.hi) : ctx.moveTo(p.x, p.hi)));
    [...pts].reverse().forEach((p) => ctx.lineTo(p.x, p.lo));
    ctx.closePath();
    ctx.fillStyle = `rgba(${ink},.10)`;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(${ink},.65)`;
    for (const k of ['hi', 'lo']) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p[k]) : ctx.moveTo(p.x, p[k])));
      ctx.stroke();
    }
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.mid) : ctx.moveTo(p.x, p.mid)));
    ctx.stroke();
    ctx.restore();
    const end = pts[pts.length - 1];
    if (end.x > right + 2) return; // آخر القمع خارج الشاشة: لا يُكتب رقمه في غير موضعه
    const e = C.path[C.path.length - 1];
    const price = (v) => v.toFixed(Math.abs(v) < 1 ? 3 : Math.abs(v) < 100 ? 2 : 1);
    const color = dark ? '#b9c6ff' : '#2450c8';
    queueLabel(price(e.hi), end.x - 34, end.hi - 15, color, 5);
    queueLabel(price(e.lo), end.x - 34, end.lo + 3, color, 5);
  }

  /**
   * رسمة الترند (trendlines.js): قناة مظللة بخط وسط منقّط، قناة قصيرة ملوّنة، خط الترند العكسي،
   * ومستويات أفقية. كلها تمتد إلى ما بعد آخر شمعة حتى طرف الرسم.
   */
  _drawTrendlines(ctx, right, h, queueLabel) {
    const T = this.overlays.drawing;
    if (!T || !this.bars?.length) return;
    const dark = this.theme === 'dark';
    const main = dark ? '#e5e9f0' : '#2962ff';
    h -= this.priceChart.timeScale().height?.() || 0; // لا رسم فوق شريط التواريخ
    const last = this.bars.length - 1;
    const edge = this.priceChart.timeScale().coordinateToLogical(right);
    const end = Math.max(last, edge ?? last);
    const price = (v) => v.toFixed(Math.abs(v) < 1 ? 3 : 2);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, right, h);
    ctx.clip();
    ctx.lineJoin = 'round';

    const line = (f, a, b, color, width, dash = []) => {
      const pts = [this._x(a), this._y(f(a)), this._x(b), this._y(f(b))];
      if (pts.some((v) => v == null)) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      ctx.lineTo(pts[2], pts[3]);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const fill = (c, a, b, color) => {
      const q = [[a, c.upper], [b, c.upper], [b, c.lower], [a, c.lower]].map(([i, f]) => [this._x(i), this._y(f(i))]);
      if (q.some(([x, y]) => x == null || y == null)) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      q.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    };

    // المستويات أولًا: خطوط رفيعة خلف القنوات (أسعارها على المحور)
    for (const l of T.levels || []) {
      const c = l.side === 'support' ? (dark ? 'rgba(77,132,255,.8)' : 'rgba(41,98,255,.55)') : dark ? 'rgba(226,92,100,.8)' : 'rgba(207,95,102,.65)';
      line(() => l.price, l.from, end, c, 1.1);
    }

    if (T.main) {
      fill(T.main, T.main.from, end, dark ? 'rgba(200,206,220,.13)' : 'rgba(41,98,255,.055)');
      line(T.main.upper, T.main.from, end, main, 2);
      line(T.main.lower, T.main.from, end, main, 2);
      line(T.main.mid, T.main.from, end, dark ? 'rgba(229,233,240,.75)' : 'rgba(41,98,255,.55)', 1, [5, 5]);
      // التسمية عند أول ما يظهر من القناة، والرقم سعر الخط عند آخر شمعة
      const at = Math.max(T.main.from, this.priceChart.timeScale().coordinateToLogical(8) ?? 0);
      const x = this._x(at) ?? 8;
      queueLabel(`سقف القناة ${price(T.main.now.upper)}`, x, (this._y(T.main.upper(at)) ?? 0) - 17, main, 12);
      queueLabel(`قاع القناة ${price(T.main.now.lower)}`, x, Math.min((this._y(T.main.lower(at)) ?? 0) + 5, h - 18), main, 12);
    }
    if (T.short) {
      const rgb = T.short.dir === 'down' ? '207,95,102' : T.short.dir === 'up' ? '34,160,90' : '138,143,163';
      const stop = Math.min(end, last + Math.round((last - T.short.from) * 0.45));
      fill(T.short, T.short.from, stop, `rgba(${rgb},.1)`);
      line(T.short.upper, T.short.from, stop, `rgba(${rgb},.95)`, 1.6);
      line(T.short.lower, T.short.from, stop, `rgba(${rgb},.95)`, 1.6);
      line(T.short.mid, T.short.from, stop, `rgba(${rgb},.7)`, 1, [4, 4]);
    }
    if (T.counter) {
      const c = T.counter;
      // المكسور البعيد عن السعر ينتهي بعد كسره بقليل، والقريب يمتد لأن السعر قد يعيد اختباره
      const stop = c.brokenAt != null && !c.near ? Math.min(end, c.brokenAt + Math.round((c.brokenAt - c.from) * 0.25)) : end;
      line(c.at, c.from, stop, '#f59e0b', 1.8);
    }
    ctx.restore();
  }

  /** داخل منطقة الشراء والبيع: شريط أخضر بطول نسبة الشراء، وتحته أحمر بطول نسبة البيع */
  _drawFlow(f, x1, x2, top, height, queueLabel) {
    const ctx = this.ctx;
    // رؤية واسعة: الشموع رفيعة والنص الطويل يحجب آخرها، فيُختصر ويوضع في الفراغ بعد آخر شمعة
    const wide = (this.priceChart.timeScale().options().barSpacing ?? 8) < 4;
    const lastX = this._x(this.bars.length - 1) ?? x1;
    const w = wide ? Math.max(12, x2 - Math.max(x1, lastX + 3)) : Math.min(x2 - x1, 120);
    const half = height / 2;
    ctx.fillStyle = 'rgba(23,178,106,.32)';
    ctx.fillRect(x2 - (w * f.buyPct) / 100, top, (w * f.buyPct) / 100, half);
    ctx.fillStyle = 'rgba(201,96,102,.32)';
    ctx.fillRect(x2 - (w * (100 - f.buyPct)) / 100, top + half, (w * (100 - f.buyPct)) / 100, half);
    const buy = Math.round(f.buyPct);
    const color = f.buyers ? 'rgba(23,178,106,1)' : 'rgba(201,96,102,1)';
    const y = top + height / 2 - 7;
    // العزل يُبقي ٪ بجوار رقمها داخل النص العربي
    if (wide) queueLabel(f.buyers ? `شراء \u2066${buy}٪\u2069` : `بيع \u2066${100 - buy}٪\u2069`, x2, y, color, 15);
    else queueLabel(`شراء ${buy}٪ · بيع ${100 - buy}٪ · صافي ${f.buyers ? 'شراء' : 'بيع'} ${f.net}`, x2 - 175, y, color, 15);
  }

  /* ---------------------------------------------------------- */
  /* المزامنة بين النوافذ                                         */
  /* ---------------------------------------------------------- */

  /* النافذة التي يلمسها المستخدم وحدها تقود البقية. قبلها كان أي تغيّر تلقائي في نافذة فرعية
   * (تمدّد حاويتها عند إنشائها) يزحزح نافذة السعر عن المدى المطلوب. */
  _wireSync(chart, el = this.containers.price) {
    const lead = () => { this._lead = chart; };
    for (const ev of ['pointerdown', 'pointerenter', 'touchstart', 'wheel']) el.addEventListener(ev, lead, { passive: true, capture: true });
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (this.syncing || !range || (this._lead ?? this.priceChart) !== chart) return;
      this.syncing = true;
      this.allCharts().forEach((c) => {
        if (c !== chart) c.timeScale().setVisibleLogicalRange(range);
      });
      this.syncing = false;
    });
  }

  _wireCrosshair() {
    this.priceChart.subscribeCrosshairMove((param) => {
      if (this.onCrosshair) this.onCrosshair(param);
    });
  }

  allCharts() {
    return [this.priceChart, ...[...this.subPanes.values()].map((p) => p.chart)];
  }

  /* ---------------------------------------------------------- */
  /* البيانات                                                     */
  /* ---------------------------------------------------------- */

  /**
   * @param focusLast عدد الشموع المعروضة ابتداءً — أوضح بكثير من عرض
   *                  السلسلة كاملة، خاصة على شاشة الهاتف.
   * @param follow    إعادة التشغيل: آخر شمعة تبقى في مكانها على الشاشة ويتحرك الشارت معها
   */
  setBars(bars, { keepView = false, follow = false, focusLast = 120, ahead = 4 } = {}) {
    const prevLast = this.bars.length - 1;
    this.bars = bars;
    this._lead = this.priceChart;
    const data = bars.map((b) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
    }));
    let range = keepView || follow ? this._nextRange ?? this.priceChart.timeScale().getVisibleLogicalRange() : null;
    if (range && follow) range = followRange(range, prevLast, bars.length - 1);
    this.candles.setData(data);
    if (range) {
      this._setRange(range);
      this._pendingFocus = null;
    } else if (focusLast && bars.length > focusLast) {
      this._pendingFocus = focusLast;
      this._pendingAhead = ahead;
      this._applyFocus();
    } else {
      this.priceChart.timeScale().fitContent();
      this._pendingFocus = null;
    }
  }

  /**
   * يضبط المدى المعروض. تُستدعى أيضًا بعد تمدّد الحاوية: لو ضُبط المدى
   * والحاوية ما زالت بلا عرض (عند أول رسم أو بعد دوران الجهاز) تهبط
   * مسافة الشمعة إلى حدّها الأدنى، فإذا اتّسعت الحاوية بعدها امتد المدى
   * إلى مئات الشموع المتكدّسة في طرف الشاشة.
   */
  _applyFocus(retries = 0) {
    const f = this._pendingFocus;
    if (!f || this.bars.length <= f) return;
    this.priceChart
      .timeScale()
      .setVisibleLogicalRange({ from: this.bars.length - f, to: this.bars.length + (this._pendingAhead ?? 4) });
    if (this.containers.price.clientWidth < 120 && retries < 20) {
      requestAnimationFrame(() => this._applyFocus(retries + 1));
    }
  }

  /**
   * المكتبة تطبّق المدى في الإطار التالي لا فورًا، فلو تحرّكت شمعتان في الإطار نفسه (سحب الشريط)
   * لقرأنا مدى قديمًا. لذلك نتذكّر المطلوب حتى يُطبَّق.
   */
  _setRange(range) {
    this._nextRange = range;
    this.syncing = true;
    this.allCharts().forEach((c) => c.timeScale().setVisibleLogicalRange(range));
    this.syncing = false;
    requestAnimationFrame(() => {
      if (this._nextRange === range) this._nextRange = null;
    });
  }

  /**
   * إعادة التشغيل: المؤشرات مرسومة على التاريخ كله، وتُقصّ هنا عند آخر شمعة معروضة — كل مؤشر منها
   * يُحسب من الماضي وحده فقيمته لا تتغيّر بالقصّ. إعادة بنائها مع كل شمعة كانت ستومض.
   */
  cutIndicators(time) {
    const cut = (s, full) => s.setData(full.filter((p) => p.time <= time));
    const saved = (s) => {
      if (!this._fullData.has(s)) this._fullData.set(s, s.data());
      return this._fullData.get(s);
    };
    this.overlaySeries.forEach((s) => cut(s, saved(s)));
    this.subPanes.forEach((p) => {
      cut(p.axis, p.times);
      p.series.forEach((s) => cut(s, saved(s)));
    });
  }

  /** تحديث آخر شمعة فقط (مفيد في وضع إعادة التشغيل والتحديث الحي) */
  updateLast(bar) {
    this.candles.update({
      time: bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    });
  }

  /* ---------------------------------------------------------- */
  /* مؤشرات على نافذة السعر                                       */
  /* ---------------------------------------------------------- */

  clearPriceOverlays() {
    this.overlaySeries.forEach((s) => this.priceChart.removeSeries(s));
    this.overlaySeries.clear();
  }

  /**
   * الأحجام داخل نافذة السعر لا في نافذة مستقلّة.
   *
   * النافذة المستقلّة كانت تكلّف من ارتفاع الرسم ما يكلّفه أي مؤشر آخر،
   * فتُزاحم الشموع وتُخفى أول ما يضيق الارتفاع — والأحجام ليست مؤشرًا
   * اختياريًا كبقيّتها بل جزء من قراءة الشمعة نفسها. فتُرسم على مقياس
   * سعري خاص بها مثبّت في الخُمس الأسفل، لا يظهر على المحور ولا يزاحم
   * مقياس السعر.
   */
  addVolumeOverlay(bars) {
    const s = this.priceChart.addHistogramSeries({
      priceScaleId: 'vol',
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: 'volume' },
    });
    this.priceChart.priceScale('vol').applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      visible: false,
    });

    /* اللون من الإغلاق مقارنًا بإغلاق أمس، لا من الافتتاح: افتتاح
     * البورصة المصرية مصطنع — يساوي إغلاق الأمس في ٩٨٪ من الجلسات —
     * فتلوين الأحجام به كان يرسم ألوانًا لا معنى لها. */
    s.setData(
      bars.map((b, i) => {
        const prev = i ? bars[i - 1].close : b.close;
        return {
          time: b.time,
          value: b.volume || 0,
          color: b.close >= prev ? 'rgba(23,178,106,.45)' : 'rgba(201,96,102,.45)',
        };
      })
    );
    this.overlaySeries.set('volume', s);

    // متوسط الأحجام: يميّز الجلسة ذات الحجم غير المعتاد من العادية
    const vma = I.sma(bars.map((b) => b.volume || 0), 20);
    const line = this.priceChart.addLineSeries({
      priceScaleId: 'vol',
      color: 'rgba(240,163,60,.85)',
      lineWidth: 1.2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    line.setData(bars.map((b, i) => ({ time: b.time, value: vma[i] })).filter((p) => p.value != null));
    this.overlaySeries.set('volumeMa', line);
    return s;
  }

  addLineOverlay(id, values, color, width = 1.4, dashed = false) {
    const s = this.priceChart.addLineSeries({
      color,
      lineWidth: width,
      priceLineVisible: false,
      lastValueVisible: false,
      lineStyle: dashed ? 2 : 0,
      crosshairMarkerVisible: false,
    });
    s.setData(
      this.indicatorBars
        .map((b, i) => ({ time: b.time, value: values[i] }))
        .filter((p) => p.value != null)
    );
    this.overlaySeries.set(id, s);
    return s;
  }

  /* ---------------------------------------------------------- */
  /* النوافذ الفرعية                                              */
  /* ---------------------------------------------------------- */

  clearSubPanes() {
    this._lead = this.priceChart;
    this.subPanes.forEach((p) => {
      p.ro?.disconnect();
      p.chart.remove();
      p.el.remove();
    });
    this.subPanes.clear();
  }

  addSubPane(id, title, height = 110) {
    const wrap = document.createElement('div');
    wrap.className = 'sub-pane';
    wrap.style.height = height + 'px';
    const label = document.createElement('span');
    label.className = 'pane-title';
    label.textContent = title;
    wrap.appendChild(label);
    this.containers.subs.appendChild(wrap);

    const chart = LWC.createChart(wrap, {
      ...baseOptions(this.theme),
      autoSize: true,
      timeScale: { ...baseOptions(this.theme).timeScale, visible: false },
      rightPriceScale: {
        borderColor: THEMES[this.theme].border,
        // النوافذ الفرعية قصيرة أصلًا، فهامشها أضيق ليبقى الرسم مقروءًا
        scaleMargins: { top: 0.14, bottom: 0.06 },
      },
      handleScroll: true,
      handleScale: true,
    });
    this._wireSync(chart, wrap);
    // كل الشموع في محور الزمن، حتى التي لا قيمة للمؤشر عندها: وإلا اختلف ترقيم الشموع عن نافذة السعر
    const times = this.indicatorBars.map((b) => ({ time: b.time }));
    const axis = chart.addLineSeries({ priceLineVisible: false, lastValueVisible: false });
    axis.setData(times);
    const pane = { chart, el: wrap, series: [], axis, times };
    this.subPanes.set(id, pane);
    pane.ro = new ResizeObserver(() => requestAnimationFrame(() => this._alignPane(pane)));
    pane.ro.observe(wrap);

    // مزامنة فورية مع النافذة الرئيسية
    this._alignPane(pane);
    return pane;
  }

  /** يضع نافذة فرعية على مدى نافذة السعر نفسه */
  _alignPane(pane) {
    if (![...this.subPanes.values()].includes(pane)) return; // أُزيلت قبل أن يصل القياس
    const r = this._nextRange ?? this.priceChart.timeScale().getVisibleLogicalRange();
    if (r) pane.chart.timeScale().setVisibleLogicalRange(r);
  }

  /* ---------------------------------------------------------- */
  /* خطوط الأسعار (خطة التداول)                                   */
  /* ---------------------------------------------------------- */

  clearPriceLines() {
    this.priceLines.forEach((l) => this.candles.removePriceLine(l));
    this.priceLines = [];
  }

  addPriceLine({ price, color, title, dashed = true, width = 1, lineVisible = true }) {
    if (price == null || !isFinite(price)) return null;
    const line = this.candles.createPriceLine({
      price,
      color,
      lineWidth: width,
      lineStyle: dashed ? 2 : 0,
      axisLabelVisible: true,
      lineVisible,
      title,
    });
    this.priceLines.push(line);
    return line;
  }

  setMarkers(markers) {
    this.candles.setMarkers(markers);
  }

  /* ---------------------------------------------------------- */

  setTheme(theme) {
    this.theme = theme;
    const t = THEMES[theme];
    const opts = baseOptions(theme);
    this.priceChart.applyOptions(opts);
    this.candles.applyOptions({
      upColor: t.up,
      downColor: t.down,
      borderUpColor: t.up,
      borderDownColor: t.down,
      wickUpColor: t.up,
      wickDownColor: t.down,
    });
    this.subPanes.forEach((p) =>
      p.chart.applyOptions({ ...opts, timeScale: { ...opts.timeScale, visible: false } })
    );
    this.drawOverlay();
  }

  fit() {
    this.priceChart.timeScale().fitContent();
  }
}

/* ------------------------------------------------------------------ */
/* بناء النوافذ الفرعية حسب المؤشرات المفعّلة                           */
/* ------------------------------------------------------------------ */

export function renderSubPanes(cm, bars, active) {
  cm.clearSubPanes();
  cm.indicatorBars = bars;
  const t = THEMES[cm.theme];

  // على الهاتف المساحة ضيقة: نكتفي بأول نافذتين فرعيتين وبارتفاع أقل،
  // حتى تبقى نافذة السعر هي الأكبر.
  const narrow = window.innerWidth <= 1100;
  // الارتفاع هو ما يحدّد عدد النوافذ، لا العرض: الهاتف أفقيًا شاشة
  // عريضة لكنها قصيرة، وحشوها بنوافذ يخنق الرسم.
  const vh = window.innerHeight;
  // الأحجام ليست من هذه القائمة: تُرسم داخل نافذة السعر نفسها
  // «التجميع» أولًا: من شغّله يريد أن يراه، ولا قراءة له إلا على اليومي لأسهم البورصة المصرية
  const order = ['accum', 'liquidity', 'obv', 'mfi', 'rsi', 'macd', 'wt'];
  const wanted = order.filter((id) => active.has(id) && (id !== 'accum' || cm.accum?.length));

  /* عدد النوافذ يتبع الارتفاع المتاح لا رغبة المستخدم وحدها.
   *
   * أربع نوافذ في شاشة قصيرة تعني خمسين بكسلًا للواحدة — لا تُقرأ، وقد
   * خنقت الرسم في الطريق. فالأفضل نوافذ أقلّ بارتفاع كافٍ: ما لا يسعه
   * الارتفاع يُخفى ويُقال للمستخدم أنه أُخفي، لا يُحشر فيضيع ويُضيّع. */
  const areaEl0 = cm.containers.price.parentElement;
  const areaH0 = areaEl0 ? areaEl0.clientHeight : vh * 0.7;
  const roomFor =
    areaH0 < 380 ? 0 : areaH0 < 520 ? 1 : areaH0 < 700 ? 2 : areaH0 < 900 ? 3 : 4;
  const maxPanes = narrow ? Math.min(roomFor, vh >= 760 ? 2 : 1) : roomFor;

  const shown = new Set(wanted.slice(0, maxPanes));
  cm.hiddenPanes = wanted.slice(maxPanes);

  /* ------------------------------------------------------------------
   * ارتفاع النوافذ الفرعية نسبيّ لا ثابت.
   *
   * كان لكل نافذة ارتفاع مكتوب بالبكسل، فكانت تأكل من شاشة اللابتوب
   * القصيرة (768 بكسل) ما تأكله من شاشة ضعف طولها: نافذتان بـ187 بكسل
   * تعني أن نافذة السعر لا تنال إلا ٦٢٪ من الشاشة. الآن تأخذ النوافذ
   * مجتمعةً ربع مساحة الرسم على الأكثر، وتتقلّص على الشاشات القصيرة
   * بدل أن تخنق الرسم.
   * ---------------------------------------------------------------- */
  const areaH = areaH0;
  const count = shown.size;
  // الرسم يأخذ الأغلبية دائمًا: النوافذ مجتمعةً لا تتجاوز خُمس المساحة
  const budget = areaH * (narrow ? 0.24 : 0.2);
  const per = count ? Math.max(70, Math.min(118, Math.round(budget / count))) : 0;
  // الوسيطة الباقية تحدّد النسبة بين النوافذ: نافذة أطلبُ للمساحة تأخذ أكثر
  const h = (full) => Math.round(per * (full / 95));

  /* التجميع والتصريف (accum.js): ارتفاع العمود ضغط الشراء 0–100، ولونه الحالة */
  if (shown.has('accum')) {
    const pane = cm.addSubPane('accum', 'ضغط الشراء — أخضر تجميع، أحمر تصريف', h(100));
    const color = { accum: 'rgba(23,178,106,.85)', dist: 'rgba(214,72,82,.9)', crowded: 'rgba(224,160,40,.8)', none: cm.theme === 'dark' ? 'rgba(148,163,184,.35)' : 'rgba(120,132,155,.35)' };
    pane.chart.applyOptions({ localization: { priceFormatter: (v) => v.toFixed(0) } });
    const hist = pane.chart.addHistogramSeries({ priceLineVisible: false, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
    hist.setData(cm.accum.map((r) => ({ time: r.time, value: r.flow, color: color[r.zone] })));
    [33, 67].forEach((lvl) => hist.createPriceLine({ price: lvl, color: t.border, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }));
    pane.series.push(hist);
  }

  /* السيولة: قيمة التداول لكل شمعة ومتوسطها — يرى المتداول فورًا
     إن كانت الأموال تتدفّق على الأداة أم تنسحب منها */
  if (shown.has('liquidity')) {
    const unit = turnoverUnit(cm.symbol);
    const pane = cm.addSubPane(
      'liquidity',
      unit === 'currency' ? 'السيولة — قيمة التداول' : 'السيولة — عدد العقود',
      h(92)
    );
    const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    pane.chart.applyOptions({ localization: { priceFormatter: (v) => compact.format(v) } });

    const activity = unit === 'currency' ? turnoverSeries(bars) : bars.map((b) => b.volume || 0);
    const hist = pane.chart.addHistogramSeries({ priceLineVisible: false });
    hist.setData(
      bars.map((b, i) => ({
        time: b.time,
        value: activity[i],
        color: b.close >= b.open ? 'rgba(23,178,106,.6)' : 'rgba(201,96,102,.6)',
      }))
    );
    const avg = I.sma(activity, 20);
    const line = pane.chart.addLineSeries({
      color: '#e0b341',
      lineWidth: 1.6,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    line.setData(bars.map((b, i) => ({ time: b.time, value: avg[i] })).filter((p) => p.value != null));
    pane.series.push(hist, line);
  }

  /* الرصيد الحجمي التراكمي: اتجاهه يكشف التجميع أو التصريف */
  if (shown.has('obv')) {
    const pane = cm.addSubPane('obv', 'تدفّق السيولة التراكمي (OBV)', h(88));
    const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    pane.chart.applyOptions({ localization: { priceFormatter: (v) => compact.format(v) } });
    const vals = obv(bars);
    const line = pane.chart.addLineSeries({ color: '#38bdf8', lineWidth: 1.8, priceLineVisible: false });
    line.setData(bars.map((b, i) => ({ time: b.time, value: vals[i] })));
    pane.series.push(line);
  }

  /* مؤشر تدفّق الأموال: مثل RSI لكنه موزون بالحجم */
  if (shown.has('mfi')) {
    const pane = cm.addSubPane('mfi', 'مؤشر تدفّق الأموال (MFI)', h(90));
    const vals = moneyFlowIndex(bars, 14);
    const line = pane.chart.addLineSeries({ color: '#34d399', lineWidth: 1.6, priceLineVisible: false });
    line.setData(bars.map((b, i) => ({ time: b.time, value: vals[i] })).filter((p) => p.value != null));
    [20, 50, 80].forEach((lvl) =>
      line.createPriceLine({
        price: lvl,
        color: lvl === 50 ? t.border : '#34d39955',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: false,
      })
    );
    pane.series.push(line);
  }


  if (shown.has('rsi')) {
    const pane = cm.addSubPane('rsi', 'RSI 14', h(95));
    const vals = I.rsi(I.closes(bars), 14);
    const line = pane.chart.addLineSeries({ color: '#8b5cf6', lineWidth: 1.6, priceLineVisible: false });
    // متوسط المؤشر (14): تقاطعه مع الخط يوضّح انعطاف الزخم
    const avg = pane.chart.addLineSeries({ color: '#eab308', lineWidth: 1.4, priceLineVisible: false });
    line.setData(bars.map((b, i) => ({ time: b.time, value: vals[i] })).filter((p) => p.value != null));
    [30, 50, 70].forEach((lvl) =>
      line.createPriceLine({
        price: lvl,
        color: lvl === 50 ? t.border : '#8b5cf655',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: false,
      })
    );
    const from = vals.findIndex((v) => v != null);
    if (from >= 0) {
      const m = I.sma(vals.slice(from), 14);
      avg.setData(bars.slice(from).map((b, i) => ({ time: b.time, value: m[i] })).filter((p) => p.value != null));
    }
    pane.series.push(line, avg);
  }

  if (shown.has('macd')) {
    const pane = cm.addSubPane('macd', 'MACD 12/26/9', h(100));
    const m = I.macd(I.closes(bars));
    const hist = pane.chart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
    hist.setData(
      bars
        .map((b, i) => ({
          time: b.time,
          value: m.hist[i],
          color: (m.hist[i] ?? 0) >= 0 ? 'rgba(23,178,106,.6)' : 'rgba(201,96,102,.6)',
        }))
        .filter((p) => p.value != null)
    );
    const l1 = pane.chart.addLineSeries({ color: '#2563eb', lineWidth: 1.4, priceLineVisible: false });
    l1.setData(bars.map((b, i) => ({ time: b.time, value: m.line[i] })).filter((p) => p.value != null));
    const l2 = pane.chart.addLineSeries({ color: '#f59e0b', lineWidth: 1.4, priceLineVisible: false });
    l2.setData(bars.map((b, i) => ({ time: b.time, value: m.signal[i] })).filter((p) => p.value != null));
    pane.series.push(hist, l1, l2);
  }

  if (shown.has('wt')) {
    const pane = cm.addSubPane('wt', 'WaveTrend', h(95));
    const { wt1, wt2 } = I.waveTrend(bars);
    const l1 = pane.chart.addLineSeries({ color: '#22d3ee', lineWidth: 1.6, priceLineVisible: false });
    l1.setData(bars.map((b, i) => ({ time: b.time, value: wt1[i] })).filter((p) => p.value != null));
    const l2 = pane.chart.addLineSeries({ color: '#f97316', lineWidth: 1.4, priceLineVisible: false });
    l2.setData(bars.map((b, i) => ({ time: b.time, value: wt2[i] })).filter((p) => p.value != null));
    [-60, 0, 60].forEach((lvl) =>
      l1.createPriceLine({
        price: lvl,
        color: lvl === 0 ? t.border : '#22d3ee44',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: false,
      })
    );
    pane.series.push(l1, l2);
  }
}

/* ------------------------------------------------------------------ */
/* مؤشرات نافذة السعر                                                  */
/* ------------------------------------------------------------------ */

/* الترند يُحسب لكل سهم دائمًا ليظهر في التقرير، ورسمه على الشارت
 * مؤشّر يُطفأ ويُشعل كبقية المؤشرات — وهو مُشعل افتراضيًا. */
export function renderTrendOverlay(cm, bars, active, { timeframe = '1d' } = {}) {
  cm.setTrend(
    computeTrend(bars, { window: Math.min(160, bars.length), barsPerMonth: BARS_PER_MONTH[timeframe] ?? 21 }),
    active.has('trend')
  );
}

export function renderPriceOverlays(cm, bars, active, { timeframe = '1d' } = {}) {
  cm.clearPriceOverlays();
  cm.indicatorBars = bars;
  const cl = I.closes(bars);

  renderTrendOverlay(cm, bars, active, { timeframe });
  /* الرسم نفسه يتم على الطبقة الإضافية لا بخطوط سلسلة، لأن القناة تحتاج
   * تظليلًا بين حدّين وتسميةً عند طرفها — وكلاهما غير ممكن بخط سلسلة. */
  if (active.has('ema20')) cm.addLineOverlay('ema20', I.ema(cl, 20), '#2bb673');
  if (active.has('ema50')) cm.addLineOverlay('ema50', I.ema(cl, 50), '#f0a33c');
  if (active.has('ema200')) cm.addLineOverlay('ema200', I.ema(cl, 200), '#e05c5c', 1.6);
  if (active.has('bb')) {
    const bb = I.bollinger(cl, 20, 2);
    cm.addLineOverlay('bbU', bb.upper, 'rgba(138,143,163,.75)', 1);
    cm.addLineOverlay('bbM', bb.mid, 'rgba(138,143,163,.45)', 1, true);
    cm.addLineOverlay('bbL', bb.lower, 'rgba(138,143,163,.75)', 1);
  }
  if (active.has('vwap')) cm.addLineOverlay('vwap', I.vwap(bars, true), '#a78bfa', 1.5);
  if (active.has('volume')) cm.addVolumeOverlay(bars);
}
