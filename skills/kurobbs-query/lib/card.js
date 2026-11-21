// 报告卡片渲染：把「角色总览 + 角色练度详情 + 地图探索度」画成一张 PNG。
//
// 这一层只负责排版与画图，不认识接口字段；接口字段 → 卡片字段的映射在
// index.js 的 normalize 阶段完成。这样接口一变，改的是映射，不是画图代码。
//
// ── 三个渲染入口 ──────────────────────────────────────────────────────────
//   renderReport      账号总览（可选某个角色的练度详情 + 地图探索度）—— 主入口
//   renderRoleListCard 只列账号下的游戏角色（让用户挑一个）
//   renderNoticeCard   失败说明卡（接口挂了也要有张图，而不是只剩一行报错）

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Canvas, loadFont, drawText, measureText, wrapText
} from './render.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ── 配色（深色卡片，和项目里其它卡片风格一致）──────────────────────────────
const C = {
  bg: [22, 24, 34, 255],
  panel: [34, 38, 54, 255],
  panelAlt: [40, 45, 64, 255],
  track: [58, 64, 88, 255],
  text: [238, 241, 250, 255],
  textDim: [156, 165, 196, 255],
  textFaint: [118, 127, 158, 255],
  accent: [124, 176, 255, 255],
  accent2: [196, 138, 255, 255],
  good: [112, 214, 178, 255],
  good2: [96, 200, 255, 255],
  warn: [255, 196, 120, 255],
  bad: [255, 130, 140, 255],
  gold: [255, 206, 120, 255]
};

const W = 1080;
const PAD = 36;

/**
 * 渲染账号报告卡。
 *
 * @param {object} data
 *   role      { name, level, serverName, uid, gameName }
 *   roster    [{ name, level, breach, star, attribute, weaponType }]  账号下拥有的角色
 *   detail    { name, level, chainTotal, chainUnlocked, weapon:{name,level,rank,star},
 *               skills:[{name,level,kind}], echoes:[{cost,level,main,mainValue}],
 *               bindCount, echoCost } | null
 *   explore   { regions: [{name, percent}], countries: [{name, percent}], totalPercent }
 *   meta      { updatedAt, warnings[] }
 * @returns {Buffer} PNG
 */
