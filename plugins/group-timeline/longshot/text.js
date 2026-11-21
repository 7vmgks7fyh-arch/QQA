// plugins/group-timeline/longshot/text.js
// ─────────────────────────────────────────────────────────────────────────────
// 文本排版辅助：按宽度折行。
//
// 单独一个文件的原因：`longshot/index.js` 需要「先量高度、再定画布尺寸、最后作画」，
// 所以测量阶段和绘制阶段必须用**同一套**折行逻辑，否则卡片高度会和实际内容对不上
// （表现为底部被裁掉或者留一大块空白）。
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 把一段文本按 maxWidth 折成若干行。
 * @param {import('./canvas.js').Canvas} cv 已经 loadFont 过的画布（只用来量字宽）
 * @param {string} text
 * @param {{font?:string,size?:number,maxWidth:number,maxLines?:number,letterSpacing?:number}} o
 * @returns {string[]} 行数组；超过 maxLines 时最后一行以 … 结尾
 */
export function wordWrap(cv, text, o) {
  const {
    font = 'sans', size = 16, maxWidth, maxLines = 0, letterSpacing = 0
  } = o;
  const limit = Math.max(20, maxWidth);
  const s = String(text ?? '').replace(/\r/g, '');
  const out = [];
  for (const paragraph of s.split('\n')) {
    if (!paragraph.trim()) continue;
    let cur = '';
    for (const ch of Array.from(paragraph)) {
      const next = cur + ch;
      if (cur && cv.measureText(next, font, size, letterSpacing) > limit) {
        out.push(cur);
        cur = ch;
      } else {
        cur = next;
      }
    }
    if (cur) out.push(cur);
  }
  if (!out.length) return [];
  if (maxLines > 0 && out.length > maxLines) {
    const kept = out.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && cv.measureText(`${last}…`, font, size, letterSpacing) > limit) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return out;
}
