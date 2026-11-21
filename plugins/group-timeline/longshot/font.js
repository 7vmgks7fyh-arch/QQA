// plugins/group-timeline/longshot/font.js
// ─────────────────────────────────────────────────────────────────────────────
// 纯 JS 的 TrueType 解析 + 字形光栅化（零依赖）。
//
// 为什么需要它：长图里有中文，而项目里没有 canvas/浏览器渲染。
// 与其要求用户装 native 依赖，不如自己读系统字体：
//   ① 解析表目录 → head / cmap / loca / glyf / hmtx
//   ② cmap 查「字符 → 字形编号」
//   ③ glyf 取轮廓 → 二次贝塞尔压成折线
//   ④ 扫描线填充（非零环绕 + 4x 纵向超采样 + 精确横向覆盖）得到灰度图
//   ⑤ 按目标像素尺寸缩放后合成到画布
//
// 只支持 TrueType 轮廓（glyf）。CFF/OTF 会被拒绝 —— Windows 上的
// msyh.ttc / simhei.ttf / Deng.ttf / segoeui.ttf 都是 TrueType，够用。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';

const TTC_TAG = 0x74746366;   // 'ttcf'

class Reader {
  constructor(buf, offset = 0) {
    this.buf = buf;
    this.p = offset;
  }
  u8() { return this.buf[this.p++]; }
  u16() { const v = this.buf.readUInt16BE(this.p); this.p += 2; return v; }
  i16() { const v = this.buf.readInt16BE(this.p); this.p += 2; return v; }
  u32() { const v = this.buf.readUInt32BE(this.p); this.p += 4; return v; }
  i8() { const v = this.buf.readInt8(this.p); this.p += 1; return v; }
}

/** 解析字体文件（支持 .ttf 与 .ttc 集合）。 */
export function parseFont(file, { faceIndex = 0 } = {}) {
  const buf = fs.readFileSync(file);
  let base = 0;
  if (buf.readUInt32BE(0) === TTC_TAG) {
    const numFonts = buf.readUInt32BE(8);
    const count = Math.max(1, Math.min(numFonts, 32));
    const idx = Math.max(0, Math.min(faceIndex, count - 1));
    base = buf.readUInt32BE(12 + idx * 4);
  }

  const numTables = buf.readUInt16BE(base + 4);
  const tables = {};
  for (let i = 0; i < numTables; i += 1) {
    const rec = base + 12 + i * 16;
    const tag = buf.toString('latin1', rec, rec + 4);
    tables[tag] = { offset: buf.readUInt32BE(rec + 8), length: buf.readUInt32BE(rec + 12) };
  }
  if (!tables.glyf || !tables.loca || !tables.head || !tables.cmap) {
    throw new Error('不支持的字体格式：需要 TrueType 轮廓（glyf/loca/head/cmap）——CFF/OTF 暂不支持');
  }

  const head = tables.head;
  const unitsPerEm = buf.readUInt16BE(head.offset + 18) || 1000;
  const indexToLocFormat = buf.readInt16BE(head.offset + 50);
  // ⚠️ numGlyphs 在 maxp 表里，偏移 +4；之前误写成 head.offset + 0
  // （那是 head 的 version 字段），于是 loca 表按一个荒唐的字形数去读，
  // 字形偏移全错、轮廓点坐标炸成几十万 —— 表现为整幅图被巨大色块刷满。
  if (!tables.maxp) throw new Error('不支持的字体格式：缺少 maxp 表');
  const numGlyphs = buf.readUInt16BE(tables.maxp.offset + 4);

  // hmtx：等宽步进（numberOfHMetrics 之后全部复用最后一个宽度）
  let numberOfHMetrics = 0;
  if (tables.hhea) numberOfHMetrics = buf.readUInt16BE(tables.hhea.offset + 34);
  const hmtxOffset = tables.hmtx ? tables.hmtx.offset : 0;

  // loca：字形在 glyf 里的偏移
  const loca = new Uint32Array(numGlyphs + 1);
  for (let i = 0; i <= numGlyphs; i += 1) {
    loca[i] = indexToLocFormat === 0
      ? buf.readUInt16BE(tables.loca.offset + i * 2) * 2
      : buf.readUInt32BE(tables.loca.offset + i * 4);
  }

  const cmap = parseCmap(buf, tables.cmap.offset);

  return {
    file,
    unitsPerEm,
    numGlyphs,
    ascender: tables.hhea ? buf.readInt16BE(tables.hhea.offset + 4) : Math.round(unitsPerEm * 0.88),
    descender: tables.hhea ? buf.readInt16BE(tables.hhea.offset + 6) : -Math.round(unitsPerEm * 0.12),
    lineGap: tables.hhea ? buf.readInt16BE(tables.hhea.offset + 8) : 0,
    /** 字符 → 字形编号（0 = .notdef）。 */
    glyphIndex(codePoint) {
      return cmap(codePoint) || 0;
    },
    /** 字形水平步进（字体单位）。 */
    advance(gid) {
      if (!numberOfHMetrics) return Math.round(unitsPerEm * 0.5);
      const i = Math.min(gid, numberOfHMetrics - 1);
      return buf.readUInt16BE(hmtxOffset + i * 4);
    },
    /** 字形轮廓：一组轮廓，每个是 [{x,y}]（字体单位，y 向上）。含复合字形展开。 */
    outline(gid) {
      return outlineOf(gid, 0);
    }
  };

  /**
   * 取字形轮廓（字体单位）。复合字形（拉丁字母/数字大多是复合字形）
   * 会递归展开并把各部件按 2x2 变换 + 位移拼起来。
   */
  function outlineOf(gid, depth) {
    if (!gid || gid >= numGlyphs || depth > 4) return [];
    const start = tables.glyf.offset + loca[gid];
    const len = loca[gid + 1] - loca[gid];
    if (len <= 0) return [];      // 空字形（空格、未映射字符）
    return parseGlyph(buf, start, len, outlineOf);
  }
}

