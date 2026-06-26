/**
 * Pure-Canvas word cloud renderer — no external library needed.
 *
 * Layout: Archimedean spiral placement + per-pixel collision detection.
 * Colors:  top word → #ED3743 (vivid red),  bottom word → #FFFFFF (white)
 *          intermediate words get a linear interpolation in RGB space.
 */
class WordCloud {
  /**
   * @param {string} canvasId
   * @param {object} [options]
   * @param {number} [options.maxWords=50]
   * @param {string} [options.colorTop='#761800']
   * @param {string} [options.colorBottom='#FFFFFF']
   * @param {string} [options.bgColor='#000000']
   * @param {number} [options.fontMin=12]
   * @param {number} [options.fontMax=72]
   */
  constructor(canvasId, options) {
    /** @type {HTMLCanvasElement|null} */
    this._canvas = document.getElementById(canvasId);
    this._opts = Object.assign({
      maxWords: 50,
      colorTop: '#ED3743',
      colorBottom: '#FFFFFF',
      bgColor: '#000000',
      fontMin: 12,
      fontMax: 72,
    }, options);

    this._ctx = this._canvas ? this._canvas.getContext('2d') : null;
    this._placed = [];       // { x, y, w, h } bounding rects
    this._imgData = null;    // ImageData for pixel-level collision (will be created on first use)
  }

  /**
   * Update background color (for theme switching).
   * @param {string} color - hex color string
   */
  setBgColor(color) {
    this._opts.bgColor = color;
  }

  /**
   * Render a word cloud from {word, count} data.
   * @param {Array<{word: string, count: number}>} words
   */
  render(words) {
    if (!this._ctx || !this._canvas) return;

    const ctx = this._ctx;
    const w = this._canvas.width  = this._canvas.offsetWidth;
    const h = this._canvas.height = this._canvas.offsetHeight;
    if (w === 0 || h === 0) { setTimeout(() => this.render(words), 200); return; }

    // ── 1. Prepare word list: sort, cap, scale ──
    const sorted = words.slice().sort((a, b) => b.count - a.count).slice(0, this._opts.maxWords);
    if (sorted.length === 0) return;

    const maxCount = sorted[0].count;
    const minCount = sorted[sorted.length - 1].count;
    const range = maxCount - minCount || 1;

    // ── 2. Draw background ──
    ctx.fillStyle = this._opts.bgColor;
    ctx.fillRect(0, 0, w, h);

    // ── 3. Reset collision data ──
    this._placed = [];
    // Use an offscreen array for pixel occupancy check.
    // We'll do a simpler approach: maintain a Set of occupied pixel positions.
    // For performance with large canvas, use a typed array bitmask.
    this._occupied = new Uint8Array(w * h);

    // ── 4. Place words ──
    const centerX = w / 2;
    const centerY = h / 2;
    const maxRadius = Math.min(w, h) * 0.7;

    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i];
      const t = (item.count - minCount) / range;  // 0 (coldest) → 1 (hottest)
      const fontSize = this._opts.fontMin + (this._opts.fontMax - this._opts.fontMin) * t;
      const color = this._interpColor(
        this._opts.colorBottom,   // white  (t=0)
        this._opts.colorTop,      // orange (t=1)
        t
      );

      // Measure text bounds at this font
      ctx.font = 'bold ' + fontSize + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
      const metrics = ctx.measureText(item.word);
      const tw = Math.ceil(metrics.width) + 6;   // padding
      const th = Math.ceil(fontSize * 1.3) + 2;

      // Spiral placement from center outward
      const pos = this._findPlace(tw, th, centerX, centerY, maxRadius);
      if (!pos) continue; // no room

      // Draw text
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(item.word, pos.x + 3, pos.y + 1);

      // Mark occupied region
      this._markOccupied(Math.floor(pos.x), Math.floor(pos.y), tw, th, w);
      this._placed.push({ x: pos.x, y: pos.y, w: tw, h: th });
    }
  }

  // ── Spiral layout ──

  _findPlace(tw, th, cx, cy, maxR) {
    const w = this._canvas.width;
    const h = this._canvas.height;

    // Try center first
    if (tw <= w && th <= h) {
      const x = cx - tw / 2;
      const y = cy - th / 2;
      if (this._checkFit(x, y, tw, th, w)) return { x, y };
    }

    // Archimedean spiral: r = a + b * theta
    const a = 0;
    const b = 1.5;
    const dTheta = 0.3;
    const maxSteps = 2000;

    for (let step = 0; step < maxSteps; step++) {
      const theta = step * dTheta;
      const r = a + b * theta;
      if (r > maxR) break;

      const x = cx + r * Math.cos(theta) - tw / 2;
      const y = cy + r * Math.sin(theta) - th / 2;
      if (x < 0 || y < 0 || x + tw > w || y + th > h) continue;
      if (this._checkFit(x, y, tw, th, w)) return { x, y };
    }

    return null;
  }

  _checkFit(x, y, tw, th, canvasW) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iw = Math.ceil(tw);
    const ih = Math.ceil(th);

    // First check bounding-box overlap with placed rects (quick reject)
    for (const r of this._placed) {
      if (
        ix < r.x + r.w &&
        ix + iw > r.x &&
        iy < r.y + r.h &&
        iy + ih > r.y
      ) {
        // Bounding boxes overlap — do pixel-level check
        return this._checkPixels(ix, iy, iw, ih, canvasW);
      }
    }
    // No bounding-box overlap → safe to place
    return true;
  }

  _checkPixels(x, y, tw, th, canvasW) {
    for (let row = y; row < y + th; row++) {
      if (row < 0 || row >= this._canvas.height) continue;
      const base = row * canvasW;
      for (let col = x; col < x + tw; col++) {
        if (col < 0 || col >= canvasW) return false;
        if (this._occupied[base + col]) return false;
      }
    }
    return true;
  }

  _markOccupied(x, y, tw, th, canvasW) {
    for (let row = y; row < y + th; row++) {
      if (row < 0 || row >= this._canvas.height) continue;
      const base = row * canvasW;
      for (let col = x; col < x + tw; col++) {
        if (col >= 0 && col < canvasW) {
          this._occupied[base + col] = 1;
        }
      }
    }
  }

  /**
   * Linear interpolation between two hex colors.
   */
  _interpColor(hexA, hexB, t) {
    const a = this._hex2rgb(hexA);
    const b = this._hex2rgb(hexB);
    const r = Math.round(a.r + (b.r - a.r) * t);
    const g = Math.round(a.g + (b.g - a.g) * t);
    const bl = Math.round(a.b + (b.b - a.b) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  _hex2rgb(hex) {
    const h = hex.replace('#', '');
    return {
      r: parseInt(h.substring(0, 2), 16),
      g: parseInt(h.substring(2, 4), 16),
      b: parseInt(h.substring(4, 6), 16),
    };
  }
}
