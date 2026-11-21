// plugins/group-timeline/longshot/index.js
// ─────────────────────────────────────────────────────────────────────────────
// 长图渲染入口：把「本期新生成的内容」画成一张竖直长图（PNG Buffer）。
//
// 两条路，优先第一条：
//   ① 浏览器排版（html.js → chromium.js）：本机 Chromium 系浏览器整页截图。
//      中文排版、CSS 渐变、圆角、SVG 曲线全部免费，出图质量最好。
//   ② 纯 JS 光栅化（本文件 + canvas.js/font.js）：没有浏览器时兜底，零依赖。
//
// 视觉参照用户给的设计稿：深蓝底 + 网格 + 柔光，橙色与米黄双曲线，
// 线上挂时间节点，每个节点接一张卡片。
// ─────────────────────────────────────────────────────────────────────────────
import { Canvas, smoothPolyline, hexToRgb } from './canvas.js';
import { resolveFonts } from './fonts.js';
import { wordWrap } from './text.js';
import { renderLongshotHtml, LONG_WIDTH } from './html.js';
import { screenshotHtml, pngSize } from './chromium.js';

export const PALETTE = {
  bgTop: '#1b2a3d',
  bgBottom: '#152233',
  panel: '#22344a',
  panelSoft: '#1e2f43',
  panelLine: '#2c405a',
  frame: '#4a86d8',
  ink: '#eaf1f9',
  ink2: '#c3d2e3',
  muted: '#8ea5bd',
  orange: '#f08a3c',
  cream: '#f4d58d',
  accent: '#6fb1ff',
  good: '#5fd6a8'
};

const WIDTH = 1080;
const PAD = 56;
const CARD_GAP = 18;

