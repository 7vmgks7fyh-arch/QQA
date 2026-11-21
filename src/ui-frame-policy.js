// 只有「明确需要被同源 iframe 嵌入」的页面才放开 frame-ancestors，其余一律 'none'。
//
// 已放行的页面：
//   · assets/layered-deepseek/preview.html —— 分层立绘预览
//   · shihai.html —— 识海页，index.html 用 iframe 隔离它的样式与全局变量
//   · story.html —— 剧情页（独立视觉小说），主界面「剧情」页签嵌入
//   · shellcore/index.html —— 游戏厅内置的壳心协议
//   · chaos/index.html —— 游戏厅内置的熵核回廊
export const EMBEDDABLE_PAGES = new Set([
  'assets/layered-deepseek/preview.html',
  'shihai.html',
  'schedule.html',
  'house.html',
  'story.html',
  'shellcore/index.html',
  'chaos/index.html',
  'bio-archive/animation.html'
]);

export function uiFramePolicy(relativePath) {
  const p = relativePath.replaceAll('\\', '/');
  const embeddable = EMBEDDABLE_PAGES.has(p);
  return {
    source: "frame-src 'self' http://127.0.0.1:3218 https://*.aliyuncs.com https://*.alicdn.com https://kondius.cn",
    ancestors: embeddable ? "frame-ancestors 'self'" : "frame-ancestors 'none'"
  };
}
