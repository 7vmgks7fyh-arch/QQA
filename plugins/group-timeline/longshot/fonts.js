// plugins/group-timeline/longshot/fonts.js
// ─────────────────────────────────────────────────────────────────────────────
// 系统字体查找：长图里有中文，必须用系统里的中文字体。
// 按平台列一批常见路径，取第一个存在的；支持配置项覆盖。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';

const WIN = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'Fonts') : 'C:\\Windows\\Fonts';
const LOCAL = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts') : '';

/** 正文字体候选（从「现代无衬线」到「黑体」逐级降级）。 */
const SANS_CANDIDATES = [
  { file: path.join(WIN, 'Deng.ttf'), label: '等线' },
  { file: path.join(WIN, 'msyh.ttc'), faceIndex: 0, label: '微软雅黑' },
  { file: path.join(WIN, 'msyh.ttf'), label: '微软雅黑' },
  { file: path.join(WIN, 'simhei.ttf'), label: '黑体' },
  { file: path.join(WIN, 'simsun.ttc'), faceIndex: 0, label: '宋体' },
  { file: LOCAL ? path.join(LOCAL, 'msyh.ttc') : '', faceIndex: 0, label: '微软雅黑(用户)' },
  { file: '/System/Library/Fonts/PingFang.ttc', faceIndex: 0, label: 'PingFang SC' },
  { file: '/System/Library/Fonts/STHeiti Light.ttc', faceIndex: 0, label: 'Heiti SC' },
  { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', faceIndex: 0, label: 'Noto Sans CJK' },
  { file: '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', faceIndex: 0, label: '文泉驿正黑' },
  { file: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', label: 'DejaVu Sans（无中文）' }
];

/** 粗体候选；找不到粗体就用正文字体（长图里靠字号和颜色区分层级即可）。 */
const BOLD_CANDIDATES = [
  { file: path.join(WIN, 'Dengb.ttf'), label: '等线 Bold' },
  { file: path.join(WIN, 'msyhbd.ttc'), faceIndex: 0, label: '微软雅黑 Bold' },
  { file: path.join(WIN, 'simhei.ttf'), label: '黑体' },
  { file: '/System/Library/Fonts/PingFang.ttc', faceIndex: 1, label: 'PingFang SC Semibold' },
  { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', faceIndex: 0, label: 'Noto Sans CJK Bold' }
];

function firstExisting(list, override) {
  if (override) {
    const p = String(override);
    if (fs.existsSync(p)) return { file: p, faceIndex: 0, label: '自定义' };
  }
  for (const c of list) {
    if (!c.file) continue;
    try {
      if (fs.existsSync(c.file) && fs.statSync(c.file).size > 1024) return c;
    } catch { /* 跳过读不到的 */ }
  }
  return null;
}

/**
 * 解析出可用的字体集合。
 * @param {{fontFile?:string, boldFontFile?:string}} [opts] 来自插件配置的覆盖
 * @returns {{sans:object, bold:object, label:string, degraded:boolean}}
 */
export function resolveFonts(opts = {}) {
  const sans = firstExisting(SANS_CANDIDATES, opts.fontFile);
  if (!sans) {
    throw new Error('找不到可用的中文字体。请在插件设置里指定「字体文件」路径（TTF/TTC）。');
  }
  const bold = firstExisting(BOLD_CANDIDATES, opts.boldFontFile) || sans;
  return {
    sans,
    bold,
    label: `${sans.label}${bold.label !== sans.label ? ` + ${bold.label}` : ''}`,
    // DejaVu 之类没有中文字形：能出图但中文会变方框，UI 上要提示
    degraded: !/雅黑|等线|黑体|宋体|PingFang|Heiti|Noto Sans CJK|文泉驿/.test(sans.label)
  };
}

export const FONT_CANDIDATE_COUNT = SANS_CANDIDATES.length;