/** cmap：优先取 3-10/0-4/3-1（BMP）与 3-10/0-4（全 Unicode）里的 format 4/12。 */
function parseCmap(buf, cmapOffset) {
  const r = new Reader(buf, cmapOffset);
  r.u16();                       // version
  const numTables = r.u16();
  const candidates = [];
  for (let i = 0; i < numTables; i += 1) {
    const platformId = r.u16();
    const encodingId = r.u16();
    const offset = r.u32();
    candidates.push({ platformId, encodingId, offset: cmapOffset + offset });
  }
  // 排序优先级：Windows BMP(3,1) → Windows Full(3,10) → Unicode(0,*) 
  const rank = (c) => {
    if (c.platformId === 3 && c.encodingId === 1) return 0;
    if (c.platformId === 3 && c.encodingId === 10) return 1;
    if (c.platformId === 0) return 2;
    if (c.platformId === 3) return 3;
    return 4;
  };
  candidates.sort((a, b) => rank(a) - rank(b));

  for (const c of candidates) {
    const format = buf.readUInt16BE(c.offset);
    if (format === 4) return format4(buf, c.offset);
    if (format === 12) return format12(buf, c.offset);
    if (format === 6) return format6(buf, c.offset);
  }
  return () => 0;
}

function format4(buf, off) {
  const segCountX2 = buf.readUInt16BE(off + 6);
  const segCount = segCountX2 / 2;
  const endBase = off + 14;
  const startBase = endBase + segCountX2 + 2;
  const deltaBase = startBase + segCountX2;
  const rangeBase = deltaBase + segCountX2;
  return (cp) => {
    if (cp > 0xFFFF) return 0;
    for (let i = 0; i < segCount; i += 1) {
      const end = buf.readUInt16BE(endBase + i * 2);
      if (cp > end) continue;
      const start = buf.readUInt16BE(startBase + i * 2);
      if (cp < start) return 0;
      const delta = buf.readInt16BE(deltaBase + i * 2);
      const rangeOffset = buf.readUInt16BE(rangeBase + i * 2);
      if (rangeOffset === 0) return (cp + delta) & 0xFFFF;
      const glyphPos = rangeBase + i * 2 + rangeOffset + (cp - start) * 2;
      if (glyphPos + 1 >= buf.length) return 0;
      const gid = buf.readUInt16BE(glyphPos);
      return gid === 0 ? 0 : (gid + delta) & 0xFFFF;
    }
    return 0;
  };
}