export function renderReport(data = {}) {
  const font = loadFont(path.join(HERE, '..', 'assets', 'simhei.ttf'));
  const role = data.role || {};
  const roster = Array.isArray(data.roster) ? data.roster : [];
  const detail = data.detail || null;
  const regions = Array.isArray(data.explore?.regions) ? data.explore.regions : [];
  const countries = Array.isArray(data.explore?.countries) ? data.explore.countries : [];
  const warnings = Array.isArray(data.meta?.warnings) ? data.meta.warnings : [];

  // ── 高度：内容多少决定卡片多高，不写死 ────────────────────────────────────
  const headerH = 130;
  const gap = 18;
  // 卡片上限 24 个（3 列 × 8 行）。再多的话图会长到不好在群里看，
  // 所以宁可"显示前 24 / 共 N"，也不要让一张图几千像素高。
  const showRoster = Math.min(roster.length, 24);
  const rosterRows = Math.ceil(showRoster / 3);
  const rosterH = roster.length ? 46 + rosterRows * 58 + 16 : 0;
  const detailH = detail ? 46 + detailPanelHeight(detail) : 0;

  const areaRows = Math.ceil(regions.length / 4);
  const countryRowH = countries.length ? 62 : 0;
  const exploreH = (regions.length || countries.length)
    ? 46 + countryRowH + areaRows * 176 + (regions.length ? 20 : 0)
    : 0;
  const warnH = warnings.length ? 34 + warnings.length * 24 + 18 : 0;
  const footerH = 52;

  const H = headerH
    + (rosterH ? rosterH + gap : 0)
    + (detailH ? detailH + gap : 0)
    + (exploreH ? exploreH + gap : 0)
    + (warnH ? warnH + gap : 0)
    + footerH;

  const cv = new Canvas(W, H, C.bg);
  cv.gradientBar(0, 0, W, 6, C.accent, C.accent2);

  // ── 页眉 ────────────────────────────────────────────────────────────────
  const title = String(role.name || '未知角色');
  const titleEnd = drawText(cv, font, title, PAD, 60, 32, C.text, { maxWidth: W - PAD * 2 - 220 });
  if (role.level != null && role.level !== '') {
    drawText(cv, font, `账号 Lv.${role.level}`, titleEnd + 16, 60, 20, C.warn);
  }
  const sub = [
    role.gameName || '鸣潮',
    role.serverName ? `服务器 ${role.serverName}` : '',
    role.uid ? `UID ${role.uid}` : ''
  ].filter(Boolean).join('  ·  ');
  drawText(cv, font, sub, PAD, 92, 16, C.textDim, { maxWidth: W - PAD * 2 });
  const right = [
    roster.length ? `拥有角色 ${roster.length}` : '',
    data.meta?.updatedAt || ''
  ].filter(Boolean).join('  ·  ');
  drawText(cv, font, right, PAD, 116, 13, C.textFaint);

  let y = headerH;

  // ── 角色总览 ────────────────────────────────────────────────────────────
  if (roster.length) {
    sectionTitle(cv, font, '角色总览', roster.length > 24 ? `显示前 24 / 共 ${roster.length}` : '', y + 30);
    y += 46;
    drawRoster(cv, font, roster, y, rosterRows);
    y += rosterRows * 58 + 16;
  }

  // ── 角色练度详情 ────────────────────────────────────────────────────────
  if (detail) {
    sectionTitle(cv, font, '角色练度', detail.name || '', y + 30);
    y += 46;
    y = drawDetail(cv, font, detail, y);
  }

  // ── 地图探索度 ──────────────────────────────────────────────────────────
  if (regions.length || countries.length) {
    const total = data.explore?.totalPercent;
    sectionTitle(cv, font, '地图探索度',
      total != null ? `平均 ${formatPercent(total)}` : `${regions.length} 个地区`, y + 30);
    y += 46;
    if (countries.length) {
      drawCountries(cv, font, countries, y);
      y += countryRowH;
    }
    if (regions.length) {
      const perRow = 4;
      const cellW = Math.floor((W - PAD * 2) / perRow);
      regions.forEach((rg, i) => {
        const col = i % perRow;
        const row = Math.floor(i / perRow);
        const cx = PAD + col * cellW + cellW / 2;
        const cy = y + row * 176 + 72;
        const pct = clamp01(rg.percent);
        cv.ring(cx, cy, 54, 11, pct, C.track, ringColor(pct));
        const label = formatPercent(pct);
        drawText(cv, font, label, cx - measureText(font, label, 22) / 2, cy + 8, 22, C.text);
        // 地区名可能很长（如「中曲台地」），居中且限宽截断
        const nameSize = 16;
        const nameW = Math.min(measureText(font, String(rg.name), nameSize), cellW - 14);
        drawText(cv, font, String(rg.name), cx - nameW / 2, cy + 86, nameSize, C.textDim, {
          maxWidth: cellW - 14
        });
      });
      y += areaRows * 176 + 20;
    }
  }

  // ── 数据缺失：写在卡片上而不是只在日志里 ─────────────────────────────────
  if (warnings.length) {
    cv.roundRect(PAD, y, W - PAD * 2, 34 + warnings.length * 24, 12, [60, 46, 40, 255]);
    drawText(cv, font, '以下内容没能取到（图上其余数据有效）', PAD + 16, y + 26, 15, C.warn);
    warnings.forEach((w, i) => {
      drawText(cv, font, `· ${w}`, PAD + 16, y + 50 + i * 24, 14, [230, 190, 160, 255], {
        maxWidth: W - PAD * 2 - 32
      });
    });
    y += 34 + warnings.length * 24 + 18;
  }

  drawText(cv, font, '数据来自库街区公开接口 · 由 QQ Agent 本地渲染', PAD, H - 22, 13, C.textFaint, {
    maxWidth: W - PAD * 2
  });
  return cv.toPNG();
}

