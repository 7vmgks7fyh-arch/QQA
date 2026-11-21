// plugins/group-timeline/longshot/canvas.js
// ─────────────────────────────────────────────────────────────────────────────
// 光栅画布：RGBA 缓冲 + 抗锯齿填充 + 描边 + 渐变 + TrueType 文本。
//
// 没有用任何图形库 —— 所有图元都自己画：
//   · 多边形/折线/圆/圆角矩形 → 先变成点列，再走 nonzero 扫描线填充
//   · 抗锯齿靠 3x 横向超采样 + 覆盖度累加（对本项目这种“大字+细线”足够）
//   · 文本走 font.js 的字形光栅化，逐字合成
//
// 坐标一律用「左上角为原点、y 向下」的屏幕坐标系，和 HTML 的心智一致。
// ─────────────────────────────────────────────────────────────────────────────
import { parseFont, createGlyphCache } from './font.js';
import { encodePNG } from './png.js';

const SS = 3;              // 横向超采样倍率

export function hexToRgb(hex) {
  const s = String(hex || '').replace('#', '').trim();
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  const n = Number.parseInt(full.slice(0, 6) || '000000', 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mix(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t
  };
}

export class Canvas {
  /**
   * @param {number} width
   * @param {number} height
   * @param {{color?:string, alpha?:number}} [opts]
   */
  constructor(width, height, opts = {}) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.data = new Uint8ClampedArray(this.width * this.height * 4);
    this.fonts = new Map();
    this.clip = null;
    if (opts.color) this.fillRect(0, 0, this.width, this.height, opts.color, opts.alpha ?? 1);
  }

  // ── 基础合成 ──────────────────────────────────────────────────────────────
  blend(x, y, r, g, b, a) {
    if (a <= 0) return;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    const d = this.data;
    const sa = a > 1 ? 1 : a;
    const da = d[i + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) { d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 0; return; }
    d[i] = (r * sa + d[i] * da * (1 - sa)) / outA;
    d[i + 1] = (g * sa + d[i + 1] * da * (1 - sa)) / outA;
    d[i + 2] = (b * sa + d[i + 2] * da * (1 - sa)) / outA;
    d[i + 3] = outA * 255;
  }

  /** 竖直渐变铺满整幅（背景用）。stops: [{at:0..1, color}] */
  verticalGradient(x, y, w, h, stops) {
    const list = stops.map((s) => ({ at: s.at, rgb: hexToRgb(s.color), alpha: s.alpha ?? 1 }))
      .sort((a, b) => a.at - b.at);
    for (let yy = 0; yy < h; yy += 1) {
      const t = h <= 1 ? 0 : yy / (h - 1);
      let c = list[0];
      let n = list[list.length - 1];
      for (let i = 0; i < list.length - 1; i += 1) {
        if (t >= list[i].at && t <= list[i + 1].at) { c = list[i]; n = list[i + 1]; break; }
      }
      const span = Math.max(1e-6, n.at - c.at);
      const k = Math.min(1, Math.max(0, (t - c.at) / span));
      const rgb = mix(c.rgb, n.rgb, k);
      const alpha = c.alpha + (n.alpha - c.alpha) * k;
      for (let xx = 0; xx < w; xx += 1) this.blend(x + xx, y + yy, rgb.r, rgb.g, rgb.b, alpha);
    }
  }

  // ── 路径填充 ──────────────────────────────────────────────────────────────
  /**
   * 填充多边形集合（nonzero 环绕）。polys: [[{x,y},...], ...]
   * color 可以是 '#rrggbb' 或 [{at,color}]（沿 y 的渐变）。
   */
  fillPolygons(polys, color, alpha = 1) {
    const isGradient = Array.isArray(color);
    const flat = isGradient
      ? color.map((s) => ({ at: s.at, rgb: hexToRgb(s.color) })).sort((a, b) => a.at - b.at)
      : hexToRgb(color);
    const stopAt = (t) => {
      if (!isGradient) return flat;
      const list = flat;
      let c = list[0];
      let n = list[list.length - 1];
      for (let i = 0; i < list.length - 1; i += 1) {
        if (t >= list[i].at && t <= list[i + 1].at) { c = list[i]; n = list[i + 1]; break; }
      }
      const span = Math.max(1e-6, n.at - c.at);
      return mix(c.rgb, n.rgb, Math.min(1, Math.max(0, (t - c.at) / span)));
    };

    let minY = Infinity;
    let maxY = -Infinity;
    const edges = [];
    for (const poly of polys) {
      const n = poly.length;
      if (n < 3) continue;
      for (let i = 0; i < n; i += 1) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        if (a.y === b.y) continue;
        const up = a.y < b.y;
        const ay = up ? a.y : b.y;
        const by = up ? b.y : a.y;
        const ax = up ? a.x : b.x;
        const bx = up ? b.x : a.x;
        edges.push({ yTop: ay, yBottom: by, xAtTop: ax, dxdy: (bx - ax) / (by - ay), dir: a.y < b.y ? 1 : -1 });
        if (ay < minY) minY = ay;
        if (by > maxY) maxY = by;
      }
    }
    if (!edges.length) return;

    const yStart = Math.max(0, Math.floor(minY));
    const yEnd = Math.min(this.height - 1, Math.ceil(maxY));
    const coverage = new Float32Array(this.width + 2);

    for (let y = yStart; y <= yEnd; y += 1) {
      coverage.fill(0);
      for (let s = 0; s < SS; s += 1) {
        const sy = y + (s + 0.5) / SS;
        const xs = [];
        for (const e of edges) {
          if (sy < e.yTop || sy >= e.yBottom) continue;
          xs.push({ x: e.xAtTop + (sy - e.yTop) * e.dxdy, dir: e.dir });
        }
        if (xs.length < 2) continue;
        xs.sort((p, q) => p.x - q.x);
        let winding = 0;
        for (let i = 0; i < xs.length - 1; i += 1) {
          winding += xs[i].dir;
          if (winding === 0) continue;
          const xa = Math.max(0, xs[i].x);
          const xb = Math.min(this.width, xs[i + 1].x);
          if (xb <= xa) continue;
          const ia = Math.floor(xa);
          const ib = Math.floor(xb - 1e-9);
          if (ia === ib) {
            coverage[ia] += (xb - xa);
          } else {
            coverage[ia] += (ia + 1 - xa);
            for (let k = ia + 1; k < ib; k += 1) coverage[k] += 1;
            coverage[ib] += (xb - ib);
          }
        }
      }
      const rgb = stopAt(this.height <= 1 ? 0 : y / (this.height - 1));
      for (let x = 0; x < this.width; x += 1) {
        const cov = coverage[x] / SS;
        if (cov <= 0) continue;
        this.blend(x, y, rgb.r, rgb.g, rgb.b, Math.min(1, cov) * alpha);
      }
    }
  }

  fillRect(x, y, w, h, color, alpha = 1) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    const rgb = hexToRgb(color);
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) this.blend(xx, yy, rgb.r, rgb.g, rgb.b, alpha);
    }
  }

  roundRectPath(x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    const pts = [];
    const arc = (cx, cy, from, to) => {
      const steps = Math.max(3, Math.ceil(Math.abs(to - from) / 0.35));
      for (let i = 0; i <= steps; i += 1) {
        const a = from + (to - from) * (i / steps);
        pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
      }
    };
    const HALF = Math.PI / 2;
    arc(x + w - rad, y + rad, -HALF, 0);
    arc(x + w - rad, y + h - rad, 0, HALF);
    arc(x + rad, y + h - rad, HALF, Math.PI);
    arc(x + rad, y + rad, Math.PI, Math.PI + HALF);
    return pts;
  }

  fillRoundRect(x, y, w, h, r, color, alpha = 1) {
    this.fillPolygons([this.roundRectPath(x, y, w, h, r)], color, alpha);
  }

  strokeRoundRect(x, y, w, h, r, color, lineWidth = 1, alpha = 1) {
    this.strokePolyline(this.roundRectPath(x, y, w, h, r), color, lineWidth, alpha, true);
  }

  fillCircle(cx, cy, radius, color, alpha = 1) {
    this.fillPolygons([circlePath(cx, cy, radius)], color, alpha);
  }

  strokeCircle(cx, cy, radius, color, lineWidth = 1, alpha = 1) {
    const steps = Math.max(24, Math.ceil(radius * 2));
    const pts = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
    }
    this.strokePolyline(pts, color, lineWidth, alpha, false);
  }

  /** 圆角横线（进度条、间隔线用）。 */
  fillLine(x0, y0, x1, y1, color, lineWidth = 1, alpha = 1) {
    const pts = [
      { x: x0, y: y0 },
      { x: x1, y: y1 }
    ];
    this.strokePolyline(pts, color, lineWidth, alpha, false);
  }

  /**
   * 描边：把折线加粗成「左岸正向 + 右岸反向」的闭合带再填充。
   *
   * ⚠️ 这里曾经踩过一个坑：把右岸数组直接 concat 后再整体 reverse，
   * 会破坏左右点的配对关系，得到的是一条自交的“蝴蝶结”多边形 ——
   * 填充出来是硕大的三角形色块（整张图都是乱码般的几何形状）。
   * 正确做法是只把**右岸自身顺序**倒过来，再接到左岸后面。
   */
  strokePolyline(points, color, lineWidth, alpha = 1, closed = false) {
    const pts = dedupe(points, closed);
    if (pts.length < 2) return;
    const half = Math.max(0.35, lineWidth / 2);
    const list = closed ? pts.concat([pts[0]]) : pts;
    const left = [];
    const right = [];
    for (let i = 0; i < list.length; i += 1) {
      const prev = list[Math.max(0, i - 1)];
      const next = list[Math.min(list.length - 1, i + 1)];
      let dx = next.x - prev.x;
      let dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const nx = -dy * half;
      const ny = dx * half;
      left.push({ x: list[i].x + nx, y: list[i].y + ny });
      right.push({ x: list[i].x - nx, y: list[i].y - ny });
    }
    const poly = left.concat(right.reverse());   // 只反转右岸自身顺序
    this.fillPolygons([poly], color, alpha);
    if (!closed && !Array.isArray(color)) {
      // 圆头封口：两端补圆，避免细线断口
      this.fillCircle(list[0].x, list[0].y, half, color, alpha);
      this.fillCircle(list[list.length - 1].x, list[list.length - 1].y, half, color, alpha);
    }
  }

  // ── 文本 ──────────────────────────────────────────────────────────────────
  /**
   * 加载字体。同一个 key 复用（含字形缓存）。
   * @param {string} key 逻辑名（如 'sans' / 'sans-bold'）
   * @param {{file:string, faceIndex?:number}} spec
   */
  loadFont(key, spec) {
    if (this.fonts.has(key)) return this.fonts.get(key);
    const font = parseFont(spec.file, { faceIndex: spec.faceIndex || 0 });
    const entry = { font, caches: new Map() };
    this.fonts.set(key, entry);
    return entry;
  }

  #cacheFor(key, size) {
    const entry = this.fonts.get(key);
    if (!entry) throw new Error(`字体未加载：${key}（先调 loadFont）`);
    const px = Math.max(6, Math.round(size));
    if (!entry.caches.has(px)) entry.caches.set(px, createGlyphCache(entry.font, px));
    return { entry, cache: entry.caches.get(px), px };
  }

  /** 单行文本宽度（像素）。 */
  measureText(text, key, size, letterSpacing = 0) {
    const { entry, px } = this.#cacheFor(key, size);
    let w = 0;
    const chars = Array.from(String(text ?? ''));
    for (const ch of chars) {
      const gid = entry.font.glyphIndex(ch.codePointAt(0));
      w += (entry.font.advance(gid) / entry.font.unitsPerEm) * px + letterSpacing;
    }
    return w;
  }

  /**
   * 画一行文本。
   * @param {object} o { text, x, y, font, size, color, alpha, align, letterSpacing, baseline }
   *   baseline: 'top'（默认，y 为字形顶部近似）| 'middle' | 'alphabetic'
   */
  text(o) {
    const {
      text, x, y, font: key = 'sans', size = 16, color = '#ffffff',
      alpha = 1, align = 'left', letterSpacing = 0, baseline = 'top', maxWidth = 0
    } = o;
    const s = String(text ?? '');
    if (!s) return 0;
    const { entry, cache, px } = this.#cacheFor(key, size);
    const asc = (entry.font.ascender / entry.font.unitsPerEm) * px;
    const desc = (-entry.font.descender / entry.font.unitsPerEm) * px;

    // 先算总宽（截断用）
    const chars = [];
    let total = 0;
    for (const ch of Array.from(s)) {
      const gid = entry.font.glyphIndex(ch.codePointAt(0));
      const adv = (entry.font.advance(gid) / entry.font.unitsPerEm) * px + letterSpacing;
      chars.push({ ch, gid, adv });
      total += adv;
    }
    let drawWidth = total;
    let omitted = false;
    if (maxWidth > 0) {
      const ellipsis = '…';
      const egid = entry.font.glyphIndex(ellipsis.codePointAt(0));
      const eadv = (entry.font.advance(egid) / entry.font.unitsPerEm) * px + letterSpacing;
      if (total > maxWidth) {
        omitted = true;
        let acc = 0;
        const kept = [];
        for (const c of chars) {
          if (acc + c.adv + eadv > maxWidth) break;
          kept.push(c);
          acc += c.adv;
        }
        kept.push({ ch: ellipsis, gid: egid, adv: eadv });
        chars.length = 0;
        chars.push(...kept);
        drawWidth = acc + eadv;
      }
    }

    let cx = align === 'center' ? x - drawWidth / 2 : (align === 'right' ? x - drawWidth : x);
    const baseY = baseline === 'top' ? y + asc
      : (baseline === 'middle' ? y + (asc - desc) / 2 : y);
    const rgb = hexToRgb(color);

    for (const c of chars) {
      const bmp = cache.get(c.gid);
      if (bmp.width) {
        const gx = Math.round(cx + bmp.bearingX);
        const gy = Math.round(baseY - bmp.bearingY);
        const bw = bmp.width;
        const bh = bmp.height;
        for (let yy = 0; yy < bh; yy += 1) {
          const py = gy + yy;
          if (py < 0 || py >= this.height) continue;
          const rowBase = yy * bw;
          for (let xx = 0; xx < bw; xx += 1) {
            const cov = bmp.data[rowBase + xx];
            if (!cov) continue;
            this.blend(gx + xx, py, rgb.r, rgb.g, rgb.b, (cov / 255) * alpha);
          }
        }
      }
      cx += c.adv;
    }
    return omitted ? drawWidth : total;
  }

  /**
   * 自动换行绘制一段文本（中英混排；超宽单词按字符切）。
   * @returns {number} 实际占用的高度
   */
  textBlock(o) {
    const {
      text, x, y, font: key = 'sans', size = 16, color = '#ffffff', alpha = 1,
      lineHeight = 0, maxWidth = 600, maxLines = 0, letterSpacing = 0
    } = o;
    const lh = lineHeight || Math.round(size * 1.62);
    const raw = String(text ?? '').replace(/\r/g, '');
    const lines = [];
    for (const paragraph of raw.split('\n')) {
      if (!paragraph) { lines.push(''); continue; }
      let cur = '';
      for (const ch of Array.from(paragraph)) {
        const next = cur + ch;
        if (this.measureText(next, key, size, letterSpacing) > maxWidth && cur) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = next;
        }
      }
      if (cur) lines.push(cur);
    }
    const limit = maxLines > 0 ? maxLines : lines.length;
    let drawn = 0;
    for (let i = 0; i < lines.length && drawn < limit; i += 1) {
      let line = lines[i];
      const isLast = drawn === limit - 1 && lines.length > limit;
      if (isLast) {
        // 末行加省略号：先量宽度裁到合适长度
        while (line && this.measureText(`${line}…`, key, size, letterSpacing) > maxWidth) {
          line = line.slice(0, -1);
        }
        line = `${line}…`;
      }
      this.text({ text: line, x, y: y + drawn * lh, font: key, size, color, alpha, letterSpacing });
      drawn += 1;
    }
    return drawn * lh;
  }

  toPNG({ level = 9 } = {}) {
    return encodePNG(this.data, this.width, this.height, { level });
  }
}