function format12(buf, off) {
  const nGroups = buf.readUInt32BE(off + 12);
  const groups = [];
  for (let i = 0; i < nGroups; i += 1) {
    const g = off + 16 + i * 12;
    groups.push({
      start: buf.readUInt32BE(g),
      end: buf.readUInt32BE(g + 4),
      startGid: buf.readUInt32BE(g + 8)
    });
  }
  return (cp) => {
    for (const g of groups) {
      if (cp >= g.start && cp <= g.end) return g.startGid + (cp - g.start);
    }
    return 0;
  };
}

function format6(buf, off) {
  const first = buf.readUInt16BE(off + 6);
  const count = buf.readUInt16BE(off + 8);
  return (cp) => {
    const i = cp - first;
    if (i < 0 || i >= count) return 0;
    return buf.readUInt16BE(off + 10 + i * 2);
  };
}

/**
 * 解析单个字形轮廓。返回轮廓数组，每个轮廓是闭合折线点集（字体单位，y 向上）。
 * TrueType 的二次贝塞尔按约 0.35px 的容差压成折线（足够细腻且不爆内存）。
 * @param {(gid:number)=>Array} outlineOf 取其它字形轮廓的回调（复合字形用）
 */
function parseGlyph(buf, start, len, outlineOf) {
  if (len < 10) return [];
  const r = new Reader(buf, start);
  const numberOfContours = r.i16();
  r.i16(); r.i16(); r.i16(); r.i16();   // xMin yMin xMax yMax

  // numberOfContours < 0：复合字形（由若干部件拼成）。拉丁字母、数字大多是这种。
  // 之前的实现直接把复合字形当空字形丢掉，于是 "ABC 123" 全都不显示。
  if (numberOfContours < 0) return parseCompositeGlyph(buf, start + 10, outlineOf);

  if (numberOfContours === 0) return [];

  const endPts = [];
  for (let i = 0; i < numberOfContours; i += 1) endPts.push(r.u16());
  const numPoints = endPts[endPts.length - 1] + 1;
  const instructionLength = r.u16();
  r.p += instructionLength;

  const flags = new Uint8Array(numPoints);
  for (let i = 0; i < numPoints;) {
    const f = r.u8();
    flags[i++] = f;
    if (f & 0x08) {                       // REPEAT
      let repeat = r.u8();
      while (repeat-- > 0 && i < numPoints) flags[i++] = f;
    }
  }

  const xs = new Int32Array(numPoints);
  let x = 0;
  for (let i = 0; i < numPoints; i += 1) {
    const f = flags[i];
    if (f & 0x02) {                       // 短向量
      const d = r.u8();
      x += (f & 0x10) ? d : -d;
    } else if (!(f & 0x10)) {             // 与上一点相同
      // 不变
    } else {
      x += r.i16();
    }
    xs[i] = x;
  }
  const ys = new Int32Array(numPoints);
  let y = 0;
  for (let i = 0; i < numPoints; i += 1) {
    const f = flags[i];
    if (f & 0x04) {
      const d = r.u8();
      y += (f & 0x20) ? d : -d;
    } else if (!(f & 0x20)) {
      // 不变
    } else {
      y += r.i16();
    }
    ys[i] = y;
  }

  // 轮廓 → 点序列（onCurve 标记）
  const contours = [];
  let startPt = 0;
  for (const endPt of endPts) {
    const pts = [];
    for (let i = startPt; i <= endPt; i += 1) {
      pts.push({ x: xs[i], y: ys[i], on: (flags[i] & 0x01) === 1 });
    }
    contours.push(pts);
    startPt = endPt + 1;
  }
  return flattenContours(contours);
}

/**
 * 复合字形：按部件拼装。
 *
 * 这就是为什么 "ABC 123" 之前完全不显示 —— 拉丁字母/数字在字体里通常是
 * 由「部件字形 + 位移/缩放」拼出来的，不处理复合字形就等于没有这些字符。
 */