/** 兼容旧调用名 */
export const renderGrowthCard = renderReport;

/**
 * 详情面板高度。
 * ⚠️ 必须与 drawDetail 的实际绘制内容对齐：面板高度算少了，
 *    底部的声骸列表会溢出到下一个区块的标题上（实测出现过）。
 *    版式：名称/共鸣链行(84) + 武器行(46) + 技能胶囊(40) + 声骸标题(20)
 *         + 每件声骸(26) + 底部留白(14)
 */
function detailPanelHeight(detail) {
  const echoes = Array.isArray(detail.echoes) ? Math.min(detail.echoes.length, 5) : 0;
  return 84 + 46 + 40 + (echoes ? 20 + echoes * 26 : 0) + 14;
}

function sectionTitle(cv, font, title, right, baselineY) {
  cv.fillRect(PAD, baselineY - 18, 4, 20, C.accent);
  drawText(cv, font, title, PAD + 14, baselineY, 21, C.text);
  if (right) {
    // 标题右侧的说明可能很长（角色名），从右往左排并限宽，避免压到标题
    const size = 15;
    const maxW = W - PAD * 2 - measureText(font, title, 21) - 60;
    const text = String(right);
    const w = Math.min(measureText(font, text, size), Math.max(60, maxW));
    drawText(cv, font, text, W - PAD - w, baselineY, size, C.textFaint, { maxWidth: maxW });
  }
}

/** 角色总览：3 列 × N 行，每格「名字 + Lv + 星级 + 细进度条」 */
function drawRoster(cv, font, roster, y, rows) {
  const perRow = 3;
  const colGap = 16;
  const cellW = Math.floor((W - PAD * 2 - colGap * (perRow - 1)) / perRow);
  const show = roster.slice(0, rows * perRow);
  show.forEach((ch, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    const x = PAD + col * (cellW + colGap);
    const cy = y + row * 58;
    cv.roundRect(x, cy, cellW, 50, 12, C.panel);

    const nameSize = 17;
    const lv = ch.level != null ? `Lv.${ch.level}` : '';
    const lvW = lv ? measureText(font, lv, 13) + 10 : 0;
    const star = ch.star ? `${ch.star}★` : '';
    const starW = star ? measureText(font, star, 13) + 8 : 0;
    const nameEnd = drawText(cv, font, String(ch.name || '?'), x + 14, cy + 24, nameSize, C.text, {
      maxWidth: cellW - 28 - lvW - starW
    });
    if (lv) drawText(cv, font, lv, nameEnd + 8, cy + 24, 13, C.warn);
    if (star) {
      drawText(cv, font, star, x + cellW - 14 - measureText(font, star, 13), cy + 24, 13, C.gold);
    }
    // 第二行：属性 / 武器类型
    const meta = [ch.attribute, ch.weaponType].filter(Boolean).join(' · ');
    drawText(cv, font, meta || '—', x + 14, cy + 41, 12, C.textFaint, { maxWidth: cellW - 28 });
    // 底部细进度条表示等级进度（0~90）。
    // ⚠️ 它必须排在属性行**下面**且留出间距：两者都画在卡片底部附近，
    //    早期版本属性行的基线（cy+42）压在这条 4px 进度条上，字被割成两半。
    const ratio = ch.level != null ? clamp01(Number(ch.level) / 90) : 0;
    cv.progressBar(x + 14, cy + 46, cellW - 28, 4, ratio, C.track, C.accent, C.accent2);
  });
}

