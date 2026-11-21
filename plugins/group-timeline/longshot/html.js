// plugins/group-timeline/longshot/html.js
// ─────────────────────────────────────────────────────────────────────────────
// 长图版式：把「本期新增的期」排版成一张自包含的 HTML。
//
// 为什么不直接画像素：应用本体就是 Chromium（Electron），机器上也有 Edge/Chrome。
// 用网页排版 → 无头浏览器整页截图，中文排版、CSS 渐变、圆角、SVG 曲线全部免费，
// 比手工光栅化好看一个数量级，代码也短得多。
// 纯 JS 的那套渲染器（canvas.js/font.js）留作没有 Chromium 时的兜底。
//
// 视觉参照用户给的设计稿：深蓝底 + 网格 + 柔光，橙色与米黄双曲线横贯，
// 线上挂时间节点圆环，每个节点接一张卡片。
// ─────────────────────────────────────────────────────────────────────────────

const PALETTE = {
  bgTop: '#1b2a3d',
  bgBottom: '#121d2b',
  panel: '#22344a',
  panelSoft: '#1e2f43',
  line: '#2c405a',
  ink: '#eaf1f9',
  ink2: '#c3d2e3',
  muted: '#8ea5bd',
  orange: '#f08a3c',
  cream: '#f4d58d',
  accent: '#6fb1ff',
  good: '#5fd6a8'
};

export const LONG_WIDTH = 1080;

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function p2(n) { return String(n).padStart(2, '0'); }

function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function fmtRange(from, to) {
  const a = new Date(Number(from) || Date.now());
  const b = new Date(Number(to) || Date.now());
  const sameDay = a.toDateString() === b.toDateString();
  return sameDay ? `${fmtTime(from)} ~ ${p2(b.getHours())}:${p2(b.getMinutes())}` : `${fmtTime(from)} ~ ${fmtTime(to)}`;
}

/** 长总结 → 要点数组（去掉列表符号、空行，限条数）。 */
function toPoints(summary, maxLines) {
  const out = [];
  for (const line of String(summary ?? '').replace(/\r/g, '').split('\n')) {
    const t = line.trim().replace(/^[-*·•–—]\s*/, '');
    if (!t) continue;
    out.push(t);
    if (out.length >= maxLines) break;
  }
  return out;
}

/** 迷你走势折线（近 N 期消息量）的 SVG path。 */
function sparkPath(periods, w, h) {
  const list = (periods || []).slice(-14);
  if (list.length < 2) return { line: '', area: '' };
  const max = Math.max(1, ...list.map((p) => Number(p.stats?.messages) || 0));
  const step = w / (list.length - 1);
  const pts = list.map((p, i) => ({
    x: i * step,
    y: h - 3 - ((Number(p.stats?.messages) || 0) / max) * (h - 10)
  }));
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const mx = (pts[i - 1].x + pts[i].x) / 2;
    d += ` C${mx.toFixed(1)},${pts[i - 1].y.toFixed(1)} ${mx.toFixed(1)},${pts[i].y.toFixed(1)} ${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)}`;
  }
  return { line: d, area: `${d} L${w},${h} L0,${h} Z` };
}

/**
 * 生成一条曲线：坐标轴刻度 + 平滑路径 + 数据点。
 *
 * 纵轴范围取「比最大值大一点的整齐刻度」，这样曲线落在中上部、刻度也好看；
 * 同时把 X()/Y() 暴露出去，节点标题框要按同样的坐标去贴。
 */