function parseCompositeGlyph(buf, offset, outlineOf) {
  const ARG_1_AND_2_ARE_WORDS = 0x0001;
  const ARGS_ARE_XY_VALUES = 0x0002;
  const WE_HAVE_A_SCALE = 0x0008;
  const MORE_COMPONENTS = 0x0020;
  const WE_HAVE_AN_X_AND_Y_SCALE = 0x0040;
  const WE_HAVE_A_TWO_BY_TWO = 0x0080;

  const out = [];
  let p = offset;
  for (let guard = 0; guard < 24; guard += 1) {
    if (p + 4 > buf.length) break;
    const flags = buf.readUInt16BE(p);
    const glyphIndex = buf.readUInt16BE(p + 2);
    p += 4;
    let dx = 0;
    let dy = 0;
    if (flags & ARG_1_AND_2_ARE_WORDS) {
      const a1 = buf.readInt16BE(p);
      const a2 = buf.readInt16BE(p + 2);
      p += 4;
      if (flags & ARGS_ARE_XY_VALUES) { dx = a1; dy = a2; }
    } else {
      const a1 = buf.readInt8(p);
      const a2 = buf.readInt8(p + 1);
      p += 2;
      if (flags & ARGS_ARE_XY_VALUES) { dx = a1; dy = a2; }
    }
    let a = 1; let b = 0; let c = 0; let d = 1;
    if (flags & WE_HAVE_A_SCALE) {
      a = d = buf.readInt16BE(p) / 16384; p += 2;
    } else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) {
      a = buf.readInt16BE(p) / 16384; d = buf.readInt16BE(p + 2) / 16384; p += 4;
    } else if (flags & WE_HAVE_A_TWO_BY_TWO) {
      a = buf.readInt16BE(p) / 16384;
      b = buf.readInt16BE(p + 2) / 16384;
      c = buf.readInt16BE(p + 4) / 16384;
      d = buf.readInt16BE(p + 6) / 16384;
      p += 8;
    }
    const parts = outlineOf(glyphIndex);
    for (const poly of parts) {
      out.push(poly.map((pt) => ({
        x: a * pt.x + c * pt.y + dx,
        y: b * pt.x + d * pt.y + dy
      })));
    }
    if (!(flags & MORE_COMPONENTS)) break;
  }
  return out;
}

/** 二次贝塞尔 → 折线。TrueType 的隐含中点规则在这里处理。 */function flattenContours(contours) {
  const TOLERANCE = 12;         // 字体单位下的一档容差（1000~2048 upem 下约 0.1~0.3px）
  const out = [];
  for (const raw of contours) {
    if (!raw.length) continue;
    // 起点：若第一个点是 off-curve，则从最后一个 on-curve 点（或中点）开始
    const pts = [];
    const n = raw.length;
    let i0 = 0;
    if (!raw[0].on) {
      if (raw[n - 1].on) i0 = n - 1;
      else pts.push({ x: (raw[n - 1].x + raw[0].x) / 2, y: (raw[n - 1].y + raw[0].y) / 2 });
    }
    const ordered = [];
    for (let k = 0; k < n; k += 1) ordered.push(raw[(i0 + k) % n]);
    if (raw[0].on) ordered.unshift(ordered.pop());   // 让 ordered[0] 是起点

    const poly = [];
    let prev = null;
    const push = (p) => {
      const last = poly[poly.length - 1];
      if (!last || Math.abs(last.x - p.x) > 1e-6 || Math.abs(last.y - p.y) > 1e-6) poly.push(p);
    };

    for (let k = 0; k < ordered.length; k += 1) {
      const cur = ordered[k];
      const next = ordered[(k + 1) % ordered.length];
      if (cur.on) {
        if (prev === null) push({ x: cur.x, y: cur.y });
        prev = { x: cur.x, y: cur.y };
      } else {
        if (prev === null) prev = { x: cur.x, y: cur.y };
      }
      if (cur.on || !next.on) continue;
      // cur 与 next 都是 off-curve：中点是隐含的 on-curve 点
      const mid = { x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 };
      if (prev) quadratic(prev, cur, mid, TOLERANCE, push);
      prev = mid;
    }
    if (poly.length >= 3) out.push(poly);
  }
  return out;
}

function quadratic(p0, p1, p2, tol, push) {
  // 控制点到弦的距离决定细分段数
  const dx = p0.x - 2 * p1.x + p2.x;
  const dy = p0.y - 2 * p1.y + p2.y;
  const dev = Math.sqrt(dx * dx + dy * dy) / 4;
  const steps = Math.max(2, Math.min(24, Math.ceil(Math.sqrt(dev / Math.max(1, tol)) * 4)));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y
    });
  }
}

/**
 * 把字形光栅化成灰度位图。
 * @returns {{width:number,height:number,bearingX:number,bearingY:number,data:Uint8Array}}
 *   data 长度 = width*height，值 0~255（覆盖度）。坐标系：左上角为原点。
 */