/** 角色练度详情：名称/等级/共鸣链 + 武器 + 声骸 */
function drawDetail(cv, font, detail, y) {
  const panelH = detailPanelHeight(detail);
  cv.roundRect(PAD, y, W - PAD * 2, panelH, 14, C.panel);
  const x = PAD + 22;
  const innerW = W - PAD * 2 - 44;

  // 名称 + 等级 + 星级
  const nameEnd = drawText(cv, font, String(detail.name || '未知'), x, y + 40, 26, C.text, {
    maxWidth: innerW * 0.5
  });
  let pen = nameEnd + 14;
  if (detail.level != null) {
    const lv = `Lv.${detail.level}`;
    drawText(cv, font, lv, pen, y + 40, 20, C.warn);
    pen += measureText(font, lv, 20) + 12;
  }
  if (detail.star) {
    const st = `${detail.star}★`;
    drawText(cv, font, st, pen, y + 40, 18, C.gold);
  }

  // 右上角：共鸣链进度（亮几个点 = 解锁几命）
  const total = Number(detail.chainTotal) || 6;
  const unlocked = Math.max(0, Math.min(total, Number(detail.chainUnlocked) || 0));
  const dotR = 6;
  const dotGap = 20;
  const dotsW = total * dotGap;
  const dotsX = W - PAD - 22 - dotsW;
  drawText(cv, font, '共鸣链', dotsX - 62, y + 42, 14, C.textDim);
  for (let i = 0; i < total; i++) {
    const on = i < unlocked;
    cv.ring(dotsX + i * dotGap + dotR, y + 38, dotR, on ? dotR : 3,
      on ? 1 : 0, C.track, on ? C.accent2 : C.track);
  }

  // 武器行
  const wp = detail.weapon || {};
  cv.roundRect(x, y + 58, innerW, 38, 10, C.panelAlt);
  const wname = wp.name ? String(wp.name) : '（没有装备武器数据）';
  const wEnd = drawText(cv, font, wname, x + 14, y + 83, 16, wp.name ? C.good : C.textFaint, {
    maxWidth: innerW * 0.55
  });
  const wmeta = [
    wp.level != null ? `Lv.${wp.level}` : '',
    wp.rank != null ? `精${wp.rank}` : '',
    wp.star ? `${wp.star}★` : ''
  ].filter(Boolean).join('  ');
  if (wmeta) drawText(cv, font, wmeta, wEnd + 14, y + 83, 14, C.textDim);

  // 技能等级
  const skills = Array.isArray(detail.skills) ? detail.skills : [];
  if (skills.length) {
    let sx = x;
    const size = 14;
    for (const s of skills.slice(0, 6)) {
      const label = `${s.name} ${s.level != null ? s.level : '?'}`;
      const w = measureText(font, label, size) + 18;
      if (sx + w > W - PAD - 22) break;
      cv.roundRect(sx, y + 104, w, 24, 12, [48, 54, 76, 255]);
      drawText(cv, font, label, sx + 9, y + 121, size, C.good2);
      sx += w + 8;
    }
  }

  // 声骸（只列主词条，最多 5 个）
  const echoes = Array.isArray(detail.echoes) ? detail.echoes : [];
  let ey = y + 140;
  if (echoes.length) {
    drawText(cv, font, `声骸 ${echoes.length} 件`, x, ey, 15, C.textDim);
    ey += 20;
    for (const e of echoes.slice(0, 5)) {
      const main = [e.main, e.mainValue].filter(Boolean).join(' ');
      const line = `· ${main || '（无主词条）'}${e.level != null ? `  Lv.${e.level}` : ''}`;
      drawText(cv, font, line, x + 6, ey + 10, 14, C.textFaint, { maxWidth: innerW });
      ey += 26;
    }
  }
  // 返回面板底部（不是 ey）：调用方按面板高度往下排，二者必须一致
  return y + panelH;
}