function buildSeries(series, { w, h, padL, padR, padT, padB, value }) {
  const n = series.length;
  if (!n) return null;
  const rawMax = Math.max(1, ...series.map((p) => Number(value(p)) || 0));
  const ticks = niceTicks(rawMax);
  const axisMax = Math.max(1, ticks[ticks.length - 1]);
  const X = (i) => padL + (n === 1 ? (w - padL - padR) / 2 : (i / (n - 1)) * (w - padL - padR));
  const Y = (v) => h - padB - ((Number(v) || 0) / axisMax) * (h - padT - padB);
  const pts = series.map((p, i) => ({ x: X(i), y: Y(value(p)), value: Number(value(p)) || 0 }));

  let d;
  if (pts.length === 1) {
    d = `M${(pts[0].x - 60).toFixed(1)},${pts[0].y.toFixed(1)} L${(pts[0].x + 60).toFixed(1)},${pts[0].y.toFixed(1)}`;
  } else {
    const dx = [];
    const slope = [];
    const tan = [];
    for (let i = 0; i < pts.length - 1; i += 1) {
      dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
      slope[i] = (pts[i + 1].y - pts[i].y) / dx[i];
    }
    tan[0] = slope[0];
    tan[pts.length - 1] = slope[slope.length - 1];
    for (let i = 1; i < pts.length - 1; i += 1) {
      if (slope[i - 1] * slope[i] <= 0) { tan[i] = 0; continue; }
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tan[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
    }
    d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const hh = dx[i];
      d += ` C${(pts[i].x + hh / 3).toFixed(1)},${(pts[i].y + (tan[i] * hh) / 3).toFixed(1)}`
        + ` ${(pts[i + 1].x - hh / 3).toFixed(1)},${(pts[i + 1].y - (tan[i + 1] * hh) / 3).toFixed(1)}`
        + ` ${pts[i + 1].x.toFixed(1)},${pts[i + 1].y.toFixed(1)}`;
    }
  }
  return { d, pts, ticks, axisMax, X, Y };
}

/** 坐标轴刻度：把 0~max 分成 4 段并取整，返回从下到上的刻度值。 */
function niceTicks(max) {
  const m = Math.max(1, Math.round(max));
  if (m <= 4) return Array.from({ length: m + 1 }, (_, i) => i);
  const step = Math.max(1, Math.round(m / 4));
  const out = [];
  for (let v = 0; v <= m + step * 0.5; v += step) out.push(v);
  if (out[out.length - 1] < m) out.push(out[out.length - 1] + step);
  return out;
}

/**
 * 生成整张长图的 HTML。
 * @param {object} o { chat, periods, context, title, options }
 */