export function rasterizeGlyph(font, gid, pixelSize) {
  const scale = pixelSize / font.unitsPerEm;
  const contours = font.outline(gid);
  if (!contours.length) {
    return { width: 0, height: 0, bearingX: 0, bearingY: 0, data: new Uint8Array(0) };
  }

  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const poly of contours) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const pad = 2;
  const x0 = Math.floor(minX * scale) - pad;
  const y0 = Math.floor(-maxY * scale) - pad;    // 屏幕坐标 y 向下
  const x1 = Math.ceil(maxX * scale) + pad;
  const y1 = Math.ceil(-minY * scale) + pad;
  const width = Math.max(0, x1 - x0);
  const height = Math.max(0, y1 - y0);
  if (!width || !height) {
    return { width: 0, height: 0, bearingX: x0, bearingY: -y0, data: new Uint8Array(0) };
  }

  const data = rasterizeContours(contours, scale, x0, y0, width, height);
  return { width, height, bearingX: x0, bearingY: -y0, data };
}

/** 扫描线填充：4 行超采样 + 横向精确覆盖，非零环绕规则。 */
function rasterizeContours(contours, scale, x0, y0, width, height) {
  const SS = 4;                          // 纵向超采样
  const data = new Uint8Array(width * height);
  const edges = [];                      // { yTop, yBottom, xAtTop, dxdy, dir }

  for (const poly of contours) {
    const n = poly.length;
    for (let i = 0; i < n; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      // 转屏幕坐标
      let ax = a.x * scale - x0;
      let ay = -a.y * scale - y0;
      let bx = b.x * scale - x0;
      let by = -b.y * scale - y0;
      if (ay === by) continue;           // 水平边不参与
      if (ay > by) { const t = ax; ax = bx; bx = t; const u = ay; ay = by; by = u; }
      edges.push({
        yTop: ay,
        yBottom: by,
        xAtTop: ax,
        dxdy: (bx - ax) / (by - ay),
        dir: a.y > b.y ? 1 : -1            // 用原始方向判环绕方向
      });
    }
  }
  if (!edges.length) return data;

  const coverage = new Float32Array(width);
  const rowAccum = new Float32Array(width);

  for (let y = 0; y < height; y += 1) {
    rowAccum.fill(0);
    for (let s = 0; s < SS; s += 1) {
      const sy = y + (s + 0.5) / SS;
      coverage.fill(0);
      const xs = [];
      for (const e of edges) {
        if (sy < e.yTop || sy >= e.yBottom) continue;
        const x = e.xAtTop + (sy - e.yTop) * e.dxdy;
        if (x < -1 || x > width + 1) continue;
        xs.push({ x, dir: e.dir });
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p.x - q.x);
      let winding = 0;
      for (let i = 0; i < xs.length - 1; i += 1) {
        winding += xs[i].dir;
        if (winding === 0) continue;
        const xa = xs[i].x;
        const xb = xs[i + 1].x;
        if (xb <= 0 || xa >= width) continue;
        const a = Math.max(0, xa);
        const b = Math.min(width, xb);
        if (b <= a) continue;
        const ia = Math.floor(a);
        const ib = Math.floor(b - 1e-9);
        if (ia === ib) {
          coverage[ia] += (b - a);
        } else {
          coverage[ia] += (ia + 1 - a);
          for (let k = ia + 1; k < ib; k += 1) coverage[k] += 1;
          coverage[ib] += (b - ib);
        }
      }
      for (let k = 0; k < width; k += 1) {
        if (coverage[k] > 0) rowAccum[k] += Math.min(1, coverage[k]);
      }
    }
    const base = y * width;
    for (let k = 0; k < width; k += 1) {
      const v = rowAccum[k] / SS;
      data[base + k] = v <= 0 ? 0 : (v >= 1 ? 255 : Math.round(v * 255));
    }
  }
  return data;
}

/**
 * 带缓存的字形光栅化器：同一个字号下同一字符只算一次。
 * 中文长图里重复字很多，这层缓存能把渲染时间从几秒降到几百毫秒。
 */
export function createGlyphCache(font, pixelSize) {
  const cache = new Map();
  return {
    get(gid) {
      if (cache.has(gid)) return cache.get(gid);
      const bmp = rasterizeGlyph(font, gid, pixelSize);
      cache.set(gid, bmp);
      return bmp;
    },
    get size() { return cache.size; }
  };
}