/** 国家级探索度：一行胶囊 */
function drawCountries(cv, font, countries, y) {
  let x = PAD;
  const size = 15;
  for (const c of countries.slice(0, 6)) {
    const pct = Math.round(clamp01(c.percent) * 100);
    const label = `${c.name} ${pct}%`;
    const w = measureText(font, label, size) + 22;
    if (x + w > W - PAD) break;
    cv.roundRect(x, y, w, 30, 15, C.panelAlt);
    drawText(cv, font, label, x + 11, y + 21, size, ringColor(clamp01(c.percent)));
    x += w + 10;
  }
}

/** 角色列表卡（只有账号级角色时用，让用户挑一个） */
export function renderRoleListCard(roles = [], meta = {}) {
  const font = loadFont(path.join(HERE, '..', 'assets', 'simhei.ttf'));
  const cardH = 84;
  const H = 130 + 46 + roles.length * (cardH + 14) + 40;
  const cv = new Canvas(W, H, C.bg);
  cv.gradientBar(0, 0, W, 6, C.accent, C.accent2);

  drawText(cv, font, '账号下的游戏角色', PAD, 60, 30, C.text);
  drawText(cv, font, `token 对应 ${roles.length} 个账号角色，说名字或序号即可查询练度与探索度`,
    PAD, 94, 16, C.textDim, { maxWidth: W - PAD * 2 });
  drawText(cv, font, String(meta.updatedAt || ''), PAD, 118, 13, C.textFaint);

  let y = 130 + 46;
  roles.forEach((r, i) => {
    cv.roundRect(PAD, y, W - PAD * 2, cardH, 14, C.panel);
    cv.roundRect(PAD, y, 5, cardH, 3, i === 0 ? C.accent : C.panelAlt);
    drawText(cv, font, `${i + 1}`, PAD + 22, y + 52, 26, C.accent);
    drawText(cv, font, String(r.name || '未知'), PAD + 66, y + 44, 23, C.text, { maxWidth: 460 });
    const meta2 = [
      r.level != null ? `账号 Lv.${r.level}` : '',
      r.serverName ? `服务器 ${r.serverName}` : '',
      r.gameName || ''
    ].filter(Boolean).join('  ·  ');
    drawText(cv, font, meta2, PAD + 66, y + 68, 14, C.textDim, { maxWidth: W - PAD * 2 - 100 });
    y += cardH + 14;
  });
  drawText(cv, font, '数据来自库街区公开接口 · 由 QQ Agent 本地渲染', PAD, H - 20, 13, C.textFaint);
  return cv.toPNG();
}

/** 说明/失败卡：接口挂了也要有张图，而不是只剩一行报错 */
export function renderNoticeCard(title, lines = [], meta = {}) {
  const font = loadFont(path.join(HERE, '..', 'assets', 'simhei.ttf'));
  const bodySize = 17;
  const wrapped = [];
  for (const line of lines) wrapped.push(...wrapText(font, line, bodySize, W - PAD * 2 - 40));
  const H = 130 + wrapped.length * 30 + 60;
  const cv = new Canvas(W, H, C.bg);
  cv.gradientBar(0, 0, W, 6, C.warn, C.bad);
  drawText(cv, font, String(title || '查询未完成'), PAD, 60, 28, C.text, { maxWidth: W - PAD * 2 });
  drawText(cv, font, String(meta.updatedAt || ''), PAD, 94, 14, C.textDim);
  let y = 130 + 12;
  for (const line of wrapped) {
    drawText(cv, font, line, PAD, y + 18, bodySize, C.textDim);
    y += 30;
  }
  drawText(cv, font, '由 QQ Agent 本地渲染', PAD, H - 20, 13, C.textFaint);
  return cv.toPNG();
}

function ringColor(pct) {
  if (pct >= 0.8) return C.good;
  if (pct >= 0.4) return C.good2;
  if (pct >= 0.15) return C.warn;
  return C.bad;
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function formatPercent(v) {
  const n = clamp01(v) * 100;
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? `${Math.round(rounded)}%` : `${rounded.toFixed(1)}%`;
}