export function renderLongshotHtml({ chat, periods, context = [], title = '群聊时间线', options = {} }) {
  const list = (periods || []).filter(Boolean);
  if (!list.length) throw new Error('没有可渲染的期');
  const maxPoints = Number(options.maxSummaryLines) || 6;
  const maxMessages = Number(options.maxMessages) || 6;
  const maxTopics = Math.max(1, Math.min(8, Number(options.maxTopics) || 5));

  const W = Math.max(720, Math.round(Number(options.width) || LONG_WIDTH));
  const series = (context || []).concat(list);

  // 画布：左边留给纵轴刻度，右边留一点白，底部留给时间刻度
  const CHART = { w: W - 196, h: 250, padL: 6, padR: 6, padT: 30, padB: 54 };
  const msgs = buildSeries(series, { ...CHART, value: (p) => p.stats?.messages });
  const people = buildSeries(series, { ...CHART, value: (p) => p.stats?.people });
  const msgTicks = msgs ? msgs.ticks : [0, 1];
  const peopleTicks = people ? people.ticks : [0, 1];
  const axisMaxMsgs = msgs ? msgs.axisMax : 1;
  const axisMaxPeople = people ? people.axisMax : 1;

  // 横轴时间刻度：首、中、尾三个点（期数少时不重复）
  const xTickIdx = series.length <= 1 ? [0]
    : (series.length === 2 ? [0, 1] : [0, Math.round((series.length - 1) / 2), series.length - 1]);

  const totalMsgs = list.reduce((s, p) => s + (Number(p.stats?.messages) || 0), 0);
  const newest = list[list.length - 1];
  const oldest = list[0];
  const newestCount = Number(newest.stats?.messages) || 0;
  const newestPeople = Number(newest.stats?.people) || 0;
  const top = (newest.stats?.topSenders || []).slice(0, 3);

  // 节点：本期各期在曲线上的坐标（与卡片一一对应）
  const nodePts = list.map((p, i) => {
    const idx = (context || []).length + i;
    const pt = people && people.pts[idx] ? people.pts[idx] : { x: CHART.w / 2, y: 60 };
    return { ...pt, period: p, isNewest: i === list.length - 1 };
  });

  // 节点标题框（蓝色描边）：显示时间 + 条数/人数，贴在数据点上方
  const nodeLabels = nodePts.map((n, i) => {
    const period = n.period;
    const line1 = fmtTime(period.from);
    const line2 = `${Number(period.stats?.messages) || 0} 条 · ${Number(period.stats?.people) || 0} 人`;
    const boxW = Math.max(
      line1.length * 7.6 + 20,
      line2.length * 7.2 + 20,
      92
    );
    // 期数多时上下交错，减少标题框互相压盖
    const stagger = nodePts.length > 3 && i % 2 === 1;
    const boxH = 42;
    let bx = n.x - boxW / 2;
    bx = Math.max(2, Math.min(CHART.w - boxW - 2, bx));
    let by = n.y - 18 - boxH - (stagger ? 20 : 0);
    let stemY1 = by + boxH;
    if (by < 2) {
      // 曲线太靠顶：标题框改挂到点下方
      by = n.y + 18;
      stemY1 = by;
    }
    return {
      box: { x: bx, y: by, w: boxW, h: boxH },
      stem: { x1: n.x, y1: stemY1, x2: n.x, y2: n.y - 6 },
      line1, line2,
      accent: n.isNewest ? PALETTE.cream : PALETTE.accent
    };
  });

  const cards = list.map((p, i) => {
    const stats = p.stats || {};
    const points = toPoints(p.summary, maxPoints);
    const preview = (p.messagesPreview || []).slice(0, maxMessages);
    const topics = (Array.isArray(p.topics) ? p.topics : []).slice(0, maxTopics);
    const badges = [
      `${Number(stats.messages) || 0} 条`,
      `${Number(stats.people) || 0} 人`
    ];
    if (stats.busiestHour !== null && stats.busiestHour !== undefined) badges.push(`高峰 ${stats.busiestHour} 点`);
    if (topics.length) badges.push(`${topics.length} 个话题`);
    if (p.summarySource) badges.push(String(p.summarySource));
    if (p.reason) badges.push(String(p.reason));
    const isNewest = i === list.length - 1;

    // 有话题分段时：按话题分块，每块一张带蓝色标题条的卡片，块内附该话题的原话
    const topicBlocks = topics.map((t, ti) => {
      const mine = preview.filter((m) => Number(m.topic) === ti + 1);
      return `
      <div class="topic">
        <div class="topic-head">
          <span class="topic-idx">话题 ${ti + 1}</span>
          <span class="topic-title">${esc(t.title || '')}</span>
          <span class="topic-meta">${t.count ? `${t.count} 条 · ` : ''}${esc(t.fromTime || '')}${t.toTime && t.toTime !== t.fromTime ? ` ~ ${esc(t.toTime)}` : ''}</span>
        </div>
        ${t.summary ? `<div class="topic-summary">${esc(t.summary)}</div>` : ''}
        ${Array.isArray(t.points) && t.points.length ? `<ul class="topic-points">${t.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${mine.length ? `<div class="topic-msgs">${mine.map((m) => `
          <div class="msg${m.self ? ' self' : ''}">
            <span class="msg-t">${esc(m.time || '')}</span>
            <span class="msg-w">${esc(String(m.who || '未知').slice(0, 10))}</span>
            <span class="msg-x">${esc(String(m.text || '').replace(/\s+/g, ' ').trim() || '(空消息)')}</span>
          </div>`).join('')}</div>` : ''}
      </div>`;
    }).join('');

    const flatBlock = (!topics.length && preview.length) ? `
      <div class="preview">
        <div class="preview-head">本期发言摘录（共 ${Number(p.messageCount) || preview.length} 条）</div>
        ${preview.map((m) => `
          <div class="msg${m.self ? ' self' : ''}">
            <span class="msg-t">${esc(m.time || '')}</span>
            <span class="msg-w">${esc(String(m.who || '未知').slice(0, 10))}</span>
            <span class="msg-x">${esc(String(m.text || '').replace(/\s+/g, ' ').trim() || '(空消息)')}</span>
          </div>`).join('')}
      </div>` : '';

    return `
    <section class="card${isNewest ? ' newest' : ''}">
      <span class="rail"></span>
      <header class="card-head">
        <div class="card-time">${esc(fmtRange(p.from, p.to))}</div>
        <div class="badges">
          ${isNewest ? '<span class="badge badge-new">最新</span>' : ''}
          ${badges.map((b) => `<span class="badge">${esc(b)}</span>`).join('')}
        </div>
      </header>
      ${p.summaryShort ? `<p class="short">${esc(String(p.summaryShort).replace(/\s+/g, ' ').trim())}</p>` : ''}
      ${points.length ? `<ul class="points">${points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${topics.length ? `<div class="topics">${topicBlocks}</div>` : flatBlock}
    </section>`;
  }).join('');

  const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8" />
<title>${esc(title)} · ${esc(chat?.label || chat?.chatKey || '')}</title>
<style>
  :root{
    --bg-top:${PALETTE.bgTop}; --bg-bottom:${PALETTE.bgBottom};
    --panel:${PALETTE.panel}; --panel-soft:${PALETTE.panelSoft}; --line:${PALETTE.line};
    --ink:${PALETTE.ink}; --ink2:${PALETTE.ink2}; --muted:${PALETTE.muted};
    --orange:${PALETTE.orange}; --cream:${PALETTE.cream}; --accent:${PALETTE.accent}; --good:${PALETTE.good};
  }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:var(--bg-bottom)}
  body{
    width:${W}px;color:var(--ink);
    font-family:"Microsoft YaHei","PingFang SC","Hiragino Sans GB","Source Han Sans SC","Noto Sans CJK SC","Segoe UI",sans-serif;
    background:
      radial-gradient(760px 380px at 12% 0%, rgba(111,177,255,.16), transparent 66%),
      radial-gradient(700px 360px at 92% 12%, rgba(240,138,60,.10), transparent 64%),
      linear-gradient(180deg,var(--bg-top) 0%, #17263a 42%, var(--bg-bottom) 100%);
    background-attachment:fixed;
    -webkit-font-smoothing:antialiased;
  }
  /* 网格底纹 */
  .grid{position:fixed;inset:0;pointer-events:none;opacity:.5;
    background-image:linear-gradient(rgba(44,64,90,.55) 1px, transparent 1px),
                     linear-gradient(90deg, rgba(44,64,90,.55) 1px, transparent 1px);
    background-size:48px 48px;}
  .wrap{position:relative;width:${W}px;padding:52px 56px 40px}

  /* ── 头部 ── */
  .brand{display:flex;align-items:center;gap:10px;font-size:15px;color:var(--muted);letter-spacing:.06em}
  .brand .dot{width:10px;height:10px;border-radius:50%;background:linear-gradient(140deg,var(--accent),var(--good));
    box-shadow:0 0 0 4px rgba(111,177,255,.14)}
  h1{margin:14px 0 6px;font-size:44px;letter-spacing:-.02em;font-weight:800}
  .sub{display:flex;align-items:center;gap:10px;font-size:20px;color:var(--cream);font-weight:600}
  .meta{margin-top:8px;font-size:15px;color:var(--muted)}

  /* ── 统计条 ── */
  .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:26px 0 8px}
  .stat{background:linear-gradient(180deg, rgba(34,52,74,.92), rgba(30,47,67,.86));
    border:1px solid var(--line);border-radius:16px;padding:14px 16px;position:relative;overflow:hidden}
  .stat::after{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;
    background:linear-gradient(180deg,var(--accent),var(--good))}
  .stat b{display:block;font-size:15px;color:var(--muted);font-weight:600}
  .stat i{display:block;font-style:normal;font-size:30px;font-weight:800;margin-top:2px;letter-spacing:-.02em}
  .stat span{display:block;font-size:13px;color:var(--muted);margin-top:2px}

  /* ── 曲线 ── */
  .chart{margin:22px 0 6px;background:linear-gradient(180deg, rgba(34,52,74,.75), rgba(24,38,56,.55));
    border:1px solid var(--line);border-radius:20px;padding:16px 18px 12px;position:relative}
  .chart-head{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:10px}
  .chart .cap{font-size:13.5px;color:var(--muted);display:flex;gap:16px;flex-wrap:wrap;align-items:center}
  .chart .cap span{display:inline-flex;align-items:center;gap:6px}
  .chart .cap i{width:14px;height:3px;border-radius:2px;display:inline-block}
  .chart .range{font-size:13px;color:var(--ink2);font-weight:600;white-space:nowrap}
  /* 三段式：左轴刻度 | 图形 | 右轴刻度 */
  .plot{display:grid;grid-template-columns:40px minmax(0,1fr) 40px;align-items:stretch;gap:4px}
  .plot svg{display:block;width:100%;height:auto}
  .yaxis{position:relative;font-size:12px;font-variant-numeric:tabular-nums}
  .yaxis span{position:absolute;right:0;transform:translateY(-50%);white-space:nowrap}
  .yaxis span:first-child{transform:none}
  .yaxis span:last-child{transform:translateY(-100%)}
  .yaxis-right span{right:auto;left:0;text-align:left}
  .axis-note{margin-top:8px;font-size:12.5px;color:var(--muted);text-align:center}

  /* ── 时间轴 ── */
  .track{position:relative;height:74px;margin:4px 0 10px}
  .track .line{position:absolute;left:0;right:0;top:34px;height:2px;background:linear-gradient(90deg,transparent,var(--line) 8%,var(--line) 92%,transparent)}
  .node{position:absolute;top:34px;transform:translate(-50%,-50%)}
  .node .ring{width:22px;height:22px;border-radius:50%;border:4px solid var(--orange);background:var(--bg-bottom);
    box-shadow:0 0 0 6px rgba(240,138,60,.10)}
  .node.newest .ring{border-color:var(--cream);box-shadow:0 0 0 6px rgba(244,213,141,.14)}
  .node .label{position:absolute;top:26px;left:50%;transform:translateX(-50%);white-space:nowrap;
    font-size:12.5px;color:var(--muted)}

  /* ── 卡片 ── */
  .card{position:relative;margin:16px 0 0;background:linear-gradient(180deg, rgba(35,53,75,.96), rgba(29,45,64,.94));
    border:1px solid var(--line);border-radius:20px;padding:20px 22px 18px 26px;
    box-shadow:0 18px 40px -28px rgba(0,0,0,.9)}
  .card .rail{position:absolute;left:9px;top:18px;bottom:18px;width:5px;border-radius:3px;
    background:linear-gradient(180deg,var(--orange),rgba(240,138,60,.25))}
  .card.newest .rail{background:linear-gradient(180deg,var(--cream),rgba(244,213,141,.3))}
  .card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .card-time{font-size:24px;font-weight:750;letter-spacing:-.01em}
  .badges{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
  .badge{font-size:12.5px;color:var(--muted);border:1px solid var(--line);background:var(--panel-soft);
    border-radius:999px;padding:4px 11px;white-space:nowrap}
  .badge-new{color:#20160a;background:var(--cream);border-color:var(--cream);font-weight:700}
  .short{margin:14px 0 6px;font-size:21px;font-weight:650;line-height:1.6;color:var(--ink)}
  .points{margin:10px 0 4px;padding:0;list-style:none}
  .points li{position:relative;padding-left:20px;margin:9px 0;font-size:16.5px;line-height:1.62;color:var(--ink2)}
  .points li::before{content:"";position:absolute;left:4px;top:11px;width:7px;height:7px;border-radius:50%;
    background:var(--orange);box-shadow:0 0 0 3px rgba(240,138,60,.14)}
  .card.newest .points li::before{background:var(--cream);box-shadow:0 0 0 3px rgba(244,213,141,.16)}
  .preview{margin-top:14px;border-top:1px dashed var(--line);padding-top:12px}
  .preview-head{font-size:13px;color:var(--muted);margin-bottom:8px}

  /* ── 话题分段（LLM 切出来的每段对话）── */
  .topics{margin-top:16px;display:flex;flex-direction:column;gap:12px}
  .topic{background:rgba(24,40,62,.62);border:1px solid var(--line);border-radius:14px;padding:12px 14px 10px}
  .topic-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;
    background:linear-gradient(90deg, rgba(111,177,255,.16), rgba(111,177,255,.02));
    border-left:3px solid var(--accent);border-radius:8px;padding:7px 11px}
  .topic-idx{font-size:12px;font-weight:700;color:#cfe4ff;background:rgba(111,177,255,.18);
    border:1px solid rgba(111,177,255,.5);border-radius:999px;padding:1px 9px;white-space:nowrap}
  .topic-title{font-size:16.5px;font-weight:750;color:var(--ink)}
  .topic-meta{margin-left:auto;font-size:12.5px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
  .topic-summary{margin:9px 0 0;font-size:15px;color:var(--ink2)}
  .topic-points{margin:7px 0 0;padding-left:18px;font-size:14px;color:var(--muted)}
  .topic-points li{margin:4px 0}
  .topic-msgs{margin-top:8px;border-top:1px dashed var(--line);padding-top:6px}
  .topic-msgs .msg{padding:4px 0;gap:12px}
  .topic-msgs .msg-t{width:88px}
  .topic-msgs .msg-w{width:132px}
  .msg{display:flex;gap:10px;align-items:baseline;padding:5px 0;font-size:15px}
  .msg-t{color:var(--muted);font-size:13px;white-space:nowrap;width:74px}
  .msg-w{color:var(--cream);font-size:13.5px;white-space:nowrap;width:104px;overflow:hidden;text-overflow:ellipsis}
  .msg.self .msg-w{color:var(--accent)}
  .msg-x{color:var(--ink2);flex:1;word-break:break-word;line-height:1.55}

  .foot{margin-top:30px;border-top:1px solid var(--line);padding-top:16px;display:flex;justify-content:space-between;
    font-size:13px;color:var(--muted);flex-wrap:wrap;gap:8px}
</style>
</head>
<body>
<div class="grid"></div>
<div class="wrap">
  <div class="brand"><span class="dot"></span>QQ Agent · 群时间线</div>
  <h1>${esc(title)}</h1>
  <div class="sub">${esc(chat?.label || chat?.chatKey || '')}<span style="color:var(--muted);font-weight:400">·</span>
    <span style="color:var(--muted);font-weight:400">本期新增 ${list.length} 期</span></div>
  <div class="meta">${esc(fmtRange(oldest.from, newest.to))} · 覆盖 ${list.length} 个总结周期 · 由插件 group-timeline 自动生成</div>

  <div class="stats">
    <div class="stat"><b>本期新增</b><i>${list.length}<span style="font-size:16px;font-weight:600"> 期</span></i><span>${esc(fmtTime(oldest.from))} 起</span></div>
    <div class="stat"><b>最新一期消息</b><i>${newestCount}</i><span>${newestPeople} 人参与</span></div>
    <div class="stat"><b>本期累计消息</b><i>${totalMsgs}</i><span>${list.length} 期合计</span></div>
    <div class="stat"><b>最活跃</b><i style="font-size:22px">${esc(top[0]?.name || '—')}</i><span>${top.length ? top.map((s) => `${esc(s.name)} ${s.count}`).join(' · ') : '暂无数据'}</span></div>
  </div>

  <div class="chart">
    <div class="chart-head">
      <div class="cap">
        <span><i style="background:var(--cream)"></i>发言人数（左轴）</span>
        <span><i style="background:var(--orange)"></i>消息条数（右轴）</span>
        <span style="color:var(--muted)">越往右越新 · 含历史期作为走势参照</span>
      </div>
      <div class="range">${esc(fmtRange(oldest.from, newest.to))}</div>
    </div>
    <div class="plot">
      <div class="yaxis">
        ${peopleTicks.slice().reverse().map((t, i, arr) => `<span style="${i === 0 ? 'top:0' : (i === arr.length - 1 ? 'bottom:0' : `top:${((1 - t / axisMaxPeople) * 100).toFixed(2)}%`)};color:var(--cream)">${t}</span>`).join('')}
      </div>
      <svg viewBox="0 0 ${CHART.w} ${CHART.h}" preserveAspectRatio="none">
        ${peopleTicks.map((t) => {
    const y = CHART.h - CHART.padB - (t / axisMaxPeople) * (CHART.h - CHART.padT - CHART.padB);
    return `<line x1="0" x2="${CHART.w}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#2c405a" stroke-width="1" stroke-dasharray="3 5"/>`;
  }).join('')}
        <line x1="0" x2="${CHART.w}" y1="${CHART.h - CHART.padB}" y2="${CHART.h - CHART.padB}" stroke="#3a5273" stroke-width="1.4"/>
        ${nodeLabels.map((l) => `<line x1="${l.stem.x1.toFixed(1)}" y1="${l.stem.y1.toFixed(1)}" x2="${l.stem.x2.toFixed(1)}" y2="${l.stem.y2.toFixed(1)}" stroke="${l.accent}" stroke-width="1.6" opacity="0.65"/>`).join('')}
        <path d="${people ? people.d : ''}" fill="none" stroke="${PALETTE.cream}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${msgs ? msgs.d : ''}" fill="none" stroke="${PALETTE.orange}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        ${nodePts.map((n) => `<circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="9" fill="${PALETTE.bgBottom}" stroke="${n.isNewest ? PALETTE.cream : PALETTE.orange}" stroke-width="4"/>`).join('')}
        ${nodeLabels.map((l) => `
          <g>
            <rect x="${l.box.x.toFixed(1)}" y="${l.box.y.toFixed(1)}" width="${l.box.w.toFixed(1)}" height="${l.box.h}" rx="9"
              fill="rgba(24,44,74,.94)" stroke="${l.accent}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
            <text x="${(l.box.x + 10).toFixed(1)}" y="${(l.box.y + 17).toFixed(1)}" font-size="13" font-weight="700" fill="#eaf1f9">${esc(l.line1)}</text>
            <text x="${(l.box.x + 10).toFixed(1)}" y="${(l.box.y + 34).toFixed(1)}" font-size="12.5" fill="#c3d2e3">${esc(l.line2)}</text>
          </g>`).join('')}
        ${xTickIdx.map((idx) => {
    const x = (series.length === 1 ? CHART.w / 2 : CHART.padL + (idx / (series.length - 1)) * (CHART.w - CHART.padL - CHART.padR));
    const anchor = idx === 0 ? 'start' : (idx === series.length - 1 ? 'end' : 'middle');
    return `<text x="${x.toFixed(1)}" y="${CHART.h - 14}" font-size="12.5" fill="#8ea5bd" text-anchor="${anchor}">${esc(fmtTime(series[idx].from))}</text>`;
  }).join('')}
      </svg>
      <div class="yaxis yaxis-right">
        ${msgTicks.slice().reverse().map((t, i, arr) => `<span style="${i === 0 ? 'top:0' : (i === arr.length - 1 ? 'bottom:0' : `top:${((1 - t / axisMaxMsgs) * 100).toFixed(2)}%`)};color:var(--orange)">${t}</span>`).join('')}
      </div>    </div>
    <div class="axis-note">左轴 = 发言人数（刻度 0~${axisMaxPeople}） · 右轴 = 消息条数（刻度 0~${axisMaxMsgs}） · 蓝框 = 本期新增各期的数据点</div>
  </div>

  <div class="track">
    <div class="line"></div>
    ${nodePts.map((n, i) => `<div class="node${i === nodePts.length - 1 ? ' newest' : ''}" style="left:${(n.x / CHART.w * 100).toFixed(2)}%">
      <div class="ring"></div><div class="label">${esc(fmtTime(list[i].from))}</div></div>`).join('')}
  </div>

  ${cards}

  <div class="foot">
    <span>完整版见时间线网站 <b style="color:var(--ink2)">data/group-timeline/site/index.html</b></span>
    <span>${esc(fmtTime(Date.now()))} 生成</span>
  </div>
</div>
<script>
// 供截图端读取真实内容高度。
// ⚠️ 不能用 documentElement.scrollHeight —— 那个 fixed 定位的网格底纹层
//    （.grid，inset:0）会把它撑到跟"测量视口"一样高，截图就会出现一大片空白。
//    量 .wrap（真正的内容容器）的边界才是准的。
function gtReportHeight() {
  var wrap = document.querySelector('.wrap');
  var r = wrap ? wrap.getBoundingClientRect() : null;
  var h = r ? Math.ceil(r.bottom + (window.scrollY || 0)) : document.body.scrollHeight;
  document.title = 'GT_HEIGHT:' + h;
}
window.addEventListener('load', function () { setTimeout(gtReportHeight, 100); });
setTimeout(gtReportHeight, 500);
</script>
</body></html>`;

  return { html, width: W, chartHeight: CHART.h };
}