function fmtDate(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtRange(from, to) {
  const sameDay = fmtDate(from) === fmtDate(to);
  return sameDay ? `${fmtTime(from)} ~ ${fmtTime(to).slice(-5)}` : `${fmtTime(from)} ~ ${fmtTime(to)}`;
}

/** 把长总结拆成适合长图的行：去空行、压缩列表符号、限制条数。 */
function summaryLines(summary, maxLines) {
  const raw = String(summary ?? '').replace(/\r/g, '').split('\n');
  const out = [];
  for (const line of raw) {
    const t = line.trim().replace(/^[-*·•–—]\s*/, '');
    if (!t) continue;
    out.push(t);
    if (out.length >= maxLines) break;
  }
  return out;
}

/**
 * 渲染一张长图（对外唯一入口）。
 *
 * 先用浏览器排版截图（质量最好）；浏览器不可用或截图失败时，
 * 自动退回纯 JS 光栅化并如实报告用了哪条路。
 *
 * @param {object} o
 * @param {object} o.chat       { chatKey, label }
 * @param {Array}  o.periods    本次要展示的期（从旧到新）
 * @param {Array}  [o.context]  更早的期（作为曲线历史走势，从旧到新）
 * @param {string} [o.title]
 * @param {object} [o.options]  { fontFile, boldFontFile, maxSummaryLines, maxMessages,
 *                                messageTextChars, width, browserPath, useBrowser }
 * @returns {{ buffer:Buffer, width:number, height:number, renderer:'browser'|'js',
 *             fontLabel:string, degraded:boolean, note:string, ms:number }}
 */
export function renderLongshot(args) {
  const opts = args?.options || {};
  if (opts.useBrowser !== false) {
    try {
      const { html, width } = renderLongshotHtml(args);
      const shot = screenshotHtml(html, {
        width,
        height: Math.max(600, Number(opts.viewportHeight) || 1600),
        browserPath: opts.browserPath || '',
        timeoutMs: opts.browserTimeoutMs || 60000
      });
      if (shot.ok) {
        const size = pngSize(shot.buffer) || { width, height: 0 };
        return {
          buffer: shot.buffer,
          width: size.width,
          height: size.height,
          renderer: 'browser',
          fontLabel: '系统字体（浏览器排版）',
          degraded: false,
          note: '',
          ms: shot.ms
        };
      }
      // 浏览器这条路失败：记录原因，继续走纯 JS
      const js = renderLongshotJs(args);
      return { ...js, note: `浏览器排版不可用，已改用内置渲染（${shot.reason}）` };
    } catch (error) {
      const js = renderLongshotJs(args);
      return { ...js, note: `浏览器排版失败，已改用内置渲染（${error?.message ?? error}）` };
    }
  }
  return renderLongshotJs(args);
}

/**
 * 纯 JS 光栅化版（兜底）：零依赖，自己解析系统字体字形再扫描线填充。
 * 中文字形解析对个别字体可能不完美，但保证“没有浏览器也能出图”。
 */
function renderLongshotJs({
  chat, periods, context = [], title = '群聊时间线', options = {}
}) {
  const list = (periods || []).filter(Boolean);
  if (!list.length) throw new Error('没有可渲染的期');

  const opts = {
    maxSummaryLines: Number(options.maxSummaryLines) || 6,
    maxMessages: Number(options.maxMessages) || 6,
    messageTextChars: Number(options.messageTextChars) || 56,
    ...options
  };
  const width = Math.max(640, Math.round(Number(opts.width) || WIDTH));

  const fonts = resolveFonts(opts);
  const F = {
    sans: 'sans',
    bold: 'bold',
    size: {
      h1: 40,
      h2: 22,
      label: 15,
      body: 19,
      small: 16,
      tiny: 14,
      num: 30
    }
  };

  // ── 先做一次「排版测量」：文字块高度算出来后才能定画布总高 ────────────────
  // 用一个 1x1 的临时画布量文字宽度（字形缓存会保留，正式画时不用重算）
  const probe = new Canvas(Math.max(64, width), 64);
  probe.loadFont(F.sans, fonts.sans);
  probe.loadFont(F.bold, fonts.bold);

  const contentWidth = width - PAD * 2;
  const cardPadX = 22;
  const textWidth = contentWidth - cardPadX * 2;

  const layout = list.map((p) => {
    const stats = p.stats || {};
    const short = String(p.summaryShort || p.summary || '').trim();
    const shortLines = short ? wordWrap(probe, short, { font: F.sans, size: F.size.body, maxWidth: textWidth, maxLines: 2 }) : [];
    const points = summaryLines(p.summary, opts.maxSummaryLines)
      .map((t) => wordWrap(probe, t, { font: F.sans, size: F.size.small, maxWidth: textWidth - 22, maxLines: 3 }));
    const preview = (p.messagesPreview || []).slice(0, opts.maxMessages);
    const previewRows = preview.map((m) => ({
      who: String(m.who || '未知'),
      self: Boolean(m.self),
      time: String(m.time || ''),
      text: wordWrap(probe, String(m.text || '').replace(/\s+/g, ' ').trim() || '(空消息)', {
        font: F.sans, size: F.size.small, maxWidth: textWidth - 148, maxLines: 2
      }).slice(0, 2)
    }));

    let h = 0;
    h += 70;                                             // 头行（时间 + 徽标）
    h += 12;
    if (shortLines.length) h += shortLines.length * 32 + 10;
    if (points.length) {
      h += 8;
      for (const block of points) h += block.length * 30 + 10;
    }
    if (previewRows.length) {
      h += 16;
      for (const row of previewRows) h += Math.max(1, row.text.length) * 28 + 8;
    }
    h += 34;                                             // 脚注（来源 / 条数）
    return {
      period: p,
      stats,
      shortLines,
      points,
      previewRows,
      cardHeight: Math.round(h),
      people: Number(stats.people) || 0,
      messages: Number(stats.messages) || 0
    };
  });

  const HEADER_H = 208;
  const CURVE_H = 150;
  const TIMELINE_H = 96;
  const cardsHeight = layout.reduce((s, c) => s + c.cardHeight + CARD_GAP, 0);
  const height = HEADER_H + CURVE_H + TIMELINE_H + cardsHeight + 120;

  // ── 正式绘制 ────────────────────────────────────────────────────────────
  const cv = new Canvas(width, height, { color: PALETTE.bgBottom });
  cv.loadFont(F.sans, fonts.sans);
  cv.loadFont(F.bold, fonts.bold);

  // 背景：竖直渐变 + 顶部/左下光晕
  cv.verticalGradient(0, 0, width, height, [
    { at: 0, color: PALETTE.bgTop },
    { at: 0.35, color: '#192739' },
    { at: 1, color: PALETTE.bgBottom }
  ]);
  glow(cv, width * 0.18, 40, width * 0.62, hexToRgb(PALETTE.accent), 0.10);
  glow(cv, width * 0.86, height * 0.16, width * 0.5, hexToRgb(PALETTE.orange), 0.06);
  grid(cv, width, height);

  // 顶部标题
  const periodCount = list.length;
  const newest = list[list.length - 1];
  const oldest = list[0];
  cv.text({
    text: String(title || '群聊时间线'), x: PAD, y: 74,
    font: F.bold, size: F.size.h1, color: PALETTE.ink
  });
  cv.text({
    text: `${chat?.label || chat?.chatKey || ''}`,
    x: PAD, y: 128, font: F.bold, size: F.size.h2, color: PALETTE.cream
  });
  const meta = `本期新增 ${periodCount} 期 · ${fmtRange(oldest.from, newest.to)}`
    + ` · 累计 ${list.reduce((s, p) => s + (Number(p.stats?.messages) || 0), 0)} 条消息`;
  cv.text({ text: meta, x: PAD, y: 164, font: F.sans, size: F.size.small, color: PALETTE.muted });

  // 曲线 + 节点：位置按「期」在整幅图上的相对时间排布，视觉上横贯页面
  const curveTop = HEADER_H + 10;
  const curveBottom = HEADER_H + CURVE_H;
  const seriesAll = (context || []).concat(list);
  const maxMsgs = Math.max(1, ...seriesAll.map((p) => Number(p.stats?.messages) || 0));
  const t0 = Number(seriesAll[0]?.scannedFrom || seriesAll[0]?.from) || 0;
  const t1 = Number(seriesAll[seriesAll.length - 1]?.scannedTo || seriesAll[seriesAll.length - 1]?.to) || (t0 + 1);
  const X = (ts) => PAD + ((Number(ts) - t0) / Math.max(1, t1 - t0)) * (width - PAD * 2);
  const Y = (m) => curveBottom - 16 - ((Number(m) || 0) / maxMsgs) * (CURVE_H - 46);

  const nodes = list.map((p) => ({
    p,
    x: X((Number(p.from) + Number(p.to)) / 2),
    y: Y(p.stats?.messages)
  }));

  // 橙色曲线：历史走势（含本期）
  const orangePts = seriesAll.map((p) => ({
    x: X((Number(p.from) + Number(p.to)) / 2),
    y: Y(p.stats?.messages)
  }));
  if (orangePts.length >= 2) {
    const smoothOrange = smoothPolyline(orangePts, 18);
    cv.strokePolyline(smoothOrange, PALETTE.orange, 2.6, 0.95);
  }
  // 米黄曲线：略微下移的「活跃人数」走势，呼应参考图的双线
  const peopleMax = Math.max(1, ...seriesAll.map((p) => Number(p.stats?.people) || 0));
  const creamPts = seriesAll.map((p) => ({
    x: X((Number(p.from) + Number(p.to)) / 2),
    y: curveBottom - 6 - ((Number(p.stats?.people) || 0) / peopleMax) * (CURVE_H - 70)
  }));
  if (creamPts.length >= 2) {
    const smoothCream = smoothPolyline(creamPts, 18);
    cv.strokePolyline(smoothCream, PALETTE.cream, 3.6, 0.95);
  }

  // 时间轴主线（节点挂在这条线上）
  const railY = HEADER_H + CURVE_H + 34;
  cv.fillLine(PAD + 6, railY, width - PAD - 6, railY, PALETTE.panelLine, 2, 1);

  // 每个节点：圆环 + 竖线连到卡片
  let cardTop = HEADER_H + CURVE_H + TIMELINE_H;
  layout.forEach((item, i) => {
    const node = nodes[i];
    const isNewest = i === layout.length - 1;
    const nodeX = clamp(node.x, PAD + 26, width - PAD - 26);
    const nodeY = railY;
    const color = isNewest ? PALETTE.cream : PALETTE.orange;

    // 从曲线上的点引一条细线到时间轴节点
    cv.fillLine(node.x, node.y, nodeX, nodeY - 12, PALETTE.panelLine, 1.4, 0.9);
    cv.fillCircle(nodeX, nodeY, 11, PALETTE.bgBottom, 1);
    cv.strokeCircle(nodeX, nodeY, 11, color, 4, 1);
    cv.fillCircle(nodeX, nodeY, 4, color, 1);

    // 卡片
    const cardY = cardTop;
    drawCard(cv, {
      x: PAD, y: cardY, w: contentWidth, h: item.cardHeight,
      item,
      fonts: F,
      index: i,
      total: layout.length,
      accent: color,
      padX: cardPadX
    });
    // 竖线：时间轴 → 卡片顶部
    cv.fillLine(nodeX, nodeY + 13, nodeX, cardY + 6, color, 1.6, 0.55);
    cardTop += item.cardHeight + CARD_GAP;
  });

  // 页脚
  const footY = cardTop + 6;
  cv.fillLine(PAD, footY, width - PAD, footY, PALETTE.panelLine, 1, 0.8);
  cv.text({
    text: `由 QQ Agent 插件 group-timeline 生成 · 完整版见时间线网站 site/index.html`,
    x: width / 2, y: footY + 22, font: F.sans, size: F.size.tiny, color: PALETTE.muted, align: 'center'
  });
  cv.text({
    text: `字体 ${fonts.label} · ${fmtTime(Date.now())}`,
    x: width / 2, y: footY + 46, font: F.sans, size: F.size.tiny, color: PALETTE.muted, align: 'center'
  });

  return {
    buffer: cv.toPNG({ level: 9 }),
    width,
    height,
    renderer: 'js',
    fontLabel: fonts.label,
    degraded: fonts.degraded,
    note: fonts.degraded ? '本机没有合适的中文字体，长图里的中文可能显示为方框' : '',
    ms: 0
  };
}

/** 兼容旧调用名（自测脚本用的是 renderLongshot）。 */
export const renderLongshotViaJs = renderLongshotJs;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** 一张期卡片：左侧色条 + 时间头 + 短总结 + 要点 + 发言摘录 + 脚注。 */
function drawCard(cv, { x, y, w, h, item, fonts: F, index, total, accent, padX }) {
  const P = PALETTE;
  cv.fillRoundRect(x, y, w, h, 20, P.panel, 0.96);
  cv.strokeRoundRect(x + 0.5, y + 0.5, w - 1, h - 1, 20, P.panelLine, 1.4, 1);
  // 左侧强调色条
  cv.fillRoundRect(x + 8, y + 16, 5, h - 32, 3, accent, 0.95);

  const cx = x + padX;
  const rightX = x + w - padX;
  let cy = y + 20;

  // 头行：时间范围 + 右侧徽标（条数 / 人数 / 高峰）
  const p = item.period;
  cv.text({ text: fmtRange(p.from, p.to), x: cx, y: cy, font: F.bold, size: F.size.h2, color: P.ink });
  const badges = [
    `${item.messages} 条`,
    `${item.people} 人`
  ];
  if (item.stats.busiestHour !== null && item.stats.busiestHour !== undefined) {
    badges.push(`高峰 ${item.stats.busiestHour} 点`);
  }
  if (p.summarySource) badges.push(String(p.summarySource));
  let bx = rightX;
  for (let i = badges.length - 1; i >= 0; i -= 1) {
    const label = badges[i];
    const tw = cv.measureText(label, F.sans, F.size.tiny) + 20;
    bx -= tw;
    cv.fillRoundRect(bx, cy - 4, tw, 28, 14, P.panelSoft, 1);
    cv.strokeRoundRect(bx + 0.5, cy - 3.5, tw - 1, 27, 14, P.panelLine, 1, 1);
    cv.text({ text: label, x: bx + tw / 2, y: cy + 10, font: F.sans, size: F.size.tiny, color: P.muted, align: 'center', baseline: 'middle' });
    bx -= 8;
    if (bx < cx + 260) break;
  }
  if (index === total - 1) {
    cv.fillRoundRect(cx, cy + 32, 58, 24, 12, P.cream, 0.16);
    cv.text({ text: '最新', x: cx + 29, y: cy + 44, font: F.sans, size: F.size.tiny, color: P.cream, align: 'center', baseline: 'middle' });
  }
  cy += 70;

  // 短总结
  if (item.shortLines.length) {
    for (const line of item.shortLines) {
      cv.text({ text: line, x: cx, y: cy, font: F.bold, size: F.size.body, color: P.ink });
      cy += 32;
    }
    cy += 10;
  }

  // 要点
  if (item.points.length) {
    cy += 8;
    for (const block of item.points) {
      const first = block[0] || '';
      const rest = block.slice(1);
      // 小圆点
      cv.fillCircle(cx + 5, cy + 11, 3.5, accent, 0.9);
      cv.text({ text: first, x: cx + 18, y: cy, font: F.sans, size: F.size.small, color: P.ink2 });
      cy += 30;
      for (const line of rest) {
        cv.text({ text: line, x: cx + 18, y: cy, font: F.sans, size: F.size.small, color: P.ink2 });
        cy += 30;
      }
      cy += 10;
    }
  }

  // 发言摘录
  if (item.previewRows.length) {
    cy += 8;
    cv.fillLine(cx, cy, rightX, cy, P.panelLine, 1, 0.9);
    cy += 14;
    for (const row of item.previewRows) {
      cv.text({ text: row.time, x: cx, y: cy, font: F.sans, size: F.size.tiny, color: P.muted });
      cv.text({
        text: row.who.length > 8 ? `${row.who.slice(0, 8)}…` : row.who,
        x: cx + 74, y: cy, font: F.sans, size: F.size.tiny,
        color: row.self ? P.accent : P.cream
      });
      for (let i = 0; i < row.text.length; i += 1) {
        cv.text({ text: row.text[i], x: cx + 148, y: cy + i * 28, font: F.sans, size: F.size.small, color: P.ink2 });
      }
      cy += Math.max(1, row.text.length) * 28 + 8;
    }
  }

  // 脚注
  cy += 6;
  const foot = [
    p.reason ? `触发：${p.reason}` : '',
    p.messageCount ? `本期记录 ${p.messageCount} 条` : '',
    p.summarySource ? `来源：${p.summarySource}` : ''
  ].filter(Boolean).join(' · ');
  cv.text({ text: foot, x: cx, y: cy, font: F.sans, size: F.size.tiny, color: P.muted });
}

/** 顶部柔光：用几层同心圆近似径向渐变（快且够看）。 */
function glow(cv, cx, cy, r, rgb, alpha) {
  const hex = `#${[rgb.r, rgb.g, rgb.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const layers = 5;
  for (let i = layers; i >= 1; i -= 1) {
    const t = i / layers;
    cv.fillCircle(cx, cy, r * t, hex, alpha * (1 - t) * 0.55 + alpha * 0.12);
  }
}

/** 细网格：呼应参考图的科技感底纹。 */
function grid(cv, width, height) {
  const step = 48;
  const color = '#24384f';
  for (let x = step; x < width; x += step) cv.fillLine(x, 0, x, height, color, 1, 0.35);
  for (let y = step; y < height; y += step) cv.fillLine(0, y, width, y, color, 1, 0.28);
}