function circlePath(cx, cy, r) {
  const steps = Math.max(32, Math.ceil(r * 2.5));
  const pts = [];
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

function dedupe(points, closed) {
  const out = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-6 || Math.abs(last.y - p.y) > 1e-6) out.push(p);
  }
  if (closed && out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) out.pop();
  }
  return out;
}

/** 单调三次插值（Fritsch–Carlson）转折线 —— 与网站首页曲线同一套算法。 */
export function smoothPolyline(points, samplesPerSeg = 16) {
  const pts = points.slice().sort((a, b) => a.x - b.x);
  if (pts.length < 2) return pts.slice();
  if (pts.length === 2) return [pts[0], pts[1]];
  const n = pts.length;
  const dx = [];
  const slope = [];
  const tan = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    slope[i] = (pts[i + 1].y - pts[i].y) / dx[i];
  }
  tan[0] = slope[0];
  tan[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slope[i - 1] * slope[i] <= 0) { tan[i] = 0; continue; }
    const w1 = 2 * dx[i] + dx[i - 1];
    const w2 = dx[i] + 2 * dx[i - 1];
    tan[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
  }
  const out = [pts[0]];
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i];
    const c1x = pts[i].x + h / 3;
    const c1y = pts[i].y + (tan[i] * h) / 3;
    const c2x = pts[i + 1].x - h / 3;
    const c2y = pts[i + 1].y - (tan[i + 1] * h) / 3;
    for (let s = 1; s <= samplesPerSeg; s += 1) {
      const t = s / samplesPerSeg;
      const mt = 1 - t;
      out.push({
        x: mt * mt * mt * pts[i].x + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * pts[i + 1].x,
        y: mt * mt * mt * pts[i].y + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * pts[i + 1].y
      });
    }
  }
  return out;
}
